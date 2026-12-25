/* Shared browser i18n uses i18next, with separate feature namespaces under /i18n/{en|ar}. */
(() => {
  const supported = ["en", "ar"];
  const normalizeLanguage = value => String(value || "").toLowerCase().startsWith("ar") ? "ar" : "en";
  const pageNamespace = () => {
    const path = location.pathname.toLowerCase();
    if (path.includes("/footer/") || path.includes("/nav/")) return "common";
    if (path.includes("/contact/") || path.includes("/admin/contactmessages/")) return "contact";
    if (path.includes("/admin")) return "admin";
    if (path.includes("/auth") || path.includes("/log%20in") || path.includes("/log in")) return "auth";
    if (path.includes("/ai/")) return "ai";
    // Service detail routes include words such as "appointments" in their
    // path, but their copy lives in services.json, not appointments.json.
    if (path.includes("/services/")) return "services";
    if (path.includes("/appointments") || path.includes("/book/")) return "appointments";
    if (path.startsWith("/payment/") || path.startsWith("/patient/payment/")) return "ai";
    if (path.includes("/pharmacy/")) return "pharmacy";
    if (path.includes("/store/") || path.startsWith("/patient/basket/")) return "store";
    if (path.includes("/carerequests/") || path.includes("/elederly/")) return "care";
    if (path.includes("/profile/")) return "profile";
    if (path.includes("/doctor/")) return "doctor";
    if (path.includes("/nurse/")) return "nurse";
    if (path.includes("/professionalverification/") || path.startsWith("/verification/")) return "verification";
    if (path.includes("/nav/")) return "common";
    return "home";
  };
  const feature = pageNamespace();
  const adminPage = location.pathname.toLowerCase().includes("/admin");
  const customerTranslations = ["pharmacy", "profile"].includes(feature);
  let changing = false;
  let observer;
  let legacyEnglishText = new Map();

  function belongsToAssistantWidget(element) {
    return !!element && element.nodeType === Node.ELEMENT_NODE
      && (element.matches?.(".nabda-assistant") || element.closest?.(".nabda-assistant"));
  }

  function buildLegacyTextIndex() {
    for (const namespace of new Set(["common", feature, ...(customerTranslations ? ["customer"] : []), ...(adminPage ? ["admin", "admin-ui"] : [])])) {
      const bundle = window.i18next?.getResourceBundle("en", namespace);
      if (!bundle) continue;
      const visit = (value, prefix = "") => Object.entries(value).forEach(([key, child]) => {
        const path = prefix ? `${prefix}.${key}` : key;
        if (child && typeof child === "object" && !Array.isArray(child)) visit(child, path);
        else if (typeof child === "string" && child.trim()) legacyEnglishText.set(child.trim(), { key: path, ns: namespace });
      });
      visit(bundle);
    }
  }

  function tagLegacyCommonText(root = document) {
    if (!legacyEnglishText.size) buildLegacyTextIndex();
    if (!legacyEnglishText.size) return;
    const elements = [];
    if (root.nodeType === Node.ELEMENT_NODE) elements.push(root);
    root.querySelectorAll?.("*").forEach(element => elements.push(element));
    for (const element of elements) {
      if (belongsToAssistantWidget(element)) continue;
      if (/^(SCRIPT|STYLE|NOSCRIPT|SVG|PATH)$/.test(element.tagName)) continue;
      if (element.closest("[data-i18n-dynamic]")) continue;
      // Admin scripts update status labels in place. Re-tag changed labels instead
      // of restoring the translation key attached to the previous status.
      if (adminPage && element.hasAttribute("data-i18n-legacy") &&
          element.dataset.i18nLegacyText !== undefined && element.textContent !== element.dataset.i18nLegacyText) {
        element.removeAttribute("data-i18n");
        element.removeAttribute("data-i18n-ns");
        element.removeAttribute("data-i18n-legacy");
        delete element.dataset.i18nLegacyText;
      }
      if (element.hasAttribute("data-i18n")) continue;
      // Legacy Razor labels often contain an input/select child. Wrap matching
      // direct text nodes so translating the label never replaces its controls.
      for (const node of [...element.childNodes]) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        const raw = node.nodeValue || "";
        const englishText = raw.trim();
        const key = englishText && legacyEnglishText.get(englishText);
        if (!key) continue;
        if (!element.children.length && !element.hasAttribute("data-i18n")) {
          element.dataset.i18nNs = key.ns;
          element.setAttribute("data-i18n", key.key);
          if (adminPage) element.setAttribute("data-i18n-legacy", "");
          continue;
        }
        const match = raw.match(/^\s*/)?.[0] || "";
        const trailing = raw.match(/\s*$/)?.[0] || "";
        const span = document.createElement("span");
        span.dataset.i18nNs = key.ns;
        span.setAttribute("data-i18n", key.key);
        if (adminPage) span.setAttribute("data-i18n-legacy", "");
        node.replaceWith(document.createTextNode(match), span, document.createTextNode(trailing));
      }
      for (const attribute of ["placeholder", "title", "aria-label", "alt", "content"]) {
        if (element.hasAttribute(`data-i18n-${attribute}`)) continue;
        const text = element.getAttribute(attribute)?.trim();
        const key = text && legacyEnglishText.get(text);
        if (key) { element.dataset.i18nNs = key.ns; element.setAttribute(`data-i18n-${attribute}`, key.key); }
      }
    }
  }

  function setCultureCookie(language) {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `.AspNetCore.Culture=c=${language}|uic=${language}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    document.cookie = `i18nextLng=${language}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }

  function translateElement(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE || belongsToAssistantWidget(element) || !window.i18next?.isInitialized) return;
    if (element.hasAttribute("data-i18n-dynamic")) return;
    const textKey = element.getAttribute("data-i18n");
    if (textKey) {
      // Keep the submitted value stable when translating an implicit option.
      if (element.tagName === "OPTION" && !element.hasAttribute("value")) element.value = element.textContent.trim();
      let interpolationOptions = {};
      if (element.hasAttribute("data-i18n-options")) {
        try { interpolationOptions = JSON.parse(element.getAttribute("data-i18n-options") || "{}"); }
        catch (error) { if (window.NabdaI18n?.isDevelopment) console.warn("Invalid data-i18n-options", error); }
      }
      const value = window.i18next.t(textKey, { ns: element.dataset.i18nNs || undefined, ...interpolationOptions });
      if (element.hasAttribute("data-i18n-legacy")) element.dataset.i18nLegacyText = String(value);
      if (value === textKey && window.NabdaI18n?.isDevelopment) console.warn(`[i18n] Missing key: ${textKey}`);
      else if (String(value) !== element.textContent) element.textContent = String(value);
    }
    for (const attribute of ["placeholder", "title", "aria-label", "alt", "content"]) {
      const key = element.getAttribute(`data-i18n-${attribute}`);
      if (!key) continue;
      const value = window.i18next.t(key, { ns: element.dataset.i18nNs || undefined });
      if (value !== key) element.setAttribute(attribute, String(value));
      else if (window.NabdaI18n?.isDevelopment) console.warn(`[i18n] Missing key: ${key}`);
    }
    const promptKey = element.getAttribute("data-i18n-prompt");
    if (promptKey) element.dataset.prompt = String(window.i18next.t(promptKey, { ns: element.dataset.i18nNs || undefined }));
  }

  function translateTree(root = document) {
    tagLegacyCommonText(root);
    if (root.nodeType === Node.ELEMENT_NODE) translateElement(root);
    root.querySelectorAll?.("[data-i18n], [data-i18n-placeholder], [data-i18n-title], [data-i18n-aria-label], [data-i18n-alt], [data-i18n-content], [data-i18n-value]")
      .forEach(translateElement);
    formatMarked(root);
    const title = document.querySelector("title[data-i18n]");
    if (title) document.title = title.textContent || document.title;
  }

  function formatMarked(root = document) {
    if (adminPage && window.NabdaI18n?.medicalSpecialty) {
      const specialties = [];
      if (root.nodeType === Node.ELEMENT_NODE && root.hasAttribute("data-medical-specialty")) specialties.push(root);
      root.querySelectorAll?.("[data-medical-specialty]").forEach(node => specialties.push(node));
      for (const node of specialties) {
        const value = window.NabdaI18n.medicalSpecialty(node.dataset.medicalSpecialty);
        if (node.textContent !== value) node.textContent = value;
      }
    }
    const nodes = [];
    if (root.nodeType === Node.ELEMENT_NODE && !belongsToAssistantWidget(root) && root.hasAttribute("data-format")) nodes.push(root);
    root.querySelectorAll?.("[data-format]").forEach(node => {
      if (!belongsToAssistantWidget(node)) nodes.push(node);
    });
    for (const node of nodes) {
      const kind = node.dataset.format;
      const raw = node.dataset.formatValue ?? node.getAttribute("datetime") ?? node.dataset.value ?? node.textContent.trim();
      if (!node.dataset.formatValue) node.dataset.formatValue = raw;
      const language = normalizeLanguage(window.i18next?.language);
      const locale = language === "ar" ? "ar-JO-u-nu-latn" : "en-JO";
      let formatted = raw;
      if (kind === "number" || kind === "currency") {
        const value = Number(raw);
        if (Number.isFinite(value)) {
          let numberOptions = {};
          if (node.dataset.formatOptions) {
            try { numberOptions = JSON.parse(node.dataset.formatOptions); }
            catch (error) { if (window.NabdaI18n?.isDevelopment) console.warn("Invalid data-format-options", error); }
          }
          formatted = new Intl.NumberFormat(locale, kind === "currency" ? { style: "currency", currency: "JOD", currencyDisplay: "code", minimumFractionDigits: 2 } : numberOptions).format(value);
        }
      } else if (["date", "time", "datetime"].includes(kind)) {
        const date = new Date(raw);
        if (Number.isFinite(date.getTime())) {
          const options = kind === "date" ? { dateStyle: "medium" } : kind === "time" ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" };
          formatted = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Amman", ...options }).format(date);
        }
      }
      if (node.textContent !== formatted) node.textContent = formatted;
      node.dir = "auto";
    }
  }

  function addSwitcher() {
    const navActions = document.querySelector('.careplus-navbar__actions');
    const host = navActions?.querySelector('.careplus-navbar__quick-actions') || navActions;
    if (!host) return;
    const buttons = [...document.querySelectorAll('.nabda-language-switcher')];
    let button = buttons.shift();
    buttons.forEach(duplicate => duplicate.remove());
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'nabda-language-switcher';
      button.setAttribute('data-i18n-switcher', 'true');
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="2" y="3" width="14" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="m5.6 13 3.4-7 3.4 7M7 10.5h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><rect x="11" y="11" width="11" height="11" rx="2" fill="currentColor" stroke="none"/><text x="16.5" y="19.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="10" font-weight="700" style="fill:#142b3c;stroke:none">ع</text></svg>';
    }
    if (!button.dataset.i18nBound) {
      button.dataset.i18nBound = "true";
      button.addEventListener('click', async () => {
        if (changing) return;
        changing = true;
        const next = normalizeLanguage(window.i18next.language) === 'ar' ? 'en' : 'ar';
        try { await window.i18next.changeLanguage(next); } finally { changing = false; }
      });
    }
    button.classList.remove('is-floating');
    if (button.parentElement !== host) host.append(button);
    button.querySelector('.admin-language-label')?.remove();
    updateSwitcher();
  }

  function updateSwitcher() {
    const language = normalizeLanguage(window.i18next?.language);
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.documentElement.dataset.language = language;
    document.querySelectorAll(".nabda-language-switcher").forEach(button => {
      const key = language === "ar" ? "language.switchToEnglish" : "language.switchToArabic";
      const label = window.i18next?.t(key, { ns: "common" }) || key;
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
      const text = button.querySelector(".admin-language-label");
      if (text && text.textContent !== label) text.textContent = label;
      button.setAttribute("lang", language === "ar" ? "en" : "ar");
      button.setAttribute("dir", "auto");
      button.dataset.targetLanguage = language === "ar" ? "en" : "ar";
    });
  }

  function updateLocale(language) {
    const locale = normalizeLanguage(language);
    try { localStorage.setItem("i18nextLng", locale); } catch { /* language still applies when browser storage is restricted */ }
    setCultureCookie(locale);
    translateTree(document);
    updateSwitcher();
    window.dispatchEvent(new CustomEvent("nabda:languagechanged", { detail: { language: locale } }));
  }

  function initialize() {
    const ready = document.readyState === "loading"
      ? new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, { once: true }))
      : Promise.resolve();
    return ready.then(() => new Promise((resolve, reject) => {
      const development = location.hostname === "localhost" || location.hostname === "127.0.0.1";
      window.NabdaI18n = {
        feature,
        isDevelopment: development,
        t: (key, options) => window.i18next.t(key, { ns: options?.ns || feature, ...options }),
        storeProduct: product => {
          if (!product || normalizeLanguage(window.i18next.language) !== "ar") return product;
          const catalog = window.i18next.getResourceBundle("ar", "store-catalog") || {};
          return { ...product,
            name: catalog.names?.[product.name] || product.name,
            description: catalog.descriptions?.[product.description] || product.description
          };
        },
        medicalSpecialty: value => {
          if (!value) return value;
          const normalize = window.NabdaI18n.normalizeSearch;
          const query = normalize(value);
          const names = window.i18next.getResourceBundle("en", "common")?.medicalSpecialties || {};
          const aliases = {
            "الطب العام": "General Medicine",
            "طبيب عام": "General Practitioner",
            "طب الأسرة": "Family Medicine",
            "أمراض القلب": "Cardiology",
            "طب الأسنان": "Dentistry",
            "طب الأطفال": "Pediatrics",
            "جراحة العظام": "Orthopedics",
            "أمراض النساء": "Gynecology",
            "الأمراض الجلدية": "Dermatology",
            "الأنف والأذن والحنجرة": "ENT",
            "الطب الباطني": "Internal Medicine",
            "طب الأعصاب": "Neurology",
            "طب العيون": "Ophthalmology",
            "الطب النفسي": "Psychiatry",
            "طب المسالك البولية": "Urology",
            "طب الغدد الصماء": "Endocrinology",
            "طب الأورام": "Oncology",
            "الأشعة": "Radiology",
            "طب الطوارئ": "Emergency Medicine",
            "الرعاية التمريضية": "Nursing Care",
            "الرعاية المنزلية": "Home Care",
            "مرافقة المستشفى والعيادة": "Hospital & Clinic Companion",
            "gp": "General Practitioner", "الطب العام": "General Medicine", "طب عام": "General Medicine",
            "طب الاسرة": "Family Medicine", "family practice": "Family Medicine",
            "طب العظام": "Orthopedics", "orthopaedics": "Orthopedics",
            "طب النساء": "Gynecology", "طب الجلدية": "Dermatology",
            "طب القلب": "Cardiology", "طب الاسنان": "Dentistry", "الاسنان": "Dentistry",
            "الاطفال": "Pediatrics", "الجلدية": "Dermatology",
            "ear nose and throat": "ENT", "otolaryngology": "ENT",
            "nursing": "Nursing Care", "رعاية تمريضية": "Nursing Care"
          };
          const alias = Object.entries(aliases).find(([key]) => normalize(key) === query)?.[1];
          const name = alias || Object.keys(names).find(key => normalize(key) === query || normalize(names[key]) === query);
          const localized = window.i18next.getResourceBundle(normalizeLanguage(window.i18next.language), "common")?.medicalSpecialties;
          return name && names[name] ? (localized?.[name] || name) : value;
        },
        customer: (key, options = {}) => window.i18next.t(key, { ...options, ns: "customer", interpolation: { escapeValue: false } }),
        customerLabel: value => {
          const bundle = window.i18next.getResourceBundle("en", "customer") || {};
          const key = Object.keys(bundle).find(item => bundle[item] === value && !bundle[item].includes("{{"));
          return key ? window.i18next.t(key, { ns: "customer" }) : value;
        },
        normalizeSearch: value => String(value || "").normalize("NFKC").toLocaleLowerCase()
          .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\u064B-\u065F\u0670\u0640]/g, "").trim(),
        matchesSearch: (query, ...values) => {
          const normalize = window.NabdaI18n.normalizeSearch;
          const normalizedQuery = normalize(query);
          return !normalizedQuery || values.some(value => normalize(value).includes(normalizedQuery));
        },
        formatCount: (kind, count) => window.i18next.t(`counts.${kind}`, { ns: "common", count: Number(count) || 0, countFormatted: new Intl.NumberFormat(normalizeLanguage(window.i18next.language) === "ar" ? "ar-JO-u-nu-latn" : "en-JO").format(Number(count) || 0) }),
        localizeNotification: (title, message) => {
          const normalize = value => String(value || "").trim().toLocaleLowerCase().replace(/\s+/g, " ");
          const sourceTitle = normalize(title);
          const sourceMessage = normalize(message);
          const titles = {
            "new contact message": "contactNew", "contact reply": "contactReply",
            "professional registration started": "professionalStarted", "professional verification requested": "verificationRequested", "application reviewed": "applicationReviewed",
            "new appointment request": "appointmentRequested", "appointment updated": "appointmentUpdated", "new care request": "careRequested", "care request updated": "careUpdated",
            "store order created": "storeCreated", "new store order": "storeNew", "store order cancelled": "storeCancelled", "store order updated": "storeUpdated",
              "new pharmacy order": "pharmacyNew", "pharmacy order updated": "pharmacyUpdated", "invoice ready": "invoiceReady"
          };
          const titleKey = titles[sourceTitle];
          // Unknown notification types can contain information supplied by the
          // existing workflow. Preserve it for the authorized recipient.
          if (!titleKey) return { title: String(title || ""), message: String(message || "") };
          const roles = { doctor: "doctor", nurse: "nurse", pharmacy: "pharmacy", customer: "patient", patient: "patient" };
          const roleMatch = sourceMessage.match(/\b(doctor|nurse|pharmacy|patient|customer)\b/);
          const statusMatch = String(message || "").match(/\b(Pending|Accepted|Confirmed|Rejected|Cancelled|Completed|Preparing|Out for Delivery|Delivered|Approved)\b/i);
          const statusKeys = { pending: "pending", accepted: "accepted", confirmed: "confirmed", rejected: "rejected", cancelled: "cancelled", completed: "completed", preparing: "preparing", "out for delivery": "outForDelivery", delivered: "delivered", approved: "approved" };
          const statusKey = statusMatch && statusKeys[statusMatch[1].toLowerCase()];
          const reference = String(message || "").match(/(?:Store order|order)\s+([A-Z0-9-]+)/i)?.[1] || "";
          const options = { ns: "common", role: roleMatch ? window.i18next.t(`roles.${roles[roleMatch[1].toLowerCase()]}`, { ns: "common" }) : "", status: statusKey ? window.i18next.t(`status.${statusKey}`, { ns: "common" }) : statusMatch?.[1] || "", reference };
          return { title: window.i18next.t(`notifications.titles.${titleKey}`, { ns: "common" }), message: window.i18next.t(`notifications.messages.${titleKey}`, options) };
        },
        formatNumber: (value, options = {}) => new Intl.NumberFormat(normalizeLanguage(window.i18next.language) === "ar" ? "ar-JO-u-nu-latn" : "en-JO", options).format(Number(value) || 0),
        formatCurrency: value => new Intl.NumberFormat(normalizeLanguage(window.i18next.language) === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { style: "currency", currency: "JOD", currencyDisplay: "code", minimumFractionDigits: 2 }).format(Number(value) || 0),
        formatDate: (value, options = {}) => new Intl.DateTimeFormat(normalizeLanguage(window.i18next.language) === "ar" ? "ar-JO-u-nu-latn" : "en-GB", { timeZone: "Asia/Amman", ...options }).format(new Date(value))
      };
      window.i18next
        .use(window.i18nextHttpBackend)
        .use(window.i18nextBrowserLanguageDetector)
        .init({
          fallbackLng: "en",
          supportedLngs: supported,
          nonExplicitSupportedLngs: true,
          load: "languageOnly",
          ns: [...new Set(["common", feature, ...(feature === "store" ? ["store-catalog"] : []), ...(customerTranslations ? ["customer"] : []), ...(adminPage ? ["admin", "admin-ui"] : [])])],
          defaultNS: feature,
          fallbackNS: "common",
          backend: { loadPath: "/i18n/{{lng}}/{{ns}}.json?v=care-full-paid-1" },
          detection: { order: ["cookie", "localStorage", "navigator"], lookupCookie: "i18nextLng", lookupLocalStorage: "i18nextLng", caches: ["localStorage", "cookie"], convertDetectedLanguage: normalizeLanguage },
          returnNull: false,
          returnEmptyString: false,
          debug: development,
          missingKeyHandler: development ? (languages, namespace, key) => console.warn(`[i18n] Missing ${namespace}:${key}`) : undefined
        }, error => {
          if (error && development) console.error("[i18n] Initialization failed", error);
          if (error) { document.documentElement.dataset.i18nReady = "true"; reject(error); return; }
          const language = normalizeLanguage(window.i18next.language);
          window.i18next.on("languageChanged", updateLocale);
          window.addEventListener('storage', event => {
            if (event.key !== 'i18nextLng' || !event.newValue) return;
            const next = normalizeLanguage(event.newValue);
            if (next !== normalizeLanguage(window.i18next.language)) window.i18next.changeLanguage(next);
          });
          setCultureCookie(language);
          localStorage.setItem("i18nextLng", language);
          updateLocale(language);
          translateTree(document);
          addSwitcher();
          window.addEventListener("resize", addSwitcher, { passive: true });
          observer = new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
            if (node.nodeType === Node.ELEMENT_NODE) { translateTree(node); addSwitcher(); }
            else if (node.nodeType === Node.TEXT_NODE && node.parentElement) translateTree(node.parentElement);
          })));
          observer.observe(document.body, { childList: true, subtree: true });
          document.documentElement.dataset.i18nPending = "false";
          document.documentElement.dataset.i18nReady = "true";
          document.documentElement.style.visibility = "";
          resolve(window.NabdaI18n);
        });
    }));
  }
  window.NabdaI18nInitialize = initialize;
})();
