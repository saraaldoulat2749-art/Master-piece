// Run against a local Nabda host: node tests/services-navbar-browser.mjs http://127.0.0.1:5281
import { spawn } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const base = process.argv[2] || 'http://127.0.0.1:5281';
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const candidates = [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean);
let executable;
for (const candidate of candidates) {
  try { await access(candidate); executable = candidate; break; } catch {}
}
if (!executable) throw Error('Chrome or Edge is required');
const profile = await mkdtemp(join(tmpdir(), 'nabda-services-nav-'));
const browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run',
  '--disable-background-networking', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(action, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const value = await action(); if (value) return value; } catch {}
    await delay(100);
  }
  throw Error('Timed out: ' + label);
}
let socket;
try {
  const port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'Chrome');
  const target = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json())
    .find(item => item.type === 'page'), 'browser tab');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map(), exceptions = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    }
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(Error(message.error.message)); else entry.resolve(message.result);
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id; pending.set(key, { resolve, reject });
    socket.send(JSON.stringify({ id: key, method, params }));
  });
  async function evaluate(expression) {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  async function wait(expression, label) { return until(() => evaluate(expression), label); }
  async function go(path) {
    exceptions.length = 0;
    await command('Page.navigate', { url: base + path });
    await wait('location.pathname === ' + JSON.stringify(path.split('?')[0]) +
      ' && document.documentElement.dataset.i18nReady === "true" && !!document.querySelector(".careplus-navbar")', path);
  }
  async function click(selector) {
    const point = await evaluate('(() => { const el = document.querySelector(' + JSON.stringify(selector) +
      '); if (!el) return null; el.scrollIntoView({block:"center"}); const r=el.getBoundingClientRect();' +
      'return {x:r.x+r.width/2,y:r.y+r.height/2}; })()');
    assert.ok(point, selector);
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
    await command('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
    await command('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
  }
  const navbar = 'JSON.stringify([...document.querySelectorAll(".careplus-navbar__links a")].map(a=>[a.dataset.i18n,a.getAttribute("href")]))';
  const mobileRow = '(() => {const a=document.querySelector(".careplus-navbar__brand").getBoundingClientRect();' +
    'const b=document.querySelector(".careplus-navbar__menu-button").getBoundingClientRect();' +
    'return Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<12;})()';
  await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable');
  await command('Network.setBlockedURLs', { urls: ['https://*'] });
  for (const width of [1440, 390]) for (const language of ['en', 'ar']) {
    await command('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: width < 600 });
    await command('Network.setCookie', { name: 'i18nextLng', value: language, url: base });
    const script = await command('Page.addScriptToEvaluateOnNewDocument', {
      source: 'try { localStorage.setItem("i18nextLng",' + JSON.stringify(language) + '); } catch {}'
    });
    await go('/Home/Master');
    const expected = await evaluate(navbar);
    if (width < 600) {
      assert.ok(await evaluate(mobileRow), 'home mobile navbar row');
      await click('.careplus-navbar__menu-button');
      await wait('document.querySelector(".careplus-navbar__toggle").checked', 'mobile menu open');
      await wait('getComputedStyle(document.querySelector(".careplus-navbar__links")).opacity === "1"', 'mobile menu visible');
      await click('.careplus-navbar__links a[data-i18n="nav.contact"]');
      await wait('location.pathname === "/Contact/Index"', 'mobile contact navigation');
    }
    if (process.env.NABDA_CAPTURE_DIR) {
      await go('/Services/Index');
      await wait('getComputedStyle(document.querySelector(".service-card")).opacity === "1" && ' +
        'getComputedStyle(document.querySelector(".services-header")).opacity === "1"', 'service card reveal');
      await delay(1100);
      const capture = await command('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(process.env.NABDA_CAPTURE_DIR, 'services-' + language + '-' + width + '.png'),
        Buffer.from(capture.data, 'base64'));
    }
    for (const path of ['/Services/Index', '/About/Index', '/Contact/Index', '/CareRequests/Index',
      '/Pharmacy/Search/Index', '/Store/Index']) {
      await go(path);
      assert.equal(await evaluate(navbar), expected, 'navbar ' + path);
      assert.equal(await evaluate('document.querySelectorAll(".careplus-navbar").length'), 1, 'one navbar ' + path);
      assert.equal(await evaluate('getComputedStyle(document.querySelector("#nav-container")).position'), 'sticky', 'sticky ' + path);
      assert.equal(await evaluate('document.documentElement.lang'), language, 'language ' + path);
      if (width < 600) assert.ok(await evaluate(mobileRow), 'mobile navbar row ' + path);
    }
    for (const [name, target] of [['Appointments','/Patient/Appointments/Index'],
      ['Medicine','/Pharmacy/Search/Index'], ['Store','/Store/Index'], ['Elderly','/CareRequests/Index']]) {
      await go('/Services/Index');
      const card = '.service-card[href="/Services/' + name + '"]';
      await evaluate('document.querySelector(' + JSON.stringify(card) + ').scrollIntoView({block:"center"})');
      await wait('!!document.querySelector(' + JSON.stringify(card + '.visible') + ')', name + ' visible');
      const icon = await evaluate('(() => {const card=document.querySelector(' + JSON.stringify(card) +
        '), icon=card.querySelector(".service-icon"), title=card.querySelector("h2");' +
        'const a=icon.getBoundingClientRect(), b=title.getBoundingClientRect();' +
        'return !!icon.querySelector("svg") && a.width>0 && Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<5;})()');
      assert.ok(icon, name + ' icon beside title');
      await click(card);
      await wait('location.pathname === "/Services/' + name + '" && !!document.querySelector(".detail-hero")', name + ' detail');
      assert.equal(await evaluate(navbar), expected, 'detail navbar ' + name);
      const href = await evaluate('document.querySelector("#detail-content .button.primary").getAttribute("href")');
      const destination = new URL(href, base);
      if (name === 'Appointments') {
        assert.equal(destination.pathname, '/Auth/Login');
        assert.equal(new URL(destination.searchParams.get('returnTo')).pathname, target);
        await click('#detail-content .button.primary');
        await wait('location.pathname === "/Auth/Login" && !!document.querySelector("#login-form")', 'appointment sign-in');
        assert.equal(await evaluate('new URLSearchParams(location.search).get("returnTo")'), base + target);
      } else {
        assert.equal(destination.pathname, target);
        await click('#detail-content .button.primary');
        await wait('location.pathname === ' + JSON.stringify(target), name + ' service');
      }
    }
    await command('Page.removeScriptToEvaluateOnNewDocument', { identifier: script.identifier });
    console.log('PASS ' + language + ' ' + width + 'px: shared navigation and all four service cards');
  }
  // Optional session from the isolated test database.
  if (process.env.NABDA_TEST_SESSION) {
    await command('Network.setCookie', { name: 'CarePlus.Mvc.Session', value: process.env.NABDA_TEST_SESSION,
      url: base, httpOnly: true, path: '/' });
    for (const [name, target] of [['Appointments', '/Patient/Appointments/Index'],
      ['Medicine', '/Pharmacy/Search/Index'], ['Store', '/Store/Index'], ['Elderly', '/CareRequests/Index']]) {
      await go('/Services/' + name);
      await wait('window.CarePlusServerAccount?.role === "user" && !!document.querySelector("#detail-content .button.primary")',
        'patient session ' + name);
      assert.ok(await evaluate(mobileRow), 'signed-in mobile navbar row ' + name);
      if (name === 'Appointments') {
        await click('[data-profile-trigger]');
        await wait('document.querySelector("[data-profile-trigger]").getAttribute("aria-expanded") === "true"',
          'patient profile menu');
        await click('[data-profile-trigger]');
      }
      await wait('document.querySelector("#detail-content .button.primary").pathname === ' + JSON.stringify(target),
        'patient service link ' + name);
      await click('#detail-content .button.primary');
      await wait('location.pathname === ' + JSON.stringify(target) + ' && !!document.querySelector(".careplus-navbar")',
        'patient service page ' + name);
    }
    for (const action of ['HomeCare', 'HospitalCompanion']) {
      await go('/CareRequests/Index');
      await wait('window.CarePlusServerAccount?.role === "user"', 'patient care options');
      await click('.service-choice[href="/CareRequests/' + action + '"]');
      await wait('location.pathname === "/CareRequests/' + action + '" && !!document.querySelector(".careplus-navbar")',
        'care option ' + action);
    }
    console.log('PASS authenticated patient: all four services and both care options');
  }
} finally {
  socket?.close();
  browser.kill();
  await delay(500);
  if (dirname(resolve(profile)) === resolve(tmpdir()) && profile.includes('nabda-services-nav-')) {
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
