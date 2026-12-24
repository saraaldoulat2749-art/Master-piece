/* Shared rendering for the request and assigned-visit dialogs. */
window.CarePlusNurseCareDetails = (() => {
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
  const present = value => value != null && String(value).trim() !== "";
  const label = value => {
    const language = document.documentElement.lang === "ar" ? "ar" : "en";
    return window.i18next?.getResourceBundle(language, "nurse")?.requestLabels?.[value] || value;
  };
  // Only translate values supplied by the form's fixed options. Free text stays as entered.
  const option = value => {
    const aliases = { oneway: "One way", roundtrip: "Round trip" };
    const known = new Set(["Home care", "Hospital companion", "Home Nursing Visit", "Companion Care Visit",
      "One-time visit", "Recurring daily", "Recurring weekly", "Daytime", "Overnight",
      "Elderly person's home", "Another address", "Hospital", "Medical clinic", "Medical center",
      "Yes", "No", "Companionship and conversation", "Assistance with daily activities",
      "Walking and mobility help", "Meal preparation", "Medication reminders according to existing instructions",
      "Daytime companionship", "Overnight companionship", "Post-hospital non-medical assistance",
      "Specialized support from an appropriately qualified caregiver", "Emotional support from the caregiver", "Intravenous treatments",
      "Monitor blood glucose, blood pressure, and oxygen saturation"]);
    return aliases[value] ? label(aliases[value]) : known.has(value) ? label(value) : value;
  };
  function read(request) {
    let details = request.requestDetails;
    if (typeof details === "string") {
      try { details = JSON.parse(details); } catch { details = null; }
    }
    return details && typeof details === "object" && !Array.isArray(details) ? details : {};
  }
  function render(request, format, assigned = false) {
    const details = read(request);
    const field = (key, ...fallback) => [details[key], request[key], ...fallback].find(present) || "";
    const companion = /hospital\s*companion|companion\s*care\s*visit/i.test(String(request.service || ""));
    const root = document.createElement("div");
    root.className = "nurse-care-details";
    root.dataset.i18nDynamic = "true";
    root.dataset.status = format.status(request);
    const sectionTemplate = document.getElementById("nb-nurse-section-template");
    const taskTemplate = document.getElementById("nb-nurse-task-template");
    const taskCheckboxTemplate = document.getElementById("nb-nurse-task-checkbox-template");
    const fieldTemplate = document.getElementById("nb-detail-field-template");
    function section(title, rows) {
      const items = rows.filter(([, value]) => present(value));
      if (!items.length) return;
      const block = sectionTemplate.content.firstElementChild.cloneNode(true);
      block.querySelector("h3").textContent = label(title);
      const grid = block.querySelector("dl");
      items.forEach(([key, value]) => {
        const item = fieldTemplate.content.firstElementChild.cloneNode(true);
        item.querySelector("dt").textContent = label(key);
        const content = item.querySelector("dd");
        content.dir = "auto";
        content.textContent = Array.isArray(value) ? value.join(", ") : String(value);
        grid.append(item);
      });
      root.append(block);
    }
    section("Visit details", [
      ["Care recipient", request.elderlyName], ["Service", option(request.service)],
      ["Requested date", request.date && format.date(request.date)],
      ["Preferred time", request.time && format.time(request.time)],
      ["Duration", request.duration && format.duration(request.duration)],
      ["Schedule", companion ? "" : option(field("schedule"))],
      ["Preferred shift", companion ? "" : option(field("shift"))]
    ]);
    section("Location and trip", [
      ["City / area", [field("city"), field("area")].filter(present).join(" · ")],
      [companion ? "Pickup location" : "Home address", companion ? field("pickupAddress", request.address) : request.address],
      ["Pickup type", companion ? option(field("pickupType")) : ""],
      ["Destination", companion ? field("destination") : ""],
      ["Destination type", companion ? option(field("destinationType")) : ""],
      ["Trip arrangement", companion ? option(field("tripOption", details.schedule, request.schedule)) : ""],
      ["Wait at appointment", companion ? option(field("waitAppointment")) : ""],
      ["Accompany inside facility", companion ? option(field("insideFacility")) : ""]
    ]);
    section("Contact details", [
      ["Family contact", field("contactName", request.client)],
      ["Contact phone", field("contactPhone", request.phone)],
      ["Email address", field("contactEmail", request.email)]
    ]);
    const tasks = Array.isArray(details.tasks) ? details.tasks : Array.isArray(request.tasks) ? request.tasks : [];
    if (tasks.length) {
      const completed = new Set(Array.isArray(request.completedTasks) ? request.completedTasks : []);
      const block = document.getElementById("nb-nurse-tasks-template").content.firstElementChild.cloneNode(true);
      block.querySelector("h3").textContent = label("Requested support tasks");
      const list = block.querySelector("ul");
      tasks.filter(present).forEach(task => {
        const item = assigned ? taskCheckboxTemplate.content.firstElementChild.cloneNode(true) : taskTemplate.content.firstElementChild.cloneNode(true);
        if (assigned) {
          const input = item.querySelector("input"); input.dataset.careTask = task; input.checked = completed.has(task);
          item.querySelector("span").textContent = option(task);
        } else item.textContent = option(task);
        list.append(item);
      });
      root.append(block);
    }
    section("Additional family information", [["Additional instructions", field("notes")]]);
    if (request.rejectionReason || request.cancelReason) section("Request notes", [
      ["Rejection reason", request.rejectionReason], ["Cancellation reason", request.cancelReason]
    ]);
    return root;
  }
  return { render, read, label, option };
})();
