(() => {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  function startAt(row) {
    const date = String(row?.date || "");
    const rawTime = String(row?.time || "").trim();
    if (!datePattern.test(date)) return 0;
    const match = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*(AM|PM)?$/i.exec(rawTime);
    if (!match) return 0;
    let hour = Number(match[1]);
    if (match[3]) {
      if (hour < 1 || hour > 12) return 0;
      hour = hour % 12 + (match[3].toUpperCase() === "PM" ? 12 : 0);
    } else if (hour > 23) return 0;
    const value = Date.parse(`${date}T${String(hour).padStart(2, "0")}:${match[2]}:00+03:00`);
    return Number.isFinite(value) ? value : 0;
  }
  const hasPassed = row => {
    const scheduled = startAt(row);
    return scheduled > 0 && scheduled <= Date.now();
  };
  const isPendingStatus = status => ["pending", "requested", "pending deposit", "awaiting acceptance", "new", "reviewing"].includes(String(status || "").trim().toLowerCase());
  const displayStatus = (status, row) => isPendingStatus(status) && hasPassed(row) ? "Expired" : status;
  const message = () => document.documentElement.lang.toLowerCase().startsWith("ar")
    ? "انتهى وقت الخدمة المحدد. لم يعد بالإمكان قبول الطلب أو رفضه أو إلغاؤه."
    : "The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled.";
  window.NabdaScheduledServiceTime = Object.freeze({ startAt, hasPassed, isPendingStatus, displayStatus, message });
})();
