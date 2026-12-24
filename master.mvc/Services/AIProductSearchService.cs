using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed record AIProductHit(int id, string name, string category, decimal price, int quantity,
    string? description, bool inStock, string? image);

public sealed class AIProductSearchService(CarePlusDbContext db)
{
    private static readonly HashSet<string> GenericProductHeads = new(StringComparer.Ordinal)
        { "kit", "pack", "set", "device", "machine", "equipment", "supplies", "care", "support" };
    private static readonly HashSet<string> StopWords = new(StringComparer.Ordinal)
    {
        "show", "me", "find", "search", "for", "the", "a", "an", "and", "in", "store", "products", "product",
        "please", "i", "need", "want", "recommend", "recommended", "under", "below", "less", "than", "budget", "jod", "jd", "cheapest", "compare", "these", "category",
        "بدي", "اريد", "اعرض", "ورجيني", "منتج", "منتجات", "المتجر", "في", "اقل", "سعر", "قارن", "هاي", "دينار", "تحت"
    };
    public static string Normalize(string value)
    {
        var builder = new StringBuilder();
        foreach (var c in value.Normalize(NormalizationForm.FormKC).ToLowerInvariant())
        {
            if (c is 'أ' or 'إ' or 'آ' or 'ٱ') builder.Append('ا');
            else if (c == 'ة') builder.Append('ه');
            else if (c is 'ى' or 'ئ') builder.Append('ي');
            else if (c is >= '٠' and <= '٩') builder.Append((char)('0' + c - '٠'));
            else if (char.IsLetterOrDigit(c)) builder.Append(c);
            else if (char.IsWhiteSpace(c)) builder.Append(' ');
        }
        return builder.ToString().Trim();
    }
    public static string[] Terms(string text) => Normalize(text).Split(' ', StringSplitOptions.RemoveEmptyEntries)
        .Where(t => !StopWords.Contains(t) && !t.All(char.IsDigit)).Distinct().Take(8).ToArray();

    // A shared catalog category can contain unrelated objects (an exercise ball and a
    // hand grip, for example). Require the same kind of product before suggesting it.
    public static bool IsSimilarProductName(string sourceName, string sourceCategory, string candidateName, string candidateCategory)
    {
        static string Head(string name)
        {
            var words = Terms(name);
            if (words.Length == 0) return "";
            var word = words.Any(w => w.Any(c => c is >= '\u0600' and <= '\u06ff')) ? words[0] : words[^1];
            if (word.Length > 4 && word.EndsWith("ies", StringComparison.Ordinal)) return word[..^3] + "y";
            return word.Length > 4 && word.EndsWith('s') && !word.EndsWith("ss", StringComparison.Ordinal) ? word[..^1] : word;
        }
        var head = Head(sourceName);
        if (head.Length < 3 || head != Head(candidateName)) return false;
        if (!GenericProductHeads.Contains(head)) return true;
        return Normalize(sourceCategory) == Normalize(candidateCategory)
            && Terms(sourceName).Intersect(Terms(candidateName), StringComparer.Ordinal).Any(term => term != head);
    }

    public static IReadOnlyList<AIProductHit> MatchesDetectedObject(string detectedObject, IReadOnlyList<AIProductHit> catalog)
    {
        if (string.IsNullOrWhiteSpace(detectedObject)) return [];
        return catalog.Where(product => IsSimilarProductName(detectedObject, "", product.name, product.category))
            .Take(6).ToArray();
    }

    public async Task<IReadOnlyList<AIProductHit>> CatalogAsync(CancellationToken token)
        => await db.Products.AsNoTracking()
            .Where(product => product.IsActive && !db.Products.Any(earlier =>
                earlier.IsActive && earlier.ProductName == product.ProductName && earlier.ProductId < product.ProductId))
            .OrderBy(product => product.ProductId)
            .Select(product => new AIProductHit(product.ProductId, product.ProductName, product.Category.CategoryName,
                product.UnitPrice, product.StockQuantity, product.Description, product.StockQuantity > 0,
                db.Set<ProductImage>().Where(image => image.ProductID == product.ProductId)
                    .OrderByDescending(image => image.IsPrimary).ThenBy(image => image.SortOrder)
                    .Select(image => image.ImageUrl).FirstOrDefault()))
            .ToListAsync(token);

    public static IReadOnlyList<AIProductHit> VerifiedImageMatches(IReadOnlyList<AIProductHit> offered, JsonElement answer)
    {
        if (answer.ValueKind != JsonValueKind.Object) return [];
        if (answer.TryGetProperty("indexes", out var indexes) && indexes.ValueKind == JsonValueKind.Array)
            return indexes.EnumerateArray().Where(value => value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out _))
                .Select(value => value.GetInt32()).Distinct().Where(index => index >= 1 && index <= offered.Count)
                .Take(3).Select(index => offered[index - 1]).ToArray();
        if (!answer.TryGetProperty("ids", out var ids) || ids.ValueKind != JsonValueKind.Array) return [];
        var byId = offered.ToDictionary(product => product.id);
        return ids.EnumerateArray().Where(value => value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out _))
            .Select(value => value.GetInt32()).Distinct().Where(byId.ContainsKey).Take(3)
            .Select(id => byId[id]).ToArray();
    }

    public static async Task<AIProductHit?> FindExactCatalogImageAsync(string webRoot, byte[] uploaded,
        IReadOnlyList<AIProductHit> catalog, CancellationToken token)
    {
        var root = Path.GetFullPath(webRoot).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        var prefix = root + Path.DirectorySeparatorChar;
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        var uploadedHash = SHA256.HashData(uploaded);
        foreach (var product in catalog)
        {
            if (string.IsNullOrWhiteSpace(product.image) || !product.image.StartsWith('/') || product.image.StartsWith("//")) continue;
            try
            {
                var relative = product.image.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
                var path = Path.GetFullPath(Path.Combine(root, relative));
                if (!path.StartsWith(prefix, comparison)) continue;
                var file = new FileInfo(path);
                if (!file.Exists || file.Length != uploaded.Length) continue;
                await using var stream = file.OpenRead();
                var catalogHash = await SHA256.HashDataAsync(stream, token);
                if (CryptographicOperations.FixedTimeEquals(uploadedHash, catalogHash)) return product;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
            {
                // An invalid or missing catalog image must not block the remaining products.
            }
        }
        return null;
    }

    public async Task<IReadOnlyList<AIProductHit>> SearchAsync(JsonElement parameters, CancellationToken token)
    {
        string? Text(string key) => parameters.ValueKind == JsonValueKind.Object && parameters.TryGetProperty(key, out var v)
            && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
        decimal? Number(string key) => parameters.ValueKind == JsonValueKind.Object && parameters.TryGetProperty(key, out var v)
            && v.ValueKind == JsonValueKind.Number && v.TryGetDecimal(out var n) && n >= 0 ? n : null;
        var query = Text("query") ?? "";
        if (query.Length > 300) throw new ArgumentException("Search query is too long.");
        var terms = Terms(query);
        var category = Normalize(Text("category") ?? "");
        var min = Number("minPrice");
        var max = Number("maxPrice");
        var sort = Text("sort");
        var onlyStock = parameters.ValueKind == JsonValueKind.Object && parameters.TryGetProperty("inStock", out var stock) && stock.ValueKind == JsonValueKind.True;
        int? similarId = parameters.ValueKind == JsonValueKind.Object && parameters.TryGetProperty("similarToId", out var similar)
            && similar.TryGetInt32(out var sourceId) && sourceId > 0 ? sourceId : null;
        var source = similarId is int id ? await db.Products.AsNoTracking().Where(p => p.ProductId == id && p.IsActive)
            .Select(p => new { p.ProductName, p.Description, CategoryName = p.Category.CategoryName }).SingleOrDefaultAsync(token) : null;
        if (similarId is not null && source is null) return [];
        var ids = parameters.ValueKind == JsonValueKind.Object && parameters.TryGetProperty("ids", out var selected) && selected.ValueKind == JsonValueKind.Array
            ? selected.EnumerateArray().Where(v => v.TryGetInt32(out _)).Select(v => v.GetInt32()).Where(n => n > 0).Take(20).ToArray() : null;
        var products = db.Products.AsNoTracking().Where(p => p.IsActive
            && (min == null || p.UnitPrice >= min) && (max == null || p.UnitPrice <= max)
            && (!onlyStock || p.StockQuantity > 0) && (ids == null || ids.Contains(p.ProductId))
            && (similarId == null || p.ProductId != similarId))
            .Select(p => new AIProductHit(p.ProductId, p.ProductName, p.Category.CategoryName, p.UnitPrice, p.StockQuantity,
                p.Description, p.StockQuantity > 0, db.Set<ProductImage>().Where(i => i.ProductID == p.ProductId)
                    .OrderByDescending(i => i.IsPrimary).ThenBy(i => i.SortOrder).Select(i => i.ImageUrl).FirstOrDefault()));
        var best = new List<(AIProductHit Product, int Score)>();
        var sourceTerms = source is null ? [] : Terms(source.ProductName + " " + (source.Description ?? ""));
        int Compare((AIProductHit Product, int Score) a, (AIProductHit Product, int Score) b)
        {
            var order = sort == "price" ? a.Product.price.CompareTo(b.Product.price) : b.Score.CompareTo(a.Score);
            if (order == 0 && sort == "price") order = b.Score.CompareTo(a.Score);
            if (order == 0) order = StringComparer.OrdinalIgnoreCase.Compare(a.Product.name, b.Product.name);
            return order == 0 ? a.Product.id.CompareTo(b.Product.id) : order;
        }
        await foreach (var product in products.AsAsyncEnumerable().WithCancellation(token))
        {
            var name = Normalize(product.name);
            var group = Normalize(product.category);
            var all = name + " " + group + " " + Normalize(product.description ?? "");
            if (source is not null && !IsSimilarProductName(source.ProductName, source.CategoryName, product.name, product.category)) continue;
            if (category.Length > 0 && !group.Contains(category, StringComparison.Ordinal)) continue;
            if (terms.Any(t => !all.Contains(t, StringComparison.Ordinal))) continue;
            var score = terms.Count(t => name.Contains(t, StringComparison.Ordinal)) * 2 + terms.Count(t => group.Contains(t, StringComparison.Ordinal))
                + sourceTerms.Count(t => t.Length >= 4 && all.Contains(t, StringComparison.Ordinal));
            best.Add((product, score));
            if (best.Count > 20)
            {
                best.Sort(Compare);
                best.RemoveAt(best.Count - 1);
            }
        }
        best.Sort(Compare);
        return best.Select(x => x.Product).ToArray();
    }
    public static JsonElement ParseIntent(string text, string fallback)
    {
        var normalized = Normalize(text);
        var numericText = new string(text.Select(c => c is >= '٠' and <= '٩' ? (char)('0' + c - '٠') : c).ToArray());
        var budget = Regex.Match(numericText, @"(?:under|below|less than|budget|تحت|أقل من|اقل من|ميزانية|ميزانيه)\s*(\d+(?:[.,٫]\d{1,2})?)", RegexOptions.IgnoreCase);
        decimal? maxPrice = budget.Success && decimal.TryParse(budget.Groups[1].Value.Replace(',', '.').Replace('٫', '.'), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount) ? amount : null;
        var categoryMatch = Regex.Match(text, @"(?:\bcategory|فئة|تصنيف)\s*[:=]\s*([\p{L}\p{N} -]{1,100})", RegexOptions.IgnoreCase);
        var category = categoryMatch.Success ? categoryMatch.Groups[1].Value.Trim() : null;
        var cheapest = normalized.Contains("cheapest", StringComparison.Ordinal) || normalized.Contains("اقل سعر", StringComparison.Ordinal) || normalized.Contains("ارخص", StringComparison.Ordinal);
        return JsonSerializer.SerializeToElement(new { query = fallback, category, maxPrice, sort = cheapest ? "price" : "relevance", inStock = true });
    }
}
