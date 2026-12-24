using System.Globalization;
using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public static class AIPharmacyIntent
{
    private static string Text(string s) => AIProductSearchService.Normalize(AIScopeValidator.Normalize(s));
    private static bool Has(string s, string p) => Regex.IsMatch(s, p, RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));

    public static bool MedicalDosage(string s) => Has(Text(s),
        @"جرع|اخذ|اخد|اتناول|تناول|اعطي(?!ني)|لطفلي|لطفل|كل كم ساعه|\b(?:dose|dosage|take|taking|mg per)\b");

    public static bool InventoryQuantity(string s) => !MedicalDosage(s) &&
        Has(Text(s), @"عندي|عنا|بالمخزون|مخزوني|صيدليتي|\b(?:in stock|inventory|do i have|we have)\b") &&
        MedicineQuery(s) is not null;

    public static bool MedicalQuestion(string s) => MedicalDosage(s) ||
        Has(Text(s), @"اعراض|اثار (?:ال)?جانبيه|اثاره (?:ال)?جانبيه|موانع الاستعمال|موانع الاستخدام|ليش يستخدم|لماذا يستخدم|ما استخدام|شو استخدام|شو وظيفه|\b(?:side effects?|contraindications?|what is .+ used for|medical uses?)\b");

    public static bool AddNewMedicine(string s)
    {
        var text = Text(s);
        return Has(text, @"اضيف|اضافه|ضيف|سجل|انشئ|\b(?:add|create|register)\b")
            && Has(text, @"دواء|دوا|ادويه|منتج|\b(?:medicine|medication|product)\b")
            && (Has(text, @"جديد|جديده|المخزون|الكتالوج|\b(?:new|inventory|catalog)\b")
                || Has(text, @"\b(?:add|create)\s+(?:a\s+)?(?:medicine|medication|product)\b"))
            && !Has(text, @"طلب|سله|\b(?:order|cart)\b");
    }

    public static bool Delivery(string s) => Has(Text(s), @"وين|اين|موقع|عنوان|لوكيشن|خريطه|\b(?:where|address|location|map)\b") &&
        Has(Text(s), @"توصيل|الطلب|طلب|زبون|عميل|\b(?:delivery|order|customer)\b");

    public static string ActionText(string s)
    {
        var t = Text(s);
        t = Regex.Replace(t, @"^(?:وافق|وافقلي)\s+(?:علي\s+|ع\s+|ع(?=ال))", "اقبل ");
        t = Regex.Replace(t, @"^اقبللي\s+", "اقبل ");
        return Regex.Replace(t, @"^ارفضلي\s+", "ارفض ");
    }

    public static bool Ready(string s) => Has(Text(s), @"^(?:غير|حدث|خلي|حط|set|mark|change)\b") &&
        Has(Text(s), @"جاهز|جاهزه|\bready\b");

    public static bool NewOrders(string s) => Has(Text(s), @"جديد|الجديده|الجدد|وارد|\b(?:new|incoming)\b");

    public static string? Section(string s)
    {
        var t = Text(s);
        if (MedicalDosage(t)) return null;
        if (Has(t, @"\b(?:best.selling|top sellers?|sales|sold|sell|demand)\b|الاكثر مبيعا|اكثر دواء|اكثر دوا|عليه طلب|بعت|مبيعات|المبيعات|انباع|انبيع|يبيع|بيع")) return "sales";
        if (Has(t, @"\b(?:earnings|revenue|commission|payments?|finance|balance|net)\b|ارباح|ربحت|ربحي|عمول|مدفوع|ايراد|دخل|رصيد|متبقي")) return "finance";
        if (Has(t, @"\borders?\b|طلب|طلبات")) return "orders";
        if (MedicineQuery(t) is not null || Has(t, @"خلص|خلصت|قربت تخلص|نفد|نفذت|مخزون|\b(?:inventory|stock|medicines?|medications?)\b|ادويه|دواء|دوا")) return "inventory";
        return null;
    }

    public static string InventoryMetric(string s)
    {
        var t = Text(s);
        if (Has(t, @"ارخص|اقل سعر|\b(?:cheapest|lowest price)\b")) return "min";
        if (Has(t, @"اغلي|اعلي سعر|\b(?:most expensive|highest price)\b")) return "max";
        if (Has(t, @"(?:كم|قديش|عدد)\s+(?:من\s+)?(?:نوع|انواع|صنف|اصناف)\s+(?:ال)?(?:دواء|دوا|ادويه)|\b(?:how many|count|number of)\s+(?:distinct\s+)?(?:medicine|medication)\s+types\b")) return "types";
        return "";
    }

    public static string StockFilter(string s)
    {
        var t = Text(s);
        if (Has(t, @"قرب|قليله|قليل|منخفض|\blow\b")) return "low";
        if (Has(t, @"خلص|نفد|نفذ|غير متوفر|مخزونها صفر|مخزون صفر|\bout of stock\b|zero stock")) return "out";
        return "";
    }

    public static string? MedicineQuery(string s)
    {
        var t = Text(s);
        if (InventoryMetric(t).Length > 0 || Has(t, @"\borders?\b|طلب|طلبات")) return null;
        // Extract the item after a quantity unit, or an explicit inventory lookup.
        var m = Regex.Match(t, @"(?:كم|قديش|شو عدد|عدد|how many)\s+(?:حبه|حبات|علبه|علب|قرص|اقراص|وحده|pills?|tablets?|units?|boxes?)\s+(.+?)(?:\s+(?:عندي|عنا|متوفر|بالمخزون|في مخزني|in stock|(?:do i have|we have)(?: in stock)?))?$");
        if (!m.Success) m = Regex.Match(t, @"(?:مخزون|inventory of|stock of|كم عندي من|كم عنا من|بكم)\s+(.+?)(?:\s+(?:عندي|بالمخزون))?$");
        if (!m.Success) m = Regex.Match(t, @"^(?:كم|قديش|how many)\s+(.+?)\s+(?:عندي|عنا|بالمخزون|(?:do i have|we have)(?: in stock)?)$");
        if (!m.Success) return null;
        var q = m.Groups[1].Value.Trim();
        q = Regex.Replace(q, @"(?:\s+(?:عندي|عنا|متوفر|بالمخزون|في مخزني|in stock|do i have|we have))+$", "").Trim();
        if (q.StartsWith("of ", StringComparison.Ordinal)) q = q[3..].Trim();
        if (q.StartsWith("من ", StringComparison.Ordinal)) q = q[3..].Trim();
        return q.Length is >= 2 and <= 100 ? q : null;
    }

    public static string? MapUrl(decimal? lat, decimal? lon) => lat is >= -90 and <= 90 && lon is >= -180 and <= 180
        ? "https://www.google.com/maps/search/?api=1&query=" + Uri.EscapeDataString(
            lat.Value.ToString(CultureInfo.InvariantCulture) + "," + lon.Value.ToString(CultureInfo.InvariantCulture)) : null;
}
