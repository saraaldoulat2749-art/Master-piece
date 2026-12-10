(() => {
  const params = new URLSearchParams(location.search);
  const appointmentId = params.get("appointmentId") || "";
  const fallback = Object.fromEntries(["doctor", "specialty", "area", "date", "time", "image"].map(key => [key, params.get(key) || ""]));
  const money = value => `JOD ${Number(value || 0).toFixed(2)}`;

  async function loadServerRecord() {
    if (!appointmentId || !/^\d+$/.test(appointmentId)) return null;
    try { const response = await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}`, { credentials: "same-origin" }); if (!response.ok) return null; const body = await response.json(); return body.record || null; } catch { return null; }
  }
  function render(serverRow) {
    const row = appointmentId && window.CarePlusData?.get("appointments", appointmentId);
    const actual = serverRow || row;
    const value = (key, fallbackValue = "Not specified") => actual?.[key] || fallback[key] || fallbackValue;
    document.getElementById("doctorName").textContent = value("doctor", "Doctor not selected");
    document.getElementById("doctorSpecialty").textContent = value("specialty", "Specialty not selected");
    document.getElementById("doctorArea").textContent = value("area", "Area not selected");
    document.getElementById("appointmentDate").textContent = value("date");
    document.getElementById("appointmentTime").textContent = value("time");
    document.getElementById("appointmentLocation").textContent = value("area");
    document.getElementById("bookingStatus").textContent = actual?.status || "Appointment record unavailable";
    document.getElementById("appointmentId").textContent = actual?.id || "Not available";
    document.getElementById("consultationFee").textContent = actual ? money(actual.consultationFee) : "Not available";
    document.getElementById("depositRequired").textContent = actual ? money(actual.depositAmount) : "Not available";
    document.getElementById("depositPaid").textContent = actual ? money(actual.depositPaid) : "Not available";
    document.getElementById("remainingBalance").textContent = actual ? money(actual.remainingBalance ?? (Number(actual.consultationFee||0)-Number(actual.depositAmount||0))) : "Not available";
    document.getElementById("paymentStatus").textContent = actual?.paymentStatus || "Not available";
    const image = document.getElementById("doctorImage");
    image.src = fallback.image || "https://placehold.co/200x200/e8f8f7/087f86?text=Doctor";
    image.onerror = () => { image.onerror = null; image.src = "https://placehold.co/200x200/e8f8f7/087f86?text=Doctor"; };
  }
  window.CarePlusData?.subscribe(() => render());
  render();
  loadServerRecord().then(record => { if (record) render(record); });
})();
