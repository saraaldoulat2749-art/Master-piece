const services = {
  appointments: { key: "appointments", next: "/Patient/Appointments/Index" },
  medicine: { key: "medicine", next: "/Pharmacy/Search/Index" },
  store: { key: "store", next: "/Store/Index" },
  elderly: { key: "elderly", next: "/CareRequests/Index" }
};

const data = services[document.body.dataset.service];
if (data) {
  const escape = value => { const node = document.createElement("div"); node.textContent = value; return node.innerHTML; };
  const t = key => window.NabdaI18n?.t(key.startsWith("details.") ? key : `details.${key}`, { ns: "services" }) || key;
  const serviceUrl = new URL(data.next, document.baseURI);
  const loginUrl = new URL("/Auth/Login", document.baseURI);
  loginUrl.searchParams.set("returnTo", serviceUrl.href);
  function render() {
    const serviceKey = `details.${data.key}`;
    const title = t(`${serviceKey}.title`);
    const purpose = t(`${serviceKey}.purpose`);
    const features = [0, 1, 2].map(index => t(`${serviceKey}.features.${index}`));
    document.title = `${title} | Nabda | نبضة`;
    let description = document.querySelector('meta[name="description"]');
    if (!description) { description = document.createElement("meta"); description.name = "description"; document.head.append(description); }
    description.content = purpose;
    document.getElementById("detail-content").innerHTML = `<a class="crumb" href="/Services/Index">${escape(t("backToServices"))}</a><section class="detail-hero"><span class="eyebrow">${escape(t(`${serviceKey}.eyebrow`))}</span><h1>${escape(title)}</h1><p>${escape(purpose)}</p><div class="actions"><a class="button primary" href="${loginUrl.href}">${escape(t("login"))}</a><a class="button secondary" href="/Services/Index">${escape(t("exploreOther"))}</a></div></section><section class="description-grid"><article class="info-card"><h2>${escape(t("purposeHeading"))}</h2><p>${escape(purpose)}</p></article><article class="info-card"><h2>${escape(t("featuresHeading"))}</h2><ul>${features.map(item => `<li>${escape(item)}</li>`).join("")}</ul></article><article class="info-card"><h2>${escape(t("howHeading"))}</h2><p>${escape(t(`${serviceKey}.how`))}</p></article></section><section class="how"><h2>${escape(t("usingHeading"))}</h2><p>${escape(t("publicDetails"))}</p></section><p class="access-note"><strong>${escape(t("availabilityLabel"))}</strong> ${escape(t("availabilityNote"))}</p>`;
    const serviceAction = document.querySelector("#detail-content .button.primary");
    // Browsing the store and medicine search is public. Booking routes enforce
    // patient sign-in on the server before any request can be submitted.
    if (serviceAction && (["medicine", "store", "elderly"].includes(data.key) || window.CarePlusAuth?.hasDemoSession())) {
      serviceAction.href = serviceUrl.href;
      serviceAction.textContent = t("open");
    }
  }
  // Translation bundles and the authenticated account load asynchronously.
  // Wait for both before selecting the CTA label and destination.
  Promise.allSettled([
    window.NabdaI18nReady || Promise.resolve(),
    window.CarePlusAuthReady || Promise.resolve(),
    window.CarePlusPending || Promise.resolve()
  ]).then(render);
  window.addEventListener("nabda:languagechanged", render);
}
