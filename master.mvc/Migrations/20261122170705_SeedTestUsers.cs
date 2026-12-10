using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace CarePlus.Mvc.Migrations
{
    /// <inheritdoc />
    public partial class SeedTestUsers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.InsertData(
                table: "Role",
                columns: new[] { "RoleId", "RoleName" },
                values: new object[,]
                {
                    { 1, "Patient" },
                    { 2, "Doctor" },
                    { 3, "Nurse" },
                    { 4, "Pharmacy" },
                    { 5, "Admin" }
                });

            migrationBuilder.InsertData(
                table: "User",
                columns: new[] { "UserId", "CreatedAt", "Email", "FullName", "IsActive", "PasswordHash", "Phone", "RoleId" },
                values: new object[,]
                {
                    { 1, new DateTime(2026, 11, 22, 0, 0, 0, 0, DateTimeKind.Utc), "ahmad.ali@careplus.test", "Ahmad Ali", true, "TEST_ACCOUNT_NOT_FOR_PRODUCTION", "0791001001", 1 },
                    { 2, new DateTime(2026, 11, 22, 0, 0, 0, 0, DateTimeKind.Utc), "lina.ahmad@careplus.test", "Dr. Lina Ahmad", true, "TEST_ACCOUNT_NOT_FOR_PRODUCTION", "0792001002", 2 },
                    { 3, new DateTime(2026, 11, 22, 0, 0, 0, 0, DateTimeKind.Utc), "sara.khaled@careplus.test", "Sara Khaled", true, "TEST_ACCOUNT_NOT_FOR_PRODUCTION", "0793001003", 3 },
                    { 4, new DateTime(2026, 11, 22, 0, 0, 0, 0, DateTimeKind.Utc), "shifa@careplus.test", "Al-Shifa Pharmacy", true, "TEST_ACCOUNT_NOT_FOR_PRODUCTION", "0794001004", 4 },
                    { 5, new DateTime(2026, 11, 22, 0, 0, 0, 0, DateTimeKind.Utc), "admin@careplus.test", "Kareem Ahmad", true, "TEST_ACCOUNT_NOT_FOR_PRODUCTION", "0799001005", 5 }
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DeleteData(
                table: "User",
                keyColumn: "UserId",
                keyValue: 1);

            migrationBuilder.DeleteData(
                table: "User",
                keyColumn: "UserId",
                keyValue: 2);

            migrationBuilder.DeleteData(
                table: "User",
                keyColumn: "UserId",
                keyValue: 3);

            migrationBuilder.DeleteData(
                table: "User",
                keyColumn: "UserId",
                keyValue: 4);

            migrationBuilder.DeleteData(
                table: "User",
                keyColumn: "UserId",
                keyValue: 5);

            migrationBuilder.DeleteData(
                table: "Role",
                keyColumn: "RoleId",
                keyValue: 1);

            migrationBuilder.DeleteData(
                table: "Role",
                keyColumn: "RoleId",
                keyValue: 2);

            migrationBuilder.DeleteData(
                table: "Role",
                keyColumn: "RoleId",
                keyValue: 3);

            migrationBuilder.DeleteData(
                table: "Role",
                keyColumn: "RoleId",
                keyValue: 4);

            migrationBuilder.DeleteData(
                table: "Role",
                keyColumn: "RoleId",
                keyValue: 5);
        }
    }
}
