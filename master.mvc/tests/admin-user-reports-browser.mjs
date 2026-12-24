import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
const input = JSON.parse(await new Promise(resolve => {
  let data=''; process.stdin.setEncoding('utf8'); process.stdin.on('data',x=>data+=x); process.stdin.on('end',()=>resolve(data));
}));
const dir=await mkdtemp(join(tmpdir(),'nabda-report-chrome-'));
const chrome=spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],
  {windowsHide:true,stdio:['ignore','ignore','pipe']});
let ws;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
try {
  const endpoint=await Promise.race([
    new Promise((resolve,reject)=>{
      let log=''; chrome.stderr.on('data',b=>{log+=b.toString(); const m=log.match(/DevTools listening on (ws:\/\/[^\s]+)/); if(m)resolve(m[1]);});
      chrome.on('error',reject); chrome.on('exit',code=>reject(Error('Chrome exited '+code)));
    }),delay(15000).then(()=>{throw Error('Chrome startup timeout');})
  ]);
  const host=new URL(endpoint);
  const target=await (await fetch('http://'+host.host+'/json/new?about:blank',{method:'PUT'})).json();
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let seq=0; const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(Error(m.error.message)):r(m.result);}};
  const send=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,[r,j]);ws.send(JSON.stringify({id,method,params}));});
  await send('Network.enable'); await send('Page.enable'); await send('Runtime.enable');
  for(const c of input.cookies) await send('Network.setCookie',{name:c.name,value:c.value,url:input.base,path:c.path||'/'});
  const evaluate=async expression=>{
    const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  };
  const wait=async expression=>{
    for(let i=0;i<100;i++){try{if(await evaluate(expression))return;}catch{} await delay(150);}
    throw Error('Browser condition timed out: '+expression.slice(0,120));
  };
  for(const width of [1440,375]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
    const language=width<600?'ar':'en';
    await send('Network.setCookie',{name:'.AspNetCore.Culture',value:'c='+language+'|uic='+language,url:input.base,path:'/'});
    await send('Network.setCookie',{name:'i18nextLng',value:language,url:input.base,path:'/'});
    if (width<600) await evaluate("localStorage.setItem('i18nextLng','ar'); document.cookie='.AspNetCore.Culture=c=ar|uic=ar; Path=/'; document.cookie='i18nextLng=ar; Path=/'; true");
    await send('Page.navigate',{url:input.base+'/Admin/Revenue/Index?culture='+(width<600?'ar':'en')});
    await wait("!!document.querySelector('[data-user-reports]') && !!document.querySelector('#ur-rows tr')");
    await wait("location.pathname.includes('/Revenue/') && !!document.querySelector('.rr-jump') && !!document.querySelector('#finance-metrics')");
    await wait("document.querySelector('#finance-metrics').children.length > 0");
    await wait("!document.querySelector('.finance-transactions') && !!document.querySelector('.rr-intro')");
    await delay(700);
    if(process.env.REPORT_SCREENSHOT_DIR) {
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(process.env.REPORT_SCREENSHOT_DIR,'nabda-revenue-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
    try {
      await wait("document.documentElement.lang === '"+(width<600?'ar':'en')+"' && document.documentElement.dir === '"+(width<600?'rtl':'ltr')+"'");
    } catch(e) {
      console.log('Browser language diagnostics',await evaluate("JSON.stringify({url:location.pathname,lang:document.documentElement.lang,dir:document.documentElement.dir,culture:document.cookie.split('; ').find(x=>x.startsWith('.AspNetCore.Culture='))})"));
      throw e;
    }
    for(const [category,email] of Object.entries(input.accounts)){
      await evaluate("document.querySelector('[data-category='+ "+JSON.stringify(category)+" +']').click(); document.getElementById('ur-search').value="+JSON.stringify(email)+"; document.getElementById('ur-search').dispatchEvent(new Event('input')); true");
      await wait("document.getElementById('ur-rows').textContent.includes("+JSON.stringify(email)+")");
      await evaluate("document.querySelector('#ur-rows button').click(); true");
      await wait("document.getElementById('ur-dialog').open && document.getElementById('ur-preview').href.includes('/pdf')");
      await evaluate("document.getElementById('ur-close').click(); true");
      console.log('PASS browser '+width+' '+category);
    }
    if(process.env.REPORT_SCREENSHOT_DIR) {
      await evaluate("document.getElementById('user-activity-reports').scrollIntoView({block:'start'}); true");
      await delay(500);
      const shot=await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(process.env.REPORT_SCREENSHOT_DIR,'nabda-user-reports-'+width+'.png'),Buffer.from(shot.data,'base64'));
    }
  }
} finally {
  ws?.close(); chrome.kill();
  await new Promise(r=>{if(chrome.exitCode!==null)r();else {chrome.once('exit',r);setTimeout(r,3000);}});
  if(resolve(dir).startsWith(resolve(tmpdir())+sep+'nabda-report-chrome-')) await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:300}).catch(()=>{});
}
