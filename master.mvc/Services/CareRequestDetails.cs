using System.Text.Json;
using System.Text.Json.Nodes;
using CarePlus.Mvc.Data;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

internal static class CareRequestDetails
{
    // Keep only fields from the care form. Prices, status and account IDs remain server-owned.
    private static readonly (string Input, string Output, int Limit)[] Fields = [
        ("customerName", "contactName", 150), ("client", "contactName", 150),
        ("customerPhone", "contactPhone", 30), ("phone", "contactPhone", 30), ("email", "contactEmail", 254),
        ("city", "city", 100), ("area", "area", 150), ("schedule", "schedule", 100), ("shift", "shift", 100),
        ("pickupType", "pickupType", 100), ("pickupAddress", "pickupAddress", 700),
        ("destination", "destination", 700), ("destinationType", "destinationType", 100),
        ("tripOption", "tripOption", 100), ("waitAppointment", "waitAppointment", 10),
        ("insideFacility", "insideFacility", 10), ("instructions", "notes", 400), ("notes", "notes", 400)
    ];

    public static string? FromInput(JsonElement input)
    {
        var details = new JsonObject();
        foreach (var (source, target, limit) in Fields)
        {
            if (input.ValueKind != JsonValueKind.Object || !input.TryGetProperty(source, out var field) || field.ValueKind != JsonValueKind.String) continue;
            var value = field.GetString()?.Trim();
            if (string.IsNullOrEmpty(value)) continue;
            if (value.Length > limit) throw new ArgumentException("A care request field exceeds its maximum length.");
            details[target] = value;
        }
        if (input.ValueKind == JsonValueKind.Object && input.TryGetProperty("tasks", out var tasks) && tasks.ValueKind == JsonValueKind.Array)
        {
            var values = new JsonArray();
            foreach (var task in tasks.EnumerateArray().Take(20))
            {
                if (task.ValueKind != JsonValueKind.String) continue;
                var value = task.GetString()?.Trim();
                if (string.IsNullOrEmpty(value)) continue;
                if (value.Length > 200) throw new ArgumentException("A requested task exceeds its maximum length.");
                values.Add(value);
            }
            if (values.Count > 0) details["tasks"] = values;
        }
        return details.Count == 0 ? null : details.ToJsonString();
    }

    public static async Task<bool> HasColumnAsync(CarePlusDbContext db, CancellationToken token) =>
        await db.Database.SqlQueryRaw<int>("SELECT CASE WHEN COL_LENGTH(N'dbo.CareRequest', N'DetailsJson') IS NULL THEN 0 ELSE 1 END AS [Value]").SingleAsync(token) == 1;
}
