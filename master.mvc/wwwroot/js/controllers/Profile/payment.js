(() => {
  const dataStore = window.CarePlusData;
  const content = document.getElementById("payment-content");
  const result = document.getElementById("payment-result");
  const error = document.getElementById("payment-error");
  const identity = String(window.CarePlusPageState.session.getItem("careplusDemoIdentity") || "").trim();
  const identityLower = identity.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const returnToRequests = () => { window.location.href = 'index.html#care'; };
  result.querySelector('.payment-result-close').addEventListener('click', returnToRequests);
  result.addEventListener('cancel', event => { event.preventDefault(); returnToRequests(); });

  if (window.CarePlusAuth?.hasDemoAdminSession()) {
    window.location.replace("../Admin/index.html");
    return;
  }

  fetch("../Nav/index.html").then(response => response.text()).then(markup => {
    const parsed = new DOMParser().parseFromString(markup, "text/html");
    const nav = parsed.querySelector(".careplus-navbar");
    if (!nav) return;
    document.getElementById("nav-container").replaceChildren(document.importNode(nav, true));
    window.CarePlusAuth?.paintNavigation();
  }).catch(() => {});

  const owner = dataStore?.list("users").find(user => user.email?.toLowerCase() === identityLower || user.phone === identity);
  const request = dataStore?.get("careRequests", params.get("requestId"));
  const ownsRequest = identity && request && ((owner && String(request.userId) === String(owner.id))
    || String(request.email || "").toLowerCase() === identityLower
    || String(request.phone || "") === identity);
  const accepted = request && ["accepted", "approved"].includes(String(request.status || "").toLowerCase()) && (request.bookingFlow !== 'nurse-first' || Boolean(request.acceptedAt));

  function showResult(title, message) {
    document.getElementById("payment-result-title").textContent = title;
    document.getElementById("payment-result-copy").textContent = message;
    result.dataset.state = title === 'Payment unavailable' ? 'error' : 'success';
    if (!result.open) result.showModal();
  }

  if (!dataStore || !ownsRequest || !accepted) {
    showResult("Payment unavailable", "This request is not available for payment. Check its status in My Care Requests.");
    return;
  }

  const total = Number(request.totalPrice) || 0;
  const amount = Math.round(total * 20) / 100;
  const dateText = request.date ? new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(`${request.date}T12:00:00`)) : "Not specified";
  document.getElementById("request-reference").textContent = String(request.id).slice(-10).toUpperCase();
  document.getElementById("request-service").textContent = request.service || "Elderly care";
  document.getElementById("request-recipient").textContent = request.elderlyName || request.client || "Care recipient";
  document.getElementById("request-date").textContent = dateText;
  document.getElementById("payment-full-total").textContent = `JOD ${total.toFixed(2)}`;
  document.getElementById("payment-amount").textContent = `JOD ${amount.toFixed(2)}`;
  document.getElementById("payment-remaining").textContent = `JOD ${Math.max(0, total - amount).toFixed(2)}`;
  content.hidden = false;

  if (String(request.paymentStatus || "").toLowerCase() === "paid" || request.demoPaymentStatus === 'Succeeded') {
    showResult("Payment already recorded", "This care request has already been paid.");
    return;
  }

  const reservationRow = document.getElementById("payment-reservation-row");
  const reservationText = document.getElementById("payment-reservation");
  const stripeButton = document.getElementById("stripeCheckoutButton");
  const dueAt = request.depositDueAt ? Date.parse(request.depositDueAt) : NaN;
  reservationRow.hidden = !Number.isFinite(dueAt);
  if (Number.isFinite(dueAt)) {
    const updateReservation = () => {
      const seconds = Math.max(0, Math.ceil((dueAt - Date.now()) / 1000));
      reservationText.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
      stripeButton.disabled = seconds === 0;
      if (seconds === 0) error.textContent = "The payment reservation expired. Contact CarePlus to renew it.";
    };
    updateReservation();
    window.setInterval(updateReservation, 1000);
  } else {
    stripeButton.disabled = true;
    error.textContent = "No active payment reservation was found. Contact CarePlus to renew it.";
  }

})();
