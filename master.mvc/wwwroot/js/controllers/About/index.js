(() => {
  const container = document.getElementById("nav-container");
  if (!container) return;

  window.CarePlusPending = fetch("/Nav/Index?v=navbar-account-tools-1")
    .then(response => {
      if (!response.ok) throw new Error("Navigation could not be loaded.");
      return response.text();
    })
    .then(markup => {
      const navbar = new DOMParser().parseFromString(markup, "text/html").querySelector(".careplus-navbar");
      if (!navbar) throw new Error("Navigation could not be loaded.");
      navbar.querySelectorAll(".careplus-navbar__links a").forEach(link => {
        const active = link.getAttribute("href") === "/About/Index";
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "page");
      });
      container.replaceChildren(document.importNode(navbar, true));
    })
    .catch(error => console.error(error));
})();
