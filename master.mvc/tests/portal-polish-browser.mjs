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
  async function checkLogoutHover() {
    const box = await evaluate(`(() => {
      const el = document.querySelector('.sidebar :is(.logout-link,.pharmacy-logout,.nurse-logout,.sidebar-logout)');
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    assert.ok(box, 'sidebar logout exists');
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...box });
    await sleep(400);
    const colors = await evaluate(`(() => {
      const el = document.querySelector('.sidebar :is(.logout-link,.pharmacy-logout,.nurse-logout,.sidebar-logout)');
      const css = getComputedStyle(el);
      return [css.color, css.backgroundColor];
    })()`);
    const luminance = color => {
      const values = color.match(/[0-9.]+/g).slice(0, 3).map(Number).map(v => {
        const c = v / 255;
        return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
      });
      return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
    };
    const [a, b] = colors.map(luminance).sort((x, y) => y - x);
    assert.ok((a + .05) / (b + .05) >= 4.5, 'logout hover contrast: ' + colors);
  }
  await command('Page.enable'); await command('Runtime.enable'); await command('Network.enable');
  await command('Network.setBlockedURLs', { urls: ['https://*'] });
  if (process.env.NURSE_THEME_ONLY !== '1') {
  await go('/services/Index');
  const logo = await evaluate("document.querySelector('.nabda-navbar-logo').getBoundingClientRect().width");
  assert.ok(logo <= 132, 'compact service logo');
  assert.ok(await evaluate("document.querySelector('.service-card').getBoundingClientRect().height <= 205"), 'compact cards');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.service-card .service-icon')).color"), 'rgb(0, 140, 149)', 'visible service icon');
  await session('doctor');
  await go('/Doctor/Dashboard/Index');
  await wait("document.documentElement.dataset.i18nReady === 'true' && !document.querySelector('.careplus-navbar, .portal-navbar, .nabda-language-switcher')");
  await evaluate("localStorage.setItem('nabda-theme','dark')");
  for (const width of [1440, 390]) {
    await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const language of ['en', 'ar']) {
      await evaluate("localStorage.setItem('i18nextLng'," + JSON.stringify(language) + ")");
      await go('/Doctor/Dashboard/Index');
      await wait("document.documentElement.lang === " + JSON.stringify(language) + " && document.documentElement.dataset.i18nReady === 'true'");
      await wait("!!document.querySelector('#patientList .patient-card')");
      assert.equal(await evaluate("document.documentElement.dataset.theme"), 'dark');
      assert.equal(await evaluate("document.querySelectorAll('.sidebar .nabda-language-switcher').length"), 0);
      await click('[data-page="schedule"]');
      await wait("!!document.querySelector('#page-schedule.active')");
      const colors = await evaluate("(() => {const el=document.querySelector('.break-fields');return [getComputedStyle(el).backgroundColor,getComputedStyle(el.querySelector('h3')).color]})()");
      assert.equal(colors[0], 'rgb(21, 47, 61)', 'break panel dark surface');
      await click('[data-page="patients"]');
      await wait("!!document.querySelector('#page-patients.active')");
      await wait("!!document.querySelector('.patient-card')");
      await wait("document.querySelector('#page-patients h1').textContent.trim() === " + JSON.stringify(language === 'ar' ? 'مرضاي' : 'My patients'));
      assert.equal(await evaluate("document.querySelectorAll('.careplus-navbar, .portal-navbar, .nabda-language-switcher').length"), 0);
      const patient = await evaluate("(() => {const el=document.querySelector('.patient-card');return [getComputedStyle(el).backgroundColor,getComputedStyle(el.querySelector('.patient-info b')).color]})()");
      assert.equal(patient[0], 'rgb(21, 47, 61)');
      assert.equal(patient[1], 'rgb(241, 247, 250)');
      await click('.patient-card .details-button');
      assert.equal(await evaluate("document.querySelector('.patient-card .details-button').getAttribute('aria-expanded')"), 'true');
      if (width === 1440 && language === 'ar' && process.env.PORTAL_POLISH_SCREENSHOT) {
        await sleep(600);
        const shot = await command('Page.captureScreenshot', { format: 'png' });
        await writeFile(process.env.PORTAL_POLISH_SCREENSHOT, Buffer.from(shot.data, 'base64'));
      }
      await click('[data-page="calendar"]');
      await wait("!!document.querySelector('#page-calendar.active')");
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.calendar-month-card')).backgroundColor"), 'rgb(21, 47, 61)');
      await evaluate("window.i18next.changeLanguage(" + JSON.stringify(language === 'ar' ? 'en' : 'ar') + ")");
      await wait("document.documentElement.lang === " + JSON.stringify(language === 'ar' ? 'en' : 'ar'));
      console.log('PASS doctor dark ' + language + ' ' + width);
    }
  }
  await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate("localStorage.setItem('nabda-theme','light')");
  await go('/Doctor/Dashboard/Index');
  await wait("!!document.querySelector('#patientList .patient-card')");
  await click('[data-page="patients"]');
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.patient-card')).backgroundColor"), 'rgb(21, 47, 61)');
  await evaluate("localStorage.setItem('nabda-theme','dark')");
  await go('/Doctor/Dashboard/Index');
  await checkLogoutHover();
  for (const [role, path] of [['nurse','/Nurse/Dashboard/Index'], ['pharmacy','/Pharmacy/Dashboard/Index'], ['admin','/Admin/Dashboard/Index']]) {
    await session(role); await go(path);
    await wait("document.documentElement.dataset.i18nReady === 'true'");
    assert.equal(await evaluate("document.querySelectorAll('.careplus-navbar, .portal-navbar, .nabda-language-switcher').length"), 0);
    await checkLogoutHover();
    console.log('PASS ' + role + ' navbar');
  }
  }
  await session('nurse');
  await go('/Home/Master');
  await command('Emulation.setDeviceMetricsOverride', { width: 958, height: 632, deviceScaleFactor: 1, mobile: false });
  for (const language of ['ar', 'en']) {
    await evaluate("(async () => { localStorage.setItem('nabda-theme','dark'); await window.i18next.changeLanguage(" + JSON.stringify(language) + "); return true; })()");
    await go('/Home/Master');
    await go('/Nurse/Dashboard/Index');
    try {
      await wait("document.documentElement.lang === " + JSON.stringify(language) + " && !!document.querySelector('#dashboardVisits .status.accepted')");
    } catch (error) {
      console.error('Nurse dashboard state', await evaluate("({lang:document.documentElement.lang, path:location.pathname, visits:document.querySelector('#dashboardVisits')?.textContent, requests:window.CarePlusData?.list('careRequests')?.map(r=>({service:r.service,status:r.status,nurse:r.assignedNurseId})), nurse:window.CarePlusAuth?.demoNurseAccount?.()?.nurseId})"));
      throw error;
    }
    const colors = await evaluate(`(() => {
      const css = selector => getComputedStyle(document.querySelector(selector));
      return {
        headers: [...document.querySelectorAll('#page-dashboard .dashboard-grid .panel-head')].map(el => getComputedStyle(el).backgroundColor),
        name: css('#dashboardVisits .patient-main b').color,
        detail: css('#dashboardVisits .patient-main small').color,
        status: [css('#dashboardVisits .status.accepted').backgroundColor, css('#dashboardVisits .status.accepted').color],
        link: css('#page-dashboard .quick-actions button').color,
        count: [css('#notificationCount').backgroundColor, css('#notificationCount').color]
      };
    })()`);
    assert.deepEqual(colors.headers, ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
    assert.equal(colors.name, 'rgb(241, 247, 250)');
    assert.equal(colors.detail, 'rgb(168, 190, 201)');
    assert.deepEqual(colors.status, ['rgb(20, 55, 41)', 'rgb(134, 239, 172)']);
    assert.equal(colors.link, 'rgb(101, 213, 220)');
    assert.deepEqual(colors.count, ['rgb(32, 70, 83)', 'rgb(161, 231, 235)']);
    console.log('PASS nurse dashboard dark ' + language);
  }
} finally {
  try { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); } catch {}
  await sleep(400); socket?.close(); browser.kill();
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-portal-polish-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
