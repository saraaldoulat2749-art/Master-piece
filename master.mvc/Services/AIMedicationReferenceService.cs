using System.Net.Http.Json;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace CarePlus.Mvc.Services;

public sealed record MedicationLabel(string SetId, string Title);
public sealed record MedicationLabelDetails(string SetId, string Title, string[] Ingredients,
    string? Indications, string? AdverseReactions, string? Contraindications, string? Warnings,
    string? DosageAndAdministration, string Source);

// Only fixed NLM endpoints are contacted. No image, symptoms or account identifiers are sent.
public sealed class AIMedicationReferenceService(IHttpClientFactory clients)
{
    public async Task<MedicationLabel[]> SearchAsync(string name, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 150 || !Regex.IsMatch(name, @"^[\p{L}\p{N} .,%+/-]+$"))
            throw new ArgumentException("Enter the medicine name from the package.");
        var client = clients.CreateClient("dailymed");
        using var response = await client.GetAsync("spls.json?pagesize=12&drug_name=" + Uri.EscapeDataString(name.Trim()), token);
        if (response.StatusCode == HttpStatusCode.NotFound) return [];
        response.EnsureSuccessStatusCode();
        var result = await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken: token);
        if (!result.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Array) return [];
        return data.EnumerateArray().Select(row =>
        {
            var id = row.TryGetProperty("setid", out var value) ? value.GetString() : null;
            var title = row.TryGetProperty("title", out var label) ? label.GetString() : null;
            return Guid.TryParse(id, out var guid) && !string.IsNullOrWhiteSpace(title) ? new MedicationLabel(guid.ToString(), title) : null;
        }).OfType<MedicationLabel>().ToArray();
    }
    public async Task<MedicationLabelDetails> ReadAsync(Guid id, CancellationToken token)
    {
        var client = clients.CreateClient("dailymed");
        using var stream = await client.GetStreamAsync($"spls/{id:D}.xml", token);
        using var reader = XmlReader.Create(stream, new XmlReaderSettings
            { Async = true, DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = 8_000_000 });
        var doc = await XDocument.LoadAsync(reader, LoadOptions.None, token);
        XNamespace ns = "urn:hl7-org:v3";
        var sections = doc.Descendants(ns + "section").ToArray();
        string? Section(params string[] codes)
        {
            var section = sections.FirstOrDefault(s => codes.Contains((string?)s.Element(ns + "code")?.Attribute("code")));
            var narrative = section?.Element(ns + "text");
            var text = Regex.Replace(narrative is null ? "" : string.Join(" ", narrative.DescendantNodes().OfType<XText>().Select(t => t.Value)), @"\s+", " ").Trim();
            return text.Length == 0 ? null : text.Length <= 2500 ? text : text[..2500] + "…";
        }
        var ingredients = doc.Descendants(ns + "ingredient")
            .Where(i => (string?)i.Attribute("classCode") is "ACTIB" or "ACTIM" or "ACTIR").Select(i =>
        {
            var name = i.Element(ns + "ingredientSubstance")?.Element(ns + "name")?.Value;
            var quantity = i.Element(ns + "quantity");
            var numerator = quantity?.Element(ns + "numerator");
            var denominator = quantity?.Element(ns + "denominator");
            var strength = numerator is null ? "" : $"{(string?)numerator.Attribute("value")} {(string?)numerator.Attribute("unit")}"
                + (denominator is null ? "" : $" / {(string?)denominator.Attribute("value")} {(string?)denominator.Attribute("unit")}");
            return string.Join(" · ", new[] { name, strength }.Where(s => !string.IsNullOrWhiteSpace(s)));
        }).Where(s => s.Length > 0).Distinct().Take(20).ToArray();
        var title = doc.Root?.Element(ns + "title")?.Value.Trim() ?? "DailyMed label";
        return new(id.ToString(), title, ingredients, Section("34067-9"), Section("34084-4"),
            Section("34070-3"), Section("34071-1", "43685-7", "34066-1"), Section("34068-7"),
            $"https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid={id:D}");
    }
}
