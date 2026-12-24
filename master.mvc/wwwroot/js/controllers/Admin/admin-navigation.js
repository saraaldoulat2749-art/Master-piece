/* Keep the admin shell and browser document alive while changing sections. */
(() => {
  if (window.NabdaAdminNavigation) return;

  const disposers = [];
  const loaded = new Set();
  const roots = new Set();
  let request;
  let sequence = 0;
  let started = false;
  let mounting = false;
  let queued = null;
  const pageKey = url => { const parsed = new URL(url, location.href); return parsed.pathname + parsed.search; };
  let renderedKey = pageKey(location.href);
  const body = document.body;
  const initialStyles = [...document.head.querySelectorAll('link[rel="stylesheet"]')]
    .filter(link => !link.href.includes('/i18n.css') && !link.hasAttribute('data-nabda-assistant-styles'));
  initialStyles.forEach(link => {
    // A later page can have a different base URL.
    link.href = link.href;
    link.dataset.adminPageStyle = 'true';
  });
  [...body.children].filter(node => node.tagName !== 'SCRIPT').forEach(node => roots.add(node));

  const pathOf = url => new URL(url, document.baseURI).pathname.toLowerCase();
  const isScoped = script => script?.dataset.adminPageScript === 'true';
  const onDispose = callback => { if (isScoped(document.currentScript)) disposers.push(callback); };

  // Page scripts also subscribe to shared data and document events. Release
  // those subscriptions when their page is replaced.
  const nativeAdd = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    nativeAdd.call(this, type, listener, options);
    if (isScoped(document.currentScript) && (this === window || this === document)) {
      const target = this;
      const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
      disposers.push(() => target.removeEventListener(type, listener, capture));
    }
  };
  const nativeInterval = window.setInterval;
  window.setInterval = function (...args) {
    const id = nativeInterval.apply(window, args);
    if (isScoped(document.currentScript)) disposers.push(() => window.clearInterval(id));
    return id;
  };

  function markScript(script, source) {
    const url = source?.dataset.src || source?.getAttribute('src');
    if (!url) return;
    const path = pathOf(url);
    if (path.includes('/controllers/') && !path.endsWith('/auth.js')) {
      script.dataset.adminPageScript = 'true';
    }
  }
  function recordScript(source) {
    const url = source?.dataset.src || source?.getAttribute('src');
    if (url) loaded.add(pathOf(url));
  }
  function disposePage() {
    for (const dispose of disposers.splice(0)) {
      try { dispose(); } catch (error) { console.error(error); }
    }
    document.querySelectorAll('script[data-admin-page-script]').forEach(script => script.remove());
  }
  function loadScript(source, base) {
    const url = source.dataset.src || source.getAttribute('src');
    const absolute = url ? new URL(url, base).href : null;
    const path = absolute ? pathOf(absolute) : '';
    // Models and authentication share the hydrated state across sections.
    if (absolute && loaded.has(path) && (path.includes('/models/') || path.endsWith('/auth.js'))) return Promise.resolve();
    const script = document.createElement('script');
    if (absolute) {
      script.src = absolute;
      markScript(script, { dataset: { src: absolute } });
      return new Promise((resolve, reject) => {
        script.onload = () => { if (path.includes('/models/') || path.endsWith('/auth.js')) loaded.add(path); resolve(); };
        script.onerror = () => reject(new Error('Could not load ' + path));
        body.append(script);
      });
    }
    script.dataset.adminPageScript = 'true';
    script.textContent = source.textContent;
    body.append(script);
    return Promise.resolve();
  }
  function loadStyle(link) {
    return new Promise((resolve, reject) => {
      link.onload = resolve;
      link.onerror = () => { link.remove(); reject(new Error('Could not load page styles')); };
      document.head.append(link);
    });
  }
  async function syncStyles(next, base, current) {
    const wanted = new Set();
    const existing = new Map([...document.head.querySelectorAll('link[data-admin-page-style]')].map(link => [link.href, link]));
    const pending = [];
    for (const source of next.head.querySelectorAll('link[rel="stylesheet"]')) {
      const href = new URL(source.getAttribute('href'), base).href;
      wanted.add(href);
      if (existing.has(href)) continue;
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.dataset.adminPageStyle = 'true';
      pending.push(loadStyle(link));
    }
    await Promise.all(pending);
    if (current !== sequence) return;
    for (const [href, link] of existing) if (!wanted.has(href)) link.remove();
  }
  async function navigate(url, mode) {
    if (mounting) { queued = { url, mode }; return; }
    const current = ++sequence;
    let ownsMount = false;
    const preloads = [];
    request?.abort();
    request = new AbortController();
    document.querySelector('.main-area')?.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(url, { credentials: 'same-origin', signal: request.signal, headers: { Accept: 'text/html' } });
      if (current !== sequence) return;
      const finalUrl = new URL(response.url);
      if (!response.ok || !/^\/admin(?:\/|$)/i.test(finalUrl.pathname) || response.redirected) {
        location.assign(response.url || url);
        return;
      }
      const next = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (!next.querySelector('.admin-layout') || !next.body.hasAttribute('data-admin-protected')) {
        location.assign(url);
        return;
      }
      const base = new URL(next.querySelector('base')?.getAttribute('href') || url, finalUrl).href;
      // Start fetching page scripts together, then execute them in dependency order.
      for (const source of next.body.querySelectorAll('script[type="application/careplus-script"][data-src]')) {
        const href = new URL(source.dataset.src, base).href;
        const path = pathOf(href);
        if (loaded.has(path) && (path.includes('/models/') || path.endsWith('/auth.js'))) continue;
        const link = document.createElement('link');
        link.rel = 'preload'; link.as = 'script'; link.href = href;
        document.head.append(link); preloads.push(link);
      }
      await syncStyles(next, base, current);
      if (current !== sequence) return;

      mounting = true;
      ownsMount = true;
      const scripts = [...next.body.querySelectorAll('script')];
      const pageScripts = scripts.filter(script => script.type === 'application/careplus-script'
        || script.textContent.includes('nabda.adminSidebarScroll')
        || /\/user-reports\.js(?:\?|$)/i.test(script.getAttribute('src') || ''));
      scripts.forEach(script => script.remove());
      disposePage();
      for (const node of roots) node.remove();
      roots.clear();
      const nodes = [...next.body.children].map(node => document.importNode(node, true));
      const baseElement = document.querySelector('base');
      if (baseElement) baseElement.href = base;
      else { const element = document.createElement('base'); element.href = base; document.head.prepend(element); }
      for (const attribute of [...body.attributes]) body.removeAttribute(attribute.name);
      for (const attribute of [...next.body.attributes]) body.setAttribute(attribute.name, attribute.value);
      for (const node of nodes) { roots.add(node); body.append(node); }
      document.querySelector('.main-area')?.setAttribute('aria-busy', 'true');
      const title = next.querySelector('title');
      const titleKey = title?.dataset.i18n;
      const currentTitle = document.querySelector('title');
      if (currentTitle) {
        if (titleKey) currentTitle.dataset.i18n = titleKey;
        else delete currentTitle.dataset.i18n;
        if (title?.dataset.i18nNs) currentTitle.dataset.i18nNs = title.dataset.i18nNs;
        else delete currentTitle.dataset.i18nNs;
      }
      document.title = titleKey && window.NabdaI18n
        ? window.NabdaI18n.t(titleKey, { ns: title.dataset.i18nNs || 'common' }) : next.title;
      if (mode === 'push') history.pushState({ adminNavigation: true }, '', url);
      renderedKey = pageKey(url);
      for (const source of pageScripts) {
        if (current !== sequence) return;
        await loadScript(source, base);
        if (window.CarePlusPending) {
          const pending = window.CarePlusPending;
          window.CarePlusPending = null;
          await pending;
        }
      }
      if (current !== sequence) return;
      const hash = new URL(url, location.href).hash;
      if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
      else {
        window.scrollTo(0, 0);
        const heading = document.querySelector('.page-content .welcome-row h2, .page-content h1, .page-content .profile-title h2, .commission-settings h2');
        if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
      }
      // Keep the shared cache current without delaying the page transition.
      window.CarePlusData?.refresh().catch(() => {});
    } catch (error) {
      if (error.name !== 'AbortError' && current === sequence) {
        console.error('Admin navigation failed', error);
        location.assign(url);
      }
    } finally {
      preloads.forEach(link => link.remove());
      if (current === sequence) document.querySelector('.main-area')?.removeAttribute('aria-busy');
      if (ownsMount) {
        mounting = false;
        if (queued) {
          const next = queued;
          queued = null;
          navigate(next.url, next.mode);
        }
      }
    }
  }
  function start() {
    if (started) return;
    started = true;
    document.addEventListener('click', event => {
      const link = event.target.closest?.('a[href]');
      if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
          || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
      const url = new URL(link.href);
      if (url.origin !== location.origin || !/^\/admin(?:\/|$)/i.test(url.pathname)) return;
      if (pageKey(url) === pageKey(location.href)) {
        if (url.hash === location.hash) {
          event.preventDefault();
          if (link.closest('.side-nav')) window.scrollTo(0, 0);
        }
        return;
      }
      event.preventDefault();
      navigate(url.href, 'push');
    });
    window.addEventListener('popstate', () => {
      if (pageKey(location.href) === renderedKey) return;
      if (/^\/admin(?:\/|$)/i.test(location.pathname)) navigate(location.href, 'pop');
      else location.reload();
    });
  }
  window.NabdaAdminNavigation = { markScript, recordScript, onDispose, start, get started() { return started; } };
})();
