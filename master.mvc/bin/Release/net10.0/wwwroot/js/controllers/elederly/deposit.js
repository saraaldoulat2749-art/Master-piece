/* Demo only. A production gateway must verify payments on a trusted backend.
 * No browser action in this module can mark a payment paid or a booking confirmed.
 */
(() => {
  const dialog = document.createElement("dialog");
  dialog.className = "deposit-dialog";
  dialog.setAttribute("aria-labelledby", "deposit-title");
  dialog.setAttribute("aria-describedby", "deposit-message");
  dialog.innerHTML = `
    <div class="deposit-content">
      <span class="deposit-badge">Secure Stripe Checkout</span>
      <h2 id="deposit-title">Booking Deposit Required</h2>
      <p id="deposit-message">Pay a 20% deposit through secure Stripe Checkout. Your booking remains pending until Stripe confirms payment.</p>
      <dl class="deposit-summary">
        <div><dt>Total service price</dt><dd data-total></dd></div>
        <div class="deposit-due"><dt>Required deposit (20%)</dt><dd data-deposit></dd></div>
        <div><dt>Remaining balance (80%)</dt><dd data-balance></dd></div>
        <div data-reservation-row hidden><dt>Reservation expires in</dt><dd data-countdown></dd></div>
      </dl>
      <section class="deposit-checkout" hidden>
        <p data-result role="status" aria-live="polite" tabindex="-1"></p>
      </section>
      <div class="deposit-actions">
        <button type="button" class="deposit-secondary" data-cancel>Cancel</button>
        <button type="button" class="deposit-primary" data-care-stripe>Continue to secure payment</button>
      </div>
    </div>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  let requestId = null;
  let countdownTimer = null;
  const money = value => `JOD ${Number(value).toFixed(2)}`;
  const payable = request => request && ["accepted", "awaiting payment", "pending payment"].includes(String(request.status || "").toLowerCase());
  find("[data-care-stripe]").addEventListener("click", () => {
    window.CarePlusStripePayments.start("care",requestId,find("[data-care-stripe]"),find("[data-result]"));
    find("[data-result]").dataset.state = "error";
  });
  const cancel = () => {
    const request = window.CarePlusData?.get("careRequests", requestId);
    if (request?.status === "Pending Payment" && request.demoPaymentStatus !== "Succeeded") {
      const feedback = document.getElementById("form-feedback");
      if (feedback) feedback.textContent = "Payment not completed. Your request remains Pending Payment and is not confirmed. You can reopen the deposit details from My care requests.";
    }
    dialog.close();
  };
  find("[data-cancel]").addEventListener("click", cancel);
  dialog.addEventListener("cancel", event => { event.preventDefault(); cancel(); });
  dialog.addEventListener("close", () => { if (countdownTimer) clearInterval(countdownTimer); countdownTimer = null; });
  window.CarePlusDeposit = Object.freeze({
    open(id) {
      const request = window.CarePlusData?.get("careRequests", id);
      if (!payable(request) || !(Number(request.totalPrice) > 0) || request.demoPaymentStatus === 'Succeeded') return;
      requestId = id;
      find("[data-cancel]").textContent = "Cancel";
      find("[data-total]").textContent = money(request.totalPrice);
      const total = Math.max(0, Number(request.totalPrice) || 0);
      const deposit = Math.round(total * 20) / 100;
      find("[data-deposit]").textContent = money(deposit);
      find("[data-balance]").textContent = money(Math.max(0, total - deposit));
      find(".deposit-checkout").hidden = false;
      find("[data-care-stripe]").disabled = false;
      find("[data-result]").dataset.state = "";
      find("[data-result]").textContent = "";
      if (countdownTimer) clearInterval(countdownTimer);
      const dueAt = request.depositDueAt ? Date.parse(request.depositDueAt) : NaN;
      const countdownRow = find("[data-reservation-row]");
      countdownRow.hidden = !Number.isFinite(dueAt);
      const updateCountdown = () => {
        if (!Number.isFinite(dueAt)) return;
        const seconds = Math.max(0, Math.ceil((dueAt - Date.now()) / 1000));
        find("[data-countdown]").textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
        const expired = seconds === 0;
        find("[data-care-stripe]").disabled = expired;
        find("[data-result]").textContent = expired ? "The payment reservation expired. Contact CarePlus to renew it." : "";
      };
      updateCountdown();
      countdownTimer = setInterval(updateCountdown, 1000);
      if (!dialog.open) dialog.showModal();
    }
  });
})();
