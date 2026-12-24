import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const listeners = new Map();
function link() {
  let badge;
  const attributes = {};
  return {
    querySelector: () => badge,
    append: element => { badge = element; },
    setAttribute: (name, value) => { attributes[name] = value; },
    get badge() { return badge; },
    attributes
  };
}
const cart = link(), favorites = link();
let visible = true, observer, requests = 0;
let saved = {
  careplusCart: JSON.stringify([{ quantity: 2 }, { quantity: 3 }]),
  careplusStoreFavorites: JSON.stringify(['1', '2', '2'])
};
const document = {
  documentElement: { lang: 'en' },
  querySelector: () => visible ? {} : null,
  querySelectorAll: selector => [selector.includes('cart=open') ? cart : favorites],
  createElement: () => ({ setAttribute() {} })
};
const window = {
  CarePlusPageState: { flush: async () => {} },
  CarePlusApi: { request: async () => { requests++; return saved; } },
  addEventListener: (type, handler) => listeners.set(type, handler)
};
class MutationObserver {
  constructor(callback) { observer = callback; }
  observe() {}
}
const source = await readFile(new URL('../wwwroot/js/controllers/shared/navbar-counts.js', import.meta.url), 'utf8');
vm.runInNewContext(source, { window, document, MutationObserver });
const settle = () => new Promise(resolve => setImmediate(resolve));
await settle();
assert.equal(cart.badge.textContent, '5');
assert.equal(favorites.badge.textContent, '2');
assert.equal(cart.badge.hidden, false);

const change = (key, value) => listeners.get('careplus:store-tools-changed')({ detail: { key, value } });
change('careplusCart', JSON.stringify([{ quantity: 105 }]));
assert.equal(cart.badge.textContent, '99+');
change('careplusStoreFavorites', null);
assert.equal(favorites.badge.hidden, true);
document.documentElement.lang = 'ar';
listeners.get('nabda:languagechanged')();
assert.equal(cart.attributes['aria-description'], 'السلة · 105');

saved = { careplusCart: '[]', careplusStoreFavorites: '["3"]' };
listeners.get('careplus:store-tools-refresh')();
await settle();
assert.equal(cart.badge.hidden, true);
assert.equal(favorites.badge.textContent, '1');
assert.ok(requests >= 2);
visible = false;
observer([{ type: 'attributes', target: { matches: () => true }, addedNodes: [] }]);
assert.equal(favorites.badge.hidden, true);
console.log('PASS: navbar cart and favorites counts, updates, localization and sign-out');
