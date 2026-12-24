import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const { base, sessions } = JSON.parse(process.env.PORTAL_POLISH_TEST || '{}');
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
let executable;
for (const path of [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean)) {
  try { await access(path); executable = path; break; } catch {}
}
assert.ok(executable, 'Chrome or Edge required');
const profile = await mkdtemp(join(tmpdir(), 'nabda-portal-polish-'));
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
  const exceptions = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data), request = pending.get(message.id);
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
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
  await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable');
  await command('Network.setBlockedURLs', { urls: ['https://*'] });
  await session('admin');
  await go('/Admin/Nurses/Index');
  await wait('window.NabdaAdminNavigation?.started === true');
  await evaluate("window.__adminDocumentMarker = 'retained'");
  const checkPage = async (controller, selector) => {
    const path = '/Admin/' + controller + '/Index';
    await click('.side-nav a[href="' + path + '"]');
    await wait("location.pathname === " + JSON.stringify(path) + " && !!document.querySelector(" + JSON.stringify(selector) + ") && !document.querySelector('.topbar, .main-area[aria-busy]')");
    assert.equal(await evaluate('window.__adminDocumentMarker'), 'retained', controller + ' must not reload the document');
    assert.equal(await evaluate("document.querySelectorAll('.side-nav a[aria-current=page]').length"), 1, 'one active section');
    assert.equal(await evaluate("[...document.querySelectorAll('.topbar-copy')].filter(x=>x.getClientRects().length).length"), 0, 'no duplicate title');
    console.log('PASS navigation', controller);
  };
  await checkPage('Doctors', '[data-provider-rows]');
  await wait("!!document.querySelector('[data-provider-search]') && !!window.CarePlusData");
  await checkPage('Users', '[data-table-body]');
  await evaluate("document.querySelector('[data-search]').value='test'; document.querySelector('[data-search]').dispatchEvent(new Event('input',{bubbles:true}))");
  await checkPage('Orders', '[data-admin-page="orders"]');
  await checkPage('Appointments', '[data-admin-page="appointments"]');
  await checkPage('CareRequests', '[data-admin-page="careRequests"]');
  await checkPage('Products', '[data-admin-page="products"]');
  await checkPage('Revenue', '#finance-metrics');
  await checkPage('ContactMessages', '#admin-contact-list');
  await checkPage('Dashboard', '[data-admin-page="dashboard"]');
  await checkPage('Pharmacies', '[data-admin-page="pharmacies"]');
  await checkPage('Nurses', '[data-provider-rows]');
  await command('Page.navigateToHistoryEntry', { entryId: (await command('Page.getNavigationHistory')).entries.at(-2).id });
  await wait("location.pathname === '/Admin/Pharmacies/Index' && !!document.querySelector('[data-admin-page=pharmacies]') && !document.querySelector('.main-area[aria-busy]')");
  assert.equal(await evaluate('window.__adminDocumentMarker'), 'retained', 'back uses same document');
  await command('Page.navigateToHistoryEntry', { entryId: (await command('Page.getNavigationHistory')).entries.at(-1).id });
  await wait("location.pathname === '/Admin/Nurses/Index' && !!document.querySelector('[data-provider-rows]') && !document.querySelector('.main-area[aria-busy]')");
  assert.equal(await evaluate('window.__adminDocumentMarker'), 'retained', 'forward uses same document');
  assert.equal(await evaluate("!!document.querySelector('[data-add-provider]')"), false, 'nurse creation is unavailable');
  assert.deepEqual(exceptions, [], 'no uncaught browser errors');
  console.log('PASS history and nurse directory');
} finally {
  try { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {}
  await sleep(400); socket?.close(); browser.kill();
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-portal-polish-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
