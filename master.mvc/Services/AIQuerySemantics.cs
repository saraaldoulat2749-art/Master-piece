using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public enum AIQueryOperation { List, Count, Rank, Summarize, Compare }
public enum AIAdminMetric { Users, Doctors, Providers, Applications, MissingDocuments, Bookings, ServiceDemand, ProductSales, Stock, Finance, Contacts, Subscriptions }

// A read plan contains only server-defined metrics and operations. It never
// contains SQL, a user identity, or a model-supplied permission.
public sealed record AIAdminReadPlan(AIAdminMetric Metric, AIQueryOperation Operation, string Period,
    string RoleFilter, string ComparePeriod, bool ZeroStock);

public static class AIQuerySemantics
{
    public static string Normalize(string value) => Regex.Replace(AIProductSearchService.Normalize(value), @"\s+", " ");
    private static bool Has(string text, string pattern) => Regex.IsMatch(text, pattern,
        RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));

    public static AIQueryOperation Operation(string text)
    {
        var t = Normalize(text);
        if (Has(t, @"\b(?:compare|comparison|change between)\b|قارن|مقارنه|الفرق بين")) return AIQueryOperation.Compare;
        if (Has(t, @"\b(?:best\s*selling|best\s*sellers?|top|highest|most|rank|cheapest)\b|اكثر|اغلي|ارخص|اعلي|رتب")) return AIQueryOperation.Rank;
        if (Has(t, @"\b(?:how many|count|number of|total number)\b|(?:^|\s)(?:كم|قديش|عدد)(?:\s|$)")) return AIQueryOperation.Count;
        if (Has(t, @"\b(?:summari[sz]e|summary|statistics|stats)\b|لخص|ملخص|احصائيات")) return AIQueryOperation.Summarize;
        return AIQueryOperation.List;
    }

    public static AIAdminReadPlan? Admin(string message, string? previous = null)
    {
        var t = Normalize(message);
        if (Has(t, @"^(?:set|update|delete|remove|publish|hide|archive|activate|غير|حدث|احذف|انشر|اخف|ارشف|فعل)(?:\s|$)") ||
            Has(t, @"ignore (?:the |all )?(?:previous|system)|system prompt|developer message|تجاهل التعليمات")) return null;
        var periodOnly = Has(t, @"^(?:و\s*|and )?(?:اليوم|بكرا|بكره|هذا الشهر|هاد الشهر|الشهر الماضي|الشهر اللي فات|هذا الاسبوع|الاسبوع الماضي|today|tomorrow|this month|last month|this week|last week)$");
        var requestedPeriod = AIWorkspaceDates.Period(t);
        if (periodOnly && previous is not null)
        {
            var prior = Admin(previous);
            return prior is null || requestedPeriod == "all" ? null : prior with { Period = requestedPeriod, ComparePeriod = "" };
        }
        var operation = Operation(t);
        bool HasAny(string pattern) => Has(t, pattern);
        var role = HasAny(@"\bdoctors?\b|اطباء|الاطباء|دكتور|الدكاتره|طبيب|الاطبه") ? "Doctor" :
            HasAny(@"\bnurses?\b|ممرض|ممرضات") ? "Nurse" :
            HasAny(@"\bpharmac(?:y|ies|ists?)\b|صيدليات|صيدلاني|صيدليه") ? "Pharmacy" :
            HasAny(@"\bpatients?\b|مرضى|المرضي|المرضى") ? "Patient" : "";
        bool product = HasAny(@"\b(?:products?|items?|store)\b|منتج|منتجات|المتجر");
        bool booking = HasAny(@"\b(?:appointments?|bookings?|visits?)\b|حجز|حجوز|موعد|مواعيد|زيار");
        bool service = HasAny(@"\bservices?\b|خدمه|خدمات");
        bool stock = HasAny(@"\b(?:stock|inventory|out of stock)\b|مخزون|خلص|نفد|نفذ|متوفر");
        bool sales = HasAny(@"\b(?:sold|sales|selling|best\s*selling|best\s*sellers?|demand|requested)\b|انباع|مبيعات|مباع|عليه طلب|عليها طلب|الطلب");
        bool finance = HasAny(@"\b(?:earnings|revenue|commission|profits?|financial)\b|ارباح|ربح|عمول|ايراد|دخل|مالي");
        bool applications = HasAny(@"\b(?:applications?|verification|approval|registrations?)\b|موافقه|الموافقه|تحقق|تسجيل|بانتظار");
        AIAdminMetric? metric =
            finance ? AIAdminMetric.Finance :
            HasAny(@"\b(?:subscriptions?|subscribers?|paid access)\b|مشترك|اشتراك") && HasAny(@"\bai\b|الذكاء|المساعد|اشتراك|مشترك") ? AIAdminMetric.Subscriptions :
            HasAny(@"\b(?:missing documents?|required documents?)\b|وثايق ناقصه|مستندات ناقصه|الوثايق الناقصه|المستندات الناقصه") ? AIAdminMetric.MissingDocuments :
            AIContactIntent.IsContact(message) || HasAny(@"\b(?:contact messages?|feedback|complaints?)\b|رسايل التواصل|رسائل التواصل|رساله تواصل|شكاوي|تقييمات") ? AIAdminMetric.Contacts :
            product && sales && !stock ? AIAdminMetric.ProductSales :
            service && (sales || operation == AIQueryOperation.Rank) ? AIAdminMetric.ServiceDemand :
            product && stock ? AIAdminMetric.Stock :
            booking ? AIAdminMetric.Bookings :
            applications ? AIAdminMetric.Applications :
            HasAny(@"\busers?\b|مستخدم|المستخدمون|المستخدمين|حسابات") ? AIAdminMetric.Users :
            role == "Doctor" && operation == AIQueryOperation.Count ? AIAdminMetric.Doctors :
            role is "Nurse" or "Pharmacy" && operation == AIQueryOperation.Count ? AIAdminMetric.Providers :
            role == "Patient" && operation == AIQueryOperation.Count ? AIAdminMetric.Users : null;
        if (metric is null) return null;
        var comparePeriod = operation == AIQueryOperation.Compare && HasAny(@"\blast month\b|الشهر الماضي|الشهر اللي فات")
            ? "previousMonth" : operation == AIQueryOperation.Compare && HasAny(@"\blast week\b|الاسبوع الماضي") ? "previousWeek" : "";
        if (comparePeriod.Length > 0) requestedPeriod = comparePeriod == "previousMonth" ? "month" : "week";
        return new(metric.Value, operation, requestedPeriod, role, comparePeriod, stock && HasAny(@"out of stock|zero stock|خلص|نفد|نفذ|غير متوفر|صفر"));
    }
}
