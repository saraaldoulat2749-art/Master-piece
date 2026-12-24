window.CarePlusOnReady(async () => {
  const profile = document.getElementById("profileForm");
  if (!profile) return;
  const text = (key, fallback, options = {}) => window.i18next?.t(key, {
    ns: "nurse", defaultValue: fallback, ...options
  }) || fallback;
  const panel = document.createElement("section");
  panel.className = "care-services-panel";
  panel.innerHTML = `<label class="care-services-label" data-i18n="ui.careServicesIProvide" data-i18n-ns="nurse">Care services I provide</label>
    <details class="care-services-dropdown"><summary></summary><div class="care-services-menu">
      <label class="care-services-select-all"><input type="checkbox" data-select-all><span data-i18n="ui.selectAll" data-i18n-ns="nurse">Select all</span></label>
      <div data-service-options role="group" aria-label="Care services"></div>
    </div></details>
    <p role="status"></p>`;
  profile.querySelector(".form-grid")?.append(panel);
  const summary = panel.querySelector("summary");
  const all = panel.querySelector("[data-select-all]");
  const status = panel.querySelector("[role=status]");
  let loadFailed = false;
  const updateSelection = () => {
    const choices = [...panel.querySelectorAll("[data-care-service]")];
    const selected = choices.filter(input => input.checked);
    summary.textContent = selected.length
      ? text("serviceCount", `${selected.length} services selected`, { count: selected.length })
      : text("ui.selectCareServices", "Select care services");
    all.checked = choices.length > 0 && selected.length === choices.length;
    all.indeterminate = selected.length > 0 && selected.length < choices.length;
  };
  all.addEventListener("change", () => {
    panel.querySelectorAll("[data-care-service]").forEach(input => { input.checked = all.checked; });
    updateSelection();
  });
  panel.addEventListener("change", updateSelection);
  window.addEventListener("nabda:languagechanged", updateSelection);
  try {
    const result = await window.CarePlusApi.request("/api/nurses/me/services");
    for (const service of result.services) {
      const label = document.createElement("label"), input = document.createElement("input");
      input.type = "checkbox"; input.value = service.id; input.checked = result.selectedIds.includes(service.id);
      input.dataset.careService = service.id;
      const name = document.createElement("span");
      name.dataset.serviceName = service.name;
      const updateName = () => { name.textContent = window.CarePlusNurseCareDetails?.option(service.name) || service.name; };
      updateName();
      window.addEventListener("nabda:languagechanged", updateName);
      label.append(input, name);
      panel.querySelector("[data-service-options]").append(label);
    }
  } catch (error) { status.textContent = error.message; loadFailed = true; }
  updateSelection();
  window.CarePlusValidateNurseServices = () => {
    if (loadFailed) throw new Error(text("ui.servicesLoadError", "Care services could not be loaded. Please reload and try again."));
    if (!panel.querySelector("[data-care-service]:checked")) {
      panel.querySelector("details").open = true;
      panel.scrollIntoView({ block: "center", behavior: "smooth" });
      throw new Error(text("ui.selectOneService", "Select at least one care service to appear in booking results."));
    }
  };
  window.CarePlusSaveNurseServices = async () => {
    if (loadFailed) throw new Error(text("ui.servicesLoadError", "Care services could not be loaded. Please reload and try again."));
    const ids = [...panel.querySelectorAll("[data-care-service]:checked")].map(input => Number(input.value));
    await window.CarePlusApi.request("/api/nurses/me/services", { method: "PUT", body: ids });
  };

});
