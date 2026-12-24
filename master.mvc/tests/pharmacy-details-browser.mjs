import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const { base, sessions } = JSON.parse(process.env.PHARMACY_DETAILS_TEST || '{}');
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
let executable;
for (const path of [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean)) {
  try { await access(path); executable = path; break; } catch {}
}
assert.ok(executable, 'Chrome or Edge required');
const profile = await mkdtemp(join(tmpdir(), 'nabda-pharmacy-details-'));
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
  await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable');
  await command('Network.setBlockedURLs', { urls: ['https://*'] });
  await session('pharmacy');
  await go('/Home/Master');
  await go('/Pharmacy/Dashboard/Index');
  await evaluate("localStorage.setItem('nabda-theme','dark'); window.i18next.changeLanguage('ar')");
  await go('/Home/Master');
  await go('/Pharmacy/Dashboard/Index');
  await wait("document.documentElement.dataset.theme === 'dark' && document.documentElement.lang === 'ar'");
  await click('[data-page="medicines"]');
  await click('#medicineRows [data-view-medicine]');
  await wait("!document.querySelector('#medicineDetailsDialog').hidden");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#medicineDetailsDialog .medicine-details-content')).backgroundColor"), 'rgb(21, 47, 61)');
  assert.ok((await evaluate("document.querySelector('#medicineDetailsBody').textContent")).includes('الشركة المصنعة'));
  await click('#closeMedicineDetailsButton');
  await click('[data-page="inventory"]');
  await click('#view-inventory .cp-table-details-button');
  await wait("!!document.querySelector('#view-inventory .cp-table-modal[open]')");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#view-inventory .cp-table-modal')).backgroundColor"), 'rgb(21, 47, 61)');
  assert.ok((await evaluate("document.querySelector('#view-inventory .cp-table-modal').textContent")).includes('حالة المخزون'));
  await evaluate("(() => { const form=document.querySelector('#view-inventory .cp-table-modal[open] .stock-editor'); form.querySelector('input').value='39'; form.requestSubmit(); })()");
  await wait("!!document.querySelector('#toast.show')");
  const toast = await evaluate("document.querySelector('#toast').textContent");
  assert.ok(toast.includes('تم تحديث كمية المخزون'), 'Stock save: ' + toast);
  await evaluate("document.querySelector('#view-inventory .cp-table-modal[open] .cp-table-modal-footer button')?.click()");
  await click('[data-page="orders"]');
  await click('#orderRows [data-order-details]');
  await wait("document.querySelector('#pharmacyOrderDialog').open");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#pharmacyOrderDialog .order-detail-grid > div')).backgroundColor"), 'rgb(16, 37, 48)');
  assert.ok((await evaluate("document.querySelector('#pharmacyOrderContent').textContent")).includes('معلومات العميل'));
  assert.equal(await evaluate("document.querySelector('#pharmacyOrderActions option[value=Accepted]').textContent"), 'مقبول');
  console.log('PASS pharmacy detail dialogs, Arabic labels, dark surfaces and stock save');
} finally {
  try { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {}
  await sleep(400); socket?.close(); browser.kill();
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-pharmacy-details-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
