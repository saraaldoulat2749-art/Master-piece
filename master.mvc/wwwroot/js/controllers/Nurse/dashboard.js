(() => {
  const store = window.CarePlusData;
  const auth = window.CarePlusAuth;
  const nurse = auth?.demoNurseAccount?.();
  if (!nurse) {
    window.location.replace(new URL("/Auth/Login", document.baseURI).href);
    return;
  }

  const nurseId = String(nurse.nurseId || nurse.id);
  const REQUEST_NUMBERS_KEY = 'careplusRequestNumbersV1';
  let requestNumbers;
  try {
    const saved = JSON.parse(window.CarePlusPageState.values.getItem(REQUEST_NUMBERS_KEY) || '{}');
    requestNumbers = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch { requestNumbers = {}; }
  function requestLabel(request) {
    const key = String(request.id);
    if (!/^REQ-\d{4,}$/.test(requestNumbers[key] || '')) {
      const highest = Object.values(requestNumbers).reduce((max, value) => /^REQ-\d{4,}$/.test(value) ? Math.max(max, Number(value.slice(4))) : max, 1023);
      requestNumbers[key] = `REQ-${highest + 1}`;
      try { window.CarePlusPageState.values.setItem(REQUEST_NUMBERS_KEY, JSON.stringify(requestNumbers)); } catch {}
    }
    return requestNumbers[key];
  }
  (store?.list('careRequests') || []).forEach(requestLabel);
  const PROFILE_KEY = `carePlusNurseProfileV1:${nurseId}`;
  const $ = id => document.getElementById(id);
  const firstValue = (...values) => values.find(value => value != null && String(value).trim() !== "") ?? "";
  const approvedApplication = () => (store?.list("professionalApplications") || [])
    .filter(row => String(row.userId || "") === String(nurse.id || "") && String(row.role || "").toLowerCase() === "nurse")
    .sort((a, b) => String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")))
    .find(row => String(row.status || "").toLowerCase() === "approved");
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const today = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; };
  const nurseLocale = () => document.documentElement.lang === "ar" ? "ar-JO" : "en-JO";
  const requestLabelText = value => {
    const language = document.documentElement.lang === "ar" ? "ar" : "en";
    const bundle = window.i18next?.getResourceBundle(language, "nurse");
    const english = window.i18next?.getResourceBundle("en", "nurse");
    const key = Object.keys(english?.requestLabels || {}).find(item => item.toLowerCase() === String(value).toLowerCase());
    const uiKey = Object.keys(english?.ui || {}).find(item => english.ui[item].toLowerCase() === String(value).toLowerCase());
    return (key && bundle?.requestLabels?.[key]) || (uiKey && bundle?.ui?.[uiKey]) || value;
  };
  const dateText = value => {
    if (!value) return requestLabelText("Not specified");
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
    return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(nurseLocale(), { day: "numeric", month: "short", year: "numeric" }).format(date);
  };
  const timeText = value => {
    const raw = String(value || "").trim();
    if (!raw) return requestLabelText("Time not set");
    const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw);
    if (!match) return raw;
    const hours = Number(match[1]), minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return raw;
    return new Intl.DateTimeFormat(nurseLocale(), {
      hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC"
    }).format(new Date(Date.UTC(2026, 0, 1, hours, minutes)));
  };
  const requestSchedule = request => `<span class="request-schedule"><span class="request-schedule-date">${esc(dateText(request.date))}</span><span class="request-schedule-time"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>${esc(timeText(request.time))}</span></span>`;
  const timestamp = item => {
    const day = String(item.date || "");
    const match = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*(AM|PM)?$/i.exec(String(item.time || '').trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !match) return 0;
    let hour = Number(match[1]);
    if (match[3]) { if (hour < 1 || hour > 12) return 0; hour = hour % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0); }
    if (hour > 23) return 0;
    const value = new Date(`${day}T${String(hour).padStart(2, '0')}:${match[2]}:00+03:00`);
    return Number.isNaN(value.getTime()) ? 0 : value.getTime();
  };
  const statusName = item => {
    const raw = String(item.status || '').trim();
    const normalized = raw.toLowerCase();
    if (!raw || ['not provided', 'not available', 'غير متوفر'].includes(normalized)) return 'New';
    return ({ confirmed: 'Accepted', approved: 'Accepted', canceled: 'Cancelled' }[normalized] || raw);
  };
  const visitWindowEnd = request => {
    const startsAt = timestamp(request);
    const durationHours = Number(request?.duration);
    return startsAt > 0 ? startsAt + (Number.isFinite(durationHours) && durationHours > 0 ? durationHours : 1) * 60 * 60 * 1000 : 0;
  };
  const isPendingRequest = request => ["new", "requested", "pending", "reviewing", "contacted"].includes(statusName(request).toLowerCase());
  const scheduledTimePassed = request => {
    const sharedStart = window.NabdaScheduledServiceTime?.startAt?.(request) || 0;
    const startsAt = sharedStart || timestamp(request);
    return startsAt > 0 && startsAt <= Date.now();
  };
  const requestQueueStatus = request => isPendingRequest(request) && scheduledTimePassed(request) ? "Expired" : isPendingRequest(request) ? "Pending" : statusName(request);
  const statusClass = status => String(status).toLowerCase().replace(/[^a-z]+/g, "-");
  const isHomeCare = request => !request.service || /home\s*care|home\s*nursing\s*visit|elderly\s*care|hospital\s*companion|companion\s*care\s*visit/i.test(String(request.service));
  const isHospitalCompanion = request => /hospital\s*companion|companion\s*care\s*visit/i.test(String(request.service || ""));
  const isMine = request => [nurseId, String(nurse.id)].includes(String(request.assignedNurseId || request.nurseId || ""));
  // Each nurse's dashboard contains only requests explicitly assigned to that account.
  const demoDepositPaid = request => request.paymentMode === "demo" && request.demoPaymentStatus === "Succeeded" && String(request.demoTransactionReference || "").startsWith("DEMO-");
  // Only the deposit gates care delivery. The remaining balance is settled outside this flow.
  const depositReady = request => !(Number(request.depositAmount) > 0) || demoDepositPaid(request)
    || (request.paymentVerified === true && Number(request.depositPaid || 0) >= Number(request.depositAmount));
  function startVisitGate(request) {
    if (!request || !isMine(request) || statusName(request).toLowerCase() !== 'accepted') return { ready: false, reason: requestLabelText('Only an accepted visit assigned to you can be started.') };
    if (window.CarePlusLicenses && !window.CarePlusLicenses.canProvide('nurse', nurseId)) return { ready: false, reason: requestLabelText('Your professional license must be valid and approved.') };
    if (!depositReady(request)) return { ready: false, reason: requestLabelText('Waiting for the customer to pay the deposit.') };
    if (!timestamp(request)) return { ready: false, reason: requestLabelText('The visit needs a valid scheduled date and time.') };
    const startsAt = timestamp(request);
    if (Date.now() >= visitWindowEnd(request)) return { ready: false, reason: requestLabelText('The scheduled visit window has passed and it can no longer be started.') };
    if (Date.now() < startsAt) return { ready: false, reason: document.documentElement.lang === "ar"
      ? `متاح بتاريخ ${dateText(request.date)} الساعة ${timeText(request.time)} بتوقيت عمّان.`
      : `Available on ${dateText(request.date)} at ${timeText(request.time)} (Amman time).` };
    return { ready: true, reason: '' };
  }
  const isOpen = request => isMine(request) && isPendingRequest(request);
  const isUpcoming = request => statusName(request).toLowerCase() === 'accepted'
    && timestamp(request) > Date.now() && timestamp(request) < new Date(`${addDays(today(), 7)}T00:00:00+03:00`).getTime();
  const canSeeRequest = request => isHomeCare(request) && isMine(request);
  const requests = () => (store?.list("careRequests") || []).filter(canSeeRequest);
  const assignedVisits = () => requests().filter(request => isMine(request) && ["accepted", "in progress", "completed", "cancelled"].includes(statusName(request).toLowerCase()));
  const readProfile = () => {
    try { return { ...defaultProfile(), ...JSON.parse(window.CarePlusPageState.values.getItem(PROFILE_KEY) || "{}") }; }
    catch { return defaultProfile(); }
  };
  const defaultProfile = () => ({
    name: nurse.name || "Nurse",
    photo: nurse.photo || "",
    phone: nurse.phone || "",
    email: nurse.email || "",
    specialty: nurse.specialty || "",
    experience: nurse.experience || "",
    availability: nurse.availability || "",
    hourlyRate: nurse.hourlyRate || 0,
    workSchedule: nurse.workSchedule || null
  });
  let profile = readProfile();
  let pendingCompletionId = "";
  let pendingRejectId = "";
  let nurseCalendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let nurseCalendarSelectedDate = today();
  let toastTimer;

  function toast(message, error = false) {
    const node = $("toast");
    node.textContent = requestLabelText(message);
    node.classList.toggle("error", error);
    node.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove("show"), 3000);
  }
  async function updateRequest(id, changes) {
    const request = store.get("careRequests", id);
    if (!request || !canSeeRequest(request)) return null;
    return (await store.update("careRequests", id, { ...changes, lastActionByRole: "Nurse", lastActionById: nurseId }));
  }
  function visitLabel(request) { return request.elderlyName || request.client || "Care recipient"; }
  function statusBadge(status) { return `<span class="status ${statusClass(status)}">${esc(requestLabelText(status))}</span>`; }
  function actionButton(action, label, id, className = "", disabledReason = "") {
    const isDetails = action === "details";
    const content = isDetails ? `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 10s2.7-5 7.5-5 7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5Z"/><circle cx="10" cy="10" r="2"/></svg><span>${esc(requestLabelText("View details"))}</span>` : esc(requestLabelText(label));
    return `<button class="action ${isDetails ? "action-details" : ""} ${className}" type="button" data-action="${action}" data-id="${esc(id)}"${disabledReason ? ` disabled title="${esc(disabledReason)}"` : ""}${isDetails ? ` aria-label="View details for ${esc(visitLabel(store.get("careRequests", id) || {}))}"` : ""}>${content}</button>`;
  }
  const careDetails = window.CarePlusNurseCareDetails;
  const requestSearchText = request => [
    requestLabel(request), request.id, visitLabel(request), request.client, request.service,
    request.city, request.area, request.address, request.cancelReason,
    ...Object.values(careDetails.read(request)).flat()
  ].filter(value => value != null).join(" ").toLowerCase();
  const detailFormat = {
    date: dateText, time: timeText, status: request => requestLabelText(statusName(request)),
    duration: value => {
      const hours = Number(value);
      return Number.isFinite(hours) && hours > 0
        ? new Intl.NumberFormat(nurseLocale(), { style: "unit", unit: "hour", unitDisplay: "long" }).format(hours)
        : String(value);
    }
  };
  let openDetailsId = "";
  function openRequestDetails(request) {
    openDetailsId = String(request.id);
    $("dialogTitle").textContent = `${visitLabel(request)} · ${requestLabel(request)}`;
    const state = statusName(request).toLowerCase();
    const assigned = assignedVisits().some(item => String(item.id) === String(request.id));
    const renderedDetails = careDetails.render(request, detailFormat, assigned && ["accepted", "in progress"].includes(state));
    if (assigned) appendVisitHistory(renderedDetails, request);
    $("dialogBody").replaceChildren(renderedDetails);
    const status = $("requestDetailStatus"); status.textContent = requestLabelText(requestQueueStatus(request)); status.hidden = !status.textContent;
    const canDecide = isOpen(request);
    const decisionTimePassed = canDecide && scheduledTimePassed(request);
    openRequestWasExpired = Boolean(decisionTimePassed);
    $("requestExpiredNotice")?.remove();
    if (decisionTimePassed) {
      const notice = document.createElement("p");
      notice.id = "requestExpiredNotice";
      notice.className = "demo-deposit-note";
      notice.setAttribute("role", "status");
      notice.textContent = requestLabelText("The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled.");
      $("dialogBody").append(notice);
    }
    for (const id of ["requestDialogAccept", "requestDialogReject"]) {
      const button = $(id);
      button.hidden = !canDecide;
      button.disabled = decisionTimePassed;
      button.title = decisionTimePassed ? requestLabelText("The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled.") : "";
      button.dataset.id = String(request.id);
    }
    document.body.classList.add("request-details-open");
    const dialog = $("requestDialog");
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
    }
  }

  function promptCompleteVisit(request) {
    if (!request || !isMine(request) || statusName(request).toLowerCase() !== "in progress") return;
    pendingCompletionId = String(request.id);
    $("completionVisitName").textContent = visitLabel(request);
    $("completionVisitService").textContent = careDetails.option(request.service || "Home care");
    $("requestDialog").close?.();
    $("completeVisitDialog").showModal();
  }

  function openRejectRequest(request) {
    pendingRejectId = String(request.id);
    $("rejectRequestForm").reset();
    $("rejectRequestFeedback").textContent = "";
    $("rejectRequestDialog").showModal();
    $("rejectRequestReason").focus();
  }

  function renderHeader() {
    const name = profile.name || nurse.name || "Nurse";
    $("welcomeName").textContent = name.split(/\s+/)[0];
  }
  function renderDashboard() {
    const allVisits = assignedVisits();
    const day = today();
    const todayVisits = allVisits.filter(request => request.date === day && ["accepted", "in progress"].includes(statusName(request).toLowerCase()));
    const newRequests = requests().filter(request => isOpen(request) && !scheduledTimePassed(request));
    const upcoming = allVisits.filter(isUpcoming);
    const completed = allVisits.filter(request => statusName(request).toLowerCase() === "completed");
    const hours = completed.reduce((sum, request) => {
      const plannedDuration = Number.parseFloat(request.duration);
      return Number.isFinite(plannedDuration) && plannedDuration > 0 ? sum + plannedDuration : sum;
    }, 0);
    $("visitsToday").textContent = String(todayVisits.length);
    $("newRequests").textContent = String(newRequests.length);
    $("upcomingVisits").textContent = String(upcoming.length);
    $("completedVisits").textContent = String(completed.length);
    $("workingHours").textContent = hours.toFixed(1);
    $("dashboardVisits").innerHTML = allVisits.slice().sort((a, b) => timestamp(b) - timestamp(a)).slice(0, 3).map(request => `<article class="appointment-item"><span class="time-block">${esc(timeText(request.time))}</span><span class="patient-main"><b>${esc(visitLabel(request))}</b><small>${esc(dateText(request.date))}${request.address || request.area ? ` · ${esc(request.address || request.area)}` : ""}</small></span>${statusBadge(statusName(request))}</article>`).join("") || `<div class="empty-state">${esc(requestLabelText("No visits have been assigned to you yet."))}</div>`;
    const ui = (key, count = 0) => window.i18next?.t("dashboardUi." + key, { ns: "nurse", count }) || "";
    const reminders = [];
    if (newRequests.length) reminders.push(["!", ui("newRequests", newRequests.length)]);
    if (todayVisits.length) reminders.push(["◷", ui("todayVisits", todayVisits.length)]);
    const inProgress = allVisits.filter(request => statusName(request).toLowerCase() === "in progress");
    if (inProgress.length) reminders.push(["✓", ui("progress", inProgress.length)]);
    $("notificationsList").innerHTML = reminders.map(([icon, text]) => `<div class="notice"><i>${icon}</i><span>${esc(text)}</span></div>`).join("") || `<div class="empty-state">${esc(ui("noNotifications"))}</div>`;
    $("notificationCount").textContent = ui("newCount", newRequests.length + todayVisits.length + inProgress.length);
  }
  function renderRequests() {
    const search = $("requestSearch").value.trim().toLowerCase();
    const status = $("requestStatus").value.toLowerCase();
    const availableRequests = requests();
    $("requestSummaryTotal").textContent = String(availableRequests.length);
    $("requestSummaryNew").textContent = String(availableRequests.filter(request => isOpen(request) && !scheduledTimePassed(request)).length);
    $("requestSummaryAssigned").textContent = String(availableRequests.filter(isMine).length);
    $("requestSummaryReviewing").textContent = String(availableRequests.filter(request => statusName(request).toLowerCase() === "reviewing").length);
    const rows = store.newestFirst(availableRequests).filter(request => {
      const query = requestSearchText(request);
      return (!search || query.includes(search)) && (status === "all" || requestQueueStatus(request).toLowerCase() === status);
    });
    $("requestRows").innerHTML = rows.map(request => {
      const available = isOpen(request) && (!request.assignedNurseId || isMine(request));
      const decisionTimePassed = available && scheduledTimePassed(request);
      const decisionMessage = requestLabelText("The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled.");
      const actions = `<div class="row-actions">${actionButton("details", "Details", request.id)}${available ? actionButton("accept", "Accept", request.id, "accept", decisionTimePassed ? decisionMessage : "") : ""}${available ? actionButton("reject", "Reject", request.id, "reject", decisionTimePassed ? decisionMessage : "") : ""}</div>${decisionTimePassed ? `<small class="demo-deposit-note">${esc(decisionMessage)}</small>` : ""}`;
      const family = careDetails.read(request).contactName || request.client;
      return `<tr data-request-id="${esc(request.id)}"><td data-label="${esc(requestLabelText("Request / Elderly person"))}"><span class="request-main"><b>${esc(visitLabel(request))}</b><small>${esc(requestLabel(request))}${family ? ` · ${esc(requestLabelText("Family contact"))}: ${esc(family)}` : ""}</small></span></td><td data-label="${esc(requestLabelText("Service"))}">${esc(careDetails.option(request.service || "Home care"))}</td><td data-label="${esc(requestLabelText("Status"))}">${statusBadge(requestQueueStatus(request))}${request.cancelReason ? `<small class="demo-deposit-note">${esc(requestLabelText("Cancellation reason"))}: ${esc(request.cancelReason)}</small>` : ""}${demoDepositPaid(request) ? `<small class="demo-deposit-note">${esc(requestLabelText("Deposit paid · DEMO"))}</small>` : ""}</td><td data-label="${esc(requestLabelText("Actions"))}">${actions}</td></tr>`;
    }).join("");
    $("requestEmpty").hidden = rows.length > 0;
  }
  function addDays(dateString, days) {
    const date = new Date(`${dateString}T12:00:00`); date.setDate(date.getDate() + days);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }
  function currentWeekBounds() {
    const date = new Date();
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
    const end = new Date(start); end.setDate(start.getDate() + 6);
    const fmt = value => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
    return [fmt(start), fmt(end)];
  }
  function renderVisits() {
    const query = $("visitSearch").value.trim().toLowerCase();
    const status = $("visitStatus").value.toLowerCase();
    const range = $("visitRange").value;
    const day = today();
    const [weekStart, weekEnd] = currentWeekBounds();
    const allAssignedVisits = assignedVisits();
    $("visitSummaryTotal").textContent = String(allAssignedVisits.length);
    $("visitSummaryProgress").textContent = String(allAssignedVisits.filter(request => statusName(request).toLowerCase() === "in progress").length);
    $("visitSummaryCompleted").textContent = String(allAssignedVisits.filter(request => statusName(request).toLowerCase() === "completed").length);
    const todayStart = new Date(`${day}T00:00:00`).getTime();
    const nextWeek = new Date(`${addDays(day, 7)}T00:00:00`).getTime();
    $("visitSummaryUpcoming").textContent = String(allAssignedVisits.filter(isUpcoming).length);
    const rows = store.newestFirst(allAssignedVisits).filter(request => {
      const state = statusName(request).toLowerCase();
      const matchesRange = range === "all" || (range === "daily" ? request.date === day : request.date >= weekStart && request.date <= weekEnd);
      const text = [visitLabel(request), request.address, request.area, request.city, requestLabel(request), request.id].join(" ").toLowerCase();
      return matchesRange && (status === "all" || state === status) && (!query || text.includes(query));
    });
    $("visitRows").innerHTML = rows.map(request => {
      const state = statusName(request).toLowerCase();
      let actions = actionButton("details", "Details", request.id);
      if (state === "accepted") {
        const gate = startVisitGate(request);
        actions += `<span class="visit-start-control"><button class="action accept" type="button" data-action="start" data-id="${esc(request.id)}"${gate.ready ? '' : ' disabled'} title="${esc(gate.reason || requestLabelText('Start this visit'))}">${esc(requestLabelText("Start visit"))}</button><small data-start-reason ${gate.ready ? 'hidden' : ''}>${esc(gate.reason)}</small></span>`;
      }
      if (state === "in progress") actions += actionButton("complete", "Complete", request.id, "accept");
      return `<tr data-request-id="${esc(request.id)}"><td data-label="${esc(requestLabelText("Elderly person"))}"><span class="visit-main"><b>${esc(visitLabel(request))}</b><small>${esc(requestLabel(request))} · ${esc(careDetails.option(request.service || "Home care"))}</small></span></td><td data-label="${esc(requestLabelText("Status"))}">${statusBadge(statusName(request))}</td><td data-label="${esc(requestLabelText("Actions"))}"><div class="row-actions">${actions}</div></td></tr>`;
    }).join("");
    $("visitEmpty").hidden = rows.length > 0;
  }
  function renderVisitCalendar() {
    const grid = $("nurseCalendarGrid");
    if (!grid) return;
    const year = nurseCalendarMonth.getFullYear();
    const month = nurseCalendarMonth.getMonth();
    const monthDate = new Date(year, month, 1, 12);
    const monthLabel = new Intl.DateTimeFormat(nurseLocale(), { month: "long", year: "numeric" }).format(monthDate);
    const todayKey = today();
    const byDate = new Map();
    const validVisits = assignedVisits().filter(visit => /^\d{4}-\d{2}-\d{2}$/.test(String(visit.date || "")));
    validVisits.forEach(visit => {
      if (!byDate.has(visit.date)) byDate.set(visit.date, []);
      byDate.get(visit.date).push(visit);
    });
    const yearVisits = validVisits.filter(visit => new Date(`${visit.date}T12:00:00`).getFullYear() === year);
    const monthVisits = validVisits.filter(visit => {
      const date = new Date(`${visit.date}T12:00:00`);
      return date.getFullYear() === year && date.getMonth() === month;
    });
    const status = visit => statusName(visit).trim().toLowerCase();
    const count = (items, names) => items.filter(visit => names.includes(status(visit))).length;
    $("nurseCalendarYearLabel").textContent = document.documentElement.lang === "ar"
      ? `${requestLabelText("Year Overview")} ${year}` : `${year} Year Overview`;
    $("nurseCalendarToday").textContent = year;
    $("nurseCalendarTotal").textContent = yearVisits.length;
    $("nurseCalendarAccepted").textContent = count(yearVisits, ["accepted"]);
    $("nurseCalendarCompleted").textContent = count(yearVisits, ["completed"]);
    $("nurseCalendarCancelled").textContent = count(yearVisits, ["cancelled"]);
    $("nurseMonthTotal").textContent = monthVisits.length;
    $("nurseMonthAccepted").textContent = count(monthVisits, ["accepted"]);
    $("nurseMonthProgress").textContent = count(monthVisits, ["in progress"]);
    $("nurseMonthCancelled").textContent = count(monthVisits, ["cancelled"]);

    const selectedDate = new Date(`${nurseCalendarSelectedDate}T12:00:00`);
    const selectedDateLabel = selectedDate.toLocaleDateString(nurseLocale(), { weekday: "long", month: "long", day: "numeric" });
    const selectedVisits = (byDate.get(nurseCalendarSelectedDate) || []).sort((a, b) => String(a.time || "").localeCompare(String(b.time || "")));
    $("nurseAgendaTitle").textContent = selectedDateLabel;
    $("nurseAgendaDate").textContent = `${requestLabelText("Selected day")} · ${monthLabel}`;
    $("nurseAgendaCount").textContent = selectedVisits.length;
    $("nurseAgendaListTitle").textContent = `${requestLabelText("Visits on")} ${selectedDate.toLocaleDateString(nurseLocale(), { weekday: "long" })}`;
    $("nurseAgendaList").innerHTML = selectedVisits.length ? selectedVisits.map(visit => {
      const state = statusClass(statusName(visit));
      const label = statusName(visit);
      const name = visit.elderlyName || visit.client || visit.patient || "Care recipient";
      return `<article class="calendar-agenda-item status-${esc(state)}"><span class="agenda-time">${esc(timeText(visit.time))}</span><span class="agenda-patient"><strong>${esc(name)}</strong><small>${esc(careDetails.option(visit.service || "Home care visit"))}</small></span><span class="agenda-status">${esc(requestLabelText(label))}</span></article>`;
    }).join("") : `<div class="calendar-agenda-empty"><strong>${esc(requestLabelText("No visits on this day"))}</strong><small>${esc(requestLabelText("Choose another date in the calendar."))}</small></div>`;

    const weekDays = document.documentElement.lang === "ar" ? ["ح", "ن", "ث", "ر", "خ", "ج", "س"] : ["S", "M", "T", "W", "T", "F", "S"];
    grid.innerHTML = Array.from({ length: 12 }, (_, monthIndex) => {
      const firstDay = new Date(year, monthIndex, 1).getDay();
      const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
      const name = new Intl.DateTimeFormat(nurseLocale(), { month: "long" }).format(new Date(year, monthIndex, 1));
      const blanks = Array.from({ length: firstDay }, () => `<span class="year-day is-empty" aria-hidden="true"></span>`).join("");
      const days = Array.from({ length: daysInMonth }, (_, index) => {
        const date = new Date(year, monthIndex, index + 1, 12);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        const hasVisits = (byDate.get(key) || []).length > 0;
        return `<button type="button" class="year-day ${key === todayKey ? "is-today" : ""} ${key === nurseCalendarSelectedDate ? "is-selected" : ""} ${hasVisits ? "has-events" : ""}" data-nurse-calendar-date="${key}" aria-label="${esc(date.toLocaleDateString(nurseLocale(), { weekday: "long", month: "long", day: "numeric", year: "numeric" }))}" aria-pressed="${key === nurseCalendarSelectedDate}">${index + 1}${hasVisits ? "<i></i>" : ""}</button>`;
      }).join("");
      return `<section class="calendar-month-card month-tone-${monthIndex % 6} ${monthIndex === month ? "is-selected-month" : ""}"><h3><span aria-hidden="true">▦</span>${esc(name)}</h3><div class="year-weekdays" aria-hidden="true">${weekDays.map(day => `<span>${day}</span>`).join("")}</div><div class="year-month-days">${blanks}${days}</div></section>`;
    }).join("");
  }
  function patientGroups() {
    const grouped = new Map();
    assignedVisits().forEach(request => {
      const identity = String(request.userId || request.bookingUserId || request.phone || request.email || request.client || request.id).trim().toLowerCase();
      const key = `${identity}:${visitLabel(request).trim().toLowerCase()}`;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(request);
    });
    return [...grouped.values()].map(items => items.sort((a, b) => timestamp(b) - timestamp(a)));
  }
  function appendVisitHistory(details, request) {
    const history = (patientGroups().find(items => items.some(item => String(item.id) === String(request.id))) || [])
      .filter(item => String(item.id) !== String(request.id));
    if (!history.length) return;
    const section = document.createElement("section");
    section.className = "nurse-care-section nb-details__section";
    const heading = document.createElement("h3");
    heading.className = "nb-details__section-title";
    heading.textContent = requestLabelText("Assigned visit history");
    const list = document.createElement("ul");
    list.className = "nurse-care-tasks";
    history.forEach(item => {
      const entry = document.createElement("li");
      entry.textContent = `${dateText(item.date)} · ${timeText(item.time)} · ${requestLabelText(statusName(item))}`;
      list.append(entry);
    });
    section.append(heading, list);
    details.append(section);
  }
  function renderNurseEarnings() {
    const completedAndVerified = assignedVisits().filter(request => statusName(request).toLowerCase() === "completed"
      && request.commissionStatus !== "Reversed" && request.refundStatus !== "Refunded");
    const commissionFor = request => request.careCommissionAmount != null
      ? Number(request.careCommissionAmount)
      : Number(request.totalPrice || 0) * Number(request.careCommissionRate ?? 20) / 100;
    const commission = completedAndVerified.reduce((sum, request) => sum + commissionFor(request), 0);
    const nurseShare = completedAndVerified.reduce((sum, request) => sum + Math.max(0, Number(request.totalPrice || 0) - commissionFor(request)), 0);
    const careSettings = window.CarePlusPharmacy?.settings?.() || {};
    const currentRate = Number(careSettings.careProviderRates?.[String(nurseId)] ?? careSettings.careCommissionRate ?? 20);
    const rateLabel = `${Number.isFinite(currentRate) ? currentRate : 10}%`;
    $("nurseLifetimeNet").textContent = `JOD ${nurseShare.toFixed(2)}`;
    $("nurseLifetimeCommission").textContent = `JOD ${commission.toFixed(2)}`;
    $("nurseCommissionHeadingRate").textContent = rateLabel.replace(/%$/, "");
    $("nurseCommissionRate").textContent = rateLabel;
  }
  function renderProfileForm() {
    const form = $("profileForm");
    const application = approvedApplication();
    const profileValues = {
      ...profile,
      name: firstValue(profile.name, nurse.name),
      phone: firstValue(profile.phone, nurse.phone, application?.phone),
      specialty: firstValue(profile.specialty, application?.serviceAreas),
      experience: firstValue(profile.experience, application?.experience)
    };
    Object.entries(profileValues).forEach(([key, value]) => { const field = form.elements.namedItem(key); if (field) field.value = value || ""; });
    form.elements.namedItem("email").value = nurse.email || profile.email || "";
    const details = {
      qualification: application?.qualification,
      university: application?.university,
      graduationYear: application?.graduationYear,
      licenseNumber: application?.licenseNumber,
      licenseExpiry: application?.licenseExpiry,
      serviceAreas: application?.serviceAreas
    };
    Object.entries(details).forEach(([key, value]) => {
      const target = $( `approvedNurse${key[0].toUpperCase()}${key.slice(1)}` );
      if (target) target.textContent = firstValue(value) || "Not provided";
    });
    $("approvedNurseApplicationDetails").hidden = !application;
    const work = window.CarePlusNurseAvailability?.scheduleFor(nurse);
    form.querySelectorAll('[name="workDays"]').forEach(input => { input.checked = Boolean(work?.days.includes(Number(input.value))); });
    form.elements.namedItem('workStart').value = work?.start || '';
    form.elements.namedItem('workEnd').value = work?.end || '';
    form.elements.namedItem('workFullDay').checked = work?.fullDay === true;
    form.elements.namedItem('workStart').disabled = work?.fullDay === true;
    form.elements.namedItem('workEnd').disabled = work?.fullDay === true;
    setPhotoPreview(profile.photo);
    renderNurseEarnings();
  }
  function setPhotoPreview(url) {
    const preview = $("photoPreview");
    if (!preview) return;
    preview.replaceChildren();
    if (url) {
      const image = document.createElement("img");
      image.alt = "Nurse profile";
      image.src = url;
      image.onerror = () => { preview.textContent = initials(profile.name); };
      preview.append(image);
    }
    else preview.textContent = initials(profile.name);
  }
  function initials(name) { return String(name || "N").trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "N"; }
  function renderAll() { renderHeader(); renderDashboard(); renderRequests(); renderVisits(); renderNurseEarnings(); if ($("page-calendar")?.classList.contains("active")) renderVisitCalendar(); }
  function navigate(page) {
    document.querySelectorAll(".page").forEach(section => {
      const active = section.id === `page-${page}`;
      section.classList.toggle("active", active);
      section.hidden = !active;
    });
    document.querySelectorAll(".nav-link[data-page]").forEach(button => button.classList.toggle("active", button.dataset.page === page));
    if (page === "calendar") renderVisitCalendar();
    $("sidebar").classList.remove("open");
    $("nurseMobileMenu")?.setAttribute("aria-expanded", "false");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const nurseMobileMenu = $("nurseMobileMenu");
  nurseMobileMenu?.addEventListener("click", () => {
    const isOpen = $("sidebar").classList.toggle("open");
    nurseMobileMenu.setAttribute("aria-expanded", String(isOpen));
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !$("sidebar").classList.contains("open")) return;
    $("sidebar").classList.remove("open");
    nurseMobileMenu?.setAttribute("aria-expanded", "false");
    nurseMobileMenu?.focus();
  });
  document.querySelectorAll(".nav-link[data-page]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.page)));
  document.querySelectorAll("[data-open-page]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.openPage)));
  $("nurseCalendarPrev").addEventListener("click", () => {
    nurseCalendarMonth = new Date(nurseCalendarMonth.getFullYear() - 1, nurseCalendarMonth.getMonth(), 1);
    nurseCalendarSelectedDate = `${nurseCalendarMonth.getFullYear()}-${String(nurseCalendarMonth.getMonth() + 1).padStart(2, "0")}-01`;
    renderVisitCalendar();
  });
  $("nurseCalendarNext").addEventListener("click", () => {
    nurseCalendarMonth = new Date(nurseCalendarMonth.getFullYear() + 1, nurseCalendarMonth.getMonth(), 1);
    nurseCalendarSelectedDate = `${nurseCalendarMonth.getFullYear()}-${String(nurseCalendarMonth.getMonth() + 1).padStart(2, "0")}-01`;
    renderVisitCalendar();
  });
  $("nurseCalendarToday").addEventListener("click", () => {
    nurseCalendarSelectedDate = today();
    const now = new Date();
    nurseCalendarMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    renderVisitCalendar();
  });
  $("nurseCalendarGrid").addEventListener("click", event => {
    const day = event.target.closest("[data-nurse-calendar-date]");
    if (!day) return;
    nurseCalendarSelectedDate = day.dataset.nurseCalendarDate;
    const selected = new Date(`${nurseCalendarSelectedDate}T12:00:00`);
    nurseCalendarMonth = new Date(selected.getFullYear(), selected.getMonth(), 1);
    renderVisitCalendar();
  });
  ["requestSearch", "requestStatus"].forEach(id => $(id).addEventListener("input", renderRequests));
  $("requestStatus").addEventListener("change", renderRequests);
  ["visitSearch", "visitStatus", "visitRange"].forEach(id => $(id).addEventListener("input", renderVisits));
  ["visitStatus", "visitRange"].forEach(id => $(id).addEventListener("change", renderVisits));
  async function handleRequestAction(event) {
    const button = event.target.closest("button[data-action]"); if (!button) return;
    const request = store.get("careRequests", button.dataset.id); if (!request || !canSeeRequest(request)) return;
    if (button.dataset.action === "details") { openRequestDetails(request); return; }
    if (!isOpen(request) || (request.assignedNurseId && !isMine(request))) return;
    if (scheduledTimePassed(request)) { toast(requestLabelText("The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled."), true); renderRequests(); return; }
    if (button.dataset.action === "accept") {
      if (window.CarePlusLicenses && !window.CarePlusLicenses.canProvide('nurse', nurseId)) { toast('Your license must be valid and approved before accepting new care requests.', true); return; }
      const availability = window.CarePlusNurseAvailability?.check(nurseId, request, { ignoreId: request.id });
      if (!availability?.ok) { toast(availability?.reason || 'Cannot verify working hours. Refresh and retry.', true); return; }
      const updated = (await updateRequest(request.id, { status: "Accepted", assignedNurseId: nurseId, assignedNurseName: profile.name || nurse.name, acceptedAt: new Date().toISOString(), ...(request.bookingFlow === "nurse-first" ? { paymentStatus: "Awaiting Payment" } : {}) }));
      if (updated) {
        $("visitRange").value = "all";
        $("visitStatus").value = "all";
        $("visitSearch").value = "";
        toast("Request accepted and added to My Visits.");
        renderAll();
        navigate("visits");
      } else {
        toast("The request could not be saved. Please try again.", true);
      }
    }
    if (button.dataset.action === "reject") {
      if ($("requestDialog").open) $("requestDialog").close();
      openRejectRequest(request);
    }
    if (button.dataset.action === "accept" && $("requestDialog").open) $("requestDialog").close();
  }
  $("requestRows").addEventListener("click", handleRequestAction);
  $("requestDialog").addEventListener("click", handleRequestAction);
  $("cancelRejectRequest").addEventListener("click", () => { pendingRejectId = ""; $("rejectRequestDialog").close(); });
  $("rejectRequestForm").addEventListener("submit", async event => {
    event.preventDefault();
    const reason = $("rejectRequestReason").value.trim();
    const request = store.get("careRequests", pendingRejectId);
    if (reason.length < 3) { $("rejectRequestFeedback").textContent = requestLabelText("Enter a reason with at least 3 characters."); $("rejectRequestReason").focus(); return; }
    if (!request || !canSeeRequest(request) || (!isOpen(request) || (request.assignedNurseId && !isMine(request)))) {
      $("rejectRequestFeedback").textContent = requestLabelText("This request is no longer available. Refresh and try again."); return;
    }
    if (scheduledTimePassed(request)) { $("rejectRequestFeedback").textContent = requestLabelText("The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled."); return; }
    const updated = (await updateRequest(request.id, { status: "Rejected", assignedNurseId: nurseId, assignedNurseName: profile.name || nurse.name, rejectionReason: reason, rejectedAt: new Date().toISOString() }));
    if (updated) { pendingRejectId = ""; $("rejectRequestDialog").close(); toast("Request rejected; the family and admin can see the reason."); renderAll(); }
    else $("rejectRequestFeedback").textContent = requestLabelText("Could not save the rejection. Please try again.");
  });
  $("visitRows").addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]"); if (!button) return;
    const request = store.get("careRequests", button.dataset.id); if (!request || !isMine(request)) return;
    if (button.dataset.action === "details") { openRequestDetails(request); return; }
    const state = statusName(request).toLowerCase();
    if (button.dataset.action === "start") {
      const gate = startVisitGate(request);
      if (!gate.ready) { toast(gate.reason, true); return; }
      const now = new Date().toISOString();
      if ((await updateRequest(request.id, { status: "In Progress", visitStatus: "In Progress", actualStartAt: now, startedAt: now }))) {
        toast("Visit started.");
        renderAll();
        navigate("visits");
        openRequestDetails(store.get("careRequests", request.id) || { ...request, status: "In Progress", visitStatus: "In Progress" });
      }
    }
    if (button.dataset.action === "complete") {
      promptCompleteVisit(request);
    }
  });
  $("dialogBody").addEventListener("change", async event => {
    const checkbox = event.target.closest("[data-care-task]"); if (!checkbox) return;
    const request = store.get("careRequests", openDetailsId);
    if (!request || !isMine(request) || !["accepted", "in progress"].includes(statusName(request).toLowerCase())) return;
    const completed = new Set(Array.isArray(request.completedTasks) ? request.completedTasks : []);
    if (checkbox.checked) completed.add(checkbox.dataset.careTask); else completed.delete(checkbox.dataset.careTask);
    if ((await updateRequest(request.id, { completedTasks: [...completed] }))) toast("Care task updated.");
    else checkbox.checked = !checkbox.checked;
  });
  document.querySelectorAll("[data-close-dialog]").forEach(button => button.addEventListener("click", () => { const dialog = $("requestDialog"); if (typeof dialog.close === "function") dialog.close(); else dialog.removeAttribute("open"); }));
  $("requestDialog").addEventListener("click", event => { if (event.target === $("requestDialog")) $("requestDialog").close?.(); });
  $("cancelCompleteVisit").addEventListener("click", () => { pendingCompletionId = ""; $("completeVisitDialog").close(); });
  $("completeVisitDialog").addEventListener("click", event => { if (event.target === $("completeVisitDialog")) { pendingCompletionId = ""; $("completeVisitDialog").close(); } });
  $("confirmCompleteVisit").addEventListener("click", async () => {
    const request = store.get("careRequests", pendingCompletionId);
    if (!request || !isMine(request) || statusName(request).toLowerCase() !== "in progress") {
      pendingCompletionId = "";
      $("completeVisitDialog").close();
      toast("This visit can no longer be completed.", true);
      return;
    }
    if ((await updateRequest(request.id, { status: "Completed" }))) {
      pendingCompletionId = "";
      $("completeVisitDialog").close();
      toast("Visit marked completed.");
      renderAll();
    } else {
      toast(window.CarePlusDataError || "Could not complete this visit. Please try again.", true);
    }
  });
  $("profileForm").addEventListener('change', event => {
    if (!['workDays', 'workStart', 'workEnd', 'workFullDay'].includes(event.target.name)) return;
    const form = event.currentTarget;
    const fullDay = form.elements.namedItem('workFullDay').checked;
    form.elements.namedItem('workStart').disabled = fullDay;
    form.elements.namedItem('workEnd').disabled = fullDay;
  });
  $("profileForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget; const message = $("profileMessage"); message.classList.remove("error"); message.textContent = "";
    const changes = Object.fromEntries(new FormData(form).entries());
    const rawSchedule = { days: new FormData(form).getAll('workDays').map(Number),
      start: form.elements.namedItem('workFullDay').checked ? '00:00' : form.elements.namedItem('workStart').value,
      end: form.elements.namedItem('workFullDay').checked ? '00:00' : form.elements.namedItem('workEnd').value,
      fullDay: form.elements.namedItem('workFullDay').checked };
    const workSchedule = window.CarePlusNurseAvailability?.normalizeSchedule(rawSchedule);
    if (!workSchedule) { message.textContent = requestLabelText('Choose working days and valid shift hours. Use 24-hour availability for a full-day shift.'); message.classList.add('error'); return; }
    changes.workSchedule = workSchedule;
    changes.availability = window.CarePlusNurseAvailability.describe(workSchedule);
    ['workDays', 'workStart', 'workEnd', 'workFullDay'].forEach(key => { delete changes[key]; });
    changes.name = String(changes.name || "").trim(); changes.phone = String(changes.phone || "").trim(); changes.specialty = String(changes.specialty || "").trim(); changes.availability = String(changes.availability || "").trim(); changes.experience = String(changes.experience || "").trim(); changes.photo = String(changes.photo || "").trim(); changes.email = nurse.email || "";
    if (changes.name.length < 2 || (changes.phone && changes.phone.replace(/\D/g, "").length < 7)) { message.textContent = requestLabelText("Enter your full name and a valid phone number."); message.classList.add("error"); return; }
    if (changes.photo && !/^https?:\/\//i.test(changes.photo)) { message.textContent = requestLabelText("Use a valid http or https image URL, or leave it blank."); message.classList.add("error"); return; }
    let savedAccount;
    try {
      if(!window.CarePlusValidateNurseServices)throw new Error('Care services are still loading. Please try again.');
      window.CarePlusValidateNurseServices();
      await window.CarePlusApi.request('/api/nurses/me/profile',{method:'PUT',body:{...changes,area:changes.specialty||nurse.area,hourlyRate:Number(changes.hourlyRate||nurse.hourlyRate)}});
      await window.CarePlusApi.request('/api/nurses/me/schedule',{method:'PUT',body:workSchedule.days.map(day=>({day,start:workSchedule.start,end:workSchedule.end,fullDay:workSchedule.fullDay}))});
      if(window.CarePlusSaveNurseServices)await window.CarePlusSaveNurseServices();
      await store.refresh();savedAccount=store.get('users',nurse.id);
      window.CarePlusPageState.values.setItem(PROFILE_KEY, JSON.stringify(changes));
    } catch(error) {message.textContent=error.message;message.classList.add('error');return;}
    Object.assign(nurse, savedAccount);
    profile = changes; message.textContent = requestLabelText("Profile changes saved."); toast("Profile saved."); renderHeader(); setPhotoPreview(profile.photo);
  });

  store?.subscribe(renderAll);
  window.addEventListener('careplus:license-policy', renderAll);
  $("requestDialog").addEventListener("close", () => {
    openDetailsId = "";
    document.body.classList.remove("request-details-open");
  });
  window.addEventListener("nabda:languagechanged", () => {
    renderAll();
    if ($("requestDialog").open && openDetailsId) {
      const request = store.get("careRequests", openDetailsId);
      if (request && canSeeRequest(request)) openRequestDetails(request);
    }
  });
  let expiredRequestSnapshot = "";
  let openRequestWasExpired = false;
  setInterval(() => {
    const expiredRequests = requests().filter(isPendingRequest).filter(scheduledTimePassed).map(request => String(request.id)).sort().join(",");
    if (expiredRequests !== expiredRequestSnapshot) { expiredRequestSnapshot = expiredRequests; renderRequests(); }
    const openRequest = openDetailsId ? store.get("careRequests", openDetailsId) : null;
    const requestDialogExpired = openRequest && isOpen(openRequest) && scheduledTimePassed(openRequest);
    if (requestDialogExpired && !openRequestWasExpired) openRequestDetails(openRequest);
    openRequestWasExpired = Boolean(requestDialogExpired);
    if (requestDialogExpired) for (const id of ["requestDialogAccept", "requestDialogReject"]) {
      const button = $(id);
      button.disabled = true;
      button.title = requestLabelText("The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled.");
    }
    document.querySelectorAll('#visitRows button[data-action="start"]').forEach(button => {
      const request = store.get('careRequests', button.dataset.id);
      const gate = startVisitGate(request);
      button.disabled = !gate.ready;
      button.title = gate.reason || 'Start this visit';
      const note = button.parentElement.querySelector('[data-start-reason]');
      if (note) { note.textContent = gate.reason; note.hidden = gate.ready; }
    });
  }, 1000);
  renderProfileForm(); renderAll();
  const query = new URLSearchParams(location.search);
  const section = query.get("section");
  if (["dashboard", "requests", "visits", "profile"].includes(section)) navigate(section);
  else if (section === "patient-care") navigate("visits");
  const requestedId = query.get("requestId");
  if (requestedId && /^\d+$/.test(requestedId)) {
    const request = store.get("careRequests", requestedId);
    if (request && canSeeRequest(request)) {
      navigate(isOpen(request) ? "requests" : "visits");
      openRequestDetails(request);
    } else {
      toast("This care request is no longer available.", true);
    }
  }
})();
