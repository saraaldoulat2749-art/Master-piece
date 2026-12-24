(() => {
  const data = window.CarePlusData;
  const pharmacyApi = window.CarePlusPharmacy;
  const auth = window.CarePlusAuth;
  const $ = id => document.getElementById(id);
  const form = $("profileForm");
  const loadMessage = $("profileLoadMessage");
  const toastNode = $("toast");
  let timer;
  let formDirty = false;

  if (!data || !pharmacyApi || !form) {
    if (loadMessage) loadMessage.textContent = "The pharmacy profile could not be loaded. Refresh this page and try again.";
    return;
  }

  const pharmacyId = auth?.demoPharmacyId?.();
  const safeText = value => String(value ?? "");
  const formatDate = value => {
    if (!value) return "Not available";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Not available" : new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }).format(date);
  };
  const formatMoney = value => `JOD ${Number(value || 0).toFixed(2)}`;
  const showToast = message => {
    toastNode.textContent = message;
    toastNode.classList.add("show");
    clearTimeout(timer);
    timer = setTimeout(() => toastNode.classList.remove("show"), 2800);
  };

  function render() {
    const pharmacy = pharmacyApi.get(pharmacyId);
    if (!pharmacy) {
      form.hidden = true;
      loadMessage.hidden = false;
      loadMessage.textContent = "No pharmacy record is linked to this account. Contact the Nabda | نبضة administrator to link the correct pharmacy.";
      return;
    }
    loadMessage.hidden = true;
    form.hidden = false;
    const pharmacist = auth?.demoPharmacyAccount?.();
    const application = (data.list("professionalApplications") || []).find(row =>
      String(row.userId || "") === String(pharmacist?.id || "") &&
      String(row.role || "").toLowerCase() === "pharmacy" &&
      String(row.status || "").toLowerCase() === "approved");
    const first = (...values) => values.find(value => value != null && String(value).trim() !== "") ?? "";
    const approved = $("approvedPharmacyApplicationDetails");
    approved.hidden = !application;
    if (application) {
      $("approvedPharmacyName").textContent = safeText(first(application.pharmacyName, application.name, "—"));
      $("approvedPharmacyResponsible").textContent = safeText(first(application.responsiblePharmacist, "—"));
      $("approvedPharmacyLicense").textContent = safeText(first(application.licenseNumber, "—"));
      $("approvedPharmacyAddress").textContent = safeText(first(application.address, application.city, "—"));
    }
    if (!formDirty) {
      $("profileName").value = safeText(first(pharmacy.name, application?.pharmacyName));
      $("profileResponsible").value = safeText(first(pharmacy.responsiblePharmacist, application?.responsiblePharmacist));
      $("profileLicense").value = safeText(first(pharmacy.licenseNumber, application?.licenseNumber));
      $("profilePhone").value = safeText(first(pharmacy.phone, application?.contactPhone));
      $("profileEmail").value = safeText(first(pharmacist?.email, pharmacy.email, application?.email));
      $("profileAddress").value = safeText(first(pharmacy.address, application?.address));
      $("profileArea").value = safeText(first(pharmacy.area, pharmacy.city, application?.city));
      $("profileLocation").value = safeText(first(pharmacy.location, application?.address, pharmacy.area, pharmacy.city));
      $("profileHours").value = safeText(pharmacy.openingHours || pharmacy.hours);
      $("profileDistance").value = safeText(pharmacy.distance);
      $("profileDescription").value = safeText(pharmacy.description);
      $("profileEmergency").checked = pharmacy.emergencyAvailable === true;
      $("openToggle").checked = pharmacy.open !== false;
      $("openLabel").textContent = pharmacy.open === false ? "Closed" : "Open";
    }
    $("profileHeadingName").textContent = (formDirty ? $("profileName").value : pharmacy.name) || "My Pharmacy";
    $("profileCreatedAt").textContent = formatDate(pharmacy.createdAt);
    $("profileUpdatedAt").textContent = formatDate(pharmacy.updatedAt);
    const gpsConfigured = pharmacy.latitude != null && pharmacy.longitude != null;
    $("savePharmacyLocation").textContent = gpsConfigured ? "Update pharmacy GPS location" : "Set pharmacy GPS location";
    $("pharmacyLocationStatus").textContent = gpsConfigured
      ? `Delivery point saved (${Number(pharmacy.latitude).toFixed(5)}, ${Number(pharmacy.longitude).toFixed(5)}).`
      : "No GPS delivery point is saved yet.";

    const eligibleOrders = pharmacyApi.listOrders(pharmacyId).filter(order =>
      ["Completed", "Delivered"].includes(order.status) &&
      order.saleVerified !== false && order.commissionStatus !== "Reversed" &&
      order.paymentStatus !== "Refunded" && order.refundStatus !== "Refunded"
    );
    const pharmacySales = eligibleOrders.reduce((total, order) => total + Number(order.subtotal ?? order.total ?? 0), 0);
    const carePlusCommission = eligibleOrders.reduce((total, order) => {
      const orderCommission = Number(order.customerCommissionAmount ?? order.commissionAmount ?? (Number(order.subtotal ?? order.total ?? 0) * Number(order.commissionRate || 0) / 100));
      return total + orderCommission;
    }, 0);
    const commissionRate = Number(pharmacyApi.effectiveRate?.(pharmacyId) ?? pharmacy.commissionRate ?? 0);
    $("pharmacyNetEarnings").textContent = formatMoney(pharmacySales);
    $("pharmacyCarePlusCommission").textContent = formatMoney(carePlusCommission);
    $("pharmacyCommissionRate").textContent = `${commissionRate}%`;
  }

  form.addEventListener("focusin", () => { formDirty = true; });
  form.addEventListener("input", () => { formDirty = true; });
  form.addEventListener("change", () => { formDirty = true; });

  $("openToggle").addEventListener("change", async () => {
    const open = $("openToggle").checked;
    $("openLabel").textContent = open ? "Open" : "Closed";
    if (!(await pharmacyApi.updatePharmacy(pharmacyId, { open }))) {
      $("openToggle").checked = !open;
      $("openLabel").textContent = open ? "Closed" : "Open";
      showToast("Could not update the pharmacy status.");
      return;
    }
    showToast(open ? "Pharmacy is now open to customers." : "Pharmacy is now closed to customers.");
  });

  $("savePharmacyLocation").addEventListener("click", () => {
    const status = $("pharmacyLocationStatus");
    if (!navigator.geolocation) { status.textContent = "GPS is not available in this browser."; return; }
    status.textContent = "Requesting location permission…";
    navigator.geolocation.getCurrentPosition(async position => {
      const result = await pharmacyApi.updatePharmacy(pharmacyId, {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      });
      if (!result) {
        status.textContent = window.CarePlusDataError || "Could not save the pharmacy GPS location.";
        return;
      }
      status.textContent = `Delivery point saved (${position.coords.latitude.toFixed(5)}, ${position.coords.longitude.toFixed(5)}).`;
      showToast("Pharmacy delivery location saved.");
    }, error => {
      status.textContent = error.code === 1 ? "Location permission was denied." : error.code === 3 ? "Location request timed out." : "Unable to determine the device location.";
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const message = $("profileMessage");
    message.classList.remove("error");
    message.textContent = "";
    const changes = {
      name: $("profileName").value.trim(),
      responsiblePharmacist: $("profileResponsible").value.trim(),
      licenseNumber: $("profileLicense").value.trim(),
      phone: $("profilePhone").value.trim(),
      email: $("profileEmail").value.trim(),
      address: $("profileAddress").value.trim(),
      area: $("profileArea").value.trim(),
      location: $("profileLocation").value.trim() || $("profileArea").value.trim(),
      openingHours: $("profileHours").value.trim(),
      hours: $("profileHours").value.trim(),
      distance: $("profileDistance").value.trim() || "Nearby",
      description: $("profileDescription").value.trim(),
      emergencyAvailable: $("profileEmergency").checked,
      open: $("openToggle").checked
    };
    if (!changes.name || !changes.phone || !changes.address || !changes.area || !changes.location || !changes.openingHours) {
      message.textContent = "Complete the pharmacy name, phone, address, city or area, map location, and opening hours.";
      message.classList.add("error");
      return;
    }
    if (changes.phone.replace(/\D/g, "").length < 7) {
      message.textContent = "Enter a valid pharmacy phone number.";
      message.classList.add("error");
      return;
    }
    if (!changes.email || !/^\S+@\S+\.\S+$/.test(changes.email)) {
      message.textContent = "Enter a valid sign-in email address.";
      message.classList.add("error");
      return;
    }
    const pharmacist = auth?.demoPharmacyAccount?.();
    const previousEmail = pharmacist?.email || "";
    const emailResult = await auth?.updatePharmacyLoginEmail?.(changes.email);
    if (!emailResult?.ok) {
      message.textContent = emailResult?.error || "Could not update the pharmacy sign-in email.";
      message.classList.add("error");
      return;
    }
    if (!(await pharmacyApi.updatePharmacy(pharmacyId, changes))) {
      if (previousEmail && previousEmail !== changes.email) auth?.updatePharmacyLoginEmail?.(previousEmail);
      message.textContent = "The pharmacy profile could not be saved in this browser.";
      message.classList.add("error");
      return;
    }
    message.textContent = "Pharmacy profile saved. Customer-facing details are updated.";
    formDirty = false;
    render();
    showToast("Profile changes saved.");
  });

  $("menuToggle").addEventListener("click", () => {
    const open = $("sidebar").classList.toggle("open");
    document.querySelector(".app-shell").classList.toggle("menu-open", open);
  });

  pharmacyApi.subscribe(render);
  render();
})();
