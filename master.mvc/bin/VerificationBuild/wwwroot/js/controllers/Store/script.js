window.CarePlusPending = (async () => {
const escapeStoreHtml = value => String(value ?? "").replace(/[&<>"']/g, character => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;", "'":"&#39;"})[character]);
let categories = [];

const PRODUCTS_PER_PAGE = 8;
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
const categoryName = id => categories.find(item => item.id === id)?.name || "Medical Supplies";
const money = value => `JOD ${Number(value).toFixed(2)}`;
const categoryPhotos = {
  devices: "https://taghareedstore.com/cdn/shop/collections/medical-devices.png?v=1776847208",
  accessories: "https://mostessential.nl/cdn/shop/articles/What_sintheBox_N_1_900x_58f6df3a-0b81-47d8-9c1a-26d3f5ef0b29.webp?v=1728406816",
  clothing: "https://scrubsplus.ae/cdn/shop/files/Scrubs_Male-3616.jpg?v=1711432167&width=1200",
  consumables: "https://image.ec21.com/image/jascor/oimg_GC00131863_CA00131864/SURGICAL-DRESSINGS--DISPOSABLE-MEDICAL-GOODS-AND-OTHER-ITEMS.jpg",
  professional: "https://media.praxisdienst.com/praxident-prod-public-files/media/f6/72/15/1740372985/38214-3%281%29.jpg"
};

async function loadCatalog() {
  try {
    const response = await fetch("/api/store/catalog");
    if (!response.ok) throw new Error("Catalog request failed");
    const catalog = await response.json();
    categories = catalog.categories || [];
    products = (catalog.products || []).map(product => ({ ...product, image: categoryPhotos[product.category] || categoryPhotos.devices }));
  cart.forEach((item, id) => { const current = products.find(product => String(product.id) === String(id)); if (current) item.product = current; else cart.delete(id); });
  renderCategories(); renderProducts(); renderCart();
  } catch (error) {
    console.error("Could not load store catalog:", error);
    $("#product-grid").innerHTML = `<div class="empty-state"><strong>Catalog unavailable</strong><span>Please try again shortly.</span></div>`;
  }
}

function renderCategories() {
  $("#category-filter").innerHTML = `<option value="all">All categories</option>` + categories.map(category => `<option value="${category.id}">${escapeStoreHtml(category.name)}</option>`).join("");
  $("#category-cards").innerHTML = categories.map((category, index) => `
    <button class="category-card" data-category-card="${category.id}" type="button">
      <img data-category="${category.id}" src="${(categoryPhotos[category.id] || categoryPhotos.devices)}" alt="${escapeStoreHtml(category.name)}" loading="lazy">
      <span class="category-card-shade"></span><span class="category-card-title">${escapeStoreHtml(category.name)}<span class="category-card-arrow" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M4 10h11M10 5l5 5-5 5"/></svg></span></span>
    </button>`).join("");
}

function getVisibleProducts() {
  const query = $("#product-search").value.trim().toLowerCase();
  const category = $("#category-filter").value;
  const minValue = $("#min-price").value;
  const maxValue = $("#max-price").value;
  const min = minValue === "" ? 0 : Number(minValue);
  const max = maxValue === "" ? Infinity : Number(maxValue);
  const stock = $("#stock-filter").value;
  const sort = $("#sort-filter").value;
  const result = products.filter(product => {
    const matchesSearch = `${product.name} ${product.description} ${categoryName(product.category)}`.toLowerCase().includes(query);
    return matchesSearch && (category === "all" || product.category === category) && product.price >= min && product.price <= max && (stock === "all" || (stock === "in" ? product.inStock : !product.inStock));
  });
  if (sort === "newest") return window.CarePlusData.newestFirst(result);
  if (sort === "price-asc") result.sort((a, b) => a.price - b.price);
  if (sort === "price-desc") result.sort((a, b) => b.price - a.price);
  if (sort === "name") result.sort((a, b) => a.name.localeCompare(b.name));
  return result;
}

function ratingMarkup(product) {
  return product.rating ? `<span class="rating"><span aria-hidden="true">&#9733;</span> ${product.rating.toFixed(1)} <small>(${product.reviews} reviews)</small></span>` : "";
}

function renderProducts() {
  const visible = getVisibleProducts();
  const totalPages = Math.max(1, Math.ceil(visible.length / PRODUCTS_PER_PAGE));
  currentProductPage = Math.min(currentProductPage, totalPages);
  const start = (currentProductPage - 1) * PRODUCTS_PER_PAGE;
  const pageProducts = visible.slice(start, start + PRODUCTS_PER_PAGE);
  $("#product-count").textContent = visible.length ? `Showing ${start + 1}–${Math.min(start + PRODUCTS_PER_PAGE, visible.length)} of ${visible.length} products` : "No products found";
  $("#product-grid").innerHTML = pageProducts.length ? pageProducts.map(product => `
    <article class="product-card" data-product="${product.id}">
      <div class="product-image-wrap"><img class="product-image" data-category="${product.category}" src="${escapeStoreHtml(product.image)}" alt="${escapeStoreHtml(product.name)}" loading="lazy"><span class="stock-badge ${product.inStock ? "in-stock" : "out-stock"}">${product.inStock ? "In Stock" : "Out of Stock"}</span><button type="button" class="favorite-button ${favoriteProducts.has(String(product.id)) ? "is-favorite" : ""}" data-favorite="${product.id}" aria-pressed="${favoriteProducts.has(String(product.id))}" aria-label="${favoriteProducts.has(String(product.id)) ? "Remove from" : "Add to"} favorites">${favoriteProducts.has(String(product.id)) ? "♥" : "♡"}</button></div>
      <div class="product-info"><span class="product-category">${escapeStoreHtml(categoryName(product.category))}</span><h3>${escapeStoreHtml(product.name)}</h3><p class="product-description">${escapeStoreHtml(product.description)}</p>
        <div class="product-meta">${ratingMarkup(product)}<strong class="product-price">${money(product.price)}</strong></div>
        <div class="product-actions"><label class="quantity-picker" aria-label="Quantity for ${escapeStoreHtml(product.name)}"><button type="button" data-qty="${product.id}" data-delta="-1" aria-label="Decrease quantity">-</button><input type="number" min="1" value="1" id="qty-${product.id}" aria-label="Quantity"><button type="button" data-qty="${product.id}" data-delta="1" aria-label="Increase quantity">+</button></label><button type="button" class="add-button" data-add="${product.id}" ${product.inStock ? "" : "disabled"}>Add to Cart</button></div>
        <button type="button" class="details-button" data-details="${product.id}">View Details</button>
      </div>
    </article>`).join("") : `<div class="empty-state"><strong>No products found</strong><span>Try changing your search or filters.</span></div>`;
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
  pagination.innerHTML = `<button type="button" data-page="${currentProductPage - 1}" ${currentProductPage === 1 ? "disabled" : ""} aria-label="Previous page">&#8249; <span>Previous</span></button>${pageButtons}<button type="button" data-page="${currentProductPage + 1}" ${currentProductPage === totalPages ? "disabled" : ""}><span>Next</span> &#8250;</button>`;
}

function renderCart() {
  persistCart();
  const count = [...cart.values()].reduce((sum, item) => sum + item.quantity, 0);
  const total = [...cart.values()].reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  $("#cart-count").textContent = count;
  $("#cart-total").textContent = money(total);
  $("#cart-items").innerHTML = cart.size ? [...cart.values()].map(({ product, quantity }) => `
    <div class="cart-row"><img class="cart-thumb" data-category="${product.category}" src="${escapeStoreHtml(product.image)}" alt="" loading="lazy"><div><h3>${escapeStoreHtml(product.name)}</h3><small>${money(product.price)} each</small><div class="quantity-control"><button type="button" data-cart-qty="${product.id}" data-change="-1" aria-label="Remove one">-</button><span>${quantity}</span><button type="button" data-cart-qty="${product.id}" data-change="1" aria-label="Add one">+</button></div></div><span class="cart-row-price">${money(product.price * quantity)}</span></div>`).join("") : `<div class="cart-empty">Your cart is empty.</div>`;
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

function addToCart(id, quantity = 1) {
  const product = products.find(item => String(item.id) === String(id));
  if (!product?.inStock) return;
  const item = cart.get(id) || { product, quantity: 0 }; item.quantity += quantity; cart.set(id, item); renderCart(); showToast(`${escapeStoreHtml(product.name)} added to your cart`);
}

function showDetails(id) {
  const product = products.find(item => String(item.id) === String(id));
  $("#details-content").innerHTML = `<img src="${escapeStoreHtml(product.image)}" data-category="${product.category}" alt="${escapeStoreHtml(product.name)}" class="details-image"><div class="details-copy"><span class="product-category">${escapeStoreHtml(categoryName(product.category))}</span><h2>${escapeStoreHtml(product.name)}</h2><p>${escapeStoreHtml(product.description)}</p><span class="stock-badge ${product.inStock ? "in-stock" : "out-stock"}">${product.inStock ? "In Stock" : "Out of Stock"}</span>${ratingMarkup(product)}<strong class="details-price">${money(product.price)}</strong><button class="add-button details-add" data-add="${product.id}" ${product.inStock ? "" : "disabled"}>Add to Cart</button></div>`;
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
  if (qty) { const input = $("#qty-" + qty.dataset.qty); input.value = Math.max(1, Number(input.value || 1) + Number(qty.dataset.delta)); }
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
$("#category-cards").addEventListener("click", event => { const card = event.target.closest("[data-category-card]"); if (!card) return; $("#category-filter").value = card.dataset.categoryCard; currentProductPage = 1; renderProducts(); $("#products").scrollIntoView({ behavior: "smooth" }); });
window.CarePlusPending = $("#cart-items").addEventListener("click", async event => {
  const button = event.target.closest("[data-cart-qty]"); if (!button) return;
  const id = String(button.dataset.cartQty); const item = cart.get(id); if (!item) return;
  const change = Number(button.dataset.change);
  if (item.quantity + change <= 0) {
    if (!await window.CarePlusDelete.confirm({ kind: "cart item", name: item.product.name, description: "This item will be removed from your shopping cart. You can add it again from the store." })) return;
    if (cart.get(id) !== item || item.quantity + change > 0) return;
    cart.delete(id);
    try { renderCart(); } catch { cart.set(id, item); showToast("Could not save changes to your cart. Please try again."); return; }
    window.CarePlusDelete.success({ kind: "cart item" });
  } else { item.quantity += change; renderCart(); }
});
["#product-search", "#min-price", "#max-price"].forEach(selector => $(selector).addEventListener("input", () => { currentProductPage = 1; renderProducts(); }));
["#category-filter", "#stock-filter", "#sort-filter"].forEach(selector => $(selector).addEventListener("change", () => { currentProductPage = 1; renderProducts(); }));
document.addEventListener("error", event => {
  const image = event.target;
  if (image.tagName !== "IMG" || !image.dataset.category || image.dataset.fallback) return;
  image.dataset.fallback = "true";
  image.src = categoryPhotos[image.dataset.category];
}, true);
$("#clear-filters").addEventListener("click", () => { $("#product-search").value = ""; $("#category-filter").value = "all"; $("#min-price").value = ""; $("#max-price").value = ""; $("#stock-filter").value = "all"; $("#sort-filter").value = "newest"; currentProductPage = 1; renderProducts(); });
$("#cart-toggle").addEventListener("click", () => setCartOpen(true)); $("#cart-close").addEventListener("click", () => setCartOpen(false)); $("#cart-scrim").addEventListener("click", () => setCartOpen(false));
$("#details-close").addEventListener("click", () => $("#details-dialog").close()); $("#details-dialog").addEventListener("click", event => { if (event.target === $("#details-dialog")) $("#details-dialog").close(); });
document.addEventListener("keydown", event => { if (event.key === "Escape") setCartOpen(false); });
window.CarePlusPending = $("#checkout-button").addEventListener("click", async () => {
  if (!cart.size) { showToast("Add a product to get started."); return; }
  try { await window.CarePlusPageState.flush(); window.location.href = "Basket/checkout.html"; } catch(error) { showToast(error.message); }
});

fetch("../Nav/index.html").then(response => response.text()).then(html => { $("#nav-container").innerHTML = html; const link = [...document.querySelectorAll("#nav-container nav a")].find(item => item.textContent.trim() === "Medical Store"); if (link) { link.href = "../Store/index.html"; link.classList.add("active"); } }).catch(error => console.error("Could not load CarePlus navigation:", error));
fetch("../Footer/index.html?v=footer-hearts-removed-1").then(response => response.text()).then(html => { $("#footer-container").innerHTML = html; const link = [...document.querySelectorAll("#footer-container a")].find(item => item.textContent.trim() === "Medical Store"); if (link) link.href = "../Store/index.html"; }).catch(error => console.error("Could not load CarePlus footer:", error));

(await loadCatalog());
if (new URLSearchParams(window.location.search).get("cart") === "open") setCartOpen(true);

})();
