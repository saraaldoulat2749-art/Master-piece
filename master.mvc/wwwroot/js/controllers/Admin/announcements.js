(() => {
  const $ = selector => document.querySelector(selector);
  const t = key => window.NabdaI18n?.t(`contact.${key}`, { ns: 'contact' }) || key;
  const api = (path = '', options) => window.CarePlusApi.request('/api/admin/announcements' + path, options);
  const dialog = $('#announcement-dialog'), form = $('#announcement-form'), list = $('#announcement-list');
  const status = $('#announcement-status'), formStatus = $('#announcement-form-status');
  let rows = [], editing = null, submissionId = null, saving = false, page = 1, total = 0;
  const el = (tag, value, cls) => { const node = document.createElement(tag); if (value) node.textContent = value; if (cls) node.className = cls; return node; };
  const button = (key, handler) => { const node = el('button', t(key)); node.type = 'button'; node.addEventListener('click', handler); return node; };
  const show = (node, key, error = false) => { node.textContent = t(key); node.dataset.state = error ? 'error' : 'success'; };
  const title = row => document.documentElement.lang === 'ar' ? row.titleAr || row.titleEn : row.titleEn || row.titleAr;
  const date = value => { const raw = /(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? value : value + 'Z';
    return new Intl.DateTimeFormat(document.documentElement.lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-JO', { dateStyle: 'medium', timeZone: 'Asia/Amman' }).format(new Date(raw)); };
  function render() {
    list.replaceChildren();
    if (!rows.length) { list.append(el('p', t('noAnnouncements'), 'contact-muted')); return; }
    for (const row of rows) {
      const card = el('article', '', 'announcement-card');
      const heading = el('strong', title(row)); heading.dir = 'auto';
      const state = el('small', t(row.publishedAt ? 'published' : 'draft') + ' · ' + date(row.updatedAt));
      const actions = el('div', '', 'contact-actions');
      if (row.publishedAt) actions.append(button('unpublish', () => change(row.id, 'unpublish')));
      else {
        actions.append(button('edit', () => open(row)), button('publish', () => change(row.id, 'publish')),
          button('delete', () => change(row.id, 'delete')));
      }
      card.append(heading, state, actions); list.append(card);
    }
  }
  async function load() {
    try {
      const result = await api(`?page=${page}`); rows = result.items; total = result.total; render();
      $('#announcement-page').textContent = `${page} / ${Math.max(1, Math.ceil(total / 25))}`;
      $('#announcement-prev').disabled = page <= 1; $('#announcement-next').disabled = page * 25 >= total;
    }
    catch { show(status, 'serviceUnavailable', true); }
  }
  function open(row = null) {
    editing = row?.id ?? null; submissionId = crypto.randomUUID(); form.reset(); formStatus.textContent = '';
    for (const key of ['titleAr', 'bodyAr', 'titleEn', 'bodyEn']) form.elements[key].value = row?.[key] || '';
    $('#announcement-dialog-title').textContent = t(row ? 'editAnnouncement' : 'newAnnouncement');
    dialog.showModal();
  }
  async function change(id, action) {
    if (action === 'publish' && !window.confirm(t('publishAnnouncementConfirm'))) return;
    if (action === 'delete' && !window.confirm(t('deleteAnnouncementConfirm'))) return;
    try {
      await api(action === 'delete' ? `/${id}` : `/${id}/${action}`, { method: action === 'delete' ? 'DELETE' : 'POST' });
      show(status, 'saved'); await load();
    } catch { show(status, 'actionError', true); }
  }
  $('#announcement-new').addEventListener('click', () => open());
  $('#announcement-prev').addEventListener('click', () => { if (page > 1) { page--; load(); } });
  $('#announcement-next').addEventListener('click', () => { if (page * 25 < total) { page++; load(); } });
  $('#announcement-close').addEventListener('click', () => { if (!saving) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (saving) return;
    const fields = Object.fromEntries(['titleAr', 'bodyAr', 'titleEn', 'bodyEn'].map(key => [key, form.elements[key].value.trim()]));
    if (!!fields.titleAr !== !!fields.bodyAr || !!fields.titleEn !== !!fields.bodyEn || (!fields.titleAr && !fields.titleEn)) {
      show(formStatus, 'announcementLanguageNote', true); return;
    }
    saving = true; const submit = form.querySelector('[type=submit]'); submit.disabled = true;
    try {
      await api(editing ? `/${editing}` : '', { method: editing ? 'PUT' : 'POST', body: editing ? fields : { ...fields, submissionId } });
      dialog.close(); show(status, 'saved'); await load();
    } catch { show(formStatus, 'actionError', true); }
    finally { saving = false; submit.disabled = false; }
  });
  window.addEventListener('nabda:languagechanged', render);
  load();
})();
