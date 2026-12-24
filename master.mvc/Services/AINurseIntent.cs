using System.Globalization;
using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public static class AINurseIntent
{
    private static string Text(string value) => AIProductSearchService.Normalize(AIScopeValidator.Normalize(value));
    private static bool Has(string value, string pattern) => Regex.IsMatch(value, pattern, RegexOptions.CultureInvariant,
        TimeSpan.FromMilliseconds(100));

    public static int Position(string value)
    {
        // Arabic commonly attaches the preposition to the ordinal (لأول زيارة).
        var t = Regex.Replace(Text(value), @"(?:^|\s)(?:عال|للال|لل|ل)(?=اول|ثاني|تاني|ثالث|تالت)", " ");
        return AIConversationIntent.Position(t.Trim());
    }

    public static string ActionText(string normalized)
    {
        var t = Regex.Replace(normalized, @"^(?:وافق|وافقلي)\s+(?:علي\s+|ع\s+|ع(?=ال))", "اقبل ");
        t = Regex.Replace(t, @"^اقبللي\s+", "اقبل ");
        t = Regex.Replace(t, @"^ارفضلي\s+", "ارفض ");
        t = Regex.Replace(t, @"^approve\s+", "accept ");
        return Regex.Replace(t, @"^(?:decline|deny)\s+", "reject ");
    }

    public static bool LocationRequested(string value)
    {
        var t = Text(value);
        return Has(t, @"\b(?:where|address|location|map)\b|وين|اين|موقع|عنوان|لوكيشن|مكان") &&
            (Has(t, @"زياره|طلب|مريض|رعايه|موقعه|عنوانه|\b(?:visit|request|patient|care)\b") || Position(t) > 0);
    }

    public static string LocationFilter(string value)
    {
        var t = Text(value);
        if (Has(t, @"عياده|عيادات|\bclinic\b")) return "clinic";
        if (Has(t, @"مستشفي|مستشفيات|\bhospital\b|مرافقه")) return "hospital";
        if (Has(t, @"منزلي|المنزل|بالبيت|عالبيت|ع البيت|\bhome\b")) return "home";
        return "";
    }

    // The current catalog has no structured location-type field. Classify only
    // explicit service names; an unknown service must not be treated as a clinic.
    public static string ServiceLocation(string name)
    {
        var t = Text(name);
        if (Has(t, @"clinic|عياده|عيادات")) return "clinic";
        if (Has(t, @"home|منزلي|المنزل|بالبيت")) return "home";
        // The existing booking service maps this catalog entry to hospital
        // accompaniment. Other companion services have no recorded location.
        if (t == "companion care visit" || Has(t, @"hospital|مستشفي")) return "hospital";
        return "unknown";
    }

    public static bool ServicePrices(string value)
    {
        var t = Text(value);
        return Has(t, @"خدمه|خدمات|\bservices?\b") &&
            Has(t, @"سعر|اسعار|رسوم|اغلي|ارخص|بقدم|بتقدم|اقدم|خدماتي|\b(?:prices?|rates?|cost|expensive|offer|services)\b");
    }

    public static bool HighestPrice(string value) => Has(Text(value), @"اغلي|اعلي سعر|\b(?:most expensive|highest)\b");
    public static bool Upcoming(string value) => Has(Text(value), @"القادم|القادمه|الجاي|الجايه|القريبه|\bupcoming\b");

    public static string ServiceLabel(string name, bool ar) => !ar ? name : Text(name) switch
    {
        "home nursing visit" => "زيارة تمريض منزلية",
        "companion care visit" => "زيارة مرافقة في المستشفى",
        _ => name
    };

    public static string LocationLabel(string type, bool ar) => (type, ar) switch
    {
        ("home", true) => "منزلي", ("clinic", true) => "عيادة", ("hospital", true) => "مرافقة في المستشفى",
        (_, true) => "غير محدد", ("home", false) => "Home", ("clinic", false) => "Clinic",
        ("hospital", false) => "Hospital companion", _ => "Not specified"
    };

    public static string? MapUrl(string address)
    {
        if (string.IsNullOrWhiteSpace(address)) return null;
        // Only use explicit coordinates when present in the stored snapshot.
        var match = Regex.Match(address, @"(?:geo:|lat(?:itude)?\s*[=:]\s*)(-?\d{1,2}(?:\.\d+)?)\s*[,;]\s*(?:(?:lng|lon|longitude)\s*[=:]\s*)?(-?\d{1,3}(?:\.\d+)?)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
        var query = address;
        if (match.Success && decimal.TryParse(match.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var lat) &&
            decimal.TryParse(match.Groups[2].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var lon) &&
            lat is >= -90 and <= 90 && lon is >= -180 and <= 180)
            query = $"{lat.ToString(CultureInfo.InvariantCulture)},{lon.ToString(CultureInfo.InvariantCulture)}";
        return "https://www.google.com/maps/search/?api=1&query=" + Uri.EscapeDataString(query);
    }
}
