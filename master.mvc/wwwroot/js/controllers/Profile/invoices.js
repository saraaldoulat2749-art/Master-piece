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
  const elements = Object.fromEntries(["invoice-count", "invoice-total", "invoice-state", "invoice-list", "invoice-sheet", "invoice-empty", "invoice-number", "invoice-date", "invoice-customer", "invoice-service", "invoice-reference", "invoice-lines", "invoice-method", "invoice-amount", "invoice-conversion", "invoice-sheet-title"].map(id => [id, document.getElementById(id)]));
  let invoices = [];

  function renderOverview() {
    elements["invoice-count"].textContent = window.NabdaI18n?.t("invoices.count", {
      ns: "profile", count: invoices.length, countFormatted: new Intl.NumberFormat(locale()).format(invoices.length)
    }) || String(invoices.length);
    elements["invoice-total"].textContent = money(invoices.reduce((total, invoice) => total + Number(invoice.amountJod || 0), 0));
  }

  function renderList(selectedId) {
    elements["invoice-list"].innerHTML = invoices.map(invoice => `
      <button type="button" class="invoice-list-item" data-invoice-id="${escapeHtml(invoice.paymentId)}" aria-current="${String(invoice.paymentId) === String(selectedId)}">
        <span class="invoice-list-top"><strong class="invoice-list-number">${escapeHtml(invoice.invoiceNumber)}</strong><span class="invoice-paid-badge">${escapeHtml(t("paid"))}</span></span>
        <span class="invoice-list-service">${escapeHtml(t(`services.${invoice.serviceType}`))}</span>
        <span class="invoice-list-bottom"><time class="invoice-list-date">${escapeHtml(dateText(invoice.date))}</time><strong class="invoice-list-amount">${escapeHtml(money(invoice.amountJod))}</strong></span>
      </button>`).join("");
    elements["invoice-list"].querySelectorAll("[data-invoice-id]").forEach(button => {
      button.addEventListener("click", () => selectInvoice(button.dataset.invoiceId, true));
    });
  }

  function renderInvoice(invoice) {
    if (!invoice) {
      elements["invoice-sheet"].hidden = true;
      elements["invoice-empty"].hidden = false;
      return;
    }
    elements["invoice-empty"].hidden = true;
    elements["invoice-sheet"].hidden = false;
    elements["invoice-sheet-title"].textContent = t("documentTitle");
    elements["invoice-sheet-title"].dataset.i18nDynamic = "true";
    elements["invoice-number"].textContent = invoice.invoiceNumber || `INV-${String(invoice.paymentId).padStart(5, "0")}`;
    elements["invoice-date"].textContent = dateText(invoice.date);
    elements["invoice-customer"].textContent = invoice.customerName || "—";
    elements["invoice-customer"].dir = "auto";
    elements["invoice-service"].textContent = t(`services.${invoice.serviceType}`);
    elements["invoice-reference"].textContent = invoice.reference || "—";
    elements["invoice-method"].textContent = invoice.paymentMethod || "—";
    elements["invoice-amount"].textContent = money(invoice.amountJod);
    const lines = Array.isArray(invoice.lines) ? invoice.lines : [];
    elements["invoice-lines"].innerHTML = lines.map(line => {
      const label = line.description || (line.descriptionKey === "deliveryFee" ? t("deliveryFee") : t(`lineItems.${line.descriptionKey || invoice.serviceType}`));
      return `<tr><td dir="auto">${escapeHtml(label)}</td><td>${escapeHtml(new Intl.NumberFormat(locale()).format(Number(line.quantity) || 1))}</td><td>${escapeHtml(money(line.lineTotal ?? line.unitPrice))}</td></tr>`;
    }).join("");
    const usd = Number(invoice.amountUsd);
    elements["invoice-conversion"].hidden = !Number.isFinite(usd) || usd <= 0;
    if (!elements["invoice-conversion"].hidden) {
      const usdAmount = new Intl.NumberFormat(locale(), { style: "currency", currency: "USD", currencyDisplay: "code", minimumFractionDigits: 2 }).format(usd);
      elements["invoice-conversion"].textContent = t("usdEquivalent", { amount: usdAmount });
    }
  }

  function selectInvoice(paymentId, updateUrl = false) {
    const selected = invoices.find(invoice => String(invoice.paymentId) === String(paymentId)) || invoices[0];
    renderList(selected?.paymentId);
    renderInvoice(selected);
    if (selected && updateUrl) {
      const url = new URL(location.href);
      url.searchParams.set("paymentId", selected.paymentId);
      history.replaceState(null, "", url);
    }
  }

  async function load() {
    try {
      const response = await window.CarePlusApi.request("/api/payments/paypal/invoices");
      invoices = Array.isArray(response.invoices) ? response.invoices : [];
      elements["invoice-state"].hidden = true;
      renderOverview();
      if (!invoices.length) {
        elements["invoice-empty"].hidden = false;
        elements["invoice-sheet"].hidden = true;
        elements["invoice-list"].replaceChildren();
        return;
      }
      const requested = new URLSearchParams(location.search).get("paymentId");
      const selected = invoices.find(invoice => String(invoice.paymentId) === String(requested)) || invoices[0];
      selectInvoice(selected.paymentId);
    } catch {
      elements["invoice-state"].hidden = false;
      elements["invoice-state"].textContent = t("loadError");
      elements["invoice-state"].dataset.i18nDynamic = "true";
    }
  }

  document.getElementById("invoice-print").addEventListener("click", () => {
    document.body.classList.add("invoice-print-mode");
    window.addEventListener("afterprint", () => document.body.classList.remove("invoice-print-mode"), { once: true });
    window.print();
  });
  window.addEventListener("nabda:languagechanged", () => { renderOverview(); if (invoices.length) selectInvoice(new URLSearchParams(location.search).get("paymentId")); });
  load();
})();
