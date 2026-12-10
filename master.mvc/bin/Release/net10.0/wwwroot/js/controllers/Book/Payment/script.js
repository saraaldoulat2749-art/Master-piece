(() => {
  const params = new URLSearchParams(location.search);
  const appointmentId = params.get("appointmentId") || "";
  const money = value => `JOD ${Number(value || 0).toFixed(2)}`;
  const button = document.getElementById("stripeCheckoutButton");
  const viewLink = document.getElementById("viewAppointment");
  const appointment = () => appointmentId && window.CarePlusData?.get("appointments", appointmentId);

  function render() {
    window.CarePlusClinic?.expireUnpaidHolds();
    const record = appointment();
    if (!record) {
      document.getElementById("paymentMessage").textContent = "This appointment could not be found. Return to booking and try again.";
      button.disabled = true;
      return;
    }
    if (record.expiredAt && record.paymentStatus === 'Expired') {
      const message = document.getElementById('paymentMessage');
      message.textContent = 'The one-hour payment deadline has passed. This booking expired and the time is available again. Please book another appointment.';
      message.hidden = false;
      button.disabled = true; button.textContent = 'Payment deadline expired';
      viewLink.hidden = true;
      return;
    }
    const identity = window.CarePlusPageState.session.getItem("careplusDemoIdentity") || window.CarePlusPageState.values.getItem("careplusDemoIdentity") || "";
    const signedIn = window.CarePlusData?.list("users").find(user => user.email?.toLowerCase() === identity.toLowerCase() || user.phone === identity);
    const allowedUserIds = [record.userId, record.bookingUserId].filter(Boolean).map(String);
    if (allowedUserIds.length && !allowedUserIds.includes(String(signedIn?.id || ""))) {
      document.getElementById("paymentMessage").textContent = "This appointment belongs to a different account.";
      button.disabled = true;
      return;
    }
    document.getElementById("appointmentId").textContent = record.id;
    document.getElementById("feeAmount").textContent = money(record.consultationFee);
    const fee = Number(record.consultationFee) || 0;
    const deposit = Math.round(fee * 20) / 100;
    document.getElementById("depositAmount").textContent = money(deposit);
    document.getElementById("balanceAmount").textContent = money(Math.max(0, fee - deposit));
    if (!["confirmed", "accepted"].includes(String(record.status || "").toLowerCase())) {
      document.getElementById("paymentMessage").textContent = "Deposit payment is available only after the doctor accepts your appointment.";
      document.getElementById("paymentMessage").hidden = false;
      button.disabled = true;
      button.textContent = "Continue to secure payment";
      button.hidden = true;
      viewLink.hidden = true;
      return;
    }
    const complete = record.depositPaymentStatus === "Demo Simulated" || record.depositPaymentStatus === "Paid";
    let expired = false;
    if (!complete) {
      if (!record.paymentDueAt) {
        expired = true;
        document.getElementById('paymentMessage').textContent = 'No active payment reservation was found. Refresh your appointment or book another time.';
      } else {
        const dueAt = Date.parse(record.paymentDueAt);
        const seconds = Number.isFinite(dueAt) ? Math.max(0, Math.ceil((dueAt - Date.now()) / 1000)) : 0;
        const invalidReservation = !Number.isFinite(dueAt);
        expired = seconds === 0;
        if (invalidReservation) {
          expired = true;
          document.getElementById('paymentMessage').textContent = 'The reservation time is invalid. Refresh your appointment or book another time.';
        } else {
          const days = Math.floor(seconds / 86400);
          const hours = Math.floor((seconds % 86400) / 3600);
          const minutes = Math.floor((seconds % 3600) / 60);
          const remainingSeconds = seconds % 60;
          const countdown = days > 0
            ? `${days}d ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
            : `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
          document.getElementById('paymentMessage').textContent = expired
            ? 'The payment deadline passed. Please contact the clinic to check this appointment.'
            : `Your appointment is reserved. Payment deadline in ${countdown}.`;
        }
      }
    }
    button.hidden = false;
    button.disabled = complete || expired;
    button.textContent = "Continue to secure payment";
    document.getElementById("paymentMessage").hidden = complete || !document.getElementById("paymentMessage").textContent;
    viewLink.hidden = !complete;
    viewLink.href = `../Success/index.html?appointmentId=${encodeURIComponent(record.id)}`;
  }

  button.addEventListener("click", () => window.CarePlusStripePayments.start("appointment", appointmentId, button, document.getElementById("paymentMessage")));
  window.CarePlusData?.subscribe(render);
  setInterval(render, 1000);
  render();
})();
