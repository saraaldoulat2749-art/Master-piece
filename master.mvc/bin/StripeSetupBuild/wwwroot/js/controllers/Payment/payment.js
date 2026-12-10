(() => {
  const form = document.getElementById("checkout-form");
  const result = document.getElementById("checkout-result");
  const returnToAi = document.getElementById("return-to-ai");
  const planKey = "careplusAiPlanPeriod";
  const accessKey = "careplusAiAccessUntil";
  const identity = (window.CarePlusPageState.session.getItem("careplusDemoIdentity") || "demo-account").toLowerCase();
  const userAccessKey = `${accessKey}:${identity}`;
  const periodLabels = { day: "1 day", week: "1 week", month: "1 month" };
  const periodPrices = { day: 1, week: 5, month: 15 };
  const savedPeriod = window.CarePlusPageState.session.getItem(planKey);
  const planInputs = [...document.querySelectorAll('input[name="ai-plan"]')];
  if (planInputs.some(input => input.value === savedPeriod)) {
    planInputs.forEach(input => { input.checked = input.value === savedPeriod; });
  }
  const updatePlanSummary = () => {
    const period = planInputs.find(input => input.checked)?.value || "day";
    const price = periodPrices[period];
    document.getElementById("summary-period").textContent = periodLabels[period];
    document.getElementById("summary-price").textContent = `JOD ${price.toFixed(2)}`;
    document.getElementById("summary-total").textContent = `JOD ${price.toFixed(2)}`;
    window.CarePlusPageState.session.setItem(planKey, period);
  };
  planInputs.forEach(input => input.addEventListener("change", updatePlanSummary));
  updatePlanSummary();

  form.hidden = true;

})();
