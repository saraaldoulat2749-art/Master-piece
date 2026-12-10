namespace CarePlus.Mvc.Services;
public sealed class PharmacyDeliveryOptions { public decimal Nearby { get; set; } = 1.50m; public decimal SameCity { get; set; } = 2m; public decimal Far { get; set; } = 4m; }
