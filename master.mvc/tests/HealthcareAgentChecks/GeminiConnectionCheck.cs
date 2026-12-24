using System.Net.Http.Json;
using System.Text.Json;
using CarePlus.Mvc.Services;
using Microsoft.Extensions.Configuration;

internal static class GeminiConnectionCheck
{
    public static async Task RunAsync()
    {
        var configuration = new ConfigurationBuilder()
            .AddUserSecrets("CarePlus-Mvc-Academic-Smtp")
            .AddInMemoryCollection(new Dictionary<string, string?> { ["AI:Provider"] = "Gemini" })
            .Build();
        if (string.IsNullOrWhiteSpace(configuration["Gemini:ApiKey"]))
            throw new Exception("Gemini User Secret is unavailable.");
        using var handler = new GeminiBridgeHandler(configuration) { InnerHandler = new HttpClientHandler() };
        using var client = new HttpClient(handler) { BaseAddress = new Uri("http://localhost:11434/") };
        using var response = await client.PostAsJsonAsync("api/chat", new
        {
            model = "ignored-by-bridge", stream = false,
            messages = new[] { new { role = "system", content = "Reply with OK only." },
                new { role = "user", content = "Synthetic connection test. Reply OK." } },
            options = new { temperature = 0, num_predict = 64 }
        });
        if (!response.IsSuccessStatusCode) throw new Exception("Gemini bridge failed with HTTP " + (int)response.StatusCode);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        var answer = json.GetProperty("message").GetProperty("content").GetString();
        if (string.IsNullOrWhiteSpace(answer)) throw new Exception("Gemini bridge returned no answer.");
        using var structured = await client.PostAsJsonAsync("api/chat", new
        {
            model = "ignored-by-bridge", stream = false, format = "json",
            messages = new[] { new { role = "system", content = "Reply only with JSON containing answer set to OK." },
                new { role = "user", content = "Synthetic structured output test." } },
            options = new { temperature = 0, num_predict = 64 }
        });
        if (!structured.IsSuccessStatusCode) throw new Exception("Gemini JSON bridge failed with HTTP " + (int)structured.StatusCode);
        var structuredEnvelope = await structured.Content.ReadFromJsonAsync<JsonElement>();
        using var parsed = JsonDocument.Parse(structuredEnvelope.GetProperty("message").GetProperty("content").GetString() ?? "");
        if (parsed.RootElement.ValueKind != JsonValueKind.Object || !parsed.RootElement.TryGetProperty("answer", out _))
            throw new Exception("Gemini structured response was invalid.");
        var localConfiguration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            { ["AI:Provider"] = "Ollama" }).Build();
        using var localHandler = new GeminiBridgeHandler(localConfiguration) { InnerHandler = new HttpClientHandler() };
        using var localClient = new HttpClient(localHandler) { BaseAddress = new Uri("http://localhost:11434/") };
        using var local = await localClient.PostAsJsonAsync("api/chat", new
        {
            model = "medgemma1.5:4b", stream = false,
            messages = new[] { new { role = "user", content = "Reply OK." } },
            options = new { temperature = 0, num_predict = 32 }
        });
        if (!local.IsSuccessStatusCode) throw new Exception("Ollama provider switch failed with HTTP " + (int)local.StatusCode);
        Console.WriteLine("PASS: Gemini text, Gemini JSON and Ollama provider switch. No credentials or response text were printed.");
    }
}
