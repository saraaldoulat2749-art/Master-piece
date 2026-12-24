(() => {
  const t = key => window.NabdaI18n?.t(`contact.${key}`, { ns: 'contact' }) || key;
  const api = (path, options) => window.CarePlusApi.request(path, options);
  const form = document.querySelector('#contact-form');
  const status = document.querySelector('#contact-status');
  const feedback = document.querySelector('#contact-feedback');
  const inbox = document.querySelector('#contact-inbox');
  const inboxList = document.querySelector('#contact-inbox-list');
  const announcements = document.querySelector('#public-announcements');
  const announcementList = document.querySelector('#public-announcements-list');
  let publicRows = [];
  let account = null, pendingId = null, signature = '';
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const date = value => new Intl.DateTimeFormat(document.documentElement.lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-JO',
    { dateStyle: 'medium', timeZone: 'Asia/Amman' }).format(new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : value + 'Z'));

  function setAccount(value) {
    account = value;
    for (const key of ['name', 'email']) {
      form.elements[key].readOnly = !!account;
      form.elements[key].value = account?.[key] || '';
    }
    inbox.hidden = !account;
  }
  function consent() {
    const label = form.querySelector('.contact-consent');
    label.hidden = form.elements.type.value !== 'Feedback';
    if (label.hidden) form.elements.consent.checked = false;
  }
  async function loadFeedback() {
    try {
      const rows = await api('/api/contact/feedback');
      feedback.replaceChildren();
      if (!rows.length) feedback.append(el('p', 'contact-muted', t('noFeedback')));
      for (const row of rows) {
        const card = el('article', 'contact-quote');
        card.dataset.messageId = String(row.id);
        card.append(el('p', '', row.excerpt), el('small', '', date(row.publishedAt)));
        feedback.append(card);
      }
    } catch { feedback.replaceChildren(el('p', 'contact-muted', t('loadError'))); }
  }
  function renderAnnouncements() {
    if (!announcements || !announcementList) return;
    const arabic = document.documentElement.lang === 'ar';
    announcementList.replaceChildren(); announcements.hidden = !publicRows.length;
    for (const row of publicRows) {
      const useArabic = arabic ? !!row.titleAr : !row.titleEn;
      const card = el('article', 'contact-quote'); card.lang = useArabic ? 'ar' : 'en'; card.dir = useArabic ? 'rtl' : 'ltr';
      card.append(el('strong', '', useArabic ? row.titleAr : row.titleEn),
        el('p', 'contact-pre', useArabic ? row.bodyAr : row.bodyEn), el('small', '', date(row.publishedAt)));
      announcementList.append(card);
    }
  }
  async function loadAnnouncements() {
    try { publicRows = await api('/api/announcements'); renderAnnouncements(); }
    catch { if (announcements) announcements.hidden = true; }
  }
  async function loadInbox() {
    if (!account) return;
    try {
      const rows = await api('/api/contact/mine');
      inboxList.replaceChildren();
      if (!rows.length) inboxList.append(el('p', 'contact-muted', t('noMessages')));
      for (const row of rows) {
        const card = el('article', 'contact-quote');
        card.append(el('strong', '', row.subject), el('small', '', date(row.createdAt)));
        if (!row.replies.length) card.append(el('p', 'contact-muted', t('awaitingReply')));
        for (const reply of row.replies) card.append(el('p', 'contact-pre', reply.body), el('small', '', date(reply.createdAt)));
        inboxList.append(card);
      }
      const requested = new URLSearchParams(location.search).get('messageId');
      if (requested && /^\d+$/.test(requested)) inboxList.querySelector(`[data-message-id="${CSS.escape(requested)}"]`)?.scrollIntoView({ block: 'center' });
    } catch { inboxList.replaceChildren(el('p', 'contact-muted', t('loadError'))); }
  }
  form.elements.type.addEventListener('change', consent);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(new FormData(form));
    const payload = { name: values.name, email: values.email, subject: values.subject, message: values.message,
      type: values.type, consentToPublish: !!values.consent, website: values.website };
    const nextSignature = JSON.stringify(payload);
    if (!pendingId || signature !== nextSignature) { pendingId = crypto.randomUUID(); signature = nextSignature; }
    const button = form.querySelector('[type=submit]');
    button.disabled = true; status.textContent = t('sending'); status.dataset.state = '';
    try {
      await api('/api/contact/messages', { method: 'POST', body: { ...payload, submissionId: pendingId } });
      form.reset(); if (account) setAccount(account); consent(); pendingId = null;
      status.textContent = t('sent'); status.dataset.state = 'success';
      await loadInbox();
    } catch (error) {
      status.textContent = t(error.status === 429 ? 'rateError' : error.status === 400 ? 'validationError' : 'sendError');
      status.dataset.state = 'error';
    } finally { button.disabled = false; }
  });
  window.addEventListener('nabda:languagechanged', () => { loadFeedback(); loadInbox(); renderAnnouncements(); });
  consent();
  api('/api/contact/form').then(result => { if (result.account) { setAccount(result.account); loadInbox(); } })
    .catch(() => { status.textContent = t('loadError'); status.dataset.state = 'error'; });
  loadFeedback();
  loadAnnouncements();
})();
