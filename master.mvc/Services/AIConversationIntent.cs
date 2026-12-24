using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public static class AIConversationIntent
{
    private static string Text(string value) => AIScopeValidator.Normalize(value).Trim().TrimEnd('؟', '?', '.', '!', '،').Trim();
    private static bool Has(string value, string pattern) => Regex.IsMatch(value, pattern,
        RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));

    public static bool Home(string value) => Has(Text(value),
        @"^(?:(?:رجعني|رجعني ع|خذني|وديني|روح|افتح)\s*(?:ع|عال|على|لل|ال)?\s*(?:صفحه\s*)?(?:ال)?(?:رئيسيه|رئيسيه الموقع)|الصفحه الرئيسيه|go home|take me home|home)$");

    public static bool CancelAppointment(string value) => Has(Text(value),
        @"(?:^|\s)(?:بدي|اريد|عايز|ممكن|حاب|ساعدني|i want to|please)?\s*(?:الغي|الغاء|الغيلي|cancel)\s*(?:لي\s*)?(?:(?:ال)?(?:اول|ثاني|تاني|ثالث)\s+)?(?:موعدي|مواعيدي|الموعد|موعد|my appointments?|appointment)(?:\s|$)");

    public static bool RescheduleAppointment(string value) => Has(Text(value),
        @"(?:غير|اغير|تغيير|اجل|تاجيل|reschedule|move|change).{0,30}(?:موعدي|الموعد|موعد|حجز|appointment|booking)");

    public static bool UnavailableBooking(string value) => Has(Text(value),
        @"موعد|احجز|حجز|\b(?:appointment|booking|slot|book)\b") && Has(Text(value),
        @"مش متاح|غير متاح|مش متوفر|غير متوفر|محجوز|خارج (?:الدوام|ساعات)|موعد ماضي|\b(?:unavailable|occupied|fully booked|outside working hours|past appointment)\b");

    public static bool HomeNursing(string value)
    {
        var t = Text(value);
        return Has(t, @"(?:ممرضه?|تمريض|nurs(?:e|ing))") &&
            Has(t, @"(?:بالبيت|عالبيت|ع البيت|للبيت|منزلي|للمنزل|home|at home|come to me)") &&
            Has(t, @"(?:بدي|احجز|حجز|يجي|تيجي|يجيلي|احتاج|اريد|want|book|need|visit|home nursing)");
    }

    public static bool ClinicNursing(string value)
    {
        var t = Text(value);
        return Has(t, @"(?:ممرضه?|تمريض|nurs(?:e|ing))") &&
            Has(t, @"(?:عياده|عيادات|بالعياده|للعياده|\bclinic\b)") &&
            Has(t, @"(?:بدي|احجز|حجز|احتاج|اريد|want|book|need|visit)");
    }

    public static string? NursingService(string value)
    {
        var t = Text(value);
        if (ClinicNursing(value)) return "clinic";
        var nursing = Has(t, @"ممرض|تمريض|مرافقه|مرافق|\bnurs(?:e|ing)\b|\b(?:companion(?:ship)?|accompaniment)\b");
        if (!nursing || !Has(t, @"بدي|اريد|احجز|احتاج|ممكن|want|book|need|visit|يجي|تيجي|\bcare\b")) return null;
        if (Has(t, @"عياده|\bclinic\b")) return "clinic";
        if (Has(t, @"مستشفي|مستشفيات|\bhospital\b|مرافقه|\b(?:companion|accompaniment)\b")) return "Hospital companion";
        if (HomeNursing(value) || Has(t, @"بالبيت|عالبيت|للبيت|منزلي|\bhome\b")) return "Home care";
        return null;
    }

    public static string? DoctorComparison(string value)
    {
        var t = Text(value);
        if (!Has(t, @"دكتور|طبيب|بينهم|بيناتهن|بيناتهم|\b(?:doctor|among|them)\b|الارخص|الاغلي")) return null;
        if (Has(t, @"ارخص|اقل (?:سعر|رسوم)|\b(?:cheapest|lowest (?:fee|price))\b")) return "min";
        if (Has(t, @"اغلي|اعلي (?:سعر|رسوم)|\b(?:most expensive|highest (?:fee|price))\b")) return "max";
        return null;
    }

    public static DateOnly? RequestedDay(string value, DateOnly today)
    {
        var t = Text(value);
        var iso = Regex.Match(t, @"\b\d{4}-\d{2}-\d{2}\b");
        if (iso.Success && DateOnly.TryParseExact(iso.Value, "yyyy-MM-dd", out var date)) return date;
        if (Has(t, @"بعد\s+(?:بكرا|بكره|غدا)|\bday after tomorrow\b")) return today.AddDays(2);
        if (Has(t, @"بكرا|بكره|غدا|\btomorrow\b")) return today.AddDays(1);
        if (Has(t, @"اليوم|\btoday\b")) return today;
        return null;
    }

    public static bool DoctorReviews(string value) => Has(Text(value),
        @"(?:تقييماتي|تقييمات (?:المرضى|المرضي|مرضاى|عندي)|اراء المرضى|مراجعات المرضى|\b(?:my (?:patient )?reviews|my ratings|patient reviews)\b)");

    public static bool NearbyPharmacy(string value) => Has(Text(value),
        @"(?:اقرب|قريبه|قريب مني|حوالي|جنبي|nearest|nearby|near me|closest).{0,35}(?:صيدليه|صيدليات|pharmac(?:y|ies))|(?:صيدليه|صيدليات|pharmac(?:y|ies)).{0,35}(?:قريبه|قريب مني|جنبي|near me|nearby|closest)");

    public static double? PharmacyRadiusKm(string value)
    {
        var match = Regex.Match(Text(value), @"(?:ضمن|خلال|within|radius(?: of)?)\s*(\d{1,2})(?:\s*(?:كم|كيلومتر|km|kilometers?))?(?=\s|$)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        return match.Success && int.TryParse(match.Groups[1].Value, out var radius) && radius is >= 1 and <= 50 ? radius : null;
    }

    public static int Position(string value)
    {
        var t = Text(value);
        if (Has(t, @"(?:^|\s)(?:ال)?(?:اول|اولي|اولاني|اولى)(?:\s|$)|\bfirst\b")) return 1;
        if (Has(t, @"(?:^|\s)(?:ال)?(?:ثاني|ثانيه|تاني|تانيه)(?:\s|$)|\bsecond\b")) return 2;
        if (Has(t, @"(?:^|\s)(?:ال)?(?:ثالث|ثالثه|تالت|تالته)(?:\s|$)|\bthird\b")) return 3;
        return 0;
    }

    public static bool DoctorFollowup(string value)
    {
        var t = Text(value);
        return Has(t, @"(?:دكتور|طبيب|doctor|dr\b)") &&
            (Position(t) > 0 || Has(t, @"(?:نفس|same|مواعيد|موعد|slots?|availability)"));
    }

    public static bool ContextReference(string value) => Has(Text(value),
        @"^(?:الارخص|ارخص واحد|the cheapest|cheapest|هاد|هذا|هدا|هذا هو|this one|that one)$");

    public static bool OrdinalReference(string value) => Has(Text(value),
        @"^(?:(?:اختر|اختار|choose|select)\s+)?(?:ال)?(?:اول|اولي|اولاني|ثاني|ثانيه|تاني|تانيه|ثالث|ثالثه|تالت|تالته|first|second|third)(?:\s+(?:واحد|وحده|one))?$");

    public static bool DiabetesEducation(string value) => Has(Text(value),
        @"(?:اعراض|علامات|علامه|symptoms?|signs?).{0,35}(?:سكري|السكر|diabetes)|(?:سكري|السكر|diabetes).{0,35}(?:اعراض|علامات|symptoms?|signs?)");
}
