// Real Chromium UI and API checks. Only the chat response that opens the
// location form is stubbed, since the test database may lack the AI quota schema.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

const [base, email, password, marker] = process.argv.slice(2);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !marker) throw Error("Local test host required");
const candidates = ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"];
let browser;
for (const file of candidates) { try { await access(file); browser = file; break; } catch {} }
if (!browser) throw Error("Chrome or Edge is required");
const directory = await mkdtemp(join(tmpdir(), "nabda-gps-check-"));
const child = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions",
  "--disable-background-networking", "--remote-debugging-port=0", "--user-data-dir=" + directory, "about:blank"],
  { windowsHide: true, stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { const result = await fn(); if (result) return result; } catch {} await sleep(100); }
  throw Error("Browser check timed out");
}
let socket, failures = 0;
function check(label, ok, detail = "") {
  console.log((ok ? "PASS " : "FAIL ") + label + (ok ? "" : " " + JSON.stringify(detail)));
  if (!ok) failures++;
}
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
  await command("Page.enable");
  await command("Page.navigate", { url: base + "/About/Index" });
  await until(() => evaluate("!!window.NabdaAssistantWidget && !!window.CarePlusApi"));
  const login = await evaluate(`(async () => {
    const csrf = await (await fetch('/api/auth/antiforgery')).json();
    return (await fetch('/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json',
      'X-CSRF-TOKEN':csrf.token}, body:JSON.stringify({email:${JSON.stringify(email)},password:${JSON.stringify(password)}})})).status;
  })()`);
  if (login !== 200) throw Error("Login failed " + login);
  await evaluate(`(() => {
    window.CarePlusApi.invalidateToken();
    window.__searches = [];
    const original = window.CarePlusApi.request.bind(window.CarePlusApi);
    window.CarePlusApi.request = async (url, options) => {
      if (url === '/api/ai/widget-chat') return {message:'اختر موقعك', action:{type:'PharmacyQuery',sort:'distance'}};
      if (url === '/api/ai/pharmacy-search') {
        try { const result = await original(url, options); window.__searches.push({body:options.body,result}); return result; }
        catch (error) { window.__searches.push({body:options.body,status:error.status}); throw error; }
      }
      return original(url, options);
    };
    window.NabdaAssistantWidget.open();
  })()`);
  await until(() => evaluate("!!document.querySelector('.nabda-assistant__composer textarea') && !document.querySelector('.nabda-assistant__composer textarea').disabled"));
  await evaluate(`(() => { const input=document.querySelector('.nabda-assistant__composer textarea');
    input.value='بدي أقرب صيدلية'; input.form.requestSubmit(); })()`);
  await until(() => evaluate("!!document.querySelector('form.nabda-assistant__reference-card button[type=button]')"));
  await command("Browser.grantPermissions", { origin: base, permissions: ["geolocation"] });
  const click = () => evaluate("document.querySelector('form.nabda-assistant__reference-card button[type=button]').click(); true");
  for (const accuracy of [10, 5000]) {
    await command("Emulation.setGeolocationOverride", { latitude: 32.55, longitude: 35.85, accuracy });
    const before = await evaluate("window.__searches.length");
    await click();
    let response;
    try { response = await until(() => evaluate("window.__searches[" + before + "] || null"), 5000); } catch {}
    check("browser GPS accuracy " + accuracy, !!response?.result?.pharmacies?.some(p =>
      p.name === marker + " pharmacy" && p.distanceKm === 0) &&
      response.body.locationConsent === true && response.body.accuracyMeters === accuracy,
      response || await evaluate("document.querySelector('form.nabda-assistant__reference-card').textContent.slice(-180)"));
  }
  // Simulate a timeout on the first browser call, then use Chromium's real
  // geolocation implementation for the retry.
  await command("Emulation.setGeolocationOverride", { latitude: 32.55, longitude: 35.85, accuracy: 20 });
  await evaluate(`(() => {
    const geo=navigator.geolocation, original=geo.getCurrentPosition.bind(geo);
    window.__attempts=[];
    window.__nativeGeo=original;
    geo.getCurrentPosition=(ok,err,options) => {
      window.__attempts.push(options);
      if (window.__attempts.length === 1) { setTimeout(() => err({code:3}), 0); return; }
      return original(ok,err,options);
    };
  })()`);
  const beforeRetry = await evaluate("window.__searches.length");
  await click();
  let retried;
  try { retried = await until(() => evaluate("window.__searches[" + beforeRetry + "] || null"), 5000); } catch {}
  const attempts = await evaluate("window.__attempts.length");
  check("timeout retries with fresh coordinates", attempts === 2 && !!retried?.result, { attempts });
  await evaluate("navigator.geolocation.getCurrentPosition=window.__nativeGeo");
  await command("Browser.setPermission", { origin: base, permission: { name: "geolocation" }, setting: "denied" });
  const beforeDenied = await evaluate("window.__searches.length");
  await click();
  await until(() => evaluate("!!document.querySelector('form.nabda-assistant__reference-card button[type=button]:not(:disabled)')"));
  const deniedText = await evaluate("document.querySelector('form.nabda-assistant__reference-card [role=status]').textContent");
  check("permission denial offers manual city without transmitting", /مدين|city/i.test(deniedText) &&
    await evaluate("window.__searches.length") === beforeDenied, deniedText);
  const beforeCity = await evaluate("window.__searches.length");
  await evaluate(`(() => { const form=document.querySelector('form.nabda-assistant__reference-card');
    const inputs=form.querySelectorAll('input'); inputs[0].value=''; inputs[1].value='إربد';
    inputs[1].dispatchEvent(new Event('input',{bubbles:true})); form.requestSubmit(); })()`);
  const city = await until(() => evaluate("window.__searches[" + beforeCity + "] || null"));
  check("manual city search without GPS", city.body.area === "إربد" && !city.body.locationConsent &&
    !!city.result?.pharmacies?.some(p => p.name === marker + " pharmacy"), city.body);
  check("manual city suggestions available", await evaluate(
    "Array.from(document.querySelectorAll('form.nabda-assistant__reference-card datalist option')).some(o => ['Irbid','إربد'].includes(o.value))"));
  // Follow the actual link rendered in the chatbot, including the selected ID.
  const pharmacyLink = await evaluate(`(() => {
    const card = [...document.querySelectorAll('.nabda-assistant__doctor-card')]
      .find(c => c.querySelector('strong')?.textContent === ${JSON.stringify(marker + " pharmacy")});
    const link = card?.querySelector('a');
    if (!link) return null;
    const href = link.href; link.click(); return href;
  })()`);
  let pharmacyPage;
  try {
    pharmacyPage = await until(() => evaluate(`location.pathname === '/Pharmacy/Search/Results' &&
      !!document.querySelector('#pharmacyCards [data-pharmacy-details]:not([hidden])') &&
      document.querySelector('#pharmacyCards').innerText.includes(${JSON.stringify(marker + " pharmacy")})`), 10000);
  } catch {}
  check("chat opens selected pharmacy record", !!pharmacyLink && /pharmacyId=\d+/.test(pharmacyLink) && !!pharmacyPage, pharmacyLink);
  await until(() => evaluate("!!window.CarePlusApi && !!window.CarePlusAuth"));
  // Exercise the real admin chat endpoint and rendered answer without the
  // patient chat bootstrap stub used above for the location form.
  const adminLogin = await evaluate(`(async () => {
    const csrf = await (await fetch('/api/auth/antiforgery')).json();
    return (await fetch('/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json',
      'X-CSRF-TOKEN':csrf.token}, body:JSON.stringify({email:${JSON.stringify(marker + "-admin@example.test")},
      password:${JSON.stringify(password)}})})).status;
  })()`);
  if (adminLogin !== 200) throw Error("Admin login failed " + adminLogin);
  await command("Page.navigate", { url: base + "/About/Index?role=admin" });
  await until(() => evaluate("location.search === '?role=admin' && !!window.NabdaAssistantWidget && !!window.CarePlusApi"));
  await evaluate(`(() => {
    window.CarePlusApi.invalidateToken();
    const original=window.CarePlusApi.request.bind(window.CarePlusApi);
    window.CarePlusApi.request=async (url, options) => {
      const result=await original(url, options);
      if (url === '/api/ai/widget-chat') window.__adminReply=result;
      return result;
    };
    window.NabdaAssistantWidget.open();
  })()`);
  await until(() => evaluate("!!document.querySelector('.nabda-assistant__composer textarea') && !document.querySelector('.nabda-assistant__composer textarea').disabled"));
  await evaluate(`(() => { const input=document.querySelector('.nabda-assistant__composer textarea');
    input.value='شو أكثر منتج انباع؟'; input.form.requestSubmit(); })()`);
  let adminReply;
  try { adminReply = await until(() => evaluate("window.__adminReply || null"), 15000); } catch {}
  const records = adminReply?.action?.records || [];
  const visible = await evaluate("document.body.innerText");
  check("admin browser renders actual best-selling product and quantity", records.length > 0 &&
    records.every(r => visible.includes(r.title) && r.lines.some(line => line.startsWith('الوحدات المباعة: '))),
    adminReply?.message || "No response");
  if (failures) process.exitCode = 1;
} finally {
  socket?.close();
  child.kill();
  await new Promise(r => { if (child.exitCode !== null) r(); else { child.once("exit", r); setTimeout(r, 3000); } });
  const absolute = resolve(directory);
  if (absolute.startsWith(resolve(tmpdir()) + sep + "nabda-gps-check-"))
    await rm(absolute, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
}
