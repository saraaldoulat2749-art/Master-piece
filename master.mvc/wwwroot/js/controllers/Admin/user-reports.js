(() => {
  const root = document.querySelector('[data-user-reports]');
  if (!root) return;
  const ar = root.dataset.lang === 'ar';
  const T = (en, a) => ar ? a : en;
  const $ = id => document.getElementById('ur-' + id);
  const tabs = [...root.querySelectorAll('[data-category]')];
  let category = 'doctors', page = 1, total = 0, listRequest, detailRequest, timer;
  const size = 20;
  const el = (tag, text) => { const node = document.createElement(tag); if (text != null) node.textContent = text; return node; };
  const state = () => ({search:$('search').value.trim(),status:$('status').value,period:$('period').value,
    from:$('from').value,to:$('to').value,lang:ar?'ar':'en'});
  const valid = () => $('period').value !== 'custom' || ($('from').value && $('to').value && $('from').value <= $('to').value);
  const url = (suffix, extra = {}) => {
    const u = new URL(root.dataset.api + '/' + category + suffix, location.origin);
    for (const [k,v] of Object.entries({...state(),...extra})) if (v !== '' && v != null) u.searchParams.set(k,v);
    return u;
  };
  const error = message => { $('status-message').textContent = message; };
  const fail = () => error(T('Could not load the report. Please try again.','تعذر تحميل التقرير. حاول مجددًا.'));
  const status = s => ({Active:T('Active','نشط'),Inactive:T('Inactive','غير نشط'),
    Approved:T('Approved','معتمد'),Rejected:T('Rejected','مرفوض'),Draft:T('Draft','مسودة'),'Pending Verification':T('Pending verification','بانتظار التحقق')})[s] || s;
  const button = (label, action) => { const b = el('button',label); b.type='button'; b.addEventListener('click',action); return b; };
  async function load() {
    listRequest?.abort(); listRequest = new AbortController();
    const current = listRequest;
    if (!valid()) { error(T('Choose a valid date range.','اختر فترة صحيحة.')); return; }
    error(T('Loading…','جارٍ التحميل…'));
    try {
      const response = await fetch(url('',{page,size}),{signal:current.signal,cache:'no-store'});
      if (!response.ok) throw Error();
      const data = await response.json();
      if (current !== listRequest) return;
      total = data.total; const rows = $('rows'); rows.replaceChildren();
      for (const a of data.accounts) {
        const tr = el('tr');
        const labels = [T('Name','الاسم'),T('Email','البريد الإلكتروني'),T('Status','الحالة'),T('Registered','تاريخ التسجيل')];
        for (const [i,value] of [a.name,a.email,status(a.active?'Active':'Inactive') + (a.approval?' · '+status(a.approval):''),a.registered.slice(0,10)].entries()) {
          const cell = el('td',value); cell.dataset.label = labels[i]; tr.append(cell);
        }
        const actions = el('td');
        actions.append(button(T('View report','عرض التقرير'),()=>detail(a.id)),
          button(T('Download PDF','تنزيل PDF'),()=>download(a.id)));
        tr.append(actions); rows.append(tr);
      }
      if (!data.accounts.length) { const tr=el('tr'); const td=el('td',T('No matching accounts.','لا توجد حسابات مطابقة.')); td.colSpan=5; tr.append(td); rows.append(tr); }
      $('count').textContent = T('Accounts: ','الحسابات: ') + total;
      $('page').textContent = page + ' / ' + Math.max(1,Math.ceil(total/size));
      $('prev').disabled = page <= 1; $('next').disabled = page*size >= total;
      error('');
    } catch (e) { if (e.name !== 'AbortError') fail(); }
  }
  function download(id) {
    if (!valid()) { error(T('Choose a valid date range.','اختر فترة صحيحة.')); return; }
    const link=el('a'); link.href=url('/pdf',{id}); link.download=''; document.body.append(link); link.click(); link.remove();
  }
  async function detail(id) {
    if (!valid()) { error(T('Choose a valid date range.','اختر فترة صحيحة.')); return; }
    detailRequest?.abort(); detailRequest = new AbortController();
    try {
      const response = await fetch(url('/'+id),{signal:detailRequest.signal,cache:'no-store'});
      if (!response.ok) throw Error();
      const r=await response.json(); const host=$('detail'); host.replaceChildren();
      const statusBadge=$('detail-status'); statusBadge.textContent=status(r.account.active?'Active':'Inactive'); statusBadge.hidden=false;
      const identity=el('section'); identity.className='ur-account-identity';
      const name=el('h3',r.account.name); const idBadge=el('span','#'+r.account.id); idBadge.className='ur-id-badge';
      const title=el('div'); title.className='ur-account-title'; title.append(name,idBadge);
      const email=el('p',r.account.email); email.className='ur-account-email';
      const badges=el('div'); badges.className='ur-account-badges';
      const approval=el('span',T('Approval: ','الاعتماد: ')+status(r.account.approval || '—')); approval.className='ur-badge-muted';
      badges.append(approval);
      const meta=el('dl'); meta.className='ur-account-meta';
      for (const [label,value] of [
        [T('Reporting period','فترة التقرير'),$('period').value==='custom' ? $('from').value+' – '+$('to').value : $('period').selectedOptions[0].textContent],
        [T('Registered','تاريخ التسجيل'),r.account.registered.slice(0,10)]
      ]) { const item=el('div'); item.append(el('dt',label),el('dd',value)); meta.append(item); }
      identity.append(title,email,badges,meta); host.append(identity);
      const summaryTitle=el('h3',host.dataset.summaryTitle); summaryTitle.className='ur-summary-title'; host.append(summaryTitle);
      const dl=el('dl'); dl.className='ur-summary';
      for (const [key,value] of Object.entries(r.summary)) { const d=el('div'); d.append(el('dt',key),el('dd',value)); dl.append(d); }
      host.append(dl);
      for (const table of r.tables) {
        const section=el('section'); section.className='ur-detail-section nb-details__section'; section.append(el('h3',table.title));
        if (!table.rows.length) section.append(el('p',T('No records in this period.','لا توجد سجلات في هذه الفترة.')));
        else {
          const t=el('table'); t.className='ur-detail-table'; const head=el('thead'); const hr=el('tr');
          table.columns.forEach(c=>hr.append(el('th',c))); head.append(hr); t.append(head);
          const body=el('tbody'); table.rows.forEach(row=>{const tr=el('tr'); row.forEach(v=>tr.append(el('td',v))); body.append(tr);}); t.append(body); section.append(t);
        }
        host.append(section);
      }
      $('preview').href=url('/pdf',{id,preview:true}); $('download').href=url('/pdf',{id});
      $('dialog').showModal();
    } catch(e) { if(e.name!=='AbortError') fail(); }
  }
  function select(cat) {
    category=cat; page=1; detailRequest?.abort();
    tabs.forEach(t=>t.setAttribute('aria-selected',String(t.dataset.category===cat))); load();
  }
  tabs.forEach(t=>t.addEventListener('click',()=>select(t.dataset.category)));
  $('search').addEventListener('input',()=>{clearTimeout(timer); timer=setTimeout(()=>{page=1;load();},250);});
  $('status').addEventListener('change',()=>{page=1;load();});
  $('period').addEventListener('change',()=>{root.querySelectorAll('.ur-custom').forEach(x=>x.hidden=$('period').value!=='custom'); if(valid()) load();});
  ['from','to'].forEach(id=>$(id).addEventListener('change',()=>{if(valid()) load();}));
  $('prev').addEventListener('click',()=>{if(page>1){page--;load();}});
  $('next').addEventListener('click',()=>{if(page*size<total){page++;load();}});
  $('combined').addEventListener('click',()=>download(null));
  $('close').addEventListener('click',()=>$('dialog').close());
  select(category);
})();
