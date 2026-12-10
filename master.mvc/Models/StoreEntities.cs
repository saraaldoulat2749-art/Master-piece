namespace CarePlus.Mvc.Data.Entities;

public sealed class Role
{
    public int RoleId { get; set; }
    public string RoleName { get; set; } = string.Empty;
    public ICollection<AppUser> Users { get; set; } = new List<AppUser>();
}

public sealed class AppUser
{
    public int UserId { get; set; }
    public int RoleId { get; set; }
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; }
    public Role Role { get; set; } = null!;
    public ICollection<Cart> Carts { get; set; } = new List<Cart>();
    public ICollection<StoreOrder> StoreOrders { get; set; } = new List<StoreOrder>();
}

public sealed class Category
{
    public int CategoryId { get; set; }
    public string CategoryName { get; set; } = string.Empty;
    public ICollection<Product> Products { get; set; } = new List<Product>();
}

public sealed class Product
{
    public int ProductId { get; set; }
    public int CategoryId { get; set; }
    public string ProductName { get; set; } = string.Empty;
    public string? Description { get; set; }
    public decimal UnitPrice { get; set; }
    public int StockQuantity { get; set; }
    public bool IsActive { get; set; } = true;
    public Category Category { get; set; } = null!;
    public ICollection<CartItem> CartItems { get; set; } = new List<CartItem>();
    public ICollection<StoreOrderItem> StoreOrderItems { get; set; } = new List<StoreOrderItem>();
}

public sealed class Cart
{
    public int CartId { get; set; }
    public int UserId { get; set; }
    public DateTime UpdatedAt { get; set; }
    public AppUser User { get; set; } = null!;
    public ICollection<CartItem> Items { get; set; } = new List<CartItem>();
}

public sealed class CartItem
{
    public int CartItemId { get; set; }
    public int CartId { get; set; }
    public int ProductId { get; set; }
    public int Quantity { get; set; }
    public Cart Cart { get; set; } = null!;
    public Product Product { get; set; } = null!;
    public ICollection<StoreOrderItem> StoreOrderItems { get; set; } = new List<StoreOrderItem>();
}

public sealed class StoreOrder
{
    public int StoreOrderId { get; set; }
    public int PatientUserId { get; set; }
    public int? AddressId { get; set; }
    public string DeliveryAddressSnapshot { get; set; } = string.Empty;
    public decimal TotalAmount { get; set; }
    public string Status { get; set; } = "Pending";
    public string DeliveryStatus { get; set; } = "Not Started";
    public DateTime? DeliveredAt { get; set; }
    public DateTime? CancelledAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public AppUser Patient { get; set; } = null!;
    public ICollection<StoreOrderItem> Items { get; set; } = new List<StoreOrderItem>();
}

public sealed class StoreOrderItem
{
    public int StoreOrderItemId { get; set; }
    public int StoreOrderId { get; set; }
    public int CartItemId { get; set; }
    public int ProductId { get; set; }
    public int Quantity { get; set; }
    public decimal UnitPriceAtOrder { get; set; }
    public StoreOrder StoreOrder { get; set; } = null!;
    public CartItem CartItem { get; set; } = null!;
    public Product Product { get; set; } = null!;
}
