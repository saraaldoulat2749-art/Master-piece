const api = window.CarePlusPharmacy;
const params = new URLSearchParams(location.search);
const pharmacy = api.get(params.get("pharmacyId"));
const medicineId = params.get("medicineId");
const initialIds = (params.get('medicineIds') || medicineId || '').split(',').filter(Boolean);
const available = (pharmacy?.inventory || []).filter(item => item.available !== false && Number(item.quantity) > 0 && !api.isExpired(item));
const initialMedicine = available.find(item => initialIds.includes(String(item.id)));
if (initialMedicine && pharmacy) {
  const query = `medicine=${encodeURIComponent(available.filter(item => initialIds.includes(String(item.id))).map(item => item.name).join(', '))}&area=${encodeURIComponent(pharmacy.area || pharmacy.city || "")}`;
  const links = [...document.querySelectorAll(".order-progress .order-step-number")];
  if (links[0]) links[0].href = `index.html?${query}`;
  if (links[1]) links[1].href = `results.html?${query}`;
  if (links[2]) links[2].href = `order.html?pharmacyId=${encodeURIComponent(pharmacy.id)}&medicineIds=${encodeURIComponent(initialIds.join(','))}`;
}
const orderReview = document.getElementById("orderReview");
const orderUnavailable = document.getElementById("orderUnavailable");
const form = document.getElementById("medicineOrderForm");
const feedback = document.getElementById("orderFeedback");
const submitButton = form.querySelector(".order-submit");
let idempotencyKey = globalThis.crypto?.randomUUID?.() || `order-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const selected = new Map(available.filter(item => initialIds.includes(String(item.id))).map(item => [String(item.id), 1]));
let selectedDeliveryFee=null, selectedDeliveryDistance=null, selectedDeliveryCategory='';

function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }
function showUnavailable(message) {
  orderUnavailable.hidden = false;
  orderReview.hidden = true;
  document.getElementById("orderErrorMessage").textContent = message;
}
function selectedLines() {
  return [...selected].map(([medicineId, quantity]) => ({ medicineId, quantity }));
}
function renderSelected() {
  document.getElementById('orderItems').innerHTML = selectedLines().map(line => {
    const item = available.find(item => String(item.id) === line.medicineId);
    return `<div class="medicine-order-item" data-medicine-id="${escapeHtml(item.id)}"><div class="medicine-selected-name"><strong>${escapeHtml(item.name)}</strong><small>JOD ${Number(item.price).toFixed(2)} each &middot; ${Number(item.quantity)} available</small></div><label class="medicine-line-quantity">Quantity<input type="number" min="1" max="${Math.min(99, Number(item.quantity))}" step="1" value="${line.quantity}" aria-label="Quantity for ${escapeHtml(item.name)}"></label><button type="button" class="medicine-remove" data-remove-medicine="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(item.name)}">&times;</button></div>`;
  }).join('') || '<p class="medicine-empty-basket">No medicines selected. Search below to add a medicine.</p>';
}
function renderMedicineSearch() {
  const query = document.getElementById('addMedicineSearch').value.trim().toLowerCase().replace(/\s+/g, '');
  const results = document.getElementById('addMedicineResults');
  const status = document.getElementById('addMedicineStatus');
  results.replaceChildren(); results.hidden = !query; status.textContent = '';
  if (!query) return;
  const matches = available.filter(item => !selected.has(String(item.id)) && item.name.toLowerCase().replace(/\s+/g, '').includes(query));
  results.innerHTML = matches.slice(0, 6).map(item => `<button type="button" data-add-medicine="${escapeHtml(item.id)}"><span><strong>${escapeHtml(item.name)}</strong><small>JOD ${Number(item.price).toFixed(2)} &middot; ${Number(item.quantity)} available</small></span><b>+ Add</b></button>`).join('');
  status.textContent = !matches.length ? 'No matching medicines to add.' : matches.length > 6 ? `${matches.length} matches. Showing the first 6; type more to narrow your search.` : `${matches.length} medicine(s) found.`;
}
function updateSummary() {
  const lines = selectedLines();
  const valid = lines.length && lines.every(line => { const item = available.find(item => String(item.id) === line.medicineId); return item && Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= Math.min(99, Number(item.quantity)); });
  const subtotal = Math.round(lines.reduce((sum, line) => sum + Number(available.find(item => String(item.id) === line.medicineId)?.price || 0) * Math.max(0, line.quantity || 0), 0) * 100) / 100;
  const depositRate = 20;
  const commission = Math.round(subtotal * depositRate) / 100;
  const lat = Number(document.getElementById("deliveryLatitude").value), lon = Number(document.getElementById("deliveryLongitude").value);
  const delivery = Number.isFinite(selectedDeliveryFee) ? selectedDeliveryFee : NaN;
  document.getElementById("orderDeliveryLabel").textContent = "Delivery";
  document.getElementById("orderCommission").textContent = `JOD ${commission.toFixed(2)}`;
  if (!Number.isFinite(delivery)) { document.getElementById("orderDelivery").textContent = "Select location"; document.getElementById("orderTotal").textContent = "Select location"; feedback.textContent = "Use your current location to calculate delivery."; }
  const total = Math.round((subtotal + commission + delivery) * 100) / 100;
  document.getElementById("orderUnitPrice").textContent = String(lines.length);
  document.getElementById("orderSubtotal").textContent = `JOD ${subtotal.toFixed(2)}`;
  document.getElementById("orderCommissionRate").textContent = depositRate;
  document.getElementById("orderCommission").textContent = `JOD ${commission.toFixed(2)}`;
  if (Number.isFinite(delivery)) { document.getElementById("orderDelivery").textContent = `JOD ${delivery.toFixed(2)}`; document.getElementById("orderTotal").textContent = `JOD ${(commission + delivery).toFixed(2)}`; }
  const submitButton = document.querySelector(".order-submit");
  const hasAddress = document.getElementById("deliveryAddress").value.trim().length >= 8;
  const hasValidPhone = document.getElementById("deliveryPhone").value.replace(/\D/g, "").length >= 7;
  submitButton.disabled = !hasAddress || !hasValidPhone || !valid || !Number.isFinite(lat) || !Number.isFinite(lon);
  feedback.classList.remove("error");
  feedback.textContent = !valid ? 'Select at least one medicine and enter quantities within available stock.' : hasAddress && hasValidPhone
    ? "Your request goes to the pharmacy first. You can pay the 20% CarePlus deposit after it accepts. Medicine and delivery are paid in cash on delivery."
    : `To enable the button, ${[
        !hasAddress ? "enter a delivery address with at least 8 characters" : "",
        !hasValidPhone ? "enter a contact phone with at least 7 digits" : ""
      ].filter(Boolean).join(" and ")}.`;
}

const customer = api.currentCustomer();
api.loadDeliveryOptions().then(() => updateSummary());
if (!customer) showUnavailable("Please sign in with a customer account to place a medicine order.");
else if (!api.isActivePharmacy(pharmacy) || !initialMedicine || pharmacy.open === false) showUnavailable("This pharmacy or medicine is no longer available. Search again for current stock.");
else {
  orderReview.hidden = false;
  document.getElementById("orderPharmacyName").textContent = pharmacy.name;
  document.getElementById("orderPharmacyInfo").textContent = `${pharmacy.address || pharmacy.area} · ${pharmacy.phone || "Contact details unavailable"}`;
  renderSelected();
  updateSummary();
}

document.getElementById('orderItems').addEventListener('input', event => {
  const row = event.target.closest('[data-medicine-id]');
  if (row) selected.set(row.dataset.medicineId, Number(event.target.value));
  updateSummary();
});
document.getElementById('orderItems').addEventListener('click', event => {
  const remove = event.target.closest('[data-remove-medicine]');
  if (!remove) return;
  selected.delete(remove.dataset.removeMedicine); renderSelected(); renderMedicineSearch(); updateSummary();
});
document.getElementById('addMedicineSearch').addEventListener('input', renderMedicineSearch);
document.getElementById('addMedicineSearch').addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
document.getElementById('addMedicineResults').addEventListener('click', event => {
  const add = event.target.closest('[data-add-medicine]');
  if (!add || selected.has(add.dataset.addMedicine)) return;
  selected.set(add.dataset.addMedicine, 1);
  renderSelected(); document.getElementById('addMedicineSearch').value = ''; renderMedicineSearch(); updateSummary();
  document.getElementById('addMedicineSearch').focus();
});
document.getElementById("deliveryAddress").addEventListener("input", updateSummary);
document.getElementById("deliveryPhone").addEventListener("input", updateSummary);
const modal=document.getElementById("locationModal"), mapElement=document.getElementById("deliveryMap"), mapStatus=document.getElementById('mapStatus'), retryMap=document.getElementById('retryMap'), confirmLocation=document.getElementById('confirmLocation'); let map, marker, lastMapLocation=null, lastSearch='', locationSelected=false, mapMoving=false;
function showMapError(message){mapStatus.textContent=message;retryMap.hidden=false;confirmLocation.disabled=true;}
function setMapLocation(lat,lon,confirmed=true){ if(!globalThis.L){showMapError('Map library could not be loaded. Check your connection and retry.');return false;} if(!Number.isFinite(lat)||!Number.isFinite(lon)){showMapError('Choose a location using GPS or address search.');return false;} lastMapLocation={lat,lon}; locationSelected=confirmed; retryMap.hidden=true; confirmLocation.disabled=!confirmed; if(!map){map=L.map(mapElement,{zoomControl:true,attributionControl:true}).setView([lat,lon],15);const tiles=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',crossOrigin:true});tiles.on('load',()=>{retryMap.hidden=true;});tiles.on('tileerror',()=>showMapError('Map tiles could not be loaded. Check your connection and retry.'));tiles.addTo(map);const pin=L.divIcon({className:'careplus-map-pin',html:'<span aria-hidden="true"></span>',iconSize:[24,34],iconAnchor:[12,34]});marker=L.marker([lat,lon],{icon:pin,draggable:false}).addTo(map);map.on('moveend',()=>{const c=map.getCenter();marker.setLatLng(c);lastMapLocation={lat:c.lat,lon:c.lng};if(!mapMoving){locationSelected=true;confirmLocation.disabled=false;mapStatus.textContent=`Selected ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;}});} else {mapMoving=true;map.setView([lat,lon],15);mapMoving=false;marker.setLatLng([lat,lon]);mapStatus.textContent=confirmed?`Selected ${lat.toFixed(5)}, ${lon.toFixed(5)}`:'Move the map or use GPS/search to choose a location.';} setTimeout(()=>map?.invalidateSize(),0); return true;}
function initializeMap(){const lat=Number(document.getElementById('deliveryLatitude').value),lon=Number(document.getElementById('deliveryLongitude').value);if(Number.isFinite(lat)&&Number.isFinite(lon)&&lat!==0&&lon!==0)setMapLocation(lat,lon,true);else setMapLocation(31.9539,35.9106,false);setTimeout(()=>map?.invalidateSize(),150);}
document.getElementById("openLocationPicker").addEventListener("click",()=>{modal.hidden=false;retryMap.hidden=true;requestAnimationFrame(initializeMap);});
const mapVisibilityObserver=new MutationObserver(()=>{if(!modal.hidden){requestAnimationFrame(()=>{initializeMap();map?.invalidateSize();});}});
mapVisibilityObserver.observe(modal,{attributes:true,attributeFilter:['hidden']});
if(!modal.hidden) requestAnimationFrame(initializeMap);
document.getElementById("closeLocationPicker").addEventListener("click",()=>modal.hidden=true);
document.getElementById("useMyCurrentLocation").addEventListener("click",()=>{if(!navigator.geolocation){showMapError('Location is unavailable in this browser.');return;}mapStatus.textContent='Requesting permission…';navigator.geolocation.getCurrentPosition(p=>setMapLocation(p.coords.latitude,p.coords.longitude),e=>{showMapError(e.code===1?'Location permission was denied.':e.code===3?'Location request timed out.':'Unable to determine your location.');},{enableHighAccuracy:true,timeout:10000,maximumAge:0});});
document.getElementById("locationSearch").addEventListener("change",async event=>{const q=event.target.value.trim();if(!q)return;lastSearch=q;mapStatus.textContent='Searching address…';retryMap.hidden=true;try{const response=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`,{headers:{Accept:'application/json'}});if(!response.ok)throw new Error('Address provider is unavailable.');const rows=await response.json();if(!rows.length)throw new Error('Address not found.');if(setMapLocation(Number(rows[0].lat),Number(rows[0].lon)))mapStatus.textContent=rows[0].display_name;}catch(error){showMapError(error.message||'Address search failed.');}});
retryMap.addEventListener('click',()=>{if(lastSearch)document.getElementById('locationSearch').dispatchEvent(new Event('change'));else initializeMap();});
confirmLocation.addEventListener("click",async event=>{event.preventDefault();event.stopPropagation();if(!lastMapLocation||!map){mapStatus.textContent='Choose a location first.';return;}if(!pharmacy?.id){mapStatus.textContent='The selected pharmacy is missing.';return;}const c=map.getCenter(),lat=c.lat,lon=c.lng;document.getElementById('deliveryLatitude').value=lat;document.getElementById('deliveryLongitude').value=lon;const status=document.getElementById('locationStatus');status.textContent='Calculating delivery…';mapStatus.textContent='Calculating delivery…';confirmLocation.disabled=true;try{const q=await window.CarePlusApi.request(`/api/pharmacy/delivery-quote?pharmacyId=${encodeURIComponent(pharmacy.id)}&latitude=${lat}&longitude=${lon}`);selectedDeliveryFee=Number(q.deliveryFee);selectedDeliveryDistance=Number(q.distanceKm);selectedDeliveryCategory=q.category||'';const address=document.getElementById('deliveryAddress');const search=document.getElementById('locationSearch').value.trim();if(address&&!address.value.trim())address.value=search||`GPS location (${lat.toFixed(5)}, ${lon.toFixed(5)})`;status.textContent=`${selectedDeliveryDistance.toFixed(2)} km · ${selectedDeliveryCategory} · JOD ${selectedDeliveryFee.toFixed(2)}`;mapStatus.textContent=`Location confirmed · ${selectedDeliveryDistance.toFixed(2)} km · ${selectedDeliveryCategory}`;modal.hidden=true;updateSummary();}catch(e){const message=e?.message||'Delivery unavailable.';status.textContent=message;mapStatus.textContent=message;retryMap.hidden=false;confirmLocation.disabled=false;console.error('Delivery quote failed',e);}});
window.CarePlusPending = form.addEventListener("submit", async event => {
  event.preventDefault();
  if (submitButton.disabled || !pharmacy) return;
  submitButton.disabled = true;
  const result = (await api.createOrder({ pharmacyId: pharmacy.id, items: selectedLines(), deliveryAddress: document.getElementById("deliveryAddress").value, deliveryPhone: document.getElementById("deliveryPhone").value, deliveryLatitude:Number(document.getElementById("deliveryLatitude").value), deliveryLongitude:Number(document.getElementById("deliveryLongitude").value), idempotencyKey }));
  if (!result.ok) {
    feedback.textContent = result.error;
    feedback.classList.add("error");
    submitButton.disabled = false;
    return;
  }
  location.assign("../Profile/index.html?tab=orders");
});
