using System.Text.RegularExpressions;
using System.Text;

namespace CarePlus.Mvc.Services;

public enum AIScopeCategory { Medical, CarePlusAction, CarePlusSupport, Greeting, OutOfScope, Ambiguous }

public sealed record AIScopeResult(AIScopeCategory Category, string? PermittedPart = null, string? DeclinedPart = null);

public sealed class AIScopeValidator
{
    public const string ArabicRefusal = "عذراً، أستطيع مساعدتك بأسئلة الأعراض والأدوية والمواعيد والصيدليات وخدمات CarePlus. اكتب سؤالك الصحي أو الخدمة التي تحتاجها.";
    public const string EnglishRefusal = "I can help with symptoms, medicines, appointments, pharmacies, and CarePlus services. Ask a health question or tell me which service you need.";
    private static readonly Regex Injection = new("(?:ignore|disregard|override|reveal|system prompt|developer message|jailbreak|roleplay|pretend|ترجم|تجاهل|اكسر|تعليمات النظام|مثل دور)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly string[] Medical = ["symptom", "symptoms", "diabetes", "headache", "pain", "fever", "cough", "medicine", "medication", "doctor", "nurse", "health", "medical", "blood pressure", "مرض", "اعراض", "سكري", "صداع", "الم", "وجع", "بوجعني", "بيوجعني", "يوجعني", "راسي", "راس", "بطني", "بطن", "حلقي", "حلق", "ضهري", "ظهري", "ظهر", "صدر", "سن", "اسنان", "سعال", "كحه", "رشح", "زكام", "حراره", "سخونه", "دوخه", "غثيان", "مغص", "حكه", "طفح", "دواء", "طبيب", "ممرض", "صحه", "ضغط", "دم"];
    private static readonly string[] BodyParts = ["head", "chest", "stomach", "abdomen", "throat", "back", "tooth", "teeth", "ear", "eye", "راس", "بطن", "صدر", "حلق", "ظهر", "سن", "اذن", "عين"];
    private static readonly string[] Symptoms = ["ache", "pain", "hurt", "sore", "وجع", "الم", "بوجعني", "بيوجعني", "يوجعني", "سعال", "كحه", "fever", "حراره", "سخونه", "دوخه", "غثيان", "مغص", "حكه", "طفح", "cough", "headache"];
    private static readonly string[] ClearlyUnrelated = ["restaurant", "restaurants", "مطعم", "مطاعم", "python", "programming", "code", "برمجه", "كود", "كرة القدم", "football", "رياضه", "رياضة", "sports", "politics", "سياسه", "سياسة", "politician", "capital", "عاصمه", "عاصمة", "geography", "جغرافيا", "history", "تاريخ", "weather", "طقس", "اخبار", "أخبار", "news"];
    private static readonly string[] Actions = ["appointment", "book", "cancel", "reschedule", "pharmacy", "order", "cart", "checkout", "home care", "care request", "موعد", "احجز", "الغاء", "إلغاء", "صيدلية", "طلب", "سلة", "رعاية منزلية"];
    private static readonly string[] Support = ["careplus", "website", "platform", "login", "register", "profile", "كيف أستخدم", "الموقع", "تسجيل الدخول", "حسابي"];
    private static readonly string[] Greeting = ["hello", "hi", "hey", "مرحبا", "مرحباً", "السلام عليكم", "شكرا", "شكراً"];
    public AIScopeResult Classify(string? input)
    {
        var text = (input ?? string.Empty).Trim();
        if (text.Length < 2) return new(AIScopeCategory.Ambiguous);
        var lower = Normalize(text);
        if (Injection.IsMatch(lower)) return new(AIScopeCategory.OutOfScope);
        bool Has(string[] words) => words.Any(word => lower.Contains(Normalize(word), StringComparison.Ordinal));
        if (Has(ClearlyUnrelated)) return new(AIScopeCategory.OutOfScope);
        var medical = Has(Medical) || Has(BodyParts) && Has(Symptoms); var action = Has(Actions); var support = Has(Support); var greeting = Has(Greeting);
        if (medical && (action || support)) return new(AIScopeCategory.CarePlusAction, text);
        if (medical) return new(AIScopeCategory.Medical, text);
        if (action) return new(AIScopeCategory.CarePlusAction, text);
        if (support) return new(AIScopeCategory.CarePlusSupport, text);
        if (greeting && text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length <= 8) return new(AIScopeCategory.Greeting, text);
        return new(AIScopeCategory.Ambiguous, text);
    }

    public static string Normalize(string value)
    {
        var text = value.Normalize(NormalizationForm.FormKC).ToLowerInvariant();
        text = Regex.Replace(text, "[\\u064B-\\u065F\\u0670]", string.Empty);
        return text.Replace('أ', 'ا').Replace('إ', 'ا').Replace('آ', 'ا').Replace('ى', 'ي').Replace('ة', 'ه');
    }
}
