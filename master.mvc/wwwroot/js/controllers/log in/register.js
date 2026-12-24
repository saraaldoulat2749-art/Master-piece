
window.CarePlusOnReady(() => {
    const t = key => window.NabdaI18n?.t(key) || key;

    const form = document.getElementById("register-form");

    const message =
        document.getElementById("register-message");

    const button =
        document.getElementById("register-submit");

    if (!form) return;

    function showMessage(text) {
        message.textContent = text || "";
        message.hidden = !text;

        window.CarePlusMotion?.updateHeight();
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();

        showMessage("");

        const name = form.elements
            .namedItem("name").value.trim();

        const email = form.elements
            .namedItem("email").value.trim().toLowerCase();

        const phone = form.elements
            .namedItem("phone").value.trim();

        const role = String(form.querySelector('select[name="role"]')?.value || '').trim().toLowerCase();
        if (!["patient", "doctor", "nurse", "pharmacy"].includes(role)) {
            showMessage(t('selectAccountType'));
            return;
        }

        const password = form.elements
            .namedItem("password").value;

        const confirm = form.elements
            .namedItem("confirm").value;

        if (
            name.length < 2 ||
            !(window.CarePlusAuth?.isValidEmail?.(email) ?? /^\S+@\S+\.\S{2,}$/.test(email))
        ) {
            showMessage(
                t("validNameEmail")
            );
            return;
        }

        if (!window.CarePlusAuth?.isValidJordanianPhone(phone)) {
            showMessage(window.NabdaI18n?.t("accountErrors.phoneFormat", { ns: "common" }) || "Enter a 10-digit phone number starting with 07.");
            form.elements.namedItem("phone").focus();
            return;
        }

        if (password.length < 8 || password.length > 128) {
            showMessage(
                t("passwordLengthInvalid")
            );
            return;
        }

        if (password !== confirm) {
            showMessage(
                t("passwordsMismatch")
            );
            return;
        }

        button.disabled = true;
        button.classList.add("is-loading");

        try {
            if (!window.CarePlusAuth?.registerCustomer) {
                throw new Error(
                    t("registrationUnavailable")
                );
            }

            const result =
                await window.CarePlusAuth.registerCustomer({
                    name,
                    email,
                    phone,
                    password,
                    role
                });

            if (result?.unavailable) return;

            if (!result?.ok) {
                throw new Error(
                    t("registrationFailed")
                );
            }

            const professionalApproval = result.requiresProfessionalApproval ?? result.RequiresProfessionalApproval;
            const onboardingToken = result.onboardingToken ?? result.OnboardingToken;
            const selectedRole = String(result.role || '').toLowerCase();
            if (["doctor", "nurse", "pharmacy"].includes(role) && (!professionalApproval || !onboardingToken)) {
                throw new Error(t('professionalOnboardingFailed'));
            }
            if (professionalApproval && onboardingToken && ["doctor", "nurse", "pharmacy"].includes(selectedRole)) {
                sessionStorage.setItem('careplusOnboardingToken', onboardingToken);
                const applicationPages = { doctor: "/Verification/Doctor?flow=signup", nurse: "/Verification/Nurse", pharmacy: "/Verification/Pharmacy" };
                window.location.assign(new URL(applicationPages[selectedRole], document.baseURI).href);
                return;
            }
            sessionStorage.removeItem('careplusOnboardingToken');

            if(!window.CarePlusMotion?.switchTo) { location.assign('/Auth/Login?registered=1'); return; }
            // Clear the form
            form.reset();

            // Switch back to login with animation
            window.CarePlusMotion?.switchTo("login");

            const loginMessage =
                document.getElementById("form-message");

            if (loginMessage) {
                loginMessage.textContent =
                    t("registerSuccess");

                loginMessage.classList.add("success");
                loginMessage.hidden = false;
            }

            window.CarePlusMotion?.updateHeight();

        } catch (error) {
            showMessage(
                t("createAccountFailed")
            );

        } finally {
            button.disabled = false;
            button.classList.remove("is-loading");
        }
    });
});
