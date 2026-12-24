import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import {join, resolve, sep} from 'node:path';

// Browser-only regression checks with synthetic data; no application database is modified.
const root = process.cwd();
const pages = {
  pharmacy: ['Views/Admin/Pharmacies/index.cshtml', 'controllers/Admin/admin.js'],
  profile: ['Views/Admin/Pharmacies/profile.cshtml', 'controllers/Admin/Pharmacies/profile.js'],
  nurses: ['Views/Admin/Nurses/index.cshtml', 'controllers/Admin/Doctors/providers.js'],
  doctors: ['Views/Admin/Doctors/index.cshtml', 'controllers/Admin/Doctors/providers.js'],
  appointments: ['Views/Admin/Appointments/index.cshtml', 'controllers/Admin/admin.js']
};
const fixture = `
const db = {
  categories: [], orders: [], notifications: [], products: [],
  pharmacies: [{id:'4',name:'Test Pharmacy',area:'Amman',address:'Test address',phone:'0790000000',email:'test@example.test',status:'Active',openingHours:'09:00–17:00',inventory:[]}],
  users: [{id:'7',nurseId:'3',role:'Nurse',name:'Test Nurse',email:'nurse@example.test',status:'Active'},
          {id:'8',nurseId:'5',role:'Nurse',name:'Second Nurse',status:'Active'},
          {id:'12',doctorId:'6',role:'Doctor',name:'Test Doctor',email:'doctor@example.test',phone:'0790000000',specialty:'Cardiology',experience:5,status:'Active'}],
  professionalApplications: [{id:'9',userId:'7',role:'nurse',status:'Approved',qualification:'Nursing diploma',experience:'4'}],
  careRequests: [{id:'1',assignedNurseId:'3',status:'Completed'},{id:'2',assignedNurseId:'3',status:'Pending'}],
  appointments: [{id:'11',patient:'Test Patient',doctor:'Test Doctor',status:'Requested',depositPaid:0,consultationFee:30,remainingBalance:30,commissionAmount:6}]
};
window.testRequests = [];
window.CarePlusPageState = {values:{getItem:()=>JSON.stringify({defaultRate:20,pharmacyRates:{'4':15},careProviderRates:{},careCommissionRate:20}),setItem:()=>{}}};
window.CarePlusApi = {request:async (url,options) => {
  window.testRequests.push({url,options});
  if(url==='/api/admin/pharmacies/4/status') db.pharmacies[0].status=options.body.status;
  if(url==='/api/admin/users/12') db.users.find(u=>u.id==='12').status=options.body.status;
  return {ok:true};
}};
window.CarePlusData = {
  list:name=>(db[name]||[]).map(row=>({...row})),
  get:(name,id)=>(db[name]||[]).find(row=>String(row.id)===String(id))||null,
  updateAccountStatus:async(id,status)=>{await window.CarePlusApi.request('/api/admin/users/'+id,{method:'PATCH',body:{status}});return true;},
  newestFirst:rows=>[...rows], subscribe:()=>()=>{}, refresh:async()=>db
};
`;
const allowedScripts = new Set(['models/careplus-pharmacy.js', ...Object.values(pages).map(p=>p[1])]);
const server = createServer(async (req,res)=>{
  const url=new URL(req.url,'http://localhost');
  try {
    if(url.pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(fixture);return;}
    const script=url.pathname.slice(1);
    if(allowedScripts.has(script)){res.setHeader('Content-Type','text/javascript');res.end(await readFile(join(root,'wwwroot/js',script)));return;}
    const page=pages[script];
    if(!page){res.writeHead(404).end();return;}
    const view=await readFile(join(root,page[0]),'utf8');
    const match=view.match(/<body([^>]*)>([\s\S]*?)<\/body>/i);
    if(!match)throw Error('Missing body');
    const body=match[2].replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/^\s*@await Html\.PartialAsync[^\r\n]*/gm,'');
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end('<!doctype html><html><head><meta charset="utf-8"></head><body'+match[1]+'>'+body+
      '<script src="/fixture.js"></script><script src="/models/careplus-pharmacy.js"></script><script src="/'+page[1]+'"></script></body></html>');
  } catch(error){res.writeHead(500).end(String(error));}
});
await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).on('error',reject));
const base='http://127.0.0.1:'+server.address().port;
const tempRoot=resolve(root,'.tmp');
await mkdir(tempRoot,{recursive:true});
const profile=await mkdtemp(join(tempRoot,'admin-ui-'));
const chrome=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],
  {windowsHide:true,stdio:['ignore','ignore','pipe']});
let ws;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
try {
  const endpoint=await Promise.race([
    new Promise((resolve,reject)=>{let output='';chrome.stderr.on('data',b=>{output+=b;const m=output.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(m)resolve(m[1]);});chrome.on('error',reject);chrome.on('exit',code=>reject(Error('Chrome exited '+code)));}),
    delay(15000).then(()=>{throw Error('Chrome startup timeout');})
  ]);
  const target=await (await fetch('http://'+new URL(endpoint).host+'/json/new?about:blank',{method:'PUT'})).json();
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let seq=0;const pending=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(Error(m.error.message)):r(m.result);}};
  const send=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,[r,j]);ws.send(JSON.stringify({id,method,params}));});
  await send('Page.enable');await send('Runtime.enable');
  const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
  const navigate=async path=>{
    await send('Page.navigate',{url:base+'/'+path});
    for(let i=0;i<100;i++){await delay(100);try{if(await evaluate('location.pathname==='+JSON.stringify('/'+path.split('?')[0])+' && document.readyState==="complete" && !!window.CarePlusPharmacy'))return;}catch{}}
    throw Error('Page did not load: '+path);
  };
  const click=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  await navigate('pharmacy');
  assert.equal(await evaluate('!!document.querySelector("[data-action=add]")'),false);
  assert.match(await evaluate('document.querySelector("[data-table-body]").textContent'),/15%[\s\S]*09:00/);
  assert.doesNotMatch(await evaluate('document.querySelector("[data-table-head]").textContent'),/Password|Distance/);
  await click('[data-action="edit"]');
  assert.deepEqual(await evaluate('Array.from(document.querySelector("[data-form-fields]").querySelectorAll("input,select,textarea")).filter(x=>!x.readOnly&&!x.disabled).map(x=>x.name)'),['status']);
  await evaluate('document.querySelector("[data-record-form] select").value="Inactive";document.querySelector("[data-record-form]").requestSubmit()');
  await delay(150);
  assert.equal(await evaluate('window.testRequests[0].url'),'/api/admin/pharmacies/4/status');
  assert.match(await evaluate('document.querySelector("[data-table-body]").textContent'),/Inactive/);
  console.log('PASS pharmacy directory and status-only editing (fixture)');
  await navigate('profile?id=4');
  assert.match(await evaluate('document.querySelector("[data-details]").textContent'),/Opening hours[\s\S]*09:00[\s\S]*15%/);
  await click('[data-edit-profile]');
  assert.deepEqual(await evaluate('Array.from(document.querySelector("[data-form-fields]").querySelectorAll("input,select,textarea")).filter(x=>!x.readOnly&&!x.disabled).map(x=>x.name)'),['status']);
  await evaluate('document.querySelector("[data-pharmacy-form] select").value="Inactive";document.querySelector("[data-pharmacy-form]").requestSubmit()');
  await delay(150);
  assert.equal(await evaluate('window.testRequests[0].url'),'/api/admin/pharmacies/4/status');
  assert.equal(await evaluate('document.querySelector("[data-status]").textContent'),'Inactive');
  console.log('PASS pharmacy profile details and status-only editor (fixture)');
  await navigate('nurses');
  assert.equal(await evaluate('!!document.querySelector("[data-add-provider]")'),false);
  await click('[data-action="details"][data-id="7"]');
  const nurse=await evaluate('document.querySelector("[data-details-grid]").textContent');
  assert.match(nurse,/QualificationsNursing diploma/);assert.match(nurse,/Experience4 years/);
  assert.match(nurse,/Assigned requests2/);assert.match(nurse,/Completed requests1/);
  await click('[data-details-actions] [data-action="edit"]');
  assert.equal(await evaluate('document.querySelector("[data-provider-form] [name=qualifications]").value'),'Nursing diploma');
  assert.equal(await evaluate('document.querySelector("[data-provider-form] [name=experience]").value'),'4');
  assert.equal(await evaluate('document.querySelector("[data-provider-form] [name=qualifications]").readOnly && document.querySelector("[data-provider-form] [name=experience]").readOnly'),true);
  assert.deepEqual(await evaluate('Array.from(document.querySelector("[data-provider-form]").querySelectorAll("input,select,textarea")).filter(x=>!x.readOnly&&!x.disabled).map(x=>x.name)'),['commissionRate','status']);
  await evaluate('document.querySelector("[data-provider-dialog]").close()');
  await click('[data-action="details"][data-id="8"]');
  assert.match(await evaluate('document.querySelector("[data-details-grid]").textContent'),/Completed requests0/);
  console.log('PASS nurse application fallback and request counts (fixture)');
  await navigate('doctors');
  assert.equal(await evaluate('!!document.querySelector("[data-add-provider]")'),false);
  const doctorHeaders=await evaluate('Array.from(document.querySelector("[data-provider-rows]").closest("table").querySelectorAll("th")).map(x=>x.textContent)');
  assert.deepEqual(doctorHeaders,['Name','Status','Details']);
  await click('[data-action="details"][data-id="12"]');
  await click('[data-details-actions] [data-action="edit"]');
  assert.equal(await evaluate('document.querySelector("[data-provider-form] [name=specialty]").value'),'Cardiology');
  assert.deepEqual(await evaluate('Array.from(document.querySelector("[data-provider-form]").querySelectorAll("input,select,textarea")).filter(x=>!x.readOnly&&!x.disabled).map(x=>x.name)'),['commissionRate','status']);
  await evaluate('document.querySelector("[data-provider-form] [name=commissionRate]").value="15";document.querySelector("[data-provider-form] [name=status]").value="Inactive";document.querySelector("[data-provider-form]").requestSubmit()');
  await delay(150);
  assert.deepEqual(await evaluate('window.testRequests.map(r=>r.url)'),['/api/admin/users/12','/api/admin/commission-rules']);
  assert.equal(await evaluate('window.testRequests[1].options.body.rate'),15);
  console.log('PASS doctor read-only fields and status/commission updates (fixture)');
  await navigate('appointments');
  const headers=await evaluate('Array.from(document.querySelector("[data-table-head]").querySelectorAll("th")).map(x=>x.textContent)');
  assert.ok(headers.includes('Deposit paid'));assert.ok(!headers.includes('Commission status'));assert.ok(!headers.includes('Balance'));
  assert.match(await evaluate('document.querySelector("[data-table-body]").textContent'),/JOD 0.00/);
  console.log('PASS appointment deposit-only amounts (fixture)');
} finally {
  ws?.close();chrome.kill();server.close();
  if(resolve(profile).startsWith(tempRoot+sep) && resolve(profile).split(sep).at(-1).startsWith('admin-ui-')) {
    await delay(800);await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:250});
  }
}
