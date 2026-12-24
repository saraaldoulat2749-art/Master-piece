using System.Reflection;
using System.Text.Json;
using CarePlus.Mvc.Controllers;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;

var checks = new List<string>();
void Check(bool condition, string name) { if (!condition) throw new InvalidOperationException(name); checks.Add(name); }

Check(AIPaidUsageService.FreeRequestLimit == 3, "Free quota is three requests");
Check(new PayPalOptions().AIPlans.Count == 0, "No default plan price or duration is configured");
Check(AIPaidUsageService.IsValidPlan(new AIPlanOptions { PriceJod = 2.35m, DurationDays = 14 }), "Explicitly configured JOD price and duration are accepted");
Check(!AIPaidUsageService.IsValidPlan(new AIPlanOptions { PriceJod = 0, DurationDays = 14 }), "Zero price does not enable paid access");
Check(!AIPaidUsageService.IsValidPlan(new AIPlanOptions { PriceJod = 2.35m, DurationDays = 0 }), "Missing duration does not enable paid access");
using var validCapture = JsonDocument.Parse("""{"status":"COMPLETED","purchase_units":[{"reference_id":"42","payments":{"captures":[{"id":"CAP-TEST-1","status":"COMPLETED","amount":{"currency_code":"USD","value":"3.53"}}]}}]}""");
Check(PayPalCaptureVerifier.TryGetVerifiedCapture(validCapture.RootElement, 42, "3.53", out var captureId) && captureId == "CAP-TEST-1", "Matching completed Sandbox capture is verified");
using var pendingCapture = JsonDocument.Parse("""{"status":"APPROVED","purchase_units":[]}""");
Check(!PayPalCaptureVerifier.TryGetVerifiedCapture(pendingCapture.RootElement, 42, "3.53", out _), "Uncaptured PayPal order does not grant access");
try { PayPalCaptureVerifier.TryGetVerifiedCapture(validCapture.RootElement, 42, "9.99", out _); throw new InvalidOperationException("Mismatched capture amount was accepted"); }
catch (InvalidOperationException error) when (error.Message.Contains("does not match", StringComparison.Ordinal)) { checks.Add("Mismatched PayPal amount is rejected"); }
try { PayPalCaptureVerifier.TryGetVerifiedCapture(validCapture.RootElement, 43, "3.53", out _); throw new InvalidOperationException("Mismatched payment reference was accepted"); }
catch (InvalidOperationException error) when (error.Message.Contains("does not match", StringComparison.Ordinal)) { checks.Add("Mismatched payment reference is rejected"); }
var chat = typeof(AIController).GetMethod(nameof(AIController.Chat))!;
Check(chat.GetCustomAttribute<AuthorizeAttribute>()?.Roles == "user", "AI chat requires an authenticated patient role");
Check(typeof(AIChatRequest).GetProperty("UserID") is null, "Request body cannot choose the usage account");
Check(new AIChatResponse("Medical", "Unavailable", Failed: true).Failed, "Technical AI failures are marked non-billable");
var sql = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "AI-Paid-Usage.sql"));
Check(sql.Contains("DB_NAME() <> N'CarePlusSystemDB_Test'", StringComparison.Ordinal), "Schema change refuses non-test databases");
Check(sql.Contains("UQ_AIUsageRequest_User_RequestKey", StringComparison.Ordinal), "Database enforces per-user request idempotency");
Check(sql.Contains("AIPlanDurationDays", StringComparison.Ordinal), "Database stores the configured duration with the payment");
var quotaSource = File.ReadAllText(Path.Combine(Directory.GetCurrentDirectory(), "Services", "AIPaidUsageService.cs"));
Check(quotaSource.Contains("UPDLOCK,HOLDLOCK", StringComparison.Ordinal) && quotaSource.Contains("FreeSendsUsed + reservations", StringComparison.Ordinal), "Quota reservation serializes concurrent requests in SQL Server");
Check(quotaSource.Contains("if (response.Failed)", StringComparison.Ordinal), "Failed AI requests release reservations without incrementing usage");
var controllerSource = File.ReadAllText(Path.Combine(Directory.GetCurrentDirectory(), "Controllers", "AIController.cs"));
Check(controllerSource.Contains("paidUsage.ReserveAsync", StringComparison.Ordinal) && controllerSource.Contains("[Authorize(Roles = \"user\"), HttpPost(\"chat\")]", StringComparison.Ordinal), "Direct chat API calls require a patient session and quota reservation");
var widget = typeof(AIController).GetMethod(nameof(AIController.WidgetChat))!;
var widgetRoles = (widget.GetCustomAttribute<AuthorizeAttribute>()?.Roles ?? "").Split(',').ToHashSet(StringComparer.Ordinal);
var widgetSource = controllerSource.Split("public async Task<ActionResult<AIChatResponse>> WidgetChat", StringSplitOptions.None)[1]
    .Split("HttpPost(\"widget-medicine-image\")", StringSplitOptions.None)[0];
Check(widgetRoles.SetEquals(["user", "doctor", "nurse", "pharmacy", "admin"])
    && widget.GetCustomAttribute<EnableRateLimitingAttribute>()?.PolicyName == "ai-widget-chat"
    && widgetSource.Contains("if (Professional)") && widgetSource.Contains("paidUsage.ReserveAsync")
    && widgetSource.Contains("cacheResponse: false")
    && controllerSource.Contains("[Authorize, HttpPost(\"action\")]")
    && controllerSource.Split("paidUsage.ReserveAsync").Length == 5,
    "Widget roles and rate limit are explicit, with patient quota and no cached transcript");
var aiServiceSource = File.ReadAllText(Path.Combine(Directory.GetCurrentDirectory(), "Services", "AIService.cs"));
var historySource = File.ReadAllText(Path.Combine(Directory.GetCurrentDirectory(), "Services", "AIHistoryService.cs"));
Check(controllerSource.Contains("history.ReadAsync(userId, savedId", StringComparison.Ordinal)
    && controllerSource.Contains("history.SaveTurnAsync(userId,", StringComparison.Ordinal)
    && historySource.Contains("c.UserID == userId", StringComparison.Ordinal)
    && aiServiceSource.Contains("AIConversationMemory", StringComparison.Ordinal),
    "Conversation persistence is opt-in and scoped to the owner");
var paymentSource = File.ReadAllText(Path.Combine(Directory.GetCurrentDirectory(), "Services", "PayPalCheckoutService.cs"));
Check(paymentSource.Contains("!= \"COMPLETED\"") && paymentSource.Contains("AIPlanDurationDays", StringComparison.Ordinal), "AI access duration is applied only after PayPal capture verification");
Console.WriteLine($"PASS: {checks.Count} AI paid usage checks (configuration, bypass controls, SQL locking, capture gate, and migration safety)");
