// Exercise real i18next switching across a public page and an admin page.
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const root = resolve('wwwroot');
const assets = new Map([
  ['/controllers/shared/i18n.js', 'js/controllers/shared/i18n.js'],
  ['/controllers/Admin/admin-nav.js', 'js/controllers/Admin/admin-nav.js'],
  ...['i18next.min.js', 'i18next-http-backend.min.js', 'i18next-browser-language-detector.min.js']
    .map(name => [`/lib/i18next/${name}`, `lib/i18next/${name}`]),
  ...['en', 'ar'].flatMap(lang => ['common', 'admin', 'admin-ui', 'home', 'doctor', 'nurse', 'pharmacy', 'customer'].map(ns =>
    [`/i18n/${lang}/${ns}.json`, `i18n/${lang}/${ns}.json`]))
]);
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (assets.has(url.pathname)) {
    res.setHeader('Content-Type', url.pathname.endsWith('.json') ? 'application/json' : 'text/javascript');
    res.end(await readFile(join(root, assets.get(url.pathname)))); return;
  }
  const phase = Number(url.searchParams.get('phase') || 1);
  const admin = phase === 2;
  const role = phase >= 4;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html><head>
    <script src="/lib/i18next/i18next.min.js"></script>
    <script src="/lib/i18next/i18next-http-backend.min.js"></script>
    <script src="/lib/i18next/i18next-browser-language-detector.min.js"></script>
    <script src="/controllers/shared/i18n.js"></script></head><body>
    ${admin ? '<div class="admin-layout"><aside class="sidebar"><nav class="side-nav"></nav></aside><main class="main-area"><header class="topbar"></header></main></div>' :
      role ? `<aside class="sidebar">${phase === 5 ? '<button class="nurse-mobile-menu">Menu</button>' : ''}<nav class="nav"></nav></aside><main>${phase === 5 ? '' : '<div class="mobile-toolbar"></div>'}</main>` :
      '<header class="careplus-navbar"><div class="careplus-navbar__actions"><div class="careplus-navbar__quick-actions"></div></div></header>'}
    <span data-i18n="nav.dashboard">Dashboard</span>
    <script>window.testReady=window.NabdaI18nInitialize();</script></body></html>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const profile = await mkdtemp(join(tmpdir(), 'nabda-language-'));
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run',
  '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore', windowsHide: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;
try {
  let port;
  for (let i=0; i<100 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch {}
    if (!port) await sleep(100);
  }
  assert.ok(port, 'Chrome did not start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen=resolve; socket.onerror=reject; });
  let id=0; const pending=new Map();
  socket.onmessage = event => { const msg=JSON.parse(event.data), item=pending.get(msg.id); if (!item) return;
    pending.delete(msg.id); clearTimeout(item.timer); msg.error ? item.reject(Error(msg.error.message)) : item.resolve(msg.result); };
  const command = (method, params={}) => new Promise((resolve,reject) => {
    const number=++id; const timer=setTimeout(()=>{pending.delete(number);reject(Error(`Timed out: ${method}`));},8000);
    pending.set(number,{resolve,reject,timer}); socket.send(JSON.stringify({id:number,method,params}));
  });
  const evaluate = async expression => { const result=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails) throw Error(result.exceptionDetails.text); return result.result.value; };
  const wait = async expression => { for(let i=0;i<100;i++){try{if(await evaluate(expression)) return;}catch{} await sleep(100);}
    throw Error(`Page did not reach ${expression}`); };
  const base=`http://127.0.0.1:${server.address().port}`;
  await command('Page.enable'); await command('Runtime.enable');
  await command('Page.navigate',{url:base+'/?phase=1'});
  await wait(`document.documentElement.dataset.i18nReady==='true' && !!document.querySelector('.careplus-navbar .nabda-language-switcher')`);
  await evaluate(`document.querySelector('.nabda-language-switcher').click()`);
  await wait(`document.documentElement.lang==='ar' && document.documentElement.dir==='rtl'`);
  await command('Page.navigate',{url:base+'/Admin/index.html?phase=2'});
  await wait(`location.pathname.includes('/Admin/') && document.documentElement.dataset.i18nReady==='true'`);
  assert.equal(await evaluate(`document.documentElement.lang==='ar' && !document.querySelector('.nabda-language-switcher, .portal-navbar, .careplus-navbar')`),true);
  await command('Page.navigate',{url:base+'/?phase=3'});
  await wait(`location.pathname==='/' && document.documentElement.dataset.i18nReady==='true' && !!document.querySelector('.careplus-navbar .nabda-language-switcher')`);
  await evaluate(`document.querySelector('.nabda-language-switcher').click()`);
  await wait(`document.documentElement.lang==='en' && document.documentElement.dir==='ltr'`);
  assert.equal(await evaluate(`document.querySelectorAll('.nabda-language-switcher').length`),1);
  for (const [phase,path] of [[4,'/Doctor/Index'],[5,'/Nurse/Index'],[6,'/Pharmacy/Dashboard/Index']]) {
    await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
    await command('Page.navigate',{url:base+path+'?phase='+phase});
    await wait("location.pathname === " + JSON.stringify(path) + " && document.documentElement.dataset.i18nReady==='true'");
    assert.equal(await evaluate("document.documentElement.lang === 'en' && !document.querySelector('.portal-navbar, .careplus-navbar, .nabda-language-switcher')"),true);
    await command('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    assert.equal(await evaluate("document.querySelectorAll('.portal-navbar, .careplus-navbar, .nabda-language-switcher').length"),0);
  }
  console.log('PASS: language switching and persistence across public/admin and responsive professional navigation');
} finally {
  try { if(socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify({id:99999,method:'Browser.close'})); } catch {}
  await sleep(500); socket?.close(); child.kill();
  await new Promise(resolve => server.close(resolve));
  if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-language-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
