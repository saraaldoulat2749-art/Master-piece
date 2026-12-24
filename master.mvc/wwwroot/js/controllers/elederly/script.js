const footerContainer = document.getElementById("footer-container");

fetch("/Footer/Index?v=footer-hearts-removed-1")
  .then(response => {
    if (!response.ok) throw new Error(`Footer request failed: ${response.status}`);
    return response.text();
  })
  .then(html => { footerContainer.innerHTML = html; })
  .catch(error => console.error("Could not load Nabda | نبضة footer:", error));

// Reveal page sections as they enter view, while honoring the visitor's motion preference.
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const revealItems = document.querySelectorAll(
  ".elderly-hero .hero-content, .elderly-hero .hero-art, .intro-strip > div, .section-heading, .service-choice, .care-notice, .approach-copy, .steps-list article"
);

if (!reduceMotion && "IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });

  revealItems.forEach(item => {
    item.classList.add("reveal-on-scroll");
    revealObserver.observe(item);
  });
}

const form = document.getElementById("care-form");
if (form) {
  const careText = (key, options) => window.NabdaI18n?.t(key, { ns: "care", ...options }) || key;
  const isHome = form.dataset.service === "home";
  let submitting = false;
  let quotedNurse = null;
  const duration = form.elements.namedItem("duration");
  const tripOption = form.elements.namedItem("tripOption");
  const money = amount => new Intl.NumberFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { style: "currency", currency: "JOD", currencyDisplay: "code", minimumFractionDigits: 2 }).format(Number(amount) || 0);
  function showRequestSuccess(message) {
    let dialog = document.getElementById("careRequestSuccessDialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "careRequestSuccessDialog";
      dialog.className = "care-request-success-dialog";
      dialog.innerHTML = '<div class="success-dialog-card"><button class="success-dialog-close" type="button" aria-label="Close" data-i18n-aria-label="close">&times;</button><span class="success-dialog-icon" aria-hidden="true">&#10003;</span><p class="eyebrow" data-i18n="requestEyebrow">NABDA | نبضة REQUEST</p><h2 data-i18n="requestSentSuccessfully">Request sent successfully</h2><p class="success-dialog-message"></p><div class="success-dialog-actions"><button class="success-dialog-secondary" type="button" data-i18n="close">Close</button><a class="success-dialog-primary" href="/Patient/Profile/Index?tab=care" data-i18n="viewMyCareRequests">View my care requests</a></div></div>';
      dialog.querySelectorAll("[data-i18n], [data-i18n-aria-label]").forEach(element => { element.dataset.i18nNs = "care"; });
      document.body.append(dialog);
      dialog.querySelectorAll(".success-dialog-close, .success-dialog-secondary").forEach(button => button.addEventListener("click", () => dialog.close()));
      dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    }
    dialog.querySelector(".success-dialog-message").textContent = message;
    if (!dialog.open) dialog.showModal();
  }
  function updateEstimate() {
    const hours = Math.max(0, Number(duration.value) || 0);
    const base = hours * Number(quotedNurse?.hourlyRate || 0);
    const returnFee = 0;
    const rate = Number(window.CarePlusPharmacy?.settings().careProviderRates?.[quotedNurse?.nurseId] ?? window.CarePlusPharmacy?.settings().careCommissionRate ?? 20);
    const commission = Math.round(base * rate) / 100;
    const total = base + returnFee;
    document.getElementById("base-label").textContent = hours>0?careText("serviceDuration", { service: careText(isHome ? "homeCare" : "companionService"), duration: careText("hoursLabel", { count: hours }) }):careText("selectVisitDuration");
    document.getElementById("base-price").textContent = quotedNurse&&hours>0?money(base):'—';
    document.getElementById("return-fee-row").hidden = returnFee === 0;
    document.getElementById("return-fee").textContent = money(returnFee);
    document.getElementById("care-commission-rate").textContent = rate.toFixed(2).replace(/\.00$/, "");
    document.getElementById("care-commission-amount").textContent = quotedNurse&&hours>0?money(commission):'—';
    document.getElementById("total-price").textContent = quotedNurse&&hours>0 ? money(total) : careText("chooseNurseForQuote");
    return { base, returnFee, rate, commission, total };
  }

  form.addEventListener("input", updateEstimate);
  form.addEventListener("invalid", event => {
    const field = event.target;
    if (field.validity.valueMissing) field.setCustomValidity(careText("fieldRequired"));
    else if (field.type === "email" && field.validity.typeMismatch) field.setCustomValidity(careText("invalidEmail"));
    else if (field.name?.toLowerCase().includes("phone") && field.validity.patternMismatch) field.setCustomValidity(careText("invalidPhone"));
  }, true);
  form.addEventListener("input", event => event.target.setCustomValidity?.(""));
  window.addEventListener('careplus:nurse-quote',event=>{quotedNurse=event.detail;updateEstimate();});
  form.addEventListener("change", updateEstimate);
  form.querySelectorAll('input[type="date"]').forEach(input => {
    const now = new Date();
    input.min = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const feedback=document.getElementById('form-feedback');feedback.textContent='';feedback.removeAttribute('data-error');
    if (submitting) return;
    if (!form.reportValidity()) return;
    const chosen=new Date(form.elements.namedItem('date').value+'T'+form.elements.namedItem('time').value+':00+03:00');
    if(!Number.isFinite(chosen.getTime())||chosen.getTime()<=Date.now()){
      feedback.dataset.error='true';
      const arabic=document.documentElement.lang.toLowerCase().startsWith('ar');
      feedback.lang=arabic?'ar':'en';feedback.dir=arabic?'rtl':'ltr';
      feedback.textContent=careText("visitTimeMustBeFuture");
      form.elements.namedItem('time').focus();return;
    }
    const identity = window.CarePlusPageState.session.getItem('careplusDemoIdentity');
    const customer = identity && window.CarePlusData?.list('users').find(user => user.email?.toLowerCase() === identity.toLowerCase() || user.phone === identity);
    if (!customer) { document.getElementById('form-feedback').textContent = careText('signInForCareRequest'); return; }
    submitting = true;
    let selectedNurse;
    const visitDetails = () => ({ date: form.elements.namedItem('date').value, time: form.elements.namedItem('time').value,
      duration: Number(duration.value), schedule: form.elements.namedItem('schedule')?.value || '' });
    try { selectedNurse = await window.CarePlusNursePicker.open(visitDetails(), { city: form.elements.namedItem('city').value, shift: form.elements.namedItem('shift')?.value, pricing: updateEstimate() }); }
    catch { document.getElementById('form-feedback').textContent = careText('nursePickerOpenFailed'); }
    finally { submitting = false; }
    if (selectedNurse?.selectedVisit) {
      form.elements.namedItem('date').value = selectedNurse.selectedVisit.date;
      form.elements.namedItem('time').value = selectedNurse.selectedVisit.time;
    }
    if (!selectedNurse || !form.reportValidity()) return;
    // The picker retrieves SQL availability; CreateAsync revalidates under a lock.
    quotedNurse = selectedNurse;
    const values = new FormData(form);
    const estimate = updateEstimate();
    const request = ((await window.CarePlusData?.create("careRequests", {
      client: String(values.get("customerName") || "").trim(),
      elderlyName: String(values.get("elderlyName") || "").trim(),
      phone: String(values.get("customerPhone") || "").trim(),
      email: String(values.get("email") || "").trim(),
      service: isHome ? "Home care" : "Hospital companion",
      date: String(values.get("date") || ""),
      time: String(values.get("time") || ""),
      city: String(values.get("city") || ""),
      area: String(values.get("area") || "").trim(),
      address: String(values.get("address") || values.get("pickupAddress") || "").trim(),
      pickupType: String(values.get("pickupType") || ""),
      pickupAddress: String(values.get("pickupAddress") || "").trim(),
      destination: String(values.get("destination") || "").trim(),
      destinationType: String(values.get("destinationType") || ""),
      tripOption: String(values.get("tripOption") || ""),
      waitAppointment: String(values.get("waitAppointment") || ""),
      insideFacility: String(values.get("insideFacility") || ""),
      schedule: String(values.get("schedule") || values.get("tripOption") || ""),
      shift: String(values.get("shift") || ""),
      tasks: values.getAll("tasks"),
      notes: String(values.get("instructions") || "").trim(),
      duration: Number(duration.value) || 1,
      estimatedBaseAmount: estimate.base,
      estimatedReturnFee: estimate.returnFee,
      careCommissionRate: estimate.rate,
      careCommissionAmount: estimate.commission,
      estimatedTotal: estimate.total,
      totalPrice: Math.round(estimate.total * 100) / 100,
      depositAmount: Math.round(estimate.total * 20) / 100,
      remainingBalance: Math.max(0, Math.round(estimate.total * 100) / 100 - Math.round(estimate.total * 20) / 100),
      depositRate: 0.2,
      currency: "JOD",
      paymentStatus: "Unpaid",
      paymentMode: "demo",
      transactionReference: null,
      status: "Requested", source: "user-request", bookingFlow: "nurse-first",
      assignedNurseId: selectedNurse.nurseId, assignedNurseName: selectedNurse.name,
      userId: window.CarePlusData?.list("users").find(user => user.email?.toLowerCase() === window.CarePlusPageState.session.getItem("careplusDemoIdentity")?.toLowerCase() || user.phone === window.CarePlusPageState.session.getItem("careplusDemoIdentity"))?.id || ""
    })));
    if (!request) {
      document.getElementById("form-feedback").textContent = careText("careRequestSaveFailed");
      return;
    }
    const submitButton = form.querySelector(".submit-button");
    submitButton.textContent = careText("submitAnotherCareRequest");
    document.getElementById("form-feedback").textContent = "";
    showRequestSuccess(careText("requestSentSummary", { name: selectedNurse.name, amount: money(Number(request.totalPrice)) }));
  });

  window.addEventListener("careplus:commission", updateEstimate);
  window.addEventListener("storage", event => { if (!event.key || event.key.includes("Commission") || event.key.includes("commission")) updateEstimate(); });
  updateEstimate();
  // Restore a saved draft only when explicitly returning to edit that request.
  if(new URLSearchParams(location.search).get('edit')==='1') {
    window.CarePlusApi.request('/api/user/state').then(state=>{const saved=JSON.parse(state.careplusCareSelection||'null');if(!saved||saved.service!==(isHome?'Home care':'Hospital companion'))return;for(const [key,value]of Object.entries(saved)){const field=form.elements.namedItem(key);if(!field)continue;if(key==='tasks'){form.querySelectorAll('[name=tasks]').forEach(box=>box.checked=value.includes(box.value));}else if(field.type==='checkbox')field.checked=Boolean(value);else if(typeof value==='string')field.value=value;}updateEstimate();}).catch(()=>{});
  }
}
