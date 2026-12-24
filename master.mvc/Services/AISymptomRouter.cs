using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

// These are routing categories, not diagnoses or database IDs.
public enum AISpecialty { Ent, Ophthalmology, Dentistry, Dermatology, Cardiology, Neurology, Gastroenterology, Orthopedics, Pulmonology, Urology, ObstetricsGynecology, Endocrinology, Psychiatry, Pediatrics, FamilyMedicine }

public sealed record AISymptomMatch(AISpecialty? Specialty, bool NeedsClarification, bool NeedsPromptCare = false, bool CanUseModel = false);

public static class AISymptomRouter
{
    private sealed record Rule(AISpecialty Specialty, string Site, string DatabaseAliases);
    private static readonly Rule[] Rules =
    [
        new(AISpecialty.Ent, @"اذن(?:ي|ك|ه|ها|يه|ين|ان|يها|يكم|ينا|اني)?|ودن(?:ي|ك|ه|ها|يه|ين|ان|اني)?|ادني|دني|سامع|سمع(?:ي|ك|ه)?|انف(?:ي|ك|ه)?|خشم(?:ي|ك|ه)?|حلق(?:ي|ك|ه)?|حنجره|ears?|earache|hearing|nose|throat|larynx", @"\b(?:ent|otolaryngolog\w*|otorhinolaryngolog\w*|ear[\s,&]*(?:nose[\s,&]*(?:and[\s,&]*)?)?throat)\b|انف.*اذن|اذن.*حنجره|انف.*حنجره"),
        new(AISpecialty.Ophthalmology, @"عين(?:ي|ك|ه|ها|يه|ين|ان)?|عيون(?:ي|ك|ه|ها)?|بصر(?:ي|ك|ه)?|eyes?|vision", @"ophthalmolog\w*|ophthalmic|eye\s*(?:care|specialist)|عيون|طب العين"),
        new(AISpecialty.Dentistry, @"سن(?:ي|ك|ه|ها|يه|ان|اني|انيه)?|اسنان(?:ي|ك|ه|ها)?|ضرس(?:ي|ك|ه|ها)?|اضراس(?:ي)?|لثه|teeth|tooth|gums?|molar", @"dentist\w*|dentistry|dental|اسنان"),
        new(AISpecialty.Dermatology, @"جلد(?:ي|ك|ه|ها)?|بشره|طفح|حكه|skin|rash|hives|eczema", @"dermatolog\w*|جلديه|امراض الجلد"),
        new(AISpecialty.Cardiology, @"قلب(?:ي|ك|ه|ها)?|heart|palpitations?", @"cardiolog\w*|امراض القلب|طب القلب"),
        new(AISpecialty.Neurology, @"اعصاب|دماغ(?:ي|ك|ه)?|صداع نصفي|شقيقه|migraine|neurolog\w*", @"neurolog\w*|اعصاب"),
        new(AISpecialty.Gastroenterology, @"معده|معدتي|بطن(?:ي|ك|ه|ها)?|قولون(?:ي)?|امعاء|stomach|abdomen|bowels?|colon|gut", @"gastroenterolog\w*|digestive|جهاز هضمي|هضميه"),
        new(AISpecialty.Orthopedics, @"ركبه|ركبتي|مفصل(?:ي|ك|ه)?|مفاصل|عظم(?:ي|ك|ه)?|عظام|ظهر(?:ي|ك|ه)?|ضهر(?:ي|ك|ه)?|knee|joints?|bones?|back|shoulder", @"orthopae?dic\w*|orthopedic\w*|عظام"),
        new(AISpecialty.Pulmonology, @"رئه|رئتي|رئهين|صدر(?:ي|ك|ه)?|سعال|كحه|تنفس|lungs?|chest|cough|breathing", @"pulmonolog\w*|respiratory|امراض الصدر|صدرية|صدريه"),
        new(AISpecialty.Urology, @"كليه|كليتي|كليتين|بول|تبول|مثانه|kidneys?|urine|urinary|bladder", @"\burolog\w*\b|مسالك بوليه|جراحه المسالك"),
        new(AISpecialty.ObstetricsGynecology, @"رحم|دوره شهريه|حمل|حامل|مبيض|uterus|ovari\w*|pregnan\w*|menstrual", @"obstetric\w*|gynecolog\w*|gynaecolog\w*|نسائيه|توليد"),
        new(AISpecialty.Endocrinology, @"غده درقيه|سكري|غدد|thyroid|diabetes|endocrin\w*", @"endocrinolog\w*|غدد صماء|سكري"),
        new(AISpecialty.Psychiatry, @"قلق|اكتئاب|نفسيه|anxiety|depression|mental health", @"psychiatr\w*|طب نفسي|امراض نفسيه"),
        new(AISpecialty.Pediatrics, @"اطفال|طفل|رضيع|child|children|infant|baby", @"pa?ediatric\w*|pediatric\w*|اطفال"),
        new(AISpecialty.FamilyMedicine, @"ارهاق|تعب عام|حراره|حمى|صداع|راس(?:ي|ك|ه)?|fatigue|fever|tiredness|headache", @"family medicine|family practice|general practitioner|general practice|طب الاسره|طب عام|ممارس عام")
    ];
    private const string Symptom = @"وجع|الم|توجع\w*|بوجع\w*|بيوجع\w*|يوجع\w*|بتوجع\w*|واجع\w*|يوجعني|وجعان\w*|مسكر\w*|مكتوم\w*|انسداد|انسدت|طنين|صفير|دوخه|دوار|غثيان|ضعف|خف\w*|مش سامع|ما بسمع|ما بقدر اسمع|حكه|طفح|تورم|منفوخ\w*|احمرار|التهاب|سعال|كحه|حراره|حمى|خفقان|نزيف|صعوبه|ضيق|تعب|ارهاق|صداع|مغص|مش شايف|تشوش|pain\w*|hurt\w*|ache\w*|sore|blocked|ringing|tinnitus|hearing loss|can(?:not|'t) hear|swollen|swelling|rash|itch\w*|fever|cough\w*|dizz\w*|nause\w*|bleed\w*|weakness|shortness of breath|palpitations|blurred|tired|headache|migraine";
    private static bool Has(string text, string pattern) => Regex.IsMatch(text,
        @"(?<![\p{L}\p{N}])(?:و|ف)?(?:ب|ل)?(?:ال)?(?:" + pattern + @")(?![\p{L}\p{N}])",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
    private static string Normalize(string text) => AIScopeValidator.Normalize(text).Replace("ـ", "");

    public static bool HasSymptoms(string text) => Has(Normalize(text), Symptom + @"|earache|فقدت السمع|فقدت سمعي|فقدان السمع|ما عدت اسمع|مش قادر اسمع|lost (?:my )?hearing|بتطن");

    public static bool HasKnownBodySite(string text) => Rules.Any(r => Has(Normalize(text), r.Site));

    public static AISymptomMatch Analyze(string text)
    {
        var n = Normalize(text);
        // Ignore explicitly denied symptoms in separate clauses. Phrases such as
        // "مش سامع" describe hearing difficulty and remain positive.
        var clauses = Regex.Split(n, @"[،,;.!؟?]|\b(?:but|however|instead)\b|(?:\s+(?:بس|لكن|لكنني|وعندي)\s+)");
        var positive = clauses.Where(c => !Regex.IsMatch(c.Trim(),
            @"^(?:ما عندي|مش عندي|بدون|لا اعاني من|no\b|without\b|i (?:do not|don't) have\b)", RegexOptions.IgnoreCase)).ToArray();
        if (positive.Length == 0) return new(null, true);
        var active = string.Join(" ", positive);
        if (!HasSymptoms(active)) return new(null, true);
        var matches = Rules.Where(r => Has(active, r.Site)).Select(r => r.Specialty).Distinct().ToList();
        // A specific location takes precedence over nonspecific fever or fatigue.
        if (matches.Count > 1) matches.Remove(AISpecialty.FamilyMedicine);
        if (matches.Contains(AISpecialty.Pediatrics) && matches.Count > 1) matches.Remove(AISpecialty.Pediatrics);
        if (matches.Count != 1)
        {
            var description = Regex.Replace(active,
                @"(?:عند (?:اي|شو) (?:دكتور|طبيب)|شو (?:الدكتور|التخصص)|اي تخصص|which doctor|what doctor|which specialist).*$", "").Trim();
            return new(null, true, false, matches.Count == 0 && description.Length >= 20);
        }
        var urgent = matches[0] == AISpecialty.Ent && Has(active,
            @"فجاه|فجئه|فجأه|sudden(?:ly)?") && Has(active,
            @"سمع(?:ي|ك|ه)?|فقدان السمع|مش سامع|ما بسمع|hearing loss|lost (?:my |my hearing)|can(?:not|'t) hear");
        return new(matches[0], false, urgent);
    }

    public static bool MatchesDatabaseName(AISpecialty specialty, string name)
    {
        var rule = Rules.First(r => r.Specialty == specialty);
        return Regex.IsMatch(Normalize(name), rule.DatabaseAliases, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant,
            TimeSpan.FromMilliseconds(100));
    }

    public static string Label(AISpecialty specialty, bool arabic) => (specialty, arabic) switch
    {
        (AISpecialty.Ent, true) => "الأنف والأذن والحنجرة", (AISpecialty.Ent, false) => "ear, nose and throat (ENT)",
        (AISpecialty.Ophthalmology, true) => "العيون", (AISpecialty.Ophthalmology, false) => "ophthalmology",
        (AISpecialty.Dentistry, true) => "طب الأسنان", (AISpecialty.Dentistry, false) => "dentistry",
        (AISpecialty.Dermatology, true) => "الأمراض الجلدية", (AISpecialty.Dermatology, false) => "dermatology",
        (AISpecialty.Cardiology, true) => "القلب", (AISpecialty.Cardiology, false) => "cardiology",
        (AISpecialty.Neurology, true) => "الأعصاب", (AISpecialty.Neurology, false) => "neurology",
        (AISpecialty.Gastroenterology, true) => "الجهاز الهضمي", (AISpecialty.Gastroenterology, false) => "gastroenterology",
        (AISpecialty.Orthopedics, true) => "العظام", (AISpecialty.Orthopedics, false) => "orthopedics",
        (AISpecialty.Pulmonology, true) => "الأمراض الصدرية", (AISpecialty.Pulmonology, false) => "pulmonology",
        (AISpecialty.Urology, true) => "المسالك البولية", (AISpecialty.Urology, false) => "urology",
        (AISpecialty.ObstetricsGynecology, true) => "النسائية والتوليد", (AISpecialty.ObstetricsGynecology, false) => "obstetrics and gynecology",
        (AISpecialty.Endocrinology, true) => "الغدد الصماء", (AISpecialty.Endocrinology, false) => "endocrinology",
        (AISpecialty.Psychiatry, true) => "الطب النفسي", (AISpecialty.Psychiatry, false) => "psychiatry",
        (AISpecialty.Pediatrics, true) => "طب الأطفال", (AISpecialty.Pediatrics, false) => "pediatrics",
        (_, true) => "طب الأسرة", _ => "family medicine"
    };
}
