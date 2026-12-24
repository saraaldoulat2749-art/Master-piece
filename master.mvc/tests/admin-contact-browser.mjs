// Check the admin contact inbox with local fixture data at three viewport sizes.
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const assets = new Map([
  ['/admin.css', ['css/Admin/admin.css', 'text/css']], ['/theme.css', ['css/Admin/theme.css', 'text/css']],
  ['/contact.css', ['css/Contact/contact.css', 'text/css']], ['/inbox.css', ['css/Admin/contact-messages.css', 'text/css']],
  ['/inbox.js', ['js/controllers/Admin/contact-messages.js', 'text/javascript']]
]);
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const asset = assets.get(url.pathname);
  if (asset) { res.setHeader('Content-Type', asset[1]); res.end(await readFile(resolve('wwwroot', asset[0]))); return; }
  const lang = url.searchParams.get('lang') === 'ar' ? 'ar' : 'en';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (url.pathname === '/') {
    res.end(`<!doctype html><body><script>
      const results=[]; addEventListener('message', e=>{if(e.data?.inboxCheck){results.push(e.data.inboxCheck); if(results.length===3) document.body.dataset.result=results.every(x=>x==='pass')?'pass':'fail';}});
      for(const width of [375,768,1440]){const frame=document.createElement('iframe'); frame.width=width; frame.height=800; frame.src='/frame?lang=${lang}'; document.body.append(frame);}
    </script></body>`); return;
  }
  const labels = JSON.parse(await readFile(resolve(`wwwroot/i18n/${lang}/contact.json`), 'utf8')).contact;
  res.end(`<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head>
    <link rel="stylesheet" href="/admin.css"><link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="/contact.css"><link rel="stylesheet" href="/inbox.css"></head>
    <body class="admin-unified contact-admin"><div class="admin-layout"><aside class="sidebar"></aside><main class="main-area"><button class="menu-toggle"></button><section class="page-content">
    <div class="contact-panel admin-contact-panel"><div class="admin-contact-heading"><h3>Inbox</h3><span id="contact-results-count"></span></div>
    <div class="contact-admin-filters"><label><input id="contact-search"></label><label><select id="contact-type"></select></label><label><select id="contact-state"></select></label></div>
    <p id="admin-contact-status"></p><div id="admin-contact-list" class="contact-list"></div><button id="contact-prev"></button><span id="contact-page-label"></span><button id="contact-next"></button></div></section></main></div>
    <dialog id="contact-detail" class="contact-dialog admin-contact-dialog"><div class="contact-dialog-head"><h2 id="detail-title"></h2><button id="detail-close">Close</button></div><div id="detail-content"></div><p id="detail-status"></p></dialog>
    <script>const labels=${JSON.stringify(labels)}; window.NabdaI18n={t:key=>labels[key.split('.').pop()]||key};
    const row={id:1,subject:'Delivery inquiry',senderName:'Sara',senderEmail:'sara@example.com',type:'Inquiry',createdAt:'2026-12-19T10:00:00Z',isRead:false,body:'Please review my request.',replies:[]};
    window.CarePlusApi={request:async path=>path.includes('?')?{items:[row],total:1}:row};</script>
    <script src="/inbox.js"></script><script>setTimeout(()=>{try{
      const card=document.querySelector('.admin-contact-card'); if(!card || card.scrollWidth>card.clientWidth+2) throw Error('card');
      card.querySelector('button').click(); setTimeout(()=>{const ok=document.querySelector('dialog').open && !!document.querySelector('.admin-contact-meta .admin-contact-field') && !!document.querySelector('.admin-contact-message-body'); parent.postMessage({inboxCheck:ok?'pass':'fail'},location.origin);},100);
    }catch{parent.postMessage({inboxCheck:'fail'},location.origin);}},100);</script></body></html>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  for (const lang of ['en', 'ar']) {
    const profile = await mkdtemp(join(tmpdir(), 'nabda-contact-check-'));
    try {
      const { stdout } = await promisify(execFile)(chrome, ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-first-run',
        '--no-default-browser-check', `--user-data-dir=${profile}`, '--virtual-time-budget=6000', '--dump-dom',
        `http://127.0.0.1:${server.address().port}/?lang=${lang}`], { timeout: 35000, windowsHide: true, maxBuffer: 4e6 });
      assert.match(stdout, /data-result="pass"/, `${lang} contact inbox layout failed`);
      console.log(`PASS: ${lang} contact inbox at 375, 768 and 1440px`);
    } finally {
      if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-contact-check-'))
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
} finally { await new Promise(resolve => server.close(resolve)); }
