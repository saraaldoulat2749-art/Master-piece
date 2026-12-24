window.CarePlusOnReady(() => {
  const t = key => window.NabdaI18n?.t(key) || key;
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
    const setLabel = (element, key, fallback) => {
      element.dataset.i18n = key;
      element.textContent = window.i18next?.isInitialized ? window.i18next.t(key, { ns: 'auth' }) : fallback;
    };
    setLabel(document.querySelector('.panel-header h1'), 'resetPassword', 'Reset password');
    setLabel(document.querySelector('.panel-header .eyebrow span[data-i18n]'), 'changeEyebrow', 'Secure your account');
    setLabel(document.querySelector('.subtitle'), 'recoveryPasswordPrompt', 'Choose a new password for your account.');
    setLabel(button.querySelector('.button-label'), 'resetPassword', 'Reset password');
    const title = document.querySelector('title');
    setLabel(title, 'pageTitleReset', 'Reset password | Nabda');
  }
  function show(text, success = false) {
    message.textContent = text;
    message.hidden = false;
    message.classList.toggle('success', success);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (token && (password.value.length < 8 || password.value.length > 128)) {
      show(t('passwordLengthInvalid'));
      return;
    }
    if (token && password.value !== confirm.value) {
      show(t('passwordsMismatch'));
      return;
    }
    if (!token && !email.checkValidity()) {
      email.reportValidity();
      return;
    }
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      const result = await window.CarePlusApi.request(`/api/auth/${token ? 'reset-password' : 'forgot-password'}`, {
        method:'POST', body:token ? {token,password:password.value} : {email:email.value.trim().toLowerCase()}
      });
      if (token) {
        password.value = confirm.value = '';
        location.assign('/Auth/Login?reset=1');
      } else {
        show(t('recoveryRequestSuccess'), true);
      }
    } catch (error) {
      show(t('accountServiceUnavailable'));
    } finally {
      button.disabled = false;
      button.classList.remove('is-loading');
    }
  });
});
