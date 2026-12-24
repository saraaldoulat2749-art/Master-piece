import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
let requests=[], fail=false, checks=0;
// The transport tests do not load the browser's import map or localization assets.
const client={window:{},document:{readyState:'loading',cookie:'',documentElement:{dataset:{},style:{}},
  querySelector:()=>({}),createElement:()=>({}),head:{append(){}},addEventListener(){}},fetch:async (url,options)=>{
  requests.push({url,options});
  return {ok:!fail,status:fail?400:200,json:async()=>fail?{ok:false,error:'Invalid request',errors:{Email:['Invalid']}}:url.includes('antiforgery')?{token:'request-token'}:{ok:true}};
}};
vm.runInNewContext(await readFile(new URL('../wwwroot/js/controllers/shared/backend-client.js',import.meta.url),'utf8'),client);
await client.window.CarePlusApi.request('/api/auth/login',{method:'POST',body:{email:'a@example.test',password:'password123'}});
assert.equal(requests[1].options.headers['X-CSRF-TOKEN'],'request-token'); checks++;
assert.equal(requests[1].options.credentials,'same-origin'); checks++;
await client.window.CarePlusApi.request('/api/auth/me'); assert.equal(requests.length,3); checks++;
fail=true;
await assert.rejects(client.window.CarePlusApi.request('/api/auth/register',{method:'POST',body:{}}),error=>error.message==='Invalid request' && error.errors.Email[0]==='Invalid'); checks++;
const values=new Map(); const events=[];let rejectSave=false, lastSave;
const fixture={users:[{id:'1',name:'Before',email:'a@example.test'}],appointments:[],orders:[],careRequests:[],pharmacies:[],notifications:[]};
const data={window:{CarePlusPageState:{values:{getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)}},CarePlusApi:{request:async(url,options)=>{
 lastSave={url,options};
 if(rejectSave)throw new Error('Save failed');
 return url.includes('bootstrap')?fixture:{ok:true,record:{id:'1',name:options.body.name,email:'a@example.test'}};
}},dispatchEvent:event=>events.push(event),addEventListener(){}},document:{currentScript:{src:'https://careplus.test/models/careplus-data.js'}},URL,CustomEvent:class{constructor(type,init){this.type=type;this.detail=init.detail;}},console};
vm.runInNewContext(await readFile(new URL('../wwwroot/js/models/careplus-data.js',import.meta.url),'utf8'),data);
await data.window.CarePlusPending;
assert.equal(data.window.CarePlusData.list('users')[0].name,'Before'); checks++;
const saved=await data.window.CarePlusData.updateAsync('users','1',{name:'After'});
assert.equal(saved.name,'After'); assert.equal(data.window.CarePlusData.get('users','1').name,'After'); checks++;
await data.window.CarePlusData.createAsync('products',{name:'Bandage',category:'2',price:4.25,quantity:3,status:'Available'});
assert.equal(lastSave.url,'/api/store/products');assert.equal(lastSave.options.body.categoryId,2);assert.equal(lastSave.options.body.isActive,true);checks++;
await data.window.CarePlusData.updateAsync('products','1',{name:'Bandage',category:'2',price:4.25,quantity:3,archived:true});
assert.equal(lastSave.url,'/api/store/products/1');assert.equal(lastSave.options.method,'PUT');assert.equal(lastSave.options.body.isActive,false);checks++;
rejectSave=true;const failed=await data.window.CarePlusData.updateAsync('users','1',{name:'Lost'});
assert.equal(failed,null); assert.equal(data.window.CarePlusData.get('users','1').name,'After');checks++;
assert.equal(data.window.CarePlusDataError,'Save failed');checks++;
// Authentication guards must wait for the server identity before redirecting.
let resolveAccount, redirects=[];
const authWindow={CarePlusApi:{request:()=>new Promise(resolve=>{resolveAccount=resolve;})},CarePlusOnReady:callback=>callback(),CarePlusData:{list:()=>[]},CarePlusPageState:{session:{setItem(){}},values:{setItem(){}}},addEventListener(){}};
const authDocument={currentScript:{src:'https://careplus.test/controllers/auth.js'},documentElement:{},
  body:{dataset:{protected:'true'},appendChild(){},append(){}},head:{appendChild(){},append(){}},
  querySelectorAll:()=>[],querySelector:()=>null,getElementById:()=>null,addEventListener(){},scripts:[],
  createElement:()=>({dataset:{},classList:{contains:()=>false}})};
const authContext={window:authWindow,document:authDocument,URL,location:{pathname:'/Book/index.html',href:'https://careplus.test/Book/index.html',replace:url=>redirects.push(url)},MutationObserver:class{observe(){}}};
vm.runInNewContext(await readFile(new URL('../wwwroot/js/controllers/auth.js',import.meta.url),'utf8'),authContext);
assert.equal(redirects.length,0);checks++;
resolveAccount({account:{id:'1',userId:1,role:'admin',email:'admin@example.test'}});
await authWindow.CarePlusPending;
assert.equal(authWindow.CarePlusAuth.currentAccount().id,'1');assert.equal(redirects.length,0);checks++;
console.log(`PASS: ${checks} Fetch, CSRF, hydration and failed-save checks`);
