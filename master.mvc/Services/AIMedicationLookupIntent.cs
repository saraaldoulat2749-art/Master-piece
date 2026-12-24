using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public static class AIMedicationLookupIntent
{
    // Common transliterations are also recognized by the inventory search service.
    private static readonly (string Pattern, string Name)[] Brands =
    [
        (@"\bpanadol\b|بانادول|بنادول", "Panadol"),
        (@"\b(?:paracetamol|acetaminophen)\b|باراسيتامول", "Paracetamol"),
        (@"\b(?:ibuprofen|brufen)\b|ايبوبروفين|بروفين", "Ibuprofen"),
        (@"\b(?:cetirizine|zyrtec)\b|سيتريزين|زيرتك", "Cetirizine")
    ];

    public static bool TryParse(string text, out string medicine)
    {
        medicine = "";
        var value = AIScopeValidator.Normalize(text).Trim().TrimEnd('?', '؟', '.', '!');
        if (Regex.IsMatch(value, @"اعراض|اثار جانبيه|side effects?|used for|what is|شو استخدام|شو يعني|جرع", RegexOptions.IgnoreCase))
            return false;
        var lookup = Regex.Match(value,
            @"^(?:(?:(?:وين|من وين|وين ممكن)\s*(?:بلاقي|الاقي|بلاقيه|الاقيه|بقدر الاقي|موجود|متوفر)|من وين بقدر اشتري|(?:بدي|اريد|ابحث عن|بدور علي)\s+(?:دواء|الدواء))\s+|(?:i (?:need|want)|find)\s+(?:the\s+)?(?:medicine|medication|drug)\s+|where can i (?:find|get|buy)\s+(?:(?:the\s+)?(?:medicine|medication|drug)\s+)?)(?<name>[\p{L}\p{N}][\p{L}\p{N} .+/-]{1,90})$",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        var named = lookup.Success ? lookup.Groups["name"].Value : value;
        foreach (var brand in Brands)
            if (Regex.IsMatch(named, brand.Pattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant))
            {
                // A brand alone or an explicit lookup is safe to search. A
                // question about its effects must continue to medical guidance.
                if (lookup.Success || Regex.IsMatch(value, @"^(?:" + brand.Pattern + @")$", RegexOptions.IgnoreCase))
                { medicine = brand.Name; return true; }
            }
        if (!lookup.Success) return false;
        named = Regex.Replace(named, @"\s+(?:في|بعمان|باربد|in|near)\s+.*$", "", RegexOptions.IgnoreCase).Trim();
        if (named.Length < 2 || Regex.IsMatch(named, @"صيدليه|صيدليات|دكتور|طبيب|pharmac|doctor|hospital|مستشفى"))
            return false;
        medicine = named;
        return true;
    }
}
