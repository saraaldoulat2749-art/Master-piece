using System.ComponentModel.DataAnnotations;

namespace CarePlus.Mvc.DTOs;

public sealed class PharmacySearchRequest
{
    [StringLength(120)]
    public string? Area { get; init; }

    [StringLength(500)]
    public string? Medicines { get; init; }
}

