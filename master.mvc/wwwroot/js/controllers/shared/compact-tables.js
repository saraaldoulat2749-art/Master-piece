/* Present existing table rows compactly without changing their data or handlers.
 * Controls stay under their original tbody so delegated actions/forms still work.
 */
(() => {
  const t = (key, options = {}) => window.NabdaI18n?.t(key, { ns: "common", ...options }) || key;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("../../shared/compact-tables.css?v=inventory-action-equal-buttons-2", document.currentScript.src).href;
  document.head.append(css);
  const columns = new WeakMap();
  const headerTranslations = new WeakMap();
  let sequence = 0;
  const node = (tag, className, text) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  };
  const normalize = text => text.trim().toLowerCase().replace(/\s+/g, " ");
  function indexes(labels, translations = []) {
    let name = labels.findIndex(label => /^(name|patient|family contact|customer|customer ref\.?|medicine|elderly person|request \/ elderly person)$/.test(normalize(label)));
    if (name < 0) name = 0;
    let status = labels.findIndex(label => /^(status|booking status|appointment status|order status)$/.test(normalize(label)));
    if (status < 0) status = labels.findIndex(label => /^(availability|stock status)$/.test(normalize(label)));
    if (status < 0) status = translations.findIndex(item => /(^|[._-])(status|availability)([._-]|$)/i.test(item?.key || ""));
    if (status < 0) status = labels.findIndex(label => /^(الحالة|حالة الحجز|حالة الموعد|حالة الطلب|حالة التوفر|التوفر|حالة المخزون)$/.test(normalize(label)));
    return { name, status };
  }
  const isPharmacyInventory = table => table.tBodies[0]?.id === "inventoryRows";
  function plainName(cell) {
    return (cell?.querySelector("strong,b,h3")?.textContent || cell?.childNodes[0]?.textContent || cell?.textContent || "Not provided").trim() || "Not provided";
  }
  function compact(table) {
    // The medicine catalog has inline edit/delete actions; keep them directly in its table.
    if (table.closest("#view-medicines, #view-orders")) return;
    // Some tables own a dedicated dialog and should not get a second generic record dialog.
    if (table.hasAttribute("data-native-details")) return;
    const head = table.tHead;
    if (!head?.rows.length) return;
    let labels = columns.get(table);
    if (!head.rows[0].hasAttribute("data-compact-header")) {
      labels = [...head.rows[0].cells].map(cell => cell.textContent.trim());
      headerTranslations.set(table, [...head.rows[0].cells].map(cell => ({ key: cell.dataset.i18n, ns: cell.dataset.i18nNs })));
      if (labels.length < 2) return;
      columns.set(table, labels);
      const row = document.createElement("tr"); row.dataset.compactHeader = "";
      [t("fields.name"), t("fields.status"), t("fields.details")].forEach(label => {
        const th = node("th", "", label); th.scope = "col"; row.append(th);
      });
      head.replaceChildren(row);
    }
    if (!labels) return;
    table.classList.add("cp-compact-table");
    const { name, status } = isPharmacyInventory(table) ? { name: 0, status: 4 } : indexes(labels, headerTranslations.get(table));
    for (const body of table.tBodies) for (const row of [...body.rows]) {
      if (row.hasAttribute("data-compact-row")) continue;
      const cells = [...row.cells];
      const inventoryMedicineId = isPharmacyInventory(table) ? cells[6]?.querySelector("[data-stock-form]")?.dataset.stockForm : null;
      if (cells.length < 2 || cells[0].colSpan > 1) continue;
      row.dataset.compactRow = "";
      const nameText = plainName(cells[name]);
      const nameCell = node("td", "cp-table-name", nameText);
      const statusCell = node("td", "cp-table-status");
      const badge = cells[status]?.querySelector(".status, .status-badge, .stock-badge");
      if (badge) statusCell.append(badge.cloneNode(true));
      else statusCell.append(node("span", "cp-table-status-label", cells[status]?.textContent.trim() || t("status.notProvided")));
      const detailCell = node("td", "cp-table-details");
      const button = node("button", "cp-table-details-button", t("buttons.viewDetails"));
      button.type = "button"; button.setAttribute("aria-label", t("table.viewDetailsFor", { name: nameText }));
      detailCell.append(button);
      cells.forEach(cell => { cell.hidden = true; });
      row.append(nameCell, statusCell, detailCell);
      const doctorAppointment = body.id === "appointmentRows";

      // Keep the existing rich care request modal and its privacy controls.
      const careRequest = table.closest('[data-admin-page="careRequests"]');
      const nurseRequest = ["requestRows", "visitRows"].includes(body.id);
      const nursePatient = body.id === 'patientCards';
      const pharmacyOrder = body.hasAttribute("data-orders");
      const existingDetails = careRequest || nurseRequest ? row.querySelector('button[data-action="details"]') : nursePatient ? row.querySelector('button[data-action="patient-details"]') : pharmacyOrder ? row.querySelector('button[data-order-detail]') : null;
      if (existingDetails) {
        button.addEventListener("click", async () => {
          existingDetails.click();
          const dialog = document.querySelector(careRequest ? "[data-care-details-dialog]" : nurseRequest ? "#requestDialog" : nursePatient ? '#patientCareDialog' : "[data-order-dialog]");
          const footer = dialog?.querySelector(careRequest ? ".care-details-footer" : ".dialog-actions");
          if (!footer) return;
          footer.querySelector("[data-compact-actions]")?.remove();
          if (body.id === "requestRows") return;
          const actions = node("div", "cp-table-extra-actions"); actions.dataset.compactActions = "";
          cells.flatMap(cell => [...cell.querySelectorAll("button,select,a")]).forEach(original => {
            if (original === existingDetails) return;
            if (original.tagName === "SELECT") {
              const proxy = original.cloneNode(true);
              proxy.removeAttribute("id");
              proxy.addEventListener("change", () => { original.value = proxy.value; original.dispatchEvent(new Event("change", { bubbles: true })); });
              actions.append(proxy); return;
            }
            const proxy = node("button", ["delete", "reject"].includes(original.dataset.action) ? "cp-table-action-danger" : "cp-table-details-button", original.textContent);
            proxy.type = "button";
            proxy.disabled = original.disabled;
            proxy.addEventListener("click", () => { dialog.close(); original.click(); }); actions.append(proxy);
          });
          footer.append(actions);
        });
        continue;
      }

      // Native dialog remains inside this row: existing delegated listeners still receive events.
      const template = document.getElementById("nb-detail-dialog-template");
      const dialog = template?.content.firstElementChild?.cloneNode(true);
      if (!dialog) continue;
      const id = "cp-table-title-" + ++sequence;
      dialog.setAttribute("aria-labelledby", id);
      dialog.querySelector(".nb-details__subtitle").textContent = t("table.recordDetails");
      const title = dialog.querySelector("h2"); title.id = id; title.textContent = nameText;
      const close = dialog.querySelector(".nb-details__close"); close.setAttribute("aria-label", t("table.closeRecordDetails"));
      close.addEventListener("click", () => dialog.close());
      const statusBadge = dialog.querySelector(".nb-details__status");
      statusBadge.textContent = cells[status]?.textContent.trim() || "";
      statusBadge.hidden = !statusBadge.textContent;
      dialog.querySelector(".nb-details__section-title").textContent = t("table.recordDetails");
      const list = dialog.querySelector(".cp-table-detail-grid");
      const cancellationReason = row.querySelector(".cancel-reason");
      const cancellationReasonText = cancellationReason?.querySelector(".cancel-reason__copy > span")?.textContent.trim() || "";
      cancellationReason?.remove();
      const actionSection = dialog.querySelector(".cp-table-record-actions");
      actionSection.setAttribute("aria-label", t("fields.actions"));
      actionSection.querySelector("h3").textContent = t("fields.actions");
      const actionControls = actionSection.querySelector(".cp-table-record-action-controls");
      cells.forEach((cell, index) => {
        if (doctorAppointment && index === name && normalize(labels[index]) === "patient" && plainName(cell) === nameText) return;
        if (index === status) return;
        if ((isPharmacyInventory(table) ? index === 6 : /actions|manage|review|update stock/i.test(labels[index] || "")) && cell.querySelector("button,form,select,a")) {
          const group = node("div", "cp-table-record-action-group");
          group.append(...cell.childNodes);
          actionControls.append(group);
          return;
        }
        const field = document.querySelector("#nb-detail-field-template").content.firstElementChild.cloneNode(true);
        field.className = "cp-table-detail-field nb-details__field";
        const label = node("dt", "", labels[index] || t("table.additionalDetails"));
        const translation = headerTranslations.get(table)?.[index];
        if (translation?.key) { label.dataset.i18n = translation.key; label.dataset.i18nNs = translation.ns || "common"; }
        field.replaceChildren(label);
        const value = node("dd");
        if (!cell.textContent.trim() && !cell.querySelector("input,select,button,a,form")) value.textContent = t("status.notProvided");
        else value.append(...cell.childNodes);
        field.append(value);
        if (value.querySelector("button,form,select,.cancel-reason")) field.classList.add("cp-table-detail-field--wide");
        list.append(field);
      });
      if (isPharmacyInventory(table)) {
        const medicineId = inventoryMedicineId;
        if (medicineId) {
          const edit = node("button", "cp-table-details-button", t("buttons.edit"));
          edit.type = "button";
          edit.addEventListener("click", () => {
            dialog.close();
            window.CarePlusPharmacyEditMedicine?.(medicineId);
          });
          const remove = node("button", "cp-table-action-danger", t("buttons.delete"));
          remove.type = "button";
          remove.addEventListener("click", () => {
            dialog.close();
            window.CarePlusPharmacyDeleteMedicine?.(medicineId);
          });
          actionControls.append(edit, remove);
        }
      }
      const done = dialog.querySelector(".nb-details__done"); done.textContent = t("buttons.done");
      done.addEventListener("click", () => dialog.close());
      if (cancellationReasonText) {
        const reasonSection = dialog.querySelector(".cp-table-record-note");
        reasonSection.hidden = false;
        reasonSection.querySelector("h3").textContent = t("table.patientCancellationReason");
        reasonSection.querySelector("p").textContent = cancellationReasonText;
      }
      actionSection.hidden = !actionControls.children.length;
      detailCell.append(dialog);
      button.addEventListener("click", () => { if (!dialog.open) dialog.showModal(); close.focus(); });
      dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    }
  }
  let observer;
  function refresh() {
    observer?.disconnect();
    document.querySelectorAll("table").forEach(compact);
    observer.observe(document.body, { childList: true, subtree: true });
  }
  function start() { observer = new MutationObserver(refresh); refresh(); }
  window.NabdaAdminNavigation?.onDispose(() => observer?.disconnect());
  if (document.readyState === "loading") window.CarePlusOnReady(start, { once: true });
  else start();
})();
