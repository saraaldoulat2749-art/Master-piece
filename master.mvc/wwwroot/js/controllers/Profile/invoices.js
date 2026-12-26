(() => {
  const t = (key, options = {}) => window.NabdaI18n?.t(`invoices.${key}`, { ns: "profile", ...options }) || key;
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  const locale = () => document.documentElement.lang?.startsWith("ar") ? "ar-JO-u-nu-latn" : "en-JO";
  const money = value => window.NabdaI18n?.formatCurrency(value) || `JOD ${Number(value || 0).toFixed(2)}`;
  const dateText = value => {
    const date = value ? new Date(value) : null;
    return date && Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Amman" }).format(date)
      : "—";
  };
  const byId = id => document.getElementById(id);
  const elements = Object.fromEntries([
    "invoice-count", "invoice-total", "invoice-state", "invoice-search", "invoice-status-filter",
    "invoice-table-wrap", "invoice-table-body", "invoice-results-summary", "invoice-pagination",
    "invoice-empty", "invoice-empty-title", "invoice-empty-message", "invoice-dialog", "invoice-dialog-close",
    "invoice-dialog-done", "invoice-number", "invoice-date", "invoice-customer", "invoice-service",
    "invoice-reference", "invoice-lines", "invoice-method", "invoice-amount", "invoice-conversion", "invoice-print"
  ].map(id => [id, byId(id)]));
  const pageSize = 4;
  let invoices = [];
  let currentPage = 1;
  let activeInvoiceId = null;

  const invoiceNumber = invoice => invoice.invoiceNumber || `INV-${String(invoice.paymentId).padStart(5, "0")}`;

  function renderOverview() {
    elements["invoice-count"].textContent = new Intl.NumberFormat(locale()).format(invoices.length);
    elements["invoice-total"].textContent = money(invoices.reduce((total, invoice) => total + Number(invoice.amountJod || 0), 0));
  }

  function filteredInvoices() {
    const query = elements["invoice-search"].value.trim().toLocaleLowerCase(locale());
    const status = elements["invoice-status-filter"].value;
    return invoices.filter(invoice => {
      const isPaid = !invoice.status || String(invoice.status).toLowerCase() === "paid" || String(invoice.status).toLowerCase() === "completed";
      if (status === "paid" && !isPaid) return false;
      if (!query) return true;
      const searchText = [invoiceNumber(invoice), t(`services.${invoice.serviceType}`), invoice.customerName, dateText(invoice.date)]
        .filter(Boolean).join(" ").toLocaleLowerCase(locale());
      return searchText.includes(query);
    });
  }

  function pageButtons(totalPages) {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, index) => index + 1);
    let start = Math.max(2, currentPage - 1);
    let end = Math.min(totalPages - 1, currentPage + 1);
    if (currentPage <= 3) end = 4;
    if (currentPage >= totalPages - 2) start = totalPages - 3;
    const pages = [1];
    if (start > 2) pages.push("gap-start");
    for (let page = start; page <= end; page += 1) pages.push(page);
    if (end < totalPages - 1) pages.push("gap-end");
    pages.push(totalPages);
    return pages;
  }

  function renderPagination(totalPages) {
    if (totalPages <= 1) {
      elements["invoice-pagination"].replaceChildren();
      return;
    }
    const previousLabel = window.NabdaI18n?.t("previous", { ns: "common" }) || "Previous";
    const nextLabel = window.NabdaI18n?.t("next", { ns: "common" }) || "Next";
    const parts = [`<button type="button" data-page="${currentPage - 1}" aria-label="${escapeHtml(previousLabel)}" ${currentPage === 1 ? "disabled" : ""}>&lsaquo;</button>`];
    for (const page of pageButtons(totalPages)) {
      if (typeof page === "string") parts.push(`<span aria-hidden="true">…</span>`);
      else parts.push(`<button type="button" data-page="${page}" aria-current="${page === currentPage ? "page" : "false"}">${page}</button>`);
    }
    parts.push(`<button type="button" data-page="${currentPage + 1}" aria-label="${escapeHtml(nextLabel)}" ${currentPage === totalPages ? "disabled" : ""}>&rsaquo;</button>`);
    elements["invoice-pagination"].innerHTML = parts.join("");
    elements["invoice-pagination"].querySelectorAll("[data-page]").forEach(button => {
      button.addEventListener("click", () => {
        if (button.disabled) return;
        currentPage = Number(button.dataset.page);
        renderTable();
      });
    });
  }

  function renderTable() {
    const matches = filteredInvoices();
    const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
    currentPage = Math.min(currentPage, totalPages);
    elements["invoice-table-body"].replaceChildren();
    elements["invoice-table-wrap"].hidden = matches.length === 0;
    elements["invoice-empty"].hidden = matches.length > 0;
    elements["invoice-results-summary"].hidden = matches.length === 0;

    if (!matches.length) {
      const hasInvoices = invoices.length > 0;
      elements["invoice-empty-title"].textContent = t(hasInvoices ? "noMatchesTitle" : "emptyTitle");
      elements["invoice-empty-message"].textContent = t(hasInvoices ? "noMatchesMessage" : "emptyMessage");
      elements["invoice-empty-title"].dataset.i18nDynamic = "true";
      elements["invoice-empty-message"].dataset.i18nDynamic = "true";
      elements["invoice-pagination"].replaceChildren();
      return;
    }

    const start = (currentPage - 1) * pageSize;
    const pageInvoices = matches.slice(start, start + pageSize);
    elements["invoice-table-body"].innerHTML = pageInvoices.map(invoice => `
      <tr>
        <td>${escapeHtml(invoiceNumber(invoice))}</td>
        <td>${escapeHtml(dateText(invoice.date))}</td>
        <td><span class="invoice-paid-badge">${escapeHtml(t("paid"))}</span></td>
        <td><button type="button" class="invoice-view-button" data-invoice-id="${escapeHtml(invoice.paymentId)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.2-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.2 6.5-9.5 6.5S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.7"/></svg><span>${escapeHtml(t("view"))}</span></button></td>
      </tr>`).join("");
    elements["invoice-table-body"].querySelectorAll("[data-invoice-id]").forEach(button => {
      button.addEventListener("click", () => openInvoice(button.dataset.invoiceId, true));
    });

    const countOptions = {
      ns: "profile", from: new Intl.NumberFormat(locale()).format(start + 1),
      to: new Intl.NumberFormat(locale()).format(Math.min(start + pageSize, matches.length)),
      total: new Intl.NumberFormat(locale()).format(matches.length)
    };
    elements["invoice-results-summary"].textContent = window.NabdaI18n?.t("invoices.showing", countOptions) || `${start + 1}–${Math.min(start + pageSize, matches.length)} / ${matches.length}`;
    elements["invoice-results-summary"].dataset.i18nDynamic = "true";
    renderPagination(totalPages);
  }

  function renderInvoice(invoice) {
    if (!invoice) return;
    elements["invoice-number"].textContent = invoiceNumber(invoice);
    elements["invoice-date"].textContent = dateText(invoice.date);
    elements["invoice-customer"].textContent = invoice.customerName || "—";
    elements["invoice-customer"].dir = "auto";
    elements["invoice-service"].textContent = t(`services.${invoice.serviceType}`);
    elements["invoice-reference"].textContent = invoice.reference || "—";
    elements["invoice-method"].textContent = invoice.paymentMethod || "—";
    elements["invoice-amount"].textContent = money(invoice.amountJod);
    const lines = Array.isArray(invoice.lines) && invoice.lines.length ? invoice.lines : [{ descriptionKey: invoice.serviceType, quantity: 1, lineTotal: invoice.amountJod }];
    elements["invoice-lines"].innerHTML = lines.map(line => {
      const label = line.description || (line.descriptionKey === "deliveryFee" ? t("deliveryFee") : t(`lineItems.${line.descriptionKey || invoice.serviceType}`));
      return `<tr><td dir="auto">${escapeHtml(label)}</td><td>${escapeHtml(new Intl.NumberFormat(locale()).format(Number(line.quantity) || 1))}</td><td>${escapeHtml(money(line.lineTotal ?? line.unitPrice ?? invoice.amountJod))}</td></tr>`;
    }).join("");
    const usd = Number(invoice.amountUsd);
    elements["invoice-conversion"].hidden = !Number.isFinite(usd) || usd <= 0;
    if (!elements["invoice-conversion"].hidden) {
      const usdAmount = new Intl.NumberFormat(locale(), { style: "currency", currency: "USD", currencyDisplay: "code", minimumFractionDigits: 2 }).format(usd);
      elements["invoice-conversion"].textContent = t("usdEquivalent", { amount: usdAmount });
    }
  }

  function openInvoice(paymentId, updateUrl = false) {
    const selected = invoices.find(invoice => String(invoice.paymentId) === String(paymentId));
    if (!selected) return;
    activeInvoiceId = selected.paymentId;
    renderInvoice(selected);
    if (!elements["invoice-dialog"].open) elements["invoice-dialog"].showModal();
    if (updateUrl) {
      const url = new URL(location.href);
      url.searchParams.set("paymentId", selected.paymentId);
      history.replaceState(null, "", url);
    }
  }

  function closeInvoice() {
    if (elements["invoice-dialog"].open) elements["invoice-dialog"].close();
  }

  async function load() {
    try {
      const response = await window.CarePlusApi.request("/api/payments/paypal/invoices");
      invoices = Array.isArray(response.invoices) ? response.invoices : [];
      elements["invoice-state"].hidden = true;
      renderOverview();
      renderTable();
      const requested = new URLSearchParams(location.search).get("paymentId");
      if (requested && invoices.some(invoice => String(invoice.paymentId) === String(requested))) openInvoice(requested);
    } catch {
      elements["invoice-state"].hidden = false;
      elements["invoice-state"].textContent = t("loadError");
      elements["invoice-state"].dataset.i18nDynamic = "true";
    }
  }

  elements["invoice-search"].addEventListener("input", () => { currentPage = 1; renderTable(); });
  elements["invoice-status-filter"].addEventListener("change", () => { currentPage = 1; renderTable(); });
  elements["invoice-dialog-close"].addEventListener("click", closeInvoice);
  elements["invoice-dialog-done"].addEventListener("click", closeInvoice);
  elements["invoice-dialog"].addEventListener("click", event => { if (event.target === elements["invoice-dialog"]) closeInvoice(); });
  elements["invoice-dialog"].addEventListener("close", () => {
    activeInvoiceId = null;
    const url = new URL(location.href);
    if (url.searchParams.has("paymentId")) {
      url.searchParams.delete("paymentId");
      history.replaceState(null, "", url);
    }
  });
  elements["invoice-print"].addEventListener("click", () => {
    document.body.classList.add("invoice-print-mode");
    window.addEventListener("afterprint", () => document.body.classList.remove("invoice-print-mode"), { once: true });
    window.print();
  });
  window.addEventListener("nabda:languagechanged", () => {
    renderOverview();
    renderTable();
    if (activeInvoiceId !== null) {
      const selected = invoices.find(invoice => String(invoice.paymentId) === String(activeInvoiceId));
      if (selected) renderInvoice(selected);
    }
  });
  load();
})();
