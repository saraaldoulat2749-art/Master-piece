import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import i18next from "i18next";

const source = readFileSync("wwwroot/js/controllers/shared/i18n.js", "utf8");

async function initializePage(path, language) {
  const instance = i18next.createInstance();
  const backend = {
    type: "backend",
    init() {},
    read(locale, namespace, callback) {
      try {
        callback(null, JSON.parse(readFileSync(`wwwroot/i18n/${locale}/${namespace}.json`, "utf8")));
      } catch (error) { callback(error, false); }
    }
  };
  const detector = { type: "languageDetector", init() {}, detect: () => language, cacheUserLanguage() {} };
  const document = {
    readyState: "complete", nodeType: 9, cookie: "",
    documentElement: { dataset: {}, style: {}, lang: language },
    body: {}, querySelector: () => null, querySelectorAll: () => []
  };
  const window = {
    i18next: instance, i18nextHttpBackend: backend, i18nextBrowserLanguageDetector: detector,
    addEventListener() {}, dispatchEvent() {}
  };
  const context = {
    window, document, location: { pathname: path, hostname: "test.local", protocol: "http:" },
    localStorage: { setItem() {}, getItem: () => language },
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    MutationObserver: class { observe() {} },
    CustomEvent: class {}, Intl, console
  };
  vm.runInNewContext(source, context);
  await window.NabdaI18nInitialize();
  return window;
}

test("checkout loads store translations and translates known products without changing source data", async () => {
  const window = await initializePage("/Patient/Basket/Checkout", "ar");
  assert.equal(window.NabdaI18n.feature, "store");
  assert.equal(window.NabdaI18n.t("checkout"), "إتمام الشراء");
  const product = { name: "Medical Wipes", description: "Convenient pack of disposable cleansing wipes.", price: 3.5 };
  const localized = window.NabdaI18n.storeProduct(product);
  assert.equal(localized.name, "مناديل طبية");
  assert.notEqual(localized.description, product.description);
  assert.equal(localized.price, product.price);
  assert.equal(product.name, "Medical Wipes");
  const custom = { name: "Custom item", description: "Custom description" };
  assert.equal(window.NabdaI18n.storeProduct(custom).name, custom.name);
  await window.i18next.changeLanguage("en");
  assert.equal(window.NabdaI18n.storeProduct(product).name, product.name);
});

test("specialty labels translate both ways without changing unknown values", async () => {
  const window = await initializePage("/Patient/Appointments/Index", "ar");
  assert.equal(window.NabdaI18n.medicalSpecialty("ENT"), "الأنف والأذن والحنجرة");
  assert.equal(window.NabdaI18n.medicalSpecialty("Ophthalmology"), "طب العيون");
  assert.equal(window.NabdaI18n.medicalSpecialty("Unlisted specialty"), "Unlisted specialty");
  await window.i18next.changeLanguage("en");
  assert.equal(window.NabdaI18n.medicalSpecialty("طب العيون"), "Ophthalmology");
});
