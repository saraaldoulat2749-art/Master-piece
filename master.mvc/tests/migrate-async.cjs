const fs=require('fs'),path=require('path');
const acorn={};new Function('exports','module',process.binding('natives')['internal/deps/acorn/acorn/dist/acorn'])(acorn,{exports:acorn});
const methods=new Set(['create','update','remove','createAsync','updateAsync','createBooking','availableSlots','updatePharmacyLoginEmail','endDemoSession','updateAppointment','setOrderStatus','createOrder','cancelCustomerOrder','confirmCustomerReceipt','updatePharmacy','saveProfile','saveSchedule','saveSettings','reviewCommission','markCommissionPaid','refundOrder','recordPaymentFailure','submitDoctorApplication','submitNurseApplication','submitPharmacyApplication','reviewDoctorApplication','reviewNurseApplication','reviewPharmacyApplication','submitRenewal','reviewRenewal']);
const files=[];function scan(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())scan(p);else if(p.endsWith('.js'))files.push(p);}}scan('wwwroot/js');
let count=0;
for(const file of files){
 if(/careplus-data.js|backend-client.js/.test(file))continue;
 const source=fs.readFileSync(file,'utf8'),ast=acorn.parse(source,{ecmaVersion:'latest'}),parents=new Map(),functions=[],calls=[];
 const isFn=n=>n&&['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression'].includes(n.type);
 function walk(n,p){if(!n||typeof n!=='object'||!n.type)return;parents.set(n,p);if(isFn(n))functions.push(n);if(n.type==='CallExpression')calls.push(n);for(const [k,v]of Object.entries(n)){if(k==='parent')continue;if(Array.isArray(v))for(const child of v)walk(child,n);else if(v&&v.type)walk(v,n);}}walk(ast,null);
 function owner(n){let p=parents.get(n);while(p&&!isFn(p))p=parents.get(p);return p;}
 function nameOf(n){const p=parents.get(n);return n.id?.name||(p?.type==='VariableDeclarator'?p.id?.name:null);}
 const marked=new Set(functions.filter(n=>n.async)),names=new Set([...marked].map(nameOf).filter(Boolean)),awaited=new Set();
 let changed=true;while(changed){changed=false;for(const call of calls){
 const expr=call.callee,p=parents.get(call);
 const external=expr.type==='MemberExpression'&&methods.has(expr.property.name)&&/(CarePlusData|CarePlusClinic|CarePlusPharmacy|CarePlusAuth|CarePlusLicenses|dataStore|\bdata\b|\bstore\b|\bclinic\b|pharmacyApi|commissionApi|settingsApi|\bapi\b)/.test(source.slice(expr.object.start,expr.object.end));
 if(!external&&!(expr.type==='Identifier'&&names.has(expr.name)))continue;
 if(p?.type==='AwaitExpression'||p?.type==='ChainExpression'&&parents.get(p)?.type==='AwaitExpression'||p?.type==='MemberExpression'&&['then','catch','finally'].includes(p.property.name))continue;
 awaited.add(call);const fn=owner(call);if(fn&&!marked.has(fn)){marked.add(fn);const name=nameOf(fn);if(name)names.add(name);changed=true;}
 }}
 const edits=[];let wrap=false;
 for(const call of awaited){edits.push([call.start,'(await '],[call.end,')']);if(!owner(call))wrap=true;}
 for(const fn of marked){if(!fn.async){const p=parents.get(fn);edits.push([p?.type==='Property'&&p.method?p.start:fn.start,'async ']);}
 const p=parents.get(fn);if(p?.type==='CallExpression'&&parents.get(p)?.type==='ExpressionStatement'&&parents.get(parents.get(p))===ast)edits.push([p.start,'window.CarePlusPending = ']);}
 if(!edits.length)continue;
 let result=source;for(const [offset,text]of edits.sort((a,b)=>b[0]-a[0]))result=result.slice(0,offset)+text+result.slice(offset);
 if(wrap)result='window.CarePlusPending = (async () => {\n'+result+'\n})();\n';
 acorn.parse(result,{ecmaVersion:'latest'});fs.writeFileSync(file,result);count++;
}
console.log('Propagated async API calls in '+count+' files');
