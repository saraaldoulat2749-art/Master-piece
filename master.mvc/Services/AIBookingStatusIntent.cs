using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public enum AIBookingStatusKind { None, Appointments, Care, Both }

public static class AIBookingStatusIntent
{
    public static AIBookingStatusKind Detect(string text)
    {
        var value = AIScopeValidator.Normalize(text);
        bool Has(string pattern) => Regex.IsMatch(value, pattern, RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
        if (Has(@"\b(?:cancel|reschedule|create)\b|\bbook\s+(?:a|an|my)\b|احجز|الغ[يى]|الغاء|غير الموعد|اعمل حجز"))
            return AIBookingStatusKind.None;
        var care = Has(@"\b(?:home care|care requests?|nursing requests?)\b|(?:طلب|طلبات|حجز|حجوزات)\s+(?:ال)?رعايه|الرعايه المنزليه");
        var appointment = Has(@"\bappointments?\b|مواعيد|موعد|حجز طبيب|حجوزات الطبيب");
        var booking = Has(@"\bbookings?\b|حجوزات|حجوزاتي|حجزي|الحجز|حجزاتي|حجوزاتي");
        var status = Has(@"\b(?:status|track|latest|last|my|show|check|where)\b|\b(?:do i have|have i got)\b|حاله|وضعي|وضع|وين|اخر|الاخير|الاخيره|عندي|مواعيدي|حجوزاتي|حجزي|طلبات الرعايه");
        if (!status) return AIBookingStatusKind.None;
        if (care && appointment) return AIBookingStatusKind.Both;
        if (care) return AIBookingStatusKind.Care;
        if (appointment) return AIBookingStatusKind.Appointments;
        return booking ? AIBookingStatusKind.Both : AIBookingStatusKind.None;
    }

    public static bool LatestOnly(string text) => Regex.IsMatch(AIScopeValidator.Normalize(text),
        @"\b(?:latest|last)\b|اخر|الاخير|الاخيره", RegexOptions.CultureInvariant);

    // Recover a booking question when an older assistant turn mistakenly asked
    // for a name or phone. The reply is never used to select or verify an account.
    public static bool ResumeAfterIdentityPrompt(string reply, string previousQuestion, string previousAnswer)
    {
        var name = reply.Trim();
        if (name.Length is < 2 or > 80 || !Regex.IsMatch(name, @"^[\p{L}\p{M}'’-]+(?:\s+[\p{L}\p{M}'’-]+){0,2}$"))
            return false;
        var prompt = AIScopeValidator.Normalize(previousAnswer);
        return Detect(previousQuestion) != AIBookingStatusKind.None &&
            Regex.IsMatch(prompt, @"(?:الاسم|اسمك|الهاتف|رقم هاتف|بياناتك الشخصيه|\b(?:your name|phone number|personal information)\b)");
    }
}
