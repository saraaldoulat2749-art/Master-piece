window.CarePlusOnReady(async () => {
  const t = (key, options) => window.NabdaI18n?.t(key, { ns: "care", ...options }) || key;
  const money = value => new Intl.NumberFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", {
    style: "currency", currency: "JOD", currencyDisplay: "code", minimumFractionDigits: 2
  }).format(Number(value) || 0);
  const status = document.getElementById("selection-status");
  const results = document.getElementById("nurse-results");
  const summary = document.getElementById("request-summary");
  const confirm = document.getElementById("confirm-care");
  const count = document.getElementById("nurse-count");
  let selected, draft, nurses = [], statusKey = "", statusOptions = {};
  const sort = document.getElementById("nurse-sort");
  const updateSelection = () => {
    results.querySelectorAll("[data-nurse-id]").forEach(button => {
      const active = button.dataset.nurseId === selected?.nurseId;
      button.setAttribute("aria-pressed", String(active));
      button.closest(".nurse-picker-card").classList.toggle("is-selected", active);
    });
  };

  const renderStatus = () => { if (statusKey) status.textContent = t(statusKey, statusOptions); };
  const setStatus = (key, options = {}) => { statusKey = key; statusOptions = options; renderStatus(); };
  const renderSummary = () => {
    if (!selected || !draft) return;
    summary.hidden = false;
    summary.querySelector("p").textContent = [
      t(draft.service === "Home care" ? "homeCare" : "hospitalCompanion"),
      selected.name, draft.date, draft.time, t("hoursLabel", { count: draft.duration }),
      draft.address || draft.pickupAddress, money(selected.totalPrice)
    ].join(" · ");
  };
  const renderCards = () => {
    results.replaceChildren();
    for (const nurse of window.CarePlusNurseSort.sort(nurses, sort.value, document.documentElement.lang)) {
      const card = document.createElement("article");
      card.className = "nurse-picker-card";
      const details = document.createElement("div");
      const name = document.createElement("h2");
      const meta = document.createElement("p");
      const button = document.createElement("button");
      name.textContent = nurse.name;
      name.dir = "auto";
      meta.textContent = [
        nurse.specialty ? (window.NabdaI18n?.medicalSpecialty(nurse.specialty) || nurse.specialty) : t("specializationMissing"),
        nurse.experience ? t("yearsExperience", { count: nurse.experience }) : t("experienceMissing"),
        draft.date + " " + draft.time,
        t("totalForHours", { amount: money(nurse.totalPrice), hours: draft.duration })
      ].join(" · ");
      button.type = "button";
      button.dataset.nurseId = nurse.nurseId;
      button.textContent = t("selectNurse");
      button.className = "button button-primary";
      button.onclick = () => {
        selected = nurse;
        updateSelection();
        confirm.disabled = false;
        confirm.textContent = t("confirmCareRequest");
        renderSummary();
        summary.scrollIntoView({ block: "center" });
      };
      details.append(name, meta, button);
      card.append(details);
      results.append(card);
    }
    updateSelection();
  };
  const renderLanguage = () => {
    renderStatus();
    if (draft) {
      count.textContent = t("nursesAvailable", { count: nurses.length, city: draft.city ? " · " + draft.city : "" });
      if (statusKey !== "requestSentToNurse") {
        renderCards();
        renderSummary();
        if (selected) confirm.textContent = t("confirmCareRequest");
      }
    }
  };
  document.getElementById("cancel-selection").onclick = () => location.assign(document.querySelector("a").href);
  sort.addEventListener("change", renderCards);
  window.addEventListener("nabda:languagechanged", renderLanguage);
  try {
    const state = await window.CarePlusApi.request("/api/user/state");
    draft = JSON.parse(state.careplusCareSelection || "null");
    if (!draft) { setStatus("completeRequestBeforeNurse"); return; }
    document.querySelector("a").href = draft.service === "Home care" ? "/CareRequests/HomeCare" : "/CareRequests/HospitalCompanion";
    const data = await window.CarePlusApi.request("/api/care-requests/available-nurses?" + new URLSearchParams({
      date: draft.date, time: draft.time, duration: draft.duration, service: draft.service
    }));
    nurses = data.nurses;
    setStatus(nurses.length ? "chooseAvailableNurse" : "noNursesForAppointment");
    renderLanguage();
    document.querySelector("a").search = "?edit=1";
  } catch {
    setStatus("nurseListLoadFailed");
  }
  confirm.onclick = async () => {
    if (!selected) return;
    confirm.disabled = true;
    try {
      const data = { ...draft, elderlyName: draft.elderlyName || draft.customerName,
        address: draft.address || draft.pickupAddress, assignedNurseId: selected.nurseId };
      const response = await window.CarePlusApi.request("/api/user/records/careRequests", { method: "POST", body: data });
      setStatus("requestSentToNurse", { id: response.record.id, name: selected.name });
      summary.hidden = true;
      results.replaceChildren();
      nurses = [];
      await window.CarePlusApi.request("/api/user/state", { method: "POST", body: { key: "careplusCareSelection", value: null } });
    } catch {
      setStatus("careRequestSaveFailed");
      confirm.disabled = false;
    }
  };
});
