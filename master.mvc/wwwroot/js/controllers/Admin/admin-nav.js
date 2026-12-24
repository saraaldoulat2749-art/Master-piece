(() => {
  const namespace = "http://www.w3.org/2000/svg";
  const paths = {
    dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    doctors: '<path d="M12 5v14M5 12h14"/><circle cx="12" cy="12" r="9"/>',
    nurses: '<path d="M12 5v14M5 12h14"/><circle cx="12" cy="12" r="9"/>',
    appointments: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 15h3"/>',
    products: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5M12 13v8"/>',
    pharmacies: '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/><path d="M10 9h4M12 7v4"/>',
    care: '<path d="M20.8 8.6c0 5.4-8.8 11-8.8 11s-8.8-5.6-8.8-11A4.6 4.6 0 0 1 12 6.2a4.6 4.6 0 0 1 8.8 2.4Z"/><path d="M8 12h8M12 8v8"/>',
    elderlycare: '<path d="M20.8 8.6c0 5.4-8.8 11-8.8 11s-8.8-5.6-8.8-11A4.6 4.6 0 0 1 12 6.2a4.6 4.6 0 0 1 8.8 2.4Z"/><path d="M8 12h8M12 8v8"/>',
    orders: '<path d="M6 3h12a2 2 0 0 1 2 2v16l-4-2-4 2-4-2-4 2V5a2 2 0 0 1 2-2Z"/><path d="M8 8h8m-8 4h8m-8 4h4"/>',
    contactmessages: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
    medicineorders: '<path d="M6 3h12a2 2 0 0 1 2 2v16l-4-2-4 2-4-2-4 2V5a2 2 0 0 1 2-2Z"/><path d="M8 8h8m-8 4h8m-8 4h4"/>',
    commission: '<circle cx="7" cy="7" r="2"/><circle cx="17" cy="17" r="2"/><path d="m5 19 14-14"/>',
    revenue: '<path d="m12 3 9 9-9 9-9-9 9-9Z"/>',
    medicalstore: '<path d="M3 10h18M5 10V7l7-4 7 4v3M5 10v10h14V10M9 14h6M12 11v6"/>',
    aiservices: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>'
  };
  function icon(markup, className) {
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    if (className) svg.classList.add(className);
    svg.innerHTML = markup;
    return svg;
  }

  const brand = document.querySelector(".sidebar .brand");
  if (brand) {
    // Keep the Nabda logo markup supplied by the page. Replacing the children
    // here used to restore the old CarePlus wordmark after every page load.
    brand.setAttribute("aria-label", "Nabda | نبضة Admin dashboard");
  }

  const navigation = document.querySelector('.side-nav');
  if (navigation && !navigation.hasAttribute('data-admin-sidebar')) {
    // One menu definition keeps the same sections and order on every admin page.
    const sections = [
      ['/Admin/Dashboard/Index', 'dashboard', 'nav.dashboard', 'common', 'Dashboard'],
      ['/Admin/Users/Index', 'users', 'users', 'admin', 'Users'],
      ['/Admin/Doctors/Index', 'doctors', 'doctors', 'admin', 'Doctors'],
      ['/Admin/Pharmacies/Index', 'pharmacies', 'pharmacies', 'admin', 'Pharmacies'],
      ['/Admin/Nurses/Index', 'nurses', 'nurses', 'admin', 'Nurses'],
      ['/Admin/Appointments/Index', 'appointments', 'appointments', 'admin', 'Appointments'],
      ['/Admin/Orders/Index', 'medicineorders', 'nav.medicineOrders', 'common', 'Medicine Orders'],
      ['/Admin/CareRequests/Index', 'elderlycare', 'nav.elderlyCare', 'common', 'Elderly Care'],
      ['/Admin/Products/Index', 'medicalstore', 'nav.medicalStore', 'common', 'Medical Store'],
      ['/Admin/Revenue/Index', 'revenue', 'reports', 'admin', 'Revenue & reports'],
      ['/Admin/ContactMessages/Index', 'contactmessages', 'nav.contactMessages', 'common', 'Contact messages']
    ];
    const existing = new Map([...navigation.querySelectorAll('a')].map(link =>
      [new URL(link.href, location.href).pathname.toLowerCase(), link]));
    const current = location.pathname.toLowerCase();
    const links = sections.map(([route, key, translation, ns, fallback]) => {
      const href = route;
      const link = existing.get(href.toLowerCase()) || document.createElement('a');
      existing.delete(href.toLowerCase());
      link.href = href;
      const folder = href.slice(0, href.lastIndexOf('/')).toLowerCase();
      const active = current === href.toLowerCase() || current.startsWith(folder + '/');
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
      const holder = document.createElement('span');
      holder.className = 'nav-icon'; holder.setAttribute('aria-hidden', 'true');
      holder.append(icon(paths[key], 'admin-icon'));
      const label = document.createElement('span');
      label.className = 'nav-label'; label.dataset.i18n = translation; label.dataset.i18nNs = ns;
      const translated = window.NabdaI18n?.t(translation, { ns });
      label.textContent = translated && translated !== translation ? translated : fallback;
      link.replaceChildren(holder, label);
      return link;
    });
    navigation.replaceChildren(...links, ...existing.values());
  }

  const topbar = document.querySelector(".topbar");
  const mainArea = document.querySelector(".main-area");
  const menuToggle = topbar?.querySelector(".menu-toggle");
  if (menuToggle && mainArea) mainArea.prepend(menuToggle);
  topbar?.remove();
  document.querySelectorAll(".menu-toggle").forEach(button => {
    button.replaceChildren(icon('<path d="M4 6h16M4 12h16M4 18h16"/>', "admin-icon"));
  });
})();
