(() => {
  const params = new URLSearchParams(location.search);
  const medicineInput = document.getElementById("medicine");
  const areaSelect = document.getElementById("area");
  const searchForm = document.getElementById("resultsSearchForm");
  const cards = document.getElementById("pharmacyCards");
  const fallbackAreas = ["Amman", "Zarqa", "Irbid", "Salt", "Aqaba"];
  let medicineQuery = String(params.get("medicine") || "").trim();

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  const money = value => `JOD ${Number(value || 0).toFixed(2)}`;
  medicineInput.value = medicineQuery;
  setAreas(fallbackAreas, String(params.get("area") || ""));

  function setAreas(areas, selected) {
    const values = [...new Set([...fallbackAreas, ...(areas || [])].map(value => String(value || "").trim()).filter(Boolean))];
    areaSelect.replaceChildren(...values.map(area => {
      const option = document.createElement("option"); option.value = area; option.textContent = area; return option;
    }));
    if (values.includes(selected)) areaSelect.value = selected;
  }
  function updateProgressLinks() {
    const query = new URLSearchParams({ medicine: medicineQuery, area: areaSelect.value });
    const links = [...document.querySelectorAll(".order-progress .order-step-number")];
    if (links[0]) links[0].href = `index.html?${query}`;
    if (links[1]) links[1].href = `results.html?${query}`;
    const order = cards.querySelector(".actions a.btn-primary"); if (links[2] && order) links[2].href = order.href;
  }
  function renderEmpty(result) {
    const area = areaSelect.value || "your area";
    const alternatives = (result.alternativeAreas || []).filter(value => value !== area).slice(0, 4);
    const suggestion = alternatives.length ? ` Try ${alternatives.map(escapeHtml).join(", ")}.` : " Try another area or medicine name.";
    cards.innerHTML = `<div class="empty" role="status">No pharmacy currently has all requested medicines in stock in ${escapeHtml(area)}.${suggestion}</div>`;
  }
  function render(result) {
    const pharmacies = Array.isArray(result.pharmacies) ? result.pharmacies : [];
    const area = areaSelect.value || "your area";
    document.getElementById("resultsHeading").textContent = medicineQuery ? `Pharmacies with ${medicineQuery}` : "Available pharmacies";
    document.getElementById("resultsDescription").textContent = `Current stock results in ${area}; availability and prices are read from the pharmacy inventory.`;
    document.getElementById("resultsTitle").textContent = `Available pharmacies in ${area}`;
    document.getElementById("resultCount").textContent = `${pharmacies.length} ${pharmacies.length === 1 ? "pharmacy" : "pharmacies"} found`;
    if (!pharmacies.length) { renderEmpty(result); updateProgressLinks(); return; }
    cards.innerHTML = pharmacies.map(pharmacy => {
      const medicines = Array.isArray(pharmacy.medicines) ? pharmacy.medicines : [];
      const ids = medicines.map(item => item.id).join(",");
      const details = medicines.map(item => `<div class="pharmacy-detail-medicine"><b>${escapeHtml(item.name)}</b><span>${money(item.price)}</span><small>${Number(item.quantity)} available · Expires ${escapeHtml(item.expiresAt || "not listed")}</small></div>`).join("");
      const order = pharmacy.open === true && medicines.length
        ? `<a class="btn btn-primary" href="order.html?pharmacyId=${encodeURIComponent(pharmacy.id)}&medicineIds=${encodeURIComponent(ids)}">Place order · ${money(pharmacy.totalPrice)}</a>`
        : '<span class="pharmacy-closed-note">Ordering unavailable while closed</span>';
      return `<article class="card"><div class="card-top"><div class="pharmacy-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="9"/></svg></div><div class="pharmacy-title"><h4>${escapeHtml(pharmacy.name)}</h4><div class="distance">${escapeHtml(pharmacy.address)}</div></div><span class="status ${pharmacy.open ? "open" : "closed"}">${pharmacy.open ? "Open Now" : "Closed"}</span></div><div class="details"><div class="detail"><span>${escapeHtml(pharmacy.address)}</span></div><div class="detail"><span>${escapeHtml(pharmacy.phone || "Contact pharmacy")}</span></div><div class="detail"><span>${medicines.length} medicine(s) in stock · Total ${money(pharmacy.totalPrice)}</span></div></div><div class="pharmacy-expanded-details" data-pharmacy-details="${escapeHtml(pharmacy.id)}" hidden>${details}</div><div class="actions"><button class="btn btn-outline" type="button" data-view-pharmacy="${escapeHtml(pharmacy.id)}">View Pharmacy</button>${order}</div></article>`;
    }).join("");
    updateProgressLinks();
  }
  async function loadResults() {
    medicineQuery = medicineInput.value.trim();
    if (!medicineQuery) { cards.innerHTML = '<div class="empty" role="status">Enter a medicine name to view pharmacy results.</div>'; document.getElementById("resultCount").textContent = ""; return; }
    cards.innerHTML = '<div class="empty" role="status">Searching current pharmacy stock…</div>'; document.getElementById("resultCount").textContent = "Loading…";
    try {
      const query = new URLSearchParams({ area: areaSelect.value, medicines: medicineQuery });
      const result = await window.CarePlusApi.request(`/api/pharmacy/search?${query}`);
      setAreas(result.alternativeAreas, areaSelect.value); render(result);
    } catch (error) {
      cards.innerHTML = `<div class="empty" role="alert">${escapeHtml(error.message || "Unable to retrieve pharmacy results. Please try again.")}</div>`;
      document.getElementById("resultCount").textContent = "";
    }
  }
  searchForm.addEventListener("submit", event => { event.preventDefault(); if (!medicineInput.value.trim()) { medicineInput.focus(); return; } history.replaceState(null, "", `results.html?${new URLSearchParams({ medicine: medicineInput.value.trim(), area: areaSelect.value })}`); loadResults(); });
  cards.addEventListener("click", event => { const button = event.target.closest("[data-view-pharmacy]"); if (!button) return; const details = cards.querySelector(`[data-pharmacy-details="${CSS.escape(button.dataset.viewPharmacy)}"]`); if (!details) return; details.hidden = !details.hidden; button.textContent = details.hidden ? "View Pharmacy" : "Hide Pharmacy"; });
  loadResults();
})();
