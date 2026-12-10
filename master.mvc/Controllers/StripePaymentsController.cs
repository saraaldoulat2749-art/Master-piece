using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Stripe;

namespace CarePlus.Mvc.Controllers;

[ApiController, Authorize(Roles = "user"), Route("api/payments/stripe")]
public sealed class StripePaymentsController(StripeCheckoutService checkout) : ControllerBase
{
    public sealed record StartPayment([Required] string Type, [Range(0, int.MaxValue)] int TargetId, string? Plan = null);
    private int UserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpPost("checkout"), ValidateAntiForgeryToken]
    public async Task<IActionResult> Start(StartPayment input, CancellationToken token)
    {
        try { return Ok(await checkout.StartAsync(UserId, input.Type, input.TargetId, $"{Request.Scheme}://{Request.Host}", token, input.Plan)); }
        catch (ArgumentException error) { return BadRequest(new { error = error.Message }); }
        catch (UnauthorizedAccessException) { return Forbid(); }
        catch (InvalidOperationException error) when (error.Message == "Stripe:SecretKey is not configured.") { return StatusCode(503, new { error = "Stripe payments are not configured. Add Stripe:SecretKey to .NET User Secrets." }); }
    }

    [AllowAnonymous, IgnoreAntiforgeryToken, HttpPost("webhook")]
    public async Task<IActionResult> Webhook(CancellationToken token)
    {
        using var reader = new StreamReader(Request.Body);
        var payload = await reader.ReadToEndAsync(token);
        try { await checkout.HandleWebhookAsync(payload, Request.Headers["Stripe-Signature"].ToString(), token); return Ok(); }
        catch (StripeException error) { return BadRequest(new { error = error.Message }); }
        catch (InvalidOperationException error) { return StatusCode(503, new { error = error.Message }); }
    }

    [AllowAnonymous, HttpGet("return")]
    public IActionResult Return() => Redirect("/payment/stripe-return.html");
}
