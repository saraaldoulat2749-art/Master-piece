(() => {
  const data = window.CarePlusData;
  const clinic = window.CarePlusClinic;
  const doctorAccount = window.CarePlusAuth?.demoDoctorAccount?.();
  const providerId = doctorAccount?.doctorId || doctorAccount?.id || "";
  const PROFILE_KEY = "careplusDoctorProfileV1";
  const SCHEDULE_KEY = "careplusDoctorScheduleV1";
  const DOCTOR_COMMISSION_RATE = 0.20;
  const locale = () => document.documentElement.lang || "en";
  const tr = (key, fallback, values = {}) => window.i18next?.t("ui." + key, { ns: "doctor", defaultValue: fallback, ...values }) || fallback;
  const statusLabel = status => {
    const keys = { Requested: ["pending", "Pending"], Pending: ["pending", "Pending"], Paid: ["paidStatus", "Paid"], Accepted: ["accepted", "Accepted"], Confirmed: ["confirmed", "Confirmed"], Completed: ["completed", "Completed"], Expired: ["expired", "Expired"], Cancelled: ["cancelled", "Cancelled"], Rejected: ["rejected", "Rejected"], "Pending Deposit": ["pendingDeposit", "Pending Deposit"] };
    const entry = keys[status];
    return entry ? tr(...entry) : status;
  };
  const today = localDate();
  const defaults = { name: "", photo: "", specialty: "", qualifications: "", experience: "", license: "", workplace: "", email: "", phone: "", fee: "" };
  let profile = clinic?.getProfile(providerId) || read(PROFILE_KEY, defaults);
  let schedule = clinic?.getSchedule(providerId) || read(SCHEDULE_KEY, { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", duration: 30, breakStart: "", breakEnd: "", holidays: [] });
  let activeStatus = "All";
  const requestedAppointment = new URLSearchParams(location.search).get("appointmentId");
  let openedRequestedAppointment = false;
  let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let calendarSelectedDate = localDate();
  let calendarView = "year";
  let toastTimer;
  let pendingRejectionId = "";
  let savedBreak = { start: schedule.breakStart || "", end: schedule.breakEnd || "" };

  function read(key, fallback) { try { return { ...fallback, ...JSON.parse(window.CarePlusPageState.values.getItem(key) || "{}") }; } catch { return { ...fallback }; } }
  function localDate(date = new Date()) { const y = date.getFullYear(); const m = String(date.getMonth() + 1).padStart(2, "0"); const d = String(date.getDate()).padStart(2, "0"); return `${y}-${m}-${d}`; }
  function esc(value) { return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]); }
  function appointments() { return data?.list("appointments") || []; }
  function hydrateProfileFromApplication() {
    const account = doctorAccount || window.CarePlusServerAccount || {};
    const users = data?.list("users") || [];
    const user = users.find(row => String(row.id || "") === String(account.id || ""))
      || users.find(row => String(row.doctorId || "") === String(providerId));
    const applications = (data?.list("professionalApplications") || [])
      .filter(row => String(row.userId || "") === String(account.id || user?.id || "") && String(row.role || "").toLowerCase() === "doctor")
      .sort((a, b) => String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")));
    const application = applications.find(row => String(row.status || "").toLowerCase() === "approved") || applications[0];
    const first = (...values) => values.find(value => value != null && String(value).trim() !== "") ?? "";
    const approvedSpecialty = application?.specialization || application?.specialty || "";
    const currentSpecialty = String(profile.specialty || "").trim();
    profile = {
      ...profile,
      name: first(profile.name, application?.name, account.name, user?.name),
      specialty: first(currentSpecialty === "Healthcare" ? "" : currentSpecialty, approvedSpecialty, account.specialty, user?.specialty),
      qualifications: first(profile.qualifications, application?.qualification, application?.qualifications),
      experience: first(profile.experience, application?.experience, application?.yearsOfExperience),
      license: first(profile.license, application?.licenseNumber, account.licenseNumber, user?.licenseNumber),
      workplace: first(profile.workplace, application?.workplace, application?.clinicName),
      email: first(profile.email, application?.email, account.email, user?.email),
      phone: first(profile.phone, application?.phone, account.phone, user?.phone),
      doctorId: providerId || profile.doctorId
    };
  }
  function ensureProfile() {
    const account = doctorAccount;
    if (account?.doctorId && String(account.doctorId) !== String(profile.doctorId || "")) profile = { ...defaults };
    if (!profile.name) {
      const all = appointments();
      const match = all.find(row => account?.doctorId && String(row.doctorId || "") === String(account.doctorId));
      profile.name = account?.name || match?.doctor || "Doctor";
      profile.specialty = account?.specialty || match?.specialty || "Healthcare";
      profile.email = account?.email || "";
      profile.phone = account?.phone || "";
      profile.doctorId = providerId;
      // Profile is hydrated from the server.
    }
  }
  ensureProfile();
  const doctorName = () => String(profile.name || "Doctor").trim();
  const ownedAppointments = () => {
    const doctorId = window.CarePlusAuth?.demoDoctorAccount?.()?.doctorId || providerId;
    const normalizedDoctorName = doctorName().toLowerCase().replace(/^dr\.?\s*/, "").replace(/\s+/g, " ").trim();
    return appointments().filter(row => {
      const rowDoctorId = String(row.doctorId || "").trim();
      if (rowDoctorId && doctorId && rowDoctorId === String(doctorId)) return true;
      const rowDoctorName = String(row.doctor || "").toLowerCase().replace(/^dr\.?\s*/, "").replace(/\s+/g, " ").trim();
      return Boolean(normalizedDoctorName && rowDoctorName && rowDoctorName === normalizedDoctorName);
    });
  };
  function completionAvailability(row) {
    if (row.status !== "Confirmed") return { ready: false, reason: tr("awaitingDeposit", "Awaiting deposit") };
    const start = scheduledAppointmentStart(row);
    if (!start) return { ready: false, reason: locale().startsWith("ar") ? "وقت الموعد غير متاح" : "Appointment time is unavailable" };
    if (Date.now() < start)
      return { ready: false, reason: locale().startsWith("ar") ? "يمكن إكمال الموعد بعد بدء الزيارة" : "Complete after the scheduled visit starts" };
    return { ready: true, reason: "" };
  }
  function scheduledAppointmentStart(row) {
    const sharedStart = Number(window.NabdaScheduledServiceTime?.startAt?.(row)) || 0;
    if (sharedStart > 0) return sharedStart;
    const rawStart = row?.startsAt || row?.startAt || row?.startsAtUtc;
    if (rawStart) {
      const parsedStart = Date.parse(rawStart);
      if (Number.isFinite(parsedStart)) return parsedStart;
    }

    // Keep the doctor's controls usable if the shared helper is unavailable or
    // the snapshot contains an ISO date-time instead of a date-only value.
    const rawDate = String(row?.date || "").trim();
    const date = rawDate.slice(0, 10);
    const rawTime = String(row?.time || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 0;
    const match = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*(AM|PM)?$/i.exec(rawTime);
    if (!match) return 0;
    let hour = Number(match[1]);
    if (match[3]) {
      if (hour < 1 || hour > 12) return 0;
      hour = hour % 12 + (match[3].toUpperCase() === "PM" ? 12 : 0);
    } else if (hour > 23) return 0;
    const start = Date.parse(`${date}T${String(hour).padStart(2, "0")}:${match[2]}:00+03:00`);
    return Number.isFinite(start) ? start : 0;
  }
  const appointmentTimePassed = row => {
    const start = scheduledAppointmentStart(row);
    return start > 0 && start <= Date.now();
  };
  const appointmentStatusForDisplay = row => {
    const status = window.NabdaScheduledServiceTime?.displayStatus?.(row.status, row) || row.status;
    const pending = ["pending", "requested", "pending deposit", "awaiting acceptance", "new", "reviewing"]
      .includes(String(status || "").trim().toLowerCase());
    return pending && appointmentTimePassed(row) ? "Expired" : status;
  };
  function acceptanceAvailability(row) {
    const scheduleIsValid = scheduledAppointmentStart(row) > 0;
    const passed = scheduleIsValid && appointmentTimePassed(row);
    return { ready: scheduleIsValid && !passed, reason: passed
      ? tr("scheduledServiceTimePassed", "The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled.")
      : !scheduleIsValid ? (locale().startsWith("ar") ? "وقت الموعد غير متاح" : "Appointment time is unavailable") : "" };
  }
  function patientKey(row) {
    const name = patientDisplayName(row).trim().toLowerCase().replace(/\s+/g, " ");
    const patientId = String(row.patientId || row.customerId || "").trim().toLowerCase();
    const accountId = String(row.userId || "").trim().toLowerCase();
    if (patientId) return `patient:${patientId}`;
    if (name && name !== "patient" && name !== "المريض") return `name:${name}${accountId ? `:account:${accountId}` : ""}`;
    if (accountId) return `account:${accountId}`;
    const email = String(row.email || "").trim().toLowerCase();
    if (email) return `email:${email}`;
    const phone = String(row.phone || "").replace(/\D/g, "");
    return phone ? `phone:${phone}` : `appointment:${String(row.id || "")}`;
  }
  function patientDisplayName(row) {
    const savedName = String(row.patient || row.patientName || row.name || "").trim();
    if (savedName && !/^\d+$/.test(savedName)) return savedName;
    const ids = [row.patientId, row.userId, row.customerId].filter(Boolean).map(String);
    const user = (data?.list("users") || []).find(item => ids.includes(String(item.id || "")));
    return user?.name || savedName || tr("patient", "Patient");
  }
  function initials(name) { return String(name || "DR").trim().split(/\s+/).slice(0, 2).map(part => part[0] || "").join("").toUpperCase(); }
  function paintIdentity() {
    document.querySelectorAll("[data-doctor-name]").forEach(node => node.textContent = doctorName());
    document.querySelectorAll("[data-first-name]").forEach(node => node.textContent = doctorName().replace(/^Dr\.?\s*/i, "").split(/\s+/)[0] || "Doctor");
    document.querySelectorAll("[data-specialty]").forEach(node => node.textContent = profile.specialty || "Nabda | نبضة provider");
    document.querySelectorAll("[data-avatar]").forEach(node => { node.textContent = profile.photo ? "" : initials(doctorName()); node.style.backgroundImage = profile.photo ? `url("${profile.photo.replace(/["\\]/g, "")}")` : ""; });
  }
  function dateText(date) { if (!date) return "—"; const parsed = new Date(`${date}T12:00:00`); return Number.isNaN(+parsed) ? date : parsed.toLocaleDateString(locale(), { month: "short", day: "numeric", year: "numeric" }); }
  function timeText(value) { if (!value) return "—"; const parsed = new Date(`2000-01-01T${value}`); return Number.isNaN(+parsed) ? value : parsed.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" }); }
  const statusClass = status => String(status || "Requested").toLowerCase();
  function statusTag(status, row) { const effective = row ? appointmentStatusForDisplay({ ...row, status }) : status; const normalized = ["Requested", "Accepted", "Confirmed", "Completed", "Expired", "Cancelled", "Rejected"].includes(effective) ? effective : "Requested"; return `<span class="status ${statusClass(normalized)}">${esc(statusLabel(normalized))}</span>`; }

  function renderDashboard() {
    const rows = ownedAppointments();
    const todayRows = rows.filter(row => row.date === today).sort((a, b) => String(a.time).localeCompare(String(b.time)));
    const latestRows = data.newestFirst(rows).slice(0, 3);
    const patients = new Set(rows.map(patientKey));
    document.getElementById("todayLabel").textContent = new Date().toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
    document.getElementById("statToday").textContent = todayRows.length;
    document.getElementById("statPatients").textContent = patients.size;
    document.getElementById("statUpcoming").textContent = rows.length;
    document.getElementById("statPending").textContent = rows.filter(row => ["Pending Deposit", "Requested"].includes(row.status) && !appointmentTimePassed(row)).length;
    document.getElementById("statDepositsPaid").textContent = rows.filter(row =>
      ["Demo Simulated", "Paid"].includes(row.depositPaymentStatus)
      || ["paid", "succeeded"].includes(String(row.paymentStatus || "").trim().toLowerCase())
      || String(row.paymentStatus || "").trim().toLowerCase().startsWith("demo")
      || Number(row.depositAmount) > 0 && Number(row.depositPaid) >= Number(row.depositAmount)
    ).length;
    const todayList = document.getElementById("todayList");
    todayList.innerHTML = latestRows.length ? latestRows.map(row => `<div class="appointment-item"><span class="time-block">${esc(timeText(row.time))}</span><span class="patient-main"><b>${esc(row.patient || tr("patient", "Patient"))}</b><small>${esc(dateText(row.date))}${row.specialty ? ` · ${esc(window.NabdaI18n?.medicalSpecialty(row.specialty) || row.specialty)}` : ""}</small>${String(row.source || "").includes("demo") ? `<small class="sample-label">${esc(tr("sample", "Sample preview"))}</small>` : ""}</span>${statusTag(row.status, row)}</div>`).join("") : `<div class="empty-state">${esc(tr("noAppointments", "No appointments have been booked yet."))}</div>`;
    const notices = [];
    const requests = rows.filter(row => ["Pending Deposit", "Requested"].includes(row.status) && !appointmentTimePassed(row)).length;
    if (requests) notices.push(`<div class="notice"><i>✉</i><span><b>${locale().startsWith("ar") ? `طلبات حجز جديدة: ${requests}` : `${requests} new booking request${requests === 1 ? "" : "s"}`}</b><br>${esc(tr("reviewNotice", "Review requests awaiting a response."))}</span></div>`);
    const next = rows.filter(row => row.date >= today && ["Accepted","Confirmed"].includes(row.status)).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))[0];
    if (next) notices.push(`<div class="notice"><i>◷</i><span><b>${esc(tr("upcoming", "Upcoming appointment"))}</b><br>${esc(rowPatient(next))} · ${esc(dateText(next.date))} · ${esc(timeText(next.time))}</span></div>`);
    document.getElementById("noticeList").innerHTML = notices.join("") || `<div class="empty-state">${esc(tr("caughtUp", "You’re all caught up. New updates will appear here."))}</div>`;
  }
  function rowPatient(row) { return row.patient || "Patient"; }
  function renderAppointments() {
    const query = document.getElementById("appointmentSearch").value.trim().toLowerCase();
    const filtered = data.newestFirst(ownedAppointments().filter(row => (activeStatus === "All" || (activeStatus === "Requested" ? row.status === "Requested" : row.status === activeStatus)) && (window.NabdaI18n?.matchesSearch(query, row.patient, row.phone, row.email) ?? (!query || `${row.patient} ${row.phone || ""} ${row.email || ""}`.toLowerCase().includes(query)))));
    document.getElementById("appointmentRows").innerHTML = filtered.map(row => {
      let actions = "—";
      if (row.status === "Requested") actions = `<div class="row-actions"><button class="action accept" data-action="Accepted" data-id="${esc(row.id)}">Accept</button><button class="action reject" data-action="Rejected" data-id="${esc(row.id)}">Reject</button></div>`;
      else if (["Accepted","Confirmed"].includes(row.status)) actions = `<div class="row-actions"><button class="action" data-action="Completed" data-id="${esc(row.id)}">Complete</button><button class="action cancel" data-action="Cancelled" data-id="${esc(row.id)}">Cancel</button></div>`;
      return `<tr><td><b>${esc(row.patient || "Patient")}</b>${String(row.source || "").includes("demo") ? `<small class="sample-label">Sample preview</small>` : ""}</td><td>${esc(dateText(row.date))}</td><td>${esc(timeText(row.time))}</td><td>${statusTag(row.status, row)}</td><td>${actions}</td></tr>`;
    }).join("");
    document.getElementById("appointmentEmpty").hidden = filtered.length > 0;
    document.getElementById("appointmentCount").textContent = `${filtered.length} appointment${filtered.length === 1 ? "" : "s"}`;
  }
  renderAppointments = function renderAppointmentFinance() {
    const allRows = ownedAppointments();
    document.getElementById("appointmentSummaryTotal").textContent = allRows.length;
    document.getElementById("appointmentSummaryPending").textContent = allRows.filter(row => ["Requested", "Pending Deposit"].includes(row.status) && !appointmentTimePassed(row)).length;
    document.getElementById("appointmentSummaryPendingOnly").textContent = allRows.filter(row => row.status === "Requested" && !appointmentTimePassed(row)).length;
    document.getElementById("appointmentSummaryConfirmed").textContent = allRows.filter(row => ["Accepted","Confirmed"].includes(row.status)).length;
    document.getElementById("appointmentSummaryCompleted").textContent = allRows.filter(row => row.status === "Completed").length;
    const query = document.getElementById("appointmentSearch").value.trim().toLowerCase();
    const filtered = data.newestFirst(ownedAppointments().filter(row => {
      const displayStatus = appointmentStatusForDisplay(row);
      const matchesStatus = activeStatus === "All"
        || (activeStatus === "Requested" ? ["Requested", "Pending Deposit"].includes(row.status) : activeStatus === "Cancelled" ? ["Cancelled", "Rejected"].includes(row.status) : activeStatus === "Expired" ? displayStatus === "Expired" : row.status === activeStatus);
      return matchesStatus && (window.NabdaI18n?.matchesSearch(query, row.patient, row.phone, row.email, row.id) ?? (!query || `${row.patient} ${row.phone || ""} ${row.email || ""} ${row.id || ""}`.toLowerCase().includes(query)));
    }));
    const money = value => `JOD ${Number(value || 0).toFixed(2)}`;
    document.getElementById("appointmentRows").innerHTML = filtered.map(row => {
      const hasFee = Number(row.consultationFee) > 0;
      const normalizedPaymentStatus = String(row.paymentStatus || "").trim().toLowerCase();
      const depositReady = ["Demo Simulated", "Paid"].includes(row.depositPaymentStatus)
        || normalizedPaymentStatus === "paid"
        || normalizedPaymentStatus.startsWith("demo")
        || normalizedPaymentStatus === "succeeded"
        || Number(row.depositAmount) > 0 && Number(row.depositPaid) >= Number(row.depositAmount);
      const acceptance = acceptanceAvailability(row);
      const pastSchedule = appointmentTimePassed(row);
      const actionMessage = pastSchedule && ["Requested", "Pending Deposit"].includes(row.status) ? acceptance.reason : "";
      let actions = "—";
      if (row.status === "Requested" || row.status === "Pending Deposit" && (!hasFee || depositReady)) actions = `<div class="row-actions"><button class="action accept" data-action="Accepted" data-id="${esc(row.id)}"${acceptance.ready ? "" : ` disabled title="${esc(acceptance.reason)}"`}>${esc(tr("accept", "Accept"))}</button><button class="action reject" data-action="Rejected" data-id="${esc(row.id)}"${pastSchedule ? ` disabled title="${esc(actionMessage)}"` : ""}>${esc(tr("reject", "Reject"))}</button></div>${actionMessage ? `<small class="payment-wait">${esc(actionMessage)}</small>` : acceptance.reason ? `<small class="payment-wait">${esc(acceptance.reason)}</small>` : ""}`;
      else if (row.status === "Pending Deposit") actions = `<div class="row-actions"><button class="action accept" type="button" disabled title="${esc(pastSchedule ? actionMessage : tr("awaitingDeposit", "Awaiting deposit"))}">${esc(tr("accept", "Accept"))}</button><button class="action reject" data-action="Rejected" data-id="${esc(row.id)}"${pastSchedule ? ` disabled title="${esc(actionMessage)}"` : ""}>${esc(tr("reject", "Reject"))}</button></div><small class="payment-wait">${esc(pastSchedule ? actionMessage : tr("awaitingDeposit", "Awaiting deposit"))}</small>`;
      else if (["Accepted","Confirmed"].includes(row.status)) {
        const completion = completionAvailability(row);
        actions = `<div class="row-actions"><button class="action" data-action="Completed" data-id="${esc(row.id)}"${completion.ready ? "" : ` disabled title="${esc(completion.reason)}"`}>${esc(tr("complete", "Complete"))}</button><button class="action cancel" data-action="Cancelled" data-id="${esc(row.id)}"${pastSchedule ? ` disabled title="${esc(acceptance.reason)}"` : ""}>${esc(tr("cancelAction", "Cancel"))}</button></div>`;
      }
      const paymentStatus = String(row.paymentStatus || "Pending").startsWith("Demo") ? "Paid" : (row.paymentStatus || "Pending");
      const feeAmount = Number(row.consultationFee) || 0;
      const depositRequired = Number(row.depositAmount) || 0;
      const balanceAfterDeposit = Math.max(0, feeAmount - depositRequired);
      const payment = hasFee ? `<div class="doctor-finance-card"><div class="doctor-finance-card__head"><span>${esc(tr("payment", "PAYMENT SUMMARY"))}</span><span class="doctor-finance-status ${paymentStatus.toLowerCase() === "paid" ? "is-paid" : ""}">${esc(statusLabel(paymentStatus))}</span></div><div class="doctor-finance-card__stats"><div><small>${esc(tr("consultation", "Consultation"))}</small><b>${esc(money(feeAmount))}</b></div><div><small>${esc(tr("deposit", "Deposit"))}</small><b>${esc(money(depositRequired))}</b><em>${esc(money(row.depositPaid))} ${esc(tr("paid", "paid"))}</em></div><div><small>${esc(tr("balance", "Balance after deposit"))}</small><b>${esc(money(balanceAfterDeposit))}</b></div></div><div class="doctor-finance-card__footer"><span>Nabda | نبضة <b>${esc(Number(row.commissionRate || 0))}% · ${esc(money(row.commissionAmount))}</b></span><span>${esc(tr("doctorReceives", "Doctor receives"))} <b>${esc(money(row.doctorNetEarnings))}</b></span></div></div>` : `<small class="finance-lines">${esc(tr("noPayment", "No payment details recorded"))}</small>`;
      const displayStatus = appointmentStatusForDisplay(row);
      const appointmentTag = displayStatus === "Expired" ? statusTag("Expired") : row.status === "Pending Deposit" && depositReady ? `<span class="status requested">${esc(tr("depositPaid", "Deposit paid · awaiting review"))}</span>` : row.status === "Pending Deposit" ? `<span class="status requested">${esc(tr("pendingDepositLabel", "Pending deposit"))}</span>` : statusTag(row.status);
      const cancelReason = row.status === "Cancelled" && row.cancelReason ? `<div class="cancel-reason"><span class="cancel-reason__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3.5 21 20H3l9-16.5Z"/><path d="M12 9v4m0 3h.01"/></svg></span><span class="cancel-reason__copy"><strong>${esc(tr("cancelReason", "Patient’s cancellation reason"))}</strong><span>${esc(row.cancelReason)}</span></span></div>` : "";
      return `<tr data-appointment-id="${esc(row.id)}"><td><b>${esc(row.patient || tr("patient", "Patient"))}</b><small class="finance-lines">ID ${esc(row.id)}</small>${String(row.source || "").includes("demo") ? `<small class="sample-label">${esc(tr("sample", "Sample preview"))}</small>` : ""}</td><td>${esc(dateText(row.date))}</td><td>${esc(timeText(row.time))}</td><td>${appointmentTag}${cancelReason}</td><td>${payment}</td><td>${actions}</td></tr>`;
    }).join("");
    document.getElementById("appointmentEmpty").hidden = filtered.length > 0;
    document.getElementById("appointmentCount").textContent = tr("appointmentsCount", `${filtered.length} appointments`, { count: filtered.length });
  };
  function renderCalendar() {
    const grid = document.getElementById("doctorCalendar");
    if (!grid) return;
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const todayKey = localDate();
    document.getElementById("calendarToday").textContent = year;
    const monthLabel = new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric" }).format(calendarMonth);
    const appointmentsByDate = new Map();
    const allAppointments = ownedAppointments().filter(row => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(row.date || ""))) return false;
      if (!appointmentsByDate.has(row.date)) appointmentsByDate.set(row.date, []);
      appointmentsByDate.get(row.date).push(row);
      return true;
    });
    const monthAppointments = allAppointments.filter(row => {
      const date = new Date(`${row.date}T12:00:00`);
      return date.getFullYear() === year && date.getMonth() === month;
    });
    const normalizedStatus = row => String(row.status || "Requested").trim().toLowerCase();
    const yearAppointments = allAppointments.filter(row => new Date(`${row.date}T12:00:00`).getFullYear() === year);
    document.getElementById("calendarTotalCount").textContent = yearAppointments.length;
    document.getElementById("calendarPendingCount").textContent = yearAppointments.filter(row => ["requested", "pending", "pending deposit"].includes(normalizedStatus(row))).length;
    document.getElementById("calendarConfirmedCount").textContent = yearAppointments.filter(row => ["confirmed", "accepted"].includes(normalizedStatus(row))).length;
    document.getElementById("calendarCancelledCount").textContent = yearAppointments.filter(row => ["cancelled", "rejected"].includes(normalizedStatus(row))).length;
    const dayAppointments = (appointmentsByDate.get(calendarSelectedDate) || []).sort((a, b) => String(a.time || "").localeCompare(String(b.time || "")));
    const selectedDateLabel = new Date(`${calendarSelectedDate}T12:00:00`).toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric" });
    document.getElementById("calendarAgendaTitle").textContent = selectedDateLabel;
    document.getElementById("calendarAgendaDate").textContent = `${tr("selectedDay", "Selected day")} · ${monthLabel}`;
    document.getElementById("calendarAgendaCount").textContent = dayAppointments.length;
    document.getElementById("calendarAgendaTotal").textContent = monthAppointments.length;
    document.getElementById("calendarAgendaConfirmed").textContent = monthAppointments.filter(row => ["confirmed", "accepted"].includes(normalizedStatus(row))).length;
    document.getElementById("calendarAgendaPending").textContent = monthAppointments.filter(row => ["requested", "pending", "pending deposit"].includes(normalizedStatus(row))).length;
    document.getElementById("calendarAgendaCancelled").textContent = monthAppointments.filter(row => ["cancelled", "rejected"].includes(normalizedStatus(row))).length;
    const weekday = new Intl.DateTimeFormat(locale(), { weekday: "long" }).format(new Date(`${calendarSelectedDate}T12:00:00`));
    document.getElementById("calendarUpcomingTitle").textContent = locale().startsWith("ar") ? `مواعيد يوم ${weekday}` : `Appointments on ${weekday}`;
    document.getElementById("calendarAgendaList").innerHTML = dayAppointments.length ? dayAppointments.map(row => {
      const state = normalizedStatus(row).replace(/[^a-z]+/g, "-");
      const label = normalizedStatus(row) === "requested" ? "Pending" : row.status || "Pending";
      return `<article class="calendar-agenda-item status-${esc(state)}"><span class="agenda-time">${esc(timeText(row.time))}</span><span class="agenda-patient"><strong>${esc(row.patient || tr("patient", "Patient"))}</strong><small>${esc(window.NabdaI18n?.medicalSpecialty(row.specialty) || row.specialty || "")}</small></span><span class="agenda-status">${esc(statusLabel(label))}</span></article>`;
    }).join("") : `<div class="calendar-agenda-empty"><strong>${esc(tr("noDay", "No appointments on this day"))}</strong><small>${esc(tr("chooseDate", "Choose another date in the calendar."))}</small></div>`;
    if (calendarView === "year") {
      document.getElementById("calendarMonthLabel").textContent = locale().startsWith("ar") ? `نظرة سنوية ${year}` : `${year} Year Overview`;
      grid.classList.add("is-year-view");
      grid.classList.remove("is-day-view", "is-week-view");
      grid.style.removeProperty("--calendar-columns");
      const weekDays = Array.from({ length: 7 }, (_, day) => new Intl.DateTimeFormat(locale(), { weekday: "narrow" }).format(new Date(2024, 0, 7 + day)));
      grid.innerHTML = Array.from({ length: 12 }, (_, monthIndex) => {
        const firstDay = new Date(year, monthIndex, 1).getDay();
        const dayCount = new Date(year, monthIndex + 1, 0).getDate();
        const name = new Intl.DateTimeFormat(locale(), { month: "long" }).format(new Date(year, monthIndex, 1));
        const blanks = Array.from({ length: firstDay }, () => `<span class="year-day is-empty" aria-hidden="true"></span>`).join("");
        const days = Array.from({ length: dayCount }, (_, dayIndex) => {
          const date = new Date(year, monthIndex, dayIndex + 1, 12);
          const key = localDate(date);
          const eventCount = (appointmentsByDate.get(key) || []).length;
          return `<button type="button" class="year-day ${key === todayKey ? "is-today" : ""} ${key === calendarSelectedDate ? "is-selected" : ""} ${eventCount ? "has-events" : ""}" data-calendar-date="${key}" aria-label="${esc(date.toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric", year: "numeric" }))}" aria-pressed="${key === calendarSelectedDate}">${dayIndex + 1}${eventCount ? `<i aria-label="${eventCount} appointments"></i>` : ""}</button>`;
        }).join("");
        return `<section class="calendar-month-card month-tone-${monthIndex % 6} ${monthIndex === month ? "is-selected-month" : ""}"><h3><span aria-hidden="true">▦</span>${esc(name)}</h3><div class="year-weekdays" aria-hidden="true">${weekDays.map(day => `<span>${day}</span>`).join("")}</div><div class="year-month-days">${blanks}${days}</div></section>`;
      }).join("");
      return;
    }
    grid.classList.remove("is-year-view");
    const weekdays = Array.from({ length: 7 }, (_, day) => new Intl.DateTimeFormat(locale(), { weekday: "long" }).format(new Date(2024, 0, 7 + day)));
    const selected = new Date(`${calendarSelectedDate}T12:00:00`);
    let firstDate;
    let cellCount;
    if (calendarView === "day") {
      firstDate = selected;
      cellCount = 1;
    } else if (calendarView === "week") {
      firstDate = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() - selected.getDay(), 12);
      cellCount = 7;
    } else {
      const firstDayOffset = new Date(year, month, 1).getDay();
      firstDate = new Date(year, month, 1 - firstDayOffset, 12);
      const monthDays = new Date(year, month + 1, 0).getDate();
      cellCount = Math.ceil((firstDayOffset + monthDays) / 7) * 7;
    }
    document.getElementById("calendarMonthLabel").textContent = calendarView === "month" ? monthLabel : calendarView === "week"
      ? `${dateText(localDate(firstDate))} – ${dateText(localDate(new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate() + 6, 12)))}`
      : new Intl.DateTimeFormat(locale(), { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(selected);
    const headerCount = calendarView === "month" ? 7 : cellCount;
    const headers = Array.from({ length: headerCount }, (_, index) => {
      const date = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate() + index, 12);
      return `<div class="calendar-weekday" role="columnheader"><span>${weekdays[date.getDay()]}</span><small>${date.toLocaleDateString(locale(), { month: "short", day: "numeric" })}</small></div>`;
    }).join("");
    grid.style.setProperty("--calendar-columns", calendarView === "day" ? 1 : 7);
    grid.classList.toggle("is-day-view", calendarView === "day");
    grid.classList.toggle("is-week-view", calendarView === "week");
    const cells = Array.from({ length: cellCount }, (_, index) => {
      const date = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate() + index, 12);
      const dayNumber = date.getDate();
      const inMonth = date.getMonth() === month;
      const dateKey = localDate(date);
      const rows = (appointmentsByDate.get(dateKey) || []).sort((a, b) => String(a.time || "").localeCompare(String(b.time || "")));
      const events = rows.slice(0, 2).map(row => {
        const state = String(row.status || "Requested").toLowerCase().replace(/[^a-z]+/g, "-");
        return `<article class="calendar-event status-${esc(state)}" title="${esc(`${timeText(row.time)} · ${row.patient || "Patient"} · ${row.status || "Pending"}`)}"><time>${esc(timeText(row.time))}</time><strong>${esc(row.patient || "Patient")}</strong><small>${esc(row.status === "Requested" ? "Pending" : row.status || "Pending")}</small></article>`;
      }).join("");
      const more = rows.length > 2 ? `<span class="calendar-more">+${rows.length - 2} more appointment${rows.length === 3 ? "" : "s"}</span>` : "";
      const dayCount = rows.length ? `<span class="calendar-day-count">${rows.length}</span>` : "";
      return `<div class="calendar-day ${inMonth || calendarView !== "month" ? "" : "is-outside"} ${dateKey === todayKey ? "is-today" : ""} ${dateKey === calendarSelectedDate ? "is-selected" : ""} ${rows.length ? "has-events" : ""}" role="gridcell" tabindex="0" data-calendar-date="${dateKey}" aria-selected="${dateKey === calendarSelectedDate}" aria-label="${esc(date.toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric", year: "numeric" }))}"><div class="calendar-day-heading"><span class="calendar-day-number">${dayNumber}</span>${dayCount}</div><div class="calendar-day-events">${events}${more}</div></div>`;
    }).join("");
    grid.innerHTML = headers + cells;
    const selectedRows = (appointmentsByDate.get(calendarSelectedDate) || []).sort((a, b) => String(a.time || "").localeCompare(String(b.time || "")));
    document.getElementById("calendarAgendaTitle").textContent = calendarSelectedDate === todayKey ? tr("todayAppointmentsTitle", "Today's appointments") : tr("selectedDay", "Selected day");
    document.getElementById("calendarAgendaDate").textContent = new Date(`${calendarSelectedDate}T12:00:00`).toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    document.getElementById("calendarAgendaCount").textContent = selectedRows.length;
    document.getElementById("calendarAgendaList").innerHTML = selectedRows.length ? selectedRows.map(row => {
      const state = normalizedStatus(row).replace(/[^a-z]+/g, "-");
      const label = row.status === "Requested" ? "Pending" : row.status || "Pending";
      return `<article class="calendar-agenda-item status-${esc(state)}"><span class="agenda-time">${esc(timeText(row.time))}</span><span class="agenda-patient"><strong>${esc(row.patient || tr("patient", "Patient"))}</strong><small>${esc(window.NabdaI18n?.medicalSpecialty(row.specialty) || row.specialty || tr("appointment", "Appointment"))}</small></span><span class="agenda-status">${esc(statusLabel(label))}</span></article>`;
    }).join("") : `<div class="calendar-agenda-empty"><span aria-hidden="true">▦</span><strong>${esc(tr("noDay", "No appointments on this day"))}</strong><small>${esc(tr("chooseDate", "Choose another date in the calendar."))}</small></div>`;
  }

  let renderedPatientDetails = new Map();
  function completedPatientAppointment(row) {
    return ["completed", "complete", "مكتمل", "مكتملة"].includes(String(row.status || "").trim().toLowerCase());
  }
  function renderPatients() {
    const query = document.getElementById("patientSearch").value.trim().toLowerCase();
    const byKey = new Map();
    ownedAppointments().filter(completedPatientAppointment).forEach(row => {
      const key = patientKey(row);
      if (!byKey.has(key)) byKey.set(key, { ...row, history: [] });
      byKey.get(key).history.push(row);
    });
    const list = [...byKey.values()].filter(person => patientDisplayName(person).toLowerCase().includes(query)).sort((a, b) => patientDisplayName(a).localeCompare(patientDisplayName(b)));
    renderedPatientDetails = new Map(list.map(person => [patientKey(person), person]));
    const count = document.getElementById("patientCount");
    count.textContent = locale().startsWith("ar") ? tr("patientsCount", `عدد المرضى: ${list.length}`, { count: list.length }) : `${list.length} patient${list.length === 1 ? "" : "s"}`;
    count.hidden = false;
    const cardTemplate = document.getElementById("doctor-patient-card-template");
    const cards = list.map(person => {
      person.history.sort((a, b) => `${b.date || ""} ${b.time || ""}`.localeCompare(`${a.date || ""} ${a.time || ""}`));
      const card = cardTemplate.content.cloneNode(true);
      const patientRow = card.querySelector(".patient-row");
      const name = patientDisplayName(person);
      patientRow.querySelector("[data-patient-avatar]").textContent = initials(name);
      patientRow.querySelector("[data-patient-name]").textContent = name;
      const toggle = patientRow.querySelector("[data-patient-details-label]");
      toggle.dataset.patient = patientKey(person);
      toggle.textContent = window.NabdaI18n?.t("buttons.viewDetails", { ns: "common" }) || tr("details", "View details");
      toggle.setAttribute("aria-haspopup", "dialog");
      return card;
    });
    document.getElementById("patientList").replaceChildren(...cards);
    document.getElementById("patientEmpty").hidden = list.length > 0;
  }
  function openPatientDetails(person) {
    const dialog = document.getElementById("patientDetailsDialog");
    if (!dialog || !person) return;
    const ordered = [...person.history].sort((a, b) => `${b.date || ""} ${b.time || ""}`.localeCompare(`${a.date || ""} ${a.time || ""}`));
    const user = data?.list("users").find(row => String(row.id || "") === String(person.userId || ""));
    dialog.querySelector("[data-patient-modal-name]").textContent = patientDisplayName(person);
    const contact = dialog.querySelector("[data-patient-modal-contact]");
    contact.replaceChildren();
    const addField = (container, label, value) => {
      if (value == null || String(value).trim() === "") return;
      const item = document.createElement("div"); item.className = "patient-details-field";
      const caption = document.createElement("small"); caption.textContent = label;
      const content = document.createElement("strong"); content.textContent = String(value);
      item.append(caption, content); container.append(item);
    };
    addField(contact, tr("phone", "Phone"), person.phone || ordered.find(row => row.phone)?.phone || user?.phone);
    addField(contact, tr("email", "Email"), person.email || ordered.find(row => row.email)?.email || user?.email);
    if (!contact.childElementCount) addField(contact, tr("contactDetails", "Contact"), tr("noContact", "Contact details not provided with booking"));
    const visits = dialog.querySelector("[data-patient-modal-visits]");
    visits.replaceChildren();
    ordered.forEach(row => {
      const visit = document.createElement("article"); visit.className = "patient-details-visit";
      const title = document.createElement("div"); title.className = "patient-details-visit__heading";
      const date = document.createElement("strong"); date.textContent = dateText(row.date);
      const status = document.createElement("span");
      const normalized = ["Requested", "Accepted", "Confirmed", "Completed", "Cancelled", "Rejected"].includes(row.status) ? row.status : "Completed";
      status.className = `status ${statusClass(normalized)}`; status.textContent = statusLabel(normalized);
      title.append(date, status); visit.append(title);
      const details = document.createElement("div"); details.className = "patient-details-visit__grid";
      addField(details, tr("time", "Time"), timeText(row.time));
      addField(details, tr("specialty", "Specialty"), window.NabdaI18n?.medicalSpecialty(row.specialty) || row.specialty);
      addField(details, tr("appointmentId", "Appointment ID"), row.id);
      addField(details, tr("clinic", "Clinic location"), row.area);
      addField(details, tr("consultation", "Consultation fee"), Number(row.consultationFee) > 0 ? `JOD ${Number(row.consultationFee).toFixed(2)}` : "");
      addField(details, tr("deposit", "Deposit"), Number(row.depositAmount) > 0 ? `JOD ${Number(row.depositAmount).toFixed(2)}` : "");
      addField(details, tr("paid", "Paid"), Number(row.depositPaid) > 0 ? `JOD ${Number(row.depositPaid).toFixed(2)}` : "");
      addField(details, tr("balance", "Remaining balance"), Number(row.remainingBalance) > 0 ? `JOD ${Number(row.remainingBalance).toFixed(2)}` : "");
      addField(details, tr("payment", "Payment status"), row.paymentStatus ? statusLabel(row.paymentStatus) : "");
      addField(details, tr("cancelReason", "Cancellation reason"), row.cancelReason);
      addField(details, tr("rejectReason", "Rejection reason"), row.rejectionReason);
      visit.append(details); visits.append(visit);
    });
    dialog.showModal();
  }
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function holidayRangeText(start, end) {
    if (start === end) return dateText(start);
    const from = new Date(`${start}T12:00:00`);
    const to = new Date(`${end}T12:00:00`);
    const fromMonth = from.toLocaleDateString(locale(), { month: "short" });
    const toMonth = to.toLocaleDateString(locale(), { month: "short" });
    const fromYear = from.getFullYear();
    const toYear = to.getFullYear();
    if (fromYear === toYear && fromMonth === toMonth) return `${fromMonth} ${from.getDate()}–${to.getDate()}, ${fromYear}`;
    if (fromYear === toYear) return `${fromMonth} ${from.getDate()}–${toMonth} ${to.getDate()}, ${fromYear}`;
    return `${dateText(start)} – ${dateText(end)}`;
  }
  function groupedHolidays(items) {
    const groups = [];
    [...(items || [])].filter(item => item?.date).sort((a, b) => a.date.localeCompare(b.date)).forEach(item => {
      const last = groups[groups.length - 1];
      if (last && last.note === (item.note || "")) {
        const nextDate = new Date(`${last.end}T12:00:00`);
        nextDate.setDate(nextDate.getDate() + 1);
        const next = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, "0")}-${String(nextDate.getDate()).padStart(2, "0")}`;
        if (next === item.date) { last.end = item.date; return; }
      }
      groups.push({ start: item.date, end: item.date, note: item.note || "" });
    });
    return groups;
  }
  function updateBreakIndicator() {
    const start = document.getElementById("breakStart").value;
    const end = document.getElementById("breakEnd").value;
    let indicator = document.getElementById("breakStatus");
    if (!indicator) {
      indicator = document.createElement("p");
      indicator.id = "breakStatus";
      indicator.className = "break-status";
      document.querySelector(".break-fields")?.append(indicator);
    }
    if (!start && !end) {
      const hasSavedBreak = savedBreak.start && savedBreak.end;
      indicator.textContent = hasSavedBreak ? tr("noBreakPreview", "Preview: no break time. Save schedule to remove the saved break.") : tr("noBreak", "No break set. Enter both times to block a break.");
      indicator.classList.toggle("is-saved", !hasSavedBreak);
      return;
    }
    if (!start || !end) {
      indicator.textContent = tr("chooseBreak", "Choose both start and end times to set the break.");
      indicator.classList.remove("is-saved");
      return;
    }
    if (start >= end) {
      indicator.textContent = tr("invalidBreak", "The break end time must be later than the start time.");
      indicator.classList.remove("is-saved");
      return;
    }
    const isSaved = start === savedBreak.start && end === savedBreak.end;
    indicator.textContent = `${isSaved ? tr("breakSaved", "Break saved") : tr("breakPreview", "Break preview")}: ${timeText(start)}–${timeText(end)}. ${isSaved ? tr("breakBlocked", "Booking slots during this time are blocked.") : tr("saveToApply", "Save schedule to apply.")}`;
    indicator.classList.toggle("is-saved", isSaved);
  }
  function renderSchedule() {
    document.getElementById("weekdays").innerHTML = days.map((day, index) => { const enabled = schedule.days.includes(index); const label = new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(new Date(2024, 0, 7 + index)); return `<label class="weekday ${enabled ? "" : "off"}"><input type="checkbox" data-day="${index}" ${enabled ? "checked" : ""}><span>${esc(label)}</span><input type="time" data-day-start="${index}" value="${esc(schedule.dayHours?.[index]?.start || schedule.start)}" ${enabled ? "" : "disabled"}><input type="time" data-day-end="${index}" value="${esc(schedule.dayHours?.[index]?.end || schedule.end)}" ${enabled ? "" : "disabled"}></label>`; }).join("");
    document.getElementById("startTime").value = schedule.start;
    document.getElementById("endTime").value = schedule.end;
    document.getElementById("duration").value = String(schedule.duration || 30);
    document.getElementById("breakStart").value = schedule.breakStart || "";
    document.getElementById("breakEnd").value = schedule.breakEnd || "";
    updateBreakIndicator();
    document.getElementById("holidayList").innerHTML = groupedHolidays(schedule.holidays).map(group => `<div class="holiday-row"><span>${esc(holidayRangeText(group.start, group.end))}<small>${esc(group.note || tr("unavailable", "Unavailable"))}</small></span><button class="remove-holiday" data-holiday-start="${esc(group.start)}" data-holiday-end="${esc(group.end)}">${esc(tr("remove", "Remove"))}</button></div>`).join("") || `<div class="empty-state">${esc(tr("noUnavailable", "No unavailable dates added."))}</div>`;
  }
  async function saveSchedule() {
    const selected = [...document.querySelectorAll("[data-day]:checked")].map(input => Number(input.dataset.day));
    if (!selected.length) return showToast("Choose at least one working day.");
    schedule.days = selected;
    schedule.start = document.getElementById("startTime").value;
    schedule.end = document.getElementById("endTime").value;
    schedule.duration = Number(document.getElementById("duration").value);
    schedule.breakStart = document.getElementById("breakStart").value;
    schedule.breakEnd = document.getElementById("breakEnd").value;
    schedule.dayHours = Object.fromEntries(selected.map(day => [day, { start: document.querySelector(`[data-day-start="${day}"]`).value, end: document.querySelector(`[data-day-end="${day}"]`).value }]));
    if (!schedule.start || !schedule.end || schedule.start >= schedule.end) return showToast("Enter valid working hours.");
    if (selected.some(day => !schedule.dayHours[day].start || !schedule.dayHours[day].end || schedule.dayHours[day].start >= schedule.dayHours[day].end)) return showToast("Each working day needs valid start and end times.");
    if ((schedule.breakStart || schedule.breakEnd) && (!schedule.breakStart || !schedule.breakEnd || schedule.breakStart >= schedule.breakEnd || schedule.breakStart < schedule.start || schedule.breakEnd > schedule.end)) return showToast("Break must fit inside working hours.");
    if (((await clinic?.saveSchedule(schedule, providerId))) || (!clinic && (() => { try { window.CarePlusPageState.values.setItem(SCHEDULE_KEY, JSON.stringify(schedule)); return true; } catch { return false; } })())) { savedBreak = { start: schedule.breakStart, end: schedule.breakEnd }; renderSchedule(); showToast("Schedule saved. Booking availability has been updated."); } else showToast("Could not save your schedule in this browser.");
  }
  function renderProfile() {
    hydrateProfileFromApplication();
    const form = document.getElementById("profileForm");
    Object.entries(profile).forEach(([key, value]) => { const input = form.elements.namedItem(key); if (input && input.type !== "file") input.value = value ?? ""; });
    const eligibleEarnings = ownedAppointments().filter(row => row.status === "Completed" && row.commissionStatus !== "Reversed" && row.refundStatus !== "Refunded");
    const commissionFor = row => row.commissionAmount != null ? Number(row.commissionAmount) : Number(row.consultationFee || 0) * Number(row.commissionRate ?? (DOCTOR_COMMISSION_RATE * 100)) / 100;
    const netEarned = eligibleEarnings.reduce((sum, row) => sum + Number(row.doctorNetEarnings != null ? row.doctorNetEarnings : Number(row.consultationFee || 0) - commissionFor(row)), 0);
    const siteCommission = eligibleEarnings.reduce((sum, row) => sum + commissionFor(row), 0);
    document.getElementById("doctorFeeGross").textContent = `JOD ${netEarned.toFixed(2)}`;
    document.getElementById("doctorFeeCommission").textContent = `JOD ${siteCommission.toFixed(2)}`;
  }
  async function saveProfile(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(new FormData(form).entries());
    values.photo = profile.photo || "";
    values.name = values.name.trim();
    values.doctorId = providerId || profile.doctorId || "";
    if (!values.name || values.name.length < 2 || (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email))) { document.getElementById("profileMessage").textContent = "Check the name and email fields and try again."; return; }
    const oldName = doctorName();
    const linkedIds = oldName.toLowerCase() !== values.name.toLowerCase() ? ownedAppointments().map(row => row.id) : [];
    try {
      const profileSaved = clinic ? (await clinic.saveProfile(values, providerId)) : (() => { window.CarePlusPageState.values.setItem(PROFILE_KEY, JSON.stringify(values)); return true; })();
      if (!profileSaved) throw new Error("Profile storage unavailable");
      const account = doctorAccount;

      profile = values;
      // When the provider renames their profile, keep existing bookings linked to that profile.

      document.getElementById("profileMessage").textContent = "Profile saved successfully.";
      paintIdentity(); renderAll(); showToast("Profile saved successfully.");
    } catch { document.getElementById("profileMessage").textContent = "Could not save changes in this browser."; }
  }
  function renderAll() {
    paintIdentity(); renderDashboard(); renderAppointments(); renderPatients();
    if (document.querySelector("#page-calendar.active")) renderCalendar();
    if (!openedRequestedAppointment && requestedAppointment && ownedAppointments().some(row => String(row.id) === requestedAppointment)) {
      openedRequestedAppointment = true;
      activeStatus = "All";
      document.getElementById("appointmentStatusFilter").value = "All";
      document.getElementById("appointmentSearch").value = "";
      navigate("appointments");
      const row = [...document.querySelectorAll("#appointmentRows [data-appointment-id]")].find(node => node.dataset.appointmentId === requestedAppointment);
      if (row) { row.tabIndex = -1; row.focus({ preventScroll: true }); row.scrollIntoView({ block: "center" }); }
    }
  }
  function showToast(message) { const node = document.getElementById("toast"); node.textContent = message; node.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => node.classList.remove("show"), 2800); }
  function navigate(page) { document.querySelectorAll(".page").forEach(node => node.classList.toggle("active", node.id === `page-${page}`)); document.querySelectorAll(".nav-link").forEach(node => node.classList.toggle("active", node.dataset.page === page)); const active = document.querySelector(`.nav-link[data-page="${page}"]`); document.getElementById("crumb").textContent = active?.textContent.trim() || "Dashboard"; document.getElementById("sidebar").classList.remove("open"); if (page === "appointments") renderAppointments(); if (page === "calendar") renderCalendar(); if (page === "patients") renderPatients(); if (page === "schedule") renderSchedule(); if (page === "profile") renderProfile(); window.scrollTo({ top: 0, behavior: "smooth" }); }

  document.querySelectorAll(".nav-link").forEach(button => button.addEventListener("click", () => navigate(button.dataset.page)));
  document.querySelectorAll("[data-go-appointments]").forEach(button => button.addEventListener("click", () => navigate("appointments")));
  document.querySelectorAll("[data-go-schedule]").forEach(button => button.addEventListener("click", () => navigate("schedule")));
  document.getElementById("menuButton").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("open"));
  document.getElementById("appointmentSearch").addEventListener("input", renderAppointments);
  let expiredAppointmentSnapshot = "";
  setInterval(() => {
    const expiredAppointments = ownedAppointments().filter(row => ["Pending", "Requested", "Pending Deposit", "Awaiting acceptance", "New", "Reviewing"].includes(String(row.status || "").trim()) && appointmentTimePassed(row)).map(row => String(row.id)).sort().join(",");
    if (expiredAppointments !== expiredAppointmentSnapshot) { expiredAppointmentSnapshot = expiredAppointments; renderAppointments(); }
    document.querySelectorAll('#appointmentRows button[data-action="Accepted"]').forEach(button => {
      const row = ownedAppointments().find(item => String(item.id) === button.dataset.id);
      const availability = row ? acceptanceAvailability(row) : { ready: false, reason: "" };
      button.disabled = !availability.ready;
      button.title = availability.reason;
    });
    document.querySelectorAll('#appointmentRows button[data-action="Rejected"], #appointmentRows button[data-action="Cancelled"]').forEach(button => {
      const row = ownedAppointments().find(item => String(item.id) === button.dataset.id);
      if (row && appointmentTimePassed(row)) {
        button.disabled = true;
        button.title = tr("scheduledServiceTimePassed", "The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled.");
      }
    });
    document.querySelectorAll('#appointmentRows button[data-action="Completed"]').forEach(button => {
      const row = ownedAppointments().find(item => String(item.id) === button.dataset.id);
      const availability = row ? completionAvailability(row) : { ready: false, reason: "" };
      button.disabled = !availability.ready;
      button.title = availability.reason;
    });
  }, 1000);
  document.getElementById("calendarPrev").addEventListener("click", () => {
    if (calendarView === "year") { calendarMonth = new Date(calendarMonth.getFullYear() - 1, calendarMonth.getMonth(), 1); calendarSelectedDate = localDate(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1, 12)); }
    else if (calendarView === "month") { calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1); calendarSelectedDate = localDate(calendarMonth); }
    else { const selected = new Date(`${calendarSelectedDate}T12:00:00`); selected.setDate(selected.getDate() - (calendarView === "week" ? 7 : 1)); calendarSelectedDate = localDate(selected); calendarMonth = new Date(selected.getFullYear(), selected.getMonth(), 1); }
    renderCalendar();
  });
  document.getElementById("calendarNext").addEventListener("click", () => {
    if (calendarView === "year") { calendarMonth = new Date(calendarMonth.getFullYear() + 1, calendarMonth.getMonth(), 1); calendarSelectedDate = localDate(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1, 12)); }
    else if (calendarView === "month") { calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1); calendarSelectedDate = localDate(calendarMonth); }
    else { const selected = new Date(`${calendarSelectedDate}T12:00:00`); selected.setDate(selected.getDate() + (calendarView === "week" ? 7 : 1)); calendarSelectedDate = localDate(selected); calendarMonth = new Date(selected.getFullYear(), selected.getMonth(), 1); }
    renderCalendar();
  });
  document.getElementById("calendarToday").addEventListener("click", () => { const now = new Date(); calendarSelectedDate = localDate(now); calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1); renderCalendar(); });
  document.querySelectorAll("[data-calendar-view]").forEach(button => button.addEventListener("click", () => {
    calendarView = button.dataset.calendarView;
    document.querySelectorAll("[data-calendar-view]").forEach(view => view.classList.toggle("is-active", view === button));
    renderCalendar();
  }));
  document.getElementById("doctorCalendar").addEventListener("click", event => {
    const cell = event.target.closest("[data-calendar-date]");
    if (!cell) return;
    calendarSelectedDate = cell.dataset.calendarDate;
    const selected = new Date(`${calendarSelectedDate}T12:00:00`);
    calendarMonth = new Date(selected.getFullYear(), selected.getMonth(), 1);
    renderCalendar();
  });
  document.getElementById("doctorCalendar").addEventListener("keydown", event => {
    const cell = event.target.closest("[data-calendar-date]");
    if (cell && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); cell.click(); }
  });
  document.getElementById("patientSearch").addEventListener("input", renderPatients);
  document.getElementById("appointmentStatusFilter").addEventListener("change", event => { activeStatus = event.target.value; renderAppointments(); });
  document.getElementById("appointmentRows").addEventListener("click", async event => {
    const button = event.target.closest("[data-action]"); if (!button) return;
    const row = ownedAppointments().find(item => String(item.id) === button.dataset.id); if (!row) return;
    const status = button.dataset.action;
    if (["Accepted", "Rejected", "Cancelled"].includes(status) && appointmentTimePassed(row)) { showToast(tr("scheduledServiceTimePassed", "The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled.")); return; }
    if (status === "Rejected") {
      pendingRejectionId = String(row.id);
      document.getElementById("appointmentRejectionPatient").textContent = `For ${row.patient || "this patient"} · ${dateText(row.date)} at ${timeText(row.time)}`;
      document.getElementById("appointmentRejectionReason").value = "";
      document.getElementById("appointmentRejectionFeedback").textContent = "";
      document.getElementById("appointmentRejectionDialog").showModal();
      document.getElementById("appointmentRejectionReason").focus();
      return;
    }
    (await updateAppointmentStatus(row, status));
  });
  async function updateAppointmentStatus(row,status,rejectionReason='') {
    if (["Accepted", "Rejected", "Cancelled"].includes(status) && appointmentTimePassed(row)) {
      showToast(tr("scheduledServiceTimePassed", "The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled."));
      return false;
    }
    if (status === "Accepted") {
      const availability = acceptanceAvailability(row);
      if (!availability.ready) { showToast(availability.reason); return false; }
    }
    if (status === "Completed") {
      const availability = completionAvailability(row);
      if (!availability.ready) { showToast(availability.reason); return false; }
    }
    const updated=await clinic.updateAppointment(row.id,{status,rejectionReason});
    if(!updated){showToast(window.CarePlusDataError||'Could not save this appointment.');return false;}
    renderAll();renderProfile();showToast('Appointment updated.');return true;
  }

  document.querySelectorAll("[data-close-rejection]").forEach(button => button.addEventListener("click", () => document.getElementById("appointmentRejectionDialog").close()));
  document.getElementById("appointmentRejectionForm").addEventListener("submit", async event => {
    event.preventDefault();
    const reasonField = document.getElementById("appointmentRejectionReason");
    const reason = reasonField.value.trim();
    const feedback = document.getElementById("appointmentRejectionFeedback");
    if (reason.length < 3) { feedback.textContent = "Please enter a reason with at least 3 characters."; reasonField.focus(); return; }
    const row = ownedAppointments().find(item => String(item.id) === pendingRejectionId);
    if (!row) { feedback.textContent = "This appointment could not be found. Refresh and try again."; return; }
    if (!(await updateAppointmentStatus(row, "Rejected", reason))) { feedback.textContent = "Could not reject this appointment. Please try again."; return; }
    document.getElementById("appointmentRejectionDialog").close();
    pendingRejectionId = "";
  });
  document.getElementById("patientList").addEventListener("click", event => {
    const button = event.target.closest("[data-patient]");
    if (!button) return;
    openPatientDetails(renderedPatientDetails.get(button.dataset.patient));
  });
  document.querySelectorAll("[data-close-patient-details]").forEach(button => button.addEventListener("click", () => document.getElementById("patientDetailsDialog").close()));
  document.getElementById("patientDetailsDialog").addEventListener("click", event => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  document.getElementById("weekdays").addEventListener("change", event => { const day = event.target.dataset.day; if (day === undefined) return; const row = event.target.closest(".weekday"); row.classList.toggle("off", !event.target.checked); row.querySelectorAll("input[type=time]").forEach(input => input.disabled = !event.target.checked); });
  document.getElementById("saveSchedule").addEventListener("click", saveSchedule);
  ["breakStart", "breakEnd"].forEach(id => document.getElementById(id).addEventListener("input", updateBreakIndicator));
  document.getElementById("holidayDate").min = today;
  document.getElementById("holidayEndDate").min = today;
  document.getElementById("holidayDate").addEventListener("change", event => {
    const endDate = document.getElementById("holidayEndDate");
    endDate.min = event.target.value || today;
    if (endDate.value && endDate.value < event.target.value) endDate.value = event.target.value;
  });
  document.getElementById("holidayForm").addEventListener("submit", async event => {
    event.preventDefault();
    const startValue = document.getElementById("holidayDate").value;
    const endValue = document.getElementById("holidayEndDate").value || startValue;
    if (!startValue) return showToast("Choose a start date.");
    if (endValue < startValue) return showToast("The end date must be the same as or later than the start date.");
    schedule.holidays ||= [];
    const existingDates = new Set((schedule.holidays || []).map(item => item.date));
    const added = [];
    const cursor = new Date(`${startValue}T12:00:00`);
    const end = new Date(`${endValue}T12:00:00`);
    while (cursor <= end) {
      const date = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
      if (!existingDates.has(date)) added.push({ date, note: document.getElementById("holidayNote").value.trim() });
      cursor.setDate(cursor.getDate() + 1);
    }
    if (!added.length) return showToast("Those unavailable dates are already listed.");
    schedule.holidays.push(...added);
    if (!(((await clinic?.saveSchedule(schedule, providerId))) || (!clinic && (() => { try { window.CarePlusPageState.values.setItem(SCHEDULE_KEY, JSON.stringify(schedule)); return true; } catch { return false; } })()))) {
      schedule.holidays = schedule.holidays.filter(item => !added.includes(item));
      return showToast("Could not save unavailable dates.");
    }
    event.currentTarget.reset();
    document.getElementById("holidayDate").min = today;
    document.getElementById("holidayEndDate").min = today;
    renderSchedule();
    showToast(added.length === 1 ? "Unavailable date added." : `${added.length} consecutive unavailable days added.`);
  });
  document.getElementById("holidayList").addEventListener("click", async event => {
    const button = event.target.closest("[data-holiday-start]");
    if (!button) return;
    const { holidayStart, holidayEnd } = button.dataset;
    schedule.holidays ||= [];
    const previousHolidays = schedule.holidays.slice();
    schedule.holidays = schedule.holidays.filter(item => item.date < holidayStart || item.date > holidayEnd);
    if (!(((await clinic?.saveSchedule(schedule, providerId))) || (!clinic && (() => { try { window.CarePlusPageState.values.setItem(SCHEDULE_KEY, JSON.stringify(schedule)); return true; } catch { return false; } })()))) {
      schedule.holidays = previousHolidays;
      return showToast("Could not update unavailable dates.");
    }
    renderSchedule();
    showToast(holidayStart === holidayEnd ? "Unavailable date removed." : "Unavailable date range removed.");
  });
  document.getElementById("profileForm").addEventListener("submit", saveProfile);
  window.CarePlusPending?.then(() => {
    profile = { ...profile, ...clinic?.getProfile(providerId) };
    hydrateProfileFromApplication();
    paintIdentity();
    renderAll();
    if (document.querySelector("#page-profile.active")) renderProfile();
  }).catch(() => {});
  clinic?.subscribe(() => { profile = clinic.getProfile(providerId); schedule = clinic.getSchedule(providerId); renderAll(); if (document.querySelector("#page-schedule.active")) renderSchedule(); if (document.querySelector("#page-profile.active")) renderProfile(); });
  window.addEventListener("nabda:languagechanged", () => {
    renderDashboard();
    renderAppointments();
    renderPatients();
    if (document.querySelector("#page-calendar.active")) renderCalendar();
    document.querySelectorAll("#weekdays .weekday > span").forEach((node, index) => {
      node.textContent = new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(new Date(2024, 0, 7 + index));
    });
    updateBreakIndicator();
    const active = document.querySelector(".nav-link.active");
    if (active) document.getElementById("crumb").textContent = active.textContent.trim();
  });
  renderAll(); renderSchedule(); renderProfile();
})();
