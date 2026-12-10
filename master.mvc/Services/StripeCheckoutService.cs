using System.Data;
using System.Globalization;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Data.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Stripe;
using Stripe.Checkout;

namespace CarePlus.Mvc.Services;

public sealed class StripeOptions
{
    public string SecretKey { get; set; } = "";
    public string WebhookSecret { get; set; } = "";
    public string Currency { get; set; } = "jod";
    public Dictionary<string, decimal> AIPlanPrices { get; set; } = new() { ["day"] = 1m, ["week"] = 5m, ["month"] = 15m };
}

public sealed record StripeCheckoutResult(int PaymentId, decimal Amount, string Currency, string Status, string Url);

public sealed class StripeCheckoutService(CarePlusDbContext db, DepositCalculator deposits,
    IOptions<BookingOptions> bookingOptions, IOptions<StripeOptions> stripeOptions)
{
    public async Task<StripeCheckoutResult> StartAsync(int user, string type, int id, string baseUrl, CancellationToken token, string? plan = null)
    {
        var options = stripeOptions.Value;
        if (string.IsNullOrWhiteSpace(options.SecretKey)) throw new InvalidOperationException("Stripe:SecretKey is not configured.");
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
                    if (plan is not ("day" or "week" or "month") || !options.AIPlanPrices.TryGetValue(plan, out amount) || amount <= 0 || amount != decimal.Round(amount, 2)) throw new ArgumentException("Choose a supported AI access plan.");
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
            if (await candidates.AnyAsync(p => p.Status == "Succeeded", token)) throw new ArgumentException("Payment is already recorded.");
            payment = await candidates.Where(p => p.PaymentMethod == "Stripe").OrderBy(p => p.PaymentID).FirstOrDefaultAsync(token) ?? new Payment {
                UserID = user, Amount = amount, Status = "Pending", PaymentMethod = "Stripe", CreatedAt = DateTime.UtcNow,
                CareRequestID = type == "care" ? id : null, AppointmentID = type == "appointment" ? id : null,
                PharmacyOrderID = type == "pharmacy" ? id : null, StoreOrderID = type == "store" ? id : null, AIUsageID = type == "ai" ? id : null };
            if (payment.PaymentID == 0) { db.Add(payment); await db.SaveChangesAsync(token); }
            if (payment.Amount != amount) throw new ArgumentException("The price changed. Refresh the order before starting payment.");
            await transaction.CommitAsync(token);
        }
        if (!string.IsNullOrEmpty(payment.StripeCheckoutSessionId))
        {
            var existing = await new SessionService().GetAsync(payment.StripeCheckoutSessionId, cancellationToken: token);
            if (existing.Status == "open" && !string.IsNullOrEmpty(existing.Url)) return Result(payment, existing.Url, options.Currency);
        }
        var currency = options.Currency.ToLowerInvariant();
        var cents = decimal.ToInt64(decimal.Round(payment.Amount * 100m, 0, MidpointRounding.AwayFromZero));
        var session = await new SessionService().CreateAsync(new SessionCreateOptions {
            Mode = "payment", SuccessUrl = new Uri(origin, "/payment/stripe-return.html?result=success&session_id={CHECKOUT_SESSION_ID}").ToString(),
            CancelUrl = new Uri(origin, "/payment/stripe-return.html?result=cancelled&payment_id=" + payment.PaymentID.ToString(CultureInfo.InvariantCulture)).ToString(),
            ClientReferenceId = payment.PaymentID.ToString(CultureInfo.InvariantCulture),
            Metadata = new Dictionary<string, string> { ["payment_id"] = payment.PaymentID.ToString(CultureInfo.InvariantCulture), ["user_id"] = user.ToString(CultureInfo.InvariantCulture) },
            LineItems = [new SessionLineItemOptions { Quantity = 1, PriceData = new SessionLineItemPriceDataOptions {
                Currency = currency, UnitAmount = cents, ProductData = new SessionLineItemPriceDataProductDataOptions { Name = ProductName(type), Description = $"CarePlus {type} payment #{id}" } } }]
        }, cancellationToken: token);
        payment.StripeCheckoutSessionId = session.Id;
        payment.GatewayStatus = session.PaymentStatus;
        await db.SaveChangesAsync(token);
        return Result(payment, session.Url, currency);
    }

    public async Task HandleWebhookAsync(string payload, string signature, CancellationToken token)
    {
        var secret = stripeOptions.Value.WebhookSecret;
        if (string.IsNullOrWhiteSpace(secret)) throw new InvalidOperationException("Stripe:WebhookSecret is not configured.");
        var stripeEvent = EventUtility.ConstructEvent(payload, signature, secret);
        var session = stripeEvent.Data.Object as Session;
        if (stripeEvent.Type != "checkout.session.completed" || session is null || session.PaymentStatus != "paid") return;
        if (!int.TryParse(session.Metadata?.GetValueOrDefault("payment_id"), out var paymentId)) throw new StripeException("Checkout session is missing its payment reference.");
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var payment = await db.Set<Payment>().FromSqlInterpolated($"SELECT * FROM dbo.Payment WITH(UPDLOCK,HOLDLOCK) WHERE PaymentID={paymentId}").SingleOrDefaultAsync(token)
            ?? throw new StripeException("Checkout payment record was not found.");
        if (payment.StripeCheckoutSessionId != session.Id) throw new StripeException("Checkout session does not match the payment record.");
        var expectedMinorUnits = decimal.ToInt64(decimal.Round(payment.Amount * 100m, 0, MidpointRounding.AwayFromZero));
        if (session.AmountTotal != expectedMinorUnits || !string.Equals(session.Currency, stripeOptions.Value.Currency, StringComparison.OrdinalIgnoreCase))
            throw new StripeException("Stripe session amount or currency does not match the server payment record.");
        if (payment.Status != "Succeeded")
        {
            payment.Status = "Succeeded"; payment.GatewayStatus = "paid"; payment.PaidAt = DateTime.UtcNow;
            payment.StripePaymentIntentId = session.PaymentIntentId; payment.StripeEventId = stripeEvent.Id; payment.ProviderReference = session.PaymentIntentId ?? session.Id;
            if (payment.AIUsageID.HasValue)
            {
                var usage = await db.Set<AIUsage>().SingleAsync(a => a.AIUsageID == payment.AIUsageID.Value, token);
                var duration = payment.Amount switch { 1m => TimeSpan.FromDays(1), 5m => TimeSpan.FromDays(7), 15m => TimeSpan.FromDays(30), _ => throw new StripeException("Unsupported AI plan amount.") };
                usage.PaidAccessExpiresAt = (usage.PaidAccessExpiresAt > DateTime.UtcNow ? usage.PaidAccessExpiresAt.Value : DateTime.UtcNow).Add(duration);
                usage.UpdatedAt = DateTime.UtcNow;
            }
        }
        await db.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
    }

    private static string ProductName(string type) => type switch { "ai" => "CarePlus AI access", "care" => "CarePlus care request deposit", "appointment" => "CarePlus appointment deposit", "pharmacy" => "CarePlus pharmacy commission", _ => "CarePlus store order" };
    private static StripeCheckoutResult Result(Payment payment, string url, string currency) => new(payment.PaymentID, payment.Amount, currency.ToUpperInvariant(), payment.GatewayStatus ?? "Pending", url);
}
