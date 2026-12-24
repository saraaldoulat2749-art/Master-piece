using CarePlus.Mvc.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CarePlus.Mvc.Migrations
{
    [DbContext(typeof(CarePlusDbContext))]
    [Migration("20261215090000_AddPharmacyMedicineCategory")]
    public sealed class AddPharmacyMedicineCategory : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("IF COL_LENGTH(N'dbo.PharmacyMedicine', N'Category') IS NULL ALTER TABLE dbo.PharmacyMedicine ADD Category nvarchar(80) NULL;");
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Keep category data if this migration is rolled back; dropping it would destroy pharmacy listings.
        }
    }
}
