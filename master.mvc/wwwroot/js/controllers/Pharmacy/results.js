(() => {
  const params = new URLSearchParams(location.search);
  const medicineInput = document.getElementById("medicine");
  const areaSelect = document.getElementById("area");
  const searchForm = document.getElementById("resultsSearchForm");
  const cards = document.getElementById("pharmacyCards");
  const fallbackAreas = ["Amman", "Zarqa", "Irbid", "Salt", "Aqaba"];
  const tr = (key, options = {}) => window.NabdaI18n.customer(key, options);
  const label = value => window.NabdaI18n.customerLabel(value);
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const safe = (key, options) => escapeHtml(tr(key, options));
  const money = value => window.NabdaI18n.formatCurrency(value);
  let medicineQuery = String(params.get("medicine") || "").trim();
  let selectedPharmacyId = /^\d+$/.test(params.get("pharmacyId") || "") ? params.get("pharmacyId") : null;
  let lastResult = null, knownAreas = fallbackAreas, loadState = "idle";
  medicineInput.value = medicineQuery;

  function setAreas(areas, selected) {
    knownAreas = [...new Set([...fallbackAreas, ...(areas || [])].map(value => String(value || "").trim()).filter(Boolean))];
    areaSelect.replaceChildren(...knownAreas.map(area => {
      const option = document.createElement("option");
      option.value = area; option.textContent = label(area); return option;
    }));
    if (selectedPharmacyId) {
      const option = document.createElement("option"); option.value = ""; option.textContent = tr("allAreas"); areaSelect.prepend(option);
    }
    if (knownAreas.includes(selected)) areaSelect.value = selected;
    else if (selectedPharmacyId) areaSelect.value = "";
  }
  setAreas(fallbackAreas, String(params.get("area") || ""));

  function updateProgressLinks() {
    const query = new URLSearchParams({ medicine: medicineQuery, area: areaSelect.value });
    const links = [...document.querySelectorAll(".order-progress .order-step-number")];
    if (links[0]) links[0].href = `/Pharmacy/Search/Index?${query}`;
    if (links[1]) links[1].href = `/Pharmacy/Search/Results?${query}`;
    const order = cards.querySelector(".actions a.btn-primary");
    if (links[2] && order) links[2].href = order.href;
  }
  function renderEmpty(result) {
    const area = label(areaSelect.value) || tr("yourAreaLower");
    const alternatives = (result.alternativeAreas || []).filter(value => value !== areaSelect.value).slice(0, 4);
    const suggestion = alternatives.length ? tr("tryAreas", { areas: alternatives.map(label).join(", ") }) : tr("tryAnother");
    cards.innerHTML = `<div class="empty" role="status">${escapeHtml(tr("noMatches", { area }) + " " + suggestion)}</div>`;
  }
  function updateHeadings() {
    const area = label(areaSelect.value) || tr("yourAreaLower");
    document.getElementById("resultsHeading").textContent = medicineQuery ? tr("resultsWith", { medicine: medicineQuery }) : tr("availablePharmacies");
    document.getElementById("resultsDescription").textContent = tr("resultsArea", { area });
    document.getElementById("resultsTitle").textContent = tr("availableIn", { area });
  }
  function renderLoadState() {
    const keys = { idle: "enterMedicine", loading: "searchingStock", error: "resultsError" };
    const key = keys[loadState];
    if (!key) return;
    cards.innerHTML = `<div class="empty" role="${loadState === "error" ? "alert" : "status"}">${safe(key)}</div>`;
    document.getElementById("resultCount").textContent = loadState === "loading" ? tr("loading") : "";
  }
  function render(result) {
    const pharmacies = (Array.isArray(result.pharmacies) ? result.pharmacies : [])
      .filter(pharmacy => !selectedPharmacyId || String(pharmacy.id) === selectedPharmacyId);
    updateHeadings();
    document.getElementById("resultCount").textContent = tr(pharmacies.length === 1 ? "foundOne" : "foundMany", { count: pharmacies.length });
    if (!pharmacies.length) { renderEmpty(result); updateProgressLinks(); return; }
    cards.innerHTML = pharmacies.map(pharmacy => {
      const medicines = Array.isArray(pharmacy.medicines) ? pharmacy.medicines : [];
      const ids = (Array.isArray(pharmacy.matchedMedicineIds) ? pharmacy.matchedMedicineIds : medicines.map(item => item.id)).join(",");
      const details = medicines.map(item => `<div class="pharmacy-detail-medicine"><b>${escapeHtml(item.name)}</b><span>${escapeHtml(money(item.price))}</span><small>${safe("stockAvailable", { count: Number(item.quantity), date: item.expiresAt || tr("notProvided") })}</small></div>`).join("");
      const order = !medicineQuery ? `<span class="pharmacy-closed-note">${safe("enterMedicine")}</span>` : pharmacy.open === true && ids
        ? `<a class="btn btn-primary" href="/Pharmacy/Orders/Create?pharmacyId=${encodeURIComponent(pharmacy.id)}&medicineIds=${encodeURIComponent(ids)}">${safe("placePrice", { price: money(pharmacy.totalPrice) })}</a>`
        : `<span class="pharmacy-closed-note">${safe("orderingClosed")}</span>`;
      return `<article class="card"><div class="card-top"><div class="pharmacy-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="9"/></svg></div><div class="pharmacy-title"><h4>${escapeHtml(pharmacy.name)}</h4><div class="distance">${escapeHtml(pharmacy.address)}</div></div><span class="status ${pharmacy.open ? "open" : "closed"}">${safe(pharmacy.open ? "open" : "closed")}</span></div><div class="details"><div class="detail"><span>${escapeHtml(pharmacy.address)}</span></div><div class="detail"><span>${escapeHtml(pharmacy.phone || tr("contactPharmacy"))}</span></div><div class="detail"><span>${safe("requestedItems", { count: medicines.length, price: money(pharmacy.totalPrice) })}</span></div></div><div class="pharmacy-expanded-details" data-pharmacy-details="${escapeHtml(pharmacy.id)}" hidden>${details}</div><div class="actions"><button class="btn btn-outline" type="button" data-i18n-dynamic data-view-pharmacy="${escapeHtml(pharmacy.id)}">${safe("viewPharmacy")}</button>${order}</div></article>`;
    }).join("");
    if (selectedPharmacyId && /^\d+$/.test(selectedPharmacyId)) {
      const details = cards.querySelector(`[data-pharmacy-details="${CSS.escape(selectedPharmacyId)}"]`);
      const button = cards.querySelector(`[data-view-pharmacy="${CSS.escape(selectedPharmacyId)}"]`);
      if (details && button) { details.hidden = false; button.textContent = tr("hidePharmacy"); }
    }
    updateProgressLinks();
  }
  async function loadResults() {
    medicineQuery = medicineInput.value.trim();
    lastResult = null;
    updateHeadings();
    if (!medicineQuery && !selectedPharmacyId) {
      loadState = "idle"; renderLoadState(); return;
    }
    loadState = "loading"; renderLoadState();
    try {
      const query = new URLSearchParams({ area: selectedPharmacyId ? "" : areaSelect.value, medicines: medicineQuery });
      if (selectedPharmacyId) query.set("pharmacyId", selectedPharmacyId);
      const result = await window.CarePlusApi.request(`/api/pharmacy/search?${query}`);
      lastResult = result; loadState = "ready";
      setAreas(result.alternativeAreas, areaSelect.value); render(result);
    } catch {
      loadState = "error"; renderLoadState();
    }
  }
  if (selectedPharmacyId) medicineInput.required = false;
  searchForm.addEventListener("submit", event => {
    event.preventDefault(); if (!medicineInput.value.trim()) { medicineInput.focus(); return; }
    selectedPharmacyId = null; medicineInput.required = true;
    history.replaceState(null, "", `/Pharmacy/Search/Results?${new URLSearchParams({ medicine: medicineInput.value.trim(), area: areaSelect.value })}`);
    loadResults();
  });
  cards.addEventListener("click", event => {
    const button = event.target.closest("[data-view-pharmacy]"); if (!button) return;
    const details = cards.querySelector(`[data-pharmacy-details="${CSS.escape(button.dataset.viewPharmacy)}"]`);
    if (!details) return;
    details.hidden = !details.hidden; button.textContent = tr(details.hidden ? "viewPharmacy" : "hidePharmacy");
  });
  window.addEventListener("nabda:languagechanged", () => {
    const selected = areaSelect.value; setAreas(knownAreas, selected);
    updateHeadings();
    if (lastResult) render(lastResult); else renderLoadState();
  });
  loadResults();
})();
