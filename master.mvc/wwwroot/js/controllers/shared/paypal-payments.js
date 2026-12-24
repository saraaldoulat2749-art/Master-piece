window.CarePlusPayPalPayments = {
  sdk: null,
  t(key, options) { return window.NabdaI18n?.t(`paypal.${key}`, { ns: 'common', ...options }) || key; },
  money(value, currency) { return new Intl.NumberFormat(document.documentElement.lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-JO', { style: 'currency', currency, currencyDisplay: 'code', minimumFractionDigits: 2 }).format(Number(value) || 0); },
  async loadSdk() {
    if (!this.sdk) this.sdk = (async () => {
      const config = await CarePlusApi.request('/api/payments/paypal/config');
      if (config.environment !== 'sandbox') throw new Error(this.t('sandboxUnavailable'));
      if (!window.paypal?.createInstance) await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://www.sandbox.paypal.com/web-sdk/v6/core';
        script.onload = resolve;
        script.onerror = () => reject(new Error(this.t('interfaceLoadFailed')));
        document.head.append(script);
      });
      return window.paypal.createInstance({ clientId: config.clientId, components: ['paypal-payments'], pageType: 'checkout' });
    })().catch(error => { this.sdk = null; throw error; });
    return this.sdk;
  },
  async start(type, targetId, button, output, onSuccess) {
    if (button.disabled || button.dataset.paypalActive) return;
    button.disabled = true;
    button.dataset.paypalActive = 'true';
    output.hidden = false;
    output.textContent = this.t('preparing');
    try {
      const result = await CarePlusApi.request('/api/payments/paypal/checkout', {
        method: 'POST', body: { type, targetId: Number(targetId), plan: type === 'ai' ? button.dataset.planKey || document.querySelector('[name="ai-plan"]:checked')?.value : undefined }
      });
      const sdk = await this.loadSdk();
      output.textContent = this.t('amountSummary', { jod: this.money(result.amountJod, 'JOD'), usd: this.money(result.amountUsd, 'USD'), rate: result.jodToUsdRate });
      const reset = () => { button.disabled = false; delete button.dataset.paypalActive; };
      const session = sdk.createPayPalOneTimePaymentSession({
        onApprove: async data => {
          output.textContent = this.t('verifying');
          try {
            const captured = await CarePlusApi.request('/api/payments/paypal/capture', {
              method: 'POST', body: { paymentId: result.paymentId, orderId: data.orderId }
            });
            if (!captured.succeeded) throw new Error(this.t('captureFailed'));
            output.textContent = this.t('confirmed', { jod: this.money(result.amountJod, 'JOD'), usd: this.money(result.amountUsd, 'USD') });
            if (onSuccess) await onSuccess(result);
            else {
              const profileTabs = { appointment: 'appointments', care: 'care', pharmacy: 'orders' };
              const tab = profileTabs[type];
              location.assign(tab ? `/Patient/Profile/Index?tab=${tab}` : `/Patient/Payment/Success?paymentId=${encodeURIComponent(result.paymentId)}`);
            }
          } catch (error) { output.textContent = document.documentElement.lang === 'ar' ? this.t('verifyFailed') : error.message || this.t('verifyFailed'); reset(); throw error; }
        },
        onCancel: () => { output.textContent = this.t('cancelled'); reset(); },
        onError: () => { output.textContent = this.t('checkoutFailed'); reset(); }
      });
      await session.start({ presentationMode: 'modal' }, Promise.resolve({ orderId: result.orderId }));
    } catch (error) {
      output.textContent = document.documentElement.lang === 'ar' ? this.t('startFailed') : error.message || this.t('startFailed');
      button.disabled = false; delete button.dataset.paypalActive;
    }
  },
  mount(type, id, container) {
    if ((!id && type !== 'ai') || !container) return;
    const buttons = container.querySelectorAll('[data-paypal-checkout]');
    buttons.forEach(button => {
      if (button.dataset.paypalBound) return;
      const output = button.closest('section')?.querySelector('[role="status"]') || document.createElement('p');
      if (!output.hasAttribute('role')) { output.setAttribute('role', 'status'); output.setAttribute('aria-live', 'polite'); button.after(output); }
      button.dataset.paypalBound = 'true';
      button.addEventListener('click', () => this.start(type, id, button, output));
    });
  }
};
window.CarePlusOnReady(() => {
  const params = new URLSearchParams(location.search);
  if (document.querySelector('#payment-content')) window.CarePlusPayPalPayments.mount('care', params.get('requestId'), document.querySelector('.payment-main'));
  else if (document.querySelector('#paymentCard')) window.CarePlusPayPalPayments.mount('pharmacy', String(params.get('orderId') || '').replace(/^p-/, ''), document.querySelector('#paymentCard'));
  else if (document.querySelector('#ai-plan-options')) window.CarePlusPayPalPayments.mount('ai', 0, document.querySelector('#checkout-form'));
});
