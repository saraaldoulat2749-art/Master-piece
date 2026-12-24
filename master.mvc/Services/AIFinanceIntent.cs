using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public static class AIFinanceIntent
{
    public static string Metric(string message)
    {
        var t = AIProductSearchService.Normalize(message);
        bool Has(string pattern) => Regex.IsMatch(t, pattern, RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
        if (Has(@"ملخص|احصائيات|تقرير مالي|\b(?:financial summary|financial report|finance summary|all finances)\b|قارن|\bcompare\b")) return "summary";
        if (Has(@"اشتراك.{0,20}(?:ai|الذكاء|المساعد)|(?:ai|الذكاء|المساعد).{0,20}اشتراك|\b(?:ai subscriptions?|subscription revenue)\b")) return "aiRevenue";
        if (Has(@"(?:نسبه|نسبه|rate).{0,20}(?:عمول|commission)|(?:عمول|commission).{0,20}(?:نسبه|rate)")) return "commissionRate";
        if (Has(@"عمول|\bcommission\b")) return "commission";
        if (Has(@"استلمت|استلمته|\b(?:actually received|received in cash|paid out)\b")) return "received";
        if (Has(@"متبقي|المتبقي|رصيد|\b(?:balance|outstanding)\b")) return "balance";
        if (Has(@"معلق|معلقه|\bpending\b")) return "pending";
        if (Has(@"محصل|محصله|مدفوع|\b(?:collected|payments|paid)\b")) return "collected";
        if (Has(@"ارباح|ربحت|ربحي|ايراد|دخل|صافي|\b(?:earnings|earned|profit|profits|net|revenue)\b")) return "earnings";
        return "summary";
    }
}
