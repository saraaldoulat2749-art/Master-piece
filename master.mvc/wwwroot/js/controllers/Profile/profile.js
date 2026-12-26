(async () => {
  await Promise.allSettled([
    window.CarePlusAuthReady || Promise.resolve(),
    window.CarePlusPending || Promise.resolve()
  ]);
  const dataStore = window.CarePlusData;
  const byId = id => document.getElementById(id);
  const tr = (key, options = {}) => window.NabdaI18n?.customer(key, options) || key;
  const label = value => window.NabdaI18n?.customerLabel(value) || value;
  const isCompleted = value => ["completed", "closed", "delivered"].includes(String(value || "").trim().toLowerCase());
  const feeStatus = (status, paymentStatus) => isCompleted(status) ? tr("serviceFeesPaid") : label(paymentStatus || "Pending");
  let pendingCancellationId = "";
  let pendingCareCancellationId = "";
  let pendingPharmacyOrderId = "";
  let pendingStoreOrderId = "";
  let openAppointmentDetailsId = "";
  let openCareRequestDetailsId = "";
  byId("details-dialog").addEventListener("close", () => { openAppointmentDetailsId = ""; openCareRequestDetailsId = ""; });
  // The client session state can be empty briefly after navigation even when
  // the server cookie is valid. Prefer the authenticated account returned by
  // /api/auth/me so profile navigation cannot fall through to a stale
  // professional onboarding selection.
  const authenticatedAccount = window.CarePlusAuth?.currentAccount?.() || window.CarePlusServerAccount || null;
  let identity = String(authenticatedAccount?.email || window.CarePlusPageState.session.getItem("careplusDemoIdentity") || "").trim();
  let identityLower = identity.toLowerCase();
  if (window.CarePlusAuth?.hasDemoAdminSession()) {
    window.location.replace("/Admin/Dashboard/Index");
    return;
  }
  if (!identity) {
    const loginUrl = new URL("/Auth/Login", window.location.origin);
    loginUrl.searchParams.set("returnTo", window.location.href);
    window.location.replace(loginUrl.href);
    return;
  }
  let user = dataStore?.list("users").find(item => item.email?.toLowerCase() === identityLower || item.phone === identity);
  if (!user && identity) user = dataStore?.upsertDemoUser(identity);
  // The patient profile is authorized by the server. A previous professional
  // application selection must not redirect this account to verification.
  if (!dataStore || !user) {
    const showUnavailable = () => {
      byId("profile-name").textContent = tr("profileUnavailable");
      byId("profile-welcome").textContent = tr("profileMatchError");
    };
    showUnavailable();
    window.addEventListener("nabda:languagechanged", showUnavailable);
    return;
  }

  const dateFormat = value => {
    if (!value) return tr("notAdded");
    const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
    return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date);
  };
  const displayTime = value => {
    const raw = String(value || '').trim();
    const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(raw);
    if (!match) return raw || tr("timeMissing");
    const hour = Number(match[1]);
    return `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? tr("carePm") : tr("careAm")}`;
  };
  const initials = value => String(value || "Nabda | نبضة").trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  const iconPaths = {
    calendar: '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 10h16"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    pin: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    duration: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l-3 2"/>',
    payment: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18m-14 5h4"/>',
    heart: '<path d="M20.5 8.7c0 5.3-8.5 10.6-8.5 10.6S3.5 14 3.5 8.7A4.7 4.7 0 0 1 12 6.3a4.7 4.7 0 0 1 8.5 2.4Z"/>',
    bag: '<path d="M4 8h16l1 12H3L4 8Z"/><path d="M8 8a4 4 0 0 1 8 0"/>',
    medical: '<path d="M12 4v16m-8-8h16"/>'
  };
  function makeIcon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
    svg.classList.add("profile-icon"); svg.innerHTML = iconPaths[name] || iconPaths.medical;
    return svg;
  }
  const today = () => {
    const date = new Date();
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const scheduledTimePassed = record => window.NabdaScheduledServiceTime?.hasPassed(record) || false;
  const scheduledTimeMessage = () => tr("scheduledServiceTimePassed");
  function addDays(days) {
    const date = new Date(`${today()}T12:00:00`);
    date.setDate(date.getDate() + days);
    return date.toISOString().slice(0, 10);
  }
  const isAppointmentUpcoming = appointment => Boolean(window.NabdaScheduledServiceTime?.startAt(appointment) > Date.now()) && !["completed", "cancelled", "rejected", "expired"].includes(String(appointment.status || "").toLowerCase());
  const matchesUser = record => String(record.userId ?? "") === String(user.id)
    || String(record.bookingUserId ?? "") === String(user.id)
    || String(record.email || record.customer?.email || "").toLowerCase() === identityLower
    || String(record.phone || record.customer?.phone || "") === identity;
  let appointmentFilter = "upcoming";
  let careFilter = "upcoming";
  let orderFilter = "upcoming";
  let toastTimeout;

  function showToast(message) {
    const toast = byId("profile-toast");
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => toast.classList.remove("is-visible"), 2800);
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function fillRow(parent, fieldLabel, value) {
    const wide = ["Pickup address", "Destination", "Rejection reason", "Cancellation reason", "Notes"].includes(fieldLabel);
    const row = document.getElementById("profile-detail-row-template").content.firstElementChild.cloneNode(true);
    row.className = `detail-row${wide ? " detail-row--wide" : ""}${fieldLabel === "Appointment ID" ? " detail-row--id" : ""}`;
    row.querySelector("span").textContent = label(fieldLabel);
    row.querySelector("strong").textContent = value || tr("notProvided");
    parent.append(row);
  }

  function showDetails(title, rows, items = []) {
    openAppointmentDetailsId = "";
    openCareRequestDetailsId = "";
    const dialog = byId("details-dialog");
    dialog.classList.toggle("profile-dialog--appointment", title === "Appointment details");
    dialog.classList.toggle("profile-dialog--care-request", title === "Care request details");
    dialog.classList.toggle("profile-dialog--order", title === "Order details");
    byId("details-title").textContent = label(title);
    dialog.querySelector(".appointment-id-subtitle")?.remove();
    const detailStatus = byId("profile-detail-status");
    const statusRow = rows.find(([field]) => /status/i.test(field));
    detailStatus.textContent = statusRow ? label(String(statusRow[1] || "")) : "";
    detailStatus.hidden = !detailStatus.textContent;
    const visibleRows = statusRow ? rows.filter(row => row !== statusRow) : rows;
    const content = byId("details-content");
    content.replaceChildren();
    visibleRows.forEach(([fieldLabel, value]) => fillRow(content, fieldLabel, value));
    if (items.length) {
      const group = document.getElementById("profile-detail-items-template").content.firstElementChild.cloneNode(true);
      group.querySelector("h3").textContent = label("Items in this order");
      const itemHolder = group.querySelector("[data-detail-items]");
      items.forEach(([name, value]) => {
        const line = document.getElementById("profile-detail-item-template").content.firstElementChild.cloneNode(true);
        line.querySelector("span").textContent = label(name); line.querySelector("strong").textContent = value; itemHolder.append(line);
      });
      content.append(group);
    }
    dialog.showModal();
  }

  function showAppointmentDetails(appointment) {
    appointment = dataStore.get("appointments", appointment.id) || appointment;
    openAppointmentDetailsId = String(appointment.id);
    openCareRequestDetailsId = "";
    const rawStatus = String(appointment.status || "Pending").toLowerCase() === "requested" ? "Pending" : appointment.status || "Pending";
    const status = window.NabdaScheduledServiceTime?.displayStatus(rawStatus, appointment) || rawStatus;
    const doctorProfile = dataStore.list("doctorProfiles").find(item => String(item.doctorId || item.id || "") === String(appointment.doctorId || ""));
    const clinicLocation = appointment.area || appointment.clinicAddress || appointment.doctorArea || doctorProfile?.address || doctorProfile?.workplace || "";
    const dialog = byId("details-dialog");
    dialog.classList.add("profile-dialog--appointment");
    dialog.classList.remove("profile-dialog--care-request", "profile-dialog--order");
    const title = byId("details-title");
    title.textContent = tr("appointmentDetails");
    dialog.querySelector(".appointment-id-subtitle")?.remove();
    const subtitle = makeElement("p", "appointment-id-subtitle", tr("appointmentNumber", { id: appointment.id }));
    title.after(subtitle);
    const detailStatus = byId("profile-detail-status");
    detailStatus.textContent = label(status);
    detailStatus.hidden = !status;

    const content = byId("details-content");
    content.replaceChildren();
    const information = makeElement("section", "appointment-detail-section appointment-detail-section--information");
    information.append(makeElement("h3", "appointment-detail-section__title", tr("appointmentInformation")));
    const fieldGrid = makeElement("div", "appointment-info-grid");
    [["Doctor", appointment.doctor], ["Specialty", appointment.specialty], ["Date", dateFormat(appointment.date)], ["Time", displayTime(appointment.time)], ["clinicLocation", clinicLocation]].forEach(([field, value]) => {
      const card = makeElement("div", "appointment-info-card");
      card.append(makeElement("span", "", field === "clinicLocation" ? tr(field) : label(field)), makeElement("strong", "", value || tr("notProvided")));
      fieldGrid.append(card);
    });
    const appointmentStatus = String(appointment.status || "").toLowerCase();
    const reasonDetails = appointmentStatus === "rejected"
      ? ["Rejection reason", appointment.rejectionReason]
      : appointmentStatus === "cancelled" ? ["Cancellation reason", appointment.cancelReason] : null;
    if (reasonDetails) {
      const reasonCard = makeElement("div", "appointment-info-card");
      reasonCard.append(
        makeElement("span", "", label(reasonDetails[0])),
        makeElement("strong", "", String(reasonDetails[1] || "").trim() || tr("notProvided"))
      );
      fieldGrid.append(reasonCard);
    }
    information.append(fieldGrid);
    content.append(information);
    if (status === "Expired") {
      const notice = makeElement("p", "order-payment-waiting", scheduledTimeMessage());
      notice.setAttribute("role", "status");
      content.append(notice);
    }

    const fee = Math.max(0, Number(appointment.consultationFee) || 0);
    if (fee > 0) {
      const completed = isCompleted(appointment.status);
      const requiredDeposit = Math.max(0, Number(appointment.depositAmount) || 0);
      const depositPaid = Math.max(0, Number(appointment.depositPaid) || 0);
      const amountPaid = completed ? fee : depositPaid;
      const remaining = completed ? 0 : Math.max(0, fee - depositPaid);
      const progress = Math.min(100, Math.round((amountPaid / fee) * 100));
      const paymentStatus = completed || amountPaid >= fee ? tr("paid") : amountPaid > 0 ? tr("partiallyPaid") : feeStatus(appointment.status, appointment.paymentStatus);
      const payment = makeElement("section", "appointment-detail-section appointment-detail-section--payment");
      const paymentHeading = makeElement("div", "appointment-payment-heading");
      paymentHeading.append(makeElement("h3", "appointment-detail-section__title", tr("paymentSummary")), makeElement("span", `appointment-payment-status${paymentStatus === tr("partiallyPaid") ? " is-partial" : ""}`, label(paymentStatus)));
      payment.append(paymentHeading);
      const amounts = makeElement("div", "appointment-payment-lines");
      [["Consultation fee", fee], ["Required deposit", requiredDeposit], [completed ? "Total paid" : "Deposit paid", amountPaid]].forEach(([field, amount]) => {
        const line = makeElement("div", "appointment-payment-line");
        line.append(makeElement("span", "", label(field)), makeElement("strong", "", `JOD ${Number(amount).toFixed(2)}`));
        if ((field === "Deposit paid" && depositPaid > 0) || (field === "Total paid" && completed)) line.classList.add("is-paid");
        amounts.append(line);
      });
      payment.append(amounts);
      const progressWrap = makeElement("div", "appointment-deposit-progress");
      const track = makeElement("div", "appointment-deposit-progress__track");
      const fill = makeElement("span", "appointment-deposit-progress__fill");
      fill.style.width = `${progress}%`;
      track.append(fill);
      progressWrap.append(track, makeElement("span", "appointment-deposit-progress__note", tr("depositProgress", { percent: progress })));
      payment.append(progressWrap);
      const balance = makeElement("div", "appointment-balance");
      balance.append(makeElement("strong", "", label("Remaining balance")), makeElement("b", "", `JOD ${remaining.toFixed(2)}`));
      payment.append(balance);
      content.append(payment);
    }
    if (!dialog.open) dialog.showModal();
  }

  function setStatusBadge(status) {
    const label = status || "Pending";
    const statusKeys = { pending: "pending", requested: "pending", accepted: "accepted", confirmed: "confirmed", completed: "completed", expired: "expired", cancelled: "cancelled", canceled: "cancelled", rejected: "rejected", processing: "processing", preparing: "preparing", delivered: "delivered", placed: "placed", paid: "paid", "out for delivery": "outForDelivery" };
    const key = statusKeys[String(label).toLowerCase()];
    const badge = makeElement("span", "status-badge", key ? window.NabdaI18n.t("status." + key, { ns: "common" }) : label);
    if (["confirmed", "completed", "delivered", "approved", "accepted by careplus", "in progress", "paid"].includes(String(label).toLowerCase())) badge.classList.add("is-good");
    else if (["upcoming", "requested", "processing", "shipped", "pending", "placed", "due", "not due"].includes(String(label).toLowerCase())) badge.classList.add("is-waiting");
    else if (["rejected", "cancelled", "canceled", "refunded", "failed"].includes(String(label).toLowerCase())) badge.classList.add("is-negative");
    else badge.classList.add("is-muted");
    return badge;
  }

  function setProfileHeader() {
    const fullName = user.name || (identity.includes("@") ? identity.split("@")[0] : identity) || "Nabda | نبضة Member";
    byId("profile-name").textContent = tr("profileHello", { name: fullName });
    byId("profile-welcome").textContent = tr("profileWelcome");
    byId("profile-email").textContent = user.email || tr("emailMissing");
    byId("profile-phone").textContent = user.phone || tr("phoneMissing");
    const avatar = byId("profile-avatar");
    if (user.avatarData) {
      avatar.textContent = "";
      avatar.style.backgroundImage = `url("${user.avatarData}")`;
      avatar.style.backgroundSize = "cover";
      avatar.style.backgroundPosition = "center";
    } else {
      avatar.textContent = initials(fullName);
      avatar.style.backgroundImage = "";
      avatar.style.backgroundSize = "";
      avatar.style.backgroundPosition = "";
    }
    byId("profile-created").textContent = tr("memberSince", { date: dateFormat(user.createdAt || new Date().toISOString()) });
  }

  function renderPersonalInfo() {
    const values = [
      ["Full name", user.name], ["Email address", user.email], ["Phone number", user.phone],
      ["Date of birth", dateFormat(user.dateOfBirth)], ["Gender", user.gender], ["Address", user.address],
      ["City", user.city], ["Emergency contact", user.emergencyContact]
    ];
    const parent = byId("personal-info");
    parent.replaceChildren();
    values.forEach(([label, value]) => {
      const item = makeElement("div", "info-item");
      item.append(makeElement("span", "", window.NabdaI18n?.customerLabel(label) || label), makeElement("strong", "", value || tr("notProvided")));
      parent.append(item);
    });
  }

  function ownedRecords(collection) {
    return dataStore.list(collection).filter(matchesUser);
  }

  function emptyState(icon, title, message, linkText, href) {
    const box = makeElement("div", "empty-state");
    const iconHolder = makeElement("span", "empty-state__icon"); iconHolder.append(makeIcon(icon));
    box.append(iconHolder, makeElement("h3", "", label(title)), makeElement("p", "", label(message)));
    if (linkText && href) {
      const link = makeElement("a", "button button--outline", label(linkText));
      link.href = href; box.append(link);
    }
    return box;
  }

  function appendMeta(parent, icon, text) {
    const meta = makeElement("span");
    meta.append(makeIcon(icon), document.createTextNode(text));
    parent.append(meta);
  }

  function renderAppointments() {
    const appointments = ownedRecords("appointments");
    const query = byId("appointment-search").value.trim().toLowerCase();
    const visible = appointments.filter(item => {
      const status = String(window.NabdaScheduledServiceTime?.displayStatus(item.status, item) || item.status || "").toLowerCase();
      const group = ["cancelled", "rejected"].includes(status) ? "cancelled" : isAppointmentUpcoming(item) ? "upcoming" : "past";
      const searchText = [item.id, item.doctor, item.specialty, item.area, item.date, item.paymentStatus, item.rejectionReason].join(" ").toLowerCase();
      return group === appointmentFilter && searchText.includes(query);
    });
    const sortedVisible = dataStore.newestFirst(visible);
    const list = byId("appointment-list"); list.replaceChildren();
    if (!visible.length) {
      list.append(emptyState("calendar", `No ${appointmentFilter} appointments`, "Appointments booked with your Nabda | نبضة login will appear here.", "Book an appointment", "/Patient/Appointments/Index"));
      return;
    }
    sortedVisible.forEach(appointment => {
      const card = makeElement("article", "record-card appointment-card");
      card.dataset.recordId = String(appointment.id);
      const top = makeElement("div", "record-card__top");
      top.append(makeElement("span", "record-avatar", initials(appointment.doctor || "Doctor")));
      const copy = makeElement("div", "record-copy");
      copy.append(makeElement("h3", "", appointment.doctor || "Nabda | نبضة clinician"), makeElement("p", "", appointment.specialty || "Medical appointment"));
      const statusLabel = window.NabdaScheduledServiceTime?.displayStatus(appointment.status, appointment) || (String(appointment.status || "").toLowerCase() === "requested" ? "Pending" : appointment.status || "Pending");
      top.append(copy, setStatusBadge(statusLabel)); card.append(top);
      if (String(appointment.source || "").includes("demo")) card.append(makeElement("small", "demo-record-label", "Sample preview data"));
      const meta = makeElement("div", "record-meta");
      appendMeta(meta, "calendar", dateFormat(appointment.date)); appendMeta(meta, "clock", displayTime(appointment.time));
      const doctorProfile = dataStore.list("doctorProfiles").find(item => String(item.doctorId || item.id || "") === String(appointment.doctorId || ""));
      appendMeta(meta, "pin", appointment.area || appointment.clinicAddress || appointment.doctorArea || doctorProfile?.address || doctorProfile?.workplace || "Clinic details to be confirmed"); card.append(meta);
      if (Number(appointment.consultationFee) > 0) {
        const completed = isCompleted(appointment.status);
        const finance = makeElement("div", "appointment-finance");
        [
          ["Appointment ID", appointment.id], ["Consultation fee", `JOD ${Number(appointment.consultationFee).toFixed(2)}`],
          [completed ? "Total paid" : "Deposit paid", `JOD ${(completed ? Number(appointment.consultationFee) : Number(appointment.depositPaid || 0)).toFixed(2)}`],
          ["Required deposit", `JOD ${Number(appointment.depositAmount || 0).toFixed(2)}`],
          ["Remaining balance", `JOD ${isCompleted(appointment.status) ? "0.00" : Math.max(0, (Number(appointment.consultationFee)||0) - (Number(appointment.depositAmount)||0)).toFixed(2)}`],
          ["Doctor fee status", feeStatus(appointment.status, appointment.paymentStatus)]
        ].forEach(([label, value]) => {
          const item = makeElement("div", "appointment-finance__item");
          item.append(makeElement("span", "", window.NabdaI18n?.customerLabel(label) || label), makeElement("strong", "", value)); finance.append(item);
        });
        card.append(finance);
      }
      const actions = makeElement("div", "record-actions");
      const details = makeElement("button", "button button--outline", label("View details")); details.type = "button";
      details.addEventListener("click", () => showAppointmentDetails(appointment));
      actions.append(details);
      const acceptedByDoctor = ["confirmed", "accepted"].includes(String(appointment.status || "").toLowerCase());
      const depositPaid = ["paid", "demo simulated"].includes(String(appointment.depositPaymentStatus || "").toLowerCase());
      if (acceptedByDoctor && !depositPaid) {
        if (appointment.paymentDueAt) {
          const due = new Date(appointment.paymentDueAt);
          const dueText = Number.isNaN(due.getTime()) ? String(appointment.paymentDueAt) : new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Amman', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(due);
          actions.append(makeElement('span', 'order-payment-waiting appointment-payment-deadline', `Pay by ${dueText} (Amman time) to keep this appointment.`));
        }
        const pay = makeElement("a", "button button--primary", label("Pay deposit"));
        pay.href = `/Patient/Appointments/Payment?appointmentId=${encodeURIComponent(appointment.id)}`;
        actions.append(pay);
      } else if (String(appointment.paymentStatus || "") === "Awaiting Doctor Acceptance") {
        actions.append(makeElement("span", "order-payment-waiting", label("Deposit payment is available after the doctor accepts.")));
      }
      const canReschedule = ["pending", "requested", "accepted"].includes(String(appointment.status || "").trim().toLowerCase());
      if (isAppointmentUpcoming(appointment) && canReschedule) {
        const reschedule = makeElement("button", "button button--outline", "Reschedule"); reschedule.type = "button";
        reschedule.addEventListener("click", async () => (await openReschedule(appointment)));
        actions.append(reschedule);
      }
      const pendingBeforeAcceptance = ["requested", "pending", "pending deposit"].includes(String(appointment.status || "").trim().toLowerCase());
      if (pendingBeforeAcceptance) {
        const passed = scheduledTimePassed(appointment);
        const cancel = makeElement("button", "button button--danger", label("Cancel appointment")); cancel.type = "button";
        cancel.disabled = passed;
        if (passed) cancel.title = scheduledTimeMessage();
        else cancel.addEventListener("click", () => cancelAppointment(appointment));
        actions.append(cancel);
        if (passed) actions.append(makeElement("small", "order-payment-waiting", scheduledTimeMessage()));
      }
      card.append(actions); list.append(card);
    });
  }

  function requestStatus(request) {
    const status = String(request.status || "New").toLowerCase();
    return ({ new: "Pending", requested: "Pending", pending: "Pending", reviewing: "Pending", accepted: "Accepted", approved: "Accepted", contacted: "In Progress", "in progress": "In Progress", closed: "Completed", completed: "Completed", expired: "Expired", cancelled: "Cancelled", rejected: "Rejected" })[status] || request.status || "Pending";
  }

  function careDepositIsPaid(request) {
    return (request.paymentMode === "demo" && request.demoPaymentStatus === "Succeeded" && Boolean(request.demoTransactionReference))
      || (Number(request.depositAmount) > 0 && (String(request.depositPaymentStatus || "").toLowerCase() === "paid" || Number(request.depositPaid) >= Number(request.depositAmount)));
  }

  function careDetails(request) {
    let details = request.requestDetails || {};
    if (typeof details === "string") { try { details = JSON.parse(details); } catch { details = {}; } }
    return details && typeof details === "object" && !Array.isArray(details) ? details : {};
  }
  function careOption(value) {
    const key = {
      "Home care": "careHomeService", "Hospital companion": "careCompanionService",
      "One-time visit": "careOneTime", "Recurring daily": "careDaily", "Recurring weekly": "careWeekly",
      "Daytime": "careDaytime", "Overnight": "careOvernight", "Elderly person's home": "careElderlyHome",
      "Another address": "careAnotherAddress", "Hospital": "careHospital", "Medical clinic": "careMedicalClinic",
      "Medical center": "careMedicalCenter", oneway: "careOneWay", roundtrip: "careRoundTrip",
      Yes: "careYes", No: "careNo", "Not due": "careNotDue", Unpaid: "careUnpaid",
      "Awaiting Payment": "careAwaitingPayment", Paid: "carePaid",
      "Companionship and conversation": "careTaskCompanionship",
      "Assistance with daily activities": "careTaskDailyActivities",
      "Walking and mobility help": "careTaskMobility",
      "Meal preparation": "careTaskMeals",
      "Medication reminders according to existing instructions": "careTaskMedication",
      "Daytime companionship": "careTaskDaytime",
      "Overnight companionship": "careTaskOvernight",
      "Post-hospital non-medical assistance": "careTaskAfterHospital",
      "Specialized support from an appropriately qualified caregiver": "careTaskSpecialized",
      "Emotional support from the caregiver": "careTaskEmotional",
      "Intravenous treatments": "careTaskIntravenous",
      "Monitor blood glucose, blood pressure, and oxygen saturation": "careTaskVitals"
    }[value];
    return key ? tr(key) : label(value);
  }
  function careRequestRows(request, status, depositPaid) {
    const d = careDetails(request);
    const isCompanion = /companion/i.test(String(request.service || ""));
    const rows = [
      ["Care recipient", request.elderlyName || request.client], ["Service", careOption(request.service)],
      ["Requested date", dateFormat(request.date)], ["Preferred time", displayTime(request.time)],
      ["Duration", request.duration ? tr("careHoursPerVisit", { count: request.duration }) : ""],
      ["City", d.city || request.city], ["Area", d.area || request.area],
      [isCompanion ? "Pickup address" : "Home address", d.pickupAddress || request.address],
      ["Schedule", !isCompanion && d.schedule ? careOption(d.schedule) : ""],
      ["Preferred shift", !isCompanion && d.shift ? careOption(d.shift) : ""],
      ["Pickup type", isCompanion && d.pickupType ? careOption(d.pickupType) : ""],
      ["Destination type", isCompanion && d.destinationType ? careOption(d.destinationType) : ""],
      ["Destination", isCompanion ? d.destination || request.destination : ""],
      ["Trip arrangement", isCompanion && d.tripOption ? careOption(d.tripOption) : ""],
      ["Wait at appointment", isCompanion && d.waitAppointment ? careOption(d.waitAppointment) : ""],
      ["Accompany inside facility", isCompanion && d.insideFacility ? careOption(d.insideFacility) : ""],
      ["Family contact", d.contactName || request.client], ["Contact phone", d.contactPhone || request.phone],
      ["Email address", d.contactEmail || request.email],
      ["Support tasks", Array.isArray(d.tasks) ? d.tasks.map(careOption).join("، ") : ""],
      ["Additional instructions", d.notes || request.notes],
      ["Submitted", dateFormat(request.createdAt || request.date)], ["Status", status],
      ["Rejection reason", request.rejectionReason], ["Cancellation reason", request.cancelReason],
      ["Nurse fee status", isCompleted(request.status) ? tr("serviceFeesPaid") : depositPaid ? tr("careDepositPaid") : careOption(request.paymentStatus || "Not due")],
      ["Total service price", request.totalPrice != null ? `JOD ${Number(request.totalPrice).toFixed(2)}` : ""],
      [depositPaid ? "Deposit paid (20%)" : "Required deposit (20%)", request.depositAmount != null ? `JOD ${Number(request.depositAmount).toFixed(2)}` : ""],
      ["Remaining balance", request.remainingBalance != null ? `JOD ${isCompleted(request.status) ? "0.00" : Number(request.remainingBalance).toFixed(2)}` : ""]
    ];
    return rows.filter(([, value]) => value !== "" && value != null);
  }

  function showCareRequestDetails(request, status, depositPaid) {
    request = dataStore.get("careRequests", request.id) || request;
    openAppointmentDetailsId = "";
    status = window.NabdaScheduledServiceTime?.displayStatus(requestStatus(request), request) || requestStatus(request);
    depositPaid = careDepositIsPaid(request);
    const dialog = byId("details-dialog");
    openCareRequestDetailsId = String(request.id);
    dialog.classList.add("profile-dialog--appointment", "profile-dialog--care-request");
    dialog.classList.remove("profile-dialog--order");
    const title = byId("details-title");
    title.textContent = tr("careDetails");
    dialog.querySelector(".appointment-id-subtitle")?.remove();
    title.after(makeElement("p", "appointment-id-subtitle", tr("careRequestNumber", { id: request.id })));
    const detailStatus = byId("profile-detail-status");
    detailStatus.textContent = label(requestStatus(request));
    detailStatus.hidden = !detailStatus.textContent;

    const rows = careRequestRows(request, requestStatus(request), depositPaid);
    const content = byId("details-content");
    content.replaceChildren();
    const information = makeElement("section", "appointment-detail-section appointment-detail-section--information");
    information.append(makeElement("h3", "appointment-detail-section__title", tr("careRequestInformation")));
    const fieldGrid = makeElement("div", "appointment-info-grid");
    const paymentFields = new Set(["Total service price", "Nurse fee status", "Deposit paid (20%)", "Required deposit (20%)", "Remaining balance"]);
    const wideFields = new Set(["Destination", "Additional instructions", "Rejection reason", "Cancellation reason"]);
    rows.filter(([field]) => field !== "Status" && !paymentFields.has(field)).forEach(([field, value]) => {
      const card = makeElement("div", `appointment-info-card${wideFields.has(field) ? " appointment-info-card--wide" : ""}`);
      card.append(makeElement("span", "", label(field)), makeElement("strong", "", value));
      fieldGrid.append(card);
    });
    information.append(fieldGrid);
    content.append(information);
    if (status === "Expired") {
      const notice = makeElement("p", "order-payment-waiting", scheduledTimeMessage());
      notice.setAttribute("role", "status");
      content.append(notice);
    }

    const total = Math.max(0, Number(request.totalPrice) || 0);
    if (request.totalPrice != null && total > 0) {
      const completed = isCompleted(request.status);
      const requiredDeposit = Math.max(0, Number(request.depositAmount) || 0);
      const amountPaid = completed ? total : depositPaid ? requiredDeposit : 0;
      const remaining = completed ? 0 : Math.max(0, Number(request.remainingBalance ?? (total - amountPaid)) || 0);
      const progress = Math.min(100, Math.round((amountPaid / total) * 100));
      const paymentStatus = completed || amountPaid >= total ? tr("paid") : amountPaid > 0 ? tr("partiallyPaid") : careOption(request.paymentStatus || "Not due");
      const payment = makeElement("section", "appointment-detail-section appointment-detail-section--payment");
      const paymentHeading = makeElement("div", "appointment-payment-heading");
      paymentHeading.append(makeElement("h3", "appointment-detail-section__title", tr("paymentSummary")), makeElement("span", `appointment-payment-status${amountPaid > 0 && amountPaid < total ? " is-partial" : ""}`, paymentStatus));
      payment.append(paymentHeading);
      const amounts = makeElement("div", "appointment-payment-lines");
      [["Service total", total], ["Required deposit", requiredDeposit], ...(completed ? [["Total paid", amountPaid]] : [])].forEach(([field, amount]) => {
        const line = makeElement("div", "appointment-payment-line");
        line.append(makeElement("span", "", label(field)), makeElement("strong", "", `JOD ${Number(amount).toFixed(2)}`));
        if (field === "Total paid" && completed) line.classList.add("is-paid");
        amounts.append(line);
      });
      payment.append(amounts);
      const progressWrap = makeElement("div", "appointment-deposit-progress");
      const track = makeElement("div", "appointment-deposit-progress__track");
      const fill = makeElement("span", "appointment-deposit-progress__fill");
      fill.style.width = `${progress}%`;
      track.append(fill);
      progressWrap.append(track, makeElement("span", "appointment-deposit-progress__note", tr("careDepositProgress", { percent: progress })));
      payment.append(progressWrap);
      const balance = makeElement("div", "appointment-balance");
      balance.append(makeElement("strong", "", label("Remaining balance")), makeElement("b", "", `JOD ${remaining.toFixed(2)}`));
      payment.append(balance);
      content.append(payment);
    }
    if (!dialog.open) dialog.showModal();
  }

  function canCancelCareRequest(request) {
    return ["new", "pending", "requested", "reviewing", "pending payment", "accepted", "approved"]
      .includes(String(request?.status || "New").trim().toLowerCase());
  }

  function renderCareRequests() {
    const query = byId("care-search").value.trim().toLowerCase();
    const requests = dataStore.newestFirst(ownedRecords("careRequests").filter(request => {
      const rawStatus = String(window.NabdaScheduledServiceTime?.displayStatus(request.status, request) || request.status || "new").trim().toLowerCase();
      const group = ["cancelled", "rejected"].includes(rawStatus) ? "cancelled" : ["closed", "completed", "expired"].includes(rawStatus) ? "past" : "upcoming";
      const searchable = [request.id, request.elderlyName, request.client, request.service, request.status, request.date, request.time, request.area, request.city, request.address, request.cancelReason].join(" ").toLowerCase();
      return group === careFilter && searchable.includes(query);
    }));
    const list = byId("care-list"); list.replaceChildren();
    if (!requests.length) {
      list.append(emptyState("heart", "No care requests yet", "When you request elderly care, you can follow its status here.", "Request elderly care", "/CareRequests/Index"));
      return;
    }
    requests.forEach(request => {
      const card = makeElement("article", "record-card care-card");
      card.dataset.recordId = String(request.id);
      const top = makeElement("div", "record-card__top");
      const careIcon = makeElement("span", "record-avatar"); careIcon.append(makeIcon("heart")); top.append(careIcon);
      const copy = makeElement("div", "record-copy");
      copy.append(makeElement("h3", "", request.elderlyName || request.client || label("Care recipient")), makeElement("p", "", careOption(request.service || "Home care")));
      const status = window.NabdaScheduledServiceTime?.displayStatus(request.status, request) === "Expired" ? "Expired" : requestStatus(request); top.append(copy, setStatusBadge(status));
      const depositPaid = careDepositIsPaid(request);
      if (isCompleted(request.status)) top.append(setStatusBadge("Paid"));
      else if (depositPaid) top.append(setStatusBadge("Deposit paid"));
      if (["accepted", "approved"].includes(String(request.status || "").toLowerCase())) top.append(setStatusBadge(request.paymentStatus || "Due"));
      card.append(top);
      const meta = makeElement("div", "record-meta");
      appendMeta(meta, "calendar", `${tr("careVisitDate")}: ${dateFormat(request.date)}`);
      if (depositPaid) {
        appendMeta(meta, "clock", `Deposit paid: JOD ${Number(request.depositAmount).toFixed(2)}`);
        appendMeta(meta, "clock", `Remaining balance: JOD ${isCompleted(request.status) ? "0.00" : Number(request.remainingBalance).toFixed(2)}`);
      }
      appendMeta(meta, "clock", displayTime(request.time));
      appendMeta(meta, "pin", [request.address || request.pickupAddress, request.area, request.city].filter(Boolean).join(", ") || tr("careAddressPending"));
      appendMeta(meta, "duration", request.duration ? tr("careHoursPerVisit", { count: request.duration }) : careOption(request.schedule || tr("careSchedulePending")));
      card.append(meta);
      if (request.totalPrice != null) {
        const costSummary = makeElement("div", "care-cost-summary");
        const costRows = [
          ["Service total", request.totalPrice],
          ...(request.depositAmount != null ? [["Required deposit", request.depositAmount]] : []),
          ...(isCompleted(request.status) ? [["Total paid", request.totalPrice]] : []),
          ...(request.remainingBalance != null ? [["Remaining balance", isCompleted(request.status) ? 0 : request.remainingBalance]] : [])
        ];
        costRows.forEach(([label, amount]) => {
          const line = makeElement("div", label === "Service total" ? "care-cost-line care-cost-line--total" : "care-cost-line");
          line.append(makeElement("span", "", window.NabdaI18n?.customerLabel(label) || label), makeElement("strong", "", `JOD ${Number(amount || 0).toFixed(2)}`));
          costSummary.append(line);
        });
        card.append(costSummary);
      }
      const actions = makeElement("div", "record-actions");
      const details = makeElement("button", "button button--outline", label("View details")); details.type = "button";
      details.addEventListener("click", () => showCareRequestDetails(request, status, depositPaid));
      actions.append(details);
      const accepted = ["accepted", "approved"].includes(String(request.status || "").toLowerCase());
      if (accepted && !depositPaid && String(request.paymentStatus || "").toLowerCase() !== "paid") {
        const pay = makeElement("button", "button button--primary", label("Continue to secure payment")); pay.type = "button";
        const message = makeElement("small", "order-payment-waiting"); message.setAttribute("role", "status");
        pay.addEventListener("click", async () => {
          message.textContent = "Opening PayPal Sandbox…";
          try { await window.CarePlusPayPalPayments.start("care", Number.parseInt(request.id, 10), pay, message); }
          catch (error) { message.textContent = error.message || "Payment could not be started. Refresh the request and try again."; pay.disabled = false; }
        });
        actions.append(pay, message);
      } else if (accepted && String(request.paymentStatus || "").toLowerCase() === "paid") {
        actions.append(setStatusBadge("Paid"));
      }
      if (canCancelCareRequest(request)) {
        const cancel = makeElement("button", "button button--danger", label("Cancel request")); cancel.type = "button";
        const passed = scheduledTimePassed(request);
        cancel.disabled = passed;
        if (passed) cancel.title = scheduledTimeMessage();
        else cancel.addEventListener("click", () => cancelCareRequest(request));
        actions.append(cancel);
        if (passed) actions.append(makeElement("small", "order-payment-waiting", scheduledTimeMessage()));
      }
      card.append(actions); list.append(card);
    });
  }

  function orderStatus(order) {
    if (order?.source === "pharmacy-order") {
      const pharmacyStatuses = { Confirmed: "Accepted", "Preparing for Delivery": "Preparing", "Out for Delivery": "Ready for Pickup", Delivered: "Completed" };
      return pharmacyStatuses[order.status] || order.status || "Pending";
    }
    const status = String(order.status || "Placed").toLowerCase();
    return ({ placed: "Placed", processing: "Processing", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled" })[status] || order.status || "Placed";
  }

  function orderItems(order) {
    return Array.isArray(order.items) ? order.items : [];
  }

  function orderTimelineStage(order, status) {
    const value = String(status || "Pending").trim().toLowerCase();
    if (order?.source === "pharmacy-order") {
      return ({
        confirmed: "Accepted",
        accepted: "Accepted",
        "preparing for delivery": "Preparing",
        "out for delivery": "Ready for Pickup",
        delivered: "Completed"
      })[value] || (status === "Pending" ? "Pending" : status);
    }
    return ({
      placed: "Pending",
      pending: "Pending",
      confirmed: "Pending",
      accepted: "Pending",
      processing: "Processing",
      preparing: "Processing",
      shipped: "Out for Delivery",
      "out for delivery": "Out for Delivery",
      delivered: "Delivered",
      completed: "Delivered"
    })[value] || status || "Pending";
  }

  function renderOrderTimeline(order) {
    const isPharmacyOrder = order?.source === "pharmacy-order";
    const stages = isPharmacyOrder
      ? ["Pending", "Accepted", "Preparing", "Ready for Pickup", "Completed"]
      : ["Pending", "Processing", "Out for Delivery", "Delivered"];
    const status = orderStatus(order);
    const state = orderTimelineStage(order, status);
    const terminal = ["Rejected", "Cancelled"].includes(status) ? status : null;
    if (terminal) stages.push(terminal);
    const rawHistory = Array.isArray(order.statusHistory) ? order.statusHistory : [];
    const history = rawHistory.length ? rawHistory : [{ status: "Pending", at: order.placedAt || order.createdAt }];
    const timeline = makeElement("ol", `profile-order-timeline${isPharmacyOrder ? "" : " profile-order-timeline--store"}`);
    const stageIcons = {
      Pending: "<path d=\"M4 7h16v13H4z\"/><path d=\"M4 8l8 6 8-6M8 4h8\"/>",
      Accepted: "<path d=\"m5 12 4 4L19 6\"/>",
      Preparing: "<path d=\"M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1\"/><circle cx=\"12\" cy=\"12\" r=\"4\"/>",
      "Ready for Pickup": "<path d=\"M4 8h16l1 12H3L4 8Z\"/><path d=\"M8 8a4 4 0 0 1 8 0\"/>",
      Completed: "<path d=\"m5 12 4 4L19 6\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>",
      Processing: "<path d=\"M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1-2.1\"/><circle cx=\"12\" cy=\"12\" r=\"4\"/>",
      "Out for Delivery": "<path d=\"M3 7h11v11H3zM14 11h4l3 3v4h-7z\"/><circle cx=\"7.5\" cy=\"19\" r=\"1.5\"/><circle cx=\"17.5\" cy=\"19\" r=\"1.5\"/>",
      Delivered: "<path d=\"m5 12 4 4L19 6\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/>",
      Rejected: "<path d=\"m7 7 10 10M17 7 7 17\"/>",
      Cancelled: "<path d=\"m7 7 10 10M17 7 7 17\"/>"
    };
    const currentIndex = stages.indexOf(state);
    const lastRecordedIndex = Math.max(0, ...history.map(entry => stages.indexOf(orderTimelineStage(order, entry.status))).filter(index => index >= 0));
    stages.forEach((stage, stageIndex) => {
      const event = history.slice().reverse().find(entry => orderTimelineStage(order, entry.status) === stage);
      const isCurrent = state === stage;
      const isComplete = !isCurrent && (terminal ? stage !== "Completed" && stageIndex <= lastRecordedIndex : currentIndex > stageIndex || (currentIndex < 0 && Boolean(event)));
      const step = makeElement("li", `${isComplete ? "is-complete" : ""} ${isCurrent ? "is-current" : ""}`.trim());
      const stepIcon = makeElement("i"); stepIcon.setAttribute("aria-hidden", "true");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("focusable", "false");
      svg.innerHTML = isComplete ? stageIcons.Accepted : stageIcons[stage] || stageIcons.Pending;
      stepIcon.append(svg);
      step.append(stepIcon, makeElement("strong", "", label(stage)));
      const fallbackTime = isCurrent ? (order.updatedAt || order.modifiedAt || (stage === "Pending" ? order.placedAt || order.createdAt : null)) : null;
      if (event?.at || fallbackTime) {
        const timestamp = event?.at || fallbackTime;
        step.append(makeElement("small", "", new Date(timestamp).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Amman" })));
      }
      timeline.append(step);
    });
    return timeline;
  }

  function renderOrders() {
    const query = byId("order-search").value.trim().toLowerCase();
    const orders = ownedRecords("orders").filter(order => {
      const status = String(orderStatus(order)).trim().toLowerCase();
      const group = ["cancelled", "rejected"].includes(status) ? "cancelled" : ["completed", "delivered"].includes(status) ? "past" : "upcoming";
      const itemNames = orderItems(order).map(line => (line.product || line).name || "").join(" ");
      const searchable = [order.id, order.reference, order.pharmacyName, order.status, order.paymentStatus, order.customer?.name, order.customer?.address, order.customer?.area, order.customer?.city, itemNames].join(" ").toLowerCase();
      return group === orderFilter && searchable.includes(query);
    }).slice().sort((a, b) => String(b.placedAt || b.createdAt || "").localeCompare(String(a.placedAt || a.createdAt || "")));
    const list = byId("order-list"); list.replaceChildren();
    if (!orders.length) {
      list.append(emptyState("bag", tr("noOrders"), tr("noOrdersNote"), tr("browse"), "/Pharmacy/Search/Index"));
      return;
    }
    orders.forEach(order => {
      const card = makeElement("article", "record-card order-card");
      card.dataset.recordId = String(order.id);
      const header = makeElement("div", "record-card__top");
      const orderIcon = makeElement("span", "record-avatar"); orderIcon.append(makeIcon("bag")); header.append(orderIcon);
      const copy = makeElement("div", "record-copy");
      copy.append(makeElement("h3", "", order.reference || `Order ${String(order.id).slice(-6)}`), makeElement("p", "", tr("placedDate", { date: dateFormat(order.placedAt || order.createdAt) })));
      header.append(copy, setStatusBadge(orderStatus(order))); card.append(header);
      const itemsHolder = makeElement("div", "order-items");
      orderItems(order).forEach(line => {
        const product = line.product || line;
        const item = makeElement("div", "order-product");
        const productVisual = makeElement("span", "product-icon");
        if (product.image) {
          const image = makeElement("img", "product-photo");
          image.src = product.image; image.alt = product.name || "Ordered medical product"; image.loading = "lazy";
          image.addEventListener("error", () => productVisual.replaceChildren(makeIcon("medical")), { once: true });
          productVisual.append(image);
        } else productVisual.append(makeIcon("medical"));
        item.append(productVisual);
        const detail = makeElement("div");
        detail.append(makeElement("strong", "", product.name || "Medical product"), makeElement("span", "", `${Number(line.quantity) || 1} × JOD ${Number(product.price || line.price || 0).toFixed(2)}`));
        item.append(detail); itemsHolder.append(item);
      });
      card.append(itemsHolder);
      card.append(renderOrderTimeline(order));
      if (order.source === "pharmacy-order") {
        if (order.rejectionReason || order.cancelReason) card.append(makeElement("p", "profile-order-reason", `${label(order.rejectionReason ? "Rejection reason" : "Cancellation reason")}: ${order.rejectionReason || order.cancelReason}`));
      }
      const costSummary = makeElement("div", "order-cost-summary");
      if (order.source === "pharmacy-order") {
        [
          ["Medicine subtotal", order.subtotal ?? order.total],
          ["Nabda | نبضة commission", order.customerCommissionAmount ?? order.commissionAmount],
          [order.deliveryZoneLabel ? `Delivery · ${order.deliveryZoneLabel}` : "Delivery", order.deliveryFee]
        ].forEach(([label, amount]) => {
          const line = makeElement("div", "order-cost-line");
          line.append(makeElement("span", "", window.NabdaI18n?.customerLabel(label) || label), makeElement("strong", "", `JOD ${Number(amount || 0).toFixed(2)}`));
          costSummary.append(line);
        });
      }
      const totalLine = makeElement("div", "order-total");
      totalLine.append(makeElement("span", "", label("Order total")), makeElement("strong", "", `JOD ${Number(order.total || 0).toFixed(2)}`));
      costSummary.append(totalLine);
      card.append(costSummary);
      const meta = makeElement("div", "record-meta");
      appendMeta(meta, "pin", [order.customer?.address, order.customer?.area, order.customer?.city].filter(Boolean).join(", ") || "Delivery address on file");
      appendMeta(meta, "payment", order.source === "pharmacy-order" && isCompleted(orderStatus(order)) ? `${tr("pharmacyFeeStatus")}: ${tr("serviceFeesPaid")}` : order.payment || order.paymentMethod || order.paymentStatus || "Payment details unavailable"); card.append(meta);
      const actions = makeElement("div", "record-actions");
      const details = makeElement("button", "button button--outline", label("Order details")); details.type = "button";
      details.addEventListener("click", () => showOrderDetails(order)); actions.append(details);
      if (order.source === "pharmacy-order") {
        const paymentIsPending = order.paymentStatus === "Pending" && orderStatus(order) === "Accepted" && order.paymentDemoResult !== "simulated-success";
        if (paymentIsPending) {
          const pay = makeElement("button", "button button--primary", label("Continue to secure payment")); pay.type = "button";
          const message = makeElement("small", "order-payment-waiting"); message.setAttribute("role", "status");
          pay.addEventListener("click", async () => {
            message.textContent = "Opening PayPal Sandbox…";
            const targetId = Number.parseInt(String(order.id).replace(/^p-/, ""), 10);
            try { await window.CarePlusPayPalPayments.start("pharmacy", targetId, pay, message); }
            catch (error) { message.textContent = error.message || "Payment could not be started. Refresh the order and try again."; pay.disabled = false; }
          });
          actions.append(pay, message);
        } else if (order.paymentDemoResult === "simulated-success") {
          actions.append(makeElement("span", "order-payment-waiting", "Demo payment submitted; no charge was made."));
        } else if (order.paymentStatus === "Awaiting Pharmacy Acceptance") {
          actions.append(makeElement("span", "order-payment-waiting", label("Payment will be available after the pharmacy accepts.")));
        }
        if (orderStatus(order) === "Pending") {
          const cancelOrder = makeElement("button", "button button--danger", label("Cancel order"));
          cancelOrder.type = "button";
          cancelOrder.addEventListener("click", () => openPharmacyOrderCancellation(order));
          actions.append(cancelOrder);
        }
      } else if (order.source === "store-checkout" && ["pending", "accepted", "confirmed", "placed"].includes(String(order.status || "").toLowerCase())) {
        const cancelOrder = makeElement("button", "button button--danger", label("Cancel order"));
        cancelOrder.type = "button";
        cancelOrder.addEventListener("click", () => {
          pendingStoreOrderId = String(order.id);
          byId("cancel-store-order-label").textContent = order.reference || order.id;
          byId("cancel-store-order-payment-note").hidden = String(order.paymentStatus || "").toLowerCase() !== "paid";
          byId("cancel-store-order-feedback").textContent = "";
          byId("cancel-store-order-dialog").showModal();
        });
        actions.append(cancelOrder);
      }
      card.append(actions); list.append(card);
    });
  }

  function showOrderDetails(order) {
    const items = orderItems(order).map(line => {
      const product = line.product || line;
      return [`${product.name || "Medical product"} × ${Number(line.quantity) || 1}`, `JOD ${(Number(product.price || line.price || 0) * (Number(line.quantity) || 1)).toFixed(2)}`];
    });
    if (order.source === "pharmacy-order") {
      items.push(...(Array.isArray(order.statusHistory) ? order.statusHistory : []).map(event => [`${orderStatus({ ...order, status: event.status })} · ${event.actor || "Nabda | نبضة"}`, `${dateFormat(event.at)}${event.reason ? ` · ${event.reason}` : ""}`]));
      if (order.rejectionReason || order.cancelReason) items.push([order.rejectionReason ? "Rejection reason" : "Cancellation reason", order.rejectionReason || order.cancelReason]);
    }
    showDetails("Order details", [["Order number", order.reference || order.id], ["Order date", dateFormat(order.placedAt || order.createdAt)], ["Status", orderStatus(order)], ["Total", `JOD ${Number(order.total || 0).toFixed(2)}`], ...(order.source === "pharmacy-order" ? [["Pharmacy", order.pharmacyName || "Nabda | نبضة pharmacy"]] : []), [order.source === "pharmacy-order" ? "Pharmacy fee status" : "Payment status", order.source === "pharmacy-order" ? feeStatus(orderStatus(order), order.paymentStatus) : order.paymentStatus || "Pending"], ["Delivery address", [order.customer?.address, order.customer?.area, order.customer?.city].filter(Boolean).join(", ") || order.deliveryAddress], ["Payment method", order.payment || order.paymentMethod || "Not provided"]], items);
  }

  function renderSummary() {
    const appointments = ownedRecords("appointments");
    const requests = ownedRecords("careRequests");
    const orders = ownedRecords("orders");
    byId("summary-appointments").textContent = appointments.length;
    byId("summary-care").textContent = requests.filter(request => !["cancelled", "closed", "completed"].includes(String(request.status || "").toLowerCase())).length;
    byId("summary-orders").textContent = orders.length;
    byId("summary-upcoming").textContent = appointments.filter(isAppointmentUpcoming).length;
  }

  function renderAll() {
    setProfileHeader(); renderPersonalInfo(); renderSummary(); renderAppointments(); renderCareRequests(); renderOrders();
    openRequestedNotificationRecord();
  }
  let notificationRecordOpened = false;
  function openRequestedNotificationRecord() {
    if (notificationRecordOpened) return;
    const params = new URLSearchParams(location.search);
    const id = params.get("appointmentId") || params.get("requestId") || params.get("orderId");
    if (!id) return;
    const tab = params.get("tab");
    const list = tab === "appointments" ? "appointments" : tab === "care" ? "careRequests" : "orders";
    const record = ownedRecords(list).find(item => String(item.id) === id);
    if (!record) return;
    if (tab === "appointments" || tab === "orders") {
      notificationRecordOpened = true;
      if (tab === "appointments") showAppointmentDetails(record);
      else showOrderDetails(record);
      return;
    }
    const status = String(record.status || "").toLowerCase();
    const group = ["cancelled", "rejected"].includes(status) ? "cancelled" :
      ["completed", "closed", "delivered"].includes(status) ? "past" : "upcoming";
    const filter = tab === "appointments" ? "appointment" : tab === "care" ? "care" : "order";
    if ((filter === "appointment" ? appointmentFilter : filter === "care" ? careFilter : orderFilter) !== group)
      document.querySelector(`[data-${filter}-filter="${group}"]`)?.click();
    const card = [...document.querySelectorAll(`[data-panel="${tab}"] [data-record-id]`)].find(node => node.dataset.recordId === id);
    const details = card?.querySelector(".record-actions button");
    if (details) { notificationRecordOpened = true; details.click(); }
  }

  function openProfileEditor() {
    const form = byId("profile-form");
    ["name", "email", "phone", "dateOfBirth", "gender", "city", "address", "emergencyContact"].forEach(key => { form.elements.namedItem(key).value = user[key] || ""; });
    byId("edit-feedback").textContent = "";
    byId("edit-dialog").showModal();
    form.elements.namedItem("name").focus();
  }

  function imageToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("This image could not be read."));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error("This image could not be opened."));
        image.onload = () => {
          const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
          canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", .78));
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function cancelAppointment(appointment) {
    if (scheduledTimePassed(appointment)) { showToast(scheduledTimeMessage(), true); renderAppointments(); return; }
    pendingCancellationId = String(appointment.id);
    const form = byId("cancel-appointment-form");
    form.reset();
    form.elements.namedItem("appointmentId").value = appointment.id;
    byId("cancel-appointment-patient").textContent = `For ${appointment.doctor || "your doctor"} · ${dateFormat(appointment.date)} at ${displayTime(appointment.time)}`;
    byId("cancel-appointment-feedback").textContent = "";
    byId("cancel-appointment-dialog").showModal();
    byId("cancel-appointment-reason").focus();
  }

  function cancelCareRequest(request) {
    if (scheduledTimePassed(request)) { showToast(scheduledTimeMessage(), true); renderCareRequests(); return; }
    pendingCareCancellationId = String(request.id);
    const form = byId("cancel-care-request-form");
    form.reset();
    form.elements.namedItem("requestId").value = request.id;
    byId("cancel-care-request-label").textContent = `For ${request.elderlyName || request.client || "your care recipient"} · ${request.service || "Elderly care"}`;
    byId("cancel-care-request-feedback").textContent = "";
    byId("cancel-care-request-dialog").showModal();
    byId("cancel-care-request-reason").focus();
  }

  function openPharmacyOrderCancellation(order) {
    pendingPharmacyOrderId = String(order.id);
    const form = byId("cancel-pharmacy-order-form");
    form.reset();
    form.elements.namedItem("orderId").value = order.id;
    byId("cancel-pharmacy-order-label").textContent = `${order.reference || order.id} · ${order.pharmacyName || "Pharmacy"}`;
    byId("cancel-pharmacy-order-feedback").textContent = "";
    byId("cancel-pharmacy-order-dialog").showModal();
    byId("cancel-pharmacy-order-reason").focus();
  }

  async function openReschedule(appointment) {
    const form = byId("reschedule-form");
    form.elements.namedItem("appointmentId").value = appointment.id;
    form.elements.namedItem("date").value = appointment.date || "";
    form.elements.namedItem("date").min = today();
    byId("reschedule-feedback").textContent = "";
    (await populateRescheduleTimes(appointment.id, appointment.time));
    byId("reschedule-dialog").showModal();
  }

  function normalizeAppointmentTime(value) {
    const match = String(value || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!match) return "";
    let hour = Number(match[1]);
    if (match[3]) { hour %= 12; if (match[3].toUpperCase() === "PM") hour += 12; }
    return `${String(hour).padStart(2, "0")}:${match[2]}`;
  }

  async function populateRescheduleTimes(appointmentId, preferredTime = "") {
    const form = byId("reschedule-form");
    const date = form.elements.namedItem("date").value;
    const timeSelect = form.elements.namedItem("time");
    const appointment = dataStore.get("appointments", appointmentId);
    const slots = appointment && (await window.CarePlusClinic?.availableSlots({ doctor: appointment.doctor, doctorId: appointment.doctorId, date, ignoreId: appointment.id })) || [];
    timeSelect.replaceChildren(new Option(slots.length ? "Select an available time" : "No available times", ""));
    slots.forEach(slot => {
      const [hourText, minute] = slot.split(":");
      const hour = Number(hourText);
      const label = `${String(hour % 12 || 12).padStart(2, "0")}:${minute} ${hour >= 12 ? "PM" : "AM"}`;
      timeSelect.add(new Option(label, slot));
    });
    timeSelect.disabled = !slots.length;
    const preferred = normalizeAppointmentTime(preferredTime);
    timeSelect.value = slots.includes(preferred) ? preferred : "";
  }

  function refreshUser() {
    user = dataStore.list("users").find(item => String(item.id) === String(user.id)) || user;
    renderAll();
  }

  function activateProfileSection(name) {
    if (!["personal", "appointments", "care", "orders", "invoices"].includes(name)) name = "personal";
    document.querySelectorAll("[data-panel]").forEach(panel => { const selected = panel.dataset.panel === name; panel.hidden = !selected; panel.classList.toggle("is-active", selected); });
  }
  document.querySelectorAll("[data-edit-profile]").forEach(button => button.addEventListener("click", openProfileEditor));
  document.querySelectorAll("[data-close-dialog]").forEach(button => button.addEventListener("click", () => button.closest("dialog")?.close()));
  document.querySelectorAll("dialog").forEach(dialog => dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); }));
  document.querySelectorAll("[data-appointment-filter]").forEach(button => button.addEventListener("click", () => {
    appointmentFilter = button.dataset.appointmentFilter;
    document.querySelectorAll("[data-appointment-filter]").forEach(item => item.classList.toggle("is-active", item === button));
    renderAppointments();
  }));
  byId("appointment-search").addEventListener("input", renderAppointments);
  document.querySelectorAll("[data-care-filter]").forEach(button => button.addEventListener("click", () => {
    careFilter = button.dataset.careFilter;
    document.querySelectorAll("[data-care-filter]").forEach(item => item.classList.toggle("is-active", item === button));
    renderCareRequests();
  }));
  byId("care-search").addEventListener("input", renderCareRequests);
  document.querySelectorAll("[data-order-filter]").forEach(button => button.addEventListener("click", () => {
    orderFilter = button.dataset.orderFilter;
    document.querySelectorAll("[data-order-filter]").forEach(item => item.classList.toggle("is-active", item === button));
    renderOrders();
  }));
  byId("order-search").addEventListener("input", renderOrders);
  byId("cancel-appointment-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const reasonField = form.elements.namedItem("reason");
    const reason = reasonField.value.trim();
    const appointmentId = form.elements.namedItem("appointmentId").value;
    const feedback = byId("cancel-appointment-feedback");
    if (reason.length < 3) { feedback.textContent = "Please enter a reason with at least 3 characters."; reasonField.focus(); return; }
    const appointment = dataStore.get("appointments", appointmentId);
    if (!appointment || String(appointment.id) !== pendingCancellationId) { feedback.textContent = "This appointment could not be found. Refresh and try again."; return; }
    if (scheduledTimePassed(appointment)) { feedback.textContent = scheduledTimeMessage(); renderAppointments(); return; }
    const changes = { status: "Cancelled", cancelReason: reason, lastActionByRole: "Customer", lastActionById: String(user.id) };
    if (Number(appointment.consultationFee) > 0) {
      changes.commissionStatus = ["Pending Review", "Payable", "Settled"].includes(appointment.commissionStatus) ? "Reversed" : "Not earned";
      if (Number(appointment.commissionCollected) > 0) changes.commissionReversedAmount = Number(appointment.commissionCollected);
      changes.commissionCollected = 0;
      changes.commissionRemainingToSettle = 0;
      if (Number(appointment.depositPaid) > 0) changes.refundStatus = String(appointment.paymentStatus || "").startsWith("Demo") ? "No refund due" : "Refund review required";
    }
    if (!((await window.CarePlusClinic?.updateAppointment(appointment.id, changes)))) { feedback.textContent = "Could not cancel this appointment. Please try again."; return; }
    byId("cancel-appointment-dialog").close();
    pendingCancellationId = "";
    refreshUser(); showToast(tr("appointmentCancelled"));
  });
  byId("cancel-care-request-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const reasonField = form.elements.namedItem("reason");
    const reason = reasonField.value.trim();
    const requestId = form.elements.namedItem("requestId").value;
    const feedback = byId("cancel-care-request-feedback");
    if (reason.length < 3) { feedback.textContent = "Please enter a reason with at least 3 characters."; reasonField.focus(); return; }
    const request = dataStore.get("careRequests", requestId);
    if (!request || String(request.id) !== pendingCareCancellationId || !ownedRecords("careRequests").some(item => String(item.id) === pendingCareCancellationId)) {
      feedback.textContent = "This care request could not be found. Refresh and try again."; return;
    }
    if (scheduledTimePassed(request)) { feedback.textContent = scheduledTimeMessage(); renderCareRequests(); return; }
    if (!canCancelCareRequest(request)) {
      feedback.textContent = "Only pending or accepted care requests can be cancelled."; return;
    }
    if (!(await dataStore.update("careRequests", request.id, { status: "Cancelled", cancelReason: reason, cancellationReason: reason, lastActionByRole: "Customer", lastActionById: String(user.id) }))) {
      feedback.textContent = "Could not cancel this request. Please try again."; return;
    }
    byId("cancel-care-request-dialog").close();
    pendingCareCancellationId = "";
    refreshUser(); showToast(tr("careCancelled"));
  });
  byId("cancel-pharmacy-order-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const reasonField = form.elements.namedItem("reason");
    const reason = reasonField.value.trim();
    const orderId = form.elements.namedItem("orderId").value;
    const feedback = byId("cancel-pharmacy-order-feedback");
    if (reason.length < 3) { feedback.textContent = "Please enter a reason with at least 3 characters."; reasonField.focus(); return; }
    const order = dataStore.get("orders", orderId);
    if (!order || String(order.id) !== pendingPharmacyOrderId || !ownedRecords("orders").some(item => String(item.id) === pendingPharmacyOrderId) || orderStatus(order) !== "Pending") {
      feedback.textContent = "Only a pending order on your account can be cancelled."; return;
    }
    const result = ((await window.CarePlusPharmacy?.cancelCustomerOrder(order.id, user.id, reason)));
    if (!result?.ok) { feedback.textContent = result?.error || "Could not cancel this order. Please try again."; return; }
    byId("cancel-pharmacy-order-dialog").close();
    pendingPharmacyOrderId = "";
    renderAll();
    showToast(tr("orderCancelled"));
  });
  byId("confirm-store-order-cancel").addEventListener("click", async () => {
    const order = ownedRecords("orders").find(item => String(item.id) === pendingStoreOrderId && item.source === "store-checkout");
    const feedback = byId("cancel-store-order-feedback");
    const button = byId("confirm-store-order-cancel");
    if (!order || !["pending", "accepted", "confirmed", "placed"].includes(String(order.status || "").toLowerCase())) { feedback.textContent = "This order can no longer be cancelled."; return; }
    button.disabled = true;
    try {
      const id = String(order.numericId || order.id).replace(/^s-/, "");
      await window.CarePlusApi.request(`/api/store/orders/${encodeURIComponent(id)}/cancel`, { method: "POST" });
      await dataStore.refresh();
      byId("cancel-store-order-dialog").close();
      pendingStoreOrderId = "";
      showToast(tr("storeOrderCancelled"));
    } catch (error) { feedback.textContent = error.message || "Could not cancel this order."; }
    finally { button.disabled = false; }
  });
  byId("reschedule-form").elements.namedItem("date").addEventListener("change", async event => {
    const id = byId("reschedule-form").elements.namedItem("appointmentId").value;
    (await populateRescheduleTimes(id));
    byId("reschedule-feedback").textContent = "";
  });

  byId("profile-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const photoInput = form.elements.namedItem("profilePhoto");
    const photoFile = photoInput.files?.[0];
    const values = Object.fromEntries(new FormData(form).entries());
    delete values.profilePhoto;
    values.name = values.name.trim(); values.email = values.email.trim().toLowerCase(); values.phone = values.phone.trim();
    const duplicate = dataStore.list("users").some(item => String(item.id) !== String(user.id) && item.email?.toLowerCase() === values.email);
    if (duplicate) { byId("edit-feedback").textContent = "This email address is already linked to another profile."; return; }
    if (photoFile) {
      if (!photoFile.type.startsWith("image/") || photoFile.size > 6 * 1024 * 1024) {
        byId("edit-feedback").textContent = "Choose an image smaller than 6 MB."; return;
      }
      try { values.avatarData = await imageToDataUrl(photoFile); }
      catch (error) { byId("edit-feedback").textContent = error.message; return; }
    }
    const saved = await dataStore.updateAsync("users", user.id, values);
    if (!saved) { byId("edit-feedback").textContent = "Could not save your profile. Please try again."; return; }
    user = saved;
    identity = user.email || user.phone || identity;
    identityLower = identity.toLowerCase();
    window.CarePlusPageState.session.setItem("careplusDemoIdentity", identity);
    byId("edit-dialog").close(); form.reset(); renderAll(); showToast(tr("profileUpdated"));
  });

  byId("reschedule-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const id = form.elements.namedItem("appointmentId").value;
    const appointment = dataStore.get("appointments", id);
    const date = form.elements.namedItem("date").value;
    const time = form.elements.namedItem("time").value;
    if (!appointment || !time || !window.CarePlusClinic?.isAvailable({ doctor: appointment.doctor, doctorId: appointment.doctorId, date, time, ignoreId: id })) {
      byId("reschedule-feedback").textContent = "That time is unavailable for this doctor. Choose another date and time."; return;
    }
    const updated = (await window.CarePlusClinic.updateAppointment(id, { date, time, status: "Requested", lastActionByRole: "Customer", lastActionById: String(user.id) }));
    if (!updated) { byId("reschedule-feedback").textContent = "Could not update this appointment."; return; }
    byId("reschedule-dialog").close(); refreshUser(); showToast(tr("timeRequested"));
  });

  renderAll();
  window.addEventListener("nabda:languagechanged", renderAll);
  const pageParams = new URLSearchParams(window.location.search);
  activateProfileSection(pageParams.get("tab") || "personal");
  if (pageParams.get("edit") === "1") openProfileEditor();
  let knownAppointmentStatuses = new Map(ownedRecords("appointments").map(appointment => [String(appointment.id), String(appointment.status || "Requested")]));
  let knownCareStatuses = new Map(ownedRecords("careRequests").map(request => [String(request.id), String(request.status || "").toLowerCase()]));
  let knownOrderStatuses = new Map(ownedRecords("orders").map(order => [String(order.id), String(order.status || "Placed").toLowerCase()]));
  let careStatusRefreshInFlight = false;
  async function refreshActiveCareRequests() {
    if (document.visibilityState !== "visible" || careStatusRefreshInFlight) return;
    if (ownedRecords("careRequests").length === 0) return;
    careStatusRefreshInFlight = true;
    try { await dataStore.refresh(); }
    catch { /* Keep the current page usable if a background refresh is interrupted. */ }
    finally { careStatusRefreshInFlight = false; }
  }
  window.addEventListener("focus", refreshActiveCareRequests);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshActiveCareRequests(); });
  refreshActiveCareRequests();
  dataStore.subscribe(() => {
    const appointments = ownedRecords("appointments");
    const changedAppointment = appointments.find(appointment => {
      const previous = knownAppointmentStatuses.get(String(appointment.id));
      return previous !== undefined && previous !== String(appointment.status || "Requested");
    });
    knownAppointmentStatuses = new Map(appointments.map(appointment => [String(appointment.id), String(appointment.status || "Requested")]));
    const requests = ownedRecords("careRequests");
    const orders = ownedRecords("orders");
    const acceptedRequest = requests.find(request => {
      const status = String(request.status || "").toLowerCase();
      return ["accepted", "approved"].includes(status) && !["accepted", "approved"].includes(knownCareStatuses.get(String(request.id)));
    });
    const changedOrder = orders.find(order => {
      const previousStatus = knownOrderStatuses.get(String(order.id));
      return previousStatus !== undefined && String(order.status || "Placed").toLowerCase() !== previousStatus;
    });
    knownCareStatuses = new Map(requests.map(request => [String(request.id), String(request.status || "").toLowerCase()]));
    knownOrderStatuses = new Map(orders.map(order => [String(order.id), String(order.status || "Placed").toLowerCase()]));
    renderAppointments();
    renderCareRequests();
    if (openAppointmentDetailsId) {
      const activeAppointment = appointments.find(appointment => String(appointment.id) === openAppointmentDetailsId);
      if (activeAppointment) showAppointmentDetails(activeAppointment);
      else byId("details-dialog").close();
    }
    if (openCareRequestDetailsId) {
      const activeRequest = requests.find(request => String(request.id) === openCareRequestDetailsId);
      if (activeRequest) showCareRequestDetails(activeRequest, requestStatus(activeRequest), careDepositIsPaid(activeRequest));
      else byId("details-dialog").close();
    }
    refreshUser();
    if (changedAppointment) showToast(tr("appointmentStatusUpdate", { status: label(changedAppointment.status || "Requested") }));
    if (acceptedRequest) showToast(tr("careAccepted"));
    if (changedOrder) showToast(tr("orderStatusUpdate", { reference: changedOrder.reference || changedOrder.id, status: label(orderStatus(changedOrder)) }));
  });
  let expiredProfileRequestsSnapshot = "";
  setInterval(() => {
    const expired = [...ownedRecords("appointments"), ...ownedRecords("careRequests")]
      .filter(record => window.NabdaScheduledServiceTime?.isPendingStatus(record.status) && scheduledTimePassed(record))
      .map(record => `${record.source === "user-request" ? "care" : "appointment"}:${record.id}`).sort().join(",");
    if (expired !== expiredProfileRequestsSnapshot) {
      expiredProfileRequestsSnapshot = expired;
      renderAppointments();
      renderCareRequests();
    }
  }, 1000);
})();
