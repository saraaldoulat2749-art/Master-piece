document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('recovery-form');
  const email = document.getElementById('recovery-email');
  const password = document.getElementById('new-password');
  const confirm = document.getElementById('confirm-password');
  const message = document.getElementById('recovery-message');
  const button = form.querySelector('.submit');
  const token = new URLSearchParams(location.search).get('token');
  if (token) {
    history.replaceState(null, '', location.pathname);
    email.closest('.field-group').hidden = true;
    email.required = false;
    document.querySelector('[data-password-fields]').hidden = false;
    password.required = confirm.required = true;
    document.querySelector('.subtitle').textContent = 'Choose a new password for your account.';
    button.querySelector('.button-label').textContent = 'Reset password';
  }
  function show(text, success = false) {
    message.textContent = text;
    message.hidden = false;
    message.classList.toggle('success', success);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (token && (password.value.length < 8 || password.value.length > 128)) {
      show('Password must be between 8 and 128 characters.');
      return;
    }
    if (token && password.value !== confirm.value) {
      show('The passwords do not match.');
      return;
    }
    if (!token && !email.checkValidity()) {
      email.reportValidity();
      return;
    }
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      const response = await fetch(`/api/auth/${token ? 'reset-password' : 'forgot-password'}`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(token ? { token, password: password.value } : { email: email.value.trim().toLowerCase() })
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Could not reset your password.');
      if (token) {
        password.value = confirm.value = '';
        location.assign('login.html?reset=1');
      } else {
        show(result.message + (result.localDelivery
          ? ' Local development: open the latest link in api/reset-links.local.txt on this computer.'
          : ' Check your email inbox.'), true);
      }
    } catch (error) {
      show(error.message || 'Cannot reach the account service. Please try again.');
    } finally {
      button.disabled = false;
      button.classList.remove('is-loading');
    }
  });
});
