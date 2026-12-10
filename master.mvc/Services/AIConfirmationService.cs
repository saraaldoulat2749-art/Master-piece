using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace CarePlus.Mvc.Services;

public sealed class AIConfirmationService(TimeProvider? clock = null)
{
    // Pending confirmations are process-local. A restart invalidates all outstanding tokens;
    // multi-instance deployments require a shared atomic store before enabling this feature.
    private readonly ConcurrentDictionary<string, Pending> pending = new();
    private DateTime UtcNow => (clock ?? TimeProvider.System).GetUtcNow().UtcDateTime;
    public (string Token, DateTime ExpiresAt) Create(int userId, string action, JsonElement parameters)
    {
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var expires = UtcNow.AddMinutes(5);
        pending[token] = new(userId, action, Canonical(parameters), expires);
        return (token, expires);
    }
    public bool Consume(string token, int userId, string action, JsonElement parameters)
    {
        if (!pending.TryRemove(token, out var value) || value.ExpiresAt <= UtcNow) return false;
        return value.UserId == userId && string.Equals(value.Action, action, StringComparison.OrdinalIgnoreCase) && value.Parameters == Canonical(parameters);
    }
    private static string Canonical(JsonElement value) => JsonSerializer.Serialize(value, new JsonSerializerOptions { WriteIndented = false });
    private sealed record Pending(int UserId, string Action, string Parameters, DateTime ExpiresAt);
}
