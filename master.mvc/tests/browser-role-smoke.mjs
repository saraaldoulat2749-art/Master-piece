// Requires CAREPLUS_BROWSER_FIXTURE_FILE created by workflow-integration.py.
// Uses independent contexts and never reads real-user credentials.
import { chromium } from 'playwright';
import fs from 'node:fs';

const fixturePath = process.env.CAREPLUS_BROWSER_FIXTURE_FILE;
if (!fixturePath || !fs.existsSync(fixturePath)) throw new Error('Temporary browser fixture file is required.');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const destinations = {
  patient: ['/Profile/index.html', 'Personal Information'],
  doctor: ['/Doctor/index.html', 'Doctor'],
  nurse: ['/Nurse/index.html', 'Nurse'],
  pharmacy: ['/Pharmacy/dashboard.html', 'Pharmacy'],
  admin: ['/Admin/index.html', 'Admin'],
  other: ['/Home/Master.html', 'CarePlus'],
};

const browser = await chromium.launch({ headless: true });
try {
  for (const [role, email] of Object.entries(fixture.accounts)) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${fixture.baseUrl}/log%20in/login.html`, { waitUntil: 'networkidle' });
    await page.locator('#identity').fill(email);
    await page.locator('#password').fill(fixture.password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(url => !url.pathname.endsWith('/log%20in/login.html'));
    const [path, expectedText] = destinations[role];
    await page.goto(`${fixture.baseUrl}${path}`, { waitUntil: 'networkidle' });
    await page.getByText(expectedText, { exact: false }).first().waitFor();
    console.log(`PASS: browser ${role} login and ${path}`);
    await context.close();
  }
} finally {
  await browser.close();
}
