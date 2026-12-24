window.CarePlusPending = (async () => {
const escapeStoreHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;", "'":"&#39;"})[character]);
const collections = [
  { id: "medical-devices", categories: ["Medical Devices"] },
  { id: "first-aid", categories: ["First Aid"] },
  { id: "mobility", categories: ["Mobility", "Mobility Aids", "Orthopedic Supports", "Physiotherapy"] },
  { id: "medical-supplies", categories: ["Medical Supplies", "Vitamins", "Wellness"] },
  { id: "respiratory", categories: ["Respiratory Care"] },
  { id: "mother-baby", categories: ["Baby Care", "Mother & Baby Care"] },
  { id: "home-healthcare", categories: ["Home Care", "Home Care Equipment", "Home Healthcare"] },
  { id: "personal-care", categories: ["Personal Care", "Hygiene", "Skincare", "Personal Care & Hygiene"] }
];
const normalizeCollectionText = value => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function collectionForProduct(product, category) {
  const name = normalizeCollectionText(product.name);
  const categoryName = normalizeCollectionText(category?.name);
  const matching = collections.find(collection => collection.categories.some(item => normalizeCollectionText(item) === categoryName));
  // Keep baby products together, including baby-specific respiratory equipment.
  if (matching?.id === "mother-baby") return matching.id;
  if (/\b(nebulizer|nebuliser|inhaler|cpap|respiratory|oxygen concentrator)\b/.test(name)) return "respiratory";
  if (/\b(gloves|face masks?|hand sanitizer|hand sanitiser|disinfectant|medical wipes)\b/.test(name)) return "medical-supplies";
  if (/\b(hot and cold pack|cold pack|ice pack)\b/.test(name)) return "first-aid";
  return matching?.id || "medical-supplies";
}

const PRODUCTS_PER_PAGE = 9;
const favoritesStorageKey = "careplusStoreFavorites";
let currentProductPage = 1;
let favoriteProducts = new Set();
try { favoriteProducts = new Set(JSON.parse(window.CarePlusPageState.values.getItem(favoritesStorageKey) || "[]").map(String)); } catch {}

let products = [];

const cartStorageKey = "careplusCart";
function loadCart() {
  try {
    const saved = JSON.parse(window.CarePlusPageState.values.getItem(cartStorageKey) || "[]");
    return new Map(saved.map(item => {
      const id = String(item.product?.id ?? item.id);
      const product = products.find(entry => String(entry.id) === id) || item.product;
      const quantity = Math.max(1, Number(item.quantity) || 1);
      return product ? [id, { product, quantity }] : null;
    }).filter(Boolean));
  } catch { return new Map(); }
}
const cart = loadCart();
let toastTimer;
const $ = selector => document.querySelector(selector);
const storeText = (key, options) => window.NabdaI18n?.t(key, options) || key;
const storeProduct = product => window.NabdaI18n?.storeProduct(product) || product;
const collectionLabel = id => storeText("collections." + id + ".name");
const collectionDescription = id => storeText("collections." + id + ".description");
const money = value => new Intl.NumberFormat(document.documentElement.lang === "ar" ? "ar-JO-u-nu-latn" : "en-JO", { style: "currency", currency: "JOD", currencyDisplay: "code", minimumFractionDigits: 2 }).format(Number(value) || 0);
const missingProductImage = "/images/store/products/image-unavailable.svg";
function collectionIcon(id) {
  let path = '<path d="M4 7h16v13H4zM8 7V4h8v3m-4 3v7m-3-3.5h6"/>';
  if (id === "mobility") path = '<circle cx="9" cy="16" r="4"/><path d="M10 5v7h6l3 6h2M10 8h6"/>';
  else if (id === "mother-baby") path = '<circle cx="12" cy="12" r="8"/><path d="M9 13c2 3 4 3 6 0M9 9h.1m6 0h.1M12 4c2 2 2 3 0 4"/>';
  else if (id === "personal-care") path = '<path d="M12 3c-3 5-7 8-7 12a7 7 0 0 0 14 0c0-4-4-7-7-12Z"/>';
  else if (id === "home-healthcare") path = '<path d="m3 11 9-8 9 8m-16-1v10h14V10m-10 10v-7h6v7"/>';
  else if (id === "first-aid") path = '<path d="M3 7h18v13H3zM8 7V4h8v3m-4 3v7m-3.5-3.5h7"/>';
  else if (id === "medical-devices") path = '<path d="M3 12h4l2-6 4 13 3-8 2 1h3"/>';
  else if (id === "respiratory") path = '<path d="M3 9h12a3 3 0 1 0-3-3M3 13h16a2 2 0 1 1-2 2M3 17h8"/>';
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>';
}

async function loadCatalog() {
  const grid = $("#product-grid");
  grid.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/store/catalog");
    if (!response.ok) throw new Error(storeText("catalogUnavailable"));
    const catalog = await response.json();
    const categories = new Map((catalog.categories || []).map(category => [String(category.id), category]));
    products = (catalog.products || []).map(product => ({
      ...product,
      collection: collectionForProduct(product, categories.get(String(product.category))),
      image: product.image || product.fallbackImage || missingProductImage
    }));
    cart.forEach((item, id) => { const current = products.find(product => String(product.id) === String(id)); if (current) item.product = current; else cart.delete(id); });
    renderCategories(); renderProducts(); renderCart();
  } catch (error) {
    if (error.name === "AbortError") return;
    console.error("Could not load store catalog:", error);
    grid.innerHTML = `<div class="empty-state"><strong>${escapeStoreHtml(storeText("catalogUnavailable"))}</strong><span>${escapeStoreHtml(storeText("tryAgainShortly"))}</span><button type="button" class="clear-filters" data-retry-catalog>${escapeStoreHtml(window.NabdaI18n?.t("buttons.retry", {ns: "common"}) || "Try again")}</button></div>`;
    grid.querySelector("[data-retry-catalog]").addEventListener("click", event => {
      event.currentTarget.disabled = true;
      loadCatalog();
    }, { once: true });
  } finally { grid.setAttribute("aria-busy", "false"); }
}

function renderCategories() {
  const select = $("#category-filter");
  const selected = select.value || "all";
  select.innerHTML = `<option value="all">${escapeStoreHtml(storeText("allCollections"))}</option>` + collections.map(collection =>
    `<option value="${collection.id}">${escapeStoreHtml(collectionLabel(collection.id))}</option>`).join("");
  select.value = [...select.options].some(option => option.value === selected) ? selected : "all";
  renderCategoryCards();
}

function renderCategoryCards() {
  const selected = $("#category-filter").value;
  $("#all-categories").setAttribute("aria-pressed", String(selected === "all"));
  $("#category-cards").innerHTML = collections.map(collection => {
    const count = products.filter(product => product.collection === collection.id).length;
    return `<button type="button" class="category-card" data-category-id="${collection.id}" aria-pressed="${selected === collection.id}" title="${escapeStoreHtml(collectionDescription(collection.id))}">
      <span class="category-icon">${collectionIcon(collection.id)}</span>
      <strong>${escapeStoreHtml(collectionLabel(collection.id))}</strong>
      <span class="category-count">${count}</span>
    </button>`;
  }).join("");
  requestAnimationFrame(updateCollectionNavigation);
}

const collectionTrack = $("#category-cards");
function updateCollectionNavigation() {
  const max = Math.max(0, collectionTrack.scrollWidth - collectionTrack.clientWidth);
  const offset = Math.abs(collectionTrack.scrollLeft);
  const previous = $("#collections-prev"), next = $("#collections-next");
  previous.hidden = next.hidden = max < 3;
  previous.disabled = offset <= 4;
  next.disabled = offset >= max - 4;
}
function moveCollections(direction) {
  const rtl = document.documentElement.dir === "rtl";
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  collectionTrack.scrollBy({
    left: direction * (rtl ? -1 : 1) * Math.max(180, collectionTrack.clientWidth * .8),
    behavior: reducedMotion ? "instant" : "smooth"
  });
}
$("#collections-prev").addEventListener("click", () => moveCollections(-1));
$("#collections-next").addEventListener("click", () => moveCollections(1));
collectionTrack.addEventListener("scroll", updateCollectionNavigation, { passive: true });
if (typeof ResizeObserver !== "undefined") new ResizeObserver(updateCollectionNavigation).observe(collectionTrack);
else window.addEventListener("resize", updateCollectionNavigation);

function updateCollectionSelection() {
  const selected = $("#category-filter").value;
  $("#all-categories").setAttribute("aria-pressed", String(selected === "all"));
  collectionTrack.querySelectorAll("[data-category-id]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.categoryId === selected)));
}

function getVisibleProducts() {
  const query = window.NabdaI18n?.normalizeSearch($("#product-search").value) || $("#product-search").value.trim().toLowerCase();
  const category = $("#category-filter").value;
  const minValue = $("#min-price").value;
  const maxValue = $("#max-price").value;
  const min = minValue === "" ? 0 : Number(minValue);
  const max = maxValue === "" ? Infinity : Number(maxValue);
  const stock = $("#stock-filter").value;
  const sort = $("#sort-filter").value;
  const favoritesOnly = new URLSearchParams(window.location.search).get("favorites") === "show";
  const result = products.filter(product => {
    const translated = storeProduct(product);
    const matchesSearch = window.NabdaI18n?.matchesSearch(query, product.name, product.description, translated.name, translated.description, collectionLabel(product.collection)) ?? `${product.name} ${product.description} ${collectionLabel(product.collection)}`.toLowerCase().includes(query);
    return matchesSearch && (!favoritesOnly || favoriteProducts.has(String(product.id))) && (category === "all" || product.collection === category) && product.price >= min && product.price <= max && (stock === "all" || (stock === "in" ? product.inStock : !product.inStock));
  });
  if (sort === "newest") return result.sort((a, b) => Number(b.id) - Number(a.id));
  if (sort === "price-asc") result.sort((a, b) => a.price - b.price);
  if (sort === "price-desc") result.sort((a, b) => b.price - a.price);
  if (sort === "name") result.sort((a, b) => a.name.localeCompare(b.name));
  return result;
}

function ratingMarkup(product) {
  return product.rating ? `<span class="rating"><span aria-hidden="true">&#9733;</span> ${product.rating.toFixed(1)} <small>(${storeText("reviewCount", {count: product.reviews})})</small></span>` : "";
}

function renderProducts() {
  const visible = getVisibleProducts();
  const totalPages = Math.max(1, Math.ceil(visible.length / PRODUCTS_PER_PAGE));
  currentProductPage = Math.min(currentProductPage, totalPages);
  const start = (currentProductPage - 1) * PRODUCTS_PER_PAGE;
  const pageProducts = visible.slice(start, start + PRODUCTS_PER_PAGE);
  $("#product-count").textContent = visible.length ? storeText("showingProducts", { start: start + 1, end: Math.min(start + PRODUCTS_PER_PAGE, visible.length), count: visible.length }) : storeText("noProductsFound");
  $("#product-grid").innerHTML = pageProducts.length ? pageProducts.map(product => `
    <article class="product-card" data-product="${product.id}">
      <div class="product-image-wrap"><img class="product-image" data-category="${product.category}" data-fallback-src="${escapeStoreHtml(product.fallbackImage || missingProductImage)}" src="${escapeStoreHtml(product.image)}" alt="${escapeStoreHtml(storeProduct(product).name)}" loading="lazy"><span class="stock-badge ${product.inStock ? "in-stock" : "out-stock"}">${product.inStock ? storeText("inStock") : storeText("outOfStock")}</span><button type="button" class="favorite-button ${favoriteProducts.has(String(product.id)) ? "is-favorite" : ""}" data-favorite="${product.id}" aria-pressed="${favoriteProducts.has(String(product.id))}" aria-label="${storeText(favoriteProducts.has(String(product.id)) ? "removeFromFavorites" : "addToFavorites")}">${favoriteProducts.has(String(product.id)) ? "♥" : "♡"}</button></div>
      <div class="product-info"><span class="product-category">${escapeStoreHtml(collectionLabel(product.collection))}</span><h3>${escapeStoreHtml(storeProduct(product).name)}</h3><p class="product-description">${escapeStoreHtml(storeProduct(product).description)}</p>
        <div class="product-meta">${ratingMarkup(product)}<span class="product-stock">${product.inStock ? escapeStoreHtml(storeText("inStock")) : escapeStoreHtml(storeText("outOfStock"))}</span></div>
        <div class="product-actions"><strong class="product-price">${money(product.price)}</strong><button type="button" class="add-button" data-add="${product.id}" ${product.inStock ? "" : "disabled"}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2 10h12l2-7H6m3 13h.1m9 0h.1"/></svg>${escapeStoreHtml(storeText("addToCart"))}</button></div>
        <div class="product-secondary"><label class="quantity-picker" aria-label="${escapeStoreHtml(storeText("quantityFor", { name: storeProduct(product).name }))}"><button type="button" data-qty="${product.id}" data-delta="-1" aria-label="${storeText("decreaseQuantity")}">-</button><input type="number" min="1" max="${Number(product.quantity) || 1}" value="1" id="qty-${product.id}" aria-label="${storeText("quantity")}"><button type="button" data-qty="${product.id}" data-delta="1" aria-label="${storeText("increaseQuantity")}">+</button></label>
        <button type="button" class="details-button" data-details="${product.id}">${storeText("viewDetails")}</button></div>
      </div>
    </article>`).join("") : `<div class="empty-state"><strong>${storeText("noProductsFound")}</strong><span>${storeText("changeSearchFilters")}</span></div>`;
  renderPagination(totalPages, visible.length);
}

function renderPagination(totalPages, totalProducts) {
  const pagination = $("#product-pagination");
  if (!totalProducts || totalPages <= 1) { pagination.innerHTML = ""; return; }
  const pageButtons = Array.from({ length: totalPages }, (_, index) => {
    const page = index + 1;
    const active = page === currentProductPage;
    return `<button type="button" data-page="${page}" class="${active ? "active" : ""}" aria-current="${active ? "page" : "false"}">${page}</button>`;
  }).join("");
  pagination.innerHTML = `<button type="button" data-page="${currentProductPage - 1}" ${currentProductPage === 1 ? "disabled" : ""} aria-label="${storeText("previousPage")}">&#8249; <span>${storeText("previous")}</span></button>${pageButtons}<button type="button" data-page="${currentProductPage + 1}" ${currentProductPage === totalPages ? "disabled" : ""}><span>${storeText("next")}</span> &#8250;</button>`;
}

function renderCart() {
  persistCart();
  const count = [...cart.values()].reduce((sum, item) => sum + item.quantity, 0);
  const total = [...cart.values()].reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  $("#cart-count").textContent = count;
  $("#cart-total").textContent = money(total);
  $("#cart-items").innerHTML = cart.size ? [...cart.values()].map(({ product, quantity }) => `
    <div class="cart-row"><img class="cart-thumb" data-category="${product.category}" src="${escapeStoreHtml(product.image)}" alt="" loading="lazy"><div><h3>${escapeStoreHtml(storeProduct(product).name)}</h3><small>${money(product.price)} ${storeText("each")}</small><div class="quantity-control"><button type="button" data-cart-qty="${product.id}" data-change="-1" aria-label="${storeText("removeOne")}">-</button><span>${quantity}</span><button type="button" data-cart-qty="${product.id}" data-change="1" aria-label="${storeText("addOne")}">+</button></div></div><span class="cart-row-price">${money(product.price * quantity)}</span></div>`).join("") : `<div class="cart-empty">${storeText("emptyCart")}</div>`;
}

function persistCart() {
  window.CarePlusPageState.values.setItem(cartStorageKey, JSON.stringify([...cart.values()]));
}

function showToast(message) {
  const toast = $("#toast"); toast.textContent = message; toast.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("show"), 2000);
}

function setCartOpen(open) {
  $("#cart-drawer").classList.toggle("open", open); $("#cart-drawer").setAttribute("aria-hidden", String(!open));
  $("#cart-scrim").classList.toggle("open", open); document.body.classList.toggle("cart-open", open);
  if (open) $("#cart-close").focus();
}

function closeCart() {
  setCartOpen(false);
  const url = new URL(window.location.href);
  if (url.searchParams.get("cart") === "open") {
    url.searchParams.delete("cart");
    window.history.replaceState(null, "", url);
  }
}

// Keep quick actions on the current store page so navigation does not cancel its catalog request.
document.addEventListener("click", event => {
  const link = event.target.closest?.(".careplus-navbar a.careplus-navbar__quick-link");
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target || link.hasAttribute("download")) return;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname.toLowerCase() !== "/store/index" || window.location.pathname.toLowerCase() !== "/store/index") return;
  const openCart = url.searchParams.get("cart") === "open";
  const showFavorites = url.searchParams.get("favorites") === "show";
  if (!openCart && !showFavorites) return;
  event.preventDefault();
  window.history.pushState(null, "", url);
  setCartOpen(openCart);
  if (showFavorites) {
    currentProductPage = 1;
    renderProducts();
    $("#products").scrollIntoView({ block: "start" });
  }
});
window.addEventListener("popstate", () => {
  const params = new URLSearchParams(window.location.search);
  setCartOpen(params.get("cart") === "open");
  currentProductPage = 1;
  renderProducts();
});

function addToCart(id, quantity = 1) {
  const product = products.find(item => String(item.id) === String(id));
  if (!product?.inStock) return;
  const item = cart.get(id) || { product, quantity: 0 }; item.quantity += quantity; cart.set(id, item); renderCart(); showToast(storeText("addedToCart", { name: storeProduct(product).name }));
}

function showDetails(id) {
  const product = products.find(item => String(item.id) === String(id));
  if (!product) return;
  const content = $("#details-content");
  const detail = document.getElementById("store-detail-template").content.firstElementChild.cloneNode(true);
  const localized = storeProduct(product);
  const status = product.inStock ? storeText("inStock") : storeText("outOfStock");
  const image = detail.querySelector("[data-store-detail-image]");
  image.src = product.image; image.dataset.category = product.category; image.alt = localized.name;
  detail.querySelector("[data-store-detail-collection]").textContent = collectionLabel(product.collection);
  detail.querySelector("h2").textContent = localized.name;
  detail.querySelector("[data-store-detail-description]").textContent = localized.description;
  const detailStock = detail.querySelector("[data-store-detail-stock]"); detailStock.textContent = status;
  detailStock.classList.toggle("is-unavailable", !product.inStock);
  detail.querySelector("[data-store-detail-price]").textContent = money(product.price);
  const add = detail.querySelector("[data-store-detail-add]"); add.dataset.add = product.id; add.disabled = !product.inStock; add.textContent = storeText("addToCart");
  const rating = detail.querySelector("[data-store-detail-rating]");
  if (product.rating) {
    const star = document.createElement("span"); star.setAttribute("aria-hidden", "true"); star.textContent = "★";
    const score = document.createElement("span"); score.textContent = ` ${Number(product.rating).toFixed(1)} `;
    const count = document.createElement("small"); count.textContent = `(${storeText("reviewCount", { count: product.reviews })})`;
    rating.replaceChildren(star, score, count); rating.hidden = false;
  }
  $("[data-store-detail-heading]").textContent = collectionLabel(product.collection);
  const headingStock = $("[data-store-detail-heading-stock]"); headingStock.textContent = status; headingStock.hidden = false;
  content.replaceChildren(detail);
  $("#details-dialog").showModal();
}

$("#product-grid").addEventListener("click", event => {
  const favorite = event.target.closest("[data-favorite]");
  if (favorite) {
    const id = String(favorite.dataset.favorite);
    if (favoriteProducts.has(id)) favoriteProducts.delete(id); else favoriteProducts.add(id);
    window.CarePlusPageState.values.setItem(favoritesStorageKey, JSON.stringify([...favoriteProducts]));
    renderProducts();
    return;
  }
  const add = event.target.closest("[data-add]");
  if (add) { const id = add.dataset.add; const qty = Number($("#qty-" + id)?.value || 1); addToCart(id, Math.max(1, qty)); return; }
  const details = event.target.closest("[data-details]"); if (details) showDetails(details.dataset.details);
  const qty = event.target.closest("[data-qty]");
  if (qty) { const input = $("#qty-" + qty.dataset.qty); input.value = Math.min(Number(input.max) || 100, Math.max(1, Number(input.value || 1) + Number(qty.dataset.delta))); }
});
$("#product-pagination").addEventListener("click", event => {
  const button = event.target.closest("[data-page]");
  if (!button || button.disabled) return;
  currentProductPage = Number(button.dataset.page);
  renderProducts();
  $("#products").scrollIntoView({ behavior: "smooth", block: "start" });
});
$(".view-toggle").addEventListener("click", event => {
  const button = event.target.closest("[data-view]");
  if (!button) return;
  const listView = button.dataset.view === "list";
  $("#product-grid").classList.toggle("product-grid--list", listView);
  $(".view-toggle [data-view='grid']").classList.toggle("active", !listView);
  $(".view-toggle [data-view='grid']").setAttribute("aria-pressed", String(!listView));
  $(".view-toggle [data-view='list']").classList.toggle("active", listView);
  $(".view-toggle [data-view='list']").setAttribute("aria-pressed", String(listView));
});
$("#details-content").addEventListener("click", event => { const button = event.target.closest("[data-add]"); if (button) addToCart(button.dataset.add); });
$("#cart-items").addEventListener("click", async event => {
  const button = event.target.closest("[data-cart-qty]"); if (!button) return;
  const id = String(button.dataset.cartQty); const item = cart.get(id); if (!item) return;
  const change = Number(button.dataset.change);
  if (item.quantity + change <= 0) {
    if (!await window.CarePlusDelete.confirm({ kind: storeText("cartItem"), name: item.product.name, description: storeText("removeCartDescription") })) return;
    if (cart.get(id) !== item || item.quantity + change > 0) return;
    cart.delete(id);
    try { renderCart(); } catch { cart.set(id, item); showToast(storeText("cartSaveFailed")); return; }
    window.CarePlusDelete.success({ kind: storeText("cartItem") });
  } else { item.quantity += change; renderCart(); }
});
["#product-search", "#min-price", "#max-price"].forEach(selector => $(selector).addEventListener("input", () => { currentProductPage = 1; renderProducts(); }));
["#category-filter", "#stock-filter", "#sort-filter"].forEach(selector => $(selector).addEventListener("change", () => { currentProductPage = 1; updateCollectionSelection(); renderProducts(); }));
$("#category-cards").addEventListener("click", event => {
  const button = event.target.closest("[data-category-id]");
  if (!button) return;
  $("#category-filter").value = button.dataset.categoryId;
  $("#category-filter").dispatchEvent(new Event("change"));
  $("#products").scrollIntoView({ block: "start", behavior: "smooth" });
});
$("#all-categories").addEventListener("click", () => {
  $("#category-filter").value = "all";
  $("#category-filter").dispatchEvent(new Event("change"));
});
$("#store-search-form").addEventListener("submit", event => {
  event.preventDefault();
  $("#products").scrollIntoView({ block: "start", behavior: "smooth" });
});
document.addEventListener("error", event => {
  const image = event.target;
  if (image.tagName !== "IMG" || !image.classList.contains("product-image") && !image.classList.contains("cart-thumb") && !image.classList.contains("details-image") || image.dataset.fallback) return;
  image.dataset.fallback = "true";
  image.src = image.dataset.fallbackSrc || missingProductImage;
}, true);
$("#clear-filters").addEventListener("click", () => { $("#product-search").value = ""; $("#category-filter").value = "all"; $("#min-price").value = ""; $("#max-price").value = ""; $("#stock-filter").value = "all"; $("#sort-filter").value = "newest"; currentProductPage = 1; updateCollectionSelection(); renderProducts(); });
$("#cart-toggle").addEventListener("click", () => setCartOpen(true)); $("#cart-close").addEventListener("click", closeCart); $("#cart-scrim").addEventListener("click", closeCart);
$("#details-close").addEventListener("click", () => $("#details-dialog").close()); $("#details-dialog").addEventListener("click", event => { if (event.target === $("#details-dialog")) $("#details-dialog").close(); });
document.addEventListener("keydown", event => { if (event.key === "Escape") closeCart(); });
window.addEventListener("nabda:languagechanged", () => { renderCategories(); renderProducts(); renderCart(); });
$("#checkout-button").addEventListener("click", async () => {
  if (!cart.size) { showToast(storeText("addProductFirst")); return; }
  try { await window.CarePlusPageState.flush(); window.location.href = "/Patient/Basket/Checkout"; } catch(error) { showToast(storeText("cartSaveFailed")); }
});

fetch("/Footer/Index?v=footer-hearts-removed-1").then(response => response.text()).then(html => { $("#footer-container").innerHTML = html; const link = [...document.querySelectorAll("#footer-container a")].find(item => item.textContent.trim() === "Medical Store"); if (link) link.href = "/Store/Index"; }).catch(error => console.error("Could not load Nabda | نبضة footer:", error));

// The drawer can use the saved cart while the catalog is still loading.
renderCart();
if (new URLSearchParams(window.location.search).get("cart") === "open") setCartOpen(true);
await loadCatalog();
const requestedProduct = new URLSearchParams(window.location.search).get("productId");
if (requestedProduct) showDetails(requestedProduct);

})();
