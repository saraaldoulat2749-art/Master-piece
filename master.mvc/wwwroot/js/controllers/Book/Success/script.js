(() => {
  const params = new URLSearchParams(location.search);
  const appointmentId = params.get("appointmentId") || "";
  const fallback = Object.fromEntries(["doctor", "specialty", "area", "date", "time", "image", "status", "consultationFee", "depositAmount"].map(key => [key, params.get(key) || ""]));
  const t = (key, options = {}) => window.NabdaI18n?.t(key, { ns: "appointments", ...options }) || key;
  const locale = () => window.i18next?.language?.startsWith("ar") ? "ar-JO-u-nu-latn" : "en-JO";
  const money = value => window.NabdaI18n?.formatCurrency(value) || `JOD ${Number(value || 0).toFixed(2)}`;
  const dateLabel = value => {
    const date = value ? new Date(`${value}T12:00:00`) : null;
    return date && !Number.isNaN(+date) ? new Intl.DateTimeFormat(locale(), { weekday: "short", year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Amman" }).format(date) : t("success.notSpecified");
  };
  const timeLabel = value => {
    const match = String(value || "").match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!match) return value || t("success.notSpecified");
    let hour = Number(match[1]) % 12;
    if (match[3].toUpperCase() === "PM") hour += 12;
    return new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, hour, Number(match[2]))));
  };
  const statusKeys = { pending: "status.pending", accepted: "status.accepted", confirmed: "status.confirmed", completed: "status.completed", cancelled: "status.cancelled", canceled: "status.cancelled" };
  const setDynamicText = (id, value) => {
    const element = document.getElementById(id);
    if (!element) return;
    element.textContent = value;
    element.dataset.i18nDynamic = "true";
  };

  async function loadServerRecord() {
    if (!appointmentId || !/^\d+$/.test(appointmentId)) return null;
    try { const response = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}`, { credentials: "same-origin" }); if (!response.ok) return null; const body = await response.json(); return body.record || null; } catch { return null; }
  }
  function render(serverRow) {
    const row = appointmentId && window.CarePlusData?.get("appointments", appointmentId);
    const actual = serverRow || row;
    const value = (key, fallbackValue = t("success.notSpecified")) => (actual?.[key] ?? fallback[key]) || fallbackValue;
    const amount = key => {
      const raw = actual?.[key] ?? fallback[key];
      if (raw === undefined || raw === null || raw === "") return null;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    };
    setDynamicText("doctorName", value("doctor", t("success.doctorNameFallback")));
    document.getElementById("doctorName").dir = "auto";
    const specialty = value("specialty", "");
    setDynamicText("doctorSpecialty", specialty ? (window.NabdaI18n?.medicalSpecialty(specialty) || specialty) : t("review.doctorSpecialty"));
    document.getElementById("doctorSpecialty").dir = "auto";
    setDynamicText("doctorArea", value("area", t("success.clinicLocationFallback")));
    setDynamicText("appointmentDate", dateLabel(value("date", "")));
    setDynamicText("appointmentTime", timeLabel(value("time", "")));
    setDynamicText("appointmentLocation", value("area", t("success.clinicLocationFallback")));
    const status = String(actual?.status || fallback.status || "Requested").trim().toLowerCase();
    const statusKey = statusKeys[status];
    const displayedStatus = status === "requested"
      ? t("success.awaitingAcceptance")
      : statusKey ? window.NabdaI18n?.t(statusKey, { ns: "common" }) || actual?.status : actual?.status || t("success.awaitingAcceptance");
    setDynamicText("bookingStatus", displayedStatus);
    setDynamicText("appointmentId", actual?.id || appointmentId || t("review.notAvailable"));
    const fee = amount("consultationFee");
    const deposit = amount("depositAmount");
    const paid = amount("depositPaid") ?? 0;
    const remaining = amount("remainingBalance") ?? (fee !== null && deposit !== null ? Math.max(0, fee - deposit) : null);
    setDynamicText("consultationFee", fee === null ? t("review.notAvailable") : money(fee));
    setDynamicText("depositRequired", deposit === null ? t("review.notAvailable") : money(deposit));
    setDynamicText("depositPaid", money(paid));
    setDynamicText("remainingBalance", remaining === null ? t("review.notAvailable") : money(remaining));
    const depositPaid = deposit !== null && paid >= deposit && deposit > 0;
    if (depositPaid) {
      setDynamicText("bookingTitle", t("success.paidTitle"));
      const steps = document.querySelectorAll(".booking-progress .progress-step");
      if (steps[3]) { steps[3].classList.remove("active"); steps[3].classList.add("completed"); steps[3].querySelector("span").textContent = "✓"; }
      if (steps[4]) { steps[4].classList.add("completed"); steps[4].querySelector("span").textContent = "✓"; steps[4].querySelector("strong").textContent = t("success.depositPaid"); }
    } else {
      setDynamicText("bookingTitle", t("success.submitted"));
    }
    const image = document.getElementById("doctorImage");
    image.src = fallback.image || "https://placehold.co/200x200/e8f8f7/087f86?text=Doctor";
    image.onerror = () => { image.onerror = null; image.src = "https://placehold.co/200x200/e8f8f7/087f86?text=Doctor"; };
  }
  window.CarePlusData?.subscribe(() => render());
  window.addEventListener("nabda:languagechanged", () => render());
  render();
  loadServerRecord().then(record => { if (record) render(record); });
})();
