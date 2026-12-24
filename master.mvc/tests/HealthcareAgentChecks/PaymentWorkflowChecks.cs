using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Services;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

// Explicitly isolated test workflow. The gateway transport never contacts PayPal.
internal static class PaymentWorkflowChecks
{
    private const string Connection = "Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True;Connect Timeout=8";

    public static async Task RunAsync(string[] args)
    {
        if (args.Length != 2 || !int.TryParse(args[0], out var user) || !int.TryParse(args[1], out var other) || user == other)
            throw new ArgumentException("Expected two distinct disposable test user IDs.");

        await using var connection = new SqlConnection(Connection);
        await connection.OpenAsync();
        await using (var guard = connection.CreateCommand())
        {
            guard.CommandText = "SELECT DB_NAME()";
            if ((string?)await guard.ExecuteScalarAsync() != "CarePlusSystemDB_Test")
                throw new InvalidOperationException("Test database required.");
            guard.CommandText = "SELECT COUNT(*) FROM sys.columns WHERE object_id=OBJECT_ID(N'dbo.Payment') AND name IN (N'AIPlan',N'AIPlanDurationDays')";
            if (Convert.ToInt32(await guard.ExecuteScalarAsync()) != 2)
            {
                Console.Error.WriteLine("Test database lacks Payment.AIPlan or Payment.AIPlanDurationDays; checkout cannot be tested without the existing schema update.");
                Environment.ExitCode = 3;
                return;
            }
        }
        await using var db = new CarePlusDbContext(new DbContextOptionsBuilder<CarePlusDbContext>().UseSqlServer(Connection).Options);
        var accounts = await db.Users.Where(u => u.UserId == user || u.UserId == other).Select(u => u.Email).ToListAsync();
        if (accounts.Count != 2 || accounts.Any(e => !e.StartsWith("ai-role-", StringComparison.Ordinal) || !e.EndsWith("@example.test", StringComparison.Ordinal)))
            throw new InvalidOperationException("Only disposable AI role fixture users are allowed.");

        var options = Options.Create(new PayPalOptions { ClientId = "test-client", SecretKey = "test-secret", JodToUsdRate = 1.41m,
            AIPlans = new() { ["test"] = new() { PriceJod = 12.34m, DurationDays = 7 } } });
        var transport = new TestTransport();
        using var http = new HttpClient(transport);
        var gateway = new PayPalGateway(http, options);
        var checkout = new PayPalCheckoutService(db, new DepositCalculator(), gateway, new WorkflowAccessService(db),
            Options.Create(new BookingOptions()), options);
        var order = await checkout.StartAsync(user, "ai", 0, "https://example.test", default, "test");
        try { await checkout.CaptureAsync(other, order.PaymentId, order.OrderId, default); throw new Exception("Foreign capture accepted."); }
        catch (UnauthorizedAccessException) { }
        try { await checkout.CaptureAsync(user, order.PaymentId, "wrong-order", default); throw new Exception("Wrong order accepted."); }
        catch (ArgumentException) { }
        if (!await checkout.CaptureAsync(user, order.PaymentId, order.OrderId, default) ||
            !await checkout.CaptureAsync(user, order.PaymentId, order.OrderId, default) || transport.Captures != 1)
            throw new Exception("Capture or replay protection failed.");
        var payment = await db.Set<Payment>().AsNoTracking().SingleAsync(p => p.PaymentID == order.PaymentId);
        var usage = await db.Set<AIUsage>().AsNoTracking().SingleAsync(u => u.UserID == user);
        if (payment.Status != "Succeeded" || payment.PaidAt is null || payment.AIUsageID != usage.AIUsageID ||
            payment.Amount != 12.34m || usage.PaidAccessExpiresAt <= DateTime.UtcNow ||
            payment.GatewayInstructionId != "test-capture") throw new Exception("Payment/subscription persistence failed.");
        Console.WriteLine(JsonSerializer.Serialize(new { paymentId = order.PaymentId, usageId = usage.AIUsageID, amount = payment.Amount }));
    }

    private sealed class TestTransport : HttpMessageHandler
    {
        public int Captures { get; private set; }
        private string? reference, amount;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var uri = request.RequestUri!;
            if (uri.Host != "api-m.sandbox.paypal.com") throw new InvalidOperationException("Unexpected payment host.");
            if (uri.AbsolutePath == "/v1/oauth2/token") return Json(new { access_token = "test-token" });
            if (uri.AbsolutePath == "/v2/checkout/orders")
            {
                using var body = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(token));
                var unit = body.RootElement.GetProperty("purchase_units")[0];
                reference = unit.GetProperty("reference_id").GetString();
                amount = unit.GetProperty("amount").GetProperty("value").GetString();
                return Json(new { id = "test-order-" + reference, status = "CREATED", links = new[] { new { rel = "approve", href = "https://example.test/approve" } } });
            }
            if (uri.AbsolutePath == "/v2/checkout/orders/test-order-" + reference + "/capture")
            {
                Captures++;
                return Json(new { status = "COMPLETED", purchase_units = new[] { new { reference_id = reference,
                    payments = new { captures = new[] { new { id = "test-capture", status = "COMPLETED", amount = new { currency_code = "USD", value = amount } } } } } } });
            }
            throw new InvalidOperationException("Unexpected test payment request.");
        }
        private static HttpResponseMessage Json(object value) => new(HttpStatusCode.OK)
            { Content = new StringContent(JsonSerializer.Serialize(value), Encoding.UTF8, "application/json") };
    }
}
