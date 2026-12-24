using System.Data;
using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace CarePlus.Mvc.Services;

public sealed record AIUsageSnapshot(int FreeLimit, int FreeUsed, int FreeRemaining, DateTime? PaidAccessExpiresAt, bool HasPaidAccess,
    IReadOnlyList<AIPlanView> Plans);
public sealed record AIPlanView(string Key, decimal PriceJod, int DurationDays);
public sealed record AIUsageReservation(bool Allowed, bool IsDuplicate, bool IsInProgress, bool IsPaid, AIChatResponse? CachedResponse,
    string? Error, AIUsageRequest? Request);

public sealed class AIPaidUsageService(CarePlusDbContext db, IOptions<PayPalOptions> payPal)
{
    public const int FreeRequestLimit = 3;

    public async Task<AIUsageSnapshot> GetSnapshotAsync(int userId, CancellationToken token)
    {
        var now = DateTime.UtcNow;
        var usage = await db.Set<AIUsage>().AsNoTracking().SingleOrDefaultAsync(x => x.UserID == userId, token);
        var hasPaid = usage?.PaidAccessExpiresAt > now;
        var plans = payPal.Value.AIPlans
            .Where(x => IsValidPlan(x.Value))
            .OrderBy(x => x.Value.DurationDays)
            .ThenBy(x => x.Key, StringComparer.Ordinal)
            .Select(x => new AIPlanView(x.Key, x.Value.PriceJod, x.Value.DurationDays))
            .ToArray();
        var used = usage?.FreeSendsUsed ?? 0;
        return new(FreeRequestLimit, used, Math.Max(0, FreeRequestLimit - used), usage?.PaidAccessExpiresAt, hasPaid, plans);
    }

    public async Task<AIUsageReservation> ReserveAsync(int userId, string requestKey, CancellationToken token)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        await db.Users.FromSqlInterpolated($"SELECT * FROM dbo.[User] WITH(UPDLOCK,HOLDLOCK) WHERE UserID={userId}").SingleAsync(token);
        var now = DateTime.UtcNow;
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.AIUsageRequest SET Status=N'Failed', CompletedAt={now} WHERE UserID={userId} AND Status=N'Processing' AND CreatedAt < {now.AddMinutes(-15)}", token);

        var prior = await db.Set<AIUsageRequest>().FromSqlInterpolated($"SELECT * FROM dbo.AIUsageRequest WITH(UPDLOCK,HOLDLOCK) WHERE UserID={userId} AND RequestKey={requestKey}").SingleOrDefaultAsync(token);
        if (prior?.Status == "Succeeded")
        {
            var cached = prior.ResponseJson is null ? null : JsonSerializer.Deserialize<AIChatResponse>(prior.ResponseJson);
            await transaction.CommitAsync(token);
            return new(true, true, false, !prior.CountsFree, cached, null, prior);
        }
        if (prior?.Status == "Processing")
        {
            await transaction.CommitAsync(token);
            return new(false, true, true, !prior.CountsFree, null, "This request is already being processed.", prior);
        }

        var usage = await db.Set<AIUsage>().FromSqlInterpolated($"SELECT * FROM dbo.AIUsage WITH(UPDLOCK,HOLDLOCK) WHERE UserID={userId}").SingleOrDefaultAsync(token);
        if (usage is null)
        {
            usage = new AIUsage { UserID = userId, FreeSendsUsed = 0, UpdatedAt = now };
            db.Add(usage);
            await db.SaveChangesAsync(token);
        }
        var paid = usage.PaidAccessExpiresAt > now;
        var reservations = await db.Set<AIUsageRequest>().CountAsync(x => x.UserID == userId && x.Status == "Processing" && x.CountsFree, token);
        if (!paid && usage.FreeSendsUsed + reservations >= FreeRequestLimit)
        {
            await transaction.CommitAsync(token);
            return new(false, false, false, false, null, "You have used all 3 free AI requests. Upgrade to continue.", null);
        }

        if (prior is null)
        {
            prior = new AIUsageRequest { UserID = userId, RequestKey = requestKey, Status = "Processing", CountsFree = !paid, CreatedAt = now };
            db.Add(prior);
        }
        else
        {
            prior.Status = "Processing";
            prior.CountsFree = !paid;
            prior.ResponseJson = null;
            prior.CreatedAt = now;
            prior.CompletedAt = null;
        }
        await db.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
        return new(true, false, false, paid, null, null, prior);
    }

    public async Task CompleteAsync(AIUsageRequest request, AIChatResponse response, CancellationToken token, bool cacheResponse = true)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        await db.Users.FromSqlInterpolated($"SELECT * FROM dbo.[User] WITH(UPDLOCK,HOLDLOCK) WHERE UserID={request.UserID}").SingleAsync(token);
        var current = await db.Set<AIUsageRequest>().FromSqlInterpolated($"SELECT * FROM dbo.AIUsageRequest WITH(UPDLOCK,HOLDLOCK) WHERE AIUsageRequestID={request.AIUsageRequestID}").SingleAsync(token);
        if (current.Status != "Processing") { await transaction.CommitAsync(token); return; }
        var now = DateTime.UtcNow;
        current.CompletedAt = now;
        if (response.Failed)
        {
            current.Status = "Failed";
            current.ResponseJson = null;
        }
        else
        {
            current.Status = "Succeeded";
            current.ResponseJson = cacheResponse ? JsonSerializer.Serialize(response) : null;
            if (current.CountsFree)
            {
                var usage = await db.Set<AIUsage>().FromSqlInterpolated($"SELECT * FROM dbo.AIUsage WITH(UPDLOCK,HOLDLOCK) WHERE UserID={request.UserID}").SingleAsync(token);
                usage.FreeSendsUsed++;
                usage.UpdatedAt = now;
            }
        }
        await db.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
    }

    public async Task FailAsync(AIUsageRequest request)
    {
        try
        {
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, CancellationToken.None);
            await db.Users.FromSqlInterpolated($"SELECT * FROM dbo.[User] WITH(UPDLOCK,HOLDLOCK) WHERE UserID={request.UserID}").SingleAsync(CancellationToken.None);
            var now = DateTime.UtcNow;
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.AIUsageRequest SET Status=N'Failed', ResponseJson=NULL, CompletedAt={now} WHERE AIUsageRequestID={request.AIUsageRequestID} AND Status=N'Processing'", CancellationToken.None);
            await transaction.CommitAsync(CancellationToken.None);
        }
        catch (Exception) { /* Expired processing reservations are reclaimed on the next request. */ }
    }

    public static bool IsValidPlan(AIPlanOptions plan) => plan.PriceJod > 0 && plan.PriceJod == decimal.Round(plan.PriceJod, 2)
        && plan.DurationDays is > 0 and <= 3650;
}
