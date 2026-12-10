// Card details are collected only by Stripe Checkout. The server calculates amount and ownership.
window.CarePlusStripePayments = {
  async start(type, targetId, button, output) {
    if (button.disabled) return;
    button.disabled = true;
    output.hidden = false;
    output.textContent = 'Opening secure Stripe checkout…';
    try {
      const result = await window.CarePlusApi.request('/api/payments/stripe/checkout', {
        method: 'POST', body: {type, targetId: Number(targetId), plan: type === 'ai' ? document.querySelector('[name="ai-plan"]:checked')?.value : undefined}
      });
      location.assign(result.url);
    } catch (error) {
      output.textContent = error.status === 403 ? 'Payment is not available for this account.' : error.message || 'Could not start payment. Please try again.';
      button.disabled = false;
    }
  },
  mount(type, id, container) {
    if ((!id && type !== 'ai') || !container) return;
    let button = container.querySelector('[data-stripe-checkout]') || document.querySelector('[data-stripe-checkout]');
    if (!button) {
      button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-primary';
      button.dataset.stripeCheckout = ''; button.textContent = 'Continue to secure payment'; container.append(button);
    }
    if (button.dataset.stripeBound === 'true') return;
    const output = container.querySelector('[role="status"]') || container.querySelector('#payment-error') || document.createElement('p');
    if (!output.hasAttribute('role')) { output.setAttribute('role', 'status'); output.setAttribute('aria-live', 'polite'); button.after(output); }
    button.dataset.stripeBound = 'true';
    button.addEventListener('click', () => this.start(type, id, button, output));
  }
};

window.CarePlusOnReady(() => {
  const params = new URLSearchParams(location.search);
  if (document.querySelector('#payment-content')) window.CarePlusStripePayments.mount('care', params.get('requestId'), document.querySelector('.payment-main'));
  else if (document.querySelector('#paymentCard')) window.CarePlusStripePayments.mount('pharmacy', String(params.get('orderId') || '').replace(/^p-/, ''), document.querySelector('#paymentCard'));
  else if (document.querySelector('[name="ai-plan"]')) window.CarePlusStripePayments.mount('ai', 0, document.querySelector('#checkout-form')?.parentElement);
  else if (document.querySelector('#confirmed-total')) {
    const saved = window.CarePlusPageState?.session.getItem('careplusLatestOrder');
    let order; try { order = JSON.parse(saved || 'null'); } catch {}
    if (order) window.CarePlusStripePayments.mount('store', String(order.id).replace(/^s-/, ''), document.querySelector('main'));
  }
});
