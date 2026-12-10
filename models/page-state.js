/* Temporary UI state only. Never reads or writes browser storage. */
(() => {
  function state() {
    const values = new Map();
    return Object.freeze({
      get length() { return values.size; },
      key(index) { return [...values.keys()][index] ?? null; },
      getItem(key) { return values.get(String(key)) ?? null; },
      setItem(key, value) { values.set(String(key), String(value)); },
      removeItem(key) { values.delete(String(key)); },
      clear() { values.clear(); }
    });
  }
  window.CarePlusPageState = Object.freeze({ values: state(), session: state() });
})();
