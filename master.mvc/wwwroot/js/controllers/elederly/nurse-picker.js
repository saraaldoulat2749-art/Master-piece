(() => {
  const dialog = document.createElement('dialog');
  dialog.className = 'nurse-picker-dialog';
  dialog.setAttribute('aria-labelledby', 'nurse-picker-title');
  dialog.innerHTML = `<header class="nurse-picker-heading">
    <div class="nurse-picker-brand"><img src="/images/nabda-transparent-logo-v12.png?v=brand-12" alt="Nabda | نبضة"><span aria-hidden="true"></span></div>
    <div class="nurse-picker-heading-copy"><h2 id="nurse-picker-title" data-i18n="legacy043">Choose your nurse</h2><p data-i18n="nurseSelectionIntro">Review a nurse’s experience and availability before sending your request. Payment is available after acceptance.</p></div>
    <button type="button" data-close aria-label="Close nurse selection" data-i18n-aria-label="closeNurseSelection">×</button>
  </header>
  <form>
    <div class="nurse-picker-toolbar"><label><span data-i18n="sortBy">Sort by</span><select><option value="match" data-i18n="bestMatch">Best match</option><option value="experience" data-i18n="experience">Experience</option><option value="name" data-i18n="name">Name</option></select></label></div>
    <section class="nurse-picker-results"><div class="nurse-picker-list"></div><p class="nurse-picker-message" role="status"></p></section>
    <section class="nurse-picker-summary" aria-labelledby="nurse-booking-summary-title">
      <h2 id="nurse-booking-summary-title" data-i18n="bookingSummary">Booking Summary</h2>
      <div class="nurse-picker-summary-content">
        <dl class="nurse-picker-summary-details">
          <div><dt data-i18n="selectedNurse">Selected Nurse</dt><dd data-summary-nurse></dd></div>
          <div><dt data-i18n="summaryService">Service</dt><dd data-summary-service></dd></div>
          <div><dt data-i18n="summaryDuration">Duration</dt><dd data-summary-duration></dd></div>
          <div><dt data-i18n="pricePerHour">Price per Hour</dt><dd data-summary-rate></dd></div>
        </dl>
        <div class="nurse-picker-total"><span data-i18n="totalCost">Total Cost</span><strong data-total-cost></strong></div>
      </div>
      <footer class="nurse-picker-actions"><button type="button" data-close data-i18n="cancel">Cancel</button><button type="submit" data-i18n="sendCareRequest">Send Care Request</button></footer>
    </section>
  </form>`;
  dialog.querySelectorAll('[data-i18n], [data-i18n-aria-label]').forEach(element => { element.dataset.i18nNs = 'care'; });
  document.body.append(dialog);
  let resolveSelection;
  let candidates = [];
  let visit = null;
  let context = {};
  let serverNurses=[];
  const careText = (key, options) => window.NabdaI18n?.t(key, { ns: "care", ...options }) || key;
  const careMoney = value => new Intl.NumberFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { style: "currency", currency: "JOD", currencyDisplay: "code", minimumFractionDigits: 2 }).format(Number(value) || 0);
  const careNumber = value => new Intl.NumberFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO").format(Number(value) || 0);
  const careDate = value => { const date = new Date(`${value}T00:00:00+03:00`); return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { timeZone: "Asia/Amman", dateStyle: "medium" }).format(date); };
  const careTime = (dateValue, timeValue) => { const date = new Date(`${dateValue}T${String(timeValue).slice(0, 5)}:00+03:00`); return Number.isNaN(date.getTime()) ? timeValue : new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { timeZone: "Asia/Amman", timeStyle: "short" }).format(date); };
  const bookingForm=document.getElementById('care-form');
  const service=()=>bookingForm?.dataset.service==='home'?'Home care':'Hospital companion';
  async function loadNurses(request){
    const result=await window.CarePlusApi.request('/api/care-requests/available-nurses?'+new URLSearchParams({date:request.date,time:request.time,duration:request.duration,service:service()}));
    serverNurses=result.nurses;return serverNurses;
  }
  const form = dialog.querySelector('form');
  const toolbar = dialog.querySelector('.nurse-picker-toolbar');
  function updateSummary() {
    const nurse = candidates.find(item => item.nurseId === dialog.querySelector('input[name="nurse"]:checked')?.value);
    const submit = form.querySelector('[type="submit"]'); submit.disabled = !nurse;
    submit.textContent = careText('sendCareRequest');
    const specialty = nurse && (Array.isArray(nurse.specialty) ? nurse.specialty.filter(Boolean).join(', ') : String(nurse.specialty || '').trim());
    dialog.querySelector('[data-summary-nurse]').textContent = nurse?.name || careText('chooseNurse');
    dialog.querySelector('[data-summary-service]').textContent = specialty || careText('nursingCare');
    dialog.querySelector('[data-summary-duration]').textContent = careText('durationValue', { count: Number(visit?.duration || 0) });
    dialog.querySelector('[data-summary-rate]').textContent = nurse ? careText('hourlyRate', { amount: careMoney(nurse.hourlyRate || 0) }) : '—';
    dialog.querySelector('[data-total-cost]').textContent = careMoney(nurse ? Number(nurse.hourlyRate || 0) * Number(visit?.duration || 0) : 0);
    window.dispatchEvent(new CustomEvent('careplus:nurse-quote',{detail:nurse||null}));
  }
  toolbar.querySelector('select').addEventListener('change', () => renderCandidates());
  form.addEventListener('change', event => { if (event.target.name === 'nurse') updateSummary(); });
  const list = dialog.querySelector('.nurse-picker-list');
  const message = dialog.querySelector('[role="status"]');
  function eligibleNurses() {
    const data = window.CarePlusData;
    return (data?.list('users') || []).filter(user => {
      if (String(user.role).toLowerCase() !== 'nurse') return false;
      if (window.CarePlusLicenses?.licenseState) {
        const state = window.CarePlusLicenses.licenseState(user, 'nurse');
        return state.active && state.code !== 'unverified' && state.code !== 'unavailable';
      }
      if (user.isActive === false || user.IsActive === false || user.archived || user.archivedAt) return false;
      if (['inactive', 'suspended', 'blocked', 'rejected', 'pending', 'draft'].includes(String(user.accountStatus || user.status).toLowerCase())) return false;
      const application = data.list('professionalApplications').find(item => item.role === 'nurse' && String(item.userId) === String(user.id));
      return (!application || String(application.status).toLowerCase() === 'approved')
        && [user.approvalStatus, user.verificationStatus].every(status => !status || ['approved', 'verified'].includes(String(status).toLowerCase()));
    });
  }
  function nurses() {
    return serverNurses;
    /* Legacy browser-only availability is retained below for compatibility history.
    return eligibleNurses().map(user => {
      let profile = {};
      try { profile = JSON.parse(window.CarePlusPageState.values.getItem(`carePlusNurseProfileV1:${user.nurseId || user.id}`) || '{}'); } catch {}
      const workSchedule = window.CarePlusNurseAvailability?.scheduleFor(user);
      const result = visit && window.CarePlusNurseAvailability?.check(user.nurseId || user.id, visit);
      return { ...user, ...profile, name: String(user.name || profile.name || user.fullName || '').trim() || 'Nabda | نبضة nurse', id: user.id, nurseId: String(user.nurseId || user.id), available: result?.ok === true, unavailableReason: result?.reason || 'Availability could not be verified. Please refresh and try again.', availability: workSchedule ? window.CarePlusNurseAvailability.describe(workSchedule) : profile.availability || user.availability };
    }).sort((a, b) => Number(b.available) - Number(a.available) || a.name.localeCompare(b.name));
    */
  }
  function finish(value) { dialog.close(); const resolve = resolveSelection; resolveSelection = null; resolve?.(value); }
  dialog.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => finish(null)));
  dialog.addEventListener('cancel', event => { event.preventDefault(); finish(null); });
  dialog.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    const id = new FormData(event.currentTarget).get('nurse');
    const nurse = nurses().find(item => item.nurseId === id && item.available);
    if (!nurse) { renderCandidates(); message.textContent = careText('nurseNoLongerAvailable'); return; }
    finish({ ...nurse, selectedVisit: { ...visit } });
  });
  function renderAlternativeSlots(nurse) {
    const slots = window.CarePlusNurseAvailability?.nextSlots(nurse.nurseId, visit) || [];
    slots.forEach(slot => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nurse-picker-slot';
      button.textContent = careText('alternativeSlot', { name: nurse.name, date: careDate(slot.date), time: careTime(slot.date, slot.time), hours: careNumber(slot.duration) });
      button.addEventListener('click', () => {
        const result = window.CarePlusNurseAvailability.check(nurse.nurseId, slot);
        if (!result.ok) { renderCandidates(); message.prepend(document.createTextNode(careText('slotNoLongerAvailable') + ' ')); return; }
        visit = { ...slot };
        renderCandidates(nurse.nurseId);
        message.textContent = careText('selectedVisit', { date: careDate(visit.date), time: careTime(visit.date, visit.time), hours: careNumber(visit.duration) });
      });
      list.append(button);
    });
    if (!slots.length) {
      const note = document.createElement('p');
      note.className = 'nurse-picker-message';
      note.textContent = window.CarePlusLicenses && !window.CarePlusLicenses.canProvide('nurse', nurse.nurseId)
        ? careText('licenseNeedsResolution')
        : careText('noPublishedTimes', { name: nurse.name });
      list.append(note);
    }
  }
  function renderCandidates(preselected) {
    const selected = preselected || dialog.querySelector('input[name="nurse"]:checked')?.value;
    const sort = toolbar.querySelector('select').value;
    candidates = window.CarePlusNurseSort.sort(
      nurses().filter(nurse => nurse.available), sort, document.documentElement.lang
    );
    const selectedId = candidates.some(nurse => nurse.nurseId === selected) ? selected : candidates[0]?.nurseId;
    list.replaceChildren(); message.textContent = '';
    candidates.forEach(nurse => {
      const label = document.createElement('label'); label.className = 'nurse-picker-card';
      const radio = document.createElement('input'); radio.type = 'radio'; radio.name = 'nurse'; radio.value = nurse.nurseId; radio.required = true;
      radio.setAttribute('aria-label', nurse.name || careText('nurseFallback'));
      radio.disabled = !nurse.available;
      radio.checked = nurse.available && nurse.nurseId === selectedId;
      const avatar = document.createElement('span'); avatar.className = 'nurse-picker-avatar'; avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = String(nurse.name || 'Nurse').split(/\s+/).slice(0, 2).map(word => word[0]).join('');
      const details = document.createElement('div'); details.className = 'nurse-picker-details';
      const name = document.createElement('strong'); name.textContent = nurse.name || careText('nurseFallback'); details.append(name);
      const tags = document.createElement('div'); tags.className = 'nurse-picker-specialties';
      const specialties = Array.isArray(nurse.specialty) ? nurse.specialty : String(nurse.specialty || careText('nursingCare')).split(/[,;|]/);
      specialties.filter(Boolean).forEach(text => { const tag = document.createElement('span'); const value = String(text).trim(); tag.textContent = window.NabdaI18n?.medicalSpecialty(value) || value; tags.append(tag); });
      if (!tags.childElementCount) { const tag = document.createElement('span'); tag.textContent = careText('nursingCare'); tags.append(tag); }
      const pricing = document.createElement('div'); pricing.className = 'nurse-picker-pricing';
      const hourly = document.createElement('span'); hourly.className = 'nurse-picker-hourly'; hourly.textContent = careText('hourlyRate', { amount: careMoney(nurse.hourlyRate || 0) });
      const divider = document.createElement('span'); divider.className = 'nurse-picker-price-divider'; divider.setAttribute('aria-hidden', 'true'); divider.textContent = '|';
      const total = document.createElement('span'); total.className = 'nurse-picker-total-price'; total.textContent = careText('totalForHours', { amount: careMoney(Number(nurse.hourlyRate)*Number(visit.duration)), hours: careNumber(visit.duration) });
      pricing.append(hourly, divider, total);
      const available = document.createElement('span'); available.className = nurse.available ? 'nurse-picker-available' : 'nurse-picker-unavailable';
      available.textContent = nurse.available ? '● ' + careText('availableAtTime') : careText('unavailableAtTime');
      if (!nurse.available) label.title = nurse.unavailableReason;
      details.append(tags, pricing, available);
      label.append(radio, avatar, details); list.append(label);
    });
    const availableCount = candidates.filter(nurse => nurse.available).length;
    if (!availableCount) message.textContent = careText('noNursesForVisit');
    updateSummary();
  }
  window.CarePlusData?.subscribe(() => { if (dialog.open) renderCandidates(); });
  window.addEventListener("nabda:languagechanged", () => { if (dialog.open) { renderCandidates(); updateSummary(); } });
  window.CarePlusNursePicker = { async open(request, requestContext = {}) {
    if (resolveSelection) return Promise.resolve(null);
    visit = request;
    context = requestContext;
    await loadNurses(request);
    toolbar.querySelector('select').value = 'match';
    renderCandidates();
    return new Promise(resolve => { resolveSelection = resolve; dialog.showModal(); });
  } };
  if(false && bookingForm){
    const section=document.createElement('section');section.className='form-wide';section.setAttribute('aria-live','polite');
    const title=document.createElement('h3');title.textContent='Available Nurses';const status=document.createElement('p');const cards=document.createElement('div');cards.className='nurse-picker-list';section.append(title,status,cards);bookingForm.querySelector('[type="submit"]')?.before(section);
    let version=0;
    const refresh=async()=>{const current=++version;cards.replaceChildren();const request=Object.fromEntries(new FormData(bookingForm));if(!request.date||!request.time||!request.duration){status.textContent='Select date, start time and duration to see available nurses.';return;}status.textContent='Loading available nurses…';try{const rows=await loadNurses(request);if(current!==version)return;status.textContent=rows.length?rows.length+' nurses available. Select your nurse when confirming below.':'No nurses are available for the full visit. Try a different time or date.';for(const nurse of rows){const card=document.createElement('article');card.className='nurse-picker-card';card.textContent=[nurse.name,nurse.specialty,nurse.experience? nurse.experience+' years experience':'','JOD '+Number(nurse.totalPrice).toFixed(2)+' total'].filter(Boolean).join(' · ');cards.append(card);}}catch(error){if(current===version)status.textContent=error.message;}};
    bookingForm.addEventListener('change',event=>{if(['date','time','duration','service'].includes(event.target.name))refresh();});refresh();
  }
})();
