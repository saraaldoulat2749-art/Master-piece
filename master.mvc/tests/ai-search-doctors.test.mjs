// Read-only integration test against the academic test database. No fixtures or SQL mutations.
import assert from 'node:assert/strict';
import {request} from 'playwright';
const base=process.env.CAREPLUS_AI_TEST_URL||'http://127.0.0.1:5132';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Use a local test host');
const client=await request.newContext({baseURL:base});
async function post(path,data){const csrf=await(await client.get('/api/auth/antiforgery')).json();return client.post(path,{data,headers:{'X-CSRF-TOKEN':csrf.token}});}
try{
 const anonymous=await post('/api/ai/action',{action:'SearchDoctors',parameters:{}});assert.equal(anonymous.status(),401);console.log('PASS anonymous SearchDoctors rejected');
 const login=await post('/api/auth/login',{email:'patient@careplus.test',password:'Demo123!'});assert.equal(login.status(),200);
 const noCsrf=await client.post('/api/ai/action',{data:{action:'SearchDoctors',parameters:{}}});assert.equal(noCsrf.status(),400);console.log('PASS SearchDoctors requires CSRF token');
 const response=await post('/api/ai/action',{action:'SearchDoctors',parameters:{specialty:'General',query:'Demo'}});assert.equal(response.status(),200);const result=await response.json();assert.equal(result.success,true);assert.equal(result.requiresConfirmation,false);assert.ok(Array.isArray(result.data)&&result.data.some(d=>d.doctorName==='Demo Doctor'));console.log('PASS authenticated SearchDoctors returns seeded SQL doctor without confirmation');
 const bootstrap=await(await client.get('/api/user/bootstrap')).json();for(const doctor of result.data){assert.ok(bootstrap.doctorProfiles.some(d=>Number(d.doctorId)===Number(doctor.doctorID)&&d.name===doctor.doctorName));assert.equal(doctor.email,undefined);assert.equal(doctor.passwordHash,undefined);}console.log('PASS booking page and action use matching doctor records; private fields absent');
 const injection=await(await post('/api/ai/action',{action:'SearchDoctors',parameters:{query:"%' OR 1=1 --"}})).json();assert.equal(injection.success,true);assert.deepEqual(injection.data,[]);console.log('PASS parameterized search treats SQL syntax as text');
 const invalid=await(await post('/api/ai/action',{action:'SearchDoctors',parameters:{query:'x'.repeat(151)}})).json();assert.equal(invalid.success,false);console.log('PASS oversized search rejected');
}finally{await client.dispose();}
