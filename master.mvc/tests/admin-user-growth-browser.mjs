import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const { base, sessions, counts, dates } = JSON.parse(process.env.ADMIN_GROWTH_TEST || '{}');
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
  await go('/Admin/Dashboard/Index');
  await wait("window.NabdaAdminNavigation?.started && document.querySelectorAll('#user-growth-chart .growth-count').length === 6");
  const users = await evaluate("fetch('/api/user/bootstrap').then(r => r.json()).then(r => r.users)");
  for (const [email, date] of Object.entries(dates)) {
    const user = users.find(row => row.email === email);
    assert.ok(user, 'fixture account exists');
    assert.equal(user.createdAt, date, 'registration timestamp from SQL');
  }
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Amman', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const year = Number(parts.find(p => p.type === 'year').value);
  const month = Number(parts.find(p => p.type === 'month').value);
  const keys = Array.from({ length: 6 }, (_, i) => {
    const date = new Date(Date.UTC(year, month - 6 + i, 15));
    return date.toISOString().slice(0, 7);
  });
  const chartCounts = await evaluate("[...document.querySelectorAll('#user-growth-chart .growth-count')].map(x => Number(x.textContent))");
  assert.deepEqual(chartCounts, keys.map(key => counts[key] || 0), 'chart matches SQL monthly totals');
  assert.ok(chartCounts.filter(n => n > 0).length >= 3, 'fixture spans three months');
  await evaluate("window.__growthMarker = 1");
  await click('.side-nav a[href="/Admin/Users/Index"]');
  await wait("location.pathname === '/Admin/Users/Index' && !document.querySelector('.main-area[aria-busy]')");
  await click('.side-nav a[href="/Admin/Dashboard/Index"]');
  await wait("location.pathname === '/Admin/Dashboard/Index' && !document.querySelector('.main-area[aria-busy]') && document.querySelectorAll('#user-growth-chart .growth-count').length === 6");
  assert.equal(await evaluate('window.__growthMarker'), 1);
  assert.deepEqual(await evaluate("[...document.querySelectorAll('#user-growth-chart .growth-count')].map(x => Number(x.textContent))"), chartCounts);
  assert.deepEqual(exceptions, []);
  console.log('PASS six monthly account totals match SQL on load and after navigation');
} finally {
  try { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {}
  await sleep(400); socket?.close(); browser.kill();
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-portal-polish-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
