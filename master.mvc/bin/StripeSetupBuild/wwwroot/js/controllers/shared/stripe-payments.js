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
    const form = container.querySelector('form');
    if (form) form.hidden = true;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'btn btn-primary'; button.textContent = 'Continue to secure payment';
    const output = document.createElement('p'); output.setAttribute('role', 'status'); output.setAttribute('aria-live', 'polite');
    if (form) form.after(button, output); else container.append(button, output);
    button.addEventListener('click', () => this.start(type, id, button, output));
  }
};

window.CarePlusOnReady(() => {
  const params = new URLSearchParams(location.search);
  if (document.querySelector('#payment-content')) window.CarePlusStripePayments.mount('care', params.get('requestId'), document.querySelector('.payment-main'));
  else if (document.querySelector('#demoPaymentForm')) window.CarePlusStripePayments.mount('pharmacy', String(params.get('orderId') || '').replace(/^p-/, ''), document.querySelector('#paymentCard'));
  else if (document.querySelector('#appointmentId') || location.pathname.toLowerCase().includes('/appointments/payment/')) {
    const id = params.get('appointmentId'); const container = document.querySelector('.payment-card');
    if (id && container && !container.querySelector('[data-stripe-appointment]')) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'button confirm-button payment-button'; button.dataset.stripeAppointment = ''; button.textContent = 'Continue to secure payment';
      const message = document.getElementById('paymentMessage') || Object.assign(document.createElement('p'), { role: 'status' });
      container.append(button, message); button.addEventListener('click', () => window.CarePlusStripePayments.start('appointment', id, button, message));
    }
  }
  else if (document.querySelector('[name="ai-plan"]')) window.CarePlusStripePayments.mount('ai', 0, document.querySelector('#checkout-form')?.parentElement);
  else if (document.querySelector('#confirmed-total')) {
    const saved = window.CarePlusPageState?.session.getItem('careplusLatestOrder');
    let order; try { order = JSON.parse(saved || 'null'); } catch {}
    if (order) window.CarePlusStripePayments.mount('store', String(order.id).replace(/^s-/, ''), document.querySelector('main'));
  }
});
