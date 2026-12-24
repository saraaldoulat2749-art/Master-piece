import {spawn} from "node:child_process";
import {mkdtemp, rm, readFile, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import assert from "node:assert/strict";
let input=""; for await (const chunk of process.stdin) input+=chunk;
const {base,cookies,pages}=JSON.parse(input);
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
  const wait=async expression=>{
    for(let i=0;i<160;i++){try{if(await evaluate(expression))return;}catch{}await delay(75);}
    throw Error("Timeout: "+expression);
  };
  await send("Network.enable"); await send("Page.enable"); await send("Runtime.enable");
  const navigate=async path=>{
    const previous=await evaluate("performance.timeOrigin");
    const result=await send("Page.navigate",{url:base+path});
    if(result.errorText) throw Error(result.errorText);
    await wait("performance.timeOrigin !== "+previous+" && document.readyState !== 'loading' && !!document.body");
    const state=await evaluate("({url:location.pathname,theme:document.documentElement.dataset.theme,title:document.title})");
    if(!state.theme) throw Error("No theme document: "+JSON.stringify(state));
    if(state.url.toLowerCase()!==path.split("?")[0].toLowerCase()) throw Error("Redirected to "+state.url);
  };
  await navigate("/Home/Master");
  await evaluate("localStorage.setItem('nabda-theme','light'); true");
  await send("Page.reload");
  await wait("document.documentElement.dataset.theme === 'light' && !!document.querySelector('[data-theme-toggle]')");
  await evaluate("document.querySelector('[data-theme-toggle]').click(); true");
  await wait("document.documentElement.dataset.theme === 'dark' && localStorage.getItem('nabda-theme') === 'dark'");
  await send("Page.reload");
  await wait("document.documentElement.dataset.theme === 'dark'");
  console.log("PASS toggle and reload persistence");
  let checks=0; const failures=[];
  for(const width of [1440,375]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<600});
    for(const page of pages.filter(p=>!process.env.THEME_ONLY || process.env.THEME_ONLY.split("|").includes(p.url))){
      const guestPage=/^\/(Home|Auth\/(Login|Register|ForgotPassword)|Nav|Footer|Verification|About|Contact)(\/|$)/i.test(page.url);
      const role=({public:guestPage?null:"patient",authenticated:"patient",user:"patient",doctor:"doctor",nurse:"nurse",admin:"admin",pharmacyOrAdmin:"pharmacy"})[page.access];
      try{
        // Stop scripts on the previous page before replacing its authentication cookie.
        await send("Page.navigate",{url:"about:blank"});
        await wait("location.href === 'about:blank'");
        await send("Network.clearBrowserCookies");
        if(role) await send("Network.setCookie",{name:"CarePlus.Mvc.Session",value:cookies[role],url:base,path:"/"});
        for(const theme of ["light","dark"]){
          const url=page.url+(page.url==="/Verification/Doctor"?"?flow=signup":"");
          // These legacy views immediately redirect to an existing destination.
          if(["/Patient/Profile/Invoices","/Pharmacy/Orders/Index","/Admin/AIServices/Index",
              "/Verification/Doctor","/Verification/Nurse","/Verification/Pharmacy"].includes(page.url)){
            const response=await fetch(base+url,{headers:role?{Cookie:"CarePlus.Mvc.Session="+cookies[role]}:{}});
            const markup=await response.text();
            assert.ok(response.ok && markup.includes("nabda-theme.css"),"Redirect view markup");
            checks++; continue;
          }
          await send("Page.navigate",{url:base+"/Home/Master"});
          await wait("location.pathname === '/Home/Master' && document.readyState !== 'loading'");
          await evaluate("localStorage.setItem('nabda-theme',"+JSON.stringify(theme)+"); true");
          await navigate(url);
          const state=await evaluate("({theme:document.documentElement.dataset.theme,body:getComputedStyle(document.body).backgroundColor,css:[...document.styleSheets].some(s=>s.href&&s.href.includes('nabda-theme.css'))})");
          assert.equal(state.theme,theme); assert.ok(state.css);
          if(theme==="dark") assert.equal(state.body,"rgb(11, 25, 36)");
          if(theme==="dark" && /\/(Doctor|Nurse|Pharmacy|Admin)\/Dashboard\/Index$/.test(page.url)){
            await wait("!!document.querySelector('.stat-card')");
            const card=await evaluate("(()=>{const s=getComputedStyle(document.querySelector('.stat-card'));return {bg:s.backgroundColor,image:s.backgroundImage}})()");
            assert.equal(card.bg,"rgb(21, 47, 61)"); assert.equal(card.image,"none");
            const colors=await evaluate("(()=>{const c=document.querySelector('.stat-card'),v=c.querySelector('strong,b');return [getComputedStyle(v).color,getComputedStyle(c).backgroundColor]})()");
            assert.ok(contrast(...colors)>=4.5,"Dashboard metric contrast "+colors);
            if(width===1440){
              const point=await evaluate("(()=>{const c=document.querySelector('.stat-card');c.scrollIntoView();const r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
              await send("Input.dispatchMouseEvent",{type:"mouseMoved",...point});
              assert.equal(await evaluate("getComputedStyle(document.querySelector('.stat-card')).backgroundColor"),card.bg);
            }
          }
          if(theme==="dark" && page.url==="/Auth/Login"){
            const input=await evaluate("getComputedStyle(document.querySelector('input[type=email]')).backgroundColor");
            assert.equal(input,"rgb(16, 37, 48)");
          }
          if(theme==="dark" && page.url==="/Admin/Revenue/Index"){
            await wait("!!document.querySelector('#ur-rows button')");
            await evaluate("document.querySelector('#ur-rows button').click(); true");
            await wait("document.querySelector('#ur-dialog').open");
            assert.equal(await evaluate("getComputedStyle(document.querySelector('#ur-dialog')).backgroundColor"),"rgb(21, 47, 61)");
            await evaluate("document.querySelector('#ur-close').click(); true");
          }
          if(process.env.THEME_CAPTURE_DIR && theme==="dark" &&
             ["/Home/Master","/Auth/Login","/Admin/Dashboard/Index","/Doctor/Dashboard/Index"].includes(page.url)){
            await delay(700);
            const shot=await send("Page.captureScreenshot",{format:"png"});
            await writeFile(join(process.env.THEME_CAPTURE_DIR,"theme-"+page.url.split("/").filter(Boolean).join("-")+"-"+width+".png"),Buffer.from(shot.data,"base64"));
          }
          if(/\/(Doctor|Nurse|Pharmacy|Admin)\/Dashboard\/Index$/.test(page.url)){
            await wait("document.documentElement.dataset.i18nReady === 'true'");
            assert.equal(await evaluate("document.querySelectorAll('.careplus-navbar, .portal-navbar, [data-theme-toggle]').length"), 0);
          }
          checks++;
        }
      }catch(e){failures.push(width+" "+page.url+" "+e.message);}
    }
    console.log("Checked viewport",width);
  }
  console.log("PASS page/theme/viewport checks:",checks);
  if(failures.length){console.error("FAIL",failures.join("\n"));process.exitCode=1;}
}finally{
  ws?.close(); chrome.kill(); await new Promise(r=>chrome.once("exit",r)).catch(()=>{});
  await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
}
