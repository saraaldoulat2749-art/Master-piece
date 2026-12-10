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
      if (response.status === 401 && url.startsWith('/api/professional-verification/') && !url.endsWith('/onboarding/renew')) {
        const credentials = await new Promise(resolve => {
          const dialog = document.createElement('dialog');
          dialog.style.cssText = 'border:1px solid #c9e3e7;border-radius:20px;padding:28px;color:#083b4a;background:#fff;width:min(520px,90vw);box-shadow:0 20px 70px #073b4a40';
          dialog.innerHTML = '<form method="dialog"><h2>Resume registration / استكمال التسجيل</h2><p>Verify your credentials to renew your registration session.</p><label>Email <input name="email" type="email" required autocomplete="username"></label><label>Password <input name="password" type="password" required autocomplete="current-password"></label><button value="renew">Continue</button><button value="cancel" formnovalidate>Cancel</button><p role="alert"></p></form>';
          dialog.addEventListener('close', () => { const form=dialog.querySelector('form'); const value=dialog.returnValue==='renew'?{email:form.elements.email.value,password:form.elements.password.value}:null; dialog.remove(); resolve(value); },{once:true});
          dialog.querySelectorAll('input').forEach(input => { input.style.cssText='display:block;box-sizing:border-box;width:100%;padding:12px;margin:8px 0 16px;border:1px solid #c9e3e7;border-radius:10px'; });
          dialog.querySelectorAll('button').forEach(button => { button.style.cssText='padding:11px 20px;margin:8px 8px 0 0;border:0;border-radius:10px;background:#0c939f;color:white;cursor:pointer'; });
          document.body.append(dialog); dialog.showModal();
        });
        if (credentials) {
          const role=location.pathname.toLowerCase().includes('pharmacyverification')?'pharmacy':location.pathname.toLowerCase().includes('nurseverification')?'nurse':'doctor';
          const renewed=await window.CarePlusApi.request('/api/professional-verification/onboarding/renew',{method:'POST',body:{...credentials,role}});
          sessionStorage.setItem('careplusOnboardingToken',renewed.onboardingToken);
          const retryHeaders={...extraHeaders,'X-Onboarding-Token':renewed.onboardingToken};
          const retry=await fetch(url,{method,headers:{...headers,...retryHeaders},credentials:'same-origin',cache:'no-store',body:body===undefined?undefined:(body instanceof FormData?body:JSON.stringify(body)),signal});
          const value=await retry.json().catch(()=>({}));
          if(!retry.ok||value.ok===false)throw new Error(value.error||'Could not submit registration.');
          return value;
        }
      }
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
