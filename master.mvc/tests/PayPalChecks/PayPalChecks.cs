using System.Net;
using System.Text.Json;
using CarePlus.Mvc.Services;
using Microsoft.Extensions.Options;

static class PayPalChecks
{
    public static async Task Run()
    {
        var handler = new FakePayPal();
        var gateway = new PayPalGateway(new HttpClient(handler), Options.Create(new PayPalOptions { ClientId = "sandbox-client", SecretKey = "sandbox-secret" }));
        var created = await gateway.CreateOrderAsync(42, 16.92m, "https://example.test/return", "https://example.test/cancel", default);
        if (created.GetProperty("id").GetString() != "TESTORDER" || handler.Currency != "USD" || handler.Amount != "16.92") throw new Exception("PayPal order amount/currency failed");
        await gateway.CaptureOrderAsync("TESTORDER", 42, default);
        await gateway.CaptureOrderAsync("TESTORDER", 42, default);
        if (handler.CaptureKeys.Count != 2 || handler.CaptureKeys.Distinct().Count() != 1 || handler.CaptureKeys[0] != "careplus-capture-42") throw new Exception("PayPal capture idempotency failed");
        if (handler.Urls.Any(url => !url.StartsWith("https://api-m.sandbox.paypal.com/"))) throw new Exception("PayPal request escaped Sandbox");
        Console.WriteLine("PASS: PayPal Sandbox order and capture transport checks");
    }
    private sealed class FakePayPal : HttpMessageHandler
    {
        public string? Currency, Amount;
        public List<string> CaptureKeys = [], Urls = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Urls.Add(request.RequestUri!.ToString());
            if (request.RequestUri.AbsolutePath.EndsWith("/v1/oauth2/token")) return Json("{\"access_token\":\"fake\"}");
            if (request.RequestUri.AbsolutePath.EndsWith("/v2/checkout/orders"))
            {
                using var body = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(cancellationToken));
                var amount = body.RootElement.GetProperty("purchase_units")[0].GetProperty("amount");
                Currency = amount.GetProperty("currency_code").GetString(); Amount = amount.GetProperty("value").GetString();
                return Json("{\"id\":\"TESTORDER\",\"status\":\"CREATED\",\"links\":[{\"rel\":\"approve\",\"href\":\"https://www.sandbox.paypal.com/checkoutnow?token=TESTORDER\"}]}");
            }
            if (request.RequestUri.AbsolutePath.EndsWith("/capture"))
            {
                CaptureKeys.Add(request.Headers.GetValues("PayPal-Request-Id").Single());
                return Json("{\"status\":\"COMPLETED\",\"purchase_units\":[{\"reference_id\":\"42\",\"payments\":{\"captures\":[{\"id\":\"CAPTURE\",\"status\":\"COMPLETED\",\"amount\":{\"currency_code\":\"USD\",\"value\":\"16.92\"}}]}}]}");
            }
            return new HttpResponseMessage(HttpStatusCode.NotFound);
        }
        private static HttpResponseMessage Json(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body) };
    }
}
