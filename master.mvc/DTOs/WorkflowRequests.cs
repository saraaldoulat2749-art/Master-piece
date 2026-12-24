using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Text.Json;

namespace CarePlus.Mvc.DTOs;

public sealed record BookingRequest(int DoctorId, string Date, string Time, string? PatientName = null);
public sealed record CareBookingRequest(int NurseId, string Date, string Time, decimal Duration, string ElderlyName, string Address, string Service);
public sealed record StatusRequest([Required, StringLength(30)] string Status, [StringLength(1000)] string? Reason = null);
public sealed record ScheduleDayRequest(int Day, string Start, string End, string? BreakStart = null, string? BreakEnd = null, bool FullDay = false);
public sealed record ProviderProfileRequest([Required, StringLength(150)] string Name, [StringLength(30)] string? Phone, [StringLength(500)] string? Workplace, [StringLength(700)] string? Address, [Range(typeof(decimal),"0.01","100000")] decimal Fee, int? SpecialtyId = null);

public static class WorkflowInput
{
    public static string Text(JsonElement data, string name, string fallback = "") => data.ValueKind==JsonValueKind.Object && data.TryGetProperty(name,out var value) && value.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined) ? value.ToString() : fallback;
    public static int Number(JsonElement data,string name) => int.TryParse(Text(data,name),out var id) ? id : 0;
    public static decimal Amount(JsonElement data,string name) => decimal.TryParse(Text(data,name),NumberStyles.Number,CultureInfo.InvariantCulture,out var value) ? value : 0;
    public static DateTime Start(string date,string time, DateTime? utcNow = null)
    {
        var formats = new[] { "yyyy-MM-ddTHH:mm", "yyyy-MM-ddThh:mm tt", "yyyy-MM-ddTh:mm tt" };
        if (!DateTime.TryParseExact(date.Trim()+"T"+time.Trim().ToUpperInvariant(),formats,CultureInfo.InvariantCulture,DateTimeStyles.None,out var start)) throw new ArgumentException("Choose a valid date and time.");
        var now = TimeZoneInfo.ConvertTimeFromUtc(utcNow ?? DateTime.UtcNow,TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman"));
        if (start <= now) throw new ArgumentException("Choose a future date and time.");
        return DateTime.SpecifyKind(start,DateTimeKind.Unspecified);
    }
    public static bool Overlaps(DateTime a,DateTime b,DateTime c,DateTime d) => a < d && c < b;
    public static string Status(string value) => value switch {"Requested" => "Pending", "In progress" => "In Progress", "Delivered" => "Completed", _ => value};
}
