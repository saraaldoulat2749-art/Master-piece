// Run through mvc-navigation-integration.py with MVC_BROWSER_TEST=1.
// Session cookies are passed via stdin and never written to a fixture file.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import assert from 'node:assert/strict';

let input = '';
for await (const chunk of process.stdin) input += chunk;
const { base, cookies, mockBootstrap, accounts } = JSON.parse(input);
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = await mkdtemp(join(tmpdir(), 'nabda-mvc-routes-'));
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--disable-background-networking',
  '--no-first-run', '--no-default-browser-check', '--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;
try {
  let port;
  for (let i = 0; i < 100; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); break; }
    catch { await delay(100); }
  }
  assert.ok(port, 'Chrome DevTools did not start');
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  let activeRole = null;
  const pending = new Map(), errors = [], failedRequests = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const entry = pending.get(message.id);
      if (entry) { pending.delete(message.id); message.error ? entry.reject(message.error) : entry.resolve(message.result); }
    } else if (message.method === 'Fetch.requestPaused' && mockBootstrap) {
      // Only the test browser substitutes bootstrap data. MVC pages and authentication remain real.
      const account = accounts[activeRole];
      const data = { users: account ? [account] : [], pharmacies: [], doctorProfiles: [], nurseProfiles: [],
        categories: [], appointments: [], products: [], careRequests: [], orders: [], notifications: [],
        professionalApplications: [], licenseRenewals: [] };
      if (account?.pharmacyId) data.pharmacies.push({ id: account.pharmacyId, userId: account.userId,
        name: 'MVC test pharmacy', status: 'Active', inventory: [] });
      command('Fetch.fulfillRequest', { requestId: message.params.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify(data)).toString('base64') }).catch(error => errors.push(String(error)));
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    } else if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
      failedRequests.push(`${message.params.response.status} ${new URL(message.params.response.url).pathname}`);
    }
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id; pending.set(key, { resolve, reject }); socket.send(JSON.stringify({ id: key, method, params }));
  });
  await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable');
  await command('Network.setBlockedURLs', { urls: ['https://*'] });
  if (mockBootstrap) await command('Fetch.enable', { patterns: [{ urlPattern: '*/api/user/bootstrap', requestStage: 'Request' }] });
  const evaluate = async expression => {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const waitFor = async expression => {
    for (let i = 0; i < 150; i++) {
      try { if (await evaluate(expression)) return; } catch { /* Navigation can replace the execution context. */ }
      await delay(100);
    }
    const state = await evaluate(`JSON.stringify({path:location.pathname,role:window.CarePlusServerAccount?.role,users:window.CarePlusData?.list('users')?.length,alert:document.querySelector('[role=alert]')?.textContent,nav:!!document.querySelector('.careplus-navbar')})`);
    throw new Error(`Timed out: ${expression}; state=${state}; requests=${failedRequests.slice(-5).join(' | ')}; errors=${errors.slice(-3).join(' | ')}`);
  };
  const navigate = async (path, selector) => {
    errors.length = 0;
    await command('Page.navigate', { url: base + path });
    await waitFor(`location.pathname === ${JSON.stringify(path)} && document.readyState !== 'loading' && !!document.querySelector(${JSON.stringify(selector)})`);
    // The app loads page scripts asynchronously after DOMContentLoaded.
    await waitFor('window.NabdaNavbarCountsLoaded === true');
  };
  const click = async (selector, destination) => {
    await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`);
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    if (destination) await waitFor(`location.pathname === ${JSON.stringify(destination)} && document.readyState !== 'loading'`);
  };
  const signIn = async role => {
    activeRole = role;
    await command('Network.clearBrowserCookies');
    if (role) await command('Network.setCookie', { name: 'CarePlus.Mvc.Session', value: cookies[role], url: base, httpOnly: true });
  };
  await signIn(null);
  await navigate('/Home/Master', '.careplus-navbar');
  await click('.careplus-navbar__links a[href="/About/Index"]', '/About/Index');
  await navigate('/Auth/Login', '[data-switch="register"]');
  await click('[data-switch="register"]', '/Auth/Register');
  await click('a[href="/Auth/Login"]', '/Auth/Login');
  console.log('PASS: public navbar and authentication navigation');
  await signIn('patient');
  await navigate('/Patient/Profile/Index', '.careplus-navbar');
  await click('.careplus-navbar__links a[href="/About/Index"]', '/About/Index');
  await click('[data-profile-link]', '/Patient/Profile/Index');
  console.log('PASS: patient profile navigation');
  for (const [role, path, button] of [
    ['doctor', '/Doctor/Dashboard/Index', '[data-page="appointments"]'],
    ['nurse', '/Nurse/Dashboard/Index', '[data-page="requests"]'],
    ['pharmacy', '/Pharmacy/Dashboard/Index', '[data-page="orders"]']
  ]) {
    await signIn(role);
    await navigate(path, '.sidebar .nav-link');
    await click(button);
    await waitFor(`!!document.querySelector(${JSON.stringify(button + '.active')})`);
    if (role === 'pharmacy') {
      await click('.sidebar a[href="/Pharmacy/Profile/Index"]', '/Pharmacy/Profile/Index');
      await waitFor('window.NabdaNavbarCountsLoaded === true');
    }
    console.log(`PASS: ${role} sidebar navigation`);
  }
  await signIn('admin');
  await navigate('/Admin/Dashboard/Index', '[data-admin-sidebar]');
  await click('[data-admin-sidebar] a[href="/Admin/ContactMessages/Index"]', '/Admin/ContactMessages/Index');
  await waitFor('!!document.querySelector(\'[data-admin-sidebar] a[href="/Admin/ContactMessages/Index"][aria-current="page"]\')');
  console.log('PASS: admin contact navigation and active sidebar');
} finally {
  socket?.close();
  browser.kill();
  await delay(800);
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-mvc-routes-')) {
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}
