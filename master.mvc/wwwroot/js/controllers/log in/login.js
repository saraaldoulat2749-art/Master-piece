
window.CarePlusOnReady(() => {
    const t = key => window.NabdaI18n?.t(key) || key;

    const form = document.getElementById("login-form");
    const message = document.getElementById("form-message");
    const password = document.getElementById("password");
    const identity = document.getElementById("identity");
    const button = form?.querySelector(".submit");

    if (!form) return;

    function showMessage(text, success = false) {
        message.textContent = text || "";
        message.hidden = !text;
        message.classList.toggle("success", success);

        window.CarePlusMotion?.updateHeight();
    }

    const params = new URLSearchParams(location.search);

    function safeReturnDestination() {
        const requested = params.get("returnTo");
        if (!requested) return null;
        try {
            const target = new URL(requested, location.href);
            const path = target.pathname.toLowerCase();
            if (target.origin !== location.origin || /^\/auth\/(login|register|logout)(\/|$)/.test(path)) return null;
            return target;
        } catch {
            return null;
        }
    }

    if (params.get("registered") === "1") {
        showMessage(
            t("registerSuccess"),
            true
        );
    }

    if (params.get("reset") === "1") {
        showMessage(t("passwordResetSuccess"), true);
    }

    const googleErrors = {
        unavailable: "googleUnavailable",
        failed: "googleFailed",
        account: "googleAccountUnavailable"
    };
    const googleError = googleErrors[params.get("google")];
    if (googleError) {
        message.dataset.i18n = googleError;
        showMessage(t(googleError));
        history.replaceState(null, "", location.pathname);
    }

    document.getElementById("forgot-link")
        ?.addEventListener("click", event => {

            event.preventDefault();
            window.location.assign("/Auth/ForgotPassword");
        });

    form.addEventListener("submit", async event => {
        event.preventDefault();

        delete message.dataset.i18n;
        showMessage("");

        const email =
            identity.value.trim().toLowerCase();

        if (
            !(window.CarePlusAuth?.isValidEmail?.(email) ?? /^\S+@\S+\.\S{2,}$/.test(email)) ||
            !password.value || password.value.length > 128
        ) {
            showMessage(
                t("validCredentials")
            );
            return;
        }

        button.disabled = true;
        button.classList.add("is-loading");

        try {
            if (!window.CarePlusAuth?.loginCustomer) {
                throw new Error(
                    t("loginUnavailable")
                );
            }


            const result =
                await window.CarePlusAuth.loginCustomer(
                    email,
                    password.value
                );

            if (result?.unavailable) return;

            if (!result?.ok) {
                throw new Error(
                    t("invalidCredentials")
                );
            }

            if (result.mustChangePassword) {
                window.location.assign("/Auth/ChangePassword");
                return;
            }

            if (["doctor-application", "nurse-application", "pharmacy-application"].includes(result.role)) {
                // Professional verification is entered only by the successful
                // new-registration flow. A login response must never send a
                // user to an onboarding form (especially from a profile link).
                const requested = safeReturnDestination();
                window.location.assign(requested?.href || "/Home/Master");
                return;
            }

            const destinations = {
                admin: "/Admin/Dashboard/Index",
                doctor: "/Doctor/Dashboard/Index",
                nurse: "/Nurse/Dashboard/Index",
                pharmacy: "/Pharmacy/Dashboard/Index"
            };

            let destination = new URL(
                destinations[result.role] ||
                "/Home/Master",
                document.baseURI
            );

            // Safe return destination for customers
            if (result.role === "user") {
                const requested = new URLSearchParams(
                    location.search
                ).get("returnTo");

                if (requested) {
                    try {
                        const target = new URL(
                            requested,
                            location.href
                        );

                        const path =
                            target.pathname.toLowerCase();

                        const restricted =
                            /\/(admin|doctor|nurse)(\/|$)/.test(path) ||
                            /\/pharmacy\/(dashboard|medicines)(\/|$)/.test(path);

                        const authPage =
                            /\/auth\/(login|register)(\/|$)/.test(path);

                        if (
                            target.origin === location.origin &&
                            !restricted &&
                            !authPage
                        ) {
                            destination = target;
                        }
                    } catch {
                        // Ignore invalid URL
                    }
                }
            }

            window.location.assign(destination.href);

        } catch (error) {
            showMessage(
                t("signInFailed")
            );
            password.focus();

        } finally {
            button.disabled = false;
            button.classList.remove("is-loading");
        }
    });
});
