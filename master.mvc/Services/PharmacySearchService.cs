using System.Text;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

/// <summary>Read-only public catalogue search. Ordering remains enforced by PharmacyService.</summary>
public sealed class PharmacySearchService(CarePlusDbContext db)
{
    // The current schema stores a full free-form address rather than a separate city/area column.
    // Match either a legacy city-only value or a city at the end of a "street, city" address.
    private static readonly string[] SupportedAreas = ["Amman", "Zarqa", "Irbid", "Aqaba", "Salt", "Madaba"];
    private static readonly string[][] Aliases = new string[][]
    {
        new[] { "panadol", "بانادول", "بنادول", "paracetamol", "acetaminophen", "باراسيتامول", "اسيتامينوفين" },
        new[] { "brufen", "بروفين", "ibuprofen", "ايبوبروفين", "إيبوبروفين" },
        new[] { "zyrtec", "زيرتك", "cetirizine", "سيتريزين" },
        new[] { "vitaminc", "فيتامينسي", "ascorbicacid", "اسكوربيكاسيد", "حمضالاسكوربيك" },
        new[] { "saline", "normalsaline", "sodiumchloride", "محلولملحي", "كلوريدالصوديوم" }
    }.Select(group => group.Select(Normalize).ToArray()).ToArray();

    public async Task<PharmacySearchResponse> SearchAsync(PharmacySearchRequest request, CancellationToken token)
    {
        var area = (request.Area ?? string.Empty).Trim();
        if (request.Latitude is < -90 or > 90 || request.Longitude is < -180 or > 180
            || request.Latitude.HasValue != request.Longitude.HasValue) throw new ArgumentException("Invalid location.");
        var radius = request.RadiusKm ?? PharmacyLocationPolicy.NearbyRadiusKm;
        if (!double.IsFinite(radius) || radius is < 1 or > 50) throw new ArgumentException("Invalid radius.");
        if (request.Sort == "distance" && !request.Latitude.HasValue)
            throw new ArgumentException("Location is required to sort by distance.");
        var terms = ParseTerms(request.Medicines);
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var directory = await (from p in db.Set<Models.Pharmacy>().AsNoTracking()
            join u in db.Users.AsNoTracking() on p.UserID equals u.UserId
            where p.IsActive && u.IsActive && (!request.PharmacyId.HasValue || p.PharmacyID == request.PharmacyId)
            select new { p.PharmacyID, p.PharmacyName, p.AddressText, p.IsOpen, u.Phone, p.Latitude, p.Longitude }).ToListAsync(token);
        var locations = directory.Where(p => PharmacyLocationPolicy.MatchesArea(p.AddressText, area))
            .Select(p => new { Pharmacy = p, Match = PharmacyLocationPolicy.Locate(p.AddressText, p.Latitude, p.Longitude, request.Latitude, request.Longitude, radius) })
            .Where(p => p.Match is not null).ToDictionary(p => p.Pharmacy.PharmacyID, p => p);
        var eligibleIds = locations.Keys.ToArray();

        if (terms.Count == 0 && !request.PharmacyId.HasValue)
        {
            var results = locations.Values.Select(x => new PharmacyResult(x.Pharmacy.PharmacyID, x.Pharmacy.PharmacyName,
                x.Pharmacy.AddressText, x.Pharmacy.IsOpen, x.Pharmacy.Phone, [], [], 0, x.Match!.DistanceKm, x.Match.CityOnly));
            results = request.Sort == "distance" ? results.OrderBy(p => p.DistanceKm ?? double.MaxValue).ThenBy(p => p.Name)
                : request.Sort == "availability" ? results.OrderByDescending(p => p.Open).ThenBy(p => p.Name)
                : results.OrderBy(p => p.Name);
            return new PharmacySearchResponse(area, terms, results.ToList(), [], request.Latitude.HasValue ? radius : null);
        }

        var query =
            from pharmacy in db.Set<Models.Pharmacy>().AsNoTracking()
            join user in db.Users.AsNoTracking() on pharmacy.UserID equals user.UserId
            join listing in db.Set<Models.PharmacyMedicine>().AsNoTracking() on pharmacy.PharmacyID equals listing.PharmacyID
            join medicine in db.Set<Models.Medicine>().AsNoTracking() on listing.MedicineID equals medicine.MedicineID
            join batch in db.Set<Models.InventoryBatch>().AsNoTracking() on listing.PharmacyMedicineID equals batch.PharmacyMedicineID
            where pharmacy.IsActive && user.IsActive && listing.IsListed && medicine.IsActive &&
                  batch.ExpiresAt >= today && batch.QuantityAvailable > 0 && eligibleIds.Contains(pharmacy.PharmacyID)
            select new PharmacyInventoryRow(
                pharmacy.PharmacyID, pharmacy.PharmacyName, pharmacy.AddressText, pharmacy.IsOpen, user.Phone, pharmacy.Latitude, pharmacy.Longitude,
                listing.PharmacyMedicineID, medicine.MedicineName, medicine.Strength, medicine.DosageForm,
                listing.UnitPrice, batch.QuantityAvailable, batch.ExpiresAt);

        var rows = await query.ToListAsync(token);
        List<string> alternatives = area.Length > 0 || request.Latitude.HasValue ? [] : SupportedAreas
            .Where(candidate => directory.Any(p => AddressMatchesArea(p.AddressText, candidate)))
            .OrderBy(candidate => candidate).ToList();

        var matches = rows.GroupBy(row => new { row.PharmacyId, row.PharmacyName, row.Address, row.IsOpen, row.Phone, row.Latitude, row.Longitude })
            .Select(group =>
            {
                var medicines = group.GroupBy(row => new { row.PharmacyMedicineId, row.MedicineName, row.Strength, row.DosageForm, row.UnitPrice })
                    .Select(listing => new PharmacyMedicineResult(
                        listing.Key.PharmacyMedicineId,
                        DisplayName(listing.Key.MedicineName, listing.Key.Strength, listing.Key.DosageForm),
                        listing.Key.UnitPrice,
                        listing.Sum(x => x.Quantity),
                        listing.Min(x => x.ExpiresAt)))
                    .OrderBy(x => x.Name).ToList();
                var matching = terms.Count == 0
                    ? medicines
                    : medicines.Where(medicine => terms.Any(term => Matches(medicine.Name, term))).ToList();
                var location = locations[group.Key.PharmacyId].Match!;
                return new PharmacyResult(group.Key.PharmacyId, group.Key.PharmacyName, group.Key.Address, group.Key.IsOpen,
                    group.Key.Phone, medicines, matching.Select(item => item.Id).ToList(), matching.Sum(item => item.Price), location.DistanceKm, location.CityOnly);
            })
            .Where(pharmacy => terms.All(term => pharmacy.Medicines.Any(medicine => Matches(medicine.Name, term))));
        if (terms.Count == 0 && request.PharmacyId.HasValue)
        {
            var withInventory = matches.Select(p => p.Id).ToHashSet();
            var withoutInventory = locations.Values.Where(x => !withInventory.Contains(x.Pharmacy.PharmacyID))
                .Select(x => new PharmacyResult(x.Pharmacy.PharmacyID, x.Pharmacy.PharmacyName, x.Pharmacy.AddressText,
                    x.Pharmacy.IsOpen, x.Pharmacy.Phone, [], [], 0, x.Match!.DistanceKm, x.Match.CityOnly));
            matches = matches.Concat(withoutInventory);
        }
        var pharmacies = (request.Sort switch
        {
            "price" => matches.OrderBy(p => p.TotalPrice),
            "distance" => matches.OrderBy(p => p.DistanceKm ?? double.MaxValue),
            "availability" => matches.OrderByDescending(p => p.Open).ThenByDescending(p => p.Medicines.Where(m => p.MatchedMedicineIds.Contains(m.Id)).Sum(m => m.Quantity)),
            _ => matches.OrderBy(p => p.Name)
        }).ThenBy(p => p.Name).ToList();

        return new PharmacySearchResponse(area, terms, pharmacies, alternatives, request.Latitude.HasValue ? radius : null);
    }

    private static List<string> ParseTerms(string? value) => (value ?? string.Empty)
        .Split([',', '،', ';', '\n'], StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
        .Distinct(StringComparer.OrdinalIgnoreCase).Take(10).ToList();

    private static string DisplayName(string name, string? strength, string? dosageForm) => string.Join(" ", new[] { name, strength, dosageForm }.Where(x => !string.IsNullOrWhiteSpace(x)));

    public static bool Matches(string medicineName, string term)
    {
        var medicine = Normalize(medicineName);
        var requested = Normalize(term);
        if (medicine.Length == 0 || requested.Length == 0) return false;
        if (medicine.Contains(requested, StringComparison.Ordinal) || requested.Contains(medicine, StringComparison.Ordinal)) return true;
        return Aliases.Any(group => group.Any(alias => medicine.Contains(alias, StringComparison.Ordinal)) &&
                                    group.Any(alias => requested.Contains(alias, StringComparison.Ordinal)));
    }

    // Preserve strength and formulation qualifiers when resolving bilingual
    // inventory names. A request for "Panadol Extra" must not match "Panadol".
    public static bool MatchesInventory(string medicineName, string term)
    {
        var medicine = Normalize(medicineName);
        var requested = Normalize(term);
        if (medicine.Length == 0 || requested.Length == 0) return false;
        foreach (var group in Aliases)
        {
            var alias = group.OrderByDescending(a => a.Length)
                .FirstOrDefault(a => requested.Contains(a, StringComparison.Ordinal));
            if (alias is null) continue;
            var qualifier = requested.Replace(alias, "", StringComparison.Ordinal);
            return group.Any(a => medicine.Contains(a, StringComparison.Ordinal)) &&
                (qualifier.Length == 0 || medicine.Contains(qualifier, StringComparison.Ordinal));
        }
        return medicine.Contains(requested, StringComparison.Ordinal);
    }

    private static string Normalize(string value)
    {
        return AIProductSearchService.Normalize(value).Replace(" ", "");
    }
    public static double Distance(decimal lat, decimal lon, decimal otherLat, decimal otherLon)
    {
        const double radians = Math.PI / 180, radius = 6371.0088;
        var a = Math.Pow(Math.Sin((double)(otherLat - lat) * radians / 2), 2)
            + Math.Cos((double)lat * radians) * Math.Cos((double)otherLat * radians)
            * Math.Pow(Math.Sin((double)(otherLon - lon) * radians / 2), 2);
        return Math.Round(radius * 2 * Math.Asin(Math.Sqrt(Math.Clamp(a, 0, 1))), 2);
    }

    private static bool AddressMatchesArea(string address, string area) => PharmacyLocationPolicy.MatchesArea(address, area);

    private sealed record PharmacyInventoryRow(int PharmacyId, string PharmacyName, string Address, bool IsOpen, string? Phone, decimal? Latitude, decimal? Longitude,
        int PharmacyMedicineId, string MedicineName, string? Strength, string? DosageForm, decimal UnitPrice, int Quantity, DateOnly ExpiresAt);
}

public sealed record PharmacySearchResponse(string Area, IReadOnlyList<string> RequestedMedicines,
    IReadOnlyList<PharmacyResult> Pharmacies, IReadOnlyList<string> AlternativeAreas, double? SearchRadiusKm = null);

public sealed record PharmacyResult(int Id, string Name, string Address, bool Open, string? Phone,
    IReadOnlyList<PharmacyMedicineResult> Medicines, IReadOnlyList<int> MatchedMedicineIds, decimal TotalPrice, double? DistanceKm = null, bool CityOnly = false);

public sealed record PharmacyMedicineResult(int Id, string Name, decimal Price, int Quantity, DateOnly ExpiresAt);
