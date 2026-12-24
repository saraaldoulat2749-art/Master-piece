using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;

namespace CarePlus.Mvc.Services;

// Deliberately fixed to Sandbox: no configurable production endpoint.
public sealed class PayPalGateway(HttpClient http, IOptions<PayPalOptions> options)
{
    private const string Origin = "https://api-m.sandbox.paypal.com";
    private async Task<string> TokenAsync(CancellationToken token)
    {
        var value = options.Value;
        if (string.IsNullOrWhiteSpace(value.ClientId) || string.IsNullOrWhiteSpace(value.SecretKey))
            throw new InvalidOperationException("PayPal Sandbox credentials are not configured in .NET User Secrets.");
        using var request = new HttpRequestMessage(HttpMethod.Post, Origin + "/v1/oauth2/token");
        request.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes(value.ClientId + ":" + value.SecretKey)));
        request.Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["grant_type"] = "client_credentials" });
        using var response = await http.SendAsync(request, token);
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(token));
        return json.RootElement.GetProperty("access_token").GetString()!;
    }
    private async Task<JsonElement> SendAsync(HttpMethod method, string path, object? body, string? requestId, CancellationToken token)
    {
        using var request = new HttpRequestMessage(method, Origin + path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await TokenAsync(token));
        if (requestId is not null) request.Headers.TryAddWithoutValidation("PayPal-Request-Id", requestId);
        if (body is not null) request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        using var response = await http.SendAsync(request, token);
        var content = await response.Content.ReadAsStringAsync(token);
        if (!response.IsSuccessStatusCode) throw new HttpRequestException($"PayPal Sandbox request failed: {(int)response.StatusCode}.", null, response.StatusCode);
        using var json = JsonDocument.Parse(content);
        return json.RootElement.Clone();
    }
    public Task<JsonElement> CreateOrderAsync(int paymentId, decimal usd, string returnUrl, string cancelUrl, CancellationToken token, string? retryId = null) =>
        SendAsync(HttpMethod.Post, "/v2/checkout/orders", new {
            intent = "CAPTURE", purchase_units = new[] { new { reference_id = paymentId.ToString(CultureInfo.InvariantCulture),
                amount = new { currency_code = "USD", value = usd.ToString("F2", CultureInfo.InvariantCulture) } } },
            application_context = new { return_url = returnUrl, cancel_url = cancelUrl, user_action = "PAY_NOW" }
        }, $"careplus-create-{paymentId}" + (retryId is null ? "" : "-" + retryId), token);
    public Task<JsonElement> GetOrderAsync(string orderId, CancellationToken token) =>
        SendAsync(HttpMethod.Get, "/v2/checkout/orders/" + Uri.EscapeDataString(orderId), null, null, token);
    public Task<JsonElement> CaptureOrderAsync(string orderId, int paymentId, CancellationToken token) =>
        SendAsync(HttpMethod.Post, "/v2/checkout/orders/" + Uri.EscapeDataString(orderId) + "/capture", new { }, $"careplus-capture-{paymentId}", token);
}
