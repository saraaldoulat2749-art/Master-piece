(() => {
  const root = document.documentElement;
  const key = "nabda-theme";
  const icons = {
    dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z"/></svg>',
    light: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg>'
  };
  const isArabic = () => root.lang.toLowerCase().startsWith("ar");
  function refreshButtons() {
    const dark = root.dataset.theme === "dark";
    const label = isArabic() ? (dark ? "التبديل للوضع الفاتح" : "التبديل للوضع الداكن")
      : (dark ? "Switch to light mode" : "Switch to dark mode");
    document.querySelectorAll("[data-theme-toggle]").forEach(button => {
      const signature = (dark ? "light" : "dark") + (isArabic() ? "-ar" : "-en");
      if (button.dataset.themeSignature === signature) return;
      button.dataset.themeSignature = signature;
      button.innerHTML = icons[dark ? "light" : "dark"];
      if (button.classList.contains("nabda-dashboard-theme")) {
        const text = document.createElement("span");
        text.textContent = isArabic() ? (dark ? "الوضع الفاتح" : "الوضع الداكن") : (dark ? "Light mode" : "Dark mode");
        button.append(text);
      }
      button.setAttribute("aria-label", label);
      button.title = label;
    });
  }
  function mount() {
    document.querySelectorAll(".nabda-dashboard-theme, .nabda-dashboard-navbar").forEach(node => node.remove());
    document.querySelectorAll("[data-theme-toggle]").forEach(button => {
      if (!button.closest(".careplus-navbar")) button.remove();
    });
    refreshButtons();
  }
  function apply(theme, save) {
    root.dataset.theme = theme;
    root.style.backgroundColor = theme === "dark" ? "#0B1924" : "";
    if (save) { try { localStorage.setItem(key, theme); } catch {} }
    refreshButtons();
  }
  document.addEventListener("click", event => {
    if (event.target.closest("[data-theme-toggle]"))
      apply(root.dataset.theme === "dark" ? "light" : "dark", true);
  });
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply(event.newValue === "dark" ? "dark" : "light", false);
  });
  mount();
  new MutationObserver(records => {
    const selector = "[data-theme-toggle], .careplus-navbar, .admin-layout, .admin-shell, .sidebar";
    if (records.some(record => [...record.addedNodes].some(node =>
      node instanceof Element && (node.matches(selector) || node.querySelector(selector))))) mount();
  }).observe(document.body, {childList:true, subtree:true});
  new MutationObserver(refreshButtons).observe(root, {attributes:true, attributeFilter:["lang"]});
})();

/* Keep navigation readable over content while allowing the page to show through. */
(() => {
  const update = () => document.documentElement.classList.toggle("nabda-page-scrolled", window.scrollY > 24);
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("pageshow", update);
  update();
})();
