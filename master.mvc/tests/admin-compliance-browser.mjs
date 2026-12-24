import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const { base, session, counts, pendingId } = JSON.parse(process.env.ADMIN_COMPLIANCE_TEST || '{}');
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
let executable;
for (const path of [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean)) {
  try { await access(path); executable = path; break; } catch {}
}
assert.ok(executable, 'Chrome or Edge required');
const profile = await mkdtemp(join(tmpdir(), 'nabda-compliance-test-'));
const browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label) {
  const end = Date.now() + 30000;
  while (Date.now() < end) { try { const value = await fn(); if (value) return value; } catch {} await sleep(100); }
  throw Error('Timed out: ' + label);
}
let socket;
try {
  const port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'Chrome');
  const target = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(t => t.type === 'page'), 'tab');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  let sequence = 0;
  const pending = new Map(), exceptions = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data), request = pending.get(message.id);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.fail(Error(message.error.message)); else request.ok(message.result);
  };
  const command = (method, params = {}) => new Promise((ok, fail) => {
    const id = ++sequence; pending.set(id, { ok, fail }); socket.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate(expression) {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  const wait = expression => until(() => evaluate(expression), expression);
  async function go(path) {
    await command('Page.navigate', { url: base + path });
    await wait(`location.pathname === ${JSON.stringify(path)} && document.documentElement.dataset.i18nReady === 'true'`);
  }
  await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable');
  await command('Network.setBlockedURLs', { urls: ['https://*'] });
  await command('Network.setCookie', { name: 'CarePlus.Mvc.Session', value: session, url: base });
  await command('Page.addScriptToEvaluateOnNewDocument', { source: "localStorage.setItem('i18nextLng','ar');localStorage.setItem('nabda-theme','dark');" });
  await go('/Admin/Dashboard/Index');
  await wait("window.NabdaAdminNavigation?.started && document.querySelectorAll('.shortcuts-panel a .shortcut-arrow svg').length === 6");
  const links = await evaluate("[...document.querySelectorAll('.shortcuts-panel a')].map(a=>a.textContent.trim())");
  assert.equal(links.length, 6);
  assert.ok(links.every(label => label.length > 1 && label !== '→'), 'quick links retain their labels');
  await wait("!!document.querySelector('#license-renewals tbody tr') && document.querySelector('#license-renewals [data-license-empty]')?.hidden === true");
  if (pendingId) {
    await wait(`!!document.querySelector('[data-review-license="${pendingId}"]')`);
    assert.equal(await evaluate("document.querySelector('#license-renewals select').value"), 'Pending');
  }
  await go('/Admin/Orders/Index');
  await wait("document.querySelector('[data-managed-orders] tr') && document.querySelector('[data-tab-count=pharmacy]')?.textContent !== '0'");
  assert.deepEqual(await evaluate("Object.fromEntries([...document.querySelectorAll('[data-tab-count]')].map(n=>[n.dataset.tabCount,Number(n.textContent)]))"),
    { store: counts.store, pharmacy: counts.pharmacy });
  await evaluate("document.querySelector('#pharmacy-tab').click()");
  await wait("document.querySelector('#pharmacy-tab').getAttribute('aria-selected') === 'true' && !!document.querySelector('[data-managed-orders] tr')");
  assert.deepEqual(exceptions, []);
  console.log('PASS: Arabic admin shortcuts, pending license and order tabs');
} finally {
  try { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {}
  await sleep(400); socket?.close(); browser.kill();
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-compliance-test-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
