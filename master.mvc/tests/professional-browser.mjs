import { chromium } from 'playwright';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import crypto from 'node:crypto';
const root=process.cwd(), base=process.env.CAREPLUS_TEST_URL||JSON.parse(fs.readFileSync('Properties/launchSettings.json')).profiles['CarePlus.Mvc'].applicationUrl.split(';')[0];
const connection=JSON.parse(fs.readFileSync('appsettings.json')).ConnectionStrings.CarePlusDatabase;
const marker='onboarding-test-'+crypto.randomBytes(6).toString('hex'), password='Cp!'+crypto.randomBytes(18).toString('hex');
function sql(query){const r=spawnSync('powershell.exe',['-NoProfile','-File','tests/support/sql-query.ps1'],{input:JSON.stringify({connection,query,parameters:{marker}}),encoding:'utf8'});if(r.status)throw Error(r.stderr);return JSON.parse(r.stdout||'[]');}
const browser=await chromium.launch({headless:true});
const files=[];
try {
 const admin=await browser.newContext();
 async function api(context,path,body){const t=await (await context.request.get(base+'/api/auth/antiforgery')).json();return context.request.post(base+path,{data:body,headers:{'X-CSRF-TOKEN':t.token}});}
 const adminEmail=marker+'-admin@example.test';
 if(!(await api(admin,'/api/auth/register',{name:marker,email:adminEmail,password,phone:'0790000000',role:'patient'})).ok())throw Error('Admin fixture registration failed');
 sql("UPDATE dbo.[User] SET RoleID=(SELECT RoleID FROM dbo.[Role] WHERE RoleName='Admin') WHERE Email=@marker+'-admin@example.test'; SELECT 1 ok;");
 if(!(await api(admin,'/api/auth/login',{email:adminEmail,password})).ok())throw Error('Admin fixture login failed');
 for(const role of ['nurse','pharmacy'])for(const decision of ['approve','reject']){
  const context=await browser.newContext(),page=await context.newPage(),email=marker+'-'+role+'-'+decision+'@example.test';
  await page.goto(base+'/log%20in/register.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.CarePlusAuth);
  const form=page.locator('#register-form');
  for(const [name,value] of Object.entries({name:marker,email,phone:'0790000000',password,confirm:password}))await form.locator(`[name="${name}"]`).fill(value);
  await form.locator('[name="role"]').selectOption(role);
  await form.locator('[type="submit"]').click();
  await page.waitForURL('**/'+(role==='nurse'?'Nurse':'Pharmacy')+'Verification/index.html',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!document.querySelector('#graduation-year option[value="2020"]')||!!document.querySelector('#pharmacy-form'));
  const fields=role==='nurse'?{university:'Test College',licenseNumber:'TEST-ONLY',licenseExpiry:'2028-12-01'}:{pharmacyName:marker,responsiblePharmacist:'Test Pharmacist',licenseNumber:'TEST-ONLY',licenseExpiry:'2028-12-01',city:'Amman',address:'Isolated test address',contactPhone:'0790000000'};
  for(const [name,value]of Object.entries(fields))await page.locator(`[name="${name}"]`).fill(value);
  if(role==='nurse'){await page.locator('[name="qualification"]').selectOption({label:'Nursing Diploma'});await page.locator('[name="graduationYear"]').selectOption('2020');}
  for(const input of await page.locator('input[type="file"][required]').all())await input.setInputFiles({name:'TEST-ONLY.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n% Disposable test document, not a license\n%%EOF')});
  await page.locator('[name="confirmation"]').check();
  if((await api(context,'/api/auth/login',{email,password})).status()!==401)throw Error('Pending login not blocked');
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(()=>document.querySelector('#app-status')?.textContent.includes('Pending Verification'),{timeout:20000});
  const rows=sql("SELECT a.ApplicationID,a.Status,u.IsActive FROM dbo.ProfessionalApplication a JOIN dbo.[User] u ON u.UserID=a.UserID WHERE u.Email LIKE @marker+'%';");
  const snapshot=await (await admin.request.get(base+'/api/user/bootstrap')).json();
  const user=snapshot.users.find(u=>u.email===email),app=snapshot.professionalApplications.find(a=>a.userId===user?.id);
  if(!app||app.status!=='Pending Verification'||Object.keys(app.documents).length<3)throw Error('Admin application/documents missing');
  const notices=sql("SELECT COUNT(*) n FROM dbo.Notification n JOIN dbo.[User] u ON u.UserID=n.UserID WHERE u.Email=@marker+'-admin@example.test' AND n.Title='Professional verification requested';");
  if(notices[0].n<1)throw Error('Real submission notification not delivered');
  const adminPage=await admin.newPage();await adminPage.goto(base+'/shared/notifications.html',{waitUntil:'domcontentloaded'});
  const notice=adminPage.locator('.cpn-page-card').filter({hasText:'Professional verification requested'}).first();await notice.waitFor();
  await notice.locator('[data-cpn-open]').click();await adminPage.waitForURL('**/Admin/index.html',{waitUntil:'domcontentloaded'});
  console.log('PASS real submission event -> Admin notification -> browser navigation');await adminPage.close();
  const docRows=sql("SELECT d.FileUrl FROM dbo.Document d JOIN dbo.ProfessionalApplication a ON a.ApplicationID=d.ApplicationID JOIN dbo.[User] u ON u.UserID=a.UserID WHERE u.Email LIKE @marker+'%';");files.push(...docRows.map(d=>d.FileUrl));
  const review=await api(admin,'/api/professional-verification/'+app.id+'/review',{decision,reason:decision==='reject'?'Disposable test rejection':''});if(!review.ok())throw Error(await review.text());
  const login=await api(context,'/api/auth/login',{email,password});if(login.status()!==(decision==='approve'?200:401))throw Error('Post-review login incorrect');
  console.log('PASS browser signup, redirect, documents, submission, admin data, SQL and '+decision+': '+role);
  await context.close();
 }
}finally{
 await browser.close();
 const docs=sql("SELECT d.FileUrl FROM dbo.Document d JOIN dbo.ProfessionalApplication a ON a.ApplicationID=d.ApplicationID JOIN dbo.[User] u ON u.UserID=a.UserID WHERE u.Email LIKE @marker+'%';");
 sql("DELETE d FROM dbo.Document d JOIN dbo.ProfessionalApplication a ON a.ApplicationID=d.ApplicationID JOIN dbo.[User] u ON u.UserID=a.UserID WHERE u.Email LIKE @marker+'%'; DELETE FROM dbo.ActivityLog WHERE ActorUserID IN (SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.Notification WHERE UserID IN (SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%') OR Message LIKE '%'+@marker+'%'; DELETE FROM dbo.NurseProfile WHERE UserID IN (SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.Pharmacy WHERE UserID IN (SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.ProfessionalApplication WHERE UserID IN (SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN (SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.[User] WHERE Email LIKE @marker+'%'; SELECT COUNT(*) RemainingFixtures FROM dbo.[User] WHERE Email LIKE @marker+'%';").forEach(r=>console.log(JSON.stringify(r)));
 for(const doc of docs)if(/^[a-f0-9]{32}$/.test(doc.FileUrl))fs.rmSync(root+'/App_Data/Documents/'+doc.FileUrl,{force:true});
}
