import {spawn} from "node:child_process";
import {mkdtemp, rm, readFile, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import assert from "node:assert/strict";
let input=""; for await (const chunk of process.stdin) input+=chunk;
const {base,cookies,pages,onboarding={}}=JSON.parse(input);
const dir=await mkdtemp(join(tmpdir(),"nabda-theme-"));
const chrome=spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  ["--headless=new","--disable-gpu","--disable-background-networking","--no-first-run",
   "--remote-debugging-port=0","--user-data-dir="+dir,"about:blank"],{windowsHide:true,stdio:"ignore"});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function contrast(a,b){
  const luminance=color=>{
    const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{
      const n=v/255; return n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4;
    });
    return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;
  };
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
}
let ws;
try {
  let port;
  for(let i=0;i<150;i++){try{port=Number((await readFile(join(dir,"DevToolsActivePort"),"utf8")).split("\n")[0]);break;}catch{await delay(100);}}
  assert.ok(port,"Chrome startup");
  const target=await (await fetch("http://127.0.0.1:"+port+"/json/new?about:blank",{method:"PUT"})).json();
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let seq=0; const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(Error(m.error.message)):r(m.result);}};
  const send=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,[r,j]);ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{
    const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails) throw Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const capture=async file=>{
    if(!process.env.THEME_VIEWPORT_SHOTS)return;
    // Capture open panels after their entrance transition has settled.
    await delay(700);
    const shot=await send('Page.captureScreenshot',{format:'jpeg',quality:85,captureBeyondViewport:false});
    await writeFile(join(process.env.THEME_VIEWPORT_SHOTS,file+'.jpg'),Buffer.from(shot.data,'base64'));
  };
  const wait=async expression=>{
    for(let i=0;i<160;i++){try{if(await evaluate(expression))return;}catch{}await delay(75);}
    throw Error("Timeout: "+expression);
  };
  await send("Network.enable"); await send("Page.enable"); await send("Runtime.enable");
  if(process.env.THEME_BUTTON_CHECK){await send('DOM.enable');await send('CSS.enable');}

  const audit = (widget=false) => {
    const parse = s => (s.match(/[\d.]+/g)||[]).map(Number);
    const rgba = s => {const a=parse(s);return a.length>=3?[...a.slice(0,3),a[3]??1]:[0,0,0,0]};
    const over=(a,b)=>{const t=a[3]+b[3]*(1-a[3]);return t?[0,1,2].map(i=>(a[i]*a[3]+b[i]*b[3]*(1-a[3]))/t).concat(t):[0,0,0,0]};
    const lum=a=>a.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
    const ratio=(a,b)=>{let x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
    const name=e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+[...e.classList].slice(0,3).map(c=>'.'+c).join('')+(!e.id&&!e.classList.length?(()=>{let a=[],n=e.parentElement;for(let i=0;n&&i<4;i++,n=n.parentElement)if(n.classList.length)a.push('.'+n.classList[0]);return ' in '+a.join(' ');})():'');
    const findings=new Map(), cache=new Map();
    function style(e){if(!cache.has(e))cache.set(e,getComputedStyle(e));return cache.get(e)}
    function bg(e){let chain=[];for(let n=e;n;n=n.parentElement){chain.push(rgba(style(n).backgroundColor));if(chain.at(-1)[3]===1)break}
      let out=[11,25,36,1];for(let i=chain.length-1;i>=0;i--)out=over(chain[i],out);return out}
    function add(kind,e,detail){const key=kind+' '+name(e)+' '+detail;findings.set(key,(findings.get(key)||0)+1)}
    for(const e of (widget?document.querySelector('.nabda-assistant').querySelectorAll('*'):document.querySelectorAll('body *'))){
      if(e.closest('svg,script,style,noscript,canvas,video,picture,iframe,.nabda-mascot-robot,.hero-image,.pharmacy-illustration,.product-image-wrap,.cp-faq-medical,.art-window,.appointment-art')||/^(IMG|PATH|SOURCE)$/.test(e.tagName))continue;
      const s=style(e),r=e.getBoundingClientRect();
      if(!r.width||!r.height||s.visibility==='hidden'||s.display==='none'||Number(s.opacity)<.1)continue;
      const b=bg(e), own=rgba(s.backgroundColor), hasText=[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())||/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.tagName);
      if(own[3]>.8 && lum(own)>.48 && r.width*r.height>450) add('LIGHT',e,s.backgroundColor);
      if(s.backgroundImage.includes('gradient')){
        const colors=[...s.backgroundImage.matchAll(/rgba?\([^)]+\)/g)].map(m=>rgba(m[0]));
        if(colors.some(c=>c[3]>.65&&lum(c)>.48))add('GRADIENT',e,colors.filter(c=>c[3]>.65&&lum(c)>.48).map(c=>c.slice(0,3).join(',')).join('/'));
      }
      if(hasText && !e.closest('button:disabled,[aria-hidden="true"]') && !s.backgroundImage.includes('url(')){
        const c=rgba(s.color); if(c[3]>.8&&ratio(c,b)<4.2 && r.width>2 && r.height>2)
          add('CONTRAST',e,s.color+' on rgb('+b.slice(0,3).map(Math.round).join(',')+') '+ratio(c,b).toFixed(1));
      }
    }
    return {theme:document.documentElement.dataset.theme,lang:document.documentElement.lang,dir:document.documentElement.dir,
      findings:[...findings].map(([key,count])=>({key,count})).sort((a,b)=>b.count-a.count).slice(0,70)};
  };
  const rows=[], failures=[];
  const seed=await send('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.origin===${JSON.stringify(base)}){window.__razorLanguage=document.documentElement?.lang;let p=new URL(location.href).searchParams; let onboarding=${JSON.stringify(onboarding)}; let role=location.pathname.split('/')[2]?.toLowerCase(); if(location.pathname.startsWith('/Verification/') && onboarding[role])sessionStorage.setItem('careplusOnboardingToken',onboarding[role]); else sessionStorage.removeItem('careplusOnboardingToken'); if(p.has('__theme')){localStorage.setItem('nabda-theme',p.get('__theme'));localStorage.setItem('i18nextLng',p.get('__lang'));document.cookie='i18nextLng='+p.get('__lang')+';path=/';document.cookie='.AspNetCore.Culture='+encodeURIComponent('c='+p.get('__lang')+'|uic='+p.get('__lang'))+';path=/';}}`});
  const pagesToTest=pages.filter(p=>!process.env.THEME_ONLY||process.env.THEME_ONLY.split('|').includes(p.url));
  for(const width of (process.env.THEME_WIDTHS?process.env.THEME_WIDTHS.split(',').map(Number):
    process.env.THEME_WIDTH?[Number(process.env.THEME_WIDTH)]:[1440,375])){
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
    for(const page of pagesToTest){
      const guest=/^\/(Home|Auth\/(Login|Register|ForgotPassword)|Nav|Footer|Verification|About|Contact)(\/|$)/i.test(page.url);
      const role=page.url.startsWith('/Verification/')?null:({public:guest?null:'patient',authenticated:'patient',user:'patient',doctor:'doctor',nurse:'nurse',admin:'admin',pharmacyOrAdmin:'pharmacy'})[page.access];
      await send('Page.navigate',{url:'about:blank'}); await wait("location.href === 'about:blank'");
      await send('Network.clearBrowserCookies');
      if(role)await send('Network.setCookie',{name:'CarePlus.Mvc.Session',value:cookies[role],url:base,path:'/'});
      for(const theme of ['light','dark'])for(const lang of ['en','ar']){
        try{
          const redirects={'/Patient/Profile/Invoices':'/Patient/Profile/Index',
            '/Pharmacy/Orders/Index':'/Patient/Profile/Index','/Admin/AIServices/Index':'/Admin/Dashboard/Index'};
          if(redirects[page.url]){
            const response=await fetch(base+page.url,{headers:role?{Cookie:'CarePlus.Mvc.Session='+cookies[role]}:{}});
            if(!response.ok || !(await response.text()).includes('nabda-theme.css'))throw Error('Redirect view markup unavailable');
          }
          const previous=await evaluate('performance.timeOrigin');
          // Razor resolves culture on the HTTP request, before the document seed runs.
          await send('Network.setCookie',{name:'.AspNetCore.Culture',value:encodeURIComponent('c='+lang+'|uic='+lang),url:base,path:'/'});
          await send('Network.setCookie',{name:'i18nextLng',value:lang,url:base,path:'/'});
          const url=base+page.url+'?__theme='+theme+'&__lang='+lang+ (page.url.startsWith('/Verification/')?'&flow=signup':'');
          const nav=await send('Page.navigate',{url});if(nav.errorText)throw Error(nav.errorText);
          await wait("performance.timeOrigin !== "+previous+" && document.readyState !== 'loading' && !!document.body");
          await delay(200);
          const result=await evaluate('('+audit.toString()+')()');
          const actual=await evaluate('location.pathname');
          const razorLanguage=await evaluate('window.__razorLanguage');
          if(razorLanguage && razorLanguage!==lang && page.url!=='/Assistant/Preview')
            throw Error('Razor language mismatch: '+razorLanguage+' expected '+lang);
          if(redirects[page.url]){
            if(actual.toLowerCase()!==redirects[page.url].toLowerCase())throw Error('Unexpected redirect: '+actual);
            rows.push({url:page.url,width,theme,lang,status:'PASS',redirect:actual}); continue;
          }
          if(page.url.startsWith('/Verification/') && actual.toLowerCase()!==page.url.toLowerCase()){
            rows.push({url:page.url,width,theme,lang,status:'BLOCKED',reason:'Signup state required; redirected to '+actual}); continue;
          }
          if(actual.toLowerCase()!==page.url.toLowerCase()||result.theme!==theme||(result.lang!==lang && page.url!=='/Assistant/Preview'))
            throw Error(JSON.stringify({actual,theme:result.theme,lang:result.lang}));
          if(process.env.THEME_SCREENSHOT_DIR){
            // Exercise scroll-triggered content before capturing the rendered page.
            await evaluate("(async()=>{const h=document.documentElement.scrollHeight;for(let y=0;y<h;y+=innerHeight){window.scrollTo({top:y,behavior:'instant'});await new Promise(r=>setTimeout(r,90));}window.scrollTo({top:0,behavior:'instant'});})()");
            await delay(900);
            const metrics=await send('Page.getLayoutMetrics');
            const height=Math.min(5000,Math.max(900,Math.ceil(metrics.cssContentSize.height)));
            const shot=await send('Page.captureScreenshot',{format:'jpeg',quality:75,captureBeyondViewport:true,
              clip:{x:0,y:0,width,height,scale:1}});
            const file=page.url.split('/').filter(Boolean).join('_')+'_'+width+'_'+theme+'_'+lang+'.jpg';
            await writeFile(join(process.env.THEME_SCREENSHOT_DIR,file),Buffer.from(shot.data,'base64'));
          }
          if(process.env.THEME_VIEWPORT_SHOTS){
            // Viewport captures preserve RTL positioning, unlike a clipped full-page capture.
            const height=await evaluate('document.documentElement.scrollHeight');
            const max=Math.max(0,height-900);
            const positions=[...new Set([0,Math.round(max/2),max])];
            for(let i=0;i<positions.length;i++){
              await evaluate('window.scrollTo({top:'+positions[i]+',behavior:"instant"}); true');
              await delay(i===0?800:650);
              const shot=await send('Page.captureScreenshot',{format:'jpeg',quality:85,captureBeyondViewport:false});
              const file=page.url.split('/').filter(Boolean).join('_')+'_'+width+'_'+theme+'_'+lang+'_part'+i+'.jpg';
              await writeFile(join(process.env.THEME_VIEWPORT_SHOTS,file),Buffer.from(shot.data,'base64'));
            }
            await evaluate('window.scrollTo({top:0,behavior:"instant"}); true');
          }
          rows.push({...(theme==='dark'?result:{}),url:page.url,width,theme,lang,actualLang:result.lang,status:result.lang===lang?'PASS':'BLOCKED',...(result.lang!==lang?{reason:'Standalone preview is Arabic-only'}:{})});
          if(process.env.THEME_BUTTON_CHECK &&
             ['/Auth/Login','/Auth/Register','/Patient/Appointments/Index','/Pharmacy/Search/Index'].includes(page.url)){
            const colors=await evaluate(`(()=>{
              const button=document.querySelector('.find-button,.pharmacy-search-submit,.submit');
              if(!button) return null;
              const probe=document.createElement('span');
              probe.style.cssText='position:absolute;visibility:hidden;background:var(--nb-action);color:var(--nb-on-action)';
              document.body.append(probe);
              const expected=getComputedStyle(probe), actual=getComputedStyle(button);
              const result={background:actual.backgroundColor, image:actual.backgroundImage,
                color:actual.color, expectedBackground:expected.backgroundColor,expectedColor:expected.color};
              probe.remove(); return result;
            })()`);
            if(!colors || colors.background!==colors.expectedBackground || colors.color!==colors.expectedColor || colors.image!=='none')
              throw Error('Primary button color: '+JSON.stringify(colors));
            const {root:doc}=await send('DOM.getDocument');
            const {nodeId}=await send('DOM.querySelector',{nodeId:doc.nodeId,selector:'.find-button,.pharmacy-search-submit,.submit'});
            await send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:['hover']});
            await delay(400);
            const hover=await evaluate(`(()=>{const b=document.querySelector('.find-button,.pharmacy-search-submit,.submit');
              const p=document.createElement('span');p.style.background='var(--nb-action-hover)';
              document.body.append(p);const c=getComputedStyle(p).backgroundColor;p.remove();
              return {actual:getComputedStyle(b).backgroundColor,expected:c};})()`);
            await send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});
            if(hover.actual!==hover.expected)throw Error('Primary hover color: '+JSON.stringify(hover));
            rows.at(-1).buttonColor='PASS';
          }
          if(process.env.THEME_COMPONENT_CHECK){
            const checks=[];
            if(page.url==='/Home/Master'){
              await wait("!!document.querySelector('[data-nabda-how][data-ready=true]')");
              await evaluate("document.querySelectorAll('[data-nabda-how] [role=tab]').forEach(t=>t.click()); true");
              if(!await evaluate("(()=>{let a=[...document.querySelectorAll('[data-nabda-how] [role=tab]')];return a.length===4&&a.every(t=>document.getElementById(t.getAttribute('aria-controls')).hidden===(t.getAttribute('aria-selected')!=='true'))})()"))throw Error('How tabs');
              await evaluate("document.querySelectorAll('.nabda-specialty-toggle')[1].click(); true");
              if(!await evaluate("document.querySelectorAll('.nabda-specialty-card')[1].classList.contains('is-active')"))throw Error('Specialty selection');
              if(width>=600){
                const point=await evaluate("(()=>{let e=document.querySelectorAll('.nabda-specialty-card')[2];e.scrollIntoView({block:'center',behavior:'instant'});let r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
                await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
                await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
                await wait("document.querySelectorAll('.nabda-specialty-card')[2].classList.contains('is-active')");
                checks.push('specialty hover');
              }
              checks.push('service tabs','specialty selection');
            }
            if(page.url==='/Store/Index'){
              await wait("!!document.querySelector('#cart-toggle')");
              await evaluate("document.querySelector('#cart-toggle').click(); true");
              await wait("document.querySelector('#cart-drawer').getAttribute('aria-hidden')==='false'");
              if(theme==='dark' && await evaluate("getComputedStyle(document.querySelector('#cart-drawer')).backgroundColor")==='rgb(255, 255, 255)')throw Error('Light cart drawer');
              await evaluate("document.querySelector('#cart-close').click(); true");
              if(await evaluate("!!document.querySelector('.details-button')")){
                await evaluate("document.querySelector('.details-button').click(); true");
                await wait("document.querySelector('#details-dialog').open");
                await evaluate("document.querySelector('#details-dialog').close(); true"); checks.push('product dialog');
              }
              checks.push('cart drawer');
            }
            if(['/Auth/Login','/Contact/Index','/Patient/Basket/Checkout'].includes(page.url)){
              if(await evaluate("!!document.querySelector('input:not([type=hidden]):not([type=checkbox])')")){
                const color=await evaluate("(()=>{let e=document.querySelector('input:not([type=hidden]):not([type=checkbox])');e.focus();return getComputedStyle(e).backgroundColor})()");
                if(theme==='dark' && color==='rgb(255, 255, 255)')throw Error('Light focused input');checks.push('form focus');
              }
            }
            if(checks.length)rows.at(-1).components=checks;
          }
          if(process.env.THEME_WIDGET_CHECK &&
            ['/Patient/Profile/Index','/Doctor/Dashboard/Index','/Nurse/Dashboard/Index','/Pharmacy/Dashboard/Index','/Admin/Dashboard/Index'].includes(page.url)){
            await wait("!!document.querySelector('.nabda-assistant__launcher')");
            await evaluate("document.querySelector('.nabda-assistant__launcher').click(); true");
            await wait("!!document.querySelector('.nabda-assistant__panel:not([hidden])')");
            rows.at(-1).widget=await evaluate('('+audit.toString()+')(true)');
            const color=await evaluate("getComputedStyle(document.querySelector('.nabda-assistant__panel')).backgroundColor");
            if(theme==='dark' && color!=='rgb(21, 47, 61)')throw Error('Assistant panel background: '+color);
            await capture(page.url.split('/').filter(Boolean).join('_')+'_'+width+'_'+theme+'_'+lang+'_widget');
            await evaluate("document.querySelector('.nabda-assistant__launcher').click(); true");
          }
          if(theme==='dark' && page.url==='/Home/Master'){
            await wait("!!document.querySelector('[data-theme-toggle]')");
            await evaluate("document.querySelector('[data-theme-toggle]').click(); true");
            await wait("document.documentElement.dataset.theme==='light' && localStorage.getItem('nabda-theme')==='light'");
            const old=await evaluate('performance.timeOrigin');
            await send('Page.navigate',{url:base+'/About/Index'});
            await wait("performance.timeOrigin !== "+old+" && document.documentElement.dataset.theme==='light'");
            await wait("!!document.querySelector('[data-theme-toggle]')");
            await evaluate("document.querySelector('[data-theme-toggle]').click(); true");
            await wait("document.documentElement.dataset.theme==='dark' && localStorage.getItem('nabda-theme')==='dark'");
          }
          if(/\/(Doctor|Nurse|Pharmacy|Admin)\/Dashboard\/Index$/.test(page.url)){
            await wait("document.documentElement.dataset.i18nReady === 'true'");
            if(await evaluate("document.querySelectorAll('.careplus-navbar, .portal-navbar, [data-theme-toggle]').length"))
              throw Error('Public navigation controls shown on a staff dashboard');
            if(await evaluate("!!document.querySelector('.cpn-trigger')")){
              await evaluate("document.querySelector('.cpn-trigger').click(); true");
              await wait("!!document.querySelector('.cpn-popover:not([hidden])')");
              const color=await evaluate("getComputedStyle(document.querySelector('.cpn-popover')).backgroundColor");
              if(theme==='dark' && color!=='rgb(21, 47, 61)')throw Error('Notification popover background: '+color);
              await capture(page.url.split('/').filter(Boolean).join('_')+'_'+width+'_'+theme+'_'+lang+'_notifications');
              await evaluate("document.querySelector('.cpn-trigger').click(); true");
            }
          }
          if(page.url==='/Admin/Revenue/Index'){
            if(theme==='dark'){
              await wait("!!document.querySelector('#revenue-pie .pie-center-total')");
              if(!await evaluate("getComputedStyle(document.querySelector('#revenue-pie .pie-center-total')).fill==='rgb(241, 247, 250)'"))
                throw Error('Revenue chart label contrast');
            }
            await wait("!!document.querySelector('#ur-rows button')");
            await evaluate("document.querySelector('#ur-rows button').click(); true");
            await wait("document.querySelector('#ur-dialog').open");
            const color=await evaluate("getComputedStyle(document.querySelector('#ur-dialog')).backgroundColor");
            if(theme==='dark' && color!=='rgb(21, 47, 61)')throw Error('Report dialog background: '+color);
            await capture('Admin_Revenue_Index_'+width+'_'+theme+'_'+lang+'_report');
            await evaluate("document.querySelector('#ur-close').click(); true");
          }
          if(process.env.THEME_AUDIT_CAPTURE && theme==='dark' && lang==='en' && width===1440 &&
              ['/Home/Master','/Services/Index','/Admin/Dashboard/Index','/Patient/Appointments/Review'].includes(page.url)){
            await delay(1200);
            const shot=await send('Page.captureScreenshot',{format:'png'});
            await writeFile(join(process.env.THEME_AUDIT_CAPTURE,page.url.split('/').filter(Boolean).join('-')+'.png'),Buffer.from(shot.data,'base64'));
          }
        }catch(e){failures.push({url:page.url,width,theme,lang,error:e.message});}
      }
    }
    console.log('Audited viewport',width);
    if(process.env.THEME_AUDIT_FILE)await writeFile(process.env.THEME_AUDIT_FILE,JSON.stringify({rows,failures},null,2));
  }
  console.log('Audit:',rows.length,'checks;',failures.length,'failures');
  if(failures.length){console.error(JSON.stringify(failures));process.exitCode=1;}
}finally{
  ws?.close();chrome.kill();await delay(300);await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
}
