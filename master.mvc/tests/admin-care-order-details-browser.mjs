import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {promisify} from 'node:util';

// Real browser interaction with synthetic data. No account data is used.
const assets = new Map([
  ['/orders.js', 'wwwroot/js/controllers/Admin/Orders/orders.js'],
  ['/care.js', 'wwwroot/js/controllers/Admin/CareRequests/details.js']
]);
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (assets.has(url.pathname)) {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(await readFile(resolve(assets.get(url.pathname)))); return;
    }
    const view = await readFile('Views/Admin/Orders/index.cshtml', 'utf8');
    const body = view.match(/<body[^>]*>([\s\S]*?)<\/body>/i)[1]
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/^\s*@await Html\.PartialAsync[^\r\n]*/gm, '');
    const lang = url.searchParams.get('lang') === 'ar' ? 'ar' : 'en';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><body>${body}
      <script>
      const orders=[{id:'p-1',source:'pharmacy-order',reference:'CP-P-1',customerName:'Test contact',customerEmail:'contact@example.test',deliveryPhone:'0790000000',deliveryAddress:'Test address',total:15,status:'Pending',paymentStatus:'Pending',items:[]}];
      window.CarePlusAuth={hasDemoAdminSession:()=>true};
      window.CarePlusData={list:()=>orders,get:(_,id)=>orders.find(o=>o.id===id),subscribe:()=>{}};
      </script><script src="/orders.js"></script><script src="/care.js"></script>
      <script>
      try {
        document.querySelector('[data-order-tab="pharmacy"]').click();
        document.querySelector('[data-managed-orders] button').click();
        const order=document.querySelector('.order-detail-modal');
        const text=order.textContent;
        if(!order.open || !text.includes('contact@example.test') || /Payment method|Delivery fee|Commission status|Order Management|Delivery method|Instructions/.test(text)) throw Error('pharmacy details');
        order.close();
        CarePlusCareDetails.open({id:'1',client:'Account name',email:'account@example.test',phone:'123',elderlyName:'Recipient',address:'Test address',service:'Companion Care Visit',date:'2027-01-04',time:'10:00',duration:1,status:'Pending',totalPrice:20,remainingBalance:20,requestDetails:{contactName:'Family name',contactPhone:'456',contactEmail:'family@example.test',city:'Amman',area:'Test area',destination:'Test clinic',tripOption:'roundtrip',notes:'Call on arrival',tasks:['Meal preparation']}});
        const care=document.querySelector('[data-care-details-dialog]');
        const triggers=[...care.querySelectorAll('.care-details-trigger')];
        if(!care.open || triggers.length!==2 || !care.textContent.includes('family@example.test') || !care.textContent.includes('Test clinic') || /Not provided|Visit History|Payment Details/.test(care.textContent)) throw Error('care details');
        triggers[0].click(); triggers[1].click();
        if(triggers[0].getAttribute('aria-expanded')!=='false'||triggers[1].getAttribute('aria-expanded')!=='true') throw Error('accordion');
        triggers[1].click(); if(triggers[1].getAttribute('aria-expanded')!=='false') throw Error('collapse');
        document.body.dataset.result='pass';
      } catch(e){document.body.dataset.result='fail';document.body.dataset.error=e.message;}
      </script></body></html>`);
  } catch (error) { res.writeHead(500).end(String(error)); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
try {
  for (const lang of ['en', 'ar']) for (const width of [390, 1440]) {
    const profile = await mkdtemp(join(tmpdir(), 'nabda-care-details-'));
    try {
      const {stdout} = await promisify(execFile)(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
        ['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run','--no-default-browser-check',
         `--user-data-dir=${profile}`, `--window-size=${width},900`, '--virtual-time-budget=3000','--dump-dom',
         `http://127.0.0.1:${server.address().port}/?lang=${lang}`], {timeout:35000,windowsHide:true,maxBuffer:4000000});
      assert.match(stdout, /data-result="pass"/, `${lang} ${width}: ${stdout.match(/data-error="([^"]*)"/)?.[1] || 'browser failed'}`);
      console.log(`PASS ${lang} ${width}px pharmacy details and care accordion`);
    } finally {
      if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith('nabda-care-details-'))
        await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
    }
  }
} finally { await new Promise(r => server.close(r)); }
