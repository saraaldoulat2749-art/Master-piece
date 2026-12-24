namespace CarePlus.Mvc.Services;

// Approximate city centres: https://www.geodatos.net/en/coordinates/jordan
// They are used only to identify a
// city when a pharmacy has no coordinates. They never produce a distance.
public static class PharmacyLocationPolicy
{
    public const double NearbyRadiusKm = 15;
    public const double MaximumBrowserAccuracyMeters = 10_000;
    private const double AddressCoordinateToleranceKm = 35;
    private sealed record City(string[] Names, decimal Latitude, decimal Longitude);
    private static readonly City[] Cities =
    [
        new(["Amman", "عمان"], 31.95522m, 35.94503m),
        new(["Irbid", "إربد", "إربد المدينة"], 32.55556m, 35.85m),
        new(["Aqaba", "العقبة", "عقبة"], 29.52667m, 35.00778m),
        new(["Zarqa", "الزرقاء", "الزرقا"], 32.07275m, 36.08796m),
        new(["Salt", "As Salt", "السلط"], 32.03917m, 35.72722m),
        new(["Madaba", "مادبا"], 31.71599m, 35.79392m),
        new(["Mafraq", "المفرق"], 32.34289m, 36.20804m),
        new(["Ajloun", "عجلون"], 32.33326m, 35.75279m),
        new(["Ramtha", "الرمثا"], 32.55873m, 36.00816m),
        new(["Maan", "Ma'an", "معان"], 30.19624m, 35.73405m)
    ];

    public sealed record Match(double? DistanceKm, bool CityOnly);

    public static bool ValidBrowserFix(decimal? latitude, decimal? longitude, long? timestamp,
        double? accuracyMeters, DateTimeOffset now)
    {
        if (latitude is not (>= -90 and <= 90) || longitude is not (>= -180 and <= 180)
            || timestamp is null || accuracyMeters is not (> 0 and <= MaximumBrowserAccuracyMeters)
            || !double.IsFinite(accuracyMeters.Value)) return false;
        var milliseconds = now.ToUnixTimeMilliseconds();
        return timestamp.Value >= milliseconds - 120_000 && timestamp.Value <= milliseconds + 30_000;
    }

    private static string Normalize(string value) => string.Join(' ',
        AIProductSearchService.Normalize(value).Split(' ', StringSplitOptions.RemoveEmptyEntries));

    // City names may carry the Arabic preposition ب, as in بإربد or باربد.
    // Match whole tokens so a medicine name cannot accidentally select a city.
    public static string? RequestedCity(string text)
    {
        var words = Normalize(text).Split(' ', StringSplitOptions.RemoveEmptyEntries);
        foreach (var word in words)
            foreach (var city in Cities)
                foreach (var name in city.Names)
                {
                    var normalized = Normalize(name);
                    if (word == normalized || word.StartsWith("ب", StringComparison.Ordinal) && word[1..] == normalized)
                        return city.Names[0];
                }
        // An explicitly named city outside the catalogue must still constrain
        // the search rather than silently widening it to the whole country.
        var explicitCity = System.Text.RegularExpressions.Regex.Match(Normalize(text),
            @"(?:\bcity of\s+|\bin\s+|(?:^|\s)(?:في مدينه|بمدينه)\s+)([\p{L}]{2,40})$",
            System.Text.RegularExpressions.RegexOptions.CultureInvariant);
        if (!explicitCity.Success) return null;
        var candidate = explicitCity.Groups[1].Value;
        return candidate is "stock" or "store" or "pharmacy" or "pharmacies" ? null : candidate;
    }

    private static City? AddressCity(string address)
    {
        var text = " " + Normalize(address) + " ";
        return Cities.SelectMany(city => city.Names.Select(name => new
            { City = city, Index = text.LastIndexOf(" " + Normalize(name) + " ", StringComparison.Ordinal) }))
            .Where(x => x.Index >= 0).OrderByDescending(x => x.Index).Select(x => x.City).FirstOrDefault();
    }

    public static bool MatchesArea(string address, string area)
    {
        if (string.IsNullOrWhiteSpace(area)) return true;
        var requestedCity = Cities.FirstOrDefault(c => c.Names.Any(n => Normalize(n) == Normalize(area)));
        if (requestedCity is not null) return AddressCity(address) == requestedCity;
        var normalized = Normalize(area);
        return normalized.Length > 0 && (" " + Normalize(address) + " ")
            .Contains(" " + normalized + " ", StringComparison.Ordinal);
    }

    public static Match? Locate(string address, decimal? pharmacyLat, decimal? pharmacyLon,
        decimal? userLat, decimal? userLon, double radiusKm = NearbyRadiusKm)
    {
        if (userLat is not decimal lat || userLon is not decimal lon) return new(null, false);
        if (lat is < -90 or > 90 || lon is < -180 or > 180 || !double.IsFinite(radiusKm) || radiusKm is < 1 or > 50) return null;
        var addressCity = AddressCity(address);
        if (pharmacyLat is decimal pLat && pharmacyLon is decimal pLon && pLat is >= -90 and <= 90 && pLon is >= -180 and <= 180)
        {
            // Ignore coordinates that clearly contradict the recorded city.
            if (addressCity is not null && PharmacySearchService.Distance(pLat, pLon, addressCity.Latitude, addressCity.Longitude) > AddressCoordinateToleranceKm)
                return null;
            var distance = PharmacySearchService.Distance(lat, lon, pLat, pLon);
            return distance <= radiusKm ? new(distance, false) : null;
        }
        // A city name cannot establish proximity or a distance.
        return null;
    }
}
