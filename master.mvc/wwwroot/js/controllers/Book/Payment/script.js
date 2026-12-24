(() => {
  const t = (key, options = {}) => window.NabdaI18n?.t(key, { ns: "appointments", ...options }) || key;
  const params = new URLSearchParams(location.search);
  const appointmentId = params.get("appointmentId") || "";
  const money = value => window.NabdaI18n?.formatCurrency(value) || `JOD ${Number(value || 0).toFixed(2)}`;
  const button = document.getElementById("paypalCheckoutButton");
  const viewLink = document.getElementById("viewAppointment");
  const appointment = () => appointmentId && window.CarePlusData?.get("appointments", appointmentId);

  function render() {
    window.CarePlusClinic?.expireUnpaidHolds();
    const record = appointment();
    if (!record) {
      document.getElementById("paymentMessage").textContent = t("payment.notFound");
      button.disabled = true;
      return;
    }
    if (record.expiredAt && record.paymentStatus === 'Expired') {
      const message = document.getElementById('paymentMessage');
      message.textContent = t("payment.deadlinePassed");
      message.hidden = false;
      button.disabled = true; button.textContent = t("payment.deadlineButton");
      viewLink.hidden = true;
      return;
    }
    const identity = window.CarePlusPageState.session.getItem("careplusDemoIdentity") || window.CarePlusPageState.values.getItem("careplusDemoIdentity") || "";
    const signedIn = window.CarePlusData?.list("users").find(user => user.email?.toLowerCase() === identity.toLowerCase() || user.phone === identity);
    const allowedUserIds = [record.userId, record.bookingUserId].filter(Boolean).map(String);
    if (allowedUserIds.length && !allowedUserIds.includes(String(signedIn?.id || ""))) {
      document.getElementById("paymentMessage").textContent = t("payment.wrongAccount");
      button.disabled = true;
      return;
    }
    document.getElementById("appointmentId").textContent = record.id;
    document.getElementById("feeAmount").textContent = money(record.consultationFee);
    document.getElementById("depositPercent").textContent = window.NabdaI18n?.formatNumber(20, { maximumFractionDigits: 0 }) || "20";
    const fee = Number(record.consultationFee) || 0;
    const deposit = Math.round(fee * 20) / 100;
    document.getElementById("depositAmount").textContent = money(deposit);
    document.getElementById("balanceAmount").textContent = money(Math.max(0, fee - deposit));
    if (!["confirmed", "accepted"].includes(String(record.status || "").toLowerCase())) {
      document.getElementById("paymentMessage").textContent = t("payment.acceptanceRequired");
      document.getElementById("paymentMessage").hidden = false;
      button.disabled = true;
      button.textContent = t("payment.payNow");
      button.hidden = true;
      viewLink.hidden = true;
      return;
    }
    const complete = record.depositPaymentStatus === "Demo Simulated" || record.depositPaymentStatus === "Paid";
    let expired = false;
    if (!complete) {
      if (!record.paymentDueAt) {
        expired = true;
        document.getElementById('paymentMessage').textContent = t("payment.noReservation");
      } else {
        const dueAt = Date.parse(record.paymentDueAt);
        const seconds = Number.isFinite(dueAt) ? Math.max(0, Math.ceil((dueAt - Date.now()) / 1000)) : 0;
        const invalidReservation = !Number.isFinite(dueAt);
        expired = seconds === 0;
        if (invalidReservation) {
          expired = true;
          document.getElementById('paymentMessage').textContent = t("payment.invalidReservation");
        } else {
          const days = Math.floor(seconds / 86400);
          const hours = Math.floor((seconds % 86400) / 3600);
          const minutes = Math.floor((seconds % 3600) / 60);
          const remainingSeconds = seconds % 60;
          const countdown = days > 0
            ? `${new Intl.NumberFormat(window.i18next?.language?.startsWith("ar") ? "ar-JO-u-nu-latn" : "en-JO", { maximumFractionDigits: 0 }).format(days)} ${t("payment.days", { count: days })} ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
            : `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
          document.getElementById('paymentMessage').textContent = expired
            ? t("payment.deadlineContact")
            : t("payment.deadlineCountdown", { countdown });
        }
      }
    }
    button.hidden = false;
    button.disabled = complete || expired || Boolean(button.dataset.paypalActive);
    button.textContent = t("payment.payNow");
    document.getElementById("paymentMessage").hidden = complete || !document.getElementById("paymentMessage").textContent;
    viewLink.hidden = !complete;
    viewLink.href = `/Patient/Appointments/Success?appointmentId=${encodeURIComponent(record.id)}`;
  }

  button.addEventListener("click", () => window.CarePlusPayPalPayments.start("appointment", appointmentId, button, document.getElementById("paymentMessage")));
  window.CarePlusData?.subscribe(render);
  window.addEventListener("nabda:languagechanged", render);
  setInterval(render, 1000);
  render();
})();
