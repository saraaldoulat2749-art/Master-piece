(() => {
  const planOptions = document.getElementById("ai-plan-options");
  const button = document.getElementById("paypalCheckoutButton");
  const output = document.getElementById("checkout-result");
  if (!planOptions || !button) return;
  let plans = [];
  let loadState = "loading";
  const t = (key, options) => window.NabdaI18n?.t(key, { ns: "ai", ...options }) || key;
  const money = amount => new Intl.NumberFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { style: "currency", currency: "JOD", currencyDisplay: "code", minimumFractionDigits: 2 }).format(Number(amount) || 0);
  const periodText = days => days === 1 ? t("oneDay") : days === 7 ? t("oneWeek") : days === 30 ? t("oneMonth") : t("durationDays", { count: days });
  const updateSummary = () => {
    const selectedKey = planOptions.querySelector('[name="ai-plan"]:checked')?.value;
    const plan = plans.find(item => item.key === selectedKey);
    const period = plan ? periodText(plan.durationDays) : "—";
    document.getElementById("summary-period").textContent = period;
    document.getElementById("summary-price").textContent = plan ? money(plan.priceJod) : "—";
    document.getElementById("summary-total").textContent = plan ? money(plan.priceJod) : "—";
    button.disabled = !plan;
  };
  window.CarePlusApi.request("/api/ai/usage").then(usage => {
    plans = usage.plans || [];
    loadState = plans.length ? "loaded" : "empty";
    planOptions.replaceChildren();
    if (!plans.length) {
      const empty = document.createElement("p"); empty.className = "plan-loading"; empty.textContent = t("plansUnavailable"); planOptions.append(empty);
      output.hidden = false; output.textContent = t("planConfigurationNeeded");
      button.disabled = true;
    } else {
      plans.forEach((plan, index) => {
        const period = periodText(plan.durationDays);
        const label = document.createElement("label");
        label.className = "ai-plan-option";
        const radio = document.createElement("input");
        radio.type = "radio"; radio.name = "ai-plan"; radio.value = plan.key; radio.checked = index === 0;
        const copy = document.createElement("span");
        const title = document.createElement("strong"); title.textContent = period;
        const price = document.createElement("small"); price.textContent = money(plan.priceJod);
        copy.append(title, price); label.append(radio, copy); planOptions.append(label);
      });
      planOptions.addEventListener("change", updateSummary);
    }
    updateSummary();
  }).catch(error => {
    loadState = "failed";
    planOptions.replaceChildren();
    const notice = document.createElement("p"); notice.className = "plan-loading"; notice.textContent = t("signInForPlans"); planOptions.append(notice);
    output.hidden = false; output.textContent = t("plansLoadFailed");
    button.disabled = true;
  });
  window.addEventListener("nabda:languagechanged", () => {
    if (loadState === "empty") {
      planOptions.querySelector(".plan-loading").textContent = t("plansUnavailable");
      output.textContent = t("planConfigurationNeeded");
    } else if (loadState === "failed") {
      planOptions.querySelector(".plan-loading").textContent = t("signInForPlans");
      output.textContent = t("plansLoadFailed");
    }
    planOptions.querySelectorAll(".ai-plan-option").forEach((label, index) => {
      label.querySelector("strong").textContent = periodText(plans[index].durationDays);
      label.querySelector("small").textContent = money(plans[index].priceJod);
    });
    updateSummary();
  });
})();
