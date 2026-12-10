const CART_KEY = "careplusCart";
const DRAFT_KEY = "careplusCheckoutDraft";
const ORDER_KEY = "careplusLatestOrder";
const DELIVERY_FEES = { standard: 2.5, express: 5.0 };
const money = amount => `JOD ${Number(amount || 0).toFixed(2)}`;
const byId = id => document.getElementById(id);

function readStorage(storage, key, fallback) {
  try { return JSON.parse(storage.getItem(key)) || fallback; } catch { return fallback; }
}
let cart = readStorage(window.CarePlusPageState.values, CART_KEY, []);
cart = Array.isArray(cart) ? cart.filter(item => item?.product?.id && Number(item.quantity) > 0) : [];

function saveCart() {
  window.CarePlusPageState.values.setItem(CART_KEY, JSON.stringify(cart));
}

function loadSharedPage() {
  fetch("../../Nav/index.html").then(response => response.text()).then(html => {
    byId("nav-container").innerHTML = html;
    document.querySelectorAll("#nav-container a[href^='../']").forEach(link => link.href = `../${link.getAttribute("href")}`);
    const storeLink = [...document.querySelectorAll("#nav-container nav a")].find(link => link.textContent.trim() === "Medical Store");
    if (storeLink) { storeLink.href = "/Store/index.html"; storeLink.classList.add("active"); }
  }).catch(error => console.error("Could not load CarePlus navigation:", error));
  fetch("../../Footer/index.html?v=footer-hearts-removed-1").then(response => response.text()).then(html => {
    byId("footer-container").innerHTML = html;
    document.querySelectorAll("#footer-container a[href^='../']").forEach(link => link.href = `../${link.getAttribute("href")}`);
    const storeLink = [...document.querySelectorAll("#footer-container a")].find(link => link.textContent.trim() === "Medical Store");
    if (storeLink) storeLink.href = "/Store/index.html";
  }).catch(error => console.error("Could not load CarePlus footer:", error));
}

function isConfirmationPage() { return window.location.pathname.toLowerCase().endsWith("confirmation.html"); }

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
        <img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy">
        <div class="order-item-copy"><strong>${escapeHtml(product.name)}</strong><span>${money(product.price)} each</span>
          <div class="order-item-controls"><button type="button" data-action="decrease" data-id="${product.id}" aria-label="Decrease ${escapeHtml(product.name)} quantity">-</button><span>${quantity}</span><button type="button" data-action="increase" data-id="${product.id}" aria-label="Increase ${escapeHtml(product.name)} quantity">+</button><button class="remove-item" type="button" data-action="remove" data-id="${product.id}">Remove</button></div>
        </div><strong class="order-item-subtotal">${money(product.price * quantity)}</strong>
      </article>`).join("");
  }
  updateTotals();
}

function updateTotals() {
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
  if (draft.payment) {
    const choice = document.querySelector(`input[name="payment"][value="${draft.payment}"]`);
    if (choice) {
      choice.checked = true;
      byId("card-entry").hidden = choice.value !== "card";
    }
  }
}

function saveDraft() {
  const draft = Object.fromEntries([...document.querySelectorAll("#checkout-form [name]")].filter(field => field.type !== "radio").map(field => [field.name, field.value]));
  draft.delivery = document.querySelector('input[name="delivery"]:checked')?.value || "standard";
  draft.payment = document.querySelector('input[name="payment"]:checked')?.value || "card";
  window.CarePlusPageState.session.setItem(DRAFT_KEY, JSON.stringify(draft));
}

function setFieldError(field, message) {
  const cardErrorKey = field.matches("[data-card-number]") ? "cardNumber"
    : field.matches("[data-card-name]") ? "cardName"
      : field.matches("[data-card-expiry]") ? "cardExpiry"
        : field.matches("[data-card-cvv]") ? "cardCvv" : "";
  const error = document.querySelector(`[data-error="${field.name || cardErrorKey}"]`);
  if (error) error.textContent = message;
  field.setAttribute("aria-invalid", message ? "true" : "false");
}

function validateForm() {
  let firstInvalid = null;
  const fields = [...document.querySelectorAll("#checkout-form [required]")];
  for (const field of fields) {
    let message = "";
    if (!field.value.trim()) message = "This field is required.";
    else if (field.name === "fullName" && field.value.trim().length < 3) message = "Enter your full name.";
    else if (field.name === "email" && !field.validity.valid) message = "Enter a valid email address.";
    else if (field.name === "phone" && !/^(?:\+962|00962|0)?7[789]\d{7}$/.test(field.value.replace(/[\s-]/g, ""))) message = "Enter a valid Jordanian mobile number.";
    else if (field.name === "address" && field.value.trim().length < 8) message = "Please enter a complete delivery address.";
    else if (field.matches("[data-card-number]") && (field.value.replace(/\D/g, "").length < 12 || field.value.replace(/\D/g, "").length > 19)) message = "Enter a valid card number.";
    else if (field.matches("[data-card-name]") && field.value.trim().length < 2) message = "Enter the name shown on the card.";
    else if (field.matches("[data-card-expiry]")) {
      const match = field.value.trim().match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
      if (!match) message = "Enter the expiry date as MM/YY.";
      else {
        const expiryMonth = Number(match[1]); const expiryYear = 2000 + Number(match[2]); const now = new Date();
        if (expiryYear < now.getFullYear() || (expiryYear === now.getFullYear() && expiryMonth < now.getMonth() + 1)) message = "This card expiry date has passed.";
      }
    }
    else if (field.matches("[data-card-cvv]") && !/^\d{3,4}$/.test(field.value)) message = "Enter a 3 or 4 digit security code.";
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
    formMessage.textContent = "Your cart is empty. Add a product before checkout.";
    formMessage.hidden = false;
    return;
  }
  if (!validateForm()) return;
  const placeOrderButton = byId("place-order");
  placeOrderButton.disabled = true;
  placeOrderButton.classList.add("is-processing");
  placeOrderButton.setAttribute("aria-busy", "true");
  placeOrderButton.querySelector(".place-order-label").textContent = "Processing";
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
  const sharedOrder = (await window.CarePlusData?.createAsync("orders", {
    reference: order.reference, customerName: order.customer.fullName, items: order.items, customer: order.customer,
    userId: orderOwner?.id || "",
    deliveryMethod, deliveryFee, payment: order.payment, paymentStatus: "Pending", paymentVerified: false, subtotal, total: order.total,
    placedAt: order.placedAt, status: "Placed", source: "store-checkout"
  }));
  if (!sharedOrder) {
    formMessage.textContent = "Your order could not be saved. Please try again.";
    formMessage.hidden = false;
    placeOrderButton.disabled = false;
    placeOrderButton.classList.remove("is-processing");
    placeOrderButton.removeAttribute("aria-busy");
    placeOrderButton.querySelector(".place-order-label").textContent = "Place Order";
    return;
  }
  order.id = sharedOrder.id;
  order.reference=sharedOrder.reference;
  order.total=Number(sharedOrder.total);
  order.subtotal=Number(sharedOrder.subtotal);
  order.deliveryFee=Number(sharedOrder.deliveryFee);
  order.items=sharedOrder.items.map(item => ({product:{...cart.find(entry=>String(entry.product.id)===String(item.id))?.product,id:item.id,name:item.name,price:Number(item.price)},quantity:item.quantity}));
  window.CarePlusPageState.session.setItem(ORDER_KEY, JSON.stringify(order));
  window.CarePlusPageState.session.removeItem(DRAFT_KEY);
  window.CarePlusPageState.values.removeItem(CART_KEY);
  // Keep demo card data only in the current form interaction; never store it with an order.
  document.querySelectorAll("[data-card-number], [data-card-name], [data-card-expiry], [data-card-cvv]").forEach(field => { field.value = ""; });
  try { await window.CarePlusPageState.flush(); } catch(error) { formMessage.hidden=false;formMessage.textContent='Your order was placed, but confirmation details could not be saved. View it in your profile.';return; }
  window.setTimeout(() => { window.location.href = "confirmation.html"; }, 850);
}

function renderConfirmation() {
  const order = readStorage(window.CarePlusPageState.session, ORDER_KEY, null);
  if (!order) { byId("confirmation-card").hidden = true; byId("no-order").hidden = false; return; }
  byId("order-reference").textContent = order.reference;
  byId("confirmed-items").innerHTML = order.items.map(({ product, quantity }) => `
    <article class="order-item confirmed-item"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy"><div class="order-item-copy"><strong>${escapeHtml(product.name)}</strong><span>${money(product.price)}  ${quantity}</span></div><strong class="order-item-subtotal">${money(product.price * quantity)}</strong></article>`).join("");
  byId("confirmed-subtotal").textContent = money(order.subtotal);
  byId("confirmed-delivery-fee").textContent = `${money(order.deliveryFee)} (${order.deliveryMethod === "express" ? "Express" : "Standard"})`;
  byId("confirmed-total").textContent = money(order.total);
  const customer = order.customer;
  byId("delivery-details").innerHTML = `<dt>Name</dt><dd>${escapeHtml(customer.fullName)}</dd><dt>Phone</dt><dd>${escapeHtml(customer.phone)}</dd><dt>Email</dt><dd>${escapeHtml(customer.email)}</dd><dt>Address</dt><dd>${escapeHtml(customer.address)}, ${escapeHtml(customer.area)}, ${escapeHtml(customer.city)}</dd>${customer.instructions ? `<dt>Instructions</dt><dd>${escapeHtml(customer.instructions)}</dd>` : ""}`;
  byId("confirmed-payment").textContent = `${order.payment} · ${order.paymentStatus || "Pending"}`;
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
  const cardEntry = byId("card-entry");
  document.querySelectorAll('input[name="payment"]').forEach(input => input.addEventListener("change", () => {
    cardEntry.hidden = input.value !== "card" || !input.checked;
    saveDraft();
  }));
  byId("card-entry")?.addEventListener("input", event => {
    const field = event.target;
    if (field.matches("[data-card-number]")) field.value = field.value.replace(/\D/g, "").slice(0, 16).replace(/(.{4})/g, "$1 ").trim();
    if (field.matches("[data-card-expiry]")) {
      const digits = field.value.replace(/\D/g, "").slice(0, 4);
      field.value = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
    }
    if (field.matches("[data-card-cvv]")) field.value = field.value.replace(/\D/g, "").slice(0, 4);
  });
  byId("checkout-form").addEventListener("input", event => {
    if (event.target.name || event.target.matches("[data-card-number], [data-card-name], [data-card-expiry], [data-card-cvv]")) setFieldError(event.target, "");
    if (event.target.name) saveDraft();
  });
  byId("checkout-form").addEventListener("change", event => { if (event.target.name) saveDraft(); });
  byId("checkout-form").addEventListener("submit", submitOrder);
}
