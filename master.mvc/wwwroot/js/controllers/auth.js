
(function () {
  // Authentication endpoints are not connected. No browser-persisted sessions.
  const KEY = "careplusDemoSession";
  const USER_KEY = "careplusDemoIdentity";
  const CREDENTIALS_KEY = "careplusDemoCredentialsV1";
  const ACCOUNT_ID_KEY = "careplusDemoAccountIdV1";
  const SESSION_VERSION_KEY = "careplusDemoSessionVersionV1";
  const DATABASE_SESSION_KEY = "careplusDatabaseSession";
  const root = new URL("../", document.currentScript.src);
  const home = new URL("/Home/Master", root).href;
  const login = new URL("/Auth/Login", root).href;
  const profile = new URL("/Patient/Profile/Index", root).href;
  function isValidEmail(value) {
    const email = String(value || "").trim();
    return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  }
  function isValidPassword(value) { return typeof value === "string" && value.length >= 8 && value.length <= 128; }
  function isValidJordanianPhone(value) { return /^07\d{8}$/.test(String(value || "").trim()); }
  function configurePhoneInputs() {
    document.querySelectorAll('input[type="tel"]').forEach(input => {
      input.inputMode = "numeric";
      input.maxLength = 10;
      input.pattern = "07[0-9]{8}";
      input.title = commonText("accountErrors.phoneFormat", "");
      const digits = input.value.replace(/\D/g, "");
      if (digits.length === 12 && digits.startsWith("9627")) input.value = `0${digits.slice(-9)}`;
    });
  }
  document.addEventListener("submit", event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.noValidate) return;
    const invalid = [...form.querySelectorAll('input[type="tel"]')].find(input => {
      const value = input.value.trim();
      const valid = !value && !input.required || isValidJordanianPhone(value);
      input.setCustomValidity(valid ? "" : commonText("accountErrors.phoneFormat", ""));
      return !valid;
    });
    if (invalid) {
      event.preventDefault();
      event.stopImmediatePropagation();
      invalid.reportValidity();
      invalid.focus();
    }
  }, true);
  document.addEventListener("input", event => {
    if (event.target instanceof HTMLInputElement && event.target.type === "tel") event.target.setCustomValidity("");
  }, true);
  function loginUrl(returnTo = window.location.href) {
    const destination = new URL(login);
    const target = new URL(returnTo, window.location.href);
    if (target.origin === window.location.origin) destination.searchParams.set("returnTo", target.href);
    return destination.href;
  }

  function findAccount(identity) {
    const email = String(identity || "").trim().toLowerCase();
    return window.CarePlusData?.list("users").find(user => String(user.email || "").trim().toLowerCase() === email) || null;
  }
  function accountRole(account) { return String(account?.role || "Customer").trim().toLowerCase(); }
  const commonText = (key, fallback) => window.NabdaI18n?.t(key, { ns: "common" }) || fallback;
  function accountState(account) {
    if (account?.archived === true || account?.archivedAt) return "archived";
    const role = accountRole(account);
    if (["doctor", "pharmacy", "nurse"].includes(role)) {
      const state = String(account.accountStatus || account.status || "Pending").toLowerCase();
      return state === "active" && String(account.approvalStatus || "Approved").toLowerCase() === "approved" ? "active" : state;
    }
    return String(account?.status || "Active").toLowerCase();
  }
  let serverAccount = null, identityLoaded = false;
  function currentAccount() { return serverAccount; }
  window.CarePlusAuthReady = window.CarePlusApi.request('/api/auth/me').then(result => {
    serverAccount = result.account; identityLoaded = true;
    window.CarePlusServerAccount = serverAccount;
    if (serverAccount) {
      window.CarePlusPageState?.session.setItem(USER_KEY, serverAccount.email);
      window.CarePlusPageState?.session.setItem(ACCOUNT_ID_KEY, String(serverAccount.userId));
    }
    guardProtectedPage(); paintNavigation();
  }).catch(() => {
    serverAccount = null; identityLoaded = true;
    window.CarePlusServerAccount = null;
    guardProtectedPage(); paintNavigation();
    return null;
  });
  // Keep the public promise name for existing pages; careplus-data.js may
  // later assign its own bootstrap promise to CarePlusPending.
  window.CarePlusPending = window.CarePlusAuthReady;
  function databaseSession() { return serverAccount; }
  function hasDemoSession() { return Boolean(serverAccount); }
  function hasDemoCustomerSession() { return serverAccount?.role === 'user'; }
  function hasDemoAdminSession() { return serverAccount?.role === 'admin'; }
  function hasDemoPharmacySession() { return serverAccount?.role === 'pharmacy'; }
  function demoPharmacyId() {
    return hasDemoPharmacySession() ? String(currentAccount().pharmacyId) : null;
  }
  function demoPharmacyAccount() {
    return hasDemoPharmacySession() ? currentAccount() : null;
  }

  function hasDemoDoctorSession() { return serverAccount?.role === 'doctor'; }
  function demoDoctorAccount() { return hasDemoDoctorSession() ? currentAccount() : null; }
  function hasDemoNurseSession() { return serverAccount?.role === 'nurse'; }
  function demoNurseAccount() { return hasDemoNurseSession() ? currentAccount() : null; }
  async function endDemoSession() {
    await window.CarePlusApi.request('/api/auth/logout', {method:'POST',body:{}});
    window.CarePlusApi.invalidateToken();
    serverAccount = null; window.CarePlusServerAccount = null;
    for (const key of [KEY,USER_KEY,ACCOUNT_ID_KEY,SESSION_VERSION_KEY,DATABASE_SESSION_KEY]) {
      window.CarePlusPageState?.session.removeItem(key); window.CarePlusPageState?.values.removeItem(key);
    }
  }
  async function registerCustomer(details) {
    try { return await window.CarePlusApi.request('/api/auth/register',{method:'POST',body:details}); }
    catch(error) { return {ok:false,error:error.message,errors:error.errors}; }
  }
  async function renewOnboarding(email, password, role) {
    try {
      const result = await window.CarePlusApi.request('/api/professional-verification/onboarding/renew', { method: 'POST', body: { email, password, role } });
      if (result.onboardingToken) window.sessionStorage.setItem('careplusOnboardingToken', result.onboardingToken);
      return result;
    } catch (error) { return { ok: false, error: error.message }; }
  }
  async function loginCustomer(email, password) {
    try {
      const result = await window.CarePlusApi.request('/api/auth/login',{method:'POST',signal:globalThis.AbortSignal?.timeout?.(20000),body:{email,password,rememberMe:document.querySelector('#login-form input[type="checkbox"]')?.checked ?? false}});
      window.CarePlusApi.invalidateToken();
      // The destination page loads the full profile after navigation.
      serverAccount = { userId: result.userId, name: result.name, email: result.email, phone: result.phone, role: result.role };
      window.CarePlusServerAccount = serverAccount;
      return result;
    } catch(error) { return {ok:false,error:error.message,errors:error.errors}; }
  }
  async function submitApplication(role,application,draft) {
    try {const onboardingToken=window.sessionStorage.getItem('careplusOnboardingToken');const saved=await window.CarePlusApi.request('/api/professional-verification/'+role,{method:'POST',body:{...application,draft},headers:onboardingToken?{'X-Onboarding-Token':onboardingToken}:undefined});await window.CarePlusData.refresh();return {ok:true,application:window.CarePlusData.get('professionalApplications',saved.applicationId)};}catch(error){return {ok:false,error:error.message};}
  }
  const submitDoctorApplication=async (data,draft=false)=>(await submitApplication('doctor',data,draft));
  const submitNurseApplication=async (data,draft=false)=>(await submitApplication('nurse',data,draft));
  const submitPharmacyApplication=async (data,draft=false)=>(await submitApplication('pharmacy',data,draft));
  async function reviewApplication(id,decision,reason='') {
    try {await window.CarePlusApi.request('/api/professional-verification/'+encodeURIComponent(id)+'/review',{method:'POST',body:{decision,reason}});await window.CarePlusData.refresh();return {ok:true};}catch(error){return {ok:false,error:error.message};}
  }
  const reviewDoctorApplication=reviewApplication,reviewNurseApplication=reviewApplication,reviewPharmacyApplication=reviewApplication;
  function paintNavigation() {
    if (!identityLoaded) return;
    configurePhoneInputs();
    document.querySelectorAll("[data-menu-account-name]").forEach(node => {
      const value = serverAccount?.name || "";
      if (node.textContent !== value) node.textContent = value;
    });
    document.querySelectorAll("[data-menu-trigger-name]").forEach(node => {
      const value = serverAccount?.name || "";
      if (node.textContent !== value) node.textContent = value;
    });
    document.querySelectorAll("[data-menu-account-email]").forEach(node => {
      const value = serverAccount?.email || "";
      if (node.textContent !== value) node.textContent = value;
    });
    document.querySelectorAll("[data-profile-link]").forEach(link => { link.href = profile; });
    const customer = hasDemoCustomerSession();
    const admin = hasDemoAdminSession();
    const pharmacy = hasDemoPharmacySession();
    const doctor = hasDemoDoctorSession();
    const nurse = hasDemoNurseSession();
    const loggedIn = customer || admin || pharmacy || doctor || nurse;
    const notificationWidgets = [...document.querySelectorAll("#careplus-notification-widget")];
    if (loggedIn) {
      const navbarSlot = customer ? document.querySelector(".careplus-navbar #careplus-notification-widget.cpn-navbar-slot") : null;
      const mountedCustomerWidget = customer ? notificationWidgets.find(node => node !== navbarSlot && node.dataset.mounted === "true" && node.classList.contains("cpn-floating-slot")) : null;
      let notificationWidget = mountedCustomerWidget || navbarSlot || notificationWidgets[0];
      if (navbarSlot && mountedCustomerWidget) {
        navbarSlot.replaceWith(mountedCustomerWidget);
        mountedCustomerWidget.classList.remove("cpn-floating-slot");
        mountedCustomerWidget.classList.add("cpn-navbar-slot");
      }
      notificationWidgets.filter(node => node !== notificationWidget).forEach(node => node.remove());
      if (!notificationWidget) {
        notificationWidget = document.createElement("div");
        notificationWidget.id = "careplus-notification-widget";
        document.body.append(notificationWidget);
      }
      notificationWidget.id = "careplus-notification-widget";
      const sidebarNotification = (admin || doctor || pharmacy || nurse) && notificationWidget.classList.contains("cpn-side-slot");
      const navbarNotification = notificationWidget.classList.contains("cpn-navbar-slot");
      notificationWidget.className = sidebarNotification ? "cpn-side-slot" : navbarNotification ? "cpn-navbar-slot" : "cpn-floating-slot";
      notificationWidget.hidden = false;
      if (!sidebarNotification && !navbarNotification && notificationWidget.parentElement !== document.body) document.body.append(notificationWidget);
      const notificationCss = new URL("css/shared/notifications.css?v=role-navbar-notifications-3", root).href;
      const notificationJs = new URL("../controllers/shared/notifications.js?v=role-navbar-notifications-1", root).href;
      const existingNotificationStyles = [...document.querySelectorAll('link[rel="stylesheet"]')].filter(link => new URL(link.href).pathname.endsWith("/shared/notifications.css"));
      if (existingNotificationStyles.length) existingNotificationStyles.forEach(link => { link.href = notificationCss; });
      else { const link = document.createElement("link"); link.rel = "stylesheet"; link.href = notificationCss; document.head.appendChild(link); }
      if (window.CarePlusData && ![...document.scripts].some(script => new URL(script.src || script.dataset.src || location.href, document.baseURI).pathname.endsWith("/shared/notifications.js"))) {
        const script = document.createElement("script"); script.src = notificationJs; script.dataset.careplusNotifications = "true"; document.body.appendChild(script);
      }
    }
    const dashboard = admin ? new URL("/Admin/Dashboard/Index", root).href
      : doctor ? new URL("/Doctor/Dashboard/Index", root).href
      : nurse ? new URL("/Nurse/Dashboard/Index", root).href
      : pharmacy ? new URL("/Pharmacy/Dashboard/Index", root).href : profile;
    document.querySelectorAll(".careplus-navbar__signup, .careplus-navbar__signup-mobile").forEach(link => { link.hidden = loggedIn; });
    document.querySelectorAll("[data-customer-profile]").forEach(profileControl => { profileControl.hidden = !customer; });
    document.querySelectorAll("[data-authenticated-tools]").forEach(tools => { tools.hidden = !customer; });
    document.querySelectorAll("[data-auth-toggle]").forEach(link => {
      if (!link.closest('.careplus-navbar')) {
        link.hidden = false;
        const logoutLabel = commonText('nav.logOut', 'LOG OUT');
        if (link.textContent !== logoutLabel) link.textContent = logoutLabel;
        link.href = home;
        link.setAttribute('aria-label', logoutLabel);
        link.onclick = async event => {
          event.preventDefault();
          try { await endDemoSession(); window.location.assign(home); }
          catch(error) { window.alert(error.message); }
        };
        return;
      }
      if (customer) { link.hidden = true; return; }
      link.hidden = false;
      const label = loggedIn ? (customer ? commonText("nav.myProfile", "My Profile") : commonText("nav.dashboard", "Dashboard")) : commonText("nav.logIn", "Log In");
      // Keep the shared translator aligned with the current role. Otherwise it
      // restores "Log in" while this observer restores "Dashboard" indefinitely.
      link.dataset.i18n = loggedIn ? (customer ? "nav.myProfile" : "nav.dashboard") : "nav.logIn";
      link.dataset.i18nNs = "common";
      if (link.textContent !== label) link.textContent = label;
      link.href = loggedIn ? dashboard : login;
      link.setAttribute("aria-label", loggedIn ? (customer ? commonText("nav.goProfile", "Go to my profile") : commonText("nav.backDashboard", "Back to dashboard")) : commonText("nav.logIn", "Log in"));
      link.onclick = async event => {
        event.preventDefault();
        if (loggedIn) {
          window.location.assign(dashboard);
        } else {
          window.location.assign(loginUrl());
        }
      };
    });
    document.querySelectorAll("[data-profile-trigger]").forEach(trigger => {
      const menu = trigger.parentElement.querySelector("[data-profile-menu]");
      trigger.onclick = event => {
        event.stopPropagation();
        const open = trigger.getAttribute("aria-expanded") !== "true";
        trigger.setAttribute("aria-expanded", String(open));
        menu.hidden = !open;
      };
    });
    document.querySelectorAll("[data-profile-logout]").forEach(button => {
      button.onclick = async () => { button.disabled = true; try { await endDemoSession(); window.location.assign(home); } catch(error) { button.disabled=false; window.alert(error.message); } };
    });
  }
  const navbarHost = document.getElementById("nav-container");
  if (navbarHost) new MutationObserver(() => paintNavigation()).observe(navbarHost, { childList: true, subtree: true });

  function guardProtectedPage() {
    if (!identityLoaded) return;
    if (!window.CarePlusData) return;
    if (document.body?.dataset.protected === "true" && !hasDemoSession()) {
      window.location.replace(loginUrl());
      return;
    }
    const changePasswordPage = location.pathname.toLowerCase() === "/auth/changepassword";
    if (hasDemoSession() && currentAccount()?.mustChangePassword && !changePasswordPage) {
      window.location.replace(new URL("/Auth/ChangePassword", root).href);
      return;
    }
    // A saved onboarding selection does not determine the current account role.
    // Registration opens verification explicitly; shared pages stay on their route.
    if (document.body?.dataset.adminProtected === "true" && !hasDemoAdminSession()) {
      window.location.replace(hasDemoSession() ? home : login);
    }
    if (document.body?.dataset.pharmacyProtected === "true" && !hasDemoPharmacySession()) {
      window.location.replace(loginUrl());
    }
    if (document.body?.dataset.doctorProtected === "true" && !hasDemoDoctorSession()) {
      const account = currentAccount();
      // Page routing does not alter the authenticated server session.
      window.location.replace(home);
    }
    if (document.body?.dataset.nurseProtected === "true" && !hasDemoNurseSession()) window.location.replace(loginUrl());
  }

  async function setDemoPassword(email,password) {try {await window.CarePlusApi.request('/api/admin/users/password',{method:'POST',body:{email,password}});return true;}catch(error){window.CarePlusDataError=error.message;return false;}}
  async function changeOwnPassword(password, currentPassword) {
    try {
      const result = await window.CarePlusApi.request('/api/auth/change-password', {method:'POST',body:{password,currentPassword}});
      serverAccount = null; window.CarePlusServerAccount = null; window.CarePlusApi.invalidateToken();
      return result;
    } catch(error) { return {ok:false,error:error.message,errors:error.errors}; }
  }
  function removeDemoPassword() { return false; }
  function moveDemoPassword() { return true; } // Credentials are keyed by server user ID.
  async function updatePharmacyLoginEmail(email, pharmacyId = "") {
    const pharmacySession = hasDemoPharmacySession();
    const adminSession = hasDemoAdminSession();
    const targetPharmacyId = String(pharmacyId || (pharmacySession ? demoPharmacyId() : ""));
    if ((!pharmacySession && !adminSession) || !targetPharmacyId) return { ok: false, error: commonText("accountErrors.notAuthorizedPharmacyEmail", "") };
    if (pharmacySession && String(demoPharmacyId()) !== targetPharmacyId) return { ok: false, error: commonText("accountErrors.ownPharmacyEmailOnly", "") };
    const account = pharmacySession
      ? currentAccount()
      : window.CarePlusData?.list("users").find(user => String(user.role || "").toLowerCase() === "pharmacy" && String(user.pharmacyId) === targetPharmacyId);
    const normalized = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return { ok: false, error: commonText("accountErrors.validEmail", "") };
    if (!account) return { ok: true, email: normalized, linked: false, previousEmail: "" };
    const collision = window.CarePlusData?.list("users").some(user => String(user.id) !== String(account.id) && String(user.email || "").trim().toLowerCase() === normalized);
    if (collision) return { ok: false, error: commonText("accountErrors.emailInUse", "") };
    const oldEmail = String(account.email || "").trim().toLowerCase();
    if (normalized === oldEmail) return { ok: true, email: normalized, linked: true, previousEmail: oldEmail };

    if (!moveDemoPassword(oldEmail, normalized)) return { ok: false, error: commonText("accountErrors.credentialMoveFailed", "") };
    const isCurrentPharmacy = pharmacySession && String(account.id) === String(currentAccount()?.id);
    if (isCurrentPharmacy) {
      try { window.CarePlusPageState.session.setItem(USER_KEY, normalized); }
      catch { moveDemoPassword(normalized, oldEmail); return { ok: false, error: commonText("accountErrors.sessionUpdateFailed", "") }; }
    }
    const updated = ((await window.CarePlusData?.update("users", account.id, { email: normalized })));
    if (!updated) {
      if (isCurrentPharmacy) try { window.CarePlusPageState.session.setItem(USER_KEY, oldEmail); } catch {}
      moveDemoPassword(normalized, oldEmail);
      return { ok: false, error: commonText("accountErrors.emailSaveFailed", "") };
    }
    return { ok: true, email: normalized, linked: true, previousEmail: oldEmail };
  }
  window.CarePlusAuth = { currentAccount, isValidEmail, isValidPassword, isValidJordanianPhone, hasDemoSession, hasDemoAdminSession, hasDemoPharmacySession, demoPharmacyId, demoPharmacyAccount, updatePharmacyLoginEmail, hasDemoDoctorSession, demoDoctorAccount, hasDemoNurseSession, demoNurseAccount, hasDemoCustomerSession, endDemoSession, registerCustomer, renewOnboarding, loginCustomer, submitDoctorApplication, reviewDoctorApplication, submitNurseApplication, reviewNurseApplication, submitPharmacyApplication, reviewPharmacyApplication, setDemoPassword, changeOwnPassword, removeDemoPassword, moveDemoPassword, paintNavigation, guardProtectedPage };
  guardProtectedPage();
  new MutationObserver(paintNavigation).observe(document.documentElement, { childList: true, subtree: true });
  window.CarePlusOnReady(() => { guardProtectedPage(); paintNavigation(); });
  window.addEventListener("pageshow", () => { guardProtectedPage(); paintNavigation(); });
  const syncAuthentication = () => { guardProtectedPage(); paintNavigation(); };
  window.addEventListener("storage", syncAuthentication);
  window.addEventListener("careplus:data", syncAuthentication);
  document.addEventListener("click", event => {
    if (event.target instanceof Element && event.target.closest("[data-customer-profile]")) return;
    document.querySelectorAll("[data-profile-menu]").forEach(menu => {
      menu.hidden = true;
      menu.parentElement.querySelector("[data-profile-trigger]")?.setAttribute("aria-expanded", "false");
    });
  });
})();
