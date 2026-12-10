/* Empty, page-only repository. No seed data or persistent storage. */
(() => {
  const collections = ["users", "appointments", "products", "pharmacies", "careRequests", "orders", "notifications", "professionalApplications", "licenseRenewals"];
  const appRoot = new URL("../views/", document.currentScript.src);
  const id = () => globalThis.crypto?.randomUUID?.() || `cp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let data = Object.fromEntries(collections.map(name => [name, []]));
  if (window.CarePlusServerAccount) data.users.push({ ...window.CarePlusServerAccount });
  if (window.CarePlusServerAccount?.pharmacyProfile) data.pharmacies.push({ ...window.CarePlusServerAccount.pharmacyProfile });
  const write = () => {
    try {
      window.dispatchEvent(new CustomEvent("careplus:data", { detail: { data } }));
      return true;
    } catch (error) { console.error("CarePlus page update failed", error); return false; }
  };
  const safeName = value => String(value || "").trim() || "Customer";
  const roleName = value => String(value || "").toLowerCase();
  function portalUrl(path, params = {}) {
    const url = new URL(path, appRoot);
    Object.entries(params).forEach(([key, value]) => { if (value != null && value !== "") url.searchParams.set(key, String(value)); });
    return url.href;
  }
  function customerAccount(record) {
    const relatedUserIds = [record.bookingUserId, record.userId].filter(Boolean).map(String);
    return data.users.find(user => relatedUserIds.includes(String(user.id)))
      || data.users.find(user => record.email && String(user.email || "").toLowerCase() === String(record.email).toLowerCase())
      || data.users.find(user => record.phone && String(user.phone || "") === String(record.phone))
      || null;
  }
  function addNotification(recipientRole, recipientId, category, eventKey, title, message, recordType, recordId, link) {
    if (!recipientId) return;
    const duplicate = data.notifications.some(item => item.eventKey === eventKey && item.recipientRole === recipientRole && String(item.recipientId) === String(recipientId));
    if (duplicate) return;
    data.notifications.push({
      id: id(), eventKey, recipientRole, recipientId: String(recipientId), category, title, message,
      createdAt: new Date().toISOString(), readAt: "", deletedAt: "", recordType, recordId: String(recordId), link,
      actionLabel: recordType === "appointment" ? recipientRole === "doctor" ? "View Booking" : "View Appointment"
        : recordType === "order" || recordType === "storeOrder" ? "View Order"
          : recordType === "professionalApplication" ? recipientRole === "admin" ? "Review application" : "View status" : "View Request"
    });
  }
  function nurseRecipients(request) {
    const assigned = request.assignedNurseId || request.nurseId;
    if (assigned) return [String(assigned)];
    return data.users.filter(user => roleName(user.role) === "nurse" && roleName(user.accountStatus || user.status) === "active" && user.archived !== true && !user.archivedAt)
      .map(user => String(user.nurseId || user.id));
  }
  function notifyCreated(collection, record) {
    const eventTime = record.createdAt || new Date().toISOString();
    const baseKey = `${collection}:${record.id}:created:${eventTime}`;
    if (collection === "professionalApplications" && ["doctor", "nurse", "pharmacy"].includes(record.role) && record.status === "Pending Verification") {
      const roleName = record.role;
      const reviewPage = record.role === "nurse" ? "Admin/Nurses/index.html" : record.role === "pharmacy" ? "Admin/Pharmacies/index.html" : "Admin/Doctors/index.html";
      addNotification("admin", "*", "professional", `professionalApplications:${record.id}:submitted:${eventTime}`, `New ${roleName} application`,
        `${safeName(record.pharmacyName || record.name)} submitted a ${roleName} verification request.`, "professionalApplication", record.id,
        portalUrl(reviewPage, { applicationId: record.id }));
      return;
    }
    if (collection === "appointments" && record.source === "user-booking") {
      const doctor = String(record.doctor || "your practice");
      const customer = safeName(record.patient || customerAccount(record)?.name);
      addNotification("doctor", record.doctorId, "appointment", baseKey, "New appointment request",
        `${customer} · ${record.id} · ${record.specialty || "Appointment"} · ${record.date || "Date pending"} ${record.time || ""}`,
        "appointment", record.id, portalUrl("Doctor/index.html", { page: "appointments", appointmentId: record.id }));
      return;
    }
    if (collection === "orders" && record.source === "pharmacy-order") {
      const item = record.items?.[0] || {};
      addNotification("pharmacy", record.pharmacyId, "pharmacy", baseKey, "New medicine order",
        `${safeName(record.customerName || customerAccount(record)?.name)} · ${record.reference || record.id} · ${item.name || "Medicine"} × ${Number(item.quantity) || 1} · ${new Date(record.placedAt || eventTime).toLocaleString()}`,
        "order", record.id, portalUrl("Pharmacy/dashboard.html", { page: "orders", orderId: record.id }));
      return;
    }
    if (collection === "careRequests" && record.source === "user-request") {
      const customer = safeName(record.client || customerAccount(record)?.name);
      nurseRecipients(record).filter(nurseId => !window.CarePlusLicenses || window.CarePlusLicenses.canProvide('nurse', nurseId)).forEach(nurseId => addNotification("nurse", nurseId, "care", baseKey, "New elderly-care request",
        `${customer} · ${record.id} · ${record.service || "Care request"} · ${record.date || "Date pending"} ${record.time || ""}`,
        "careRequest", record.id, portalUrl("Nurse/index.html", { page: "requests", requestId: record.id })));
      return;
    }
    if (collection === "orders" && record.source === "store-checkout") {
      addNotification("customer", customerAccount(record)?.id || record.userId, "store", baseKey, "Store order placed",
        `Order ${record.reference || record.id} was received and is being reviewed.`,
        "storeOrder", record.id, portalUrl("Profile/index.html", { tab: "orders", recordId: record.id }));
    }
  }
  function notifyUpdated(collection, before, after) {
    if (!before || !after) return;
    const at = after.updatedAt || new Date().toISOString();
    if (collection === "professionalApplications" && ["doctor", "nurse", "pharmacy"].includes(after.role) && after.status === "Pending Verification"
      && (before.status !== "Pending Verification" || before.submittedAt !== after.submittedAt)) {
      const roleName = after.role;
      const reviewPage = after.role === "nurse" ? "Admin/Nurses/index.html" : after.role === "pharmacy" ? "Admin/Pharmacies/index.html" : "Admin/Doctors/index.html";
      addNotification("admin", "*", "professional", `professionalApplications:${after.id}:submitted:${at}`, `New ${roleName} application`,
        `${safeName(after.pharmacyName || after.name)} submitted a ${roleName} verification request.`, "professionalApplication", after.id,
        portalUrl(reviewPage, { applicationId: after.id }));
      return;
    }
    if (collection === "professionalApplications" && ["doctor", "nurse", "pharmacy"].includes(after.role)
      && ["Approved", "Rejected", "Additional Documents Required"].includes(after.status)
      && String(before.status || "") !== String(after.status || "")) {
      const applicant = data.users.find(user => String(user.id) === String(after.userId));
      const approved = after.status === "Approved";
      const requestedDocuments = after.status === "Additional Documents Required";
      const roleName = after.role;
      const recipientRole = approved ? roleName : "customer";
      const recipientId = approved ? String(applicant?.[roleName + "Id"] || applicant?.id || after.userId) : String(after.userId || "");
      const title = approved ? `${roleName[0].toUpperCase() + roleName.slice(1)} application approved` : requestedDocuments ? "Additional documents required" : `${roleName[0].toUpperCase() + roleName.slice(1)} application rejected`;
      const message = approved ? "Your professional account is approved. You can now access the " + roleName + " dashboard."
        : `${requestedDocuments ? "Please provide the requested documents" : "Your application was rejected"}.${after.reviewReason ? ` Reason: ${after.reviewReason}` : ""}`;
      const destination = roleName === "doctor" ? "Doctor/index.html" : roleName === "nurse" ? "Nurse/index.html" : "Pharmacy/dashboard.html";
      const statusLink = approved ? destination : roleName === "doctor" ? "DoctorVerification/index.html" : roleName === "nurse" ? "NurseVerification/index.html" : "PharmacyVerification/index.html";
      addNotification(recipientRole, recipientId, "professional", `professionalApplications:${after.id}:status:${String(after.status).toLowerCase()}:${at}`,
        title, message, "professionalApplication", after.id,
        portalUrl(statusLink));
      return;
    }
    const actor = roleName(after.lastActionByRole || after.statusHistory?.at?.(-1)?.actor || "");
    const statusChanged = String(before.status || "") !== String(after.status || "");
    const scheduleChanged = ["date", "time", "service", "schedule"].some(key => before[key] !== after[key]);
    const assignmentChanged = String(before.assignedNurseId || before.nurseId || "") !== String(after.assignedNurseId || after.nurseId || "");
    const eventKind = statusChanged ? `status-${String(after.status || "updated").toLowerCase()}` : scheduleChanged ? "details-updated" : assignmentChanged ? "assigned" : "";
    if (!eventKind) return;
    const baseKey = `${collection}:${after.id}:${eventKind}:${at}`;
    const customer = customerAccount(after);
    const customerId = customer?.id || after.bookingUserId || after.userId;
    if (collection === "appointments") {
      const customerName = safeName(after.patient || customer?.name);
      const appointmentText = `${after.id} · ${after.specialty || "Appointment"} · ${after.date || "Date pending"} ${after.time || ""}`;
      const depositReady = ["Demo Simulated", "Paid"].includes(after.depositPaymentStatus)
        || String(after.paymentStatus || "").toLowerCase().startsWith("demo")
        || String(after.paymentStatus || "").toLowerCase() === "paid"
        || Number(after.depositAmount) > 0 && Number(after.depositPaid) >= Number(after.depositAmount);
      const depositJustPaid = statusChanged && String(after.status).toLowerCase() === "requested" && depositReady;
      if ((statusChanged || scheduleChanged) && customerId) {
        const rejected = String(after.status).toLowerCase() === "rejected";
        const rejectionReason = rejected && after.rejectionReason ? ` Rejection reason: ${after.rejectionReason}` : "";
        const cancelled = String(after.status).toLowerCase() === "cancelled";
        const cancellationReason = cancelled && after.cancelReason ? ` Cancellation reason: ${after.cancelReason}` : "";
        addNotification("customer", customerId, "appointment", baseKey, rejected ? "Appointment request rejected" : cancelled ? "Appointment cancelled" : "Appointment updated",
          `Your appointment with ${after.doctor || "your doctor"} is now ${after.status || "updated"}. ${appointmentText}${rejectionReason}${cancellationReason}`,
          "appointment", after.id, portalUrl("Profile/index.html", { tab: "appointments", recordId: after.id }));
      }
      if ((statusChanged || scheduleChanged) && actor !== "doctor") {
        const title = depositJustPaid ? "Deposit received · booking ready" : String(after.status).toLowerCase() === "cancelled" ? "Appointment cancelled" : statusChanged ? `Appointment status: ${after.status || "updated"}` : "Appointment changed";
        const cancellationReason = String(after.status).toLowerCase() === "cancelled" && after.cancelReason ? ` · Patient reason: ${after.cancelReason}` : "";
        const statusText = statusChanged && !depositJustPaid ? ` · Status: ${after.status || "updated"}` : "";
        addNotification("doctor", after.doctorId, "appointment", baseKey, title,
          `${customerName} · ${appointmentText}${statusText}${cancellationReason}`,
          "appointment", after.id, portalUrl("Doctor/index.html", { page: "appointments", appointmentId: after.id }));
      }
      return;
    }
    if (collection === "orders" && after.source === "pharmacy-order" && statusChanged) {
      const lastEvent = after.statusHistory?.at?.(-1) || {};
      const status = String(after.status || "updated");
      const reason = after.rejectionReason || after.cancelReason || lastEvent.reason || "";
      const message = `${after.reference || after.id} · ${(after.items || []).map(item => `${item.name} × ${Number(item.quantity) || 1}`).join(", ") || "Medicine order"}${reason ? ` · Reason: ${reason}` : ""}`;
      const customerDidIt = actor === "customer" || lastEvent.actor === "Customer" || Boolean(after.customerCancelledAt);
      if (customerDidIt) {
        addNotification("pharmacy", after.pharmacyId, "pharmacy", baseKey, "Customer updated an order", `${safeName(after.customerName || customer?.name)} · ${status} · ${message}`,
          "order", after.id, portalUrl("Pharmacy/dashboard.html", { page: "orders", orderId: after.id }));
      } else if (customerId) {
        addNotification("customer", customerId, "pharmacy", baseKey, `Order ${status.toLowerCase()}`, message,
          "order", after.id, portalUrl("Profile/index.html", { tab: "orders" }));
      }
      return;
    }
    if (collection === "careRequests") {
      const customerName = safeName(after.client || customer?.name);
      const serviceText = `${after.id} · ${after.service || "Care request"} · ${after.date || "Date pending"} ${after.time || ""}`;
      if ((statusChanged || scheduleChanged) && ["nurse", "admin", "administrator"].includes(actor) && customerId) {
        const reason = after.rejectionReason ? ` · Reason: ${after.rejectionReason}` : "";
        addNotification("customer", customerId, "care", baseKey, `Care request ${String(after.status || "updated").toLowerCase()}`,
          `${serviceText}${reason}`, "careRequest", after.id, portalUrl("Profile/index.html", { tab: "care", recordId: after.id }));
      } else if ((statusChanged || scheduleChanged) && !assignmentChanged && ["customer", ""].includes(actor)) {
        nurseRecipients(after).forEach(nurseId => addNotification("nurse", nurseId, "care", baseKey,
          String(after.status).toLowerCase() === "cancelled" ? "Care request cancelled" : "Care request updated",
          `${customerName} · ${serviceText}`, "careRequest", after.id,
          portalUrl("Nurse/index.html", { page: "requests", requestId: after.id })));
      }
      const assignedNurseId = after.assignedNurseId || after.nurseId;
      if (assignedNurseId && assignmentChanged && actor !== "nurse") {
        addNotification("nurse", assignedNurseId, "care", `${baseKey}:assigned`, "Care request assigned to you", `${customerName} · ${serviceText}`,
          "careRequest", after.id, portalUrl("Nurse/index.html", { page: "requests", requestId: after.id }));
      }
      return;
    }
    if (collection === "orders" && after.source === "store-checkout" && statusChanged && customerId) {
      const status = String(after.status || "updated");
      const reason = after.rejectionReason || after.cancelReason;
      addNotification("customer", customerId, "store", baseKey, `Store order ${status.toLowerCase()}`,
        `Order ${after.reference || after.id} is now ${status}.${reason ? ` Reason: ${reason}` : ""}`,
        "storeOrder", after.id, portalUrl("Profile/index.html", { tab: "orders", recordId: after.id }));
    }
  }
  const api = {
    mode: "page-only",
    newestFirst(rows) {
      const timestamp = row => {
        const value = Date.parse(row.createdAt || row.placedAt || row.addedAt || "");
        return Number.isFinite(value) ? value : 0;
      };
      return rows.map((row, index) => ({ row, index }))
        .sort((a, b) => timestamp(b.row) - timestamp(a.row) || b.index - a.index)
        .map(item => item.row);
    },
    list(name) { return (data[name] || []).map(item => ({ ...item })); },
    get(name, recordId) { const item = (data[name] || []).find(row => String(row.id) === String(recordId)); return item ? { ...item } : null; },
    create(name, row) {
      if (!collections.includes(name)) return null;
      const licenses = window.CarePlusLicenses;
      if (licenses && name === 'appointments' && row.doctorId && !licenses.canProvide('doctor', row.doctorId)) return null;
      if (licenses && name === 'careRequests' && (row.assignedNurseId || row.nurseId) && !licenses.canProvide('nurse', row.assignedNurseId || row.nurseId)) return null;
      if (window.CarePlusNurseAvailability && name === 'careRequests' && (row.assignedNurseId || row.nurseId)
        && !window.CarePlusNurseAvailability.check(row.assignedNurseId || row.nurseId, row).ok) return null;
      if (licenses && name === 'orders' && row.source === 'pharmacy-order' && !row.demo && !licenses.canProvide('pharmacy', row.pharmacyId)) return null;
      const record = { id: row.id ?? id(), createdAt: new Date().toISOString(), ...row };
      const notificationsBefore = data.notifications.slice();
      data[name].push(record);
      if (name !== "notifications") notifyCreated(name, record);
      if (write()) return { ...record };
      data[name].splice(data[name].indexOf(record), 1);
      data.notifications = notificationsBefore;
      return null;
    },
    reviewLicenseRenewal(recordId, changes, approvedLicense) {
      if (!window.CarePlusAuth?.hasDemoAdminSession()) return null;
      const renewal = data.licenseRenewals.find(item => String(item.id) === String(recordId));
      const user = renewal && data.users.find(item => String(item.id) === String(renewal.userId));
      if (!renewal || !user || renewal.status !== 'Pending' || !['Approved', 'Rejected'].includes(changes.status)) return null;
      const previousRenewal = { ...renewal };
      const previousUser = { ...user };
      Object.assign(renewal, changes, { updatedAt: new Date().toISOString() });
      if (changes.status === 'Approved') {
        if (!approvedLicense) { Object.assign(renewal, previousRenewal); return null; }
        user.professionalLicense = approvedLicense;
      }
      if (write()) return { ...renewal };
      Object.keys(renewal).forEach(key => { delete renewal[key]; }); Object.assign(renewal, previousRenewal);
      Object.keys(user).forEach(key => { delete user[key]; }); Object.assign(user, previousUser);
      return null;
    },
    update(name, recordId, changes) {
      const row = (data[name] || []).find(item => String(item.id) === String(recordId));
      if (!row) return null;
      const before = { ...row };
      const licenses = window.CarePlusLicenses;
      const accepting = ['accepted', 'confirmed'].includes(String(changes.status || '').toLowerCase()) && changes.status !== row.status;
      if (licenses && accepting && name === 'appointments' && row.doctorId && !licenses.canProvide('doctor', row.doctorId)) return null;
      if (licenses && accepting && name === 'careRequests' && !licenses.canProvide('nurse', changes.assignedNurseId || changes.nurseId || row.assignedNurseId || row.nurseId)) return null;
      if (window.CarePlusNurseAvailability && name === 'careRequests' && (accepting || ['date', 'time', 'duration', 'schedule', 'assignedNurseId', 'nurseId'].some(key => Object.hasOwn(changes, key) && changes[key] !== row[key]))) {
        const next = { ...row, ...changes };
        const assigned = next.assignedNurseId || next.nurseId;
        if (assigned && !['Cancelled', 'Rejected', 'Completed', 'Closed'].includes(next.status)
          && !window.CarePlusNurseAvailability.check(assigned, next, { ignoreId: row.id }).ok) return null;
      }
      if (licenses && accepting && name === 'orders' && row.source === 'pharmacy-order' && !licenses.canProvide('pharmacy', row.pharmacyId)) return null;
      const notificationsBefore = data.notifications.slice();
      Object.assign(row, changes, { updatedAt: new Date().toISOString() });
      if (name !== "notifications") notifyUpdated(name, before, row);
      if (write()) return { ...row };
      Object.keys(row).forEach(key => { delete row[key]; }); Object.assign(row, before);
      data.notifications = notificationsBefore;
      return null;
    },
    remove(name, recordId) { const rows = data[name] || []; const index = rows.findIndex(item => String(item.id) === String(recordId)); if (index < 0) return false; const [removed] = rows.splice(index, 1); if (write()) return true; rows.splice(index, 0, removed); return false; },
    upsertDemoUser(identity) {
      const value = String(identity || "").trim().toLowerCase();
      return api.list("users").find(user => String(user.email || "").toLowerCase() === value || user.phone === value) || null;
    },
    subscribe(callback) {
      const handler = () => callback();
      window.addEventListener("careplus:data", handler);
      return () => window.removeEventListener("careplus:data", handler);
    }
  };
  let applicationNotificationsAdded = false;
  let notificationLinksMigrated = false;
  data.notifications.forEach(notification => {
    if (notification.recordType !== "professionalApplication" || !String(notification.link || "").includes("Admin/Doctors/applications.html")) return;
    const application = data.professionalApplications.find(item => String(item.id) === String(notification.recordId));
    if (!application) return;
    const reviewPage = application.role === "nurse" ? "Admin/Nurses/index.html" : application.role === "pharmacy" ? "Admin/Pharmacies/index.html" : "Admin/Doctors/index.html";
    notification.link = portalUrl(reviewPage, { applicationId: application.id });
    notificationLinksMigrated = true;
  });
  data.professionalApplications.filter(application => ["doctor", "nurse", "pharmacy"].includes(application.role) && ["Pending Verification", "Additional Documents Required"].includes(application.status)).forEach(application => {
    const alreadyNotified = data.notifications.some(item => item.recipientRole === "admin" && item.category === "professional"
      && item.recordType === "professionalApplication" && String(item.recordId) === String(application.id));
    if (alreadyNotified) return;
    const user = data.users.find(item => String(item.id) === String(application.userId));
    const roleName = application.role;
    const reviewPage = application.role === "nurse" ? "Admin/Nurses/index.html" : application.role === "pharmacy" ? "Admin/Pharmacies/index.html" : "Admin/Doctors/index.html";
    const at = application.submittedAt || application.updatedAt || application.createdAt || new Date().toISOString();
    addNotification("admin", "*", "professional", `professionalApplications:${application.id}:submitted:backfill:${at}`, `New ${roleName} application`,
      `${safeName(application.pharmacyName || user?.name || application.name)} submitted a ${roleName} verification request.`, "professionalApplication", application.id,
      portalUrl(reviewPage, { applicationId: application.id }));
    applicationNotificationsAdded = true;
  });
  if (applicationNotificationsAdded || notificationLinksMigrated) write();
  window.CarePlusData = api;
})();
