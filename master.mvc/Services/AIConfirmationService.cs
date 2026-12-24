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
    private readonly object creationGate = new();
    private DateTime UtcNow => (clock ?? TimeProvider.System).GetUtcNow().UtcDateTime;
    public (string Token, DateTime ExpiresAt) Create(int userId, string action, JsonElement parameters)
    {
        lock (creationGate)
        {
            foreach (var entry in pending)
                if (entry.Value.ExpiresAt <= UtcNow) pending.TryRemove(entry.Key, out _);
            if (pending.Count >= 5000)
                foreach (var entry in pending.OrderBy(e => e.Value.ExpiresAt).Take(500)) pending.TryRemove(entry.Key, out _);
            var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            var expires = UtcNow.AddMinutes(5);
            pending[token] = new(userId, action, Canonical(parameters), expires);
            return (token, expires);
        }
    }
    public bool Consume(string token, int userId, string action, JsonElement parameters)
    {
        if (!pending.TryGetValue(token, out var value) || value.ExpiresAt <= UtcNow) return false;
        if (value.UserId != userId || !string.Equals(value.Action, action, StringComparison.OrdinalIgnoreCase) || value.Parameters != Canonical(parameters)) return false;
        return pending.TryRemove(token, out _);
    }
    private static string Canonical(JsonElement value) => JsonSerializer.Serialize(value, new JsonSerializerOptions { WriteIndented = false });
    private sealed record Pending(int UserId, string Action, string Parameters, DateTime ExpiresAt);
}
