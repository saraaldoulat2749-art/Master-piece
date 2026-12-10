/* Transient drafts live in the server session; signed-in baskets persist in SQL Server. */
(() => {
  const persistent = key => /^(careplusCart|careplusCheckoutDraft|careplusLatestOrder|careplusStoreFavorites|careplusPharmacy|careplusCare|careplusElderly)/.test(key);
  const values = new Map();
  const send = (method, body) => window.CarePlusApi.request('/api/user/state', {method, body});
  let writes = Promise.resolve();
  window.CarePlusPending = send('GET').then(saved => Object.entries(saved).forEach(([key,value]) => values.set(key,value)));
  function persist(key, value) {
    writes = writes.catch(() => {}).then(() => send('POST', {key, value}));
    writes.catch(error => window.dispatchEvent(new CustomEvent('careplus:save-error', {detail: error.message})));
  }
  function state() {
    return Object.freeze({
      get length() { return values.size; },
      key(index) { return [...values.keys()][index] ?? null; },
      getItem(key) { return values.get(String(key)) ?? null; },
      setItem(key, value) {
        key = String(key); value = String(value);
        if (persistent(key)) persist(key, value);
        values.set(key, value);
      },
      removeItem(key) {
        key = String(key);
        if (persistent(key)) persist(key, null);
        values.delete(key);
      },
      clear() { for (const key of [...values.keys()]) this.removeItem(key); }
    });
  }
  window.CarePlusPageState = Object.freeze({ values: state(), session: state(), flush: () => writes });
})();
