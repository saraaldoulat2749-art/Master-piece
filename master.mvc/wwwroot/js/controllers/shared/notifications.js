(() => {
  const store = window.CarePlusData;
  if (!store) return;
  const scriptUrl = document.currentScript.src;
  const appRoot = new URL("../../", scriptUrl);
  const allNotificationsUrl = new URL("/Notifications/Index", appRoot).href;
  const categories = { appointment: "appointments", pharmacy: "pharmacy", care: "care", store: "store", invoice: "invoices", professional: "professional", contact: "contact" };
  const t = (key, options = {}) => window.NabdaI18n?.t(key, { ns: "common", ...options }) || key;
  const icons = { appointment: "▦", pharmacy: "♡", care: "♡", store: "▣" };
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

  function viewer() {
    const identity = String(window.CarePlusPageState.session.getItem("careplusDemoIdentity") || window.CarePlusPageState.values.getItem("careplusDemoIdentity") || "").trim().toLowerCase();
    const accountId = window.CarePlusPageState.session.getItem("careplusDemoAccountIdV1") || "";
    const account = store.list("users").find(user => accountId && String(user.id) === String(accountId))
      || store.list("users").find(user => String(user.email || "").trim().toLowerCase() === identity);
    const serverAccount = window.CarePlusServerAccount;
    const role = String(serverAccount?.role || account?.role || "Customer").trim().toLowerCase();
    if (["admin", "administrator"].includes(role)) return { role: "admin", id: "*", account };
    if (role === "doctor") return { role, id: String(account?.doctorId || account?.id || serverAccount?.doctorId || serverAccount?.userId || ""), account };
    if (role === "pharmacy") return { role, id: String(account?.pharmacyId || account?.id || serverAccount?.pharmacyId || serverAccount?.userId || ""), account };
    if (role === "nurse") return { role, id: String(account?.nurseId || account?.id || serverAccount?.nurseId || serverAccount?.userId || ""), account };
    return { role: "customer", id: String(serverAccount?.userId || account?.id || ""), account };
  }

  function visibleNotifications() {
    const user = viewer();
    const owner = String(window.CarePlusServerAccount?.userId || user.account?.id || '');
    const rows = store.list("notifications").filter(item => !item.deletedAt && String(item.recipientId) === owner);
    return { user, rows: store.newestFirst(rows) };
  }

  // UI-facing adapter: an ASP.NET Core implementation can provide these operations over API endpoints and SignalR.
  const notificationService = {
    list: visibleNotifications,
    async markRead(id) {
      const { user, rows } = visibleNotifications();
      const item = rows.find(row => String(row.id) === String(id));
      if (!item) return null;
      return (await store.update("notifications", item.id, { readAt: new Date().toISOString() }));
    },
    async markAllRead() {
      try {
        await window.CarePlusApi.request("/api/user/notifications/read-all", { method: "PATCH", body: {} });
        await store.refresh();
        return true;
      } catch (error) { window.CarePlusDataError = error.message; return false; }
    },
    async delete(id) {
      const { user, rows } = visibleNotifications();
      const item = rows.find(row => String(row.id) === String(id));
      if (!item || user.role !== "admin" && String(item.recipientId) !== user.id) return null;
      try {
        await window.CarePlusApi.request(`/api/user/notifications/${encodeURIComponent(item.id)}`, { method: "DELETE" });
        await store.refresh();
        return true;
      } catch (error) { window.CarePlusDataError = error.message; return null; }
    },
    subscribe(callback) { return store.subscribe(callback); }
  };
  window.CarePlusNotifications = notificationService;

  function formatTime(value) {
    if (!value) return "";
    const raw = String(value).trim();
    // SQL Server timestamps from the API are UTC but can arrive without a zone suffix.
    const utcValue = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(raw) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(raw)
      ? `${raw.replace(" ", "T")}Z` : raw;
    const date = new Date(utcValue);
    if (Number.isNaN(date.getTime())) return "";
    const language = window.i18next?.language?.startsWith("ar") ? "ar-JO-u-nu-latn" : "en-GB";
    return new Intl.DateTimeFormat(language, {
      timeZone: "Asia/Amman", day: "2-digit", month: "short", year: "numeric",
      hour: "numeric", minute: "2-digit", hour12: true
    }).format(date);
  }

  function localizedAction(value) {
    const key = String(value || "").trim().toLowerCase();
    const actionKeys = {
      "view details": "viewDetails", "review": "review", "review application": "review",
      "pay deposit": "payDeposit", "continue to payment": "continuePayment", "view order": "viewOrder",
      "open": "open", "complete": "complete"
    };
    const actionKey = actionKeys[key];
    return actionKey ? t(`notifications.actions.${actionKey}`) : value ? t("notifications.actions.open") : "";
  }

  function safeTarget(value) {
    try {
      const target = new URL(value, appRoot);
      return target.origin === appRoot.origin && target.pathname.startsWith(appRoot.pathname) ? target.href : allNotificationsUrl;
    } catch { return allNotificationsUrl; }
  }

  async function openNotification(id, source, recordId) {
    try {
      const suffix = Number.isSafeInteger(recordId) ? "?recordId=" + recordId : "";
      const result = await window.CarePlusApi.request("/api/user/notifications/" + encodeURIComponent(id) + "/open" + suffix, { method: "POST", body: {} });
      if (result.available && result.href && new URL(result.href, location.origin).origin === location.origin) {
        location.assign(result.href); return;
      }
      await store.refresh();
      if (Array.isArray(result.choices) && result.choices.length) {
        const choices = document.createElement("div");
        choices.className = "cpn-card-actions";
        const label = document.createElement("span");
        label.textContent = document.documentElement.lang.startsWith("ar")
          ? "اختر السجل المطلوب للإشعار القديم." : "Choose the record for this older notification.";
        choices.append(label);
        for (const record of result.choices) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = "#" + Number(record.id) + " · " + String(record.status);
          button.addEventListener("click", () => openNotification(id, choices, Number(record.id)));
          choices.append(button);
        }
        source.parentElement?.append(choices);
        return;
      }
    } catch { /* Keep the current page available if the request fails. */ }
    const status = document.createElement("p");
    status.className = "cpn-empty"; status.setAttribute("role", "status");
    status.textContent = document.documentElement.lang.startsWith("ar") ? "السجل المرتبط غير متاح حالياً." : "The related record is currently unavailable.";
    source.parentElement?.append(status);
  }

  function mountWidget(root) {
    if (!root || root.dataset.mounted === "true") return;
    root.dataset.mounted = "true";
    root.classList.add("cpn-widget");
    root.innerHTML = `<button class="cpn-trigger" type="button" aria-label="${escapeHtml(t("notifications.title"))}" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span class="cpn-trigger-label">${escapeHtml(t("notifications.title"))}</span><span class="cpn-badge" hidden>0</span></button><section class="cpn-popover" hidden><div class="cpn-popover-head"><strong>${escapeHtml(t("notifications.title"))}</strong><button type="button" data-cpn-mark-all>${escapeHtml(t("notifications.markAllRead"))}</button></div><div class="cpn-items"></div><div class="cpn-popover-foot"><a class="cpn-action-link" href="${allNotificationsUrl}">${escapeHtml(t("notifications.viewAll"))}</a></div></section>`;
    const trigger = root.querySelector(".cpn-trigger");
    const popover = root.querySelector(".cpn-popover");
    trigger.addEventListener("click", () => {
      const open = popover.hidden;
      popover.hidden = !open;
      trigger.setAttribute("aria-expanded", String(open));
    });
    root.querySelector("[data-cpn-mark-all]").addEventListener("click", () => {
      notificationService.markAllRead();
    });
    root.querySelector(".cpn-items").addEventListener("click", async event => {
      const link = event.target.closest("a[data-notification-id]");
      if (!link) return;
      event.preventDefault();
      await openNotification(link.dataset.notificationId, link);
    });
    root.addEventListener("click", event => event.stopPropagation());
    document.addEventListener("click", event => {
      if (!root.contains(event.target)) { popover.hidden = true; trigger.setAttribute("aria-expanded", "false"); }
    });
    renderWidget(root);
  }

  function renderWidget(root) {
    if (!root?.isConnected) return;
    const { rows } = visibleNotifications();
    const unread = rows.filter(item => !item.readAt).length;
    const badge = root.querySelector(".cpn-badge");
    if (!badge) return;
    badge.textContent = String(unread);
    badge.setAttribute("aria-label", t("notifications.unreadCount", { count: unread }));
    badge.hidden = unread === 0;
    const items = root.querySelector(".cpn-items");
    const latest = rows.slice(0, 8);
    items.innerHTML = latest.length ? latest.map(item => { const copy = window.NabdaI18n?.localizeNotification(item.title, item.message) || item; return `<a class="cpn-item ${item.readAt ? "" : "is-unread"}" href="${escapeHtml(safeTarget(item.link))}" data-notification-id="${escapeHtml(item.id)}"><span class="cpn-icon cpn-icon--brand" aria-hidden="true"><img src="/images/nabda-favicon-v11.png?v=brand-11" alt=""></span><span class="cpn-copy"><strong>${escapeHtml(copy.title)}</strong><span>${escapeHtml(copy.message)}</span><time>${escapeHtml(formatTime(item.createdAt))}</time></span>${item.readAt ? "" : `<i class="cpn-unread-dot" aria-label="${escapeHtml(t("notifications.unread"))}"></i>`}</a>`; }).join("") : `<div class="cpn-empty">${escapeHtml(t("notifications.empty"))}</div>`;
  }

  function ensureCustomerWidget() {
    if (window.CarePlusPending && !window.CarePlusServerAccount) {
      window.CarePlusPending.then(() => ensureCustomerWidget());
      return false;
    }
    if (!window.CarePlusServerAccount) return false;
    const role = String(window.CarePlusServerAccount.role || "").toLowerCase();
    const roleSidebar = ["admin", "doctor", "pharmacy", "nurse"].includes(role)
      ? document.querySelector(".cpn-side-slot") : null;
    if (roleSidebar) {
      roleSidebar.id = "careplus-notification-widget";
      roleSidebar.hidden = false;
      roleSidebar.className = "cpn-side-slot";
      mountWidget(roleSidebar);
      return true;
    }
    const existing = document.getElementById("careplus-notification-widget");
    if (existing) {
      existing.hidden = false;
      if (!existing.classList.contains("cpn-navbar-slot")) existing.className = "cpn-floating-slot";
      mountWidget(existing);
      return true;
    }
    const root = document.createElement("div");
    root.id = "careplus-notification-widget";
    root.className = "cpn-floating-slot";
    document.body.append(root);
    mountWidget(root);
    return true;
  }

  function bindPageContext() {
    const params = new URLSearchParams(location.search);
    const tab = params.get("tab");
    if (tab) document.querySelector(`[data-tab="${CSS.escape(tab)}"]`)?.click();
    const page = params.get("page");
    if (page) document.querySelector(`.nav-link[data-page="${CSS.escape(page)}"]`)?.click();
    // Dashboards populate asynchronously. Open only explicit detail controls,
    // once the requested row exists. Profile and admin dialogs handle their own links.
    const appointmentId = params.get("appointmentId"), orderId = params.get("orderId"), requestId = params.get("requestId");
    const adminTable = /^\/Admin\/(Appointments|CareRequests)(?:\/|$)/i.test(location.pathname);
    if ((!page && !params.get("section") && !adminTable) || (!appointmentId && !orderId && !requestId)) return;
    const find = () => {
      const row = appointmentId ? document.querySelector(`tr[data-appointment-id="${CSS.escape(appointmentId)}"]`)
        : requestId ? document.querySelector(`tr[data-request-id="${CSS.escape(requestId)}"]`)
        : document.querySelector(`tr[data-order-id="${CSS.escape(orderId)}"]`);
      if (!row) return false;
      row.scrollIntoView({ block: "center" });
      const detail = row.querySelector('button[data-action="details"], button[data-order-details]');
      if (detail) detail.click();
      else { row.tabIndex = -1; row.focus({ preventScroll: true }); }
      return true;
    };
    if (find()) return;
    const observer = new MutationObserver(() => { if (find()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
    window.setTimeout(() => observer.disconnect(), 15000);
  }

  function renderNotificationPage() {
    const list = document.getElementById("cpn-page-list");
    if (!list) return;
    const filter = document.getElementById("cpn-category-filter");
    const { user, rows } = visibleNotifications();
    const backTarget = { doctor: "/Doctor/Dashboard/Index", pharmacy: "/Pharmacy/Dashboard/Index", nurse: "/Nurse/Dashboard/Index", admin: "/Admin/Dashboard/Index", customer: "/Patient/Profile/Index" }[user.role] || "/Home/Master";
    document.getElementById("cpn-page-back").href = new URL(backTarget, appRoot).href;
    const selected = filter.value;
    const shown = rows.filter(item => !selected || item.category === selected);
    document.getElementById("cpn-page-count").textContent = t("notifications.notificationCount", { count: shown.length });
    document.getElementById("cpn-admin-note").hidden = user.role !== "admin";
    list.innerHTML = shown.length ? shown.map(item => { const copy = window.NabdaI18n?.localizeNotification(item.title, item.message) || item; return `<article class="cpn-page-card ${item.readAt ? "" : "is-unread"}"><span class="cpn-icon cpn-icon--brand" aria-hidden="true"><img src="/images/nabda-favicon-v11.png?v=brand-11" alt=""></span><div class="cpn-copy"><strong>${escapeHtml(copy.title)}</strong><span>${escapeHtml(copy.message)}</span><time>${escapeHtml(t(`notifications.categories.${categories[item.category] || "professional"}`))} · ${escapeHtml(formatTime(item.createdAt))}${item.readAt ? ` · ${escapeHtml(t("notifications.read"))}` : ` · ${escapeHtml(t("notifications.unread"))}`}${user.role === "admin" ? ` · ${escapeHtml(t("notifications.recipient"))} ${escapeHtml(t(`roles.${String(item.recipientRole || "").toLowerCase()}`))} ${escapeHtml(item.recipientId)}` : ""}</time></div><div class="cpn-card-actions"><a href="${escapeHtml(safeTarget(item.link))}" data-cpn-open="${escapeHtml(item.id)}">${escapeHtml(localizedAction(item.actionLabel) || t("notifications.viewDetails"))}</a><button type="button" data-cpn-read="${escapeHtml(item.id)}">${item.readAt ? escapeHtml(t("notifications.read")) : escapeHtml(t("notifications.markRead"))}</button><button class="cpn-delete" type="button" data-cpn-delete="${escapeHtml(item.id)}">${escapeHtml(t("notifications.delete"))}</button></div></article>`; }).join("") : `<div class="cpn-empty">${escapeHtml(t("notifications.noInCategory"))}</div>`;
  }

  document.addEventListener("click", async event => {
    const readButton = event.target.closest("[data-cpn-read]");
      if (readButton) { notificationService.markRead(readButton.dataset.cpnRead); return; }
    const deleteButton = event.target.closest("[data-cpn-delete]");
      if (deleteButton) { notificationService.delete(deleteButton.dataset.cpnDelete); return; }
    const openLink = event.target.closest("[data-cpn-open]");
    if (openLink) {
      event.preventDefault();
      await openNotification(openLink.dataset.cpnOpen, openLink);
    }
  });

  document.getElementById("cpn-category-filter")?.addEventListener("change", renderNotificationPage);
  document.getElementById("cpn-mark-all-page")?.addEventListener("click", () => {
    notificationService.markAllRead();
  });
  let refreshing=false;
  const refreshNotifications=async()=>{if(refreshing||document.hidden||!window.CarePlusServerAccount)return;refreshing=true;try{await store.refresh();}catch{}finally{refreshing=false;}};
  setInterval(refreshNotifications,60000);
  document.addEventListener('visibilitychange',refreshNotifications);
  notificationService.subscribe(() => {
    const root = document.getElementById("careplus-notification-widget");
    if (root?.dataset.mounted === "true") renderWidget(root);
    renderNotificationPage();
  });

  const widgetRoot = document.getElementById("careplus-notification-widget");
  if (widgetRoot) mountWidget(widgetRoot);
  ensureCustomerWidget();
  if (!document.getElementById("careplus-notification-widget") && document.getElementById("nav-container")) {
    const observer = new MutationObserver(() => { if (ensureCustomerWidget()) observer.disconnect(); });
    observer.observe(document.getElementById("nav-container"), { childList: true, subtree: true });
  }
  renderNotificationPage();
  window.addEventListener("nabda:languagechanged", () => {
    const root = document.getElementById("careplus-notification-widget");
    if (root?.dataset.mounted === "true") {
      root.querySelector(".cpn-trigger")?.setAttribute("aria-label", t("notifications.title"));
      const label = root.querySelector(".cpn-trigger-label"); if (label) label.textContent = t("notifications.title");
      const heading = root.querySelector(".cpn-popover-head strong"); if (heading) heading.textContent = t("notifications.title");
      const markAll = root.querySelector("[data-cpn-mark-all]"); if (markAll) markAll.textContent = t("notifications.markAllRead");
      const viewAll = root.querySelector(".cpn-action-link"); if (viewAll) viewAll.textContent = t("notifications.viewAll");
      renderWidget(root);
    }
    renderNotificationPage();
  });
  bindPageContext();
})();
