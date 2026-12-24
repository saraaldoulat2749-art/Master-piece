// Optional headless Chrome checks. Run via CONTACT_BROWSER=1 tests/contact-integration.py.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename, resolve } from 'node:path';
import assert from 'node:assert/strict';

const base = process.env.CONTACT_BROWSER_BASE, cookie = process.env.CONTACT_BROWSER_COOKIE;
if (!base || !cookie || new URL(base).hostname !== '127.0.0.1') throw new Error('An isolated test host and account are required.');
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
await access(chrome);
const profile = await mkdtemp(join(tmpdir(), 'nabda-contact-browser-'));
const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run',
  '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore', windowsHide: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket, next = 0;
const pending = new Map();
try {
  let port;
  for (let i = 0; i < 100; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); if (port) break; } catch {}
    await sleep(100);
  }
  if (!port) throw new Error('Chrome debugging endpoint did not start.');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id); clearTimeout(entry.timer);
    if (message.error) entry.reject(new Error(message.error.message)); else entry.resolve(message.result);
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => {
      setTimeout(() => { pending.delete(id); reject(new Error(`Chrome timed out: ${method}`)); }, 1000);
    }, 6000);
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable');
  await command('Network.setCookie', { name: 'CarePlus.Mvc.Session', value: cookie, url: base });
  let script;
  for (const language of ['en', 'ar']) {
    if (script) await command('Page.removeScriptToEvaluateOnNewDocument', { identifier: script });
    script = (await command('Page.addScriptToEvaluateOnNewDocument', { source:
      `if (location.origin === ${JSON.stringify(base)}) { localStorage.setItem('i18nextLng', '${language}'); document.cookie='i18nextLng=${language};path=/'; }` })).identifier;
    for (const width of [375, 768, 1440]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      for (const path of ['/Contact/index.html', '/Admin/ContactMessages/index.html']) {
        console.log(`Checking ${path} ${language} ${width}px`);
        await command('Page.navigate', { url: base + path + `?check=${language}-${width}` });
        let ready = false;
        for (let i = 0; i < 300; i++) {
          try {
            ready = await evaluate(`document.readyState === 'complete' && document.documentElement.dataset.i18nReady === 'true' && document.documentElement.lang === '${language}' && !!document.querySelector('${path.startsWith('/Admin') ? '#admin-contact-list article' : '#nav-container .careplus-navbar'}') && !!document.querySelector('${path.startsWith('/Admin') ? '#announcement-list .announcement-card' : '#public-announcements-list article'}')`);
          } catch (error) { if (String(error).includes('timed out')) throw error; }
          if (ready) break;
          await sleep(100);
        }
        if (!ready) console.error('Page state:', await evaluate(`JSON.stringify({path:location.pathname,ready:document.readyState,lang:document.documentElement.lang,i18n:document.documentElement.dataset.i18nReady,nav:!!document.querySelector('#nav-container .careplus-navbar'),title:document.title})`));
        assert.ok(ready, `${path} did not render in ${language} at ${width}px`);
        assert.equal(await evaluate('document.documentElement.dir'), language === 'ar' ? 'rtl' : 'ltr');
        assert.ok(await evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), `${path} overflows at ${width}px`);
        if (path.startsWith('/Admin')) {
          assert.ok(await evaluate("!!document.querySelector('#announcement-list .announcement-card')"), 'Announcement missing in admin list');
          await evaluate("document.querySelector('#announcement-new').click()");
          assert.ok(await evaluate("document.querySelector('#announcement-dialog').open && !!document.querySelector('#announcement-form [name=titleAr]')"), 'Announcement editor did not open');
          await evaluate("document.querySelector('#announcement-close').click()");
          await evaluate("document.querySelector('#admin-contact-list article button').click()");
          let opened = false;
          for (let i = 0; i < 50 && !opened; i++) { await sleep(100); opened = await evaluate("document.querySelector('#contact-detail').open"); }
          assert.ok(opened, 'Admin detail dialog did not open');
        } else assert.ok(await evaluate("!document.querySelector('#public-announcements').hidden && !!document.querySelector('#public-announcements-list article')"), 'Published announcement missing for visitors');
      }
    }
  }
  console.log('PASS: contact and admin pages in English and Arabic at 375, 768 and 1440px');
} finally {
  try { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: ++next, method: 'Browser.close' })); } catch {}
  await sleep(700);
  socket?.close();
  child.kill();
  await sleep(500);
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-contact-browser-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
