(() => {
  const store = window.CarePlusData;
  const settingsApi = window.CarePlusPharmacy;
  const type = document.body.dataset.providerType;
  if (!store || !settingsApi || !["doctor", "nurse"].includes(type)) return;
  const role = type === "doctor" ? "Doctor" : "Nurse";
  const collection = "users";
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const moneyRate = user => {
    const settings = settingsApi.settings();
    const id = String(user.doctorId || user.nurseId || user.id);
    const map = type === "doctor" ? settings.doctorRates : settings.careProviderRates;
    const fallback = type === "doctor" ? settings.doctorCommissionRate : settings.careCommissionRate;
    return Number(user.commissionRate ?? map?.[id] ?? fallback ?? 0);
  };
  const accountStatus = user => String(user.accountStatus || user.status || "Active");
  function needsDoctorReview(user) {
    if (type !== "doctor") return false;
    const applications = store.list("professionalApplications")
      .filter(application => String(application.userId) === String(user.id) && String(application.role).toLowerCase() === "doctor");
    if (applications.some(application => String(application.status).toLowerCase() === "approved")) return false;
    const pendingApplication = applications.some(application =>
      ["pending verification", "additional documents required"].includes(String(application.status).toLowerCase()));
    const status = String(user.verificationStatus || user.approvalStatus || "").toLowerCase();
    return pendingApplication || ["pending", "pending verification", "additional documents required"].includes(status);
  }
  const providerId = user => String(user.doctorId || user.nurseId || user.id);
  const archived = user => Boolean(user.archivedAt || user.archived === true);
  let editingId = "";
  let focusedApplication = false;
  const menuToggle = $(".menu-toggle");
  const closeMenu = () => { document.body.classList.remove("sidebar-open"); menuToggle?.setAttribute("aria-expanded", "false"); };
  menuToggle?.addEventListener("click", () => {
    const open = document.body.classList.toggle("sidebar-open");
    menuToggle.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", event => { if (document.body.classList.contains("sidebar-open") && !event.target.closest(".sidebar,.menu-toggle")) closeMenu(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") { closeMenu(); $("[data-provider-dialog]")?.close(); $("[data-details-dialog]")?.close(); $("[data-application-dialog]")?.close(); } });

  function records() { return store.list(collection).filter(user => String(user.role || "").toLowerCase() === type); }
  function appointmentCount(user) {
    return store.list("appointments").filter(row => String(row.doctorId || "") === providerId(user) || String(row.doctor || "").toLowerCase() === String(user.name || "").toLowerCase()).length;
  }
  function careRequests(user) {
    return store.list("careRequests").filter(row => String(row.assignedNurseId || row.nurseId || "") === providerId(user));
  }
  function doctorInformation(user, application) {
    const approved = application || store.list("professionalApplications")
      .filter(item => String(item.userId) === String(user.id) && String(item.role).toLowerCase() === "doctor")
      .sort((a, b) => Number(b.status === "Approved") - Number(a.status === "Approved") || String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")))[0];
    return {
      specialty: application?.specialization || user.specialty || approved?.specialization || approved?.specialty,
      // Prefer the live provider profile when present; it can be updated after
      // the original application was approved.
      experience: [user.experience, application?.experience, application?.yearsOfExperience, approved?.experience, approved?.yearsOfExperience].find(value => value != null && String(value).trim() !== "")
    };
  }
  function nurseInformation(user) {
    const application = store.list("professionalApplications")
      .filter(item => String(item.userId) === String(user.id) && String(item.role).toLowerCase() === "nurse")
      .sort((a, b) => Number(b.status === "Approved") - Number(a.status === "Approved") || String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")))[0];
    const first = (...values) => values.find(value => value != null && String(value).trim() !== "");
    return {
      qualifications: first(user.qualifications, application?.qualification, application?.qualifications),
      experience: first(user.experience, application?.experience, application?.yearsOfExperience)
    };
  }
  function specialtyCell(value) {
    return value ? '<td data-i18n-dynamic data-medical-specialty="' + esc(value) + '">' + esc(value) + '</td>' : "<td>Not recorded</td>";
  }
  function experienceCell(value) {
    if (value == null || value === "") return "<td>Not recorded</td>";
    if (!/^\d+(\.\d+)?$/.test(String(value))) return '<td data-i18n-dynamic>' + esc(value) + '</td>';
    return '<td data-i18n-ns="admin-ui" data-i18n="detail.years" data-i18n-options="' + esc(JSON.stringify({ count: Number(value) })) + '">' + esc(value) + ' years</td>';
  }
  function badge(value, kind) {
    const text = String(value || "Pending");
    let cls = "provider-badge";
    if (["active", "verified"].includes(text.toLowerCase())) cls += " is-good";
    else if (["inactive", "archived"].includes(text.toLowerCase())) cls += " is-muted";
    else if (text.toLowerCase() === "rejected") cls += " is-rejected";
    return '<span class="' + cls + '" data-kind="' + kind + '">' + esc(text) + "</span>";
  }
  function activity(user, action) {
    const list = Array.isArray(user.adminActivity) ? user.adminActivity.slice(-39) : [];
    list.push({ action, at: new Date().toISOString(), by: window.CarePlusPageState.values.getItem("careplusDemoIdentity") || "Admin" });
    return list;
  }
  function requestRejectionReason() {
    const reason = window.prompt("Enter a reason for rejecting this doctor's registration:");
    if (reason === null) return "";
    const trimmed = reason.trim();
    if (!trimmed) window.alert("A rejection reason is required.");
    return trimmed;
  }
  function render() {
    const query = $("[data-provider-search]").value.trim().toLowerCase();
    const selectedAccount = $("[data-account-filter]").value;
    const allDoctors = store.newestFirst(records()).filter(user => !archived(user));
    const total = $("[data-summary-total]");
    const active = $("[data-summary-active]");
    const pending = $("[data-summary-pending]");
    const inactive = $("[data-summary-inactive]");
    const specialties = $("[data-summary-specialties]");
    if (total) total.textContent = allDoctors.length;
    if (active) active.textContent = allDoctors.filter(user => accountStatus(user).toLowerCase() === "active").length;
    if (pending) pending.textContent = allDoctors.filter(user => String(user.verificationStatus || "Pending").toLowerCase() === "pending").length
      + store.list("professionalApplications").filter(application => application.role === "doctor" && ["Pending Verification", "Additional Documents Required"].includes(application.status)).length;
    if (inactive) inactive.textContent = allDoctors.filter(user => accountStatus(user).toLowerCase() !== "active").length;
    if (specialties) specialties.textContent = new Set(allDoctors.map(user => String(user.specialty || user.qualifications || "").trim().toLowerCase()).filter(Boolean)).size;
    const providerRows = store.newestFirst(records()).filter(user => {
      const text = [user.id, user.name, user.email, user.phone, user.specialty, user.qualifications].join(" ").toLowerCase();
      const status = archived(user) ? "Archived" : accountStatus(user);
      return text.includes(query) && (!selectedAccount || status === selectedAccount);
    });
    const applications = store.list("professionalApplications")
      .filter(application => application.role === type && ["Pending Verification", "Additional Documents Required", "Rejected"].includes(application.status))
      .sort((a, b) => String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")));
    const applicationRows = applications.map(application => ({ application, user: store.get("users", application.userId) || {} }))
      .filter(({ application, user }) => {
        const text = [application.id, application.name, application.email, application.specialization, application.qualification, application.university,
          application.licenseNumber, user.name, user.email, user.phone].join(" ").toLowerCase();
        return text.includes(query) && (!selectedAccount || application.status === selectedAccount);
      });
    const list = [...applicationRows.map(item => ({ kind: "application", ...item })), ...providerRows.map(user => ({ kind: "provider", user }))];
    $("[data-provider-empty]").hidden = list.length > 0;
    $("[data-provider-rows]").innerHTML = list.map(row => {
      if (row.kind === "application") {
        const applicantName = row.user.name || row.application.name || (type === "nurse" ? "Nurse applicant" : "Doctor applicant");
        const columns = "";
        return '<tr class="is-application-request"><td class="doctor-table-name">' + esc(applicantName) + '</td>' + columns + '<td>' + badge(row.application.status, "application") + '</td><td><button type="button" class="cp-table-details-button" data-action="application-details" data-application-id="' + esc(row.application.id) + '">View details</button></td></tr>';
      }
      const user = row.user;
      const columns = "";
      return '<tr class="' + (archived(user) ? "is-archived" : "") + '"><td class="doctor-table-name">' + esc(user.name || "Unnamed") + '</td>' + columns + '<td>' + badge(archived(user) ? "Archived" : accountStatus(user), "account") + '</td><td><button type="button" class="cp-table-details-button" data-action="details" data-id="' + esc(user.id) + '">View details</button></td></tr>';
    }).join("");
    $("[data-provider-rows]").querySelectorAll('button[data-action="details"]').forEach(button => {
      button.addEventListener("click", event => {
        event.stopPropagation();
        const user = store.get(collection, button.dataset.id);
        if (user) details(user);
      });
    });
    const requestedApplicationId = new URLSearchParams(location.search).get("applicationId");
    if (!focusedApplication && requestedApplicationId) {
      const button = [...$("[data-provider-rows]").querySelectorAll('[data-action="application-details"]')]
        .find(item => item.dataset.applicationId === requestedApplicationId);
      if (button) {
        focusedApplication = true;
        button.closest("tr")?.scrollIntoView({ behavior: "smooth", block: "center" });
        button.click();
      }
    }
  }
  function openProfessionalApplication(applicationId) {
    const application = store.get("professionalApplications", applicationId);
    if (!application || application.role !== type) return;
    const applicant = store.get("users", application.userId) || {};
    const values = type === "nurse" ? [
      ["Full name", applicant.name || application.name], ["Email", applicant.email || application.email], ["Phone", applicant.phone || application.phone],
      ["Nursing qualification", application.qualification], ["University / college", application.university], ["Graduation year", application.graduationYear],
      ["Nursing license number", application.licenseNumber], ["License expiration date", application.licenseExpiry || "Not provided"],
      ["Years of experience", application.experience || "Not provided"], ["Service areas", application.serviceAreas || "Not provided"],
      ["Application status", application.status], ["Submitted at", application.submittedAt ? new Date(application.submittedAt).toLocaleString() : "Not recorded"],
      ...(application.reviewReason ? [["Review reason", application.reviewReason]] : []),
      ["Applicant confirmation", application.confirmation ? "Confirmed" : "Not recorded"]
    ] : [
      ["Full name", applicant.name || application.name], ["Email", applicant.email || application.email], ["Phone", applicant.phone || application.phone],
      ["Medical specialization", application.specialization], ["University name", application.university], ["Graduation year", application.graduationYear],
      ["Practice license number", application.licenseNumber], ["License expiration date", application.licenseExpiry || "Not provided"],
      ["Application status", application.status], ["Submitted at", application.submittedAt ? new Date(application.submittedAt).toLocaleString() : "Not recorded"],
      ...(application.reviewReason ? [["Review reason", application.reviewReason]] : []),
      ["Applicant confirmation", application.confirmation ? "Confirmed" : "Not recorded"]
    ];
    const title = $("[data-application-title]");
    const applicantName = document.createElement("span");
    applicantName.dataset.i18nDynamic = "";
    applicantName.textContent = applicant.name || application.name || role;
    const titleSuffix = document.createElement("span");
    titleSuffix.textContent = "verification request";
    title.replaceChildren(applicantName, document.createTextNode(" — "), titleSuffix);
    const applicationStatus = $("[data-application-status]");
    applicationStatus.textContent = application.status || "Pending"; applicationStatus.hidden = false;
    const applicationGrid = $("[data-application-details-grid]"); applicationGrid.replaceChildren();
    values.filter(([name]) => name !== "Application status").forEach(([name, value]) => {
      const field = document.getElementById("provider-detail-field-template").content.firstElementChild.cloneNode(true);
      field.querySelector("dt").textContent = name;
      const content = field.querySelector("dd"); content.textContent = value == null || value === "" ? "Not provided" : value;
      if (name === "Medical specialization" && value) content.dataset.medicalSpecialty = value;
      applicationGrid.append(field);
    });
    const documentLabels = type === "nurse"
      ? { nursingDegree: "Nursing degree / diploma", practiceLicense: "Nursing practice license", proofOfIdentity: "Proof of identity", additionalCertificate: "Additional certificate" }
      : { universityDegree: "University degree", practiceLicense: "Medical practice license", specialtyCertificate: "Specialization certificate", proofOfIdentity: "Proof of identity" };
    const documentActions = $("[data-application-documents]"); documentActions.replaceChildren();
    Object.entries(documentLabels).forEach(([key, name]) => {
      const file = application.documents?.[key];
      if (file?.id) {
        const button = document.getElementById("provider-document-button-template").content.firstElementChild.cloneNode(true);
        button.dataset.applicationFile = key; button.dataset.applicationId = application.id; button.textContent = "View " + name + " | " + file.name;
        documentActions.append(button);
      } else {
        const missing = document.getElementById("provider-document-missing-template").content.firstElementChild.cloneNode(true);
        missing.textContent = name + ": not uploaded"; documentActions.append(missing);
      }
    });
    const canReview = ["Pending Verification", "Additional Documents Required"].includes(application.status);
    $("[data-application-review-actions]").querySelectorAll("[data-application-action]").forEach(button => {
      button.hidden = !canReview; button.dataset.applicationId = String(application.id);
      if (button.dataset.applicationAction === "approve") button.textContent = "Approve " + (type === "nurse" ? "nurse" : "doctor");
    });
    $("[data-application-dialog]").showModal();
  }
  function openForm(user) {
    if (!user?.id) return;
    editingId = String(user.id);
    const form = $("[data-provider-form]");
    form.reset();
    form.querySelectorAll("input, select, textarea").forEach(field => {
      if (field.name !== "status" && field.name !== "commissionRate") field.readOnly = true;
    });
    const settings = settingsApi.settings();
    const id = providerId(user);
    const rates = type === "doctor" ? settings.doctorRates : settings.careProviderRates;
    const defaultRate = type === "doctor" ? settings.doctorCommissionRate : settings.careCommissionRate;
    const values = { ...user, ...(type === "nurse" ? nurseInformation(user) : doctorInformation(user)), commissionRate: user.commissionRate ?? rates?.[id] ?? defaultRate, status: accountStatus(user), verificationStatus: user.verificationStatus || "Pending" };
    for (const [key, value] of Object.entries(values)) { const field = form.elements.namedItem(key); if (field && value != null) field.value = value; }
    $("[data-dialog-title]").textContent = "Edit " + role;
    form.querySelector("[data-form-feedback]").textContent = "";
    $("[data-provider-dialog]").showModal();
  }
  function details(user) {
    const requests = careRequests(user);
    const { specialty, experience, qualifications } = type === "doctor" ? doctorInformation(user) : nurseInformation(user);
    const experienceText = experience == null ? "Not recorded" : /^\d+(\.\d+)?$/.test(String(experience)) ? experience + " years" : String(experience);
    const fields = type === "doctor" ? [
      ["Provider ID", providerId(user)], ["Name", user.name], ["Email", user.email], ["Phone", user.phone], ["Specialty", specialty], ["Experience", experienceText], ["Appointments", appointmentCount(user)], ...(user.rejectionReason ? [["Rejection reason", user.rejectionReason]] : []), ["Nabda | نبضة commission", moneyRate(user) + "%"]
    ] : [
      ["Provider ID", providerId(user)], ["Name", user.name], ["Email", user.email], ["Phone", user.phone], ["Qualifications", qualifications], ["Experience", experienceText], ["Assigned requests", requests.length], ["Completed requests", requests.filter(row => String(row.status).toLowerCase() === "completed").length], ["Nabda | نبضة commission", moneyRate(user) + "%"]
    ];
    $("[data-details-title]").textContent = user.name || role;
    const isArchived = archived(user), isActive = accountStatus(user) === "Active";
    const status = $("[data-provider-status]"); status.textContent = isArchived ? "Archived" : accountStatus(user); status.hidden = false;
    const grid = $("[data-details-grid]"); grid.replaceChildren();
    fields.forEach(([name, value]) => {
      const field = document.getElementById("provider-detail-field-template").content.firstElementChild.cloneNode(true);
      field.querySelector("dt").textContent = name;
      const content = field.querySelector("dd"); content.textContent = value == null || value === "" ? "Not recorded" : value;
      if (name === "Specialty" && value) content.dataset.medicalSpecialty = value;
      else if (name === "Experience" && /^\d+(\.\d+)?$/.test(String(experience))) {
        content.dataset.i18nNs = "admin-ui"; content.dataset.i18n = "detail.years";
        content.dataset.i18nOptions = JSON.stringify({ count: Number(experience) });
      }
      grid.append(field);
    });
    const actions = $("[data-details-actions]");
    actions.querySelectorAll("[data-provider-action]").forEach(button => { button.hidden = true; button.dataset.id = String(user.id); });
    const show = name => { const button = actions.querySelector('[data-provider-action="' + name + '"]'); button.hidden = false; return button; };
    if (isArchived) show("restore");
    else {
      show("edit");
      if (needsDoctorReview(user)) { show("verify"); show("reject"); }
      const toggle = show("status"); toggle.classList.toggle("is-on", isActive);
      toggle.setAttribute("aria-checked", String(isActive)); toggle.setAttribute("aria-label", "Account status: " + accountStatus(user));
      toggle.querySelector("[data-provider-status-label]").textContent = isActive ? "Active" : "Inactive";
    }
    const dialog = $("[data-details-dialog]");
    if (!dialog.open) dialog.showModal();
  }
  function storeError() { return window.CarePlusDataError || "Could not update the account status."; }
  async function saveRate(id, rate) {
    return type === "doctor" ? (await settingsApi.saveSettings({ doctorId: id, doctorRate: rate })) : (await settingsApi.saveSettings({ careProviderId: id, careProviderRate: rate }));
  }
  $("[data-provider-search]").addEventListener("input", render);
  $("[data-account-filter]").addEventListener("change", render);
  document.querySelectorAll("[data-dialog-close]").forEach(button => button.addEventListener("click", () => $("[data-provider-dialog]").close()));
  $("[data-details-close]").addEventListener("click", () => $("[data-details-dialog]").close());
  $("[data-provider-form]").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!editingId || !form.reportValidity()) return;
    const feedback = form.querySelector("[data-form-feedback]");
    const status = form.elements.namedItem("status").value;
    const rate = Number(form.elements.namedItem("commissionRate").value);
    const previous = store.get(collection, editingId);
    if (!previous) { feedback.textContent = "Account not found."; return; }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      if (status !== accountStatus(previous) && !(await store.updateAccountStatus(editingId, status))) {
        feedback.textContent = storeError(); return;
      }
      const result = rate === moneyRate(previous) ? { ok: true } : await saveRate(providerId(previous), rate);
      if (!result.ok) { feedback.textContent = result.error || "Could not save the commission rate."; return; }
      $("[data-provider-dialog]").close(); render(); toast(role + " saved.");
    } finally { submit.disabled = false; }
  });
  $("[data-provider-rows]").addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    if (action === "application-details") { openProfessionalApplication(button.dataset.applicationId); return; }
    const user = store.get(collection, button.dataset.id);
    if (!user) return;
    if (action === "details") { details(user); return; }
    if (action === "edit") { openForm(user); return; }
    const rejectionReason = action === "reject" && type === "doctor" ? requestRejectionReason() : "";
    if (action === "reject" && type === "doctor" && !rejectionReason) return;
    if (action === "archive" && !window.confirm("Archive this " + role.toLowerCase() + "? You can restore the record later.")) return;
    const now = new Date().toISOString();
    let changes = {};
    if (action === "archive") changes = { archived: true, archivedAt: now, adminActivity: activity(user, "Provider archived") };
    if (action === "restore") changes = { archived: false, archivedAt: "", adminActivity: activity(user, "Provider restored") };
    if (action === "verify") changes = { verificationStatus: "Verified", verifiedAt: now, adminActivity: activity(user, "Provider verified") };
    if (action === "reject" && type === "doctor") changes = { verificationStatus: "Rejected", rejectedAt: now, rejectionReason, adminActivity: activity(user, "Provider registration rejected: " + rejectionReason) };
    if (action === "status") { const status = accountStatus(user) === "Active" ? "Inactive" : "Active"; changes = { status, accountStatus: status, adminActivity: activity(user, "Account " + status.toLowerCase()) }; }
    if ((await store.update(collection, user.id, changes))) { render(); toast("Provider record updated."); }
    else toast("Could not update provider.", true);
  });
  document.querySelectorAll("[data-application-close]").forEach(button => button.addEventListener("click", () => $("[data-application-dialog]").close()));
  $("[data-application-documents]").addEventListener("click", async event => {
    const button = event.target.closest("[data-application-file]");
    if (!button) return;
    const application = store.get("professionalApplications", button.dataset.applicationId);
    const file = application?.documents?.[button.dataset.applicationFile];
    if (!file?.id) return;
    const tab = window.open("about:blank", "_blank");
    try {
      const stored = await window.CarePlusDoctorDocuments.get(file.id);
      if (stored?.blob && tab) tab.location.href = stored.url || URL.createObjectURL(stored.blob);
      else tab?.close();
    } catch { tab?.close(); window.alert("Could not open this document."); }
  });
  $("[data-application-review-actions]").addEventListener("click", async event => {
    const button = event.target.closest("[data-application-review]");
    if (!button) return;
    const decision = button.dataset.applicationReview;
    const applicationId = button.dataset.applicationId;
    const providerLabel = type === "nurse" ? "nurse" : "doctor";
    const reason = decision === "approve" ? "" : await window.CarePlusReviewReason.ask({
      title: decision === "reject" ? "Reject application" : "Request additional documents",
      message: decision === "reject" ? "Enter a reason for rejecting this " + providerLabel + "'s registration." : "Specify which documents are missing or need clarification.",
      placeholder: decision === "reject" ? "Reason for rejection" : "List the documents or details required",
      submitLabel: decision === "reject" ? "Reject application" : "Send request"
    });
    if (decision !== "approve" && reason === null) return;
    const application = store.get("professionalApplications", applicationId);
    const review = application?.role === "nurse" ? window.CarePlusAuth.reviewNurseApplication : window.CarePlusAuth.reviewDoctorApplication;
    button.disabled = true;
    let result;
    try { result = await review(applicationId, decision, reason || ""); }
    finally { button.disabled = false; }
    if (!result?.ok) { window.alert(result?.error || 'The application review could not be completed.'); return; }
    $("[data-application-dialog]").close();
    render();
    toast(providerLabel.charAt(0).toUpperCase() + providerLabel.slice(1) + " application " + (decision === "approve" ? "approved." : decision === "reject" ? "rejected." : "updated."));
  });
  $("[data-details-actions]").addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const user = store.get(collection, button.dataset.id);
    if (!user) return;
    const action = button.dataset.action;
    if (action === "edit") {
      $("[data-details-dialog]").close();
      openForm(user);
      return;
    }
    const rejectionReason = action === "reject" && type === "doctor" ? requestRejectionReason() : "";
    if (action === "reject" && type === "doctor" && !rejectionReason) return;
    if (action === "archive" && !window.confirm("Archive this " + role.toLowerCase() + "? You can restore it later.")) return;
    const now = new Date().toISOString();
    let changes = {};
    if (action === "archive") changes = { archived: true, archivedAt: now, adminActivity: activity(user, "Provider archived") };
    if (action === "restore") changes = { archived: false, archivedAt: "", adminActivity: activity(user, "Provider restored") };
    if (action === "verify") changes = { verificationStatus: "Verified", verifiedAt: now, adminActivity: activity(user, "Provider verified") };
    if (action === "reject" && type === "doctor") changes = { verificationStatus: "Rejected", rejectedAt: now, rejectionReason, adminActivity: activity(user, "Provider registration rejected: " + rejectionReason) };
    if (action === "status") {
      const status = accountStatus(user) === "Active" ? "Inactive" : "Active";
      changes = { status, accountStatus: status, adminActivity: activity(user, "Account " + status.toLowerCase()) };
    }
    if ((await store.update(collection, user.id, changes))) {
      render();
      details(store.get(collection, user.id));
      toast("Provider record updated.");
    } else toast("Could not update provider.", true);
  });
  document.querySelectorAll("[data-provider-dialog],[data-details-dialog],[data-application-dialog]").forEach(dialog => dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); }));
  function toast(message, error = false) { const node = $("[data-provider-toast]"); node.textContent = message; node.classList.toggle("is-error", error); node.classList.add("is-visible"); setTimeout(() => node.classList.remove("is-visible"), 2800); }
  store.subscribe(render);
  window.addEventListener("storage", event => { if (event.key === "careplusCommissionSettingsV1") render(); });
  render();
})();
