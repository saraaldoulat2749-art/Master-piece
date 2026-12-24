window.CarePlusOnReady(() => {
  const params = new URLSearchParams(window.location.search);
  const values = Object.fromEntries(["area", "specialty", "doctor", "doctorId", "image", "date", "time"].map(key => [key, params.get(key) || ""]));
  const errorMessage = document.getElementById("errorMessage");
  const confirmButton = document.getElementById("confirmButton");
  const resolvedDoctor = window.CarePlusClinic?.resolveDoctor(values.doctor, values.doctorId);
  const profile = resolvedDoctor?.profile || {};
  const t = (key, options = {}) => window.NabdaI18n?.t(key, { ns: "appointments", ...options }) || key;
  values.doctor = profile.name || values.doctor;
  values.specialty = profile.specialty || values.specialty;
  values.image = profile.photo || values.image;
  const fee = Number(profile.fee);
  const validFee = Number.isFinite(fee) && fee > 0;
  let depositPercent = null;
  const money = amount => window.NabdaI18n?.formatCurrency(amount) || `JOD ${Number(amount || 0).toFixed(2)}`;
  const specialtyKeys = { "general medicine": "generalMedicine", "general practitioner": "generalMedicine", cardiology: "cardiology", dentistry: "dentistry", pediatrics: "pediatrics", orthopedics: "orthopedics", gynecology: "gynecology", dermatology: "dermatology" };
  const areaKeys = { amman: "amman", zarqa: "zarqa", irbid: "irbid", aqaba: "aqaba", salt: "salt" };
  const displayMapped = (value, map) => map === specialtyKeys && window.NabdaI18n?.medicalSpecialty
    ? window.NabdaI18n.medicalSpecialty(value)
    : map[String(value || "").trim().toLowerCase()] ? t(map[String(value).trim().toLowerCase()]) : value;

  const locale = () => window.i18next?.language?.startsWith("ar") ? "ar-JO-u-nu-latn" : "en-JO";
  const setDynamicText = (id, value) => {
    const element = document.getElementById(id);
    element.textContent = value;
    element.dataset.i18nDynamic = "true";
  };
  const timeLabel = value => {
    const match = String(value || "").match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!match) return value || t("review.timeMissing");
    let hour = Number(match[1]) % 12;
    if (match[3].toUpperCase() === "PM") hour += 12;
    return new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, hour, Number(match[2]))));
  };
  const date = values.date ? new Date(`${values.date}T12:00:00`) : null;
  const renderLocalizedSummary = () => {
    setDynamicText("doctorName", values.doctor || t("doctorNotSelected"));
    setDynamicText("doctorSpecialty", values.specialty ? displayMapped(values.specialty, specialtyKeys) : t("specialtyNotSelected"));
    setDynamicText("doctorArea", values.area ? displayMapped(values.area, areaKeys) : t("areaNotSelected"));
    setDynamicText("appointmentTime", timeLabel(values.time));
    setDynamicText("appointmentDate", date && !Number.isNaN(+date)
      ? new Intl.DateTimeFormat(locale(), { weekday: "short", year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Amman" }).format(date) : t("review.dateMissing"));
    setDynamicText("consultationFee", validFee ? money(fee) : t("review.notSet"));
  };
  const renderPaymentSummary = () => {
    const requiredDeposit = document.getElementById("requiredDeposit");
    const remainingBalance = document.getElementById("remainingBalance");
    const percentLabel = document.getElementById("depositPercent");
    if (percentLabel && Number.isFinite(depositPercent)) setDynamicText("depositPercent", new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(depositPercent));
    if (!Number.isFinite(depositPercent)) {
      setDynamicText("requiredDeposit", t("review.notAvailable"));
      setDynamicText("remainingBalance", t("review.notAvailable"));
      return;
    }
    const deposit = validFee ? Number((fee * depositPercent / 100).toFixed(2)) : 0;
    setDynamicText("requiredDeposit", validFee ? money(deposit) : t("review.notAvailable"));
    setDynamicText("remainingBalance", validFee ? money(Number((fee - deposit).toFixed(2))) : t("review.notAvailable"));
  };
  renderLocalizedSummary();
  window.addEventListener("nabda:languagechanged", () => { renderLocalizedSummary(); renderPaymentSummary(); });
  const doctorImage = document.getElementById("doctorImage");
  doctorImage.src = values.image || "https://placehold.co/160x160/e1f3f3/168f9b?text=Doctor";
  doctorImage.onerror = () => { doctorImage.onerror = null; doctorImage.src = "https://placehold.co/160x160/e1f3f3/168f9b?text=Doctor"; };
  setDynamicText("requiredDeposit", window.NabdaI18n?.t("status.loading", { ns: "common" }) || "Loading…");
  setDynamicText("remainingBalance", window.NabdaI18n?.t("status.loading", { ns: "common" }) || "Loading…");

  fetch("/api/appointments/deposit-settings", { credentials: "same-origin" }).then(r => r.ok ? r.json() : null).then(settings => {
    if (Number.isFinite(Number(settings?.depositPercent))) depositPercent = Number(settings.depositPercent);
    renderPaymentSummary();
  }).catch(renderPaymentSummary);

  function showError(message) { errorMessage.textContent = message; errorMessage.style.display = "block"; }
  function normalizedSlot(value) {
    const match = String(value || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!match) return "";
    let hour = Number(match[1]);
    if (match[3]) { hour %= 12; if (match[3].toUpperCase() === "PM") hour += 12; }
    return `${String(hour).padStart(2, "0")}:${match[2]}`;
  }
  confirmButton.addEventListener("click", async event => {
    event.preventDefault();
    errorMessage.textContent = "";
    errorMessage.style.display = "none";
    const patientName = document.getElementById("patientName").value.trim();
    const patientPhone = document.getElementById("patientPhone").value.trim();
    const patientEmail = document.getElementById("patientEmail").value.trim();
    if (!values.doctor || !values.specialty || !values.area || !values.date || !values.time) return showError(t("review.missingDetails"));
    if (!patientName) return showError(t("review.enterName"));
    if (!/^07\d{8}$/.test(patientPhone)) return showError(t("review.validPhone"));
    if (!validFee) return showError(t("review.feeMissing"));
    if (confirmButton.dataset.submitting === "true") return;
    confirmButton.dataset.submitting = "true";
    try {
    const currentSlots = await window.CarePlusClinic?.availableSlots({ doctor: values.doctor, doctorId: values.doctorId, date: values.date });
    if (!Array.isArray(currentSlots) || !currentSlots.includes(normalizedSlot(values.time))) return showError(t("review.slotUnavailable"));

    const users = window.CarePlusData?.list("users") || [];
    const identity = window.CarePlusPageState.session.getItem("careplusDemoIdentity") || window.CarePlusPageState.values.getItem("careplusDemoIdentity") || "";
    const bookingUser = users.find(user =>
      (identity && user.email?.toLowerCase() === identity.toLowerCase()) ||
      (identity && user.phone === identity)
    );
    const matchedUser = users.find(user =>
      (patientEmail && user.email?.toLowerCase() === patientEmail.toLowerCase()) ||
      (patientPhone && user.phone === patientPhone)
    );
    const patientUser = matchedUser || window.CarePlusData?.upsertDemoUser(patientEmail || patientPhone);
    const idempotencyKey = [patientUser?.id || patientPhone, values.doctorId, values.date, values.time].join("|");
    const result = ((await window.CarePlusClinic?.createBooking({
      patient: patientName, phone: patientPhone, email: patientEmail, userId: patientUser?.id || "",
      bookingUserId: bookingUser?.id || patientUser?.id || "",
      doctor: values.doctor, doctorId: values.doctorId, specialty: values.specialty,
      area: values.area, date: values.date, time: values.time, idempotencyKey
    })));
    if (!result?.ok) {
      const reason = String(result?.error || "");
      return showError(/no longer available|choose a time within|doctor is on leave/i.test(reason) ? t("review.slotUnavailable") : reason || t("review.saveFailed"));
    }

    // Carry the confirmed booking values to the receipt page as a resilient display
    // fallback while it loads the authoritative record from the server.
    const saved = result.appointment;
    const requestParams = new URLSearchParams({
      appointmentId: saved.id,
      doctor: saved.doctor || values.doctor,
      specialty: saved.specialty || values.specialty,
      area: saved.area || values.area,
      date: saved.date || values.date,
      time: saved.time || values.time,
      status: saved.status || "Requested",
      consultationFee: saved.consultationFee ?? fee,
      depositAmount: saved.depositAmount ?? ""
    });
    window.location.href = `/Patient/Appointments/Success?${requestParams.toString()}`;
    } finally {
      delete confirmButton.dataset.submitting;
    }
  });
});
