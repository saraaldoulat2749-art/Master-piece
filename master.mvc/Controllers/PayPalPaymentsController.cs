using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using CarePlus.Mvc.Services;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Globalization;

namespace CarePlus.Mvc.Controllers;

[ApiController, Authorize(Roles = "user"), Route("api/payments/paypal")]
public sealed class PayPalPaymentsController(PayPalCheckoutService checkout, CarePlusDbContext db) : ControllerBase
{
    public sealed record StartPayment([Required] string Type, [Range(0, int.MaxValue)] int TargetId, string? Plan = null);
    public sealed record CapturePayment([Range(1, int.MaxValue)] int PaymentId, [Required] string OrderId);
    private int UserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet("status/{paymentId:int}")]
    public async Task<IActionResult> Status(int paymentId, CancellationToken token)
    {
        var payment = await db.Set<Payment>().AsNoTracking().SingleOrDefaultAsync(p => p.PaymentID == paymentId && p.UserID == UserId && p.PaymentMethod == "PayPal Sandbox", token);
        if (payment is null) return NotFound();
        return Ok(new { succeeded = payment.Status == "Succeeded", paymentId = payment.PaymentID,
            type = payment.AppointmentID.HasValue ? "appointment" : payment.CareRequestID.HasValue ? "care" : payment.PharmacyOrderID.HasValue ? "pharmacy" : payment.StoreOrderID.HasValue ? "store" : "ai",
            reference = payment.AppointmentID ?? payment.CareRequestID ?? payment.PharmacyOrderID ?? payment.StoreOrderID ?? payment.AIUsageID,
            amountJod = payment.Amount, amountUsd = payment.GatewayMessageId, paidAt = payment.PaidAt });
    }

    [HttpGet("invoices")]
    public async Task<IActionResult> Invoices(CancellationToken token)
    {
        try
        {
            var customerName = await db.Users.AsNoTracking().Where(user => user.UserId == UserId)
                .Select(user => user.FullName).SingleAsync(token);
            var payments = await db.Set<Payment>().AsNoTracking()
                .Where(payment => payment.UserID == UserId && payment.Status == "Succeeded" && payment.PaidAt != null)
                .OrderByDescending(payment => payment.PaidAt)
                .Select(payment => new {
                    payment.PaymentID, payment.Amount, payment.PaidAt, payment.GatewayMessageId,
                    payment.AppointmentID, payment.CareRequestID, payment.PharmacyOrderID, payment.StoreOrderID, payment.AIUsageID
                }).ToListAsync(token);

            var invoices = new List<object>(payments.Count);
            foreach (var payment in payments)
            {
                var serviceType = payment.AppointmentID.HasValue ? "appointment"
                    : payment.CareRequestID.HasValue ? "care"
                    : payment.PharmacyOrderID.HasValue ? "pharmacy"
                    : payment.StoreOrderID.HasValue ? "store" : "ai";
                var reference = serviceType switch {
                    "appointment" => payment.AppointmentID!.Value.ToString(CultureInfo.InvariantCulture),
                    "care" => payment.CareRequestID!.Value.ToString(CultureInfo.InvariantCulture),
                    "pharmacy" => "CP-P-" + payment.PharmacyOrderID!.Value.ToString(CultureInfo.InvariantCulture),
                    "store" => "CP-S-" + payment.StoreOrderID!.Value.ToString(CultureInfo.InvariantCulture),
                    _ => "AI-" + payment.AIUsageID.GetValueOrDefault().ToString(CultureInfo.InvariantCulture)
                };
                var lines = new List<object>();
                if (payment.StoreOrderID is int storeOrderId)
                {
                    var order = await db.StoreOrders.AsNoTracking().Include(item => item.Items).ThenInclude(item => item.Product)
                        .SingleOrDefaultAsync(item => item.StoreOrderId == storeOrderId && item.PatientUserId == UserId, token);
                    if (order is not null)
                    {
                        foreach (var item in order.Items)
                            lines.Add(new { description = item.Product.ProductName, descriptionKey = (string?)null, quantity = item.Quantity,
                                unitPrice = item.UnitPriceAtOrder, lineTotal = item.UnitPriceAtOrder * item.Quantity });
                        var subtotal = order.Items.Sum(item => item.UnitPriceAtOrder * item.Quantity);
                        var deliveryFee = Math.Max(0, order.TotalAmount - subtotal);
                        if (deliveryFee > 0) lines.Add(new { description = (string?)null, descriptionKey = "deliveryFee", quantity = 1,
                            unitPrice = deliveryFee, lineTotal = deliveryFee });
                    }
                }
                if (lines.Count == 0)
                    lines.Add(new { description = (string?)null, descriptionKey = serviceType, quantity = 1,
                        unitPrice = payment.Amount, lineTotal = payment.Amount });

                decimal? amountUsd = decimal.TryParse(payment.GatewayMessageId, NumberStyles.Number, CultureInfo.InvariantCulture, out var usd) ? usd : null;
                invoices.Add(new {
                    paymentId = payment.PaymentID, invoiceNumber = $"INV-{payment.PaymentID:D5}", customerName,
                    date = payment.PaidAt, status = "Paid", serviceType, reference, paymentMethod = "PayPal Sandbox",
                    amountJod = payment.Amount, amountUsd, lines
                });
            }
            return Ok(new { ok = true, invoices });
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            // Browser navigation can cancel an in-flight invoice request. Treat
            // that as an expected disconnect instead of an unhandled app error.
            return StatusCode(499);
        }
    }

    [HttpGet("store-status/{orderId:int}")]
    public async Task<IActionResult> StoreStatus(int orderId, CancellationToken token)
    {
        if (!await db.StoreOrders.AnyAsync(o => o.StoreOrderId == orderId && o.PatientUserId == UserId, token)) return NotFound();
        var paid = await db.Set<Payment>().AnyAsync(p => p.StoreOrderID == orderId && p.UserID == UserId && p.PaymentMethod == "PayPal Sandbox" && p.Status == "Succeeded", token);
        return Ok(new { succeeded = paid });
    }

    [HttpGet("config")]
    public IActionResult Config([FromServices] Microsoft.Extensions.Options.IOptions<PayPalOptions> options)
        => string.IsNullOrWhiteSpace(options.Value.ClientId)
            ? StatusCode(503, new { error = "PayPal Sandbox is not configured." })
            : Ok(new { clientId = options.Value.ClientId, currency = "USD", environment = "sandbox" });

    [HttpPost("checkout"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Start(StartPayment input, CancellationToken token)
    {
        try { return Ok(await checkout.StartAsync(UserId, input.Type, input.TargetId, $"{Request.Scheme}://{Request.Host}", token, input.Plan)); }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
        catch (UnauthorizedAccessException) { return Forbid(); }
        catch (InvalidOperationException error) { return StatusCode(503, new { error = error.Message }); }
        catch (HttpRequestException) { return StatusCode(502, new { error = "PayPal Sandbox is unavailable. Try again later." }); }
    }

    [HttpPost("capture"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Capture(CapturePayment input, CancellationToken token)
    {
        try { return Ok(new { succeeded = await checkout.CaptureAsync(UserId, input.PaymentId, input.OrderId, token) }); }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
        catch (UnauthorizedAccessException) { return Forbid(); }
        catch (HttpRequestException) { return StatusCode(502, new { error = "PayPal Sandbox could not complete the payment." }); }
        catch (InvalidOperationException error) { return BadRequest(new { error = error.Message }); }
    }
}
