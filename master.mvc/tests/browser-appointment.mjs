import { chromium } from 'playwright';
import fs from 'node:fs';
const file=process.env.CAREPLUS_BROWSER_FIXTURE_FILE;
if(!file||!fs.existsSync(file))throw new Error('Fixture file required');
const f=JSON.parse(fs.readFileSync(file,'utf8'));
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();
 await page.goto(`${f.baseUrl}/log%20in/login.html`,{waitUntil:'networkidle'});
 await page.locator('#identity').fill(f.accounts.patient);await page.locator('#password').fill(f.password);
 await Promise.all([page.waitForURL(url=>!url.pathname.endsWith('/log%20in/login.html'),{waitUntil:'commit'}),page.getByRole('button',{name:/sign in/i}).click({noWaitAfter:true})]);
 await page.goto(`${f.baseUrl}/Book/index.html`,{waitUntil:'networkidle'});
 const doctor=page.locator('#doctor');await doctor.waitFor();
 const values=await doctor.locator('option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean));
 if(!values.length)throw new Error('No temporary doctor option available');
 await page.locator('#area').selectOption({label:'Amman'});
 await doctor.selectOption(values[values.length-1]);
 await Promise.all([page.waitForURL(/Book\/Time/, {waitUntil:'commit'}),page.getByText(/Find Available Time/i).click({noWaitAfter:true})]);
 const date=new Date();date.setDate(date.getDate()+35);const iso=date.toISOString().slice(0,10);
 await page.locator('#appointmentDate').fill(iso);await page.locator('.time-slot').first().click();
 await Promise.all([page.waitForURL(/Book\/Review/,{waitUntil:'commit'}),page.locator('#continueButton').click({noWaitAfter:true})]);
 await Promise.all([page.waitForURL(/Book\/(Payment|Success)/,{waitUntil:'commit'}),page.locator('#confirmButton').click({noWaitAfter:true})]);
 const body=await page.locator('body').innerText();if(!/pending|doctor accepts|payment/i.test(body))throw new Error('Pending payment state was not displayed');
 await page.goto(`${f.baseUrl}/Profile/index.html`,{waitUntil:'networkidle'});await page.getByRole('tab',{name:/My Appointments/i}).click();
 console.log('PASS: browser temporary appointment created, pending payment displayed, and My Appointments opened');
}finally{await browser.close();}
