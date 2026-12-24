(() => {
  const form = document.getElementById("bookingForm");
  const specialtySelect = document.getElementById("specialty");
  const areaSelect = document.getElementById("area");
  const doctorSelect = document.getElementById("doctor");
  const findButton = document.querySelector(".find-button");
  const preview = document.getElementById("doctor-profile-preview");
  const t = (key, options = {}) => window.NabdaI18n?.t(key, { ns: "appointments", ...options }) || key;
  let doctors = [];
  let selectedDoctor = null;
  const normalizeSearch = value => String(value || "").normalize("NFKC").toLowerCase().trim()
    .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/[\u064B-\u065F\u0670ـ]/g, "").replace(/\s+/g, " ");
  const specialtyAliases = new Map([
    ["طب عام", "general practitioner"], ["الطب العام", "general practitioner"], ["طب الاسرة", "general practitioner"],
    ["طب القلب", "cardiology"], ["امراض القلب", "cardiology"], ["القلب", "cardiology"],
    ["طب الاسنان", "dentistry"], ["الاسنان", "dentistry"],
    ["طب الاطفال", "pediatrics"], ["الاطفال", "pediatrics"],
    ["طب العظام", "orthopedics"], ["جراحة العظام", "orthopedics"], ["العظام", "orthopedics"],
    ["طب النساء", "gynecology"], ["امراض النساء", "gynecology"], ["النسائيه", "gynecology"],
    ["طب الجلدية", "dermatology"], ["الامراض الجلديه", "dermatology"], ["الجلديه", "dermatology"]
  ]);
  const normalizeSpecialty = value => {
    const normalized = normalizeSearch(window.NabdaI18n?.medicalSpecialty(value) || value);
    const alias = specialtyAliases.get(normalized);
    return (alias || normalized).replace(/^general medicine$/, "general practitioner");
  };

  function refreshDoctors() {
    [...specialtySelect.options].filter(option => option.value && !option.dataset.i18n)
      .forEach(option => { option.textContent = specialtyLabel(option.value); });
    const allDoctors = (window.CarePlusClinic?.listDoctors() || []).map(account => ({
      ...account,
      profile: { ...account.profile, name: account.profile.name || account.name, doctorId: account.doctorId }
    })).filter(account => account.profile.name);
    for (const account of allDoctors) {
      const name = account.profile.specialty || account.specialty;
      if (name && ![...specialtySelect.options].some(option => option.value === name)) specialtySelect.add(new Option(specialtyLabel(name), name));
    }
    const specialty = specialtySelect.value.trim().toLowerCase();
    doctors = specialty ? allDoctors.filter(account => normalizeSpecialty(account.profile.specialty || account.specialty) === normalizeSpecialty(specialty)) : allDoctors;
    doctorSelect.replaceChildren(new Option(doctors.length ? t("chooseDoctor") : specialty ? t("chooseDoctorUnavailable") : t("noDoctorProfile"), ""));
    doctors.forEach(account => { const option = new Option(`${account.profile.name} — ${specialtyLabel(account.profile.specialty || account.specialty || t("doctorNotSelected"))}`, account.doctorId); option.dir = "auto"; doctorSelect.add(option); });
    doctorSelect.disabled = !doctors.length;
    if (!doctors.some(account => String(account.doctorId) === doctorSelect.value)) doctorSelect.value = "";
    renderDoctorPreview();
  }

  function specialtyLabel(value) {
    if (window.NabdaI18n?.medicalSpecialty) return window.NabdaI18n.medicalSpecialty(value);
    const keys = { "general medicine": "generalMedicine", "general practitioner": "generalMedicine", cardiology: "cardiology", dentistry: "dentistry", pediatrics: "pediatrics", orthopedics: "orthopedics", gynecology: "gynecology", dermatology: "dermatology" };
    const normalized = normalizeSpecialty(value);
    const key = keys[normalized];
    return key ? t(key) : value;
  }

  function renderDoctorPreview() {
    selectedDoctor = doctors.find(account => String(account.doctorId) === doctorSelect.value) || null;
    preview.replaceChildren();
    preview.hidden = !selectedDoctor;
    if (!selectedDoctor) return;
    const profile = selectedDoctor.profile;
    const heading = document.createElement("strong");
    heading.textContent = profile.name;
    heading.dir = "auto";
    const details = [specialtyLabel(profile.specialty || selectedDoctor.specialty), profile.qualifications,
      profile.experience ? t("experienceYears", { count: profile.experience }) : "", profile.workplace,
      profile.fee ? t("consultationFee", { fee: window.NabdaI18n?.formatCurrency(profile.fee) || `${profile.fee} JOD` }) : t("consultationFeeNotSet")].filter(Boolean);
    const copy = document.createElement("p");
    copy.textContent = details.join(" · ");
    copy.dir = "auto";
    preview.append(heading, copy);
    const specialty = profile.specialty || selectedDoctor.specialty;
    if (specialty && ![...specialtySelect.options].some(option => option.value === specialty)) specialtySelect.add(new Option(specialtyLabel(specialty), specialty));
    if (specialty) specialtySelect.value = specialty;
  }

  document.querySelectorAll(".specialty").forEach(card => card.addEventListener("click", function () {
    specialtySelect.value = this.dataset.specialty;
    document.querySelectorAll(".specialty").forEach(item => item.classList.toggle("selected", item === this));
    refreshDoctors();
  }));
  specialtySelect.addEventListener("change", refreshDoctors);
  doctorSelect.addEventListener("change", renderDoctorPreview);
  window.CarePlusClinic?.subscribe(refreshDoctors);
  window.addEventListener("nabda:languagechanged", refreshDoctors);
  const requestedSpecialty = new URLSearchParams(window.location.search).get("specialty");
  if (requestedSpecialty) {
    const match = [...specialtySelect.options].find(option =>
      option.value && normalizeSpecialty(option.value) === normalizeSpecialty(requestedSpecialty));
    if (match) {
      specialtySelect.value = match.value;
      document.querySelectorAll(".specialty").forEach(card =>
        card.classList.toggle("selected", normalizeSpecialty(card.dataset.specialty) === normalizeSpecialty(match.value)));
    }
  }
  refreshDoctors();

  findButton.addEventListener("click", event => {
    event.preventDefault();
    const area = areaSelect.value;
    const specialty = specialtySelect.value;
    const doctor = selectedDoctor?.profile.name || "";
    const profile = selectedDoctor?.profile;
    if (!area || !specialty || !doctor) { alert(t("selectFieldsAlert")); return; }
    if (!selectedDoctor) { alert(t("doctorUnavailableAlert")); refreshDoctors(); return; }
    if (profile.specialty && normalizeSpecialty(specialty) !== normalizeSpecialty(profile.specialty)) { alert(t("specialtyMismatchAlert")); specialtySelect.value = profile.specialty; return; }
    if (!Number(profile.fee)) { alert(t("feeMissingAlert")); return; }
    const params = new URLSearchParams({ area, specialty, doctor, doctorId: selectedDoctor.doctorId });
    if (profile.photo) params.set("image", profile.photo);
    // Keep the selected provider details as a same-tab fallback if the browser
    // or a hosting rewrite drops query parameters during the route transition.
    try { sessionStorage.setItem("nabda:selectedAppointmentDoctor", JSON.stringify({ area, specialty, doctor, doctorId: selectedDoctor.doctorId, image: profile.photo || "" })); } catch { /* URL remains the primary source. */ }
    window.location.href = "/Patient/Appointments/Time?" + params.toString();
  });
})();
