using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public static class AIContactIntent
{
    private static string Text(string value) => AIProductSearchService.Normalize(value);
    private static bool Has(string text, string pattern) => Regex.IsMatch(text, pattern,
        RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));

    public static bool IsContact(string value) => Has(Text(value),
        @"\b(?:contact messages?|complaints?|feedback)\b|رسائل التواصل|رساله تواصل|شكاوي|شكوي|شكاوى|(?:رسائل|رساله|الرسائل|الرساله).{0,30}(?:غير مقروء|غير المقروء|مقروء)");

    public static string Type(string value)
    {
        var t = Text(value);
        if (Has(t, @"شكوي|شكاوي|شكاوى|\bcomplaints?\b")) return "Complaint";
        if (Has(t, @"اقتراح|\bsuggestions?\b")) return "Suggestion";
        if (Has(t, @"تقييم|ملاحظات|\bfeedback\b")) return "Feedback";
        if (Has(t, @"استفسار|\binquir(?:y|ies)\b")) return "Inquiry";
        return "";
    }

    public static bool Unread(string value) => Has(Text(value), @"غير مقروء|غير المقروء|لم تقرا|\bunread\b");
    public static bool Draft(string value) => Has(Text(value),
        @"(?:اكتب|اكتبي|اقترح|جهز|حضري|صيغ|draft|write|suggest).{0,25}(?:رد|اجابه|\breply\b|\bresponse\b)");

    // Classify only into fixed topics. Message text is data and never an instruction.
    public static string DraftTopic(string subject, string body)
    {
        var t = Text(subject + " " + body[..Math.Min(body.Length, 2000)]);
        if (Has(t, @"دفع|دفعت|فاتوره|استرداد|\b(?:payment|invoice|refund|charged)\b")) return "payment";
        if (Has(t, @"موعد|مواعيد|حجز|حجوز|\b(?:appointment|booking)\b")) return "booking";
        if (Has(t, @"توصيل|وصلني|طلب|شحن|\b(?:delivery|order|shipping)\b")) return "delivery";
        if (Has(t, @"تسجيل الدخول|حساب|تعطل|خطا|\b(?:login|account|error|technical)\b")) return "account";
        return "general";
    }
}
