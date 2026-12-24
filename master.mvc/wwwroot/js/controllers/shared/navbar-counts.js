(() => {
  const cartKey = 'careplusCart';
  const favoritesKey = 'careplusStoreFavorites';
  const counts = { [cartKey]: 0, [favoritesKey]: 0 };
  let revision = 0;
  let active = false;
  let loading = false;

  function countItems(key, value) {
    try {
      const items = JSON.parse(value || '[]');
      if (!Array.isArray(items)) return 0;
      if (key === favoritesKey) return new Set(items.map(String)).size;
      return items.reduce((sum, item) => {
        const quantity = Number(item?.quantity);
        return sum + (Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0);
      }, 0);
    } catch { return 0; }
  }

  function paint() {
    const language = document.documentElement.lang?.startsWith('ar') ? 'ar' : 'en';
    for (const [key, selector, label] of [
      [cartKey, 'a[href*="?cart=open"]', language === 'ar' ? 'السلة' : 'Cart'],
      [favoritesKey, 'a[href*="?favorites=show"]', language === 'ar' ? 'المفضلة' : 'Favorites']
    ]) {
      document.querySelectorAll(`.careplus-navbar ${selector}`).forEach(link => {
        let badge = link.querySelector('.careplus-navbar__count');
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'careplus-navbar__count';
          badge.setAttribute('aria-hidden', 'true');
          link.append(badge);
        }
        const count = counts[key];
        const text = count > 99 ? '99+' : String(count);
        if (badge.textContent !== text) badge.textContent = text;
        badge.hidden = count === 0;
        link.setAttribute('aria-description', `${label} · ${count}`);
      });
    }
  }

  async function refresh() {
    if (!active || loading) return;
    loading = true;
    const started = revision;
    try {
      await window.CarePlusPageState?.flush();
      const values = await window.CarePlusApi.request('/api/user/state');
      if (active && revision === started) {
        counts[cartKey] = countItems(cartKey, values[cartKey]);
        counts[favoritesKey] = countItems(favoritesKey, values[favoritesKey]);
        paint();
      }
    } catch { /* Leave the last known count until the next refresh. */ }
    finally {
      loading = false;
      if (active && revision !== started) refresh();
    }
  }

  function syncNavigation() {
    const visible = !!document.querySelector('.careplus-navbar [data-authenticated-tools]:not([hidden])');
    if (visible !== active) {
      active = visible;
      revision++;
      if (active) refresh();
      else { counts[cartKey] = 0; counts[favoritesKey] = 0; }
    }
    paint();
  }
  window.addEventListener('careplus:store-tools-changed', event => {
    const { key, value } = event.detail || {};
    if (!(key in counts)) return;
    revision++;
    counts[key] = countItems(key, value);
    paint();
  });
  window.addEventListener('careplus:store-tools-refresh', () => { revision++; refresh(); });
  window.addEventListener('nabda:languagechanged', paint);
  window.addEventListener('pageshow', () => { syncNavigation(); refresh(); });
  new MutationObserver(records => {
    if (records.some(record => (record.type === 'attributes' && record.target.matches?.('[data-authenticated-tools]')) || [...record.addedNodes].some(node =>
      node.nodeType === 1 && (node.matches?.('.careplus-navbar, [data-authenticated-tools]') || node.querySelector?.('.careplus-navbar')))))
      syncNavigation();
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  syncNavigation();
})();
