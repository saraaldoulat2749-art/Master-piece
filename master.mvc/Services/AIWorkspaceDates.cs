using System.Globalization;
using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public static class AIWorkspaceDates
{
    public static readonly TimeZoneInfo Jordan = TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman");
    public static DateTime Today => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, Jordan).Date;
    public static string Period(string text)
    {
        text = AIProductSearchService.Normalize(text);
        if (Regex.IsMatch(text, @"بعد\s*(?:بكرا|بكره|غد)|\bday after tomorrow\b")) return "dayAfterTomorrow";
        if (Regex.IsMatch(text, @"\blast month\b|الشهر (?:الماضي|السابق|اللي فات)|الشهر اللي راح") &&
            !Regex.IsMatch(text, @"\bthis month\b|(?:هذا|هاد) الشهر|هالشهر")) return "previousMonth";
        if (Regex.IsMatch(text, @"\blast week\b|الاسبوع (?:الماضي|السابق|اللي فات)") &&
            !Regex.IsMatch(text, @"\bthis week\b|(?:هذا|هاد) الاسبوع|هالاسبوع")) return "previousWeek";
        if (Regex.IsMatch(text, @"\bnext week\b|الاسبوع (?:الجاي|القادم|القادمها|المقبل|اللي جاي)")) return "nextWeek";
        if (Regex.IsMatch(text, @"\btomorrow\b|بكرا|بكره|غدا|غد\b")) return "tomorrow";
        if (Regex.IsMatch(text, @"\btoday\b|اليوم")) return "today";
        if (Regex.IsMatch(text, @"\bthis month\b|(?:هذا|هاد)\s+الشهر|هالشهر|الشهر (?:هاد|الحالي)")) return "month";
        if (Regex.IsMatch(text, @"\bweek\b|اسبوع|هالاسبوع")) return "week";
        if (Regex.IsMatch(text, @"\bupcoming\b|القادم|القادمه|الجاي")) return "upcoming";
        return "all";
    }

    // Appointment and care schedule columns use Jordan wall time. Payment timestamps use UTC.
    public static (DateTime? Start, DateTime? End) Bounds(string period, DateTime today)
    {
        var weekStart = today.AddDays(-(int)today.DayOfWeek);
        var monthStart = new DateTime(today.Year, today.Month, 1);
        return period switch
        {
            "today" => (today, today.AddDays(1)),
            "tomorrow" => (today.AddDays(1), today.AddDays(2)),
            "dayAfterTomorrow" => (today.AddDays(2), today.AddDays(3)),
            "week" => (weekStart, weekStart.AddDays(7)),
            "nextWeek" => (weekStart.AddDays(7), weekStart.AddDays(14)),
            "month" => (monthStart, monthStart.AddMonths(1)),
            "previousMonth" => (monthStart.AddMonths(-1), monthStart),
            "previousWeek" => (weekStart.AddDays(-7), weekStart),
            "upcoming" => (today, null),
            "all" => (null, null),
            _ => throw new ArgumentException("Invalid date period.")
        };
    }
    public static DateTime? ToUtc(DateTime? local) => local.HasValue
        ? TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(local.Value, DateTimeKind.Unspecified), Jordan) : null;
    public static string Format(DateTime date, bool arabic, bool utc = false)
    {
        if (utc) date = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(date, DateTimeKind.Utc), Jordan);
        return date.ToString("g", CultureInfo.GetCultureInfo(arabic ? "ar-JO" : "en-GB"));
    }
}
