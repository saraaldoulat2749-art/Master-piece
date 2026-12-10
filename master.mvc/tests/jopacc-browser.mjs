import {chromium} from 'playwright';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:5134';
const connection='Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True';
const results=[];
function sql(query){const r=spawnSync('powershell.exe',['-NoProfile','-File','tests/support/sql-query.ps1'],{input:JSON.stringify({connection,query:"IF DB_NAME()<>N'CarePlusSystemDB_Test' THROW 51000,'Unsafe target',1; "+query,parameters:{}}),encoding:'utf8'});if(r.status)throw Error(r.stderr);return JSON.parse(r.stdout||'[]');}
function pass(test){results.push({test,status:'PASS'});console.log('PASS '+test);}
let browser,id,pharmacyId,appointmentId,storeId;
try{
 id=sql("INSERT CareRequest(PatientUserID,CareServiceID,PreferredNurseID,VisitAddressSnapshot,ElderlyName,PreferredStartAt,DurationHours,QuotedTotal,Status,CreatedAt) OUTPUT INSERTED.CareRequestID VALUES(1,1,1,N'JoPACC isolated address',N'JoPACC browser test',DATEADD(day,12,SYSUTCDATETIME()),3,60,N'Accepted',SYSUTCDATETIME());")[0].CareRequestID;
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:1280,height:960}});
 const page=await context.newPage();
 await page.goto(base+'/log%20in/login.html',{waitUntil:'domcontentloaded'});
 assert.equal(new URL(page.url()).origin,base);
 await page.locator('#identity').fill('patient@careplus.test');await page.locator('#password').fill('Demo123!');
 const login=page.waitForResponse(r=>r.url().endsWith('/api/auth/login'));
 await page.locator('#login-form button[type=submit]').click();assert.ok((await login).ok());
 await page.waitForURL(url=>!url.pathname.endsWith('login.html'),{waitUntil:'domcontentloaded'});
 await page.goto(base+'/Profile/payment.html?requestId='+id,{waitUntil:'domcontentloaded'});
 const button=page.getByRole('button',{name:'CliQ عبر JoPACC Sandbox / وضع تجريبي',exact:true});
 await button.waitFor({state:'visible'});await button.scrollIntoViewIfNeeded();
 const response=page.waitForResponse(r=>r.url().endsWith('/api/payments/sandbox')&&r.request().method()==='POST');
 await button.click();const started=await response;assert.ok(started.ok(),await started.text());
 const reply=await started.json();assert.equal(reply.amount,12);assert.equal(reply.mode,'Simulated');assert.equal(reply.settlementVerified,false);
 await page.getByText(/JoPACC غير مفعّل/).waitFor();pass('Actual care payment button / SQL 60 total -> 12 deposit / disabled fallback');
 assert.equal(sql(`SELECT COUNT(*) N FROM Payment WHERE CareRequestID=${id}`)[0].N,0);pass('Simulation never inserts a successful payment or confirms a booking');
 const csrf=await context.request.post(base+'/api/payments/sandbox',{data:{type:'care',targetId:id}});assert.equal(csrf.status(),400);pass('CSRF rejection');
 const security=await (await context.request.get(base+'/api/auth/antiforgery')).json();
 const invalid=await context.request.post(base+'/api/payments/sandbox',{headers:{'X-CSRF-TOKEN':security.token},data:{type:'care',targetId:2147483647,amount:0.01,userId:1}});assert.equal(invalid.status(),403);pass('Missing or non-owned target rejected; browser price is not accepted');
 const anonymous=await browser.newContext();assert.equal((await anonymous.request.get(base+'/api/payments/sandbox/1/status')).status(),401);await anonymous.close();pass('Unauthenticated status rejected');
 // Real browser button on AI page, amount comes from the configured server catalogue.
 await page.goto(base+'/Payment/index.html',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'CliQ عبر JoPACC Sandbox / وضع تجريبي',exact:true}).waitFor();
 const aiResponse=page.waitForResponse(r=>r.url().endsWith('/api/payments/sandbox')&&r.request().method()==='POST');
 await page.getByRole('button',{name:'CliQ عبر JoPACC Sandbox / وضع تجريبي',exact:true}).click();
 const ai=await aiResponse;assert.ok(ai.ok(),await ai.text());assert.equal((await ai.json()).amount,1);pass('AI Sandbox button uses server plan price; no paid access granted');
 pharmacyId=sql("INSERT PharmacyOrder(PatientUserID,PharmacyID,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt) OUTPUT INSERTED.PharmacyOrderID VALUES(1,1,N'JoPACC isolated address',50,N'Accepted',N'Not Started',SYSUTCDATETIME())")[0].PharmacyOrderID;
 appointmentId=sql("INSERT Appointment(PatientUserID,DoctorID,StartsAt,EndsAt,ConsultationFee,DepositAmount,Status,CreatedAt) OUTPUT INSERTED.AppointmentID VALUES(1,1,DATEADD(day,13,SYSUTCDATETIME()),DATEADD(minute,30,DATEADD(day,13,SYSUTCDATETIME())),40,4,N'Accepted',SYSUTCDATETIME())")[0].AppointmentID;
 storeId=sql("INSERT StoreOrder(PatientUserID,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt) OUTPUT INSERTED.StoreOrderID VALUES(1,N'JoPACC isolated address',17,N'Pending',N'Not Started',SYSUTCDATETIME())")[0].StoreOrderID;
 for(const [route,amount,name] of [[`/Pharmacy/payment.html?orderId=p-${pharmacyId}`,5,'Pharmacy commission'],[`/Book/Payment/index.html?appointmentId=${appointmentId}`,4,'Appointment deposit']]){
   await page.goto(base+route,{waitUntil:'domcontentloaded'});
   const pay=page.getByRole('button',{name:'CliQ عبر JoPACC Sandbox / وضع تجريبي',exact:true});
   await pay.waitFor({state:'visible'});await pay.scrollIntoViewIfNeeded();
   const pending=page.waitForResponse(r=>r.url().endsWith('/api/payments/sandbox')&&r.request().method()==='POST');await pay.click();
   const response=await pending;assert.ok(response.ok(),await response.text());const data=await response.json();assert.equal(data.amount,amount);assert.equal(data.settlementVerified,false);pass(name+' actual Sandbox button / server SQL amount / no settlement');
 }
 // Seeded test order reference only; price is deliberately not sent to the payment endpoint.
 await page.evaluate(async id=>{window.CarePlusPageState.session.setItem('careplusLatestOrder',JSON.stringify({id:'s-'+id,items:[],total:17,subtotal:17,deliveryFee:0,customer:{fullName:'Demo Patient'},paymentStatus:'Pending'}));await window.CarePlusPageState.flush();},storeId);
 await page.goto(base+'/Store/Basket/confirmation.html',{waitUntil:'domcontentloaded'});
 const storePay=page.getByRole('button',{name:'CliQ عبر JoPACC Sandbox / وضع تجريبي',exact:true});
 await storePay.waitFor({state:'visible'});await storePay.scrollIntoViewIfNeeded();
 const storeResponse=page.waitForResponse(r=>r.url().endsWith('/api/payments/sandbox')&&r.request().method()==='POST');await storePay.click();
 const storeResult=await storeResponse;assert.ok(storeResult.ok(),await storeResult.text());assert.equal((await storeResult.json()).amount,17);pass('Store confirmation Sandbox button uses SQL order total');
 await page.screenshot({path:'tests/jopacc-browser.png',fullPage:true});
}catch(error){results.push({test:'Browser execution',status:'FAIL',error:error.stack});process.exitCode=1;console.error(error);}
finally{
 if(browser)await browser.close();
 if(id){sql(`DELETE FROM Payment WHERE CareRequestID=${id};DELETE FROM CareRequest WHERE CareRequestID=${id};`);}
 if(pharmacyId)sql(`DELETE FROM Payment WHERE PharmacyOrderID=${pharmacyId};DELETE FROM PharmacyOrder WHERE PharmacyOrderID=${pharmacyId};`);
 if(appointmentId)sql(`DELETE FROM Payment WHERE AppointmentID=${appointmentId};DELETE FROM Appointment WHERE AppointmentID=${appointmentId};`);
 if(storeId)sql(`DELETE FROM Payment WHERE StoreOrderID=${storeId};DELETE FROM StoreOrder WHERE StoreOrderID=${storeId};`);
 if(storeId)sql("DELETE FROM CarePlusUserState WHERE UserID=1 AND StateKey=N'careplusLatestOrder';");
 const left=sql("SELECT COUNT(*) N FROM CareRequest WHERE ElderlyName=N'JoPACC browser test'")[0].N;
 results.push({test:'RemainingJoPaccBrowserFixtures',count:left,status:left===0?'PASS':'FAIL'});
 fs.writeFileSync('tests/jopacc-browser-result.json',JSON.stringify({database:'CarePlusSystemDB_Test',results},null,2));
 console.log('RemainingJoPaccBrowserFixtures = '+left);
}
