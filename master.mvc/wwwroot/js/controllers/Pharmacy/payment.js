const api = window.CarePlusPharmacy;
const orderId = new URLSearchParams(location.search).get("orderId");
const order = window.CarePlusData.get("orders", orderId);
if (order) {
  const item = order.items?.[0] || {};
  const pharmacy = window.CarePlusPharmacy.get(order.pharmacyId);
  const query = `medicine=${encodeURIComponent(item.name || "")}&area=${encodeURIComponent(pharmacy?.area || pharmacy?.city || "")}`;
  const links = [...document.querySelectorAll(".order-progress .order-step-number")];
  if (links[0]) links[0].href = `/Pharmacy/Search/Index?${query}`;
  if (links[1]) links[1].href = `/Pharmacy/Search/Results?${query}`;
  if (links[2]) links[2].href = `/Pharmacy/Orders/Create?pharmacyId=${encodeURIComponent(order.pharmacyId)}&medicineId=${encodeURIComponent(item.medicineId || "")}`;
  if (links[4]) links[4].href = `/Pharmacy/Payments/Index?orderId=${encodeURIComponent(order.id)}`;
}
const customer = api.currentCustomer();
const card = document.getElementById("paymentCard");
const unavailable = document.getElementById("paymentUnavailable");
const message = document.getElementById("demoPaymentMessage");
const button = document.getElementById("paypalCheckoutButton");
const money = value => `JOD ${Number(value || 0).toFixed(2)}`;

function unavailableMessage(text) {
  unavailable.hidden = false;
  document.getElementById("paymentErrorText").textContent = text;
  card.hidden = true;
}

if (!order || order.source !== "pharmacy-order" || !customer || String(order.userId) !== customer.userId) {
  unavailableMessage("This payment page is only available to the customer who placed the order.");
} else if (order.status !== "Accepted" || order.paymentStatus !== "Pending") {
  unavailableMessage(`This order cannot be paid in its current state (${order.paymentStatus || order.status}).`);
} else {
  card.hidden = false;
  const total = Number(order.totalAmount ?? order.total ?? 0);
  const deposit = Math.round(total * 20) / 100;
  document.getElementById("paymentOrderRef").textContent = order.reference || order.id;
  document.getElementById("paymentPharmacy").textContent = order.pharmacyName || "Pharmacy";
  document.getElementById("paymentItems").textContent = (order.items || []).map(line => `${line.name} × ${line.quantity}`).join(", ");
  document.getElementById("paymentSubtotal").textContent = money(order.subtotal ?? order.total);
  document.getElementById("paymentCommission").textContent = money(deposit);
  document.getElementById("paymentDeliveryLabel").textContent = `Delivery · ${order.deliveryZoneLabel || api.deliveryZoneLabel(order.deliveryZone)}`;
  document.getElementById("paymentDelivery").textContent = money(order.deliveryFee);
  document.getElementById("paymentTotal").textContent = money(deposit);
  document.getElementById("paymentBalance").textContent = money(Math.max(0, total - deposit));
  message.textContent = "Your 20% deposit is calculated by Nabda | نبضة. PayPal Sandbox will show the final server verified amount.";
  button.hidden = false;
}
