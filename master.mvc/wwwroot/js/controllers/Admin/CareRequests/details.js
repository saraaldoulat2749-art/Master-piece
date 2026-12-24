/* Read-only presentation of the care request supplied to the authorized admin. */
(() => {
  const missing = "Not provided";
  const locale = () => document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-GB";
  const present = value => value !== null && value !== undefined && value !== "";
  const money = value => present(value) && Number.isFinite(Number(value)) ? `JOD ${Number(value).toFixed(2)}` : missing;
  const dateOnly = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return missing;
    const date = new Date(value + "T12:00:00+03:00");
    return Number.isNaN(date.getTime()) ? missing : new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeZone: "Asia/Amman" }).format(date);
  };
  function formatPreferredTime(value) {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(String(value || '').trim());
    if (!match) return value || missing;
    const hours = Number(match[1]);
    return new Intl.DateTimeFormat(locale(), { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" })
      .format(new Date(Date.UTC(2000, 0, 1, hours, Number(match[2]))));
  }
  function model(record) {
    const details = record.requestDetails && typeof record.requestDetails === "object" ? record.requestDetails : {};
    const field = key => details[key] ?? record[key];
    const raw = String(record.status || "New").toLowerCase();
    const state = ["completed", "closed"].includes(raw) ? "Completed"
      : raw === "cancelled" ? "Cancelled" : raw === "rejected" ? "Rejected"
      : raw === "in progress" ? "In Progress"
      : ["confirmed", "accepted", "approved"].includes(raw) ? "Confirmed"
      : raw === "pending" || raw === "requested" ? "Pending" : String(record.status || "Pending");
    const verified = record.depositPaymentStatus === "Paid" && record.paymentVerified === true && record.refundStatus !== "Refunded";
    const payment = verified ? "Deposit Paid" : record.refundStatus === "Refunded" ? "Refunded" : "Pending";
    const trip = { oneway: "One-way accompaniment", roundtrip: "Round trip with waiting" }[field("tripOption")] || field("tripOption");
    const requirements = [["Requested Tasks", field("tasks")], ["Family Instructions", field("notes")],
      ["Pickup location", field("pickupType")], ["Pickup Address", field("pickupAddress")], ["Destination", field("destination")],
      ["Destination Type", field("destinationType")], ["Trip Option", trip], ["Wait During Appointment", field("waitAppointment")],
      ["Support Inside Facility", field("insideFacility")], ["Preferred shift", field("shift")]];
    const hasValue = value => present(value) && (!Array.isArray(value) || value.length > 0);
    const populated = rows => rows.filter(([, value]) => hasValue(value));
    return {
      state, verified, payment,
      overview: populated([["Family Contact", field("contactName") || record.client], ["Service", record.service], ["Preferred Date", dateOnly(record.date)], ["Preferred Time", formatPreferredTime(record.time)], ["Duration (hours)", record.duration], ["Assigned Nurse", record.assignedNurseName], ["City / Area", [field("city"), field("area")].filter(Boolean).join(" / ")], ["Schedule", field("schedule")], ["Booking Status", state], ["Cancellation Reason", record.cancelReason], ["Rejection Reason", record.rejectionReason]]),
      finances: populated([["Estimated Total (JOD)", present(record.totalPrice ?? record.estimatedTotal) ? money(record.totalPrice ?? record.estimatedTotal) : null], ["Deposit Paid (JOD)", verified ? money(record.depositPaid) : null], ["Remaining Balance (JOD)", present(record.remainingBalance) ? money(record.remainingBalance) : null]]),
      sections: [
        ["Contact Details", populated([["Elderly Person", record.elderlyName], ["Contact Phone", field("contactPhone") || record.phone], ["Email", field("contactEmail") || record.email], ["Care Address", record.address || field("pickupAddress")]])],
        ["Care Requirements", populated(requirements)]
      ].filter(([, rows]) => rows.length)
    };
  }
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const display = value => !present(value) || (Array.isArray(value) && !value.length) ? missing : Array.isArray(value) ? value.join(", ") : String(value);
  const translations = { "Pickup location": "carePickupLocation", "Preferred shift": "carePreferredShift", "One-way accompaniment": "careOneWay", "Round trip with waiting": "careRoundTrip" };
  function translatedText(tag, className, value) {
    const node = element(tag, className, value);
    if (translations[value]) { node.dataset.i18n = translations[value]; node.dataset.i18nNs = "admin-ui"; }
    return node;
  }
  function grid(rows, className = "") {
    const list = document.querySelector("#nb-detail-grid-template").content.firstElementChild.cloneNode(true);
    list.className = "care-details-grid nb-details__grid " + className;
    rows.forEach(([label, value]) => {
      const row = document.querySelector("#nb-detail-field-template").content.firstElementChild.cloneNode(true);
      row.className = "care-details-field nb-details__field";
      const content = translatedText("dd", "", display(value));
      if (!translations[display(value)]) content.dataset.i18nDynamic = "true";
      row.replaceChildren(translatedText("dt", "", label), content);
      list.append(row);
    });
    return list;
  }
  function open(record) {
    if (!window.CarePlusAuth?.hasDemoAdminSession()) return;
    const dialog = document.querySelector("[data-care-details-dialog]");
    if (!dialog) return;
    if (!dialog.dataset.careDetailsBound) {
      dialog.dataset.careDetailsBound = "true";
      dialog.querySelectorAll("[data-care-close]").forEach(button => button.addEventListener("click", () => dialog.close()));
      dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
      dialog.addEventListener("close", () => {
        dialog.querySelector("[data-care-details-content]").replaceChildren();
        dialog.querySelector("[data-care-booking-badge]").replaceChildren();
      });
    }
    const data = model(record);
    const badge = element("span", "care-details-badge care-details-badge--" + data.state.toLowerCase().replaceAll(" ", "-"), data.state);
    dialog.querySelector("[data-care-booking-badge]").replaceChildren(badge);
    const content = dialog.querySelector("[data-care-details-content]");
    content.replaceChildren();
    const overview = document.getElementById("nb-care-overview-template").content.firstElementChild.cloneNode(true);
    overview.setAttribute("aria-label", "Booking information");
    overview.querySelector("h3").textContent = "Booking Information";
    overview.querySelector("dl").replaceWith(grid(data.overview.filter(([name]) => name !== "Booking Status")));
    content.append(overview);
    const payment = document.getElementById("nb-care-payment-template").content.firstElementChild.cloneNode(true);
    payment.setAttribute("aria-label", "Payment summary");
    payment.querySelector("h3").textContent = "Payment Summary";
    payment.querySelector("dl").replaceWith(grid(data.finances, "care-details-amounts nb-details__grid"));
    payment.querySelector("[data-payment-label]").textContent = "Deposit Payment Status";
    const paymentValue = payment.querySelector("[data-payment-value]");
    paymentValue.className = "care-details-badge " + (data.verified ? "care-details-badge--completed" : "care-details-badge--neutral");
    paymentValue.textContent = data.payment;
    content.append(payment);
    const accordions = document.createElement("div"); accordions.className = "care-details-accordions";
    const panels = [];
    data.sections.forEach(([title, rows], index) => {
      const section = document.getElementById("nb-care-accordion-template").content.firstElementChild.cloneNode(true);
      const trigger = section.querySelector("button");
      trigger.type = "button";
      trigger.id = "care-details-trigger-" + index;
      trigger.setAttribute("aria-expanded", "false");
      trigger.setAttribute("aria-controls", "care-details-panel-" + index);
      trigger.querySelector("span").textContent = title;
      const panel = section.querySelector(".care-details-panel");
      panel.id = "care-details-panel-" + index;
      panel.setAttribute("aria-labelledby", trigger.id);
      panel.querySelector("dl").replaceWith(grid(rows, "care-details-accordion-grid nb-details__grid"));
      panels.push({ trigger, panel });
      trigger.addEventListener("click", () => {
        const expanded = trigger.getAttribute("aria-expanded") !== "true";
        panels.forEach(item => {
          item.trigger.setAttribute("aria-expanded", "false");
          item.panel.setAttribute("aria-hidden", "true");
          item.panel.inert = true;
        });
        trigger.setAttribute("aria-expanded", String(expanded));
        panel.setAttribute("aria-hidden", String(!expanded));
        panel.inert = !expanded;
      });
      accordions.append(section);
    });
    content.append(accordions);
    if (!dialog.open) dialog.showModal();
    dialog.querySelector("[data-care-close]").focus();
  }
  window.CarePlusCareDetails = Object.freeze({ open });
})();
