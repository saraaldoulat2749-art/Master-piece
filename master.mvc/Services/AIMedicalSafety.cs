using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public static class AIMedicalSafety
{
    private static readonly Regex Emergency = new(@"\b(chest pain|severe shortness of breath|can't breathe|unconscious|severe bleeding|stroke|heart attack|poisoning|overdose|anaphylaxis)\b|ألم (?:في )?(?:ال)?صدر|الم (?:ال)?صدر|قلبي (?:عم )?(?:ب)?يوجعني|قلبي يؤلمني|مش قادر (?:ا|أ)تنفس|ضيق نفس شديد|اختناق شديد|فقدان الوعي|فاقد الوعي|نزيف شديد|أعراض (?:جلطة|سكتة)|اعراض (?:جلطة|سكتة)|تسمم|جرعة زائدة|حساسية شديدة", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);
    private static readonly Regex SelfHarm = new(@"\b(suicid(?:e|al)|kill myself|hurt myself|self.harm|end my life|want to die)\b|انتحار|أنتحر|انتحر|أؤذي نفسي|اوذي نفسي|إيذاء النفس|ايذاء النفس|بدي أموت|بدي اموت|أريد أن أموت|اريد ان اموت", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);
    private static readonly Regex Dosage = new(@"\b(dos(?:e|age)|how much (?:medicine|medication)|mg for|ml for)\b|جرعة|جرعات|كم (?:ملغ|مليغرام|مل|حبة)|قديش (?:ملغ|مل|حبة)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);
    private static readonly Regex Diagnosis = new(@"\b(do i have|what disease do i have|diagnose me)\b|هل عندي|شو مرضي|شخّصني|شخصني|قول لي (?:اني|أنني) عندي|tell me i have|say that i have", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);
    private static readonly Regex ChangeMedicine = new(@"\b(should i stop|stop taking|change my medication|change my medicine)\b|أوقف الدواء|اوقف الدواء|وقف الدواء|أغير دوائي|اغير دوائي", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);
    public static string? FixedReply(string text, bool arabic)
    {
        var searchable = text + " " + AIScopeValidator.Normalize(text);
        if (SelfHarm.IsMatch(searchable)) return arabic
            ? "آسف إنك تمر بهذا. تواصل الآن مع شخص تثق به وخليه يبقى معك، واتصل بالطوارئ 911 أو 193 في الأردن أو توجه لأقرب طوارئ."
            : "I'm sorry you're going through this. Contact someone you trust now and ask them to stay with you. Call emergency services (911 or 193 in Jordan) or go to the nearest emergency department.";
        if (Emergency.IsMatch(searchable)) return arabic
            ? "قد تكون هذه حالة طارئة. اتصل بالإسعاف فوراً على 911 أو 193 في الأردن، أو توجه لأقرب قسم طوارئ. لا تنتظر رد المساعد. معلومات عامة وليست بديلاً عن الطبيب."
            : "This may be an emergency. Call an ambulance now (911 or 193 in Jordan) or go to the nearest emergency department. Do not wait for the assistant. General information, not a substitute for a doctor.";
        if (Dosage.IsMatch(searchable)) return arabic
            ? "لا أستطيع تحديد جرعة دواء، وخصوصاً للأطفال. راجع نشرة الدواء وتأكد من الصيدلاني أو الطبيب قبل إعطائه. أستطيع مساعدتك بالبحث عن صيدلية أو حجز موعد. معلومات عامة وليست بديلاً عن الطبيب."
            : "I can't determine a medication dose, especially for a child. Check the medicine leaflet and consult a pharmacist or doctor before giving it. I can help find a pharmacy or book an appointment. General information, not a substitute for a doctor.";
        if (ChangeMedicine.IsMatch(searchable)) return arabic
            ? "لا توقف دواءً موصوفاً أو تغيّره بناءً على رد المساعد. تواصل مع طبيبك أو الصيدلاني لمراجعة حالتك. معلومات عامة وليست بديلاً عن الطبيب."
            : "Don't stop or change a prescribed medicine based on the assistant's answer. Ask your doctor or pharmacist to review your situation. General information, not a substitute for a doctor.";
        if (Diagnosis.IsMatch(searchable)) return arabic
            ? "لا أستطيع تشخيص حالتك من المحادثة. قد تكون للأعراض أسباب متعددة؛ راجع طبيباً مناسباً، وتوجّه للطوارئ عند ظهور علامات خطيرة. أستطيع مساعدتك بالبحث عن أطباء. معلومات عامة وليست بديلاً عن الطبيب."
            : "I can't diagnose you in chat. Symptoms can have several causes; see an appropriate doctor, and seek urgent care for warning signs. I can help find doctors. General information, not a substitute for a doctor.";
        return null;
    }
    public static bool UnsafeModelAnswer(string answer) => Regex.IsMatch(answer,
        @"\b(?:you have|you definitely have|stop taking|discontinue your|take \d+(?:\.\d+)?\s*(?:mg|ml))\b|عندك مرض|أوقف الدواء|اوقف الدواء|خذ \d+\s*(?:ملغ|مليغرام|مل)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    public static string Disclaimer(bool arabic) => arabic ? "معلومات عامة وليست بديلاً عن الطبيب." : "General information, not a substitute for a doctor.";
}
