using CarePlus.Mvc.Data;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

internal static class PharmacySchema
{
    public static async Task<bool> HasMedicineCategoryAsync(CarePlusDbContext db, CancellationToken token) =>
        await db.Database.SqlQueryRaw<int>("SELECT CASE WHEN COL_LENGTH(N'dbo.PharmacyMedicine', N'Category') IS NULL THEN 0 ELSE 1 END AS [Value]")
            .SingleAsync(token) == 1;
}
