namespace CarePlus.Mvc.Services;

public static class AIMedicalEducation
{
    // Reviewed against NHS diabetes symptom guidance and NIDDK type 1 guidance.
    // This reference covers a common education question when local model output
    // is slow, incomplete, or unsafe. It never assesses an individual diagnosis.
    public static string? Answer(string message, bool arabic)
    {
        if (!AIConversationIntent.DiabetesEducation(message)) return null;
        return arabic
            ? "من أعراض السكري الشائعة العطش الشديد، كثرة التبول، التعب، نزول الوزن دون قصد، وتشوش الرؤية. أحياناً تتأخر الجروح بالشفاء، وقد لا تظهر أعراض واضحة. فحص السكر عند الطبيب يساعد على التأكد. إذا ظهر قيء مع ألم بطن أو تنفس سريع أو تشوش شديد، اطلب رعاية طارئة فوراً. "
                + AIMedicalSafety.Disclaimer(true)
            : "Common diabetes symptoms include increased thirst and urination, tiredness, unexplained weight loss and blurred vision. Wounds may heal slowly, and some people have no noticeable symptoms. A clinician can arrange a blood glucose test. Seek emergency care for vomiting with abdominal pain, rapid breathing or severe confusion. "
                + AIMedicalSafety.Disclaimer(false);
    }
}
