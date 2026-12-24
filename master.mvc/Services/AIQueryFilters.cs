using System.Globalization;
using System.Text.RegularExpressions;
using System.Text.Json;

namespace CarePlus.Mvc.Services;

// Only these comparisons can reach the query layer. The threshold is always
// parsed from the user's text and applied before ordering or limiting results.
public static class AIQueryFilters
{
    public sealed record StockRange(string Operator, int Quantity);

    public static StockRange? Stock(string message)
    {
        var text = AIProductSearchService.Normalize(message.Replace("<=", " at most ").Replace(">=", " at least ")
            .Replace("<", " below ").Replace(">", " above ").Replace("=", " equal to "));
        text = new string(text.Select(c => c is >= '٠' and <= '٩' ? (char)('0' + c - '٠') :
            c is >= '۰' and <= '۹' ? (char)('0' + c - '۰') : c).ToArray());
        var match = Regex.Match(text,
            @"(?<op>اقل من او يساوي|اقل من او يساوى|at most|less than or equal to|اكبر من او يساوي|at least|greater than or equal to|اقل من|اكثر من|اكبر من|يساوي|تساوي|مساوي|less than|more than|greater than|equal to|below|above|under|over|exactly|=|<|>)\s*(?<n>\d{1,7})(?!\d)",
            RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
        if (!match.Success || !int.TryParse(match.Groups["n"].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var n))
            return null;
        var op = match.Groups["op"].Value switch {
            "اقل من او يساوي" or "اقل من او يساوى" or "at most" or "less than or equal to" => "le",
            "اكبر من او يساوي" or "at least" or "greater than or equal to" => "ge",
            "اقل من" or "less than" or "below" or "under" or "<" => "lt",
            "اكثر من" or "اكبر من" or "more than" or "greater than" or "above" or "over" or ">" => "gt",
            _ => "eq" };
        return new(op, n);
    }

    public static StockRange? Stock(JsonElement parameters)
    {
        if (!parameters.TryGetProperty("stockOperator", out var op) ||
            !parameters.TryGetProperty("stockThreshold", out var n) || n.ValueKind != JsonValueKind.Number || !n.TryGetInt32(out var quantity)) return null;
        var value = op.GetString();
        return value is "lt" or "le" or "gt" or "ge" or "eq" && quantity is >= 0 and <= 9999999
            ? new(value!, quantity) : null;
    }

    public static string CommissionType(string message)
    {
        var t = AIProductSearchService.Normalize(message);
        if (Regex.IsMatch(t, @"طبيب|اطباء|الاطبا|الاطباء|دكتور|doctor|appointment")) return "Appointment";
        if (Regex.IsMatch(t, @"تمريض|ممرض|nurs|care")) return "Care";
        if (Regex.IsMatch(t, @"صيدلي|pharmac")) return "Pharmacy";
        if (Regex.IsMatch(t, @"المتجر|store|منتجات")) return "Store";
        return "";
    }

    public static string SalesMetric(string message)
    {
        var t = AIProductSearchService.Normalize(message);
        if (Regex.IsMatch(t, @"ملخص|تقرير|تفاصيل|summary|report|breakdown")) return "summary";
        if (Regex.IsMatch(t, @"اكثر|اعلي|most|top|best.selling|best seller|highest")) return "top";
        if (Regex.IsMatch(t, @"كم|قديش|عدد|how many|number of|units sold")) return "units";
        return "summary";
    }
}
