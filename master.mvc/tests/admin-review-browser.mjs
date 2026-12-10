import {chromium} from 'playwright';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
const base=process.env.CAREPLUS_TEST_URL||JSON.parse(fs.readFileSync('Properties/launchSettings.json')).profiles['CarePlus.Mvc'].applicationUrl;
const connection=JSON.parse(fs.readFileSync('appsettings.json')).ConnectionStrings.CarePlusDatabase;
const marker='review-ui-'+crypto.randomBytes(6).toString('hex'),password='Cp!'+crypto.randomBytes(20).toString('hex');
const files=[];
function sql(query){const r=spawnSync('powershell.exe',['-NoProfile','-File','tests/support/sql-query.ps1'],{input:JSON.stringify({connection,query,parameters:{marker}}),encoding:'utf8'});if(r.status)throw Error(r.stderr);return JSON.parse(r.stdout||'[]');}
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext();
 async function post(path,data){const t=await(await context.request.get(base+'/api/auth/antiforgery')).json();const r=await context.request.post(base+path,{data,headers:{'X-CSRF-TOKEN':t.token}});if(!r.ok())throw Error(await r.text());return r.json();}
 await post('/api/auth/register',{name:marker,email:marker+'@example.test',phone:'0790000000',password,role:'patient'});
 sql("UPDATE dbo.[User] SET RoleID=(SELECT RoleID FROM dbo.[Role] WHERE RoleName='Admin') WHERE Email=@marker+'@example.test'; SELECT 1 ok;");
 const page=await context.newPage();await page.goto(base+'/log%20in/login.html');await page.locator('#identity').fill(marker+'@example.test');await page.locator('#password').fill(password);await page.locator('#login-form button[type=submit]').click();await page.waitForURL('**/Admin/index.html',{waitUntil:'domcontentloaded'});
 for(const role of ['doctor','nurse','pharmacy'])for(const decision of ['approve','reject']){
  const email=marker+'-'+role+'-'+decision+'@example.test';
  const reg=await post('/api/auth/register',{name:marker+' '+role,email,phone:'0790000000',password,role});
  const file=crypto.randomBytes(16).toString('hex');files.push(file);fs.mkdirSync('App_Data/Documents',{recursive:true});fs.writeFileSync('App_Data/Documents/'+file,'%PDF-1.4\n% DISPOSABLE TEST DOCUMENT\n%%EOF');
  sql(`DECLARE @uid INT=(SELECT UserID FROM dbo.[User] WHERE Email=@marker+'-${role}-${decision}@example.test'); DECLARE @id INT=(SELECT MAX(ApplicationID) FROM dbo.ProfessionalApplication WHERE UserID=@uid); UPDATE dbo.ProfessionalApplication SET Status='Pending Verification',LicenseNumber='TEST-ONLY',LicenseExpiresAt='2028-12-01',UniversityName='Test College',GraduationYear=2020,SubmittedAt=SYSUTCDATETIME() WHERE ApplicationID=@id; UPDATE dbo.CarePlusUserProfile SET Details=JSON_MODIFY(Details,'$.professionalApplicationDetails',JSON_QUERY((SELECT (SELECT TOP 1 SpecialtyName FROM dbo.Specialty ORDER BY SpecialtyID) specialization,'Test College' university,'Nursing Diploma' qualification,'${marker}' pharmacyName,'Test Pharmacist' responsiblePharmacist,'Amman' city,'Test address' address,'0790000000' contactPhone,CAST(1 AS BIT) confirmation FOR JSON PATH,WITHOUT_ARRAY_WRAPPER))) WHERE UserID=@uid; INSERT dbo.Document(ApplicationID,DocumentType,FileUrl,VerificationStatus,UploadedAt) SELECT @id,v.kind,'${file}','Pending',SYSUTCDATETIME() FROM (VALUES('proofOfIdentity'),('${role==='doctor'?'universityDegree':role==='nurse'?'nursingDegree':'pharmacyLicense'}'),('${role==='pharmacy'?'pharmacistLicense':'practiceLicense'}'))v(kind); SELECT @id id;`);
  const folder={doctor:'Doctors',nurse:'Nurses',pharmacy:'Pharmacies'}[role];await page.goto(base+'/Admin/'+folder+'/index.html',{waitUntil:'domcontentloaded'});
  const open=role==='pharmacy'?`[data-open-professional-app="${reg.applicationId}"]`:`[data-action="application-details"][data-application-id="${reg.applicationId}"]`;
  await page.locator(open).click();const dialog=page.locator('dialog[open]');await dialog.getByText('TEST-ONLY',{exact:true}).waitFor();
  const buttons=dialog.locator(role==='pharmacy'?'[data-document-id]':'[data-application-file]');if(await buttons.count()<3)throw Error('Missing document buttons');
  const documentResponse=page.waitForResponse(r=>r.url().includes('/api/professional-verification/documents/'));
  await buttons.first().click();const preview=await documentResponse;if(!preview.ok())throw Error('Document download failed');
  if(!preview.headers()['content-type']?.includes('application/pdf')||!preview.headers()['content-disposition']?.startsWith('inline'))throw Error('PDF preview headers incorrect');
  const downloadLink=dialog.getByRole('link',{name:'Download Document'}).first();
  const downloadEvent=page.waitForEvent('download');await downloadLink.click();const downloaded=await downloadEvent;
  if(!downloaded.suggestedFilename().endsWith('.pdf'))throw Error('PDF filename extension missing');
  const downloadedPath=await downloaded.path();if(!fs.readFileSync(downloadedPath).subarray(0,4).equals(Buffer.from('%PDF')))throw Error('Downloaded PDF bytes corrupted');
  console.log('PASS PDF inline headers, browser download, PDF extension and unchanged bytes: '+role);
  const response=page.waitForResponse(r=>r.url().endsWith('/'+reg.applicationId+'/review'));
  await dialog.locator(role==='pharmacy'?`[data-review="${decision}"]`:`[data-application-review="${decision}"]`).click();
  if(decision==='reject'){await page.locator('.review-reason-dialog textarea').fill('Disposable UI test rejection');await page.locator('.review-reason-dialog__submit').click();}
  const reviewed=await response;if(!reviewed.ok())throw Error(await reviewed.text());
  const result=sql(`SELECT a.Status,u.IsActive,r.RoleName FROM dbo.[User] u JOIN dbo.[Role] r ON r.RoleID=u.RoleID JOIN dbo.ProfessionalApplication a ON a.UserID=u.UserID WHERE u.Email=@marker+'-${role}-${decision}@example.test';`)[0];
  if(result.Status!==(decision==='approve'?'Approved':'Rejected')||Boolean(result.IsActive)!==(decision==='approve'))throw Error('SQL review mismatch');
  console.log('PASS actual Admin UI: '+role+' details, document button, '+decision+', SQL activation='+result.IsActive);
 }
}finally{
 await browser.close();
 sql("DELETE d FROM dbo.Document d JOIN dbo.ProfessionalApplication a ON a.ApplicationID=d.ApplicationID JOIN dbo.[User] u ON u.UserID=a.UserID WHERE u.Email LIKE @marker+'%'; DELETE FROM dbo.ActivityLog WHERE ActorUserID IN(SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.Notification WHERE UserID IN(SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.DoctorProfile WHERE UserID IN(SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.NurseProfile WHERE UserID IN(SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.Pharmacy WHERE UserID IN(SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.ProfessionalApplication WHERE UserID IN(SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN(SELECT UserID FROM dbo.[User] WHERE Email LIKE @marker+'%'); DELETE FROM dbo.[User] WHERE Email LIKE @marker+'%'; SELECT COUNT(*) RemainingFixtures FROM dbo.[User] WHERE Email LIKE @marker+'%';").forEach(r=>console.log(JSON.stringify(r)));
 for(const file of files)fs.rmSync('App_Data/Documents/'+file,{force:true});
}
