(() => {
  const t = key => window.NabdaI18n?.t(`contact.${key}`, { ns: 'contact' }) || key;
  const api = (path = '', options) => window.CarePlusApi.request('/api/admin/contact-messages' + path, options);
  const $ = selector => document.querySelector(selector);
  const dialog = $('#contact-detail'), content = $('#detail-content'), status = $('#admin-contact-status'), detailStatus = $('#detail-status'), detailActions = $('#contact-detail-actions'), readStatus = $('#contact-read-status');
  let page = 1, total = 0, selected = null, sequence = 0, timer;
  const el = (tag, text = '', cls = '') => { const node = document.createElement(tag); node.textContent = text; if (cls) node.className = cls; return node; };
  const button = (key, action, cls = '') => { const node = el('button', t(key), cls); node.type = 'button'; node.addEventListener('click', action); return node; };
  const icons = {
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true'); svg.innerHTML = icons[name]; return svg;
  }
  function badge(text, style) { return el('span', text, 'admin-contact-badge ' + style); }
  function metaField(key, value) {
    const field = $('#admin-contact-field-template').content.firstElementChild.cloneNode(true);
    field.querySelector('span').textContent = t(key);
    field.querySelector('bdi').textContent = value || '—';
    return field;
  }
  const date = value => new Intl.DateTimeFormat(document.documentElement.lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-JO',
    { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Amman' }).format(new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : value + 'Z'));
  const typeName = type => t(type.toLowerCase());
  function message(node, key, error = false) { node.textContent = t(key); node.dataset.state = error ? 'error' : 'success'; }
  async function load() {
    const ticket = ++sequence;
    const params = new URLSearchParams({ page: String(page), search: $('#contact-search').value, type: $('#contact-type').value, state: $('#contact-state').value });
    let result;
    try {
      result = await api('?' + params);
    } catch (error) {
      if (ticket !== sequence) return;
      const key = error.status === 401 ? 'signInAgain' : error.status === 403 ? 'adminAccessRequired' : error.status === 503 ? 'serviceUnavailable' : 'loadError';
      message(status, key, true);
      $('#contact-prev').disabled = true; $('#contact-next').disabled = true;
      return;
    }
    try {
      if (ticket !== sequence) return;
      status.textContent = ''; delete status.dataset.state;
      total = result.total;
      const list = $('#admin-contact-list'); list.replaceChildren();
      const count = $('#contact-results-count');
      if (count) count.textContent = new Intl.NumberFormat(document.documentElement.lang === 'ar' ? 'ar-JO-u-nu-latn' : 'en-JO').format(total);
      if (!result.items.length) list.append(el('p', t('noResults'), 'contact-muted'));
      for (const row of result.items) {
        const card = el('article', '', 'admin-contact-card' + (row.isRead ? '' : ' is-unread'));
        const symbol = el('div', '', 'admin-contact-card-icon'); symbol.append(icon('mail'));
        const main = el('div', '', 'admin-contact-card-main');
        const badges = el('div', '', 'admin-contact-badges');
        badges.append(badge(typeName(row.type), 'is-type'), badge(t(row.isRead ? 'read' : 'unread'), row.isRead ? 'is-read' : 'is-unread'));
        if (row.publishedAt) badges.append(badge(t('published'), 'is-published'));
        const title = el('h4', row.subject); title.dir = 'auto';
        const sender = el('div', '', 'admin-contact-card-sender'); sender.append(icon('user'), el('bdi', row.senderName), el('span', '·'), el('bdi', row.senderEmail));
        const time = el('time', date(row.createdAt), 'admin-contact-card-time'); time.dateTime = row.createdAt;
        const dateRow = el('div', '', 'admin-contact-card-date'); dateRow.append(icon('clock'), time);
        main.append(badges, title, sender, dateRow);
        const details = button('details', () => open(row.id), 'admin-contact-details-button');
        details.setAttribute('aria-label', t('details') + ': ' + row.subject);
        card.append(symbol, main, details);
        list.append(card);
      }
      const pageLabel = $('#contact-page-label');
      if (pageLabel) pageLabel.textContent = `${page} / ${Math.max(1, Math.ceil(total / 25))}`;
      $('#contact-prev').disabled = page <= 1; $('#contact-next').disabled = page * 25 >= total;
    } catch { if (ticket === sequence) message(status, 'loadError', true); }
  }
  async function action(path, method, body, close = false) {
    try {
      await api(path, { method, body });
      if (close) { dialog.close(); selected = null; message(status, 'saved'); await load(); }
      else { await open(selected); message(detailStatus, 'saved'); await load(); }
      return true;
    } catch { message(dialog.open ? detailStatus : status, 'actionError', true); return false; }
  }
  async function open(id) {
    try {
      const row = await api('/' + id);
      selected = id; $('#detail-title').textContent = row.subject; content.replaceChildren(); detailActions.querySelectorAll('button').forEach(button => button.remove()); detailStatus.textContent = '';
      readStatus.textContent = t(row.isRead ? 'read' : 'unread'); readStatus.hidden = false;
      const info = $('#admin-contact-information-template').content.firstElementChild.cloneNode(true);
      const metadata = el('div', '', 'admin-contact-meta');
      metadata.append(metaField('sender', row.senderName), metaField('email', row.senderEmail),
        metaField('date', date(row.createdAt)), metaField('type', typeName(row.type)));
      info.querySelector('.admin-contact-meta').replaceWith(metadata);
      info.querySelector('.admin-contact-message-body h3').textContent = t('message');
      info.querySelector('.admin-contact-message-body p').textContent = row.body || '';
      const controls = el('div', '', 'contact-actions');
      controls.append(button(row.isRead ? 'markUnread' : 'markRead', () => action(`/${id}/read`, 'PATCH', { isRead: !row.isRead }), 'secondary-button'),
        button('delete', () => { if (window.confirm(t('deleteConfirm'))) action('/' + id, 'DELETE', undefined, true); }, 'contact-delete'));
      detailActions.append(...controls.childNodes);
      content.append(info);
      const replies = $('#admin-contact-replies-template').content.firstElementChild.cloneNode(true);
      replies.querySelector('h3').textContent = t('replies');
      const replyList = replies.querySelector('[data-contact-reply-list]');
      const states = { InApp: 'replyInApp', Pending: 'replyPending', Sending: 'replySending', Sent: 'replySent', Failed: 'replyFailed' };
      for (const reply of row.replies) {
        const item = $('#admin-contact-reply-template').content.firstElementChild.cloneNode(true);
        item.querySelector('p').textContent = reply.body || '';
        item.querySelector('small').textContent = date(reply.createdAt) + ' · ' + t(states[reply.deliveryStatus] || 'replyPending');
        if (['Failed', 'Pending', 'Sending'].includes(reply.deliveryStatus)) item.querySelector('[data-contact-reply-actions]').append(button('retry', () => action(`/${id}/replies/${reply.id}/retry`, 'POST')));
        replyList.append(item);
      }
      const form = replies.querySelector('[data-contact-reply-form]');
      const input = form.querySelector('textarea');
      form.querySelector('label span').textContent = t('reply');
      const send = form.querySelector('button'); send.textContent = t('sendReply');
      let submissionId = null, previous = '';
      form.addEventListener('submit', async event => {
        event.preventDefault(); if (!form.reportValidity()) return;
        if (!submissionId || previous !== input.value) { submissionId = crypto.randomUUID(); previous = input.value; }
        send.disabled = true; await action(`/${id}/reply`, 'POST', { submissionId, message: input.value }); send.disabled = false;
      });
      content.append(replies);
      if (!dialog.open) dialog.showModal();
      if (row.type === 'Feedback') {
        const publication = $('#admin-contact-feedback-template').content.firstElementChild.cloneNode(true);
        publication.querySelector('[data-contact-feedback-title]').textContent = t('feedback');
        publication.querySelector('[data-contact-consent]').textContent = t(row.consentToPublish ? 'consentYes' : 'consentNo');
        const feedbackActions = publication.querySelector('[data-contact-feedback-actions]');
        if (row.publishedAt) feedbackActions.append(button('unpublish', () => action(`/${id}/unpublish`, 'POST')));
        else if (row.consentToPublish) {
          const publishForm = publication.querySelector('[data-contact-publish-form]');
          publishForm.hidden = false;
          const excerpt = publishForm.querySelector('textarea');
          const check = publishForm.querySelector('input[type="checkbox"]');
          excerpt.value = row.publicExcerpt || '';
          publishForm.querySelector('[data-contact-excerpt-label]').textContent = t('excerpt');
          publishForm.querySelector('[data-contact-reviewed-label]').textContent = t('reviewed');
          const publish = publishForm.querySelector('[data-contact-publish-button]'); publish.textContent = t('publish');
          publishForm.addEventListener('submit', async event => { event.preventDefault(); if (!publishForm.reportValidity()) return; publish.disabled = true;
            await action(`/${id}/publish`, 'POST', { excerpt: excerpt.value, reviewed: check.checked }); publish.disabled = false; });
        }
        content.append(publication);
      }
    } catch { message(dialog.open ? detailStatus : status, 'loadError', true); }
  }
  $('#contact-search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { page = 1; load(); }, 250); });
  for (const id of ['#contact-type', '#contact-state']) $(id).addEventListener('change', () => { page = 1; load(); });
  $('#contact-prev').addEventListener('click', () => { if (page > 1) { page--; load(); } });
  $('#contact-next').addEventListener('click', () => { if (page * 25 < total) { page++; load(); } });
  $('#detail-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { selected = null; });
  const toggle = $('.menu-toggle');
  toggle.addEventListener('click', () => { const open = document.body.classList.toggle('sidebar-open'); toggle.setAttribute('aria-expanded', String(open)); });
  document.addEventListener('click', event => { if (document.body.classList.contains('sidebar-open') && !event.target.closest('.sidebar, .menu-toggle')) { document.body.classList.remove('sidebar-open'); toggle.setAttribute('aria-expanded', 'false'); } });
  window.addEventListener('nabda:languagechanged', () => { load(); if (selected) open(selected); });
  load();
  const requestedMessage = new URLSearchParams(location.search).get('messageId');
  if (requestedMessage && /^\d+$/.test(requestedMessage)) open(Number(requestedMessage));
})();
