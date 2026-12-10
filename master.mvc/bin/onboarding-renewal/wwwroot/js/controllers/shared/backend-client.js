/* Shared API transport. Cookies authenticate; the request token protects mutations. */
(() => {
  let csrf, csrfValue;
  async function token() {
    if (!csrf) csrf = fetch('/api/auth/antiforgery', { credentials: 'same-origin', cache: 'no-store' })
      .then(async response => { if (!response.ok) throw new Error('Security token could not be loaded.'); csrfValue = (await response.json()).token; return csrfValue; })
      .catch(error => { csrf = null; throw error; });
    return csrf;
  }
  window.CarePlusApi = {
    invalidateToken() { csrf = null; csrfValue = null; },
    get csrfToken() { return csrfValue; },
    ensureToken: token,
    async request(url, { method = 'GET', body, signal, headers: extraHeaders } = {}) {
      const headers = { Accept: 'application/json' };
      Object.assign(headers, extraHeaders || {});
      if (body !== undefined && !(typeof FormData !== 'undefined' && body instanceof FormData)) headers['Content-Type'] = 'application/json';
      if (!['GET', 'HEAD'].includes(method)) headers['X-CSRF-TOKEN'] = await token();
      const response = await fetch(url, { method, headers, credentials: 'same-origin', cache: 'no-store',
        body: body === undefined ? undefined : (typeof FormData !== 'undefined' && body instanceof FormData ? body : JSON.stringify(body)), signal });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok === false) {
        if (response.status === 400) csrf = null;
        const error = new Error(result.error || (response.status === 401 ? 'Please sign in to continue.' : response.status === 403 ? 'You do not have permission for this action.' : response.status === 429 ? 'Too many attempts. Please try again later.' : 'Your request could not be completed.'));
        error.status = response.status; error.errors = result.errors; throw error;
      }
      return result;
    }
  };
  window.CarePlusOnReady = callback => document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', callback, { once: true }) : callback();

  // Execute the existing scripts in their original order, awaiting backend hydration.
  // This keeps synchronous read/render APIs usable without blocking network requests.
  window.CarePlusOnReady(async () => {
    try { await token(); } catch (error) { const notice=document.createElement('p');notice.setAttribute('role','alert');notice.textContent=error.message;document.body.prepend(notice);return; }
    for (const source of document.querySelectorAll('script[type="application/careplus-script"]')) {
      try {
        const script = document.createElement('script');
        if (source.dataset.src) {
          script.src = source.dataset.src;
          await new Promise((resolve, reject) => { script.onload = resolve; script.onerror = () => reject(new Error('A page script could not be loaded.')); source.after(script); });
        } else { script.textContent = source.textContent; source.after(script); }
        if (window.CarePlusPending) { const pending = window.CarePlusPending; window.CarePlusPending = null; await pending; }
      } catch (error) {
        const notice = document.createElement('p'); notice.setAttribute('role', 'alert');
        notice.textContent = error.message || 'Page data could not be loaded. Please refresh and try again.';
        document.body.prepend(notice); continue;
      }
    }
  });
})();
