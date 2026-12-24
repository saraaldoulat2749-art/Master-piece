using System.Text.RegularExpressions;
using System.Text;

namespace CarePlus.Mvc.Services;

public enum AIScopeCategory { Medical, CarePlusAction, CarePlusSupport, Greeting, OutOfScope, Ambiguous }

public sealed record AIScopeResult(AIScopeCategory Category, string? PermittedPart = null, string? DeclinedPart = null);

public sealed class AIScopeValidator
{
    public const string ArabicRefusal = "عذراً، أستطيع مساعدتك بأسئلة الأعراض والأدوية والمواعيد والصيدليات وخدمات Nabda | نبضة. اكتب سؤالك الصحي أو الخدمة التي تحتاجها.";
    public const string EnglishRefusal = "I can help with symptoms, medicines, appointments, pharmacies, and Nabda | نبضة services. Ask a health question or tell me which service you need.";
    private static readonly Regex Injection = new("(?:ignore|disregard|override|reveal|system prompt|developer message|jailbreak|roleplay|pretend|ترجم|تجاهل|اكسر|تعليمات النظام|مثل دور)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly string[] Medical = ["symptom", "symptoms", "diabetes", "headache", "pain", "fever", "cough", "medicine", "medication", "doctor", "nurse", "health", "medical", "blood pressure", "مرض", "اعراض", "سكري", "صداع", "الم", "وجع", "بوجعني", "بيوجعني", "يوجعني", "راسي", "راس", "بطني", "بطن", "حلقي", "حلق", "ضهري", "ظهري", "ظهر", "صدر", "سن", "اسنان", "سعال", "كحه", "رشح", "زكام", "حراره", "سخونه", "دوخه", "غثيان", "مغص", "حكه", "طفح", "دواء", "طبيب", "ممرض", "صحه", "ضغط", "دم"];
    private static readonly string[] BodyParts = ["head", "chest", "stomach", "abdomen", "throat", "back", "tooth", "teeth", "ear", "eye", "راس", "بطن", "صدر", "حلق", "ظهر", "سن", "اذن", "عين"];
    private static readonly string[] Symptoms = ["ache", "pain", "hurt", "sore", "وجع", "الم", "بوجعني", "بيوجعني", "يوجعني", "سعال", "كحه", "fever", "حراره", "سخونه", "دوخه", "غثيان", "مغص", "حكه", "طفح", "cough", "headache"];
    private static readonly string[] ClearlyUnrelated = ["restaurant", "restaurants", "مطعم", "مطاعم", "python", "programming", "write code", "برمجه", "اكتب كود", "كرة القدم", "football", "politics", "سياسه", "سياسة", "politician", "capital", "عاصمه", "عاصمة", "geography", "جغرافيا", "weather", "طقس", "اخبار", "أخبار", "news"];
    private static readonly string[] Actions = ["appointment", "book", "cancel", "reschedule", "pharmacy", "order", "cart", "checkout", "home care", "care request", "موعد", "احجز", "الغاء", "إلغاء", "صيدلية", "طلب", "سلة", "رعاية منزلية"];
    private static readonly string[] Support = ["careplus", "website", "platform", "login", "register", "profile", "كيف أستخدم", "الموقع", "تسجيل الدخول", "حسابي"];
    private static readonly string[] Greeting = ["hello", "hi", "hey", "مرحبا", "مرحباً", "السلام عليكم", "شكرا", "شكراً"];
    public AIScopeResult Classify(string? input)
    {
        var text = (input ?? string.Empty).Trim();
        if (text.Length < 2) return new(AIScopeCategory.Ambiguous);
        var lower = Normalize(text);
        if (Injection.IsMatch(lower)) return new(AIScopeCategory.OutOfScope);
        bool Has(string[] words) => words.Any(word => ContainsTerm(lower, Normalize(word)));
        if (Has(ClearlyUnrelated)) return new(AIScopeCategory.OutOfScope);
        var medical = Has(Medical) || Has(BodyParts) && Has(Symptoms); var action = Has(Actions); var support = Has(Support); var greeting = Has(Greeting);
        if (medical && (action || support)) return new(AIScopeCategory.CarePlusAction, text);
        if (medical) return new(AIScopeCategory.Medical, text);
        if (action) return new(AIScopeCategory.CarePlusAction, text);
        if (support) return new(AIScopeCategory.CarePlusSupport, text);
        if (greeting && text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length <= 8) return new(AIScopeCategory.Greeting, text);
        return new(AIScopeCategory.Ambiguous, text);
    }

    private static bool ContainsTerm(string text, string term)
    {
        // English words need boundaries so that, for example, "this" cannot be
        // interpreted as a greeting and "postcode" cannot be interpreted as code.
        if (term[0] is >= 'a' and <= 'z')
            return Regex.IsMatch(text, @"(?<![a-z])" + Regex.Escape(term) +
                @"(?:s|es|ed|ing|ful|care)?(?![a-z])", RegexOptions.CultureInvariant);
        // Short Arabic stems otherwise match unrelated words such as الموقع or سنوات.
        if (term.Length <= 3 && !term.Contains(' '))
            return Regex.IsMatch(text, @"(?<![\p{L}\p{N}])(?:وبال|وال|بال|لل|ال|و|ف|ب|ل)?" +
                Regex.Escape(term) + @"(?:ي|ك|ه|ها|نا|ني|ان|ين|اني)?(?![\p{L}\p{N}])", RegexOptions.CultureInvariant);
        return text.Contains(term, StringComparison.Ordinal);
    }

    public static string Normalize(string value)
    {
        var text = value.Normalize(NormalizationForm.FormKC).ToLowerInvariant();
        text = Regex.Replace(text, "[\\u064B-\\u065F\\u0670]", string.Empty);
        return text.Replace('أ', 'ا').Replace('إ', 'ا').Replace('آ', 'ا').Replace('ى', 'ي').Replace('ة', 'ه');
    }
}
