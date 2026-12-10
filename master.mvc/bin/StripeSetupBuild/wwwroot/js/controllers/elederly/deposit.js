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
      <p id="deposit-message">To confirm your care service booking, the CarePlus commission (20% of the total service cost) is paid as the booking deposit. Your booking will remain pending until the deposit payment is completed.</p>
      <dl class="deposit-summary">
        <div><dt>Total service price</dt><dd data-total></dd></div>
        <div class="deposit-due"><dt>Required deposit (20%)</dt><dd data-deposit></dd></div>
        <div><dt>Remaining balance (80%)</dt><dd data-balance></dd></div>
      </dl>
      <section class="deposit-checkout" hidden>
        <div data-checkout-fields>
        <form data-card-form autocomplete="off">
          <p class="gateway-help">Continue to Stripe’s secure hosted checkout to enter payment details.</p>
        </form>
        <button type="button" class="deposit-primary gateway-pay" data-preview>Continue to Stripe Checkout</button>
        </div>
        <p data-result role="status" aria-live="polite" tabindex="-1"></p>
      </section>
      <div class="deposit-actions">
        <button type="button" class="deposit-secondary" data-cancel>Cancel</button>
        <button type="button" class="deposit-primary" data-proceed>Proceed to Payment</button>
      </div>
    </div>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  let requestId = null;
  let previewed = false;
  let attempt = 0;
  const money = value => `JOD ${Number(value).toFixed(2)}`;
  const payable = request => request && (request.bookingFlow === 'nurse-first'
    ? request.status === 'Accepted' && Boolean(request.acceptedAt)
    : request.status === 'Pending Payment');
  const cardForm = find("[data-card-form]");
  const clearCard = () => {};
  cardForm.remove();

  find("[data-proceed]").addEventListener("click", () => {
    find(".deposit-checkout").hidden = false;
    find("[data-proceed]").hidden = true;
    find("[data-preview]").focus();
  });
  find("[data-preview]").addEventListener("click", () => {
    window.CarePlusStripePayments.start("care",requestId,find("[data-preview]"),find("[data-result]"));
    find("[data-result]").dataset.state = "error";
  });
  const cancel = () => {
    attempt++;
    clearCard();
    const request = window.CarePlusData?.get("careRequests", requestId);
    if (request?.status === "Pending Payment" && request.demoPaymentStatus !== "Succeeded") {
      const feedback = document.getElementById("form-feedback");
      if (feedback) feedback.textContent = "Payment not completed. Your request remains Pending Payment and is not confirmed. You can reopen the deposit details from My care requests.";
    }
    dialog.close();
  };
  find("[data-cancel]").addEventListener("click", cancel);
  dialog.addEventListener("cancel", event => { event.preventDefault(); cancel(); });
  window.CarePlusDeposit = Object.freeze({
    open(id) {
      const request = window.CarePlusData?.get("careRequests", id);
      if (!payable(request) || !(Number(request.depositAmount) > 0) || request.demoPaymentStatus === 'Succeeded') return;
      requestId = id;
      find("[data-checkout-fields]").hidden = false;
      find("[data-cancel]").textContent = "Cancel";
      clearCard();
      cardForm.hidden = false;
      attempt++;
      previewed = false;
      find("[data-total]").textContent = money(request.totalPrice);
      find("[data-deposit]").textContent = money(request.depositAmount);
      find("[data-balance]").textContent = money(Math.max(0, Number(request.totalPrice) - Number(request.depositAmount)));
      find(".deposit-checkout").hidden = true;
      find("[data-proceed]").hidden = false;
      find("[data-preview]").disabled = false;
      find("[data-preview]").textContent = `Pay ${money(request.depositAmount)}`;
      find("[data-result]").dataset.state = "";
      find("[data-result]").textContent = "";
      if (!dialog.open) dialog.showModal();
    }
  });
})();
