import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const { base, session: nurseSession } = JSON.parse(process.env.NURSE_CARE_TEST || '{}');
const sessions = { nurse: nurseSession };
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
let executable;
for (const path of [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean)) {
  try { await access(path); executable = path; break; } catch {}
}
assert.ok(executable, 'Chrome or Edge required');
const profile = await mkdtemp(join(tmpdir(), 'nabda-nurse-care-'));
const browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run',
  '--disable-background-networking', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const value = await fn(); if (value) return value; } catch {}
    await sleep(100);
  }
  throw Error('Timed out: ' + label);
}
let socket;
try {
  const port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'Chrome');
  const target = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(t => t.type === 'page'), 'tab');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data), request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.fail(Error(message.error.message)); else request.ok(message.result);
  };
  function command(method, params = {}) {
    return new Promise((ok, fail) => {
      const id = ++sequence; pending.set(id, { ok, fail }); socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  const wait = expression => until(() => evaluate(expression), expression);
  async function go(path) {
    await command('Page.navigate', { url: base + path });
    await wait("location.pathname === " + JSON.stringify(path.split('?')[0]) + " && document.documentElement.dataset.i18nReady === 'true'");
  }
  async function click(selector) {
    await wait('!!document.querySelector(' + JSON.stringify(selector) + ')');
    await evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  }
  async function session(role) {
    await command('Network.setCookie', { name: 'CarePlus.Mvc.Session', value: sessions[role], url: base });
  }
  async function page(name) {
    const visible = await evaluate(`(() => {
      const el = document.querySelector('[data-page="${name}"]');
      return !!el && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden';
    })()`);
    if (!visible) await click('#nurseMobileMenu');
    await click('[data-page="' + name + '"]');
  }
  await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable');
  await command('Network.setBlockedURLs', { urls: ['https://*'] });
  await session('nurse');
  await go('/Nurse/Dashboard/Index');
  await wait("!!window.CarePlusNurseCareDetails && !!document.querySelector('#requestRows tr')");
  await evaluate("localStorage.setItem('nabda-theme','light');localStorage.setItem('i18nextLng','en')");
  await go('/Nurse/Dashboard/Index');
  await wait("!!document.querySelector('#requestRows tr')");
  for (const width of [1440, 390]) {
    await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const language of ['en', 'ar']) {
      for (const theme of ['light', 'dark']) {
        await go('/Home/Master');
        await wait("!!document.querySelector('.careplus-navbar .nabda-language-switcher')");
        if (await evaluate("document.documentElement.lang") !== language) {
          await click('.careplus-navbar .nabda-language-switcher');
          await wait("document.documentElement.lang === " + JSON.stringify(language));
        }
        if (await evaluate("document.documentElement.dataset.theme") !== theme)
          await click('.careplus-navbar [data-theme-toggle]');
        await wait("document.documentElement.dataset.theme === " + JSON.stringify(theme));
        await go('/Nurse/Dashboard/Index');
        await wait("!!window.CarePlusNurseCareDetails && !!document.querySelector('#requestRows tr')");
        assert.equal(await evaluate("document.documentElement.lang"), language);
        assert.equal(await evaluate("document.documentElement.dataset.theme"), theme);
        assert.equal(await evaluate("document.querySelectorAll('.careplus-navbar, .portal-navbar, .nabda-language-switcher, [data-theme-toggle]').length"), 0);
        await page('requests');
        await wait("!!document.querySelector('#requestRows tr')");
        await evaluate(`(() => {
          const row = [...document.querySelectorAll('#requestRows tr')].find(r => r.textContent.includes('Test recipient'));
          if (!row) throw Error('Home request missing');
          row.querySelector('[data-action="details"]').click();
        })()`);
        await wait("document.querySelector('#requestDialog').open");
        assert.ok((await evaluate("document.querySelector('#dialogTitle').textContent")).includes('Test recipient'), 'Request title retains the recipient');
        const content = await evaluate("document.querySelector('#dialogBody').textContent");
        for (const value of ['Family contact','0791234567','family@example.test','Call before arrival'])
          assert.ok(content.includes(value), 'Missing ' + value);
        assert.ok(!content.includes('Not specified') && !content.includes('غير محدد'), 'Empty fields shown');
        assert.ok(content.includes(language === 'ar' ? 'المساعدة' : 'Meal preparation') || language === 'ar' && content.includes('تحضير الوجبات'));
        const surface = await evaluate("getComputedStyle(document.querySelector('#dialogBody .nurse-care-section')).backgroundColor");
        assert.equal(surface, theme === 'dark' ? 'rgb(21, 47, 61)' : 'rgb(255, 255, 255)');
        if (process.env.NURSE_CARE_SCREENSHOT && width === 1440 && language === 'ar' && theme === 'dark') {
          const shot = await command('Page.captureScreenshot', { format: 'png' });
          await writeFile(process.env.NURSE_CARE_SCREENSHOT, Buffer.from(shot.data, 'base64'));
        }
        await click('#requestDialog [data-close-dialog]');
        await evaluate(`(() => {
          const row = [...document.querySelectorAll('#requestRows tr')].find(r => r.textContent.includes('Companion recipient'));
          if (!row) throw Error('Companion request missing');
          row.querySelector('[data-action="details"]').click();
        })()`);
        await wait("document.querySelector('#requestDialog').open");
        const companion = await evaluate("document.querySelector('#dialogBody').textContent");
        for (const value of ['Pickup address','Clinic address','companion@example.test','Use the main entrance'])
          assert.ok(companion.includes(value), 'Missing ' + value);
        await click('#requestDialog [data-close-dialog]');
        await page('patient-care');
        await wait(`!!document.querySelector('#patientCards [data-action="patient-details"]')`);
        await click('#patientCards [data-action="patient-details"]');
        await wait("document.querySelector('#patientCareDialog').open");
        assert.ok((await evaluate("document.querySelector('#careDetail').textContent")).includes('companion@example.test'));
        await click('#patientCareDialog [data-close-patient-care]');
        await page('profile');
        await wait("!!document.querySelector('.care-services-dropdown summary')");
        assert.equal(await evaluate("document.querySelectorAll('.care-services-panel button').length"), 0);
        await wait("typeof window.CarePlusSaveNurseServices === 'function'");
        assert.equal(await evaluate("document.querySelectorAll('#profileForm [name=availability]').length"), 0);
        assert.ok(await evaluate("!!document.querySelector('#profileForm [name=workStart]')"), 'Working schedule remains editable');
        const picker = await evaluate("getComputedStyle(document.querySelector('.care-services-dropdown summary')).backgroundColor");
        assert.equal(picker, theme === 'dark' ? 'rgb(21, 47, 61)' : 'rgb(255, 255, 255)');
        await page('calendar');
        const visitDate = await evaluate("window.CarePlusData.list('careRequests').find(r => r.elderlyName === 'Companion recipient').date");
        await click('[data-nurse-calendar-date="' + visitDate + '"]');
        await wait("!!document.querySelector('.calendar-agenda-item')");
        if (theme === 'dark') assert.equal(await evaluate("getComputedStyle(document.querySelector('.calendar-agenda-item')).backgroundColor"), 'rgb(21, 47, 61)');
        console.log('PASS nurse details, navigation, calendar and service picker ' + language + ' ' + theme + ' ' + width);
      }
    }
  }
  await go('/Home/Master');
  await click('.careplus-navbar .nabda-language-switcher');
  await wait("document.documentElement.lang === 'en'");
  await go('/Nurse/Dashboard/Index');
  assert.equal(await evaluate("document.documentElement.lang"), 'en');
  assert.equal(await evaluate("document.documentElement.dataset.theme"), 'dark');
  console.log('PASS language toggle and theme persistence');
} finally {
  try { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {}
  await sleep(400); socket?.close(); browser.kill();
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-nurse-care-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

