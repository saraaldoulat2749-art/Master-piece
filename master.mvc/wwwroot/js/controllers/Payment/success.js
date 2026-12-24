(() => {
  const title = document.getElementById('payment-title');
  const copy = document.getElementById('payment-copy');
  const id = new URLSearchParams(location.search).get('paymentId');
  const t = key => window.NabdaI18n?.t(key, { ns: 'ai' }) || key;
  const setDynamicText = (element, value) => {
    element.textContent = value;
    element.dataset.i18nDynamic = 'true';
  };
  let paymentState = null;
  let result = 'checking';
  function render() {
    const messages = { invalid: ['paymentNotConfirmed', 'paymentReferenceRequired'], pending: ['paymentPending', 'paymentPendingDescription'], succeeded: ['paymentSuccessful', 'paymentVerifiedDescription'], failed: ['paymentVerificationFailed', 'refreshToCheckPayment'], checking: ['checkingPayment', 'verifyingSandboxPayment'] };
    const [heading, message] = messages[result];
    // The shared translation observer must not replace the payment state with
    // the initial "checking" text after the server has verified the capture.
    setDynamicText(title, t(heading));
    setDynamicText(copy, t(message));
    if (result !== 'succeeded' || !paymentState) return;
    const payment = paymentState;
    const services = { appointment: 'appointmentDeposit', care: 'careDeposit', pharmacy: 'pharmacyDeposit', store: 'storeOrder', ai: 'aiAccess' };
    document.getElementById('payment-service').textContent = t(services[payment.type] || 'nabdaService');
    document.getElementById('payment-reference').textContent = String(payment.reference || payment.paymentId);
    const locale = document.documentElement.lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-JO';
    const money = (value, currency) => new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code', minimumFractionDigits: 2 }).format(Number(value) || 0);
    document.getElementById('payment-amount').textContent = `${money(payment.amountJod, 'JOD')} · ${money(payment.amountUsd, 'USD')}`;
    document.getElementById('payment-details').hidden = false;
    const destinations = { appointment: ['/Patient/Profile/Index?tab=appointments', 'viewAppointment'], pharmacy: ['/Patient/Profile/Index?tab=orders', 'viewPharmacyOrders'], care: ['/Patient/Profile/Index?tab=care', 'viewCareRequests'], ai: ['/Home/Master?assistant=open', 'continueToAi'] };
    const [href, label] = destinations[payment.type] || ['/Patient/Profile/Index', 'myAccount'];
    const returnLink = document.getElementById('payment-return');
    returnLink.href = href;
    returnLink.textContent = t(label);
  }
  window.addEventListener('nabda:languagechanged', render);
  if (!/^\d+$/.test(id || '')) { result = 'invalid'; render(); return; }
  CarePlusApi.request('/api/payments/paypal/status/' + encodeURIComponent(id)).then(payment => {
    paymentState = payment;
    result = payment.succeeded ? 'succeeded' : 'pending';
    render();
    if (payment.succeeded) {
      const tabs = { appointment: 'appointments', care: 'care', pharmacy: 'orders' };
      if (tabs[payment.type]) location.replace(`/Patient/Profile/Index?tab=${tabs[payment.type]}`);
    }
  }).catch(() => { result = 'failed'; render(); });
})();
