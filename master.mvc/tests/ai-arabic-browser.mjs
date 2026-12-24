// Real Chromium UI checks against the isolated test host. No browser packages required.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

const [base, doctorEmail, password, patientEmail, fixtureMarker] = process.argv.slice(2);
if (!base || !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error("Local test host required");
const candidates = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
];
let browser;
for (const file of candidates) { try { await access(file); browser = file; break; } catch {} }
if (!browser) throw Error("Chrome or Edge is required");
const directory = await mkdtemp(join(tmpdir(), "nabda-browser-check-"));
const child = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-extensions", "--remote-debugging-port=0",
  "--user-data-dir=" + directory, "about:blank"], { windowsHide: true, stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { const value = await fn(); if (value) return value; } catch {} await sleep(150); }
  throw Error("Timed out waiting for browser");
}
let socket;
let failures = 0;
try {
  const port = await until(async () => (await readFile(join(directory, "DevToolsActivePort"), "utf8")).split("\n")[0]);
  const pages = await until(async () => {
    const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    return list.find(p => p.type === "page" && p.webSocketDebuggerUrl);
  });
  socket = new WebSocket(pages.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const data = JSON.parse(event.data);
    if (data.id && pending.has(data.id)) {
      const { ok, fail } = pending.get(data.id); pending.delete(data.id);
      if (data.error) fail(Error(data.error.message)); else ok(data.result);
    }
  };
  function command(method, params = {}) {
    return new Promise((ok, fail) => {
      const id = ++sequence; pending.set(id, { ok, fail }); socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  async function navigate(path) {
    const previous = await evaluate("performance.timeOrigin");
    await command("Page.navigate", { url: base + path });
    await until(() => evaluate("performance.timeOrigin !== " + previous + " && location.pathname === " + JSON.stringify(path) + " && !!window.NabdaAssistantWidget"));
  }
  async function login(email) {
    const result = await evaluate(`(async () => {
      const csrf = await (await fetch('/api/auth/antiforgery')).json();
      const response = await fetch('/api/auth/login', { method: 'POST',
        headers: {'Content-Type':'application/json', 'X-CSRF-TOKEN':csrf.token},
        body: JSON.stringify({email:${JSON.stringify(email)}, password:${JSON.stringify(password)}}) });
      return response.status;
    })()`);
    if (result !== 200) throw Error("Login returned " + result);
  }
  async function openChat() {
    await evaluate(`(() => {
      window.__arabicChecks = [];
      const original = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (String(args[0]).includes('/api/ai/widget-chat') || String(args[0]).includes('/api/ai/pharmacy-search')) {
          let body = {}; try { body = await response.clone().json(); } catch {}
          window.__arabicChecks.push({status: response.status, body});
        }
        return response;
      };
      window.NabdaAssistantWidget.open();
      const buttons = document.querySelectorAll('.nabda-assistant__header-actions button');
      if (buttons[1]?.textContent !== 'العربية') buttons[1]?.click();
    })()`);
  }
  async function ask(message, expected, label) {
    const count = await evaluate("window.__arabicChecks.length");
    await evaluate(`(() => { const input = document.querySelector('.nabda-assistant__composer textarea');
      input.value = ${JSON.stringify(message)}; input.form.requestSubmit(); })()`);
    let reply;
    try {
      reply = await until(async () => {
        // A successful home request can replace the document immediately.
        if (expected === "Navigation" && await evaluate("location.pathname === '/'")) return { status: 200, body: {action:{type:"Navigation"}} };
        return evaluate("window.__arabicChecks?.[" + count + "] || null");
      });
    } catch { console.log("FAIL browser " + label + ": no response"); failures++; return; }
    const actual = reply.body?.action?.type;
    const valid = reply.status === 200 && (expected === "Medical" ? reply.body?.category === "Medical" && /عطش|تبول|التبول|تشوش|وزن/.test(reply.body?.message || "")
      : expected === "completed" ? reply.body?.message?.includes("تم تنفيذ") : actual === expected);
    console.log((valid ? "PASS" : "FAIL") + " browser " + label + ": HTTP " + reply.status + ", " + (actual || reply.body?.category || "no action"));
    if (!valid) failures++;
    return valid;
  }
  await command("Page.enable");
  if (process.env.AI_BROWSER_GPS_API_CHECK === "1") {
    await navigate("/About/Index");
    await login(patientEmail);
    await command("Browser.grantPermissions", { origin: base, permissions: ["geolocation"] });
    for (const [city, latitude, longitude, included, excluded] of [
      ["Irbid", 32.55, 35.85, " pharmacy2", " pharmacy"],
      ["Amman", 31.95, 35.91, " pharmacy", " pharmacy2"]
    ]) {
      await command("Emulation.setGeolocationOverride", { latitude, longitude, accuracy: 10 });
      const result = await evaluate(`(async () => {
        const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject,
          {enableHighAccuracy:true, maximumAge:0, timeout:10000}));
        const csrf = await (await fetch('/api/auth/antiforgery')).json();
        const response = await fetch('/api/ai/pharmacy-search', {method:'POST', headers:{
          'Content-Type':'application/json','X-CSRF-TOKEN':csrf.token}, body:JSON.stringify({
          latitude:position.coords.latitude, longitude:position.coords.longitude, accuracyMeters:position.coords.accuracy,
          locationTimestamp:position.timestamp, locationConsent:true, radiusKm:10, sort:'distance'})});
        return {status:response.status, body:await response.json(), latitude:position.coords.latitude, longitude:position.coords.longitude};
      })()`);
      const rows = result.body?.pharmacies || [];
      const valid = result.status === 200 && result.latitude === latitude && result.longitude === longitude &&
        rows.some(p => p.name === fixtureMarker + included) && !rows.some(p => p.name === fixtureMarker + excluded) &&
        rows.every(p => Number.isFinite(p.distanceKm) && p.distanceKm <= 10) &&
        rows.every((p, i) => !i || p.distanceKm >= rows[i - 1].distanceKm);
      console.log((valid ? "PASS" : "FAIL") + " browser GPS to API " + city);
      if (!valid) console.log("GPS diagnostic", JSON.stringify({ status: result.status,
        coordinatesMatch: result.latitude === latitude && result.longitude === longitude,
        count: rows.length, matchedFixture: rows.some(p => p.name === fixtureMarker + included),
        excludedFixture: rows.some(p => p.name === fixtureMarker + excluded),
        fixtureMarker, testNames: rows.map(p => p.name).filter(name => typeof name === "string" && name.startsWith("ai-role-")),
        validDistances: rows.every(p => Number.isFinite(p.distanceKm) && p.distanceKm <= 10),
        sorted: rows.every((p, i) => !i || p.distanceKm >= rows[i - 1].distanceKm) }));
      if (!valid) failures++;
    }
  } else if (process.env.AI_BROWSER_LOCATION_CHECK === "1") {
    await navigate("/About/Index");
    await login(patientEmail);
    await navigate("/About/Index");
    await openChat();
    if (!await ask("وين بلاقي بنادول؟", "PharmacySearch", "pharmacy search")) throw Error("Pharmacy search failed");
    await command("Browser.grantPermissions", { origin: base, permissions: ["geolocation"] });
    await command("Emulation.setGeolocationOverride", { latitude: 32.55, longitude: 35.85, accuracy: 10 });
    let count = await evaluate("window.__arabicChecks.length");
    const clicked = await evaluate(`(() => { const form = [...document.querySelectorAll('form.nabda-assistant__reference-card')].at(-1);
      const button = form?.querySelector('button[type=button]'); if (!button) return false;
      form.querySelector('input').value = ''; button.click(); return true; })()`);
    if (!clicked) throw Error("Location button missing");
    let response = await until(() => evaluate("window.__arabicChecks[" + count + "] || null"));
    let pharmacies = response.body?.pharmacies || [];
    const gpsOk = response.status === 200 && pharmacies.some(p => p.cityOnly && /Irbid/i.test(p.address))
      && pharmacies.every(p => p.cityOnly || (Number.isFinite(p.distanceKm) && p.distanceKm <= 15))
      && pharmacies.every(p => !/Amman|Aqaba/i.test(p.address));
    console.log((gpsOk ? "PASS" : "FAIL") + " browser Irbid GPS filtering");
    if (!gpsOk) failures++;
    count = await evaluate("window.__arabicChecks.length");
    await evaluate(`(() => { const form = [...document.querySelectorAll('form.nabda-assistant__reference-card')].at(-1);
      const inputs = form.querySelectorAll('input'); inputs[0].value = ''; inputs[1].value = 'إربد';
      inputs[1].dispatchEvent(new Event('input', { bubbles: true })); form.requestSubmit(); })()`);
    response = await until(() => evaluate("window.__arabicChecks[" + count + "] || null"));
    pharmacies = response.body?.pharmacies || [];
    const cityOk = response.status === 200 && pharmacies.some(p => /Irbid/i.test(p.address))
      && pharmacies.every(p => /Irbid/i.test(p.address));
    console.log((cityOk ? "PASS" : "FAIL") + " browser Arabic city filter");
    if (!cityOk) failures++;
    const href = await evaluate(`document.querySelector('.nabda-assistant__reference-card a[href*="pharmacyId="]')?.href`);
    if (!href) throw Error("Selected pharmacy link missing");
    await command("Page.navigate", { url: href });
    const detailOk = await until(() => evaluate(`(() => { const cards = document.querySelectorAll('#pharmacyCards article');
      return cards.length === 1 && /Irbid/i.test(cards[0].textContent) && !!cards[0].querySelector('.pharmacy-expanded-details:not([hidden])'); })()`));
    console.log((detailOk ? "PASS" : "FAIL") + " browser selected pharmacy details");
    if (!detailOk) failures++;
  } else {
  await navigate("/About/Index");
  await login(doctorEmail);
  await navigate("/About/Index");
  await openChat();
  await ask("شو أعراض السكري؟", "Medical", "doctor general education");
  await ask("ورجيني مواعيدي اليوم", "WorkspaceRecords", "doctor workspace");
  await login(patientEmail);
  await navigate("/About/Index");
  await openChat();
  for (const [message, expected, label] of [
    ["عندي وجع بأذني، عند أي دكتور أروح؟", "SearchDoctors", "1 ENT"],
    ["شو المواعيد المتاحة عند أول دكتور؟", "AppointmentAvailability", "2 first doctor"],
    ["بدي ألغي موعدي", "MyAppointments", "3 cancellation list"],
    ["بدي ممرض يجي عالبيت", "CareServices", "4 nursing"],
    ["وين بلاقي بنادول؟", "PharmacySearch", "5 medicine"],
    ["بدي أقرب صيدلية علي", "PharmacyQuery", "6 nearby pharmacy"],
    ["شو أعراض السكري؟", "Medical", "8 diabetes"],
    ["رجعني عالصفحة الرئيسية", "Navigation", "7 home"]
  ]) {
    const passed = await ask(message, expected, label);
    if (label === "3 cancellation list" && passed) {
      const count = await evaluate("window.__arabicChecks.length");
      const clicked = await evaluate(`(() => {
        const buttons = [...document.querySelectorAll('.nabda-assistant__doctor-card button')];
        const cancel = buttons.reverse().find(b => /إلغاء|الغاء|cancel/i.test(b.textContent));
        if (!cancel) return false; cancel.click(); return true;
      })()`);
      if (!clicked) { console.log("FAIL browser cancellation button"); failures++; continue; }
      const prepared = await until(() => evaluate("window.__arabicChecks[" + count + "] || null"));
      if (prepared.body?.action?.type !== "ConfirmationRequired") { console.log("FAIL browser cancellation confirmation"); failures++; continue; }
      await ask("أكد", "completed", "3 confirmed cancellation");
    }
    if (label === "6 nearby pharmacy" && passed) {
      await command("Browser.grantPermissions", { origin: base, permissions: ["geolocation"] });
      await command("Emulation.setGeolocationOverride", { latitude: 31.95, longitude: 35.91, accuracy: 10 });
      const count = await evaluate("window.__arabicChecks.length");
      const clicked = await evaluate(`(() => {
        const forms = [...document.querySelectorAll('form.nabda-assistant__reference-card')];
        const button = forms.at(-1)?.querySelector('button[type=button]');
        if (!button) return false; button.click(); return true;
      })()`);
      if (!clicked) { console.log("FAIL browser location control"); failures++; continue; }
      const nearby = await until(() => evaluate("window.__arabicChecks[" + count + "] || null"));
      const pharmacies = nearby.body?.pharmacies || [];
      const distances = pharmacies.filter(p => Number.isFinite(p.distanceKm)).map(p => p.distanceKm);
      const sorted = nearby.status === 200 && distances.length > 0 && distances.every((d, i) => !i || d >= distances[i - 1]);
      console.log((sorted ? "PASS" : "FAIL") + " browser location permission and distance sorting");
      if (!sorted) failures++;
    }
  }
  }
  if (failures) process.exitCode = 1;
} finally {
  socket?.close();
  child.kill();
  await new Promise(r => { if (child.exitCode !== null) r(); else { child.once("exit", r); setTimeout(r, 3000); } });
  const absolute = resolve(directory);
  if (absolute.startsWith(resolve(tmpdir()) + sep + "nabda-browser-check-"))
    await rm(absolute, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
}
