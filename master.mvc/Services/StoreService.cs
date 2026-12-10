using System.Data;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.DTOs;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class StoreService(CarePlusDbContext db, WorkflowAccessService access)
{
    public static decimal DeliveryFee(string method) => method switch { "standard" => 2.5m, "express" => 5m, _ => throw new ArgumentException("Choose a valid delivery method.") };
    public static void Validate(StoreCheckoutRequest request)
    {
        if (request.Items is null || request.Items.Count is < 1 or > 100 || request.Items.Any(i => i.ProductId <= 0 || i.Quantity is < 1 or > 100)
            || request.Items.Select(i => i.ProductId).Distinct().Count() != request.Items.Count)
            throw new ArgumentException("Choose between 1 and 100 distinct products with valid quantities.");
        if (string.IsNullOrWhiteSpace(request.DeliveryAddress) || request.DeliveryAddress.Trim().Length is < 5 or > 700)
            throw new ArgumentException("Enter a valid delivery address.");
        _ = DeliveryFee(request.DeliveryMethod);
    }

    public async Task<StoreOrder> CheckoutAsync(int userId, StoreCheckoutRequest request, CancellationToken token)
    {
        Validate(request);
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var ids = request.Items.Select(i => i.ProductId).ToArray();
        var products = await db.Products.Where(p => ids.Contains(p.ProductId) && p.IsActive).OrderBy(p => p.ProductId).ToDictionaryAsync(p => p.ProductId, token);
        if (products.Count != ids.Length || request.Items.Any(i => products[i.ProductId].StockQuantity < i.Quantity))
            throw new ArgumentException("One or more products are unavailable or have insufficient stock.");
        var cart = await db.Carts.Include(c => c.Items).SingleOrDefaultAsync(c => c.UserId == userId, token);
        if (cart is null) { cart = new Cart {UserId = userId, UpdatedAt = DateTime.UtcNow}; db.Carts.Add(cart); }
        cart.UpdatedAt = DateTime.UtcNow;
        var order = new StoreOrder { PatientUserId = userId, DeliveryAddressSnapshot = request.DeliveryAddress.Trim(),
            TotalAmount = DeliveryFee(request.DeliveryMethod), Status = "Pending", DeliveryStatus = "Not Started", CreatedAt = DateTime.UtcNow };
        foreach (var line in request.Items.OrderBy(i => i.ProductId))
        {
            var product = products[line.ProductId];
            var cartItem = cart.Items.SingleOrDefault(i => i.ProductId == line.ProductId);
            if (cartItem is null) { cartItem = new CartItem { ProductId = line.ProductId, Cart = cart }; cart.Items.Add(cartItem); }
            cartItem.Quantity = line.Quantity;
            product.StockQuantity -= line.Quantity;
            order.TotalAmount += product.UnitPrice * line.Quantity;
            order.Items.Add(new StoreOrderItem { CartItem = cartItem, ProductId = product.ProductId, Product = product, Quantity = line.Quantity, UnitPriceAtOrder = product.UnitPrice });
        }
        if (order.TotalAmount > 9999999999.99m) throw new ArgumentException("The order amount exceeds the supported limit.");
        db.StoreOrders.Add(order);
        access.Notify(userId,"Store order created","Your store order has been created and payment is pending.");
        await db.UserStates.Where(s => s.UserId == userId && s.StateKey == "careplusCart").ExecuteDeleteAsync(token);
        await db.SaveChangesAsync(token); await transaction.CommitAsync(token);
        return order;
    }

    public async Task<StoreOrder?> FindAsync(int userId, int orderId, bool admin, CancellationToken token) =>
        await db.StoreOrders.AsNoTracking().Include(o => o.Items).ThenInclude(i => i.Product)
            .SingleOrDefaultAsync(o => o.StoreOrderId == orderId && (admin || o.PatientUserId == userId), token);

    public async Task<StoreOrder> CancelAsync(int userId, int orderId, CancellationToken token)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var order = await db.StoreOrders.Include(o => o.Items).ThenInclude(i => i.Product)
            .SingleOrDefaultAsync(o => o.StoreOrderId == orderId && o.PatientUserId == userId, token);
        if (order is null || order.Status is not ("Pending" or "Accepted")) throw new ArgumentException("This order cannot be cancelled.");
        order.Status = "Cancelled"; order.CancelledAt = DateTime.UtcNow;
        foreach (var item in order.Items) item.Product.StockQuantity = checked(item.Product.StockQuantity + item.Quantity);
        access.Notify(userId,"Store order cancelled","Your store order has been cancelled.");
        await db.SaveChangesAsync(token); await transaction.CommitAsync(token);
        return order;
    }

    public async Task<Product> SaveProductAsync(int? id, ProductRequest request, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(request.Name)) throw new ArgumentException("Enter a product name.");
        if (!await db.Categories.AnyAsync(c => c.CategoryId == request.CategoryId, token)) throw new ArgumentException("Choose a valid category.");
        var product = id.HasValue ? await db.Products.FindAsync([id.Value], token) : new Product();
        if (product is null) throw new ArgumentException("Product not found.");
        product.ProductName = request.Name.Trim(); product.CategoryId = request.CategoryId; product.UnitPrice = request.Price;
        product.StockQuantity = request.Quantity; product.Description = request.Description; product.IsActive = request.IsActive;
        if (!id.HasValue) db.Products.Add(product);
        await db.SaveChangesAsync(token); return product;
    }

    public static object ProductRecord(Product p) => new {id = p.ProductId.ToString(), name = p.ProductName, category = p.CategoryId.ToString(), price = p.UnitPrice, quantity = p.StockQuantity, description = p.Description, inStock = p.IsActive && p.StockQuantity > 0, archived = !p.IsActive, status = p.IsActive ? "Available" : "Unavailable"};
    public static object OrderRecord(StoreOrder o) => new {id = "s-" + o.StoreOrderId, numericId = o.StoreOrderId, reference = "CP-S-" + o.StoreOrderId,
        userId = o.PatientUserId.ToString(), total = o.TotalAmount, subtotal = o.Items.Sum(i => i.UnitPriceAtOrder * i.Quantity),
        deliveryFee = o.TotalAmount - o.Items.Sum(i => i.UnitPriceAtOrder * i.Quantity), status = o.Status, deliveryStatus = o.DeliveryStatus,
        deliveryAddress = o.DeliveryAddressSnapshot, paymentStatus = "Pending", paymentVerified = false, source = "store-checkout", placedAt = o.CreatedAt,
        items = o.Items.Select(i => new {id = i.ProductId.ToString(), name = i.Product.ProductName, quantity = i.Quantity, price = i.UnitPriceAtOrder})};
}
