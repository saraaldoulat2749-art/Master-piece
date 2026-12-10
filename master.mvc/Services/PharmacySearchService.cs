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
        new[] { "panadol", "بانادول", "paracetamol", "acetaminophen", "باراسيتامول", "اسيتامينوفين" },
        new[] { "brufen", "بروفين", "ibuprofen", "ايبوبروفين", "إيبوبروفين" },
        new[] { "zyrtec", "زيرتك", "cetirizine", "سيتريزين" },
        new[] { "vitaminc", "فيتامينسي", "ascorbicacid", "اسكوربيكاسيد", "حمضالاسكوربيك" },
        new[] { "saline", "normalsaline", "sodiumchloride", "محلولملحي", "كلوريدالصوديوم" }
    }.Select(group => group.Select(Normalize).ToArray()).ToArray();

    public async Task<PharmacySearchResponse> SearchAsync(PharmacySearchRequest request, CancellationToken token)
    {
        var area = (request.Area ?? string.Empty).Trim();
        var normalizedArea = area.ToLower();
        var terms = ParseTerms(request.Medicines);
        var today = DateOnly.FromDateTime(DateTime.UtcNow);

        var query =
            from pharmacy in db.Set<Models.Pharmacy>().AsNoTracking()
            join user in db.Users.AsNoTracking() on pharmacy.UserID equals user.UserId
            join listing in db.Set<Models.PharmacyMedicine>().AsNoTracking() on pharmacy.PharmacyID equals listing.PharmacyID
            join medicine in db.Set<Models.Medicine>().AsNoTracking() on listing.MedicineID equals medicine.MedicineID
            join batch in db.Set<Models.InventoryBatch>().AsNoTracking() on listing.PharmacyMedicineID equals batch.PharmacyMedicineID
            where pharmacy.IsActive && user.IsActive && listing.IsListed && medicine.IsActive &&
                  batch.ExpiresAt >= today && batch.QuantityAvailable > 0 &&
                  (area == string.Empty || pharmacy.AddressText.ToLower() == normalizedArea ||
                   pharmacy.AddressText.ToLower().EndsWith(", " + normalizedArea))
            select new PharmacyInventoryRow(
                pharmacy.PharmacyID, pharmacy.PharmacyName, pharmacy.AddressText, pharmacy.IsOpen, user.Phone,
                listing.PharmacyMedicineID, medicine.MedicineName, medicine.Strength, medicine.DosageForm,
                listing.UnitPrice, batch.QuantityAvailable, batch.ExpiresAt);

        var rows = await query.ToListAsync(token);
        var addresses = await db.Set<Models.Pharmacy>().AsNoTracking()
            .Where(p => p.IsActive && p.AddressText != string.Empty)
            .Select(p => p.AddressText).ToListAsync(token);
        var alternatives = SupportedAreas
            .Where(candidate => addresses.Any(address => AddressMatchesArea(address, candidate)))
            .OrderBy(candidate => candidate)
            .ToList();

        var pharmacies = rows.GroupBy(row => new { row.PharmacyId, row.PharmacyName, row.Address, row.IsOpen, row.Phone })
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
                return new PharmacyResult(group.Key.PharmacyId, group.Key.PharmacyName, group.Key.Address, group.Key.IsOpen,
                    group.Key.Phone, matching, matching.Sum(item => item.Price));
            })
            .Where(pharmacy => terms.All(term => pharmacy.Medicines.Any(medicine => Matches(medicine.Name, term))))
            .OrderBy(pharmacy => pharmacy.Name).ToList();

        return new PharmacySearchResponse(area, terms, pharmacies, alternatives);
    }

    private static List<string> ParseTerms(string? value) => (value ?? string.Empty)
        .Split([',', '،', ';', '\n'], StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
        .Distinct(StringComparer.OrdinalIgnoreCase).Take(10).ToList();

    private static string DisplayName(string name, string? strength, string? dosageForm) => string.Join(" ", new[] { name, strength, dosageForm }.Where(x => !string.IsNullOrWhiteSpace(x)));

    private static bool Matches(string medicineName, string term)
    {
        var medicine = Normalize(medicineName);
        var requested = Normalize(term);
        if (medicine.Length == 0 || requested.Length == 0) return false;
        if (medicine.Contains(requested, StringComparison.Ordinal) || requested.Contains(medicine, StringComparison.Ordinal)) return true;
        return Aliases.Any(group => group.Any(alias => medicine.Contains(alias, StringComparison.Ordinal)) &&
                                    group.Any(alias => requested.Contains(alias, StringComparison.Ordinal)));
    }

    private static string Normalize(string value)
    {
        var builder = new StringBuilder(value.Length);
        foreach (var character in value.Normalize(NormalizationForm.FormKC).ToLowerInvariant())
            if (char.IsLetterOrDigit(character)) builder.Append(character);
        return builder.ToString();
    }

    private static bool AddressMatchesArea(string address, string area)
    {
        var normalizedAddress = address.Trim();
        return normalizedAddress.Equals(area, StringComparison.OrdinalIgnoreCase) ||
               normalizedAddress.EndsWith(", " + area, StringComparison.OrdinalIgnoreCase);
    }

    private sealed record PharmacyInventoryRow(int PharmacyId, string PharmacyName, string Address, bool IsOpen, string? Phone,
        int PharmacyMedicineId, string MedicineName, string? Strength, string? DosageForm, decimal UnitPrice, int Quantity, DateOnly ExpiresAt);
}

public sealed record PharmacySearchResponse(string Area, IReadOnlyList<string> RequestedMedicines,
    IReadOnlyList<PharmacyResult> Pharmacies, IReadOnlyList<string> AlternativeAreas);

public sealed record PharmacyResult(int Id, string Name, string Address, bool Open, string? Phone,
    IReadOnlyList<PharmacyMedicineResult> Medicines, decimal TotalPrice);

public sealed record PharmacyMedicineResult(int Id, string Name, decimal Price, int Quantity, DateOnly ExpiresAt);
