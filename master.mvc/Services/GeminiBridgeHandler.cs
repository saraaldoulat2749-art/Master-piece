using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Diagnostics.Metrics;

namespace CarePlus.Mvc.Services;

// Adapts the existing, server-only Ollama chat contract to Gemini. No model output
// is executed here. The existing intent validation and action executor remain in charge.
public sealed class GeminiBridgeHandler(IConfiguration configuration) : DelegatingHandler
{
    private static readonly HttpClient Gemini = new(new HttpClientHandler { AllowAutoRedirect = false })
    {
        BaseAddress = new Uri("https://generativelanguage.googleapis.com/"),
        // Finish the provider call before the chat request's 45-second deadline.
        Timeout = TimeSpan.FromSeconds(40)
    };
    private static readonly Meter UsageMeter = new("Nabda.Gemini");
    private static readonly Counter<long> Requests = UsageMeter.CreateCounter<long>("gemini.requests");
    private static readonly Counter<long> InputTokens = UsageMeter.CreateCounter<long>("gemini.input_tokens");
    private static readonly Counter<long> OutputTokens = UsageMeter.CreateCounter<long>("gemini.output_tokens");

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
    {
        var provider = configuration["AI:Provider"] ?? "Gemini";
        if (provider.Equals("Ollama", StringComparison.OrdinalIgnoreCase))
            return await base.SendAsync(request, token);
        if (!provider.Equals("Gemini", StringComparison.OrdinalIgnoreCase))
            return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
        if (request.Method != HttpMethod.Post || !request.RequestUri!.AbsolutePath.EndsWith("/api/chat", StringComparison.Ordinal))
            return new HttpResponseMessage(HttpStatusCode.BadRequest);
        var key = configuration["Gemini:ApiKey"];
        if (string.IsNullOrWhiteSpace(key)) return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);

        try
        {
            using var source = await JsonDocument.ParseAsync(await request.Content!.ReadAsStreamAsync(token), cancellationToken: token);
            var root = source.RootElement;
            if (!root.TryGetProperty("messages", out var messages) || messages.ValueKind != JsonValueKind.Array)
                return new HttpResponseMessage(HttpStatusCode.BadRequest);
            if (messages.EnumerateArray().Any(m => m.TryGetProperty("images", out _)))
                return (configuration["AI:ImageProvider"] ?? "Ollama").Equals("Ollama", StringComparison.OrdinalIgnoreCase)
                    ? await base.SendAsync(request, token)
                    : new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
            var system = string.Join("\n", messages.EnumerateArray()
                .Where(m => m.TryGetProperty("role", out var role) && role.GetString() == "system")
                .Select(m => m.GetProperty("content").GetString()).Where(s => !string.IsNullOrWhiteSpace(s)));
            var turns = messages.EnumerateArray()
                .Where(m => m.TryGetProperty("role", out var role) && role.GetString() is "user" or "assistant"
                    && m.TryGetProperty("content", out var content) && content.ValueKind == JsonValueKind.String)
                .TakeLast(5)
                .Select(m => new { role = m.GetProperty("role").GetString() == "assistant" ? "model" : "user",
                    text = Redact(m.GetProperty("content").GetString() ?? "") })
                .Where(m => !string.IsNullOrWhiteSpace(m.text))
                .ToArray();
            if (turns.Length == 0 || turns[^1].role != "user")
                return new HttpResponseMessage(HttpStatusCode.BadRequest);
            var totalLength = 0;
            var contents = turns.Reverse().Select(m =>
            {
                var remaining = Math.Max(0, 4000 - totalLength);
                var clipped = m.text.Length > remaining ? m.text[..remaining] : m.text;
                totalLength += clipped.Length;
                return new { m.role, parts = new[] { new { text = clipped } } };
            }).Where(m => m.parts[0].text.Length > 0).Reverse().ToArray();
            var json = root.TryGetProperty("format", out var format) && format.ValueKind != JsonValueKind.Null;
            var options = root.TryGetProperty("options", out var opt) && opt.ValueKind == JsonValueKind.Object ? opt : default;
            var max = options.ValueKind == JsonValueKind.Object && options.TryGetProperty("num_predict", out var n)
                && n.TryGetInt32(out var limit) ? Math.Clamp(limit, 512, 1024) : 512;
            var temperature = options.ValueKind == JsonValueKind.Object && options.TryGetProperty("temperature", out var t)
                && t.TryGetDouble(out var temp) ? Math.Clamp(temp, 0, 1) : 0.1;
            var model = configuration["Gemini:Model"] ?? "gemini-3.1-flash-lite";
            if (!Regex.IsMatch(model, @"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$"))
                return new HttpResponseMessage(HttpStatusCode.BadRequest);
            using var outbound = new HttpRequestMessage(HttpMethod.Post, $"v1beta/models/{model}:generateContent");
            outbound.Headers.Add("x-goog-api-key", key);
            outbound.Content = JsonContent.Create(new
            {
                systemInstruction = new { parts = new[] { new { text = system } } },
                contents,
                generationConfig = new { temperature, maxOutputTokens = max,
                    responseMimeType = json ? "application/json" : "text/plain" }
            });
            using var response = await Gemini.SendAsync(outbound, token);
            if (!response.IsSuccessStatusCode) return new HttpResponseMessage(response.StatusCode);
            using var body = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(token), cancellationToken: token);
            Requests.Add(1);
            if (body.RootElement.TryGetProperty("usageMetadata", out var usage))
            {
                if (usage.TryGetProperty("promptTokenCount", out var input) && input.TryGetInt64(out var inputCount)) InputTokens.Add(inputCount);
                if (usage.TryGetProperty("candidatesTokenCount", out var output) && output.TryGetInt64(out var outputCount)) OutputTokens.Add(outputCount);
            }
            var candidates = body.RootElement.TryGetProperty("candidates", out var values) ? values : default;
            if (candidates.ValueKind != JsonValueKind.Array || candidates.GetArrayLength() == 0)
                return new HttpResponseMessage(HttpStatusCode.BadGateway);
            var candidate = candidates[0];
            if (candidate.TryGetProperty("finishReason", out var finish) && finish.GetString() is not ("STOP" or "MAX_TOKENS"))
                return new HttpResponseMessage(HttpStatusCode.BadGateway);
            var parts = candidate.GetProperty("content").GetProperty("parts");
            var answer = string.Join("", parts.EnumerateArray().Where(p => p.TryGetProperty("text", out _))
                .Select(p => p.GetProperty("text").GetString()));
            if (string.IsNullOrWhiteSpace(answer)) return new HttpResponseMessage(HttpStatusCode.BadGateway);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { message = new { content = answer } })
            };
        }
        // The caller also uses short, linked deadlines for chat and classification.
        // Return a timeout result for either deadline so cancellation does not escape
        // through HttpClient as a debugger-visible unhandled exception.
        catch (OperationCanceledException)
        {
            return new HttpResponseMessage(HttpStatusCode.GatewayTimeout);
        }
        catch (Exception ex) when (!token.IsCancellationRequested && ex is HttpRequestException or JsonException or InvalidOperationException)
        {
            return new HttpResponseMessage(HttpStatusCode.BadGateway);
        }
    }

    private static string Redact(string text)
    {
        text = Regex.Replace(text, @"(?<!\w)[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}(?!\w)", "[email]", RegexOptions.CultureInvariant);
        text = Regex.Replace(text, @"(?<!\d)(?:\+?\d[\d\s().-]{7,}\d)(?!\d)", "[phone or number]", RegexOptions.CultureInvariant);
        return text;
    }
}
