
window.CarePlusOnReady(() => {

    const body = document.body;
    const stage = document.getElementById("auth-stage");

    const loginPanel =
        document.getElementById("login-panel");

    const registerPanel =
        document.getElementById("register-panel");

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;

    const pulseCopy = {
        en: { heading: "Everything monitored,\nmoment by moment", description: "Sign in to follow your data and reports securely, from anywhere.", unit: "beats\nper min" },
        ar: { heading: "كل شيء تحت المتابعة،\nلحظة بلحظة", description: "سجّل الدخول لمتابعة بياناتك وتقاريرك بأمان من أي مكان.", unit: "نبضة\nفي الدقيقة" }
    };
    function updatePulseCopy(language) {
        const copy = pulseCopy[language === "ar" ? "ar" : "en"];
        document.querySelectorAll("[data-pulse-copy]").forEach(element => {
            const value = copy[element.dataset.pulseCopy];
            if (value) element.textContent = value;
        });
    }
    updatePulseCopy(document.documentElement.lang?.split("-")[0]);
    window.addEventListener("nabda:languagechanged", event => updatePulseCopy(event.detail?.language));

    // The SVG trace is animated in CSS so it starts even if page scripts load late.
    const pulseLine = document.getElementById("pulse-login-line");
    const pulseDot = document.getElementById("pulse-login-dot");
    if (pulseLine) pulseLine.style.strokeDasharray = "20 100";
    if (pulseDot) pulseDot.style.display = "none";

    document.querySelectorAll(".eye-button[data-toggle]").forEach(button => {
        button.addEventListener("click", () => {
            const input = document.getElementById(button.dataset.toggle);
            if (!input) return;
            const visible = input.type === "password";
            input.type = visible ? "text" : "password";
            button.setAttribute("aria-pressed", String(visible));
            if (!button.querySelector("svg")) button.textContent = visible ? "◌" : "◉";
            const key = visible ? "hidePassword" : "showPassword";
            button.setAttribute("data-i18n-aria-label", key);
            button.setAttribute("aria-label", window.NabdaI18n?.t(key) || key);
        });
    });

    // Recovery shares the pulse graphic and password controls without the sign-in tabs.
    if (!stage || !loginPanel || !registerPanel) return;

    let currentView =
        body.dataset.initial === "register"
            ? "register"
            : "login";

    function getPanel(view) {
        return view === "login"
            ? loginPanel
            : registerPanel;
    }

    function updateHeight() {
        // The active panel participates in normal layout, even before scripts load.
        stage.style.removeProperty("height");
    }

    function updateAccess() {
        [loginPanel, registerPanel].forEach(panel => {
            const active =
                panel === getPanel(currentView);

            panel.inert = !active;

            panel.setAttribute(
                "aria-hidden",
                String(!active)
            );
        });
    }

    function switchTo(view, updateUrl = true) {
        if (
            view !== "login" &&
            view !== "register"
        ) {
            return;
        }

        if (view === currentView) {
            return;
        }

        const oldPanel = getPanel(currentView);
        const newPanel = getPanel(view);

        // Remove outgoing panel
        oldPanel.classList.remove("is-active");

        // Activate incoming panel
        newPanel.classList.add("is-active");

        currentView = view;
        body.dataset.view = view;

        updateAccess();

        // Smooth card resizing
        requestAnimationFrame(updateHeight);

        const titleKey = view === "login" ? "pageTitleLogin" : "pageTitleSignUp";
        document.title = window.NabdaI18n?.t(titleKey) || document.title;

        // Change URL without reloading the page
        if (updateUrl) {
            const target = view === "login"
                ? "/Auth/Login"
                : "/Auth/Register";

            const url = new URL(target, location.href);

            history.pushState(
                { authView: view },
                "",
                url.pathname + url.search
            );
        }

        if (reducedMotion) {
            updateHeight();
        }
    }

    // Initialize the currently active panel
    getPanel(currentView).classList.add("is-active");

    updateHeight();
    updateAccess();

    // Remove initial CSS override after initialization
    body.removeAttribute("data-initial");
    body.dataset.view = currentView;

    // Switch when clicking Sign Up / Sign In
    document.querySelectorAll("[data-switch]")
        .forEach(link => {

            link.addEventListener("click", event => {
                if (
                    event.button !== 0 ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey ||
                    event.altKey
                ) {
                    return;
                }

                event.preventDefault();

                const nextView = link.dataset.switch;

                switchTo(nextView);
            });
        });

    // Browser back/forward support
    window.addEventListener("popstate", () => {
        const path = location.pathname.toLowerCase();

        const view = path === "/auth/register"
            ? "register"
            : "login";

        switchTo(view, false);
    });

    window.addEventListener("resize", updateHeight);

    // Resize card when an error message appears
    const observer = new MutationObserver(() => {
        requestAnimationFrame(updateHeight);
    });

    observer.observe(loginPanel, {
        attributes: true,
        childList: true,
        subtree: true,
        attributeFilter: ["hidden", "class"]
    });

    observer.observe(registerPanel, {
        attributes: true,
        childList: true,
        subtree: true,
        attributeFilter: ["hidden", "class"]
    });

    // Available for other scripts if needed
    window.CarePlusMotion = {
        switchTo,
        updateHeight
    };
});
