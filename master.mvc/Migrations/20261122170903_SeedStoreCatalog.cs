using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace CarePlus.Mvc.Migrations
{
    /// <inheritdoc />
    public partial class SeedStoreCatalog : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.InsertData(
                table: "Category",
                columns: new[] { "CategoryId", "CategoryName" },
                values: new object[,]
                {
                    { 1, "First Aid" },
                    { 2, "Medical Devices" },
                    { 3, "Personal Care" },
                    { 4, "Vitamins" }
                });

            migrationBuilder.InsertData(
                table: "Product",
                columns: new[] { "ProductId", "CategoryId", "Description", "IsActive", "ProductName", "StockQuantity", "UnitPrice" },
                values: new object[,]
                {
                    { 1, 1, "Essential bandages, wipes and gauze pads.", true, "First Aid Kit - Medium", 85, 12.50m },
                    { 2, 2, "Fast-reading thermometer for home use.", true, "Digital Thermometer", 120, 7.25m },
                    { 3, 3, "Alcohol-based hand sanitizer with pump dispenser.", true, "Hand Sanitizer 500 ml", 160, 3.75m },
                    { 4, 4, "Bottle of 60 vitamin D3 tablets.", true, "Vitamin D3 1000 IU", 95, 8.50m }
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DeleteData(
                table: "Product",
                keyColumn: "ProductId",
                keyValue: 1);

            migrationBuilder.DeleteData(
                table: "Product",
                keyColumn: "ProductId",
                keyValue: 2);

            migrationBuilder.DeleteData(
                table: "Product",
                keyColumn: "ProductId",
                keyValue: 3);

            migrationBuilder.DeleteData(
                table: "Product",
                keyColumn: "ProductId",
                keyValue: 4);

            migrationBuilder.DeleteData(
                table: "Category",
                keyColumn: "CategoryId",
                keyValue: 1);

            migrationBuilder.DeleteData(
                table: "Category",
                keyColumn: "CategoryId",
                keyValue: 2);

            migrationBuilder.DeleteData(
                table: "Category",
                keyColumn: "CategoryId",
                keyValue: 3);

            migrationBuilder.DeleteData(
                table: "Category",
                keyColumn: "CategoryId",
                keyValue: 4);
        }
    }
}
