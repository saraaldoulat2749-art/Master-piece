/* Keep local Three.js imports available for pages that display the standalone 3D preview. */
(() => {
  if (document.querySelector('script[type="importmap"]')) return;
  const importMap = document.createElement("script");
  importMap.type = "importmap";
  importMap.textContent = JSON.stringify({ imports: {
    three: "/lib/three/build/three.module.js",
    "three/addons/": "/lib/three/examples/jsm/"
  } });
  document.head.prepend(importMap);
})();

/* Apply the saved direction before styles and initialize shared i18n before page scripts run. */
(() => {
  const root = document.documentElement;
  const adminNavigation = /^\/admin(?:\/|$)/i.test(location.pathname);
  if (adminNavigation) root.dataset.adminNavigation = 'true';
  const cookie = name => {
    const raw = document.cookie.split(";").map(value => value.trim()).find(value => value.startsWith(`${name}=`))?.slice(name.length + 1) || "";
    try { return decodeURIComponent(raw); } catch { return raw; }
  };
  const culture = cookie(".AspNetCore.Culture");
  const cultureLanguage = culture.match(/(?:^|\|)uic=([^|]+)/)?.[1] || culture.match(/(?:^|\|)c=([^|]+)/)?.[1];
  let preferred = "";
  try { preferred = localStorage.getItem("i18nextLng") || ""; } catch { /* browser storage can be disabled */ }
  const language = String(preferred || cookie("i18nextLng") || cultureLanguage || "en").toLowerCase().startsWith("ar") ? "ar" : "en";
  root.lang = language;
  root.dir = language === "ar" ? "rtl" : "ltr";
  root.dataset.language = language;
  root.dataset.i18nPending = "true";
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "/css/shared/i18n.css?v=visible-pages-3";
  document.head.append(stylesheet);
  const load = source => new Promise((resolve, reject) => {
    const script = document.createElement("script"); script.src = source; script.onload = resolve; script.onerror = () => reject(new Error(`i18n asset failed: ${source}`)); document.head.append(script);
  });
  window.NabdaI18nReady = load("/lib/i18next/i18next.min.js")
    .then(() => load("/lib/i18next/i18next-http-backend.min.js"))
    .then(() => load("/lib/i18next/i18next-browser-language-detector.min.js"))
      .then(() => load("/controllers/shared/i18n.js?v=completed-fees-1"))
    .then(() => window.NabdaI18nInitialize())
    .catch(error => {
      console.error("Could not initialize Nabda language support.", error);
      root.style.visibility = "";
      root.dataset.i18nPending = "false";
      root.dataset.i18nReady = "true";
      return null;
    });
})();

/* Shared API transport. Cookies authenticate; the request token protects mutations. */
(() => {
  const adminNavigation = /^\/admin(?:\/|$)/i.test(location.pathname);
  // Public navigation is loaded asynchronously on many pages. Keep About pointed
  // at its own page even when an older rendered navbar is returned by the server.
  function syncAboutNavigation() {
    const update = () => document.querySelectorAll('.careplus-navbar__links a[data-i18n="nav.about"]')
      .forEach(link => { if (link.getAttribute('href') !== '/About/Index') link.setAttribute('href', '/About/Index'); });
    update();
    const host = document.getElementById('nav-container');
    if (host) new MutationObserver(update).observe(host, { childList: true, subtree: true });
  }
  function syncPublicNavigation() {
    const getLinks = () => [...document.querySelectorAll('.careplus-navbar__links a')];
    const select = (links, selected, locationLink = false) => links.forEach(link => {
      const active = link === selected;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', locationLink ? 'location' : 'page');
      else link.removeAttribute('aria-current');
    });
    const update = () => {
      const links = getLinks();
      if (!links.length) return;
      const path = location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
      const home = path === '/' || path === '/home' || path === '/home/index' || path === '/home/master';
      let key = null;
      if (home) key = location.hash === '#services' ? 'nav.services' : location.hash === '#faq' ? 'nav.faq' : null;
      else if (/^\/services(?:\/|$)/.test(path)) key = 'nav.services';
      else if (/^\/about(?:\/|$)/.test(path)) key = 'nav.about';
      else if (/^\/contact(?:\/|$)/.test(path)) key = 'nav.contact';
      select(links, links.find(link => link.dataset.i18n === key), home && !!location.hash);
    };
    update();
    const host = document.getElementById('nav-container');
    if (host) new MutationObserver(update).observe(host, { childList: true, subtree: true });
    window.addEventListener('hashchange', update);
    window.addEventListener('popstate', update);
    document.addEventListener('click', event => {
      const link = event.target.closest?.('.careplus-navbar__links a');
      if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (link.dataset.i18n === 'nav.home') { select(getLinks(), null); return; }
      select(getLinks(), link, !!new URL(link.href).hash);
    });
  }
  function syncSidebarNavigation() {
    const navigations = document.querySelectorAll('.sidebar :is(.nav, .side-nav)');
    if (navigations.length && !document.querySelector('link[href^="/css/shared/sidebar-navigation.css"]')) {
      const stylesheet = document.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = '/css/shared/sidebar-navigation.css?v=1';
      document.head.append(stylesheet);
    }
    navigations.forEach(nav => {
      const sync = () => nav.querySelectorAll(':scope > :is(a, button)').forEach(link => {
        if (link.classList.contains('active')) {
          if (link.getAttribute('aria-current') !== 'page') link.setAttribute('aria-current', 'page');
        } else if (link.getAttribute('aria-current') === 'page') link.removeAttribute('aria-current');
      });
      sync();
      new MutationObserver(sync).observe(nav, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
    });
  }
  const initializeNavigation = () => { syncAboutNavigation(); syncPublicNavigation(); syncSidebarNavigation(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initializeNavigation, { once: true });
  else initializeNavigation();

  let csrf, csrfValue;
  async function token() {
    if (!csrf) csrf = fetch('/api/auth/antiforgery', { credentials: 'same-origin', cache: 'no-store', signal: globalThis.AbortSignal?.timeout?.(15000) })
      .then(async response => { if (!response.ok) throw new Error(window.NabdaI18n?.t('errors.securityToken', { ns: 'common' }) || 'Security token could not be loaded.'); csrfValue = (await response.json()).token; return csrfValue; })
      .catch(error => { csrf = null; throw error; });
    return csrf;
  }
  window.CarePlusApi = {
    invalidateToken() { csrf = null; csrfValue = null; },
    get csrfToken() { return csrfValue; },
    ensureToken: token,
    async request(url, { method = 'GET', body, signal, keepalive = false, headers: extraHeaders } = {}) {
      const headers = { Accept: 'application/json' };
      Object.assign(headers, extraHeaders || {});
      if (body !== undefined && !(typeof FormData !== 'undefined' && body instanceof FormData)) headers['Content-Type'] = 'application/json';
      if (!['GET', 'HEAD'].includes(method)) headers['X-CSRF-TOKEN'] = await token();
      const payload = body === undefined ? undefined : (typeof FormData !== 'undefined' && body instanceof FormData ? body : JSON.stringify(body));
      // Browsers limit in-flight keepalive bodies to 64 KiB in total.
      const smallKeepalive = keepalive && typeof payload === 'string' && new Blob([payload]).size <= 60 * 1024;
      const response = await fetch(url, { method, headers, credentials: 'same-origin', cache: 'no-store',
        body: payload, signal, keepalive: smallKeepalive });
      const result = await response.json().catch(() => ({}));
      if (response.status === 401 && url.startsWith('/api/professional-verification/') && !url.endsWith('/onboarding/renew')) {
        const credentials = await new Promise(resolve => {
          const dialog = document.createElement('dialog');
          dialog.style.cssText = 'border:1px solid #c9e3e7;border-radius:20px;padding:28px;color:#083b4a;background:#fff;width:min(520px,90vw);box-shadow:0 20px 70px #073b4a40';
          const t = key => window.NabdaI18n?.t(key, { ns: 'common' }) || key;
          dialog.innerHTML = `<form method="dialog"><h2>${t('session.resumeTitle')}</h2><p>${t('session.resumeDescription')}</p><label>${t('fields.email')} <input name="email" type="email" required autocomplete="username"></label><label>${t('fields.password')} <input name="password" type="password" required autocomplete="current-password"></label><button value="renew">${t('buttons.continue')}</button><button value="cancel" formnovalidate>${t('buttons.cancel')}</button><p role="alert"></p></form>`;
          dialog.addEventListener('close', () => { const form=dialog.querySelector('form'); const value=dialog.returnValue==='renew'?{email:form.elements.email.value,password:form.elements.password.value}:null; dialog.remove(); resolve(value); },{once:true});
          dialog.querySelectorAll('input').forEach(input => { input.style.cssText='display:block;box-sizing:border-box;width:100%;padding:12px;margin:8px 0 16px;border:1px solid #c9e3e7;border-radius:10px'; });
          dialog.querySelectorAll('button').forEach(button => { button.style.cssText='padding:11px 20px;margin:8px 8px 0 0;border:0;border-radius:10px;background:#0c939f;color:white;cursor:pointer'; });
          document.body.append(dialog); dialog.showModal();
        });
        if (credentials) {
          const role=location.pathname.toLowerCase().includes('/verification/pharmacy')?'pharmacy':location.pathname.toLowerCase().includes('/verification/nurse')?'nurse':'doctor';
          const renewed=await window.CarePlusApi.request('/api/professional-verification/onboarding/renew',{method:'POST',body:{...credentials,role}});
          sessionStorage.setItem('careplusOnboardingToken',renewed.onboardingToken);
          const retryHeaders={...extraHeaders,'X-Onboarding-Token':renewed.onboardingToken};
          const retry=await fetch(url,{method,headers:{...headers,...retryHeaders},credentials:'same-origin',cache:'no-store',body:body===undefined?undefined:(body instanceof FormData?body:JSON.stringify(body)),signal});
          const value=await retry.json().catch(()=>({}));
          if(!retry.ok||value.ok===false)throw new Error(value.error||window.NabdaI18n?.t('errors.submitRegistration',{ns:'common'})||'Could not submit registration.');
          return value;
        }
      }
      if (!response.ok || result.ok === false) {
        if (response.status === 400) csrf = null;
        const fallbackKey = response.status === 401 ? "errors.signIn" : response.status === 403 ? "errors.forbidden" : response.status === 429 ? "errors.tooManyAttempts" : "errors.generic";
        const error = new Error(result.error || (window.NabdaI18n?.t(fallbackKey, { ns: "common" }) || fallbackKey));
        error.status = response.status; error.errors = result.errors; error.code = result.code; error.usage = result.usage; throw error;
      }
      return result;
    }
  };
  window.CarePlusOnReady = callback => document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', callback, { once: true }) : callback();

  // Execute the existing scripts in their original order, awaiting backend hydration.
  // This keeps synchronous read/render APIs usable without blocking network requests.
  window.CarePlusOnReady(async () => {
    // Localization must not prevent the page from becoming usable if a request stalls.
    try { await Promise.race([window.NabdaI18nReady, new Promise(resolve => setTimeout(resolve, 2000))]); } catch { /* continue with the server-rendered text */ }
    // Mutation requests obtain the antiforgery token when they are sent.
    if (adminNavigation && !window.NabdaAdminNavigation) {
      try {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = '/controllers/Admin/admin-navigation.js?v=1';
          script.onload = resolve; script.onerror = reject; document.head.append(script);
        });
      } catch (error) { console.error('Admin navigation could not be initialized.', error); }
    }
    for (const source of document.querySelectorAll('script[type="application/careplus-script"]')) {
      try {
        const script = document.createElement('script');
        if (adminNavigation) window.NabdaAdminNavigation?.markScript(script, source);
        if (source.dataset.src) {
          script.src = source.dataset.src;
          await new Promise((resolve, reject) => { script.onload = resolve; script.onerror = () => reject(new Error(window.NabdaI18n?.t('errors.pageScriptLoad', { ns: 'common' }) || 'A page script could not be loaded.')); source.after(script); });
        } else { script.textContent = source.textContent; source.after(script); }
        if (adminNavigation) window.NabdaAdminNavigation?.recordScript(source);
        if (window.CarePlusPending) { const pending = window.CarePlusPending; window.CarePlusPending = null; await pending; }
      } catch (error) {
        const notice = document.createElement('p'); notice.setAttribute('role', 'alert');
        if (error.translationKey) {
          notice.dataset.i18n = error.translationKey;
          notice.dataset.i18nNs = 'common';
        }
        notice.textContent = (error.translationKey && window.NabdaI18n?.t(error.translationKey, { ns: 'common' })) || error.message || window.NabdaI18n?.t('errors.pageLoad', { ns: 'common' }) || 'Page data could not be loaded. Please refresh and try again.';
        document.body.prepend(notice); continue;
      }
    }
    // Mount the site-wide assistant after the page has hydrated so it can share
    // the existing API and language services without changing individual pages.
    if (!window.NabdaNavbarCountsLoaded) {
      window.NabdaNavbarCountsLoaded = true;
      const counts = document.createElement('script');
      counts.src = '/controllers/shared/navbar-counts.js?v=store-counts-1';
      counts.onerror = () => { window.NabdaNavbarCountsLoaded = false; };
      document.body.append(counts);
    }
    if (!document.querySelector('link[data-nabda-assistant-styles]')) {
      const style = document.createElement('link');
      style.rel = 'stylesheet';
      style.href = '/css/shared/assistant-widget.css?v=assistant-size-5';
      style.dataset.nabdaAssistantStyles = 'true';
      document.head.append(style);
    }
    if (!window.NabdaAssistantWidgetLoaded) {
      window.NabdaAssistantWidgetLoaded = true;
      const assistant = document.createElement('script');
      assistant.src = '/controllers/shared/assistant-widget.js?v=interface-language-1';
      assistant.onerror = () => { window.NabdaAssistantWidgetLoaded = false; };
      document.body.append(assistant);
    }
    if (adminNavigation) window.NabdaAdminNavigation?.start();
  });
})();
