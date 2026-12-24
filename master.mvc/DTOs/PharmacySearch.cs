using System.ComponentModel.DataAnnotations;

namespace CarePlus.Mvc.DTOs;

public sealed class PharmacySearchRequest
{
    [Range(1, int.MaxValue)]
    public int? PharmacyId { get; init; }
    [StringLength(120)]
    public string? Area { get; init; }

    [StringLength(500)]
    public string? Medicines { get; init; }
    public decimal? Latitude { get; init; }
    public decimal? Longitude { get; init; }
    [Range(1, 50)]
    public double? RadiusKm { get; init; }
    [RegularExpression("^(name|price|distance|availability)$")]
    public string? Sort { get; init; }
}
public sealed record AIPharmacySearchRequest([param: StringLength(150)] string? Medicine,
    [param: StringLength(120)] string? Area, decimal? Latitude, decimal? Longitude,
    [param: RegularExpression("^(name|price|distance|availability)$")] string? Sort, bool LocationConsent,
    long? LocationTimestamp = null, double? AccuracyMeters = null, double? RadiusKm = null);

