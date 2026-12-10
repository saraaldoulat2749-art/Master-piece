window.CarePlusOnReady(() => {
  const params = new URLSearchParams(window.location.search);
  const values = Object.fromEntries(["area", "specialty", "doctor", "doctorId", "image", "date", "time"].map(key => [key, params.get(key) || ""]));
  const errorMessage = document.getElementById("errorMessage");
  const confirmButton = document.getElementById("confirmButton");
  const resolvedDoctor = window.CarePlusClinic?.resolveDoctor(values.doctor, values.doctorId);
  const profile = resolvedDoctor?.profile || {};
  values.doctor = profile.name || values.doctor;
  values.specialty = profile.specialty || values.specialty;
  values.image = profile.photo || values.image;
  const fee = Number(profile.fee);
  const validFee = Number.isFinite(fee) && fee > 0;
  let depositPercent = null;
  const money = amount => `JOD ${Number(amount || 0).toFixed(2)}`;

  document.getElementById("doctorName").textContent = values.doctor || "Doctor not selected";
  document.getElementById("doctorSpecialty").textContent = values.specialty || "Specialty not selected";
  document.getElementById("doctorArea").textContent = values.area || "Area not selected";
  document.getElementById("appointmentTime").textContent = values.time || "Time not selected";
  const date = values.date ? new Date(`${values.date}T12:00:00`) : null;
  document.getElementById("appointmentDate").textContent = date && !Number.isNaN(+date)
    ? date.toLocaleDateString("en-US", { weekday: "short", year: "numeric", month: "short", day: "numeric" }) : "Date not selected";
  const doctorImage = document.getElementById("doctorImage");
  doctorImage.src = values.image || "https://placehold.co/160x160/e1f3f3/168f9b?text=Doctor";
  doctorImage.onerror = () => { doctorImage.onerror = null; doctorImage.src = "https://placehold.co/160x160/e1f3f3/168f9b?text=Doctor"; };
  document.getElementById("consultationFee").textContent = validFee ? money(fee) : "Not set";
  const percentLabel = document.getElementById("depositPercent");
  document.getElementById("requiredDeposit").textContent = "Loading…";
  document.getElementById("remainingBalance").textContent = "Loading…";

  fetch("/api/appointments/deposit-settings", { credentials: "same-origin" }).then(r => r.ok ? r.json() : null).then(settings => {
    if (Number.isFinite(Number(settings?.depositPercent))) { depositPercent = Number(settings.depositPercent); const amount = validFee ? Number((fee * depositPercent / 100).toFixed(2)) : 0; document.getElementById("requiredDeposit").textContent = validFee ? money(amount) : "Not available"; document.getElementById("remainingBalance").textContent = validFee ? money(Number((fee - amount).toFixed(2))) : "Not available"; if (percentLabel) percentLabel.textContent = depositPercent; }
    else { document.getElementById("requiredDeposit").textContent = "Not available"; document.getElementById("remainingBalance").textContent = "Not available"; }
  }).catch(() => { document.getElementById("requiredDeposit").textContent = "Not available"; document.getElementById("remainingBalance").textContent = "Not available"; });

  function showError(message) { errorMessage.textContent = message; errorMessage.style.display = "block"; }
  confirmButton.addEventListener("click", async event => {
    event.preventDefault();
    errorMessage.textContent = "";
    errorMessage.style.display = "none";
    const patientName = document.getElementById("patientName").value.trim();
    const patientPhone = document.getElementById("patientPhone").value.trim();
    const patientEmail = document.getElementById("patientEmail").value.trim();
    if (!values.doctor || !values.specialty || !values.area || !values.date || !values.time) return showError("Appointment details are missing. Please return and complete your booking.");
    if (!patientName) return showError("Please enter your full name.");
    if (!/^07\d{8}$/.test(patientPhone)) return showError("Enter a valid 10-digit phone number starting with 07.");
    if (!validFee) return showError("This doctor has not set a consultation fee. Please choose another doctor or try later.");
    if (!window.CarePlusClinic?.isAvailable({ doctor: values.doctor, doctorId: values.doctorId, date: values.date, time: values.time })) return showError("This time is no longer available. Please return to the schedule and select another time.");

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
    if (!result?.ok) return showError(result?.error || "Could not save this booking. Please try again.");

    const requestParams = new URLSearchParams({ appointmentId: result.appointment.id });
    window.location.href = `../Success/index.html?${requestParams.toString()}`;
  });
});
