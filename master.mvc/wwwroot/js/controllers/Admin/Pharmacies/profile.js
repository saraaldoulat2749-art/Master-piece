(() => {
  const store = window.CarePlusData;
  const pharmacyApi = window.CarePlusPharmacy;
  const id = new URLSearchParams(location.search).get("id");
  const root = document.querySelector("[data-profile-root]") || document.querySelector("#profile-root");
  const content = root?.querySelector("[data-profile-content]");
  const notFound = root?.querySelector("[data-profile-empty]");
  const pharmacy = () => store?.get("pharmacies", id);
  const inventory = row => Array.isArray(row?.inventory) ? row.inventory : [];
  const orders = () => (store?.list("orders") || []).filter(order => order.source === "pharmacy-order" && String(order.pharmacyId) === String(id)).sort((a,b) => new Date(b.placedAt || b.createdAt || 0) - new Date(a.placedAt || a.createdAt || 0));
  const escapeText = value => String(value ?? "");
  let toastTimer;
  function toast(message, error = false) {
    const box = document.querySelector("[data-toast]"); if (!box) return;
    box.textContent = message; box.classList.toggle("is-error", error); box.classList.add("is-visible");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => box.classList.remove("is-visible"), 3200);
  }
  function dateText(value, withTime = false) {
    if (!value) return "Not recorded";
    const date = new Date(value); if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString(undefined, withTime ? {year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"} : {year:"numeric",month:"short",day:"numeric"});
  }
  function setText(selector, value) { const el = root.querySelector(selector); if (el) el.textContent = escapeText(value || "Not provided"); }
  function makeInfo(label, value) {
    const item = document.createElement("div"); item.className = "info-item";
    const title = document.createElement("span"); title.textContent = label;
    const text = document.createElement("strong"); text.textContent = escapeText(value || "Not provided");
    item.append(title, text); return item;
  }
  function render() {
    if (!root || !store) return;
    const row = pharmacy();
    content.hidden = !row; notFound.hidden = Boolean(row);
    if (!row) return;
    document.title = `${row.name || "Pharmacy"} | Nabda | نبضة Admin`;
    setText("[data-name]", row.name || "Pharmacy"); setText("[data-id]", `ID: ${row.id}`);
    const badge = root.querySelector("[data-status]"); const state = String(row.status || (row.open === false ? "Inactive" : "Active"));
    badge.textContent = state; badge.className = `status-badge ${state.toLowerCase() === "active" ? "is-good" : "is-muted"}`;
    const logo = root.querySelector("[data-logo]"); logo.replaceChildren();
    if (row.logo || row.image) { const image = document.createElement("img"); image.src = row.logo || row.image; image.alt = `${row.name || "Pharmacy"} logo`; image.onerror = () => { logo.textContent = (row.name || "P").slice(0,1).toUpperCase(); }; logo.append(image); }
    else logo.textContent = String(row.name || "P").slice(0,1).toUpperCase();
    const medicines = inventory(row), linkedOrders = orders();
    const available = medicines.filter(item => item.available !== false && item.listed !== false && Number(item.quantity) > 0).length;
    const pending = linkedOrders.filter(order => ["pending","placed","requested"].includes(String(order.status || "").toLowerCase())).length;
    const stats = root.querySelector("[data-stats]"); stats.replaceChildren();
    [["Total medicines", medicines.length],["Available", available],["Out of stock", medicines.filter(item => Number(item.quantity) <= 0).length],["Total orders", linkedOrders.length],["Pending orders", pending]].forEach(([label,value]) => { const card=document.createElement("div");card.className="profile-stat";const caption=document.createElement("span");caption.textContent=label;const number=document.createElement("strong");number.textContent=String(value);card.append(caption,number);stats.append(card); });
    const details = root.querySelector("[data-details]"); details.replaceChildren(
      makeInfo("Responsible pharmacist", row.responsiblePharmacist || row.ownerName), makeInfo("Phone", row.phone), makeInfo("Email", row.email),
      makeInfo("License number", row.licenseNumber), makeInfo("Address", row.address), makeInfo("City / area", row.city || row.area),
      makeInfo("Opening hours", row.openingHours || row.hours), makeInfo("Nabda | نبضة commission (%)", pharmacyApi.effectiveRate(row.id) + "%"),
      makeInfo("Emergency / 24-hour availability", row.emergency24h ? "Available 24 hours" : "Not listed"),
      makeInfo("Pharmacy hours status", row.open === false ? "Currently closed" : "Open"), makeInfo("Date added", dateText(row.createdAt)), makeInfo("Last updated", dateText(row.updatedAt || row.lastUpdatedAt, true))
    );
    renderMedicines(medicines); renderOrders(linkedOrders);
  }
  function renderMedicines(items) {
    const body = root.querySelector("[data-medicines]"); const empty = root.querySelector("[data-medicines-empty]"); body.replaceChildren(); empty.hidden = items.length > 0;
    store.newestFirst(items).forEach(item => {
      const tr=document.createElement("tr"), name=document.createElement("td"), block=document.createElement("div"); block.className="medicine-cell";
      if (item.image) { const img=document.createElement("img");img.className="medicine-image";img.src=item.image;img.alt="";img.onerror=()=>img.remove();block.append(img); }
      const strong=document.createElement("strong");strong.textContent=item.name || "Medicine";block.append(strong);name.append(block);
      const availability=Number(item.quantity)<=0?"Out of Stock":item.available===false||item.listed===false?"Unavailable":"Available";
      const status=document.createElement("span");status.className=`status-badge ${availability === "Available" ? "is-good" : "is-muted"}`;status.textContent=availability;
      const actions=document.createElement("div");actions.className="medicine-actions";
      [["Edit","edit"],["Update Price","price"],[item.listed!==false?"Set unavailable":"Set available","availability"],["Remove","remove"]].forEach(([label,action])=>{const button=document.createElement("button");button.type="button";button.className=`text-button ${action === "remove" ? "danger" : ""}`;button.dataset.medicineAction=action;button.dataset.medicineId=String(item.id);button.textContent=label;actions.append(button);});
      const cells=[name,cell(item.category),cell(item.activeIngredient),cell(`JOD ${Number(item.price||0).toFixed(2)}`),status,cell(String(Number(item.quantity)||0)),cell(dateText(item.updatedAt || item.lastUpdatedAt)),actions];
      cells.forEach((node,index)=>{const td=index===0||node.tagName==="TD"?node:document.createElement("td");if(td!==node)td.append(node);tr.append(td);});body.append(tr);
    });
  }
  function cell(value){const td=document.createElement("td");td.textContent=escapeText(value || "—");return td;}
  function renderOrders(items) {
    const body=root.querySelector("[data-orders]"),empty=root.querySelector("[data-orders-empty]");body.replaceChildren();empty.hidden=items.length>0;
    items.slice(0,20).forEach(order=>{
      const tr=document.createElement("tr"), names=(order.items||[]).map(line=>`${line.name||"Medicine"} × ${Number(line.quantity)||1}`).join(", ");
      [order.reference||order.id,order.customerReference||order.customerName||"Customer",names||"—",dateText(order.placedAt||order.createdAt,true),`JOD ${Number(order.total||0).toFixed(2)}`].forEach(value=>tr.append(cell(value)));
      const orderStatus=document.createElement("td"),badge=document.createElement("span");badge.className="status-badge";badge.textContent=order.status||"Pending";orderStatus.append(badge);tr.append(orderStatus,cell(order.paymentStatus||"Not recorded"));
      const actionTd=document.createElement("td"),manage=document.createElement("div");manage.className="order-manage";
      const note=document.createElement("span");note.className="order-readonly-note";note.textContent="Pharmacy managed";manage.append(note);
      const button=document.createElement("button");button.type="button";button.className="text-button";button.dataset.orderDetail=String(order.id);button.textContent="View";manage.append(button);actionTd.append(manage);tr.append(actionTd);body.append(tr);
    });
  }
  const dialog=document.querySelector("[data-pharmacy-dialog]"), form=dialog?.querySelector("form"), fields=dialog?.querySelector("[data-form-fields]");
  function input(label,key,value,options={}) {
    const wrap=document.createElement("label");wrap.className=`field-label${options.wide?" is-wide":""}`;const title=document.createElement("span");title.textContent=label;wrap.append(title);
    let control;
    if(options.type==="checkbox"){control=document.createElement("input");control.type="checkbox";control.checked=Boolean(value);control.className="check-control";wrap.classList.add("check-field");}
    else if(options.type==="select"){control=document.createElement("select");options.choices.forEach(choice=>{const opt=document.createElement("option");opt.value=choice;opt.textContent=choice;opt.selected=String(value||"")===choice;control.append(opt);});}
    else if(options.type==="textarea"){control=document.createElement("textarea");control.value=value||"";}
    else {control=document.createElement("input");control.type=options.type||"text";control.value=value??"";if(options.min!=null)control.min=options.min;if(options.step)control.step=options.step;}
    control.name=key;if(options.required)control.required=true;if(options.readOnly){if(control.tagName==="SELECT")control.disabled=true;else control.readOnly=true;}wrap.append(control);return wrap;
  }
  function openForm(kind, item=null) {
    form.dataset.kind=kind;form.dataset.medicineId=item?.id||"";fields.replaceChildren();dialog.querySelector("[data-dialog-title]").textContent=kind==="profile"?"Edit Pharmacy":item?"Edit Medicine":"Add Medicine";dialog.querySelector("[data-dialog-eyebrow]").textContent=kind==="profile"?"PHARMACY DETAILS":"PHARMACY INVENTORY";form.querySelector("[data-form-feedback]").textContent="";
    if(kind==="profile"){
      const row=pharmacy();
      const settings=pharmacyApi.settings();
      const details=[["Pharmacy name","name",row.name],["Email","email",row.email],["Phone","phone",row.phone],
        ["Address","address",row.address],["City / area","area",row.city||row.area],
        ["Opening hours","hours",row.openingHours||row.hours],
        ["Nabda | نبضة commission (%)","commissionRate",settings.pharmacyRates?.[String(row.id)]??settings.defaultRate]];
      details.forEach(([label,key,value])=>fields.append(input(label,key,value??"Not recorded",{readOnly:true})));
      fields.append(input("Status","status",row.status||"Active",{type:"select",required:true,choices:["Active","Inactive"]}));
    } else {
      const value=item||{};[["Medicine name","name",value.name,"text",true],["Image URL","image",value.image,"url"],["Category","category",value.category,"text",true],["Active ingredient","activeIngredient",value.activeIngredient],["Price (JOD)","price",value.price,"number",true,{min:"0",step:"0.01"}],["Stock quantity","quantity",value.quantity??0,"number",true,{min:"0",step:"1"}],["Expiry date","expiry",value.expiry,"date"]].forEach(([label,key,val,type,required,extra])=>fields.append(input(label,key,val,{type,required,...extra,wide:key==="image"||key==="activeIngredient"})));
      fields.append(input("Listed in medicine search","listed",item?item.listed!==false:true,{type:"checkbox"}));
    }
    dialog.showModal();
  }
  root.querySelector("[data-edit-profile]").addEventListener("click",()=>openForm("profile"));
  root.querySelector("[data-add-medicine]").addEventListener("click",()=>openForm("medicine"));
  root.querySelector("[data-medicines]").addEventListener("click",async event=>{
    const button=event.target.closest("[data-medicine-action]");if(!button)return;
    const row=pharmacy(),med=inventory(row).find(item=>String(item.id)===button.dataset.medicineId);if(!med)return;
    const action=button.dataset.medicineAction;
    if(action==="edit")openForm("medicine",med);
    if(action==="price")openForm("price",med);
    if(action==="availability"){
      const available=!(Number(med.quantity)>0&&med.available!==false&&med.listed!==false);
      const next=inventory(row).map(item=>String(item.id)===String(med.id)?{...item,listed:available,available:available&&Number(item.quantity)>0,updatedAt:new Date().toISOString()}:item);
      if((await pharmacyApi.updatePharmacy(id,{inventory:next})))toast(`Availability updated for ${med.name}.`);else toast("Could not save medicine availability.",true);
    }
    if(action==="remove" && await window.CarePlusDelete.confirm({ kind: "medicine", name: med.name, meta: row.name, description: "This medicine will be removed from this pharmacy's inventory." })){
      if (!window.CarePlusAuth?.hasDemoAdminSession()) return;
      const current = pharmacy();
      if (!current) { toast("Pharmacy is no longer available.", true); return; }
      if((await pharmacyApi.updatePharmacy(id,{inventory:inventory(current).filter(item=>String(item.id)!==String(med.id))})))window.CarePlusDelete.success({ kind: "medicine" });else toast("Could not remove medicine.",true);
    }
  });
  form?.addEventListener("submit",async event=>{
    event.preventDefault();const feedback=form.querySelector("[data-form-feedback]");feedback.textContent="";
    const data=new FormData(form),kind=form.dataset.kind;const row=pharmacy();if(!row){feedback.textContent="Pharmacy was removed. Reload the directory.";return;}
    const value=key=>String(data.get(key)||"").trim();
    if(kind==="profile"){
      if(!(await pharmacyApi.setAccountStatus(id,value("status")))){feedback.textContent="Could not update the pharmacy status.";return;}
      dialog.close();toast("Pharmacy profile saved.");render();return;
    }
    const old=inventory(row),medicineId=form.dataset.medicineId;const duplicate=old.some(item=>String(item.id)!==medicineId&&String(item.name||"").trim().toLowerCase()===value("name").toLowerCase());
    if(kind!=="price"&&(!value("name")||!value("category"))){feedback.textContent="Medicine name and category are required.";return;}
    if(duplicate){feedback.textContent="This pharmacy already has a medicine with that name.";return;}
    const price=Number(value("price"));if(!Number.isFinite(price)||price<0){feedback.textContent="Enter a valid non-negative price.";return;}
    let next;
    if(kind==="price")next=old.map(item=>String(item.id)===medicineId?{...item,price,updatedAt:new Date().toISOString()}:item);
    else{
      const quantity=Number(value("quantity"));if(!Number.isInteger(quantity)||quantity<0){feedback.textContent="Stock quantity must be a whole number greater than or equal to zero.";return;}
      const previous=old.find(item=>String(item.id)===medicineId);const medicine={...(previous||{}),id:medicineId||globalThis.crypto?.randomUUID?.()||`med-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,name:value("name"),image:value("image"),category:value("category"),activeIngredient:value("activeIngredient"),price,quantity,expiry:value("expiry"),listed:data.get("listed")==="on",updatedAt:new Date().toISOString()};medicine.available=medicine.listed&&quantity>0;
      if (!previous) medicine.createdAt = new Date().toISOString();
      next=previous?old.map(item=>String(item.id)===medicineId?medicine:item):[...old,medicine];
    }
    if(!(await pharmacyApi.updatePharmacy(id,{inventory:next}))){feedback.textContent="Could not save medicine changes.";return;}
    dialog.close();toast(kind==="price"?"Medicine price updated.":medicineId?"Medicine updated.":"Medicine added.");render();
  });
  root.querySelector("[data-orders]").addEventListener("click",event=>{
    const button=event.target.closest("[data-order-detail]");if(!button)return;const order=orders().find(item=>String(item.id)===button.dataset.orderDetail);if(!order)return;
    const modal=document.querySelector("[data-order-dialog]");
    const status=modal.querySelector("[data-order-status]");status.textContent=order.status||"Pending";status.hidden=false;
    const target=modal.querySelector("[data-order-detail]");target.replaceChildren();
    const fields=[["Order ID",order.reference||order.id],["Customer",order.customerName||order.customerReference||"Customer"],...(order.customerEmail?[["Email",order.customerEmail]]:[]),["Items",(order.items||[]).map(line=>`${line.name} × ${line.quantity}`).join(", ")||"—"],["Order date",dateText(order.placedAt||order.createdAt,true)],...(order.subtotal!=null?[["Subtotal",`JOD ${Number(order.subtotal).toFixed(2)}`]]:[]),["Total",`JOD ${Number(order.total||0).toFixed(2)}`],["Payment status",order.paymentStatus||"Not recorded"],...(order.commissionAmount!=null?[["Nabda | نبضة commission",`JOD ${Number(order.commissionAmount).toFixed(2)}`]]:[]),...(order.rejectionReason||order.cancelReason?[["Rejection reason",order.rejectionReason||order.cancelReason]]:[])];
    fields.forEach(([label,value])=>{const field=document.getElementById("nb-detail-field-template").content.firstElementChild.cloneNode(true);field.querySelector("dt").textContent=label;field.querySelector("dd").textContent=String(value??"Not recorded");if(["Items","Rejection reason"].includes(label))field.classList.add("detail-row--wide");target.append(field);});
    const historyHost=modal.querySelector("[data-order-history]");historyHost.replaceChildren();
    if(Array.isArray(order.statusHistory)&&order.statusHistory.length){const section=document.getElementById("nb-detail-section-template").content.firstElementChild.cloneNode(true);section.querySelector("h3").textContent="Order history";const history=document.createElement("ol");history.className="order-history";order.statusHistory.forEach(entry=>{const li=document.createElement("li"),dot=document.createElement("i"),copy=document.createElement("div"),title=document.createElement("b"),meta=document.createElement("small");title.textContent=entry.status||"Status update";meta.textContent=`${dateText(entry.at,true)} · ${entry.actor||"Nabda | نبضة"}${entry.reason?` · ${entry.reason}`:""}`;copy.append(title,meta);li.append(dot,copy);history.append(li);});section.querySelector("[data-detail-section-body]").append(history);historyHost.append(section);}
    modal.showModal();
  });
  document.querySelectorAll("[data-close]").forEach(button=>button.addEventListener("click",()=>button.closest("dialog")?.close()));
  document.querySelectorAll("dialog").forEach(modal=>modal.addEventListener("click",event=>{if(event.target===modal)modal.close();}));
  document.querySelectorAll(".menu-toggle").forEach(button=>button.addEventListener("click",()=>{const open=document.body.classList.toggle("sidebar-open");button.setAttribute("aria-expanded",String(open));}));
  store?.subscribe(render);render();
  if(id&&new URLSearchParams(location.search).get("edit")==="1"&&pharmacy())openForm("profile");
})();
