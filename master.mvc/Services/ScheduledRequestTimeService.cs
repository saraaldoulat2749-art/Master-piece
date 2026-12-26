using System.Globalization;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class ScheduledRequestTimeService(CarePlusDbContext db)
{
    public static string PassedActionMessage => CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "ar"
        ? "انتهى وقت الخدمة المحدد. لم يعد بالإمكان قبول الطلب أو رفضه أو إلغاؤه."
        : "The scheduled service time has passed. This request can no longer be accepted, rejected, or cancelled.";
    public static string RescheduleAfterStartMessage => CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "ar"
        ? "لا يمكن إعادة جدولة الموعد بعد بدء الوقت المحدد له."
        : "This appointment can no longer be rescheduled after its scheduled start time.";
    private static readonly TimeZoneInfo AmmanTimeZone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman");

    public static DateTime NowAmman() => TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, AmmanTimeZone);
    public static bool HasReached(DateTime scheduledAt, DateTime nowAmman) => scheduledAt <= nowAmman;
    public static bool IsDecisionOrCancellation(string status) => status is "Accepted" or "Rejected" or "Cancelled";

    public async Task<int> ExpireDuePendingAsync(CancellationToken token)
    {
        var now = NowAmman();
        var appointments = await db.Set<Appointment>()
            .Where(row => row.Status == "Pending" && row.StartsAt <= now)
            .ExecuteUpdateAsync(update => update.SetProperty(row => row.Status, "Expired"), token);
        var careRequests = await db.Set<CareRequest>()
            .Where(row => row.Status == "Pending" && row.PreferredStartAt <= now)
            .ExecuteUpdateAsync(update => update.SetProperty(row => row.Status, "Expired"), token);
        return appointments + careRequests;
    }
}

public sealed class ScheduledRequestExpiryWorker(IServiceScopeFactory scopeFactory, ILogger<ScheduledRequestExpiryWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var expiry = scope.ServiceProvider.GetRequiredService<ScheduledRequestTimeService>();
                await expiry.ExpireDuePendingAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception error)
            {
                logger.LogWarning(error, "Could not expire scheduled service requests. The next check will retry.");
            }

            try { await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }
}
