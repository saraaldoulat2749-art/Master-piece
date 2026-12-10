/* Clinic UI state lasts only until the current page is reloaded or closed. */
(() => {
  const PROFILE_KEY = "careplusDoctorProfileV1";
  const SCHEDULE_KEY = "careplusDoctorScheduleV1";
  const DEFAULT_SCHEDULE = Object.freeze({
    days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", duration: 30,
    breakStart: "", breakEnd: "", holidays: []
  });
  const safeRead = (key, fallback) => {
    try { return { ...fallback, ...JSON.parse(window.CarePlusPageState.values.getItem(key) || "{}") }; }
    catch { return { ...fallback }; }
  };
  const parseTime = value => {
    const match = String(value || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!match) return -1;
    let hour = Number(match[1]);
    if (match[3]) {
      hour %= 12;
      if (match[3].toUpperCase() === "PM") hour += 12;
    }
    return hour * 60 + Number(match[2]);
  };
  const emit = type => window.dispatchEvent(new CustomEvent("careplus:clinic", { detail: { type } }));
  const scopedKey = (key, doctorId) => doctorId ? `${key}:${String(doctorId)}` : key;
  function getProfile(doctorId = "") { return safeRead(scopedKey(PROFILE_KEY, doctorId), {}); }
  async function saveProfile(profile,doctorId=profile?.doctorId||'') {
    try {await window.CarePlusApi.request('/api/doctors/me/profile',{method:'PUT',body:profile});window.CarePlusPageState.values.setItem(scopedKey(PROFILE_KEY,doctorId),JSON.stringify(profile));emit('profile');return true;} catch(error){window.CarePlusDataError=error.message;return false;}
  }
  function getSchedule(doctorId = "") { return safeRead(scopedKey(SCHEDULE_KEY, doctorId), DEFAULT_SCHEDULE); }
  async function saveSchedule(schedule,doctorId='') {
    try {const days=schedule.days.map(day=>({day,start:schedule.dayHours?.[day]?.start||schedule.start,end:schedule.dayHours?.[day]?.end||schedule.end,breakStart:schedule.breakStart,breakEnd:schedule.breakEnd}));await window.CarePlusApi.request('/api/doctors/me/schedule',{method:'PUT',body:{days,holidays:schedule.holidays||[]}});window.CarePlusPageState.values.setItem(scopedKey(SCHEDULE_KEY,doctorId),JSON.stringify(schedule));emit('schedule');return true;} catch(error){window.CarePlusDataError=error.message;return false;}
  }
  const hasDeposit=item=>item.paymentVerified===true && Number(item.depositPaid)>=Number(item.depositAmount);
  function expireUnpaidHolds() {} // Expiration is enforced by the server.
  function listAppointments() { expireUnpaidHolds(); return window.CarePlusData?.list("appointments") || []; }
  function resolveDoctor(doctorName, requestedId = "") {
    const accounts = window.CarePlusData?.list("users") || [];
    const account = accounts.find(user => String(user.role || "").toLowerCase() === "doctor"
      && String(user.accountStatus || user.status || "").toLowerCase() === "active"
      && user.archived !== true && !user.archivedAt
      && (requestedId ? String(user.doctorId || user.id) === String(requestedId) : String(user.name || "").trim().toLowerCase() === String(doctorName || "").trim().toLowerCase()));
    if (!account) return null;
    const doctorId = account.doctorId || account.id;
    if (window.CarePlusLicenses && !window.CarePlusLicenses.canProvide('doctor', doctorId)) return null;
    const scopedProfile = getProfile(doctorId);
    const sharedProfile = getProfile();
    const onlyActiveDoctor = accounts.filter(user => String(user.role || "").toLowerCase() === "doctor" && String(user.accountStatus || user.status || "").toLowerCase() === "active").length === 1;
    const savedProfile = scopedProfile.name || scopedProfile.fee ? scopedProfile : (sharedProfile.name && (onlyActiveDoctor || String(sharedProfile.name).trim().toLowerCase() === String(account.name || "").trim().toLowerCase()) ? sharedProfile : scopedProfile);
    return { account, doctorId, profile: { ...savedProfile, name: savedProfile.name || account.name, doctorId } };
  }
  function listDoctors() {
    const users = window.CarePlusData?.list("users") || [];
    return (window.CarePlusData?.newestFirst(users) || users).filter(user => String(user.role || "").toLowerCase() === "doctor"
      && String(user.accountStatus || user.status || "").toLowerCase() === "active" && user.archived !== true && !user.archivedAt
      && (!window.CarePlusLicenses || window.CarePlusLicenses.canProvide('doctor', user.doctorId || user.id)))
      .map(user => {
        const doctorId = user.doctorId || user.id;
        const scopedProfile = getProfile(doctorId);
        const sharedProfile = getProfile();
        const onlyActiveDoctor = (window.CarePlusData?.list("users") || []).filter(item => String(item.role || "").toLowerCase() === "doctor" && String(item.accountStatus || item.status || "").toLowerCase() === "active").length === 1;
        const profile = scopedProfile.name || scopedProfile.fee ? scopedProfile : (sharedProfile.name && (onlyActiveDoctor || String(sharedProfile.name).trim().toLowerCase() === String(user.name || "").trim().toLowerCase()) ? sharedProfile : scopedProfile);
        return { ...user, doctorId, profile };
      });
  }
  function isAvailable({ doctor, doctorId = "", date, time, ignoreId = "" }) {
    if (!doctor || !date) return false;
    const resolved = resolveDoctor(doctor, doctorId);
    const resolvedDoctorId = resolved?.doctorId || doctorId;
    const profile = resolved?.profile || getProfile(resolvedDoctorId);
    if (!resolved || !profile.name || String(profile.name).trim().toLowerCase() !== String(doctor).trim().toLowerCase()) return false;
    const schedule = getSchedule(resolvedDoctorId);
    const dateObject = new Date(`${date}T12:00:00`);
    if (Number.isNaN(+dateObject)) return false;
    const weekday = dateObject.getDay();
    const dayHours = schedule.dayHours?.[weekday];
    const start = parseTime(dayHours?.start || schedule.start);
    const end = parseTime(dayHours?.end || schedule.end);
    const selected = parseTime(time);
    const duration = Math.max(15, Number(schedule.duration) || 30);
    const now = new Date();
    const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    if (date < localToday || date === localToday && selected <= now.getHours() * 60 + now.getMinutes()) return false;
    if (selected < 0 || start < 0 || end <= start || selected < start || selected + duration > end) return false;
    if (!(schedule.days || []).includes(weekday)) return false;
    if ((schedule.holidays || []).some(item => item.date === date)) return false;
    if ((selected - start) % duration !== 0) return false;
    const breakStart = schedule.breakStart ? parseTime(schedule.breakStart) : -1;
    const breakEnd = schedule.breakEnd ? parseTime(schedule.breakEnd) : -1;
    if (breakStart >= 0 && breakEnd > breakStart && selected < breakEnd && selected + duration > breakStart) return false;
    const normalizedDoctor = String(doctor).trim().toLowerCase();
    const taken = listAppointments().some(item => {
      if (String(item.id) === String(ignoreId) || String(item.doctor || "").trim().toLowerCase() !== normalizedDoctor
        || item.date !== date || ["Cancelled", "Rejected"].includes(item.status) || holdExpired(item)) return false;
      const appointmentStatus = String(item.status || "").toLowerCase();
      const depositStatus = String(item.depositPaymentStatus || "").toLowerCase();
      const paymentStatus = String(item.paymentStatus || "").toLowerCase();
      const depositPaid = ["paid", "demo simulated"].includes(depositStatus)
        || paymentStatus === "paid" || paymentStatus.includes("demo simulated") || paymentStatus === "succeeded"
        || Number(item.depositAmount) > 0 && Number(item.depositPaid) >= Number(item.depositAmount);
      if (appointmentStatus === "pending deposit" && !depositPaid) return false;
      const existingStart = parseTime(item.time);
      const existingDuration = Math.max(15, Number(item.duration) || duration);
      return existingStart >= 0 && existingStart < selected + duration && existingStart + existingDuration > selected;
    });
    return !taken;
  }
  async function availableSlots({doctor,doctorId='',date}) {
    const resolved=resolveDoctor(doctor,doctorId);if(!resolved)return [];
    try {const result=await window.CarePlusApi.request('/api/appointments/availability?'+new URLSearchParams({doctorId:resolved.doctorId,date}));return result.slots;}catch(error){window.CarePlusDataError=error.message;return [];}
  }
  async function createBooking(booking) {const record=await window.CarePlusData.create('appointments',booking);return record?{ok:true,appointment:record}:{ok:false,error:window.CarePlusDataError||'Could not save the appointment.'};}
  async function updateAppointment(id,changes) {return (await window.CarePlusData.update('appointments',id,changes));}
  function subscribe(callback) {
    const unsubscribeData = window.CarePlusData?.subscribe(callback) || (() => {});
    const handler = event => { if (event.key === PROFILE_KEY || event.key === SCHEDULE_KEY || event.key?.startsWith(`${PROFILE_KEY}:`) || event.key?.startsWith(`${SCHEDULE_KEY}:`)) callback(); };
    window.addEventListener("storage", handler);
    window.addEventListener("careplus:clinic", callback);
    window.addEventListener('careplus:license-policy', callback);
    return () => { unsubscribeData(); window.removeEventListener("storage", handler); window.removeEventListener("careplus:clinic", callback); window.removeEventListener('careplus:license-policy', callback); };
  }
  window.CarePlusClinic = { getProfile, saveProfile, getSchedule, saveSchedule, listAppointments, listDoctors, resolveDoctor, isAvailable, availableSlots, createBooking, updateAppointment, subscribe, expireUnpaidHolds, hasDeposit };
  expireUnpaidHolds();
  setInterval(expireUnpaidHolds, 1000);
  window.addEventListener('focus', expireUnpaidHolds);
})();
