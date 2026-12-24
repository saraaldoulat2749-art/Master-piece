using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public static class AIStoreActionIntent
{
    public static string? AdditionTarget(string text)
    {
        var normalized = AIProductSearchService.Normalize(text);
        var add = Regex.IsMatch(normalized, @"(?:^|\s)(?:ضيف\p{L}*|اضف\p{L}*|اضيف\p{L}*|حط\p{L}*|حطي|add|put)(?:\s|$)", RegexOptions.CultureInvariant);
        var favorite = Regex.IsMatch(normalized, @"مفضل|favo[u]?rites?", RegexOptions.CultureInvariant);
        var cart = Regex.IsMatch(normalized, @"سله|سلتك|سلتني|سلتنا|\bcart\b", RegexOptions.CultureInvariant);
        if (favorite && (add || normalized is "favorite" or "favourite")) return "favorite";
        return add && cart ? "cart" : null;
    }

    public static int? ResolveProduct(string text, IReadOnlyList<int> displayed, int? selected,
        IReadOnlyList<AIConversationState.ContextEntity> entities)
    {
        if (displayed.Count == 0) return null;
        var normalized = AIProductSearchService.Normalize(text);
        var ordinal = Regex.IsMatch(normalized, @"(?:الاول|الاولى|اول واحد|\bfirst\b)") ? 1
            : Regex.IsMatch(normalized, @"(?:الثاني|الثانيه|التاني|التانيه|\bsecond\b)") ? 2
            : Regex.IsMatch(normalized, @"(?:الثالث|الثالثه|\bthird\b)") ? 3 : 0;
        if (ordinal > 0) return ordinal <= displayed.Count ? displayed[ordinal - 1] : null;
        var named = entities.Where(e => e.Kind == "Product" && displayed.Contains(e.Id)
            && AIProductSearchService.Normalize(e.Name) is { Length: >= 3 } name
            && normalized.Contains(name, StringComparison.Ordinal)).Select(e => e.Id).Distinct().ToArray();
        if (named.Length == 1) return named[0];
        if (named.Length > 1) return null;
        if (selected is int id && displayed.Contains(id)) return id;
        return displayed.Count == 1 ? displayed[0] : null;
    }
}
