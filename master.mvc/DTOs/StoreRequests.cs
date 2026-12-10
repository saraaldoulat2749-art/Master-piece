using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace CarePlus.Mvc.DTOs;

public sealed record StoreLineRequest([Range(1, int.MaxValue)] int ProductId, [Range(1, 100)] int Quantity);
public sealed record StoreCheckoutRequest(
    [Required, MinLength(1), MaxLength(100)] List<StoreLineRequest> Items,
    [Required, StringLength(700, MinimumLength = 5)] string DeliveryAddress,
    [RegularExpression("standard|express")] string DeliveryMethod = "standard");
public sealed record ProductRequest(
    [Required, StringLength(200)] string Name,
    [Range(1, int.MaxValue)] int CategoryId,
    [Range(typeof(decimal), "0.01", "9999999999.99")] decimal Price,
    [Range(0, int.MaxValue)] int Quantity,
    [StringLength(10000)] string? Description = null,
    bool IsActive = true);

public static class StoreRequestAdapter
{
    public static StoreCheckoutRequest Checkout(JsonElement data)
    {
        if (!data.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
            throw new ArgumentException("Your basket is empty.");
        var lines = new List<StoreLineRequest>();
        foreach (var item in items.EnumerateArray())
        {
            var product = item.TryGetProperty("product", out var nested) ? nested : item;
            if (!product.TryGetProperty("id", out var id) || !int.TryParse(id.ToString(), out var number)
                || !item.TryGetProperty("quantity", out var qty) || !int.TryParse(qty.ToString(), out var quantity))
                throw new ArgumentException("Choose valid products and quantities.");
            lines.Add(new(number, quantity));
        }
        var address = data.TryGetProperty("deliveryAddress", out var delivery) ? delivery.GetString() : null;
        if (address is null && data.TryGetProperty("customer", out var customer))
            address = string.Join(", ", new[] {"address", "area", "city"}.Select(k => customer.TryGetProperty(k, out var value) ? value.GetString() : null).Where(v => !string.IsNullOrWhiteSpace(v)));
        return new(lines, address ?? "", data.TryGetProperty("deliveryMethod", out var method) ? method.GetString() ?? "standard" : "standard");
    }
}
