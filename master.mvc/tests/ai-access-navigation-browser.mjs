// Real Chromium navigation against the isolated test host.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

const [base, email, password] = process.argv.slice(2);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !email?.endsWith("@example.test")) throw Error("Test host required");
let browser;
for (const path of ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"]) {
  try { await access(path); browser = path; break; } catch {}
}
if (!browser) throw Error("Chrome or Edge required");
const directory = await mkdtemp(join(tmpdir(), "nabda-access-check-"));
const child = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions",
  "--disable-background-networking", "--remote-debugging-port=0", "--user-data-dir=" + directory, "about:blank"],
  { windowsHide: true, stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { const value = await fn(); if (value) return value; } catch {} await sleep(100); }
  throw Error("Browser check timed out");
}
function check(name, value) {
  if (!value) throw Error("FAIL " + name);
  console.log("PASS " + name);
}
let socket;
try {
  const port = await until(async () => (await readFile(join(directory, "DevToolsActivePort"), "utf8")).split("\n")[0]);
  const page = await until(async () => (await (await fetch("http://127.0.0.1:" + port + "/json/list")).json())
    .find(p => p.type === "page" && p.webSocketDebuggerUrl));
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  let seq = 0;
  const pending = new Map();
  socket.onmessage = e => {
    const d = JSON.parse(e.data), item = pending.get(d.id);
    if (!item) return;
    pending.delete(d.id);
    if (d.error) item.fail(Error(d.error.message)); else item.ok(d.result);
  };
  const command = (method, params = {}) => new Promise((ok, fail) => {
    const id = ++seq; pending.set(id, { ok, fail }); socket.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  const go = path => command("Page.navigate", { url: base + path });
  await command("Page.enable");
  await go("/About/Index");
  await until(() => evaluate("!!window.CarePlusApi && !!window.NabdaAssistantWidget"));
  const status = await evaluate(`(async () => {
    const csrf = await (await fetch('/api/auth/antiforgery')).json();
    const response = await fetch('/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json',
      'X-CSRF-TOKEN':csrf.token}, body:JSON.stringify({email:${JSON.stringify(email)},password:${JSON.stringify(password)}})});
    localStorage.setItem('i18nextLng','ar'); document.cookie='i18nextLng=ar; path=/; SameSite=Lax';
    return response.status;
  })()`);
  check("patient login", status === 200);
  await go("/Services/Medicine");
  await until(() => evaluate("location.pathname === '/Services/Medicine' && !!window.CarePlusServerAccount && !!document.querySelector('#detail-content .button.primary')"));
  const details = await evaluate(`(() => {
    const content=document.querySelector('#detail-content'), link=content.querySelector('.button.primary');
    return {text:content.innerText, href:link.getAttribute('href'), label:link.innerText, lang:document.documentElement.lang};
  })()`);
  check("Arabic service details and action labels", details.lang === "ar" && details.text.includes("نبذة عن الخدمة") &&
    details.label === "افتح الخدمة" && !/purposeHeading|featuresHeading|howHeading|exploreOther/.test(details.text));
  check("medicine service links to pharmacy search", new URL(details.href, base).pathname === "/Pharmacy/Search/Index");
  await evaluate("document.querySelector('#detail-content .button.primary').click(); true");
  await until(() => evaluate("location.pathname === '/Pharmacy/Search/Index' && !!document.querySelector('main.page') && !!window.CarePlusServerAccount"));
  check("open navigates to pharmacy, not doctor verification", await evaluate("location.pathname === '/Pharmacy/Search/Index'"));
  await go("/Home/Master?assistant=open");
  await until(() => evaluate("location.pathname === '/Home/Master' && !!document.querySelector('.nabda-assistant__composer textarea:disabled') && !!document.querySelector('.nabda-assistant__upgrade:not([hidden])')"));
  const quota = await evaluate(`(() => {
    const input=document.querySelector('.nabda-assistant__composer textarea');
    return {disabled:input.disabled, send:input.form.querySelector('[type=submit]').disabled,
      href:document.querySelector('.nabda-assistant__upgrade').getAttribute('href')};
  })()`);
  check("expired access disables composer and send", quota.disabled && quota.send);
  check("upgrade points to patient payment", quota.href === "/Patient/Payment/Index");
  await evaluate("document.querySelector('.nabda-assistant__upgrade').click(); true");
  await until(() => evaluate("location.pathname === '/Patient/Payment/Index' && !!document.querySelector('#ai-plan-options') && !!window.CarePlusServerAccount"));
  check("payment page opens without onboarding redirect", await evaluate("location.pathname === '/Patient/Payment/Index'"));
  await evaluate(`(() => {
    window.CarePlusPageState.values.setItem('careplusCartNavigationCheck','saved-on-navigation');
    return new Promise(r => setTimeout(r, 0));
  })()`);
  await go("/About/Index");
  await until(() => evaluate("location.pathname === '/About/Index' && !!window.CarePlusPageState"));
  const saved = await until(() => evaluate("window.CarePlusApi.request('/api/user/state').then(s => s.careplusCartNavigationCheck === 'saved-on-navigation')"), 10000);
  check("state save survives navigation", saved);
} finally {
  socket?.close();
  child.kill();
  await new Promise(r => { if (child.exitCode !== null) r(); else { child.once("exit", r); setTimeout(r, 3000); } });
  const absolute = resolve(directory);
  if (absolute.startsWith(resolve(tmpdir()) + sep + "nabda-access-check-"))
    await rm(absolute, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
}
