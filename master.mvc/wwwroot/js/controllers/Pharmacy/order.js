const pharmacyText = (key, options = {}) => window.NabdaI18n.customer(key, options);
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
  if (links[0]) links[0].href = `/Pharmacy/Search/Index?${query}`;
  if (links[1]) links[1].href = `/Pharmacy/Search/Results?${query}`;
  if (links[2]) links[2].href = `/Pharmacy/Orders/Create?pharmacyId=${encodeURIComponent(pharmacy.id)}&medicineIds=${encodeURIComponent(initialIds.join(','))}`;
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
    const stock = pharmacyText("eachStock", { price: window.NabdaI18n.formatCurrency(item.price), count: item.quantity });
    return `<div class="medicine-order-item" data-medicine-id="${escapeHtml(item.id)}"><div class="medicine-selected-name"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(stock)}</small></div><label class="medicine-line-quantity">${escapeHtml(pharmacyText("quantity"))}<input type="number" min="1" max="${Math.min(99, Number(item.quantity))}" step="1" value="${line.quantity}" aria-label="${escapeHtml(pharmacyText("quantityFor", { name: item.name }))}"></label><button type="button" class="medicine-remove" data-remove-medicine="${escapeHtml(item.id)}" aria-label="${escapeHtml(pharmacyText("removeMedicine", { name: item.name }))}">&times;</button></div>`;
  }).join('') || `<p class="medicine-empty-basket">${escapeHtml(pharmacyText("emptyBasket"))}</p>`;
}
function renderMedicineSearch() {
  const query = document.getElementById('addMedicineSearch').value.trim().toLowerCase().replace(/\s+/g, '');
  const results = document.getElementById('addMedicineResults');
  const status = document.getElementById('addMedicineStatus');
  results.replaceChildren(); results.hidden = !query; status.textContent = '';
  if (!query) return;
  const matches = available.filter(item => !selected.has(String(item.id)) && item.name.toLowerCase().replace(/\s+/g, '').includes(query));
  results.innerHTML = matches.slice(0, 6).map(item => `<button type="button" data-add-medicine="${escapeHtml(item.id)}"><span><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(pharmacyText("eachStock", { price: window.NabdaI18n.formatCurrency(item.price), count: item.quantity }))}</small></span><b>+ ${escapeHtml(pharmacyText("add"))}</b></button>`).join('');
  status.textContent = !matches.length ? pharmacyText("noMedicine") : pharmacyText(matches.length > 6 ? "moreMatches" : "medicineMatches", { count: matches.length });
}
function updateSummary() {
  const lines = selectedLines();
  const valid = lines.length && lines.every(line => { const item = available.find(item => String(item.id) === line.medicineId); return item && Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= Math.min(99, Number(item.quantity)); });
  const subtotal = Math.round(lines.reduce((sum, line) => sum + Number(available.find(item => String(item.id) === line.medicineId)?.price || 0) * Math.max(0, line.quantity || 0), 0) * 100) / 100;
  const depositRate = 20;
  const commission = Math.round(subtotal * depositRate) / 100;
  const latitudeValue = document.getElementById("deliveryLatitude").value;
  const longitudeValue = document.getElementById("deliveryLongitude").value;
  const hasLocation = latitudeValue !== '' && longitudeValue !== ''
    && Number.isFinite(Number(latitudeValue)) && Number.isFinite(Number(longitudeValue))
    && Number.isFinite(selectedDeliveryFee);
  const delivery = hasLocation ? selectedDeliveryFee : NaN;
  document.getElementById("orderDeliveryLabel").textContent = pharmacyText("delivery");
  document.getElementById("orderUnitPrice").textContent = String(lines.length);
  document.getElementById("orderSubtotal").textContent = `JOD ${subtotal.toFixed(2)}`;
  document.getElementById("orderCommissionRate").textContent = depositRate;
  document.getElementById("orderCommission").textContent = `JOD ${commission.toFixed(2)}`;
  document.getElementById("orderDelivery").textContent = hasLocation ? `JOD ${delivery.toFixed(2)}` : pharmacyText("selectLocation");
  document.getElementById("orderTotal").textContent = hasLocation ? `JOD ${(commission + delivery).toFixed(2)}` : pharmacyText("selectLocation");
  const hasAddress = document.getElementById("deliveryAddress").value.trim().length >= 8;
  const hasValidPhone = document.getElementById("deliveryPhone").value.replace(/\D/g, "").length >= 7;
  submitButton.disabled = !hasAddress || !hasValidPhone || !valid || !hasLocation;
  feedback.classList.remove("error");
  feedback.textContent = pharmacyText(!valid ? "validStock" : !hasAddress && !hasValidPhone ? "needBoth" : !hasAddress ? "needAddress" : !hasValidPhone ? "needPhone" : !hasLocation ? "needLocation" : "orderReady");
}

const customer = api.currentCustomer();
api.loadDeliveryOptions().then(() => updateSummary());
if (!customer) showUnavailable(pharmacyText("signInOrder"));
else if (!api.isActivePharmacy(pharmacy) || !initialMedicine || pharmacy.open === false) showUnavailable(pharmacyText("orderUnavailable"));
else {
  orderReview.hidden = false;
  document.getElementById("orderPharmacyName").textContent = pharmacy.name;
  document.getElementById("orderPharmacyInfo").textContent = `${pharmacy.address || pharmacy.area} · ${pharmacy.phone || pharmacyText("contactUnavailable")}`;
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
const modal=document.getElementById("locationModal"), mapElement=document.getElementById("deliveryMap"), mapStatus=document.getElementById('mapStatus'), retryMap=document.getElementById('retryMap'), confirmLocation=document.getElementById('confirmLocation');
let map, marker, lastMapLocation=null, lastSearch='', locationSelected=false, mapMoving=false;
mapStatus.textContent=pharmacyText('movePin');
document.getElementById('locationStatus').textContent=pharmacyText('chooseLocationNote');
function showMapError(message){mapStatus.textContent=message;retryMap.hidden=false;confirmLocation.disabled=!locationSelected;}
function selectMapPoint(lat,lon){
  lastMapLocation={lat,lon};
  locationSelected=true;
  marker.setLatLng([lat,lon]);
  confirmLocation.disabled=false;
  mapStatus.textContent=pharmacyText("selectedCoordinates",{lat:lat.toFixed(5),lon:lon.toFixed(5)});
}
function setMapLocation(lat,lon,confirmed=true){
  if(!globalThis.L){showMapError(pharmacyText("mapLibrary"));return false;}
  if(!Number.isFinite(lat)||!Number.isFinite(lon)){showMapError(pharmacyText("chooseGps"));return false;}
  lastMapLocation={lat,lon};
  locationSelected=confirmed;
  retryMap.hidden=true;
  confirmLocation.disabled=!confirmed;
  if(!map){
    map=L.map(mapElement,{zoomControl:true,attributionControl:true}).setView([lat,lon],15);
    const tiles=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors'});
    tiles.on('load',()=>{retryMap.hidden=true;});
    tiles.on('tileerror',()=>{mapStatus.textContent=pharmacyText("mapTiles");retryMap.hidden=false;});
    tiles.addTo(map);
    const pin=L.divIcon({className:'careplus-map-pin',html:'<span aria-hidden="true"></span>',iconSize:[24,34],iconAnchor:[12,34]});
    marker=L.marker([lat,lon],{icon:pin,draggable:false}).addTo(map);
    map.on('moveend',()=>{if(!mapMoving){const c=map.getCenter();selectMapPoint(c.lat,c.lng);}});
    map.on('click',event=>selectMapPoint(event.latlng.lat,event.latlng.lng));
  } else {
    mapMoving=true;
    map.setView([lat,lon],15);
    mapMoving=false;
    marker.setLatLng([lat,lon]);
  }
  mapStatus.textContent=confirmed?pharmacyText("selectedCoordinates",{lat:lat.toFixed(5),lon:lon.toFixed(5)}):pharmacyText("moveOrSearch");
  setTimeout(()=>map?.invalidateSize(),0);
  return true;
}
function initializeMap(){
  const lat=Number(document.getElementById('deliveryLatitude').value),lon=Number(document.getElementById('deliveryLongitude').value);
  if(Number.isFinite(lat)&&Number.isFinite(lon)&&lat!==0&&lon!==0)setMapLocation(lat,lon,true);
  else setMapLocation(31.9539,35.9106,false);
  setTimeout(()=>map?.invalidateSize(),150);
}
document.getElementById("openLocationPicker").addEventListener("click",()=>{modal.hidden=false;retryMap.hidden=true;requestAnimationFrame(initializeMap);});
document.getElementById("closeLocationPicker").addEventListener("click",()=>modal.hidden=true);
document.getElementById("useMyCurrentLocation").addEventListener("click",()=>{if(!navigator.geolocation){showMapError(pharmacyText("locationUnavailable"));return;}mapStatus.textContent=pharmacyText("requestingPermission");navigator.geolocation.getCurrentPosition(p=>setMapLocation(p.coords.latitude,p.coords.longitude),e=>{showMapError(e.code===1?pharmacyText("permissionDenied"):e.code===3?pharmacyText("locationTimeout"):pharmacyText("locationError"));},{enableHighAccuracy:true,timeout:10000,maximumAge:0});});
async function searchMapAddress(){
  const q=document.getElementById('locationSearch').value.trim();
  if(!q)return;
  lastSearch=q;
  mapStatus.textContent=pharmacyText("searchingAddress");
  retryMap.hidden=true;
  try{
    const response=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`,{headers:{Accept:'application/json'}});
    if(!response.ok)throw new Error(pharmacyText("addressProvider"));
    const rows=await response.json();
    if(!rows.length)throw new Error(pharmacyText("addressNotFound"));
    if(setMapLocation(Number(rows[0].lat),Number(rows[0].lon)))mapStatus.textContent=rows[0].display_name;
  }catch(error){showMapError(error.message||pharmacyText("addressFailed"));}
}
const locationSearch=document.getElementById('locationSearch');
locationSearch.addEventListener('change',searchMapAddress);
locationSearch.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();searchMapAddress();}});
retryMap.addEventListener('click',()=>{if(lastSearch)searchMapAddress();else initializeMap();});
confirmLocation.addEventListener("click",async event=>{
  event.preventDefault();
  event.stopPropagation();
  if(!locationSelected||!lastMapLocation||!map){mapStatus.textContent=pharmacyText("chooseFirst");return;}
  if(!pharmacy?.id){mapStatus.textContent=pharmacyText("missingPharmacy");return;}
  const {lat,lon}=lastMapLocation;
  const status=document.getElementById('locationStatus');
  status.textContent=pharmacyText("calculatingDelivery");
  mapStatus.textContent=pharmacyText("calculatingDelivery");
  confirmLocation.disabled=true;
  try{
    const q=await window.CarePlusApi.request(`/api/pharmacy/delivery-quote?pharmacyId=${encodeURIComponent(pharmacy.id)}&latitude=${lat}&longitude=${lon}`);
    selectedDeliveryFee=Number(q.deliveryFee);
    selectedDeliveryDistance=Number(q.distanceKm);
    selectedDeliveryCategory=q.category||'';
    document.getElementById('deliveryLatitude').value=lat;
    document.getElementById('deliveryLongitude').value=lon;
    const address=document.getElementById('deliveryAddress');
    const search=locationSearch.value.trim();
    if(address&&!address.value.trim())address.value=search||pharmacyText("gpsLocation", { lat: lat.toFixed(5), lon: lon.toFixed(5) });
    status.textContent=pharmacyText("deliveryResult", { distance: selectedDeliveryDistance.toFixed(2), category: selectedDeliveryCategory, price: window.NabdaI18n.formatCurrency(selectedDeliveryFee) });
    mapStatus.textContent=pharmacyText("locationResult", { distance: selectedDeliveryDistance.toFixed(2), category: selectedDeliveryCategory });
    modal.hidden=true;
    updateSummary();
  }catch(e){
    const outsideRange=e?.status===422 && /outside the delivery range/i.test(e.message||'');
    const noPharmacyLocation=e?.status===422 && /pharmacy location is not configured/i.test(e.message||'');
    const message=outsideRange?pharmacyText('outsideDeliveryRange'):noPharmacyLocation?pharmacyText('pharmacyLocationMissing'):e?.message||pharmacyText("deliveryUnavailable");
    status.textContent=message;
    mapStatus.textContent=message;
    retryMap.hidden=outsideRange||noPharmacyLocation;
    confirmLocation.disabled=false;
    console.error('Delivery quote failed',e);
  }
});
form.addEventListener("submit", async event => {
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
  location.assign("/Patient/Profile/Index?tab=orders");
});

window.addEventListener("nabda:languagechanged", () => { if (!orderReview.hidden) { renderSelected(); renderMedicineSearch(); updateSummary(); } });
