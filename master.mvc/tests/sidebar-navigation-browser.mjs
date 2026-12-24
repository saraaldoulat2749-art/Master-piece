// Browser checks for role sidebars, including older rendered labels.
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const views = { nurse: 'Views/Nurse/index.cshtml', doctor: 'Views/Doctor/index.cshtml',
  pharmacy: 'Views/Pharmacy/dashboard.cshtml', profile: 'Views/Pharmacy/profile.cshtml' };
const css = {
  nurse: ['Doctor/dashboard.css', 'Nurse/nurse.css', 'Doctor/calendar.css', 'Admin/theme.css', 'Admin/dashboard-ui.css', 'shared/admin-dashboard-compat.css', 'Nurse/responsive.css'],
  doctor: ['Doctor/dashboard.css', 'Doctor/dashboard-polish.css', 'Doctor/calendar.css', 'Admin/theme.css', 'Admin/dashboard-ui.css', 'shared/admin-dashboard-compat.css'],
  pharmacy: ['Pharmacy/dashboard.css', 'Admin/theme.css', 'Admin/dashboard-ui.css', 'shared/admin-dashboard-compat.css'],
  profile: ['Pharmacy/dashboard.css', 'Admin/theme.css', 'Admin/dashboard-ui.css', 'shared/admin-dashboard-compat.css'],
  admin: ['Admin/admin.css', 'Admin/theme.css', 'Admin/dashboard-ui.css']
};
const allowed = new Set([...Object.values(css).flat(), 'shared/responsive-overrides.css', 'shared/sidebar-navigation.css']);
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/css/')) {
    const file = url.pathname.slice(5);
    if (!allowed.has(file)) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', 'text/css'); res.end(await readFile(resolve('wwwroot/css', file))); return;
  }
  const lang = url.searchParams.get('lang') === 'ar' ? 'ar' : 'en';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (url.pathname === '/') {
    res.end(`<!doctype html><body><script>
      const results=[]; addEventListener('message',e=>{if(e.data?.sidebarCheck){results.push(e.data.sidebarCheck);if(results.length===30) document.body.dataset.result=results.every(x=>x==='pass')?'pass':'fail';}});
      for(const role of ['nurse','doctor','pharmacy','profile','admin']) for(const width of [375,768,1440]) for(const legacy of [0,1]) {
        const frame=document.createElement('iframe');frame.width=width;frame.height=800;frame.src='/frame?role='+role+'&width='+width+'&legacy='+legacy+'&lang=${lang}';document.body.append(frame);
      }</script></body>`); return;
  }
  const role = url.searchParams.get('role');
  if (!css[role]) { res.writeHead(404).end(); return; }
  let nav;
  if (role === 'admin') nav = '<nav class="side-nav"><a class="active" href="#"><span class="nav-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg></span><span class="nav-label">Dashboard</span></a><a href="#"><span class="nav-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg></span><span class="nav-label">Users</span></a></nav>';
  else nav = (await readFile(resolve(views[role]), 'utf8')).match(/<nav\b[^>]*class="(?:nav|side-nav)"[^>]*>[\s\S]*?<\/nav>/)[0];
  if (lang === 'ar') nav = nav.replace(/(<span class="nav-label"[^>]*>)([^<]*)(<\/span>)/g, (_, start, label, end) => start + 'ملفي الشخصي ' + end);
  if (url.searchParams.get('legacy') === '1') nav = nav.replace(/ class="nav-icon" aria-hidden="true"/g, '').replace(/ class="nav-label"/g, '');
  const styles = [...css[role], 'shared/responsive-overrides.css', 'shared/sidebar-navigation.css'];
  const protectedRole = role === 'profile' ? 'pharmacy' : role;
  res.end(`<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${styles.map(s => `<link rel="stylesheet" href="/css/${s}">`).join('')}</head>
    <body class="admin-unified" ${role === 'admin' ? 'data-admin-protected' : `data-${protectedRole}-protected`}><div class="shell admin-layout"><aside class="sidebar open">${nav}</aside></div>
    <script>addEventListener('load',()=>{try{
      const links=[...document.querySelectorAll('.sidebar :is(.nav,.side-nav) > :is(a,button)')];
      const active=links.find(a=>a.classList.contains('active')); if(!active || links.length<2) throw Error('links');
      const icon=active.querySelector('span:has(svg)'), label=active.querySelector('span:not(:has(svg))');
      if(!icon||!label||getComputedStyle(icon).width!=='22px'||label.getBoundingClientRect().width<35||getComputedStyle(active).boxShadow==='none') throw Error('layout');
      const next=links.find(a=>a!==active);active.classList.remove('active');active.removeAttribute('aria-current');next.classList.add('active');
      if(getComputedStyle(next).boxShadow==='none') throw Error('selected');
      parent.postMessage({sidebarCheck:'pass'},location.origin);
    }catch{parent.postMessage({sidebarCheck:'fail'},location.origin);}});</script></body></html>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  for (const lang of ['en', 'ar']) {
    const profile = await mkdtemp(join(tmpdir(), 'nabda-role-sidebar-'));
    try {
      const { stdout } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run',
        '--no-default-browser-check', `--user-data-dir=${profile}`, '--virtual-time-budget=7000', '--dump-dom',
        `http://127.0.0.1:${server.address().port}/?lang=${lang}`], { timeout: 45000, maxBuffer: 5e6, windowsHide: true });
      assert.match(stdout, /data-result="pass"/, `${lang} sidebar layout failed`);
      console.log(`PASS: ${lang} role sidebars at 375, 768 and 1440px (current and legacy markup)`);
    } finally {
      if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-role-sidebar-'))
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
} finally { await new Promise(resolve => server.close(resolve)); }
