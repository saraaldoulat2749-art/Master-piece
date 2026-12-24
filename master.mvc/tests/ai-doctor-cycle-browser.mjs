// Runs against the disposable SQL-backed test host started by ai-doctor-cycle.py.
import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";

const { base, users, password, marker } = JSON.parse(process.env.AI_CYCLE_BROWSER || "{}");
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base || "")) throw Error("Local test host required");
let browser;
for (const path of ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"]) {
  try { await access(path); browser = path; break; } catch {}
}
if (!browser) throw Error("Chrome or Edge unavailable");
const directory = await mkdtemp(join(tmpdir(), "nabda-cycle-browser-"));
const child = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-extensions", "--remote-debugging-port=0",
  "--user-data-dir=" + directory, "about:blank"], { windowsHide: true, stdio: "ignore" });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { const value = await fn(); if (value) return value; } catch {} await sleep(150); }
  throw Error("Browser wait timed out");
}
let socket, failures = 0;
try {
  const port = await until(async () => (await readFile(join(directory, "DevToolsActivePort"), "utf8")).split("\n")[0]);
  const page = await until(async () => (await (await fetch("http://127.0.0.1:" + port + "/json/list")).json())
    .find(p => p.type === "page" && p.webSocketDebuggerUrl));
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  let sequence = 0;
  const pending = new Map(), exceptions = [];
  socket.onmessage = event => {
    const data = JSON.parse(event.data);
    if (data.method === "Runtime.exceptionThrown") {
      const detail = data.params.exceptionDetails;
      exceptions.push((detail.exception?.description || detail.text || "JavaScript error").split("\n")[0]);
    }
    if (data.id && pending.has(data.id)) {
      const { ok, fail } = pending.get(data.id); pending.delete(data.id);
      if (data.error) fail(Error(data.error.message)); else ok(data.result);
    }
  };
  const command = (method, params = {}) => new Promise((ok, fail) => {
    const id = ++sequence; pending.set(id, { ok, fail }); socket.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  async function checkConfirmationContrast() {
    await until(() => evaluate("!!document.querySelector('.nabda-assistant__confirm-button')"));
    const point = await evaluate(`(() => {
      const button = [...document.querySelectorAll('.nabda-assistant__confirm-button')].at(-1);
      if (!button) return null;
      button.scrollIntoView({block:'center'});
      const r = button.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    if (!point) throw Error("confirmation button missing");
    await command("Input.dispatchMouseEvent", {type:"mouseMoved", ...point});
    const colors = await evaluate(`(() => {
      const button = [...document.querySelectorAll('.nabda-assistant__confirm-button')].at(-1);
      const read = () => { const s=getComputedStyle(button); return [s.color,s.backgroundColor]; };
      const hovered = button.matches(':hover'), hover = read();
      button.focus(); const focus = read(); button.disabled=true; const disabled=read();
      button.disabled=false; button.blur();
      button.addEventListener('click', e => { e.preventDefault(); e.stopImmediatePropagation(); }, {capture:true,once:true});
      return {hovered, states:[hover,focus,disabled]};
    })()`);
    await command("Input.dispatchMouseEvent", {type:"mousePressed", button:"left", clickCount:1, ...point});
    const active = await evaluate(`(() => {
      const b=[...document.querySelectorAll('.nabda-assistant__confirm-button')].at(-1), s=getComputedStyle(b);
      return {matches:b.matches(':active'), colors:[s.color,s.backgroundColor]};
    })()`);
    await command("Input.dispatchMouseEvent", {type:"mouseReleased", button:"left", clickCount:1, ...point});
    colors.states.push(active.colors);
    const luminance = color => {
      const rgb = color.match(/[\d.]+/g).slice(0,3).map(Number).map(v => {
        const c=v/255; return c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4;
      });
      return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
    };
    if (!colors.hovered || !active.matches || colors.states.some(([fg,bg]) => {
      const a=luminance(fg), b=luminance(bg); return (Math.max(a,b)+.05)/(Math.min(a,b)+.05) < 4.5;
    })) throw Error("confirmation contrast failed: " + JSON.stringify(colors));
  }
  async function navigate(path) {
    const old = await evaluate("performance.timeOrigin");
    await command("Page.navigate", { url: base + path });
    await until(() => evaluate("performance.timeOrigin !== " + old + " && document.readyState === 'complete' && !!window.NabdaAssistantWidget"));
  }
  async function login(email) {
    const status = await evaluate(`(async () => {
      const csrf = await (await fetch('/api/auth/antiforgery')).json();
      return (await fetch('/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json','X-CSRF-TOKEN':csrf.token},
        body:JSON.stringify(${JSON.stringify({ email, password })})})).status;
    })()`);
    if (status !== 200) throw Error("Login HTTP " + status);
  }
  async function ask(message) {
    await evaluate(`(() => {
      window.__cycleReplies = [];
      if (!window.__cycleFetchInstalled) {
        const original = window.fetch.bind(window);
        window.fetch = async (...args) => {
          const response = await original(...args);
          if (String(args[0]).includes('/api/ai/widget-chat')) {
            let body = {}; try { body = await response.clone().json(); } catch {}
            window.__cycleReplies.push({status:response.status, body});
          }
          return response;
        };
        window.__cycleFetchInstalled = true;
      }
      window.NabdaAssistantWidget.open();
      const buttons = document.querySelectorAll('.nabda-assistant__header-actions button');
      if (buttons[1]?.textContent !== 'العربية') buttons[1]?.click();
      const input = document.querySelector('.nabda-assistant__composer textarea');
      input.value = ${JSON.stringify(message)}; input.form.requestSubmit();
    })()`);
    return until(() => evaluate("window.__cycleReplies[0] || null"));
  }
  await command("Page.enable");
  await command("Runtime.enable");
  await navigate("/About/Index");
  for (const role of (process.env.AI_CYCLE_BROWSER_ROLES || "patient,doctor,nurse,pharmacy,admin").split(",")) {
    try {
      await login(users[role]); await navigate(role === "patient" ? "/Patient/Profile/Index" : "/About/Index");
      const expectedRole = role === "patient" ? "user" : role;
      await until(() => evaluate(`window.CarePlusServerAccount?.role === ${JSON.stringify(expectedRole)}`));
      if (process.env.AI_CYCLE_BROWSER_INVOICES) {
        const note = JSON.parse(process.env.AI_CYCLE_BROWSER_INVOICES)[role];
        const opened = await evaluate(`(async () => {
          const csrf = await (await fetch('/api/auth/antiforgery')).json();
          return (await fetch('/api/user/notifications/${note.id}/open', {method:'POST',
            headers:{'Content-Type':'application/json','X-CSRF-TOKEN':csrf.token},body:'{}'})).json();
        })()`);
        if (!opened.available || !opened.href.includes(note.key + "=" + note.target)) throw Error("invoice destination failed");
        await navigate(opened.href);
        const selector = role === "patient" ? '#panel-invoices:not([hidden]) #invoice-number' :
          role === "doctor" ? `#page-appointments.active tr[data-appointment-id="${note.target}"]` :
          role === "nurse" ? '#requestDialog[open]' :
          role === "pharmacy" ? `#pharmacyOrderDialog[open][data-order-id="${note.target}"]` : '#transaction-dialog[open]';
        await until(() => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`), 15000);
        if (role === "patient") {
          const actual = await evaluate("document.querySelector('#invoice-number').textContent");
          if (actual !== "INV-" + String(note.target).padStart(5, "0")) throw Error("wrong invoice displayed");
        }
        console.log("PASS browser " + role + " invoice notification destination");
        continue;
      }
      await evaluate("window.NabdaAssistantWidget.open()");
      await until(() => evaluate("!!document.querySelector('[data-widget-welcome] [data-quick-action]')"));
      const quickActions = await evaluate(`[...document.querySelectorAll('[data-widget-welcome] [data-quick-action]')].map(b => b.dataset.quickAction)`);
      const expectedQuickActions = {
        patient: ["appointments", "homeCare", "quickPharmacy", "store", "orders"],
        doctor: ["appointments", "quickHours", "quickEarnings", "quickNotifications"],
        nurse: ["quickRequests", "quickHours", "quickServices", "quickEarnings", "quickNotifications"],
        pharmacy: ["quickInventory", "quickPharmacyOrders", "quickSales", "quickEarnings", "quickNotifications"],
        admin: ["quickStats", "quickApplications", "quickInventory", "quickFinance", "quickContacts", "quickNotifications"]
      };
      if (JSON.stringify(quickActions) !== JSON.stringify(expectedQuickActions[role]))
        throw Error("wrong role quick actions " + JSON.stringify(quickActions));
      console.log("PASS browser " + role + " role quick actions");
      if (process.env.AI_REGRESSION_SELECTION_BROWSER && ["doctor", "nurse", "pharmacy"].includes(role)) {
        const selection = await ask(role === "doctor" ? "اقبل أول حجز" : "اقبل أول طلب");
        if (selection.status !== 200 || selection.body?.action?.type !== "WorkspaceSelection")
          throw Error("pending selection failed");
        await until(() => evaluate("!!document.querySelector('.nabda-assistant__doctor-card .nabda-assistant__action-button')"));
        await evaluate("window.__cycleReplies = []; [...document.querySelectorAll('.nabda-assistant__doctor-card .nabda-assistant__action-button')].at(-1).click()");
        const confirmation = await until(() => evaluate("window.__cycleReplies[0] || null"));
        if (confirmation.status !== 200 || confirmation.body?.action?.type !== "ConfirmationRequired")
          throw Error("selection did not request confirmation");
        await checkConfirmationContrast();
        const cancelled = await ask("إلغاء");
        if (cancelled.status !== 200 || !cancelled.body?.message?.includes("أُلغي")) throw Error("cancel confirmation failed");
        console.log("PASS browser " + role + " pending selection and confirmation");
      }
      if (role === "doctor") {
        const list = await ask("اعرض مواعيدي المعلقة بكرا");
        if (list.status !== 200 || list.body?.action?.type !== "WorkspaceRecords") throw Error("tomorrow list failed");
        const count = await ask("كم موعد عندي بكرا؟");
        if (count.status !== 200 || !/عدد المواعيد المطابقة/.test(count.body?.message || "") || count.body?.action) throw Error("tomorrow count failed");
        const accept = await ask("اقبل أول حجز");
        if (accept.status !== 200 || accept.body?.action?.type !== "ConfirmationRequired") throw Error("accept confirmation failed: " + JSON.stringify({status:accept.status, message:accept.body?.message, type:accept.body?.action?.type}));
        console.log("PASS browser doctor date count and action confirmation");
      }
      if (["nurse", "pharmacy", "admin"].includes(role)) {
        const phrase = role === "nurse" ? "شو ساعات دوامي" : role === "admin" ? "كم عمولة الموقع" : "كم ربحت هاد الشهر";
        const result = await ask(phrase);
        const direct = role === "nurse" ? result.body?.action?.type === "WorkspaceRecords" :
          !result.body?.action && /عمولة|صافي|إيرادات/.test(result.body?.message || "");
        if (result.status !== 200 || !direct) throw Error("workspace response failed");
        console.log("PASS browser " + role + " Arabic workspace response");
      }
      if (role === "nurse" && process.env.AI_NURSE_BROWSER) {
        const list = await ask("فرجيني الطلبات المعلقة");
        if (list.status !== 200 || list.body?.action?.type !== "WorkspaceRecords" ||
            !list.body.action.records.length) throw Error("nurse request list failed");
        const location = await ask("وين موقع المريض لأول زيارة؟");
        if (location.status !== 200 || location.body?.action?.type !== "NurseVisitLocation")
          throw Error("nurse location failed");
        await until(() => evaluate(`[...document.querySelectorAll('.nabda-assistant__doctor-card a')]
          .some(a => a.href.startsWith('https://www.google.com/maps/search/'))`));
        const services = await ask("كم سعر كل خدمة؟");
        if (services.status !== 200 || services.body?.action?.type !== "WorkspaceRecords")
          throw Error("nurse service prices failed");
        await until(() => evaluate(`document.querySelector('.nabda-assistant__messages')?.textContent.includes('نوع التسعير') ||
          document.body.textContent.includes('السعر بالساعة')`));
        console.log("PASS browser nurse contextual location and service prices");
      }
      if (role === "pharmacy" && process.env.AI_PHARMACY_BROWSER) {
        const inventory = await ask("كم حبة بنادول عندي؟");
        if (inventory.status !== 200 || inventory.body?.action || !/Panadol/i.test(inventory.body?.message || "") ||
            !/الكمية المتوفرة في المخزون \d+ وحدة/.test(inventory.body?.message || ""))
          throw Error("pharmacy inventory lookup failed");
        await until(() => evaluate("document.querySelector('.nabda-assistant__transcript')?.textContent.includes('الكمية المتوفرة في المخزون')"));
        const list = await ask("فرجيني الطلبات الجديدة");
        if (list.status !== 200 || !list.body?.action?.records?.length) throw Error("new order list failed");
        const delivery = await ask("وين موقع توصيل الطلب الأول؟");
        if (delivery.status !== 200 || delivery.body?.action?.type !== "PharmacyDelivery")
          throw Error("pharmacy delivery failed");
        await until(() => evaluate("[...document.querySelectorAll('.nabda-assistant__doctor-card a')].some(a => a.href.startsWith('https://www.google.com/maps/search/'))"));
        const sales = await ask("شو أكثر دواء انباع؟");
        if (sales.status !== 200 || sales.body?.action?.type !== "WorkspaceRecords")
          throw Error("pharmacy sales failed");
        await until(() => evaluate("document.querySelector('.nabda-assistant__transcript')?.textContent.includes('المباع:')"));
        const finance = await ask("كم ربحت هاد الشهر؟");
        if (finance.status !== 200 || finance.body?.action || !finance.body?.message?.includes("صافي إيرادات الصيدلية"))
          throw Error("pharmacy finance failed");
        await ask("فرجيني الطلبات الجديدة");
        const accept = await ask("اقبل أول طلب");
        if (accept.body?.action?.type !== "ConfirmationRequired") throw Error("pharmacy acceptance preview failed");
        await until(() => evaluate("!!document.querySelector('.nabda-assistant__confirm-button')"));
        await evaluate("window.__cycleReplies = []; [...document.querySelectorAll('.nabda-assistant__confirm-button')].at(-1).click()");
        const confirmed = await until(() => evaluate("window.__cycleReplies[0] || null"));
        if (confirmed.status !== 200 || !confirmed.body?.message?.includes("بنجاح")) throw Error("pharmacy confirmation failed");
        console.log("PASS browser pharmacy inventory, delivery map, sales, finance and confirmation");
      }
      if (role !== "patient") {
        for (const key of expectedQuickActions[role]) {
          await until(() => evaluate("!document.querySelector('.nabda-assistant__composer button[type=submit]').disabled"));
          await evaluate(`window.__cycleReplies = []; document.querySelector('[data-widget-welcome] [data-quick-action="${key}"]').click()`);
          const quick = await until(() => evaluate("window.__cycleReplies[0] || null"));
          const expected = key === "quickNotifications" ? "Notifications" : "WorkspaceRecords";
          const valid = key === "quickEarnings" ? !quick.body?.action && /earnings|commission|net|sales|صافي|الصافي|مبيعات|عمولة/i.test(quick.body?.message || "") :
            quick.body?.action?.type === expected;
          if (quick.status !== 200 || !valid)
            throw Error("quick action " + key + " returned " + quick.status + " / " + (quick.body?.action?.type || "no action"));
        }
        console.log("PASS browser " + role + " quick action execution");
      }
      const reply = await ask("فرجيني إشعاراتي");
      const title = marker + " browser " + role;
      if (role === "patient" && reply.status === 503) {
        // Only classify as blocked when the test database was checked explicitly.
        if (process.env.AI_CYCLE_PATIENT_QUOTA_BLOCKED !== "1")
          throw Error("patient chatbot unexpectedly returned HTTP 503");
        console.log("BLOCKED browser patient chatbot notifications: HTTP 503, AIUsageRequest missing");
        await until(() => evaluate(`!!document.querySelector('.cpn-trigger') && !!document.querySelector('.cpn-items a') && document.querySelector('.cpn-items').textContent.includes(${JSON.stringify(title)})`));
        try { await evaluate(`[...document.querySelectorAll('.cpn-items a')].find(c => c.textContent.includes(${JSON.stringify(title)})).click()`); }
        catch (error) { if (!/navigated|closed|context/i.test(error.message)) throw error; }
      } else {
      if (reply.status !== 200 || reply.body?.action?.type !== "Notifications")
        throw Error("chat HTTP " + reply.status + " / " + (reply.body?.action?.type || "no cards"));
      await until(() => evaluate(`[...document.querySelectorAll('.nabda-assistant__doctor-card')].some(c => c.textContent.includes(${JSON.stringify(title)}))`));
      try { await evaluate(`[...document.querySelectorAll('.nabda-assistant__doctor-card')].find(c => c.textContent.includes(${JSON.stringify(title)})).querySelector('button').click()`); }
      catch (error) { if (!/navigated|closed|context/i.test(error.message)) throw error; }
      }
      await until(() => evaluate(`location.search.includes(${JSON.stringify(users[role + "Target"])})`));
      const actual = await evaluate("location.pathname + location.search");
      if (!actual.includes(users[role + "Target"])) throw Error("wrong destination " + actual);
      const targetId = users[role + "Target"].split("=")[1];
      const opened = role === "patient" ? '#details-dialog[open]' :
        role === "doctor" ? `#page-appointments.active tr[data-appointment-id="${targetId}"]` :
        role === "nurse" ? '#requestDialog[open]' :
        role === "pharmacy" ? `#pharmacyOrderDialog[open][data-order-id="${targetId}"]` : '#contact-detail[open]';
      await until(() => evaluate(`!!document.querySelector(${JSON.stringify(opened)})`), 12000);
      console.log("PASS browser " + role + (role === "patient" && reply.status === 503 ? " notification menu" : " notification card") + " and record navigation");
    } catch (error) {
      failures++;
      let state = "";
      try { state = JSON.stringify(await evaluate(`({path:location.pathname, search:location.search,
        account:!!window.CarePlusServerAccount, data:!!window.CarePlusData,
        notifications:!!window.CarePlusNotifications, trigger:!!document.querySelector('.cpn-trigger'),
        items:document.querySelectorAll('.cpn-items a').length,
        appointmentIds:window.CarePlusData?.list('appointments').map(x=>[x.id,x.userId,x.status]),
        accountId:window.CarePlusServerAccount?.userId, profileLoaded:!!document.querySelector('#details-dialog'),
        dialogs:[...document.querySelectorAll('dialog[open]')].map(x=>x.id),
        activeTab:document.querySelector('[data-tab][aria-selected=true]')?.dataset.tab})`)); } catch {}
      console.log("FAIL browser " + role + ": " + error.message + " " + state + " errors=" + JSON.stringify(exceptions.slice(-5)));
    }
  }
} finally {
  socket?.close(); child.kill(); await sleep(600);
  const target = resolve(directory), temp = resolve(tmpdir());
  if (target.startsWith(temp + sep) && basename(target).startsWith("nabda-cycle-browser-"))
    await rm(target, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
}
if (failures) process.exitCode = 1;
