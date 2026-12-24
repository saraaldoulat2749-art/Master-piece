using Microsoft.Extensions.Caching.Memory;

namespace CarePlus.Mvc.Services;

// Short-lived context for an active chat. Nothing here is written to SQL.
public sealed class AIConversationMemory : IDisposable
{
    private readonly MemoryCache cache = new(new MemoryCacheOptions { SizeLimit = 2000 });
    private readonly object gate = new();
    public sealed record Turn(string Role, string Content);
    private sealed class Session { public readonly List<Turn> Turns = []; }

    private Session Get(int userId, string key)
    {
        lock (gate)
        {
            if (cache.TryGetValue((userId, key), out Session? existing) && existing is not null) return existing;
            if (cache.Count >= 2000) cache.Compact(0.1);
            var session = new Session();
            cache.Set((userId, key), session, new MemoryCacheEntryOptions
                { Size = 1, SlidingExpiration = TimeSpan.FromMinutes(30), AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(4) });
            return session;
        }
    }
    public Turn[] Read(int userId, string key)
    {
        var session = Get(userId, key);
        lock (session.Turns) return session.Turns.ToArray();
    }
    public void Add(int userId, string key, string question, string answer)
    {
        var session = Get(userId, key);
        lock (session.Turns)
        {
            session.Turns.Add(new("user", question[..Math.Min(question.Length, 4000)]));
            session.Turns.Add(new("assistant", answer[..Math.Min(answer.Length, 4000)]));
            if (session.Turns.Count > 12) session.Turns.RemoveRange(0, session.Turns.Count - 12);
        }
    }
    public void Clear(int userId, string key) => cache.Remove((userId, key));
    public void RestoreIfEmpty(int userId, string key, IEnumerable<Turn> turns)
    {
        var session = Get(userId, key);
        lock (session.Turns)
        {
            if (session.Turns.Count == 0)
                session.Turns.AddRange(turns.Where(t => t.Role is "user" or "assistant").TakeLast(12));
        }
    }
    public void Dispose() => cache.Dispose();
}
