// Local browser regression check for the shared admin sidebar. No database required.
import { createServer } from 'node:http';
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';

const run = promisify(execFile);
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = resolve('wwwroot');
async function* razorViews(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* razorViews(path);
    else if (entry.name.endsWith('.cshtml')) yield path;
  }
}
const sidebarPartial = await readFile(resolve('Views/shared/_AdminSidebar.cshtml'), 'utf8');
assert.equal((sidebarPartial.match(/data-auth-toggle/g) || []).length, 1, 'Shared sidebar must have one logout action');
for await (const path of razorViews(resolve('Views/Admin'))) {
  const view = await readFile(path, 'utf8');
  assert.doesNotMatch(view, /data-auth-toggle/, `${path} must use the shared logout action`);
}
const bundles = Object.fromEntries(await Promise.all(['en', 'ar'].map(async lang => [lang, {
  common: JSON.parse(await readFile(join(root, 'i18n', lang, 'common.json'), 'utf8')),
  admin: JSON.parse(await readFile(join(root, 'i18n', lang, 'admin.json'), 'utf8'))
}])));
const assets = new Map([
  ['/css/Admin/admin.css', ['css/Admin/admin.css', 'text/css']],
  ['/css/Admin/theme.css', ['css/Admin/theme.css', 'text/css']],
  ['/controllers/Admin/dashboard-ui.js', ['js/controllers/Admin/dashboard-ui.js', 'text/javascript']],
  ['/controllers/Admin/admin-nav.js', ['js/controllers/Admin/admin-nav.js', 'text/javascript']]
]);
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const asset = assets.get(url.pathname);
  if (asset) {
    res.setHeader('Content-Type', asset[1]); res.end(await readFile(join(root, asset[0]))); return;
  }
  if (!url.pathname.startsWith('/Admin/')) { res.writeHead(404).end(); return; }
  const lang = url.searchParams.get('lang') === 'ar' ? 'ar' : 'en';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head>
    <link rel="stylesheet" href="/css/Admin/admin.css"><link rel="stylesheet" href="/css/Admin/theme.css"></head>
    <body class="admin-unified admin-dashboard"><div class="admin-layout"><aside class="sidebar"><nav class="side-nav">
    ${[['index.html','Dashboard'],['Users/index.html','Users'],['Appointments/index.html','Appointments'],['Products/index.html','Products']].map(([url, label]) =>
      `<a href="/Admin/${url}"><span>▦</span><span>${label}</span></a>`).join('')}
    </nav><div class="sidebar-bottom"><a href="/Home/Master.html" class="sidebar-logout logout-link" data-auth-toggle>Log out</a></div></aside></div><script>const bundles=${JSON.stringify(bundles[lang])};
    window.NabdaI18n={t:(key,{ns})=>key.split('.').reduce((v,k)=>v?.[k],bundles[ns]) || key};</script>
    <script src="/controllers/Admin/dashboard-ui.js"></script><script src="/controllers/Admin/admin-nav.js"></script>
    <script>const links=[...document.querySelectorAll('.side-nav a')];
    const logout=document.querySelector('.sidebar-logout');
    const logoutStyle=getComputedStyle(logout);
    const visibleLogout=document.querySelectorAll('.sidebar [data-auth-toggle]').length===1 &&
      logoutStyle.display==='flex' && logoutStyle.alignItems==='center' && logoutStyle.justifyContent==='center' &&
      logout.getBoundingClientRect().height>=40;
    const active=links.find(a=>a.classList.contains('active'));
    const activeStyle=active && getComputedStyle(active);
    const valid=visibleLogout && activeStyle && activeStyle.backgroundColor!=='rgba(0, 0, 0, 0)' && links.length===11 && links.every(a=>{const label=a.querySelector('.nav-label'), icon=a.querySelector('.nav-icon');
      return a.children.length===2 && icon?.querySelector('svg') && label?.textContent.trim() &&
        label.getBoundingClientRect().width>60 && getComputedStyle(label).display==='block';});
    document.body.dataset.sidebarCheck=valid?'passed':'failed';</script></body></html>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
try {
  for (const lang of ['en', 'ar']) {
    const profile = await mkdtemp(join(tmpdir(), 'nabda-sidebar-'));
    try {
      const { stdout } = await run(chrome, ['--headless=new', '--disable-gpu', '--disable-background-networking',
        '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--dump-dom',
        `http://127.0.0.1:${port}/Admin/index.html?lang=${lang}`], { timeout: 30000, windowsHide: true, maxBuffer: 4e6 });
      assert.match(stdout, /data-sidebar-check="passed"/, `${lang} sidebar layout failed`);
      console.log(`PASS: ${lang} admin sidebar`);
    } finally {
      if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-sidebar-'))
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
} finally { await new Promise(resolve => server.close(resolve)); }
