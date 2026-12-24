using System.Data;
using System.Globalization;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using System.Text.Json;
using System.Net;

namespace CarePlus.Mvc.Services;

public sealed class PayPalOptions
{
    public string SecretKey { get; set; } = "";
    public string ClientId { get; set; } = "";
    public decimal JodToUsdRate { get; set; } = 1.41m;
    public Dictionary<string, AIPlanOptions> AIPlans { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed class AIPlanOptions
{
    public decimal PriceJod { get; set; }
    public int DurationDays { get; set; }
}

public static class PayPalCaptureVerifier
{
    public static bool TryGetVerifiedCapture(JsonElement capture, int paymentId, string expectedUsd, out string captureId)
    {
        captureId = "";
        if (capture.GetProperty("status").GetString() != "COMPLETED") return false;
        var unit = capture.GetProperty("purchase_units")[0];
        var completed = unit.GetProperty("payments").GetProperty("captures")[0];
        var amount = completed.GetProperty("amount");
        if (completed.GetProperty("status").GetString() != "COMPLETED" || amount.GetProperty("currency_code").GetString() != "USD"
            || !decimal.TryParse(amount.GetProperty("value").GetString(), NumberStyles.Number, CultureInfo.InvariantCulture, out var usd)
            || usd.ToString("F2", CultureInfo.InvariantCulture) != expectedUsd
            || unit.GetProperty("reference_id").GetString() != paymentId.ToString(CultureInfo.InvariantCulture))
            throw new InvalidOperationException("PayPal capture does not match the server payment record.");
        captureId = completed.GetProperty("id").GetString() ?? throw new InvalidOperationException("PayPal capture reference is missing.");
        return true;
    }
}

public sealed record PayPalCheckoutResult(int PaymentId, string OrderId, decimal AmountJod, decimal AmountUsd, decimal JodToUsdRate, string Status, string Url);

public sealed class PayPalCheckoutService(CarePlusDbContext db, DepositCalculator deposits, PayPalGateway gateway, WorkflowAccessService access,
    IOptions<BookingOptions> bookingOptions, IOptions<PayPalOptions> paypalOptions)
{
    public async Task<PayPalCheckoutResult> StartAsync(int user, string type, int id, string baseUrl, CancellationToken token, string? plan = null)
    {
        var options = paypalOptions.Value;
        if (string.IsNullOrWhiteSpace(options.ClientId) || string.IsNullOrWhiteSpace(options.SecretKey) || options.JodToUsdRate <= 0) throw new InvalidOperationException("PayPal Sandbox configuration is incomplete.");
        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var origin) || origin.Scheme is not ("https" or "http")) throw new ArgumentException("Invalid checkout return URL.");
        if (id <= 0 && type != "ai") throw new ArgumentException("Invalid payment target.");
        Payment payment;
        var visitNow = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman"));
        await using (var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token))
        {
            await db.Users.FromSqlInterpolated($"SELECT * FROM dbo.[User] WITH(UPDLOCK,HOLDLOCK) WHERE UserID={user}").SingleAsync(token);
            decimal amount;
            switch (type)
            {
                case "ai":
                    if (string.IsNullOrWhiteSpace(plan) || !options.AIPlans.TryGetValue(plan, out var aiPlan) || !AIPaidUsageService.IsValidPlan(aiPlan)) throw new InvalidOperationException("AI subscription plans are not configured.");
                    amount = aiPlan.PriceJod;
                    var usage = await db.Set<AIUsage>().SingleOrDefaultAsync(a => a.UserID == user, token);
                    if (usage is null) { usage = new AIUsage { UserID = user, UpdatedAt = DateTime.UtcNow }; db.Add(usage); await db.SaveChangesAsync(token); }
                    if (usage.PaidAccessExpiresAt > DateTime.UtcNow) throw new ArgumentException("AI access is already active.");
                    id = usage.AIUsageID; break;
                case "care":
                    var care = await db.Set<CareRequest>().SingleOrDefaultAsync(c => c.CareRequestID == id && c.PatientUserID == user, token) ?? throw new UnauthorizedAccessException();
                    if (care.Status is not ("Accepted" or "Awaiting Payment")) throw new ArgumentException("This care request cannot be paid now.");
                    if (care.PreferredStartAt <= visitNow || !await db.Set<CareAssignment>().AnyAsync(a => a.CareRequestID == id && a.Decision == "Accepted" && a.DepositDueAt > DateTime.UtcNow, token)) throw new ArgumentException("The care request payment window has expired.");
                    amount = deposits.Calculate(care.QuotedTotal, bookingOptions.Value.DepositPercent).Deposit; break;
                case "appointment":
                    var appointment = await db.Set<Appointment>().SingleOrDefaultAsync(a => a.AppointmentID == id && a.PatientUserID == user, token) ?? throw new UnauthorizedAccessException();
                    if (appointment.Status is not ("Accepted" or "Awaiting Payment" or "Confirmed")) throw new ArgumentException("This appointment cannot be paid now.");
                    if (appointment.StartsAt <= visitNow || appointment.PaymentDueAt is null || appointment.PaymentDueAt <= DateTime.UtcNow) throw new ArgumentException("The appointment payment deadline has passed. Please refresh or book another time.");
                    amount = deposits.Calculate(appointment.ConsultationFee, bookingOptions.Value.DepositPercent).Deposit; break;
                case "pharmacy":
                    var pharmacy = await db.Set<PharmacyOrder>().SingleOrDefaultAsync(o => o.PharmacyOrderID == id && o.PatientUserID == user, token) ?? throw new UnauthorizedAccessException();
                    if (pharmacy.Status != "Accepted") throw new ArgumentException("This pharmacy order cannot be paid now.");
                    amount = deposits.Calculate(pharmacy.TotalAmount, bookingOptions.Value.DepositPercent).Deposit; break;
                case "store":
                    var order = await db.Set<StoreOrder>().SingleOrDefaultAsync(o => o.StoreOrderId == id && o.PatientUserId == user, token) ?? throw new UnauthorizedAccessException();
                    if (order.Status is not ("Pending" or "Accepted" or "Awaiting Payment")) throw new ArgumentException("This store order cannot be paid now.");
                    amount = order.TotalAmount; break;
                default: throw new ArgumentException("This service has no supported server-priced payment workflow.");
            }
            if (amount <= 0) throw new ArgumentException("No payable amount is configured for this operation.");
            var candidates = db.Set<Payment>().Where(p => p.UserID == user &&
                (type == "care" ? p.CareRequestID == id : type == "appointment" ? p.AppointmentID == id : type == "pharmacy" ? p.PharmacyOrderID == id : type == "ai" ? p.AIUsageID == id : p.StoreOrderID == id));
            if (type != "ai" && await candidates.AnyAsync(p => p.Status == "Succeeded", token)) throw new ArgumentException("Payment is already recorded.");
            var availablePayments = candidates.Where(p => p.PaymentMethod == "PayPal Sandbox" && (type != "ai" || p.Status == "Pending" && p.AIPlan == plan));
            payment = await availablePayments.OrderBy(p => p.PaymentID).FirstOrDefaultAsync(token) ?? new Payment {
                UserID = user, Amount = amount, Status = "Pending", PaymentMethod = "PayPal Sandbox", CreatedAt = DateTime.UtcNow,
                CareRequestID = type == "care" ? id : null, AppointmentID = type == "appointment" ? id : null,
                PharmacyOrderID = type == "pharmacy" ? id : null, StoreOrderID = type == "store" ? id : null, AIUsageID = type == "ai" ? id : null,
                AIPlan = type == "ai" ? plan : null, AIPlanDurationDays = type == "ai" ? options.AIPlans[plan!].DurationDays : null };
            if (payment.PaymentID == 0) { db.Add(payment); await db.SaveChangesAsync(token); }
            if (payment.Amount != amount) throw new ArgumentException("The price changed. Refresh the order before starting payment.");
            if (type == "ai" && (payment.AIPlan != plan || payment.AIPlanDurationDays != options.AIPlans[plan!].DurationDays)) throw new ArgumentException("The selected AI plan changed. Start checkout again.");
            await transaction.CommitAsync(token);
        }
        var usd = !string.IsNullOrEmpty(payment.ProviderReference) && decimal.TryParse(payment.GatewayMessageId, NumberStyles.Number, CultureInfo.InvariantCulture, out var storedUsd)
            ? storedUsd : decimal.Round(payment.Amount * options.JodToUsdRate, 2, MidpointRounding.AwayFromZero);
        if (usd <= 0) throw new InvalidOperationException("Converted payment amount must be positive.");
        var staleOrder = false;
        if (!string.IsNullOrEmpty(payment.ProviderReference))
        {
            try
            {
                var existing = await gateway.GetOrderAsync(payment.ProviderReference, token);
                if (existing.GetProperty("status").GetString() is "CREATED" or "APPROVED")
                    return Result(payment, usd, options.JodToUsdRate, ApprovalUrl(existing));
                if (existing.GetProperty("status").GetString() == "COMPLETED")
                    throw new ArgumentException("Payment was already captured. Refresh the page.");
                staleOrder = true;
            }
            catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound)
            {
                staleOrder = true;
            }
        }
        var created = await gateway.CreateOrderAsync(payment.PaymentID, usd, new Uri(origin, "/payment/paypal-return.html?result=success&payment_id=" + payment.PaymentID).ToString(),
            new Uri(origin, "/payment/paypal-return.html?result=cancelled&payment_id=" + payment.PaymentID).ToString(), token,
            staleOrder ? Guid.NewGuid().ToString("N") : null);
        payment.ProviderReference = created.GetProperty("id").GetString();
        payment.GatewayMessageId = usd.ToString("F2", CultureInfo.InvariantCulture);
        payment.GatewayStatus = created.GetProperty("status").GetString();
        await db.SaveChangesAsync(token);
        return Result(payment, usd, options.JodToUsdRate, ApprovalUrl(created));
    }

    public async Task<bool> CaptureAsync(int user, int paymentId, string orderId, CancellationToken token)
    {
        var payment = await db.Set<Payment>().SingleOrDefaultAsync(p => p.PaymentID == paymentId && p.UserID == user && p.PaymentMethod == "PayPal Sandbox", token)
            ?? throw new UnauthorizedAccessException();
        if (payment.ProviderReference != orderId) throw new ArgumentException("PayPal order does not match this payment.");
        if (payment.Status == "Succeeded") return true;
        if (payment.AppointmentID.HasValue)
        {
            var appointment = await db.Set<Appointment>().SingleAsync(a => a.AppointmentID == payment.AppointmentID, token);
            var localNow = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman"));
            if (appointment.StartsAt <= localNow || appointment.Status is "Cancelled" or "Rejected" or "Expired") throw new ArgumentException("The appointment is no longer payable.");
        }
        if (payment.CareRequestID.HasValue)
        {
            var care = await db.Set<CareRequest>().SingleAsync(c => c.CareRequestID == payment.CareRequestID, token);
            if (care.Status is "Cancelled" or "Rejected" or "Expired") throw new ArgumentException("The care request is no longer payable.");
        }
        var capture = await gateway.CaptureOrderAsync(orderId, paymentId, token);
        if (!PayPalCaptureVerifier.TryGetVerifiedCapture(capture, paymentId, payment.GatewayMessageId ?? "", out var verifiedCaptureId)) return false;
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var locked = await db.Set<Payment>().FromSqlInterpolated($"SELECT * FROM dbo.Payment WITH(UPDLOCK,HOLDLOCK) WHERE PaymentID={paymentId}").SingleAsync(token);
        if (locked.Status != "Succeeded")
        {
            locked.Status = "Succeeded"; locked.GatewayStatus = "COMPLETED"; locked.PaidAt = DateTime.UtcNow;
            locked.GatewayInstructionId = verifiedCaptureId;
            access.Notify(locked.UserID, "Invoice ready", $"Your payment is confirmed. Invoice INV-{locked.PaymentID:D5} is ready.", "Invoice", locked.PaymentID);
            if (locked.AppointmentID.HasValue)
            {
                var appointment = await db.Set<Appointment>().SingleAsync(a => a.AppointmentID == locked.AppointmentID, token);
                if (appointment.Status is "Accepted" or "Awaiting Payment") {
                    appointment.Status = "Confirmed";
                    var doctorUserId = await db.Set<DoctorProfile>().Where(d => d.DoctorID == appointment.DoctorID).Select(d => d.UserID).SingleAsync(token);
                    access.Notify(doctorUserId,"Appointment confirmed","The patient's deposit was paid and the appointment is confirmed.","Appointment",appointment.AppointmentID);
                    access.Notify(appointment.PatientUserID,"Appointment confirmed","Your deposit was paid and your appointment is confirmed.","Appointment",appointment.AppointmentID);
                }
            }
            if (locked.CareRequestID.HasValue)
            {
                var care = await db.Set<CareRequest>().SingleAsync(c => c.CareRequestID == locked.CareRequestID, token);
                if (care.Status is "Accepted" or "Awaiting Payment") {
                    care.Status = "Confirmed";
                    var nurseUserId = await db.Set<NurseProfile>().Where(n => n.NurseID == care.PreferredNurseID).Select(n => n.UserID).SingleAsync(token);
                    access.Notify(nurseUserId,"Care request confirmed","The patient's deposit was paid and the care request is confirmed.","Care",care.CareRequestID);
                    access.Notify(care.PatientUserID,"Care request confirmed","Your deposit was paid and your care request is confirmed.","Care",care.CareRequestID);
                }
            }
            if (locked.AIUsageID.HasValue)
            {
                var usage = await db.Set<AIUsage>().SingleAsync(a => a.AIUsageID == locked.AIUsageID.Value, token);
                var duration = locked.AIPlanDurationDays is > 0 and <= 3650 ? TimeSpan.FromDays(locked.AIPlanDurationDays.Value) : throw new InvalidOperationException("The verified AI payment has no valid configured duration.");
                usage.PaidAccessExpiresAt = (usage.PaidAccessExpiresAt > DateTime.UtcNow ? usage.PaidAccessExpiresAt.Value : DateTime.UtcNow).Add(duration);
                usage.UpdatedAt = DateTime.UtcNow;
            }
            await db.SaveChangesAsync(token);
        }
        await transaction.CommitAsync(token);
        return true;
    }

    private static string ApprovalUrl(JsonElement order) => order.GetProperty("links").EnumerateArray()
        .First(link => link.GetProperty("rel").GetString() is "approve" or "payer-action").GetProperty("href").GetString()!;
    private static PayPalCheckoutResult Result(Payment p, decimal usd, decimal rate, string url) => new(p.PaymentID, p.ProviderReference!, p.Amount, usd, rate, p.GatewayStatus ?? "CREATED", url);
}
