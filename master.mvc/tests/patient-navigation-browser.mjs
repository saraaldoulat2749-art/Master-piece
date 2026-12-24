import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

let input = '';
for await (const chunk of process.stdin) input += chunk;
const { base, emails, password } = JSON.parse(input);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Local test host required');
const candidates = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'];
let executable;
for (const path of candidates) { try { await access(path); executable = path; break; } catch {} }
if (!executable) throw Error('Chrome or Edge required');
const profile = await mkdtemp(join(tmpdir(), 'nabda-patient-nav-'));
const browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions',
  '--disable-background-networking', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { const value = await fn(); if (value) return value; } catch {} await delay(100); }
  throw Error('Browser wait timed out');
}
let socket, failures = 0;
function check(name, ok, detail = '') {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' ' + detail));
  if (!ok) failures++;
}
try {
  const port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
  const target = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
    .find(p => p.type === 'page' && p.webSocketDebuggerUrl));
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  let sequence = 0, pausedCatalogRequest;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data), entry = pending.get(message.id);
    if (message.method === 'Fetch.requestPaused') {
      pausedCatalogRequest = message.params.requestId;
      return;
    }
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.fail(Error(message.error.message)); else entry.ok(message.result);
  };
  const command = (method, params = {}) => new Promise((ok, fail) => {
    const id = ++sequence; pending.set(id, { ok, fail }); socket.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate(expression) {
    const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  async function go(path) {
    await command('Page.navigate', { url: base + path });
    await until(() => evaluate(`location.pathname === ${JSON.stringify(path.split('?')[0])} && !!window.CarePlusApi`));
  }
  async function home() {
    await go('/Home/Master');
    await until(() => evaluate(`window.CarePlusServerAccount?.role === 'user' &&
      !!document.querySelector('.careplus-navbar [data-authenticated-tools]:not([hidden])')`));
  }
  async function click(selector) {
    await until(() => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`));
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
  }
  async function arrived(path, extra = 'true') {
    try {
      await until(() => evaluate(`location.pathname === ${JSON.stringify(path)} &&
        window.CarePlusServerAccount?.role === 'user' && (${extra})`), 5000);
      await delay(750);
      return await evaluate(`location.pathname === ${JSON.stringify(path)} && (${extra})`);
    } catch { return false; }
  }
  await command('Page.enable');
  for (const [index, email] of emails.entries()) {
    await command('Network.clearBrowserCookies');
    await go('/About/Index');
    const status = await evaluate(`(async () => {
      const csrf=await (await fetch('/api/auth/antiforgery')).json();
      return (await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',
        'X-CSRF-TOKEN':csrf.token},body:JSON.stringify({email:${JSON.stringify(email)},password:${JSON.stringify(password)}})})).status;
    })()`);
    if (status !== 200) throw Error('Login failed: ' + status);
    const label = index ? 'stale onboarding' : 'normal';
    for (const [name, selector, path, extra] of [
      ['cart', '.careplus-navbar a[href*="cart=open"]', '/Store/Index', "!!document.querySelector('#cart-drawer.open')"],
      ['favorites', '.careplus-navbar a[href*="favorites=show"]', '/Store/Index', "location.search.includes('favorites=show')"],
    ]) {
      await home(); await click(selector);
      check(label + ' ' + name, await arrived(path, extra), await evaluate('location.pathname'));
    }
    // Hold the real catalog response to reproduce slow or interrupted SQL reads.
    await command('Fetch.enable', { patterns: [{ urlPattern: '*/api/store/catalog*', requestStage: 'Request' }] });
    try {
      await go('/Store/Index?cart=open');
      await until(() => pausedCatalogRequest);
      await until(() => evaluate(`!!document.querySelector('#cart-drawer.open') &&
        !!document.querySelector('.careplus-navbar a[href*="favorites=show"]')`));
      check(label + ' cart opens before catalog completes', true);
      await evaluate(`window.__storeDocumentMarker = 'same-document'; true`);
      await click('#cart-close');
      await click('.careplus-navbar a[href*="favorites=show"]');
      check(label + ' favorites does not reload pending catalog', await evaluate(
        `window.__storeDocumentMarker === 'same-document' && location.search.includes('favorites=show')`));
    } finally {
      if (pausedCatalogRequest) await command('Fetch.continueRequest', { requestId: pausedCatalogRequest });
      pausedCatalogRequest = undefined;
      await command('Fetch.disable');
    }
    const catalogOk = await evaluate(`fetch('/api/store/catalog').then(async r => r.ok &&
      Array.isArray((await r.json()).products))`);
    check(label + ' catalog API succeeds after navigation', catalogOk);
    await home(); await click('[data-profile-trigger]'); await click('[data-profile-link]');
    check(label + ' profile', await arrived('/Patient/Profile/Index'), await evaluate('location.pathname'));
    await home(); await click('#careplus-notification-widget .cpn-trigger');
    await click('#careplus-notification-widget .cpn-popover-foot a');
    check(label + ' notifications', await arrived('/Notifications/Index'), await evaluate('location.pathname'));
    await home(); await click('#careplus-notification-widget .cpn-trigger');
    await click('#careplus-notification-widget .cpn-item[data-notification-id]');
    check(label + ' notification record', await arrived('/Patient/Profile/Index',
      "new URLSearchParams(location.search).get('orderId')?.startsWith('s-')"), await evaluate('location.pathname + location.search'));
    await go('/Pharmacy/Search/Index');
    if (await arrived('/Pharmacy/Search/Index', "!!document.querySelector('#pharmacySearchForm')")) {
      await evaluate(`document.querySelector('#medicine').value='Panadol';
        document.querySelector('#pharmacySearchForm').requestSubmit(); true`);
      check(label + ' pharmacy search', await arrived('/Pharmacy/Search/Results', "location.search.includes('medicine=Panadol')"),
        await evaluate('location.pathname'));
    } else check(label + ' pharmacy search', false, await evaluate('location.pathname'));
  }
  if (failures) process.exitCode = 1;
} finally {
  socket?.close(); browser.kill();
  await new Promise(r => { if (browser.exitCode !== null) r(); else { browser.once('exit', r); setTimeout(r, 3000); } });
  if (resolve(profile).startsWith(resolve(tmpdir()) + sep + 'nabda-patient-nav-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
}
