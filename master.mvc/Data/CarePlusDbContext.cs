using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Data;

public sealed partial class CarePlusDbContext(DbContextOptions<CarePlusDbContext> options) : DbContext(options)
{
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<Cart> Carts => Set<Cart>();
    public DbSet<CartItem> CartItems => Set<CartItem>();
    public DbSet<StoreOrder> StoreOrders => Set<StoreOrder>();
    public DbSet<StoreOrderItem> StoreOrderItems => Set<StoreOrderItem>();

    public DbSet<UserState> UserStates => Set<UserState>();
    public DbSet<UserProfile> UserProfiles => Set<UserProfile>();
    public DbSet<PasswordReset> PasswordResets => Set<PasswordReset>();
    public DbSet<ExternalLogin> ExternalLogins => Set<ExternalLogin>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        ConfigureWorkflows(builder);
        builder.Entity<ExternalLogin>(entity => {
            entity.ToTable("CarePlusExternalLogin", table => table.ExcludeFromMigrations());
            entity.HasKey(x => new { x.Provider, x.Subject });
            entity.Property(x => x.Provider).HasMaxLength(32);
            entity.Property(x => x.Subject).HasMaxLength(255).UseCollation("Latin1_General_100_BIN2");
            entity.Property(x => x.UserId).HasColumnName("UserID");
            entity.HasIndex(x => new { x.UserId, x.Provider }).IsUnique();
            entity.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.NoAction);
        });
        builder.Entity<UserState>(entity => {
            entity.ToTable("CarePlusUserState", table => table.ExcludeFromMigrations());
            entity.HasKey(x => new { x.UserId, x.StateKey });
            entity.Property(x => x.UserId).HasColumnName("UserID");
            entity.Property(x => x.StateKey).HasMaxLength(150);
        });
        builder.Entity<UserProfile>(entity => {
            entity.ToTable("CarePlusUserProfile", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.UserId); entity.Property(x => x.UserId).HasColumnName("UserID").ValueGeneratedNever();
        });
        builder.Entity<PasswordReset>(entity => {
            entity.ToTable("CarePlusPasswordReset", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.TokenHash); entity.Property(x => x.TokenHash).HasColumnType("char(64)");
            entity.Property(x => x.UserId).HasColumnName("UserID");
        });
        builder.Entity<Role>(entity =>
        {
            entity.ToTable("Role");
            entity.HasKey(x => x.RoleId).HasName("PK_Role");
            entity.Property(x => x.RoleName).HasMaxLength(40).IsRequired();
            entity.HasIndex(x => x.RoleName).IsUnique().HasDatabaseName("UQ_Role_RoleName");
            entity.HasData(
                new Role { RoleId = 1, RoleName = "Patient" },
                new Role { RoleId = 2, RoleName = "Doctor" },
                new Role { RoleId = 3, RoleName = "Nurse" },
                new Role { RoleId = 4, RoleName = "Pharmacy" },
                new Role { RoleId = 5, RoleName = "Admin" });
        });

        builder.Entity<AppUser>(entity =>
        {
            entity.ToTable("User");
            entity.HasKey(x => x.UserId).HasName("PK_User");
            entity.Property(x => x.FullName).HasMaxLength(150).IsRequired();
            entity.Property(x => x.Email).HasMaxLength(254).IsRequired();
            entity.Property(x => x.PasswordHash).HasMaxLength(500).IsRequired();
            entity.Property(x => x.Phone).HasMaxLength(30);
            entity.HasIndex(x => x.Email).IsUnique().HasDatabaseName("UX_User_Email");
            entity.HasOne(x => x.Role).WithMany(x => x.Users).HasForeignKey(x => x.RoleId).HasConstraintName("FK_User_Role");
            entity.HasData(
                new AppUser { UserId = 1, RoleId = 1, FullName = "Ahmad Ali", Email = "ahmad.ali@careplus.test", PasswordHash = "TEST_ACCOUNT_NOT_FOR_PRODUCTION", Phone = "0791001001", IsActive = true, CreatedAt = new DateTime(2026, 11, 22, 0, 0, 0, DateTimeKind.Utc) },
                new AppUser { UserId = 2, RoleId = 2, FullName = "Dr. Lina Ahmad", Email = "lina.ahmad@careplus.test", PasswordHash = "TEST_ACCOUNT_NOT_FOR_PRODUCTION", Phone = "0792001002", IsActive = true, CreatedAt = new DateTime(2026, 11, 22, 0, 0, 0, DateTimeKind.Utc) },
                new AppUser { UserId = 3, RoleId = 3, FullName = "Sara Khaled", Email = "sara.khaled@careplus.test", PasswordHash = "TEST_ACCOUNT_NOT_FOR_PRODUCTION", Phone = "0793001003", IsActive = true, CreatedAt = new DateTime(2026, 11, 22, 0, 0, 0, DateTimeKind.Utc) },
                new AppUser { UserId = 4, RoleId = 4, FullName = "Al-Shifa Pharmacy", Email = "shifa@careplus.test", PasswordHash = "TEST_ACCOUNT_NOT_FOR_PRODUCTION", Phone = "0794001004", IsActive = true, CreatedAt = new DateTime(2026, 11, 22, 0, 0, 0, DateTimeKind.Utc) },
                new AppUser { UserId = 5, RoleId = 5, FullName = "Kareem Ahmad", Email = "admin@careplus.test", PasswordHash = "TEST_ACCOUNT_NOT_FOR_PRODUCTION", Phone = "0799001005", IsActive = true, CreatedAt = new DateTime(2026, 11, 22, 0, 0, 0, DateTimeKind.Utc) });
        });

        builder.Entity<Category>(entity =>
        {
            entity.ToTable("Category");
            entity.HasKey(x => x.CategoryId).HasName("PK_Category");
            entity.Property(x => x.CategoryName).HasMaxLength(120).IsRequired();
            entity.HasIndex(x => x.CategoryName).IsUnique().HasDatabaseName("UQ_Category_Name");
            entity.HasData(
                new Category { CategoryId = 1, CategoryName = "First Aid" },
                new Category { CategoryId = 2, CategoryName = "Medical Devices" },
                new Category { CategoryId = 3, CategoryName = "Personal Care" },
                new Category { CategoryId = 4, CategoryName = "Vitamins" });
        });

        builder.Entity<Product>(entity =>
        {
            entity.ToTable("Product");
            entity.HasKey(x => x.ProductId).HasName("PK_Product");
            entity.Property(x => x.ProductName).HasMaxLength(200).IsRequired();
            entity.Property(x => x.UnitPrice).HasPrecision(12, 2);
            entity.HasOne(x => x.Category).WithMany(x => x.Products).HasForeignKey(x => x.CategoryId).HasConstraintName("FK_Product_Category");
            entity.HasData(
                new Product { ProductId = 1, CategoryId = 1, ProductName = "First Aid Kit - Medium", Description = "Essential bandages, wipes and gauze pads.", UnitPrice = 12.50m, StockQuantity = 85, IsActive = true },
                new Product { ProductId = 2, CategoryId = 2, ProductName = "Digital Thermometer", Description = "Fast-reading thermometer for home use.", UnitPrice = 7.25m, StockQuantity = 120, IsActive = true },
                new Product { ProductId = 3, CategoryId = 3, ProductName = "Hand Sanitizer 500 ml", Description = "Alcohol-based hand sanitizer with pump dispenser.", UnitPrice = 3.75m, StockQuantity = 160, IsActive = true },
                new Product { ProductId = 4, CategoryId = 4, ProductName = "Vitamin D3 1000 IU", Description = "Bottle of 60 vitamin D3 tablets.", UnitPrice = 8.50m, StockQuantity = 95, IsActive = true });
        });

        builder.Entity<Cart>(entity =>
        {
            entity.ToTable("Cart");
            entity.HasKey(x => x.CartId).HasName("PK_Cart");
            entity.HasIndex(x => x.UserId).IsUnique().HasDatabaseName("UQ_Cart_User");
            entity.HasOne(x => x.User).WithMany(x => x.Carts).HasForeignKey(x => x.UserId).HasConstraintName("FK_Cart_User");
        });

        builder.Entity<CartItem>(entity =>
        {
            entity.ToTable("CartItem");
            entity.HasKey(x => x.CartItemId).HasName("PK_CartItem");
            entity.HasIndex(x => new { x.CartId, x.ProductId }).IsUnique().HasDatabaseName("UQ_CartItem_CartProduct");
            entity.HasOne(x => x.Cart).WithMany(x => x.Items).HasForeignKey(x => x.CartId).HasConstraintName("FK_CartItem_Cart");
            entity.HasOne(x => x.Product).WithMany(x => x.CartItems).HasForeignKey(x => x.ProductId).HasConstraintName("FK_CartItem_Product");
        });

        builder.Entity<StoreOrder>(entity =>
        {
            entity.ToTable("StoreOrder");
            entity.HasKey(x => x.StoreOrderId).HasName("PK_StoreOrder");
            entity.Property(x => x.DeliveryAddressSnapshot).HasMaxLength(700).IsRequired();
            entity.Property(x => x.TotalAmount).HasPrecision(12, 2);
            entity.Property(x => x.Status).HasMaxLength(25).IsRequired();
            entity.Property(x => x.DeliveryStatus).HasMaxLength(25).IsRequired();
            entity.HasOne(x => x.Patient).WithMany(x => x.StoreOrders).HasForeignKey(x => x.PatientUserId).HasConstraintName("FK_StoreOrder_Patient");
        });

        builder.Entity<StoreOrderItem>(entity =>
        {
            entity.ToTable("StoreOrderItem");
            entity.HasKey(x => x.StoreOrderItemId).HasName("PK_StoreOrderItem");
            entity.Property(x => x.UnitPriceAtOrder).HasPrecision(12, 2);
            entity.HasOne(x => x.StoreOrder).WithMany(x => x.Items).HasForeignKey(x => x.StoreOrderId)
                .OnDelete(DeleteBehavior.NoAction).HasConstraintName("FK_StoreOrderItem_Order");
            entity.HasOne(x => x.CartItem).WithMany(x => x.StoreOrderItems).HasForeignKey(x => x.CartItemId)
                .OnDelete(DeleteBehavior.NoAction).HasConstraintName("FK_StoreOrderItem_CartItem");
            entity.HasOne(x => x.Product).WithMany(x => x.StoreOrderItems).HasForeignKey(x => x.ProductId)
                .OnDelete(DeleteBehavior.NoAction).HasConstraintName("FK_StoreOrderItem_Product");
        });
    }
}
