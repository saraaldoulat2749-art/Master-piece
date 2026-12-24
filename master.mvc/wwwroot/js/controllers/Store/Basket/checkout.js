const CART_KEY = "careplusCart";
const DRAFT_KEY = "careplusCheckoutDraft";
const ORDER_KEY = "careplusLatestOrder";
const DELIVERY_FEES = { standard: 2.5, express: 5.0 };
const t = (key, values) => window.NabdaI18n?.t(key, values) || key;
const storeProduct = product => window.NabdaI18n?.storeProduct(product) || product;
const money = amount => new Intl.NumberFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { style: "currency", currency: "JOD", currencyDisplay: "code", minimumFractionDigits: 2 }).format(Number(amount) || 0);
const byId = id => document.getElementById(id);

function readStorage(storage, key, fallback) {
  try { return JSON.parse(storage.getItem(key)) || fallback; } catch { return fallback; }
}
let cart = readStorage(window.CarePlusPageState.values, CART_KEY, []);
cart = Array.isArray(cart) ? cart.filter(item => item?.product?.id && Number(item.quantity) > 0) : [];
const pendingOrder = readStorage(window.CarePlusPageState.session, ORDER_KEY, null);
if (!cart.length && pendingOrder?.paymentStatus === 'Pending' && Array.isArray(pendingOrder.items)) cart = pendingOrder.items;

function saveCart() {
  window.CarePlusPageState.values.setItem(CART_KEY, JSON.stringify(cart));
}

function loadSharedPage() {
  fetch("/Footer/Index?v=footer-hearts-removed-1").then(response => response.text()).then(html => {
    byId("footer-container").innerHTML = html;
    document.querySelectorAll("#footer-container a[href^='../']").forEach(link => link.href = `../${link.getAttribute("href")}`);
    const storeLink = [...document.querySelectorAll("#footer-container a")].find(link => link.textContent.trim() === "Medical Store");
    if (storeLink) storeLink.href = "/Store/Index";
  }).catch(error => console.error("Could not load Nabda | نبضة footer:", error));
}

function isConfirmationPage() { return window.location.pathname.toLowerCase() === "/patient/basket/confirmation"; }

function renderCheckoutItems() {
  const itemsContainer = byId("order-items");
  if (!cart.length) {
    itemsContainer.innerHTML = "";
    byId("empty-cart").hidden = false;
    byId("place-order").disabled = true;
  } else {
    byId("empty-cart").hidden = true;
    byId("place-order").disabled = false;
    itemsContainer.innerHTML = cart.map(({ product, quantity }) => `
      <article class="order-item" data-item-id="${product.id}">
        <img src="${escapeHtml(product.image)}" alt="${escapeHtml(storeProduct(product).name)}" loading="lazy">
          <div class="order-item-copy"><strong>${escapeHtml(storeProduct(product).name)}</strong><span>${money(product.price)} ${t("each")}</span>
          <div class="order-item-controls"><button type="button" data-action="decrease" data-id="${product.id}" aria-label="${t("decreaseQuantity")}">-</button><span>${quantity}</span><button type="button" data-action="increase" data-id="${product.id}" aria-label="${t("increaseQuantity")}">+</button><button class="remove-item" type="button" data-action="remove" data-id="${product.id}">${t("remove")}</button></div>
        </div><strong class="order-item-subtotal">${money(product.price * quantity)}</strong>
      </article>`).join("");
  }
  updateTotals();
}

function updateTotals() {
  byId("standard-delivery-price").textContent = money(DELIVERY_FEES.standard);
  byId("express-delivery-price").textContent = money(DELIVERY_FEES.express);
  const subtotal = cart.reduce((sum, item) => sum + Number(item.product.price) * Number(item.quantity), 0);
  const delivery = DELIVERY_FEES[document.querySelector('input[name="delivery"]:checked')?.value || "standard"];
  byId("subtotal").textContent = money(subtotal);
  byId("delivery-fee").textContent = cart.length ? money(delivery) : money(0);
  byId("grand-total").textContent = money(cart.length ? subtotal + delivery : 0);
}

function loadDraft() {
  const draft = readStorage(window.CarePlusPageState.session, DRAFT_KEY, {});
  Object.entries(draft).forEach(([name, value]) => {
    const field = document.querySelector(`[name="${name}"]`);
    if (field && field.type !== "radio") field.value = value;
  });
  if (draft.delivery) {
    const choice = document.querySelector(`input[name="delivery"][value="${draft.delivery}"]`);
    if (choice) choice.checked = true;
  }
}

function saveDraft() {
  const draft = Object.fromEntries([...document.querySelectorAll("#checkout-form [name]")].filter(field => field.type !== "radio").map(field => [field.name, field.value]));
  draft.delivery = document.querySelector('input[name="delivery"]:checked')?.value || "standard";
  window.CarePlusPageState.session.setItem(DRAFT_KEY, JSON.stringify(draft));
}

function setFieldError(field, message) {
  const error = document.querySelector(`[data-error="${field.name}"]`);
  if (error) error.textContent = message;
  field.setAttribute("aria-invalid", message ? "true" : "false");
}

function validateForm() {
  let firstInvalid = null;
  const fields = [...document.querySelectorAll("#checkout-form [required]")];
  for (const field of fields) {
    let message = "";
    if (!field.value.trim()) message = t("fieldRequired");
    else if (field.name === "fullName" && field.value.trim().length < 3) message = t("invalidFullName");
    else if (field.name === "email" && !field.validity.valid) message = t("invalidEmail");
    else if (field.name === "phone" && !/^(?:\+962|00962|0)?7[789]\d{7}$/.test(field.value.replace(/[\s-]/g, ""))) message = t("invalidJordanianMobile");
    else if (field.name === "address" && field.value.trim().length < 8) message = t("incompleteAddress");
    setFieldError(field, message);
    if (message && !firstInvalid) firstInvalid = field;
  }
  if (firstInvalid) { firstInvalid.focus(); return false; }
  return true;
}

async function submitOrder(event) {
  event.preventDefault();
  const formMessage = byId("form-message");
  formMessage.hidden = true;
  if (!cart.length) {
    formMessage.textContent = t("emptyCartBeforeCheckout");
    formMessage.hidden = false;
    return;
  }
  if (!validateForm()) return;
  const placeOrderButton = byId("place-order");
  placeOrderButton.disabled = true;
  placeOrderButton.classList.add("is-processing");
  placeOrderButton.setAttribute("aria-busy", "true");
  placeOrderButton.querySelector(".place-order-label").textContent = t("preparingPayment");
  const formData = new FormData(byId("checkout-form"));
  const paymentMethod = "Pending — no charge made";
  const deliveryMethod = formData.get("delivery") || "standard";
  const subtotal = cart.reduce((sum, item) => sum + Number(item.product.price) * Number(item.quantity), 0);
  const deliveryFee = DELIVERY_FEES[deliveryMethod];
  const order = {
    reference: `CP-${Date.now().toString(36).toUpperCase()}`,
    items: cart,
    customer: {
      fullName: formData.get("fullName").trim(), email: formData.get("email").trim(), phone: formData.get("phone").trim(),
      city: formData.get("city"), area: formData.get("area").trim(), address: formData.get("address").trim(), instructions: formData.get("instructions").trim()
    },
    deliveryMethod, deliveryFee, payment: paymentMethod, paymentStatus: "Pending", subtotal, total: subtotal + deliveryFee,
    placedAt: new Date().toISOString()
  };
  const signedInIdentity = String(window.CarePlusPageState.session.getItem("careplusDemoIdentity") || "").trim().toLowerCase();
  const signedInUser = window.CarePlusData?.list("users").find(user => user.email?.toLowerCase() === signedInIdentity || user.phone === window.CarePlusPageState.session.getItem("careplusDemoIdentity"));
  const orderOwner = signedInUser || window.CarePlusData?.list("users").find(user => user.email?.toLowerCase() === order.customer.email.toLowerCase());
  await window.CarePlusPageState.flush().catch(() => {});
  const savedPending = readStorage(window.CarePlusPageState.session, ORDER_KEY, null);
  const sameCart = savedPending?.paymentStatus === 'Pending' && Array.isArray(savedPending.items)
    && savedPending.deliveryMethod === deliveryMethod && savedPending.customer?.address === order.customer.address
    && JSON.stringify(savedPending.items.map(item => [String(item.product.id), Number(item.quantity)])) === JSON.stringify(cart.map(item => [String(item.product.id), Number(item.quantity)]));
  const sharedOrder = sameCart ? { ...savedPending, id: savedPending.id, reference: savedPending.reference, total: savedPending.total, subtotal: savedPending.subtotal, deliveryFee: savedPending.deliveryFee, items: savedPending.items.map(item => ({ id: item.product.id, name: item.product.name, price: item.product.price, quantity: item.quantity })) } : (await window.CarePlusData?.createAsync("orders", {
    reference: order.reference, customerName: order.customer.fullName, items: order.items, customer: order.customer,
    userId: orderOwner?.id || "",
    deliveryMethod, deliveryFee, payment: order.payment, paymentStatus: "Pending", paymentVerified: false, subtotal, total: order.total,
    placedAt: order.placedAt, status: "Placed", source: "store-checkout"
  }));
  if (!sharedOrder) {
    formMessage.textContent = t("orderSaveFailed");
    formMessage.hidden = false;
    placeOrderButton.disabled = false;
    placeOrderButton.classList.remove("is-processing");
    placeOrderButton.removeAttribute("aria-busy");
    placeOrderButton.querySelector(".place-order-label").textContent = t("payNow");
    return;
  }
  order.id = sharedOrder.id;
  order.reference=sharedOrder.reference;
  order.total=Number(sharedOrder.total);
  order.subtotal=Number(sharedOrder.subtotal);
  order.deliveryFee=Number(sharedOrder.deliveryFee);
  order.items=sharedOrder.items.map(item => ({product:{...cart.find(entry=>String(entry.product.id)===String(item.id))?.product,id:item.id,name:item.name,price:Number(item.price)},quantity:item.quantity}));
  window.CarePlusPageState.session.setItem(ORDER_KEY, JSON.stringify(order));
  try { await window.CarePlusPageState.flush(); } catch(error) { formMessage.hidden=false;formMessage.textContent=t("paymentDetailsSaveFailed"); }
  placeOrderButton.disabled = false;
  placeOrderButton.classList.remove("is-processing");
  placeOrderButton.removeAttribute("aria-busy");
  placeOrderButton.querySelector(".place-order-label").textContent = t("payNow");
  await window.CarePlusPayPalPayments.start('store', String(order.id).replace(/^s-/, ''), placeOrderButton, byId('paypal-status'), async () => {
    order.payment = 'PayPal Sandbox'; order.paymentStatus = 'Succeeded';
    window.CarePlusPageState.session.setItem(ORDER_KEY, JSON.stringify(order));
    window.CarePlusPageState.session.removeItem(DRAFT_KEY);
    window.CarePlusPageState.values.removeItem(CART_KEY);
    await window.CarePlusPageState.flush().catch(() => {});
    window.location.href = '/Patient/Basket/Confirmation';
  });
}

async function renderConfirmation() {
  const order = readStorage(window.CarePlusPageState.session, ORDER_KEY, null);
  const pendingTitle = byId('confirmation-pending-title');
  const pendingMessage = byId('confirmation-pending-message');
  if (!order) { pendingTitle.textContent = t("noRecentOrder"); pendingMessage.textContent = t("startShoppingToOrder"); return; }
  try {
    const result = await CarePlusApi.request('/api/payments/paypal/store-status/' + encodeURIComponent(String(order.id).replace(/^s-/, '')));
    if (!result.succeeded) { pendingTitle.textContent = t("paymentPending"); pendingMessage.textContent = t("completePaymentToContinue"); return; }
  } catch { pendingTitle.textContent = t("paymentVerificationFailed"); pendingMessage.textContent = t("refreshWhenAvailable"); return; }
  byId('no-order').hidden = true; byId('confirmation-card').hidden = false;
  byId("order-reference").textContent = order.reference;
  byId("confirmed-items").innerHTML = order.items.map(({ product, quantity }) => `
    <article class="order-item confirmed-item"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(storeProduct(product).name)}" loading="lazy"><div class="order-item-copy"><strong>${escapeHtml(storeProduct(product).name)}</strong><span>${money(product.price)}  ${quantity}</span></div><strong class="order-item-subtotal">${money(product.price * quantity)}</strong></article>`).join("");
  byId("confirmed-subtotal").textContent = money(order.subtotal);
  byId("confirmed-delivery-fee").textContent = `${money(order.deliveryFee)} (${t(order.deliveryMethod === "express" ? "expressDelivery" : "standardDelivery")})`;
  byId("confirmed-total").textContent = money(order.total);
  const customer = order.customer;
  byId("delivery-details").innerHTML = `<dt>${t("fullName")}</dt><dd dir="auto">${escapeHtml(customer.fullName)}</dd><dt>${t("phoneNumber")}</dt><dd dir="ltr">${escapeHtml(customer.phone)}</dd><dt>${t("emailAddress")}</dt><dd dir="ltr">${escapeHtml(customer.email)}</dd><dt>${t("deliveryAddress")}</dt><dd dir="auto">${escapeHtml(customer.address)}, ${escapeHtml(customer.area)}, ${escapeHtml(customer.city)}</dd>${customer.instructions ? `<dt>${t("deliveryInstructions")}</dt><dd dir="auto">${escapeHtml(customer.instructions)}</dd>` : ""}`;
  byId("confirmed-payment").textContent = `${order.payment === "PayPal Sandbox" ? t("securePayPal") : order.payment} · ${t(order.paymentStatus === "Succeeded" ? "paymentSucceeded" : "paymentPending")}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

loadSharedPage();
if (isConfirmationPage()) {
  renderConfirmation();
} else {
  loadDraft();
  const account=window.CarePlusAuth?.currentAccount?.();
  const own=window.CarePlusData?.list('users').find(user=>String(user.id)===String(account?.id));
  if(own) for(const [field,value] of Object.entries({fullName:own.name,email:own.email,phone:own.phone,city:own.city,address:own.address})) {
    const input=byId('checkout-form').elements.namedItem(field);if(input && !input.value && value) input.value=value;
  }
  renderCheckoutItems();
  byId("order-items").addEventListener("click", event => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const id = String(button.dataset.id);
    const item = cart.find(entry => String(entry.product.id) === id);
    if (!item) return;
    if (button.dataset.action === "remove") cart = cart.filter(entry => String(entry.product.id) !== id);
    if (button.dataset.action === "increase") item.quantity += 1;
    if (button.dataset.action === "decrease") { item.quantity -= 1; if (item.quantity <= 0) cart = cart.filter(entry => String(entry.product.id) !== id); }
    saveCart(); renderCheckoutItems();
  });
  document.querySelectorAll('input[name="delivery"]').forEach(input => input.addEventListener("change", () => { updateTotals(); saveDraft(); }));
  byId("checkout-form").addEventListener("input", event => {
    if (event.target.name) setFieldError(event.target, "");
    if (event.target.name) saveDraft();
  });
  byId("checkout-form").addEventListener("change", event => { if (event.target.name) saveDraft(); });
  byId("checkout-form").addEventListener("submit", submitOrder);
}
window.addEventListener("nabda:languagechanged", () => {
  if (isConfirmationPage()) renderConfirmation();
  else { renderCheckoutItems(); updateTotals(); }
});
