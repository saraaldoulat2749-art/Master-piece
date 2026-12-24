// Run against a local Nabda host. Set NABDA_LIVE_CATALOG=1 to read the real catalog.
import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import assert from "node:assert/strict";

const base = process.argv[2] || "http://127.0.0.1:5189";
const liveCatalog = process.env.NABDA_LIVE_CATALOG === "1";
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
let executable;
for (const path of [process.env.CHROME_PATH, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"].filter(Boolean)) {
  try { await access(path); executable = path; break; } catch {}
}
if (!executable) throw Error("Chrome or Edge is required");
const profile = await mkdtemp(join(tmpdir(), "nabda-marketplace-test-"));
const browser = spawn(executable, ["--headless=new", "--disable-gpu", "--no-first-run",
  "--disable-background-networking", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"],
  { windowsHide: true, stdio: "ignore" });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(action, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const result = await action(); if (result) return result; } catch {}
    await delay(100);
  }
  throw Error("Timed out: " + label);
}
let socket;
try {
  const port = await until(async () => (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0], "Chrome");
  const target = await until(async () => (await (await fetch("http://127.0.0.1:" + port + "/json/list")).json()).find(x => x.type === "page"), "tab");
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const pending = new Map(), requests = [];
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params }));
  });
  const samples = [
    ["Blood Pressure Monitor", "blood-pressure-monitor"],
    ["Digital Thermometer", "digital-thermometer"],
    ["Pulse Oximeter", "pulse-oximeter"]
  ];
  const catalog = {
    categories: [{ id: "1", name: "Medical Devices" }, { id: "2", name: "First Aid" }],
    products: Array.from({ length: 11 }, (_, i) => ({
      id: String(i + 1), name: i === 0 ? "Nebulizer Machine" : i === 5 ? "Medical Gloves" : samples[i - 7]?.[0] || "Product " + (i + 1), description: "Medical supply",
      category: i < 5 ? "1" : "2", price: i + 1, quantity: 10, inStock: true,
      image: samples[i - 7] ? "/images/store/products/" + samples[i - 7][1] + ".png" : null
    }))
  };
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === "Fetch.requestPaused") {
      const { requestId, request } = message.params;
      const path = new URL(request.url).pathname; requests.push(path);
      if (liveCatalog && path === "/api/store/catalog") {
        command("Fetch.continueRequest", { requestId }).catch(() => {});
        return;
      }
      const body = path === "/api/store/catalog" ? catalog : path === "/api/auth/me" ? { account: null }
        : path === "/api/auth/antiforgery" ? { token: "test-token" }
        : path === "/api/auth/login" ? { ok: true, userId: 1, name: "Test", email: "test@example.com", role: "user" } : {};
      command("Fetch.fulfillRequest", { requestId, responseCode: 200,
        responseHeaders: [{ name: "Content-Type", value: "application/json" }],
        body: Buffer.from(JSON.stringify(body)).toString("base64") }).catch(() => {});
      return;
    }
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(Error(message.error.message)); else entry.resolve(message.result);
  };
  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  const wait = (expression, label) => until(() => evaluate(expression), label);
  async function go(path) {
    await command("Page.navigate", { url: base + path });
    await wait("location.pathname === " + JSON.stringify(path) +
      " && document.readyState === 'complete' && new URL(performance.getEntriesByType('navigation')[0].name).pathname === " + JSON.stringify(path), path);
  }
  async function click(selector) {
    assert.ok(await evaluate("!!document.querySelector(" + JSON.stringify(selector) + ")"), selector);
    await evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
  }
  async function capture(name) {
    if (!process.env.NABDA_CAPTURE_DIR) return;
    await delay(700);
    await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    const image = await command("Page.captureScreenshot", { format: "png" });
    await writeFile(join(process.env.NABDA_CAPTURE_DIR, "nabda-marketplace-verify-" + name + ".png"), Buffer.from(image.data, "base64"));
  }
  await command("Page.enable"); await command("Runtime.enable"); await command("Network.enable");
  await command("Fetch.enable", { patterns: [{ urlPattern: "*/api/*" }] });
  await command("Network.setBlockedURLs", { urls: ["https://*"] });
  for (const width of [1440, 390]) for (const language of ["en", "ar"]) {
    await command("Emulation.setDeviceMetricsOverride", { width, height: 850, deviceScaleFactor: 1, mobile: width < 600 });
    await command("Network.setCookie", { name: "i18nextLng", value: language, url: base });
    const init = await command("Page.addScriptToEvaluateOnNewDocument", {
      source: "localStorage.setItem('i18nextLng'," + JSON.stringify(language) + ");"
    });
    const readStart = requests.length;
    await go("/Auth/Login");
    await wait("document.documentElement.dataset.i18nReady === 'true'", "login language");
    await delay(200);
    assert.ok(!requests.slice(readStart).includes("/api/auth/antiforgery"), "opening login should not request a mutation token");
    assert.equal(await evaluate("document.documentElement.lang"), language);
    assert.equal(await evaluate("document.querySelectorAll('.careplus-navbar').length"), 1);
    assert.ok(await evaluate("!!document.querySelector('.careplus-navbar__login').textContent.trim()"), "login navigation label");
    assert.ok(await evaluate("document.querySelector('.auth-stage').getBoundingClientRect().height > 250"));
    assert.ok(await evaluate("getComputedStyle(document.querySelector('#login-panel')).display !== 'none'"));
    if (width === 1440 && language === "en") await capture("login");
    await click('[data-switch="register"]');
    await wait("location.pathname === '/Auth/Register' && getComputedStyle(document.querySelector('#register-panel')).display !== 'none'", "registration switch");
    await click('[data-switch="login"]');
    await wait("location.pathname === '/Auth/Login'", "login switch");
    await go("/Auth/ForgotPassword");
    assert.equal(await evaluate("document.querySelectorAll('.careplus-navbar').length"), 1);
    await go("/Home/Master");
    await wait("document.documentElement.dataset.i18nReady === 'true'", "home language");
    const sectionStarts = await evaluate(`[".about-content h2", "#nabda-specialties-title", "#nabda-how-title", "#faq-title"]
      .map(selector => { const rect = document.querySelector(selector).getBoundingClientRect(); return document.documentElement.dir === "rtl" ? rect.right : rect.left; })`);
    assert.ok(Math.max(...sectionStarts) - Math.min(...sectionStarts) <= 3,
      "home section headings " + JSON.stringify({ width, language, sectionStarts }));
    await go("/Store/Index");
    await wait(liveCatalog
      ? "document.querySelectorAll('#category-cards .category-card').length === 8 && document.querySelectorAll('.product-card').length > 0"
      : "document.querySelectorAll('#category-cards .category-card').length === 8 && document.querySelectorAll('.product-card').length === 9", "catalog");
    assert.equal(await evaluate("document.querySelector('#category-title').textContent.trim()"), language === "ar" ? "المجموعات" : "Collections");
    assert.equal(await evaluate("document.querySelector('[data-category-id=medical-devices] strong').textContent.trim()"), language === "ar" ? "الأجهزة الطبية" : "Medical Devices");
    await wait("!document.querySelector('#collections-next').hidden && !document.querySelector('#collections-next').disabled", "next collections available");
    await click("#collections-next");
    await wait("Math.abs(document.querySelector('#category-cards').scrollLeft) > 5 && !document.querySelector('#collections-prev').disabled", "next collections");
    await click("#collections-prev");
    await wait("Math.abs(document.querySelector('#category-cards').scrollLeft) <= 4 && document.querySelector('#collections-prev').disabled", "previous collections");
    assert.equal(await evaluate("document.querySelectorAll('.careplus-navbar').length"), 1);
    assert.ok(await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "store has no horizontal overflow");
    if (width === 1440 && language === "en") {
      await capture("store");
      await click("[data-theme-toggle]");
      await wait("document.documentElement.dataset.theme === 'dark'", "dark theme");
      await capture("dark");
      await click("[data-theme-toggle]");
    }
    if (liveCatalog) {
      assert.ok(await evaluate("Number(document.querySelector('[data-category-id=mobility] .category-count').textContent) > 1"), "mobility combines related categories");
      assert.ok(await evaluate("Number(document.querySelector('[data-category-id=respiratory] .category-count').textContent) > 0"), "respiratory devices are grouped");
      const count = await evaluate("Number(document.querySelector('.category-card .category-count').textContent)");
      await click(".category-card");
      assert.equal(await evaluate("document.querySelector('.category-card').getAttribute('aria-pressed')"), "true");
      assert.equal(await evaluate("document.querySelectorAll('.product-card').length"), Math.min(9, count));
      await command("Page.removeScriptToEvaluateOnNewDocument", { identifier: init.identifier });
      continue;
    }
    await click('[data-category-id="first-aid"]');
    assert.equal(await evaluate("document.querySelectorAll('.product-card').length"), 5);
    await click('[data-category-id="respiratory"]');
    assert.equal(await evaluate("document.querySelectorAll('.product-card').length"), 1);
    await click('[data-category-id="medical-supplies"]');
    assert.equal(await evaluate("document.querySelectorAll('.product-card').length"), 1);
    await click("#clear-filters");
    await evaluate("document.querySelector('#product-search').value='Product 11'; document.querySelector('#product-search').dispatchEvent(new Event('input'))");
    assert.equal(await evaluate("document.querySelectorAll('.product-card').length"), 1);
    await click(".add-button");
    assert.equal(await evaluate("document.querySelector('#cart-count').textContent"), "1");
    await click("#cart-toggle");
    assert.ok(await evaluate("document.querySelector('#cart-drawer').classList.contains('open')"));
    await click("#cart-close");
    await command("Page.removeScriptToEvaluateOnNewDocument", { identifier: init.identifier });
  }
  for (const path of ["/Home/Master", "/Services/Index", "/About/Index", "/Contact/Index", "/CareRequests/Index", "/Pharmacy/Search/Index"]) {
    await go(path);
    assert.equal(await evaluate("document.querySelectorAll('.careplus-navbar').length"), 1, "shared navbar " + path);
  }
  await command("Network.setBlockedURLs", { urls: ["https://*", "*auth-motion.js*"] });
  await go("/Auth/Login");
  assert.ok(await evaluate("document.querySelector('.auth-stage').getBoundingClientRect().height > 250"), "login remains visible without motion script");
  const loginStart = requests.length;
  await evaluate("document.querySelector('#identity').value='test@example.com'; document.querySelector('#password').value='test-password'; document.querySelector('#login-form').requestSubmit()");
  await wait("location.pathname === '/Home/Master'", "successful sign-in navigation");
  assert.ok(requests.slice(loginStart).includes("/api/auth/antiforgery"), "sign-in requests a security token");
  assert.ok(requests.slice(loginStart).includes("/api/auth/login"), "sign-in submits credentials");
  console.log("PASS login, registration, recovery, navbar and " + (liveCatalog ? "live catalog filters" : "catalog filters and cart") + " in English/Arabic at desktop/mobile widths");
} finally {
  socket?.close(); browser.kill(); await delay(500);
  if (dirname(resolve(profile)) === resolve(tmpdir()) && profile.includes("nabda-marketplace-test-"))
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
