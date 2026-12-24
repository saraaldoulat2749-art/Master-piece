(() => {
  const conversation = document.getElementById("conversation");
  const form = document.getElementById("chat-form");
  const input = document.getElementById("message-input");
  const typing = document.getElementById("typing-indicator");
  const suggestions = document.getElementById("suggestions");
  const sendButton = form.querySelector(".send-button");
  const historyPanel = document.getElementById("chat-history");
  const historyList = document.getElementById("chat-history-list");
  const robotStage = document.getElementById("robot-stage");
  const robotStateLabel = document.getElementById("robot-state-label");
  let identity = "demo-account";
  try { identity = window.CarePlusPageState.session.getItem("careplusDemoIdentity") || identity; } catch { /* Use the browser demo account when session storage is unavailable. */ }
  const historyKey = `careplusAiChatHistory:${identity.toLowerCase()}`;
  let conversations = [];
  let currentConversationId = `${Date.now()}`;
  try { conversations = JSON.parse(window.CarePlusPageState.values.getItem(historyKey) || "[]"); if (!Array.isArray(conversations)) conversations = []; } catch { conversations = []; }
  let usage = null;
  const attemptsLabel = document.getElementById("attempts-remaining");
  const paymentPrompt = document.getElementById("payment-prompt");
  let isGenerating = false;
  let retryRequest = null;
  let responseTimer;
  let robotTimer;
  let accessTimer;
  const aiText = (key, options) => window.NabdaI18n?.t(key, { ns: "ai", ...options }) || key;
  const aiMoney = value => new Intl.NumberFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { style: "currency", currency: "JOD", currencyDisplay: "code", minimumFractionDigits: 2 }).format(Number(value) || 0);
  const actionLabels = { "/Home/Master": "openHome", "/Patient/Appointments/Index": "openAppointments", "/Patient/Appointments/Index": "openAppointments", "/Store/Index": "openStore", "/Patient/Profile/Index": "openProfile", "/Pharmacy/Search/Index": "openPharmacy", "/Pharmacy/Search/Index": "openPharmacy", "/CareRequests/Index": "openCare" };
  const actionLabel = action => actionLabels[action.href] ? aiText(actionLabels[action.href]) : action.label || aiText("open");

  function renderUsage() {
    const remaining = usage?.freeRemaining;
    const hasPaidAccess = usage?.hasPaidAccess === true;
    const freeLimitReached = Number.isFinite(remaining) && remaining <= 0 && !hasPaidAccess;
    const composerLocked = isGenerating || freeLimitReached || (limitReached && !hasPaidAccess);
    attemptsLabel.textContent = !usage ? aiText("checkingAccess") : hasPaidAccess
      ? aiText("premiumUntil", { date: new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(usage.paidAccessExpiresAt)) })
      : aiText("requestsRemaining", { count: remaining });
    paymentPrompt.hidden = !usage || (remaining !== 0 && !limitReached) || hasPaidAccess;
    const paywallCopy = paymentPrompt.querySelector(".payment-prompt-heading p");
    if (paywallCopy) paywallCopy.textContent = aiText("freeRequestsMessage");
    window.clearTimeout(accessTimer);
    if (hasPaidAccess) accessTimer = window.setTimeout(refreshUsage, Math.max(1000, new Date(usage.paidAccessExpiresAt).getTime() - Date.now()));
    input.disabled = composerLocked;
    sendButton.disabled = composerLocked;
    sendButton.title = freeLimitReached || (limitReached && !hasPaidAccess)
      ? aiText("upgradeToContinue")
      : aiText("send");
    document.querySelectorAll(".suggestion-card").forEach(button => { button.disabled = composerLocked; });
  }
  let limitReached = false;
  async function refreshUsage() { try { usage = await window.CarePlusApi.request("/api/ai/usage"); } catch { usage = null; } renderUsage(); }

  function setRobotState(state, label, returnToIdleAfter = 0) {
    window.clearTimeout(robotTimer);
    robotStage.classList.remove("is-greeting", "is-thinking", "is-ready");
    robotStage.dataset.state = state;
    if (state !== "idle") robotStage.classList.add(`is-${state}`);
    robotStateLabel.textContent = label;
    if (returnToIdleAfter) {
      robotTimer = window.setTimeout(() => setRobotState("idle", aiText("ready")), returnToIdleAfter);
    }
  }

  function addMessage(role, text, action) {
    const isUser = role === "user";
    const article = document.createElement("article");
    article.className = `message ${isUser ? "user-message" : "assistant-message"}`;
    article.dataset.role = role;
    article.dataset.text = text;

    if (!isUser) {
      const avatar = document.createElement("div");
      avatar.className = "message-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = "✦";
      article.append(avatar);
    }

    const content = document.createElement("div");
    content.className = "message-content";
    const name = document.createElement("span");
    name.className = "message-name";
    name.textContent = isUser ? aiText("you") : aiText("assistantName");
    const body = document.createElement("div");
    body.className = "ai-formatted-answer";
    body.dir = /[\u0600-\u06ff]/.test(text) ? "rtl" : "ltr";
    body.innerHTML = isUser ? escapeHtml(text) : renderMarkdown(text);
    const time = document.createElement("time");
    time.dateTime = new Date().toISOString();
    time.textContent = new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { hour: "numeric", minute: "2-digit" }).format(new Date());
    content.append(name, body);

    if (action) {
      if (action.type === "Products") {
        const records = action.records ?? action.result ?? action.data;
        const rows = Array.isArray(records) ? records : records == null ? [] : [records];
        const cards = document.createElement("div");
        cards.className = "ai-doctor-cards";
        const seenProducts = new Set();
        rows.forEach(product => {
          if (!product || !(product.id ?? product.productId) || !(product.name ?? product.productName)) return;
          const id = String(product.id ?? product.productId);
          const key = id || String(product.name ?? product.productName).trim().toLowerCase();
          if (seenProducts.has(key)) return;
          seenProducts.add(key);
          const card = document.createElement("article");
          card.className = "ai-result-card";
          const title = document.createElement("strong");
          title.textContent = product.name ?? product.productName;
          const price = document.createElement("p");
          price.textContent = aiMoney(product.price ?? product.unitPrice);
          const add = document.createElement("button");
          add.type = "button";
          add.className = "message-link";
          add.textContent = aiText("addToCart");
          add.addEventListener("click", () => {
            add.disabled = true;
            input.value = /[\u0600-\u06ff]/.test(text)
              ? `ضيف ${title.textContent} للسلة`
              : `add ${title.textContent} to cart`;
            form.requestSubmit();
          });
          card.append(title, price, add);
          cards.append(card);
        });
        if (!seenProducts.size) {
          const empty = document.createElement("p");
          empty.textContent = aiText("noMatchingProducts");
          cards.append(empty);
        }
        content.append(cards);
      }
      if (action.type === "Records") {
        const records = action.records ?? action.result ?? action.data;
        const rows = Array.isArray(records) ? records : records == null ? [] : [records];
        const cards = document.createElement("div");
        cards.className = "ai-doctor-cards";
        rows.filter(Boolean).forEach(row => {
          const productName = row.productName ?? row.name ?? row.ProductName;
          const card = document.createElement("article");
          card.className = "ai-result-card";
          if (productName) {
            const title = document.createElement("strong");
            title.textContent = productName;
            card.append(title);
            const price = document.createElement("p");
            price.textContent = aiMoney(row.price ?? row.unitPrice);
            card.append(price);
            const add = document.createElement("button");
            add.type = "button";
            add.className = "message-link";
            add.textContent = aiText("addToCart");
            add.disabled = !(row.id ?? row.productId);
            add.addEventListener("click", async () => {
              add.disabled = true;
              input.value = /[\u0600-\u06ff]/.test(text) ? `ضيف ${productName} للسلة` : `add ${productName} to cart`;
              form.requestSubmit();
            });
            card.append(add);
          } else {
            const summary = Object.entries(row).filter(([key,value]) => value != null && typeof value !== "object" && !/token|password/i.test(key)).map(([key,value]) => `${key}: ${value}`).join(" · ");
            if (summary) { const detail = document.createElement("p"); detail.textContent = summary; card.append(detail); }
          }
          if (Array.isArray(row.inventory)) row.inventory.forEach(item => {
            const detail = document.createElement("p");
            detail.textContent = aiText("inventoryItem", { name: item.name ?? item.productName ?? aiText("item"), price: aiMoney(item.price ?? item.unitPrice), quantity: item.quantity ?? item.stockQuantity ?? "" });
            card.append(detail);
          });
          if (card.childElementCount) cards.append(card);
        });
        if (!rows.length) {
          const empty = document.createElement("p");
          empty.textContent = aiText("noMatchingProducts");
          cards.append(empty);
        }
        content.append(cards);
      }
      if (action.type === "PharmacySearch" && action.result) {
        const result = action.result;
        const pharmacies = Array.isArray(result.pharmacies) ? result.pharmacies : [];
        const cards = document.createElement("div");
        cards.className = "ai-doctor-cards";
        pharmacies.forEach(pharmacy => {
          const card = document.createElement("div");
          const title = document.createElement("p");
        title.textContent = `${pharmacy.name || aiText("pharmacy")} — ${pharmacy.address || ""}`;
          card.append(title);
          (Array.isArray(pharmacy.medicines) ? pharmacy.medicines : []).forEach(medicine => {
            const item = document.createElement("p");
            item.textContent = aiText("inventoryItem", { name: medicine.name, price: aiMoney(medicine.price), quantity: medicine.quantity });
            card.append(item);
          });
          cards.append(card);
        });
        if (!pharmacies.length) {
          const empty = document.createElement("p");
        empty.textContent = aiText("noPharmacyStock");
          cards.append(empty);
        }
        if (typeof action.href === "string" && action.href.startsWith("/Pharmacy/Search/Results?")) {
          const link = document.createElement("a");
        link.className = "message-link"; link.href = action.href; link.textContent = aiText("openPharmacyResults");
          cards.append(link);
        }
        content.append(cards);
      }
      if (action.type === "Slots" && Array.isArray(action.slots)) {
        const choices = document.createElement("div");
        action.slots.forEach(slot => {
          const button = document.createElement("button");
          button.type = "button"; button.className = "message-link"; button.textContent = slot;
          button.addEventListener("click", () => sendMessage(slot));
          choices.append(button);
        });
        content.append(choices);
      }
      if (action.type === "AppointmentAvailability") {
        const availability = document.createElement("div");
        availability.className = "ai-doctor-cards";
        const heading = document.createElement("p");
        heading.textContent = [action.doctorName, action.specialty].filter(Boolean).join(" — ");
        if (heading.textContent) availability.append(heading);
        (Array.isArray(action.dates) ? action.dates : []).forEach(group => {
          if (!group || typeof group.date !== "string" || !Array.isArray(group.slots)) return;
          const dateGroup = document.createElement("div");
          const date = document.createElement("p");
          const parsedDate = new Date(`${group.date}T00:00:00`);
          date.textContent = Number.isNaN(parsedDate.getTime()) ? group.date : new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { dateStyle: "full" }).format(parsedDate);
          dateGroup.append(date);
          group.slots.forEach(slot => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "message-link";
            button.textContent = slot;
            button.addEventListener("click", () => sendMessage(`slot ${group.date} ${slot}`));
            dateGroup.append(button);
          });
          availability.append(dateGroup);
        });
        if (action.showMore) {
        const more = document.createElement("button");
          more.type = "button";
          more.className = "message-link";
        more.textContent = aiText("showMoreDates");
        more.addEventListener("click", () => sendMessage(document.documentElement.lang.startsWith("ar") ? "اعرض مواعيد أكثر" : "show more dates"));
          availability.append(more);
        }
        content.append(availability);
      }
      if (action.type === "ConfirmationRequired") {
        const controls = document.createElement("div"); controls.className = "ai-doctor-cards";
      const arabic = document.documentElement.lang.startsWith("ar");
      const confirm = document.createElement("button"); confirm.type = "button"; confirm.className = "message-link"; confirm.textContent = aiText("confirm"); confirm.addEventListener("click", () => { input.value = arabic ? "أكد" : "confirm"; form.requestSubmit(); });
      const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "message-link"; cancel.textContent = aiText("cancel"); cancel.addEventListener("click", () => { input.value = arabic ? "الغى" : "cancel"; form.requestSubmit(); });
        controls.append(confirm, cancel); content.append(controls);
      }
      if (action.type === "Navigation") {
        const allowedRoutes = new Set([
          "/Home/Master", "/Patient/Appointments/Index", "/Store/Index",
          "/Patient/Profile/Index", "/Pharmacy/Search/Index", "/CareRequests/Index"
        ]);
        if (allowedRoutes.has(action.href)) {
          const navigation = document.createElement("a");
          navigation.className = "message-link";
          navigation.href = action.href;
      navigation.textContent = actionLabel(action);
          content.append(navigation);
        }
      }
      if (Array.isArray(action)) {
        const cards = document.createElement("div"); cards.className = "ai-doctor-cards";
        action.forEach(item => { const row = document.createElement("p"); row.textContent = item.name || item.productName || item.reference || item.status || aiText("details"); cards.append(row); });
        content.append(cards);
      }
      if (action.type === "SearchDoctors" && Array.isArray(action.doctors)) {
        const cards = document.createElement("div"); cards.className = "ai-doctor-cards";
        action.doctors.forEach(doctor => { const button = document.createElement("button"); button.type = "button"; button.className = "message-link"; button.textContent = `${doctor.doctorName} — ${doctor.specialtyName} (${aiMoney(doctor.consultationFee)})`; button.addEventListener("click", () => { input.value = document.documentElement.lang.startsWith("ar") ? `الطبيب doctor ${doctor.doctorID}` : `doctor ${doctor.doctorID}`; form.requestSubmit(); }); cards.append(button); });
        content.append(cards);
      }
      if (action.type === "SpecialtyRecommendation") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "message-link";
        button.textContent = action.searchLabel || aiText("findDoctors");
        button.addEventListener("click", () => { if (action.searchMessage) { input.value = action.searchMessage; form.requestSubmit(); } });
        content.append(button);
      }
      if (action.href && action.type !== "Navigation") {
        const link = document.createElement("a");
        link.className = "message-link";
        const legacyRoutes = new Set(["/Pharmacy/Search/Index", "/Patient/Appointments/Index"]);
        if (legacyRoutes.has(action.href)) { link.href = action.href; link.textContent = actionLabel(action); article.dataset.actionHref = action.href; article.dataset.actionLabel = action.label || ""; content.append(link); }
      }
    }

    content.append(time);
    article.append(content);
    conversation.insertBefore(article, typing);
    conversation.scrollTop = conversation.scrollHeight;
    saveCurrentConversation();
  }

  function escapeHtml(value) { const node = document.createElement("div"); node.textContent = value || ""; return node.innerHTML; }
  function renderMarkdown(value) {
    let html = escapeHtml(value).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    const lines = html.split(/\r?\n/); let output = "", list = false;
    for (const line of lines) {
      const item = line.match(/^\s*[-*]\s+(.+)$/);
      if (item) { if (!list) { output += "<ul>"; list = true; } output += `<li>${item[1]}</li>`; }
      else { if (list) { output += "</ul>"; list = false; } if (line.trim()) output += `<p>${line}</p>`; }
    }
    if (list) output += "</ul>";
    return output || "<p>" + escapeHtml(value) + "</p>";
  }

  function getCurrentMessages() {
    return [...conversation.querySelectorAll(".message")].map(article => ({
      role: article.dataset.role || (article.classList.contains("user-message") ? "user" : "assistant"),
      text: article.dataset.text || article.querySelector(".message-content p")?.textContent || "",
      action: article.dataset.actionHref ? { href: article.dataset.actionHref, label: article.dataset.actionLabel || aiText("open") } : null,
      time: article.querySelector("time")?.textContent || ""
    })).filter(message => message.text);
  }

  function saveCurrentConversation() {
    const messages = getCurrentMessages();
    const userMessage = messages.find(message => message.role === "user");
    if (!userMessage) return;
    const existing = conversations.findIndex(item => item.id === currentConversationId);
    const record = { id: currentConversationId, title: userMessage.text.slice(0, 58), updated: Date.now(), messages };
    if (existing >= 0) conversations[existing] = record; else conversations.unshift(record);
    conversations.sort((a, b) => b.updated - a.updated);
    conversations = conversations.slice(0, 30);
    try { window.CarePlusPageState.values.setItem(historyKey, JSON.stringify(conversations)); } catch { /* Conversation history is optional when browser storage is unavailable. */ }
    renderHistory();
  }

  function renderHistory() {
    historyList.replaceChildren();
    if (!conversations.length) {
      const empty = document.createElement("p");
      empty.className = "history-empty";
          empty.textContent = aiText("savedConversationsEmpty");
      historyList.append(empty);
      return;
    }
    conversations.forEach(item => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "history-item";
    button.textContent = item.title || aiText("conversation");
      button.addEventListener("click", () => openConversation(item.id));
      historyList.append(button);
    });
  }

  function openConversation(id) {
    const item = conversations.find(record => record.id === id);
    if (!item) return;
    currentConversationId = item.id;
    conversation.querySelectorAll(".message").forEach(node => node.remove());
    item.messages.forEach(message => addMessage(message.role, message.text, message.action));
    suggestions.hidden = true;
    historyPanel.hidden = true;
    document.getElementById("show-history").setAttribute("aria-expanded", "false");
  }

  function restoreLatestConversation() {
    const latest = conversations[0];
    if (!latest?.messages?.length) return;
    openConversation(latest.id);
  }

  function sendMessage(rawText) {
    const text = rawText.trim();
    if (!text || isGenerating || (usage?.freeRemaining <= 0 && usage?.hasPaidAccess !== true) || (limitReached && usage?.hasPaidAccess !== true)) return;

    addMessage("user", text);
    input.value = "";
    input.style.height = "auto";
    suggestions.hidden = true;
    typing.hidden = false;
    isGenerating = true;
    setRobotState("thinking", aiText("thinking"));
    sendButton.disabled = true;
    input.disabled = true;
    conversation.scrollTop = conversation.scrollHeight;

    const requestId = retryRequest?.text === text ? retryRequest.id
      : (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`);
    retryRequest = { text, id: requestId };
    window.CarePlusApi.request('/api/ai/chat', { method: 'POST', body: { message: text, clientConversationKey: currentConversationId, requestId, language: document.documentElement.lang.startsWith('ar') ? 'ar' : 'en' } })
      .then(reply => { retryRequest = null; limitReached = false; addMessage('assistant', reply.message, reply.action); })
      .catch(error => {
    if (error.code === "ai_limit_reached") { retryRequest = null; limitReached = true; addMessage('assistant', aiText("limitReached")); }
    else addMessage('assistant', aiText("assistantUnavailable"));
      })
    .finally(() => { typing.hidden = true; setRobotState('ready', aiText("readyToHelp"), 2200); isGenerating = false; refreshUsage(); input.focus(); });
  }

  function resetConversation(message) {
    window.clearTimeout(responseTimer);
    window.clearTimeout(robotTimer);
    isGenerating = false;
    typing.hidden = true;
    renderUsage();
    conversation.querySelectorAll(".message").forEach(node => node.remove());
    currentConversationId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    addMessage("assistant", message);
    setRobotState("greeting", aiText("freshConversation"), 2000);
    suggestions.hidden = false;
    input.value = "";
    input.style.height = "auto";
    input.focus();
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    sendMessage(input.value);
  });

  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 132)}px`;
  });

  suggestions.querySelectorAll("[data-prompt]").forEach(button => {
    button.addEventListener("click", () => sendMessage(button.dataset.prompt));
  });

  document.getElementById("new-chat").addEventListener("click", () => {
    resetConversation(aiText("welcome"));
  });

  document.getElementById("clear-chat").addEventListener("click", async () => {
    if (!await window.CarePlusDelete.confirm({ kind: aiText("conversation"), name: aiText("history"), description: aiText("deleteHistoryConfirmation") })) return;
    resetConversation(aiText("historyCleared"));
    conversations = [];
    try { window.CarePlusPageState.values.removeItem(historyKey); } catch { /* Ignore unavailable browser storage. */ }
    renderHistory();
    window.CarePlusDelete.success({ kind: aiText("conversation") });
  });

  document.getElementById("show-history").addEventListener("click", event => {
    historyPanel.hidden = !historyPanel.hidden;
    event.currentTarget.setAttribute("aria-expanded", String(!historyPanel.hidden));
    if (!historyPanel.hidden) renderHistory();
  });

  document.getElementById("payment-details-toggle")?.addEventListener("click", event => {
    const details = document.getElementById("payment-details");
    details.hidden = !details.hidden;
    event.currentTarget.setAttribute("aria-expanded", String(!details.hidden));
  });
  window.addEventListener("nabda:languagechanged", () => {
    renderUsage();
    const stateKeys = { greeting: "waving", thinking: "thinking", ready: "readyToHelp", idle: "ready" };
    robotStateLabel.textContent = aiText(stateKeys[robotStage.dataset.state] || "ready");
    conversation.querySelectorAll(".message").forEach(article => {
      const name = article.querySelector(".message-name");
      if (name) name.textContent = aiText(article.dataset.role === "user" ? "you" : "assistantName");
      const time = article.querySelector("time[datetime]");
      if (time) time.textContent = new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { hour: "numeric", minute: "2-digit" }).format(new Date(time.dateTime));
    });
    renderHistory();
  });
  renderUsage();
  refreshUsage();
  renderHistory();
  restoreLatestConversation();
  setRobotState("greeting", aiText("waving"), 2100);
})();
