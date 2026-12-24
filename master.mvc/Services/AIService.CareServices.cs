using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;
using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Services;

public sealed partial class AIService
{
    private static bool IsCareServicesQuestion(string message)
    {
        var text = AIScopeValidator.Normalize(message);
        if (Regex.IsMatch(text, @"(?:احجز|حجز|الغي|الغاء|cancel|book)", RegexOptions.IgnoreCase)) return false;
        return Regex.IsMatch(text, @"(?:خدمات|خدمه).{0,35}(?:الرعايه|رعايه)|(?:الرعايه|رعايه).{0,35}(?:خدمات|خدمه)|\bcare services?\b", RegexOptions.IgnoreCase);
    }

    private bool IsCareServicesFollowup(string message, int? userId)
    {
        if (userId is not int id || memory is null || currentConversationKey.Value is not string key) return false;
        var text = AIScopeValidator.Normalize(message);
        if (!Regex.IsMatch(text, @"(?:شو|ايش|ما هي|what|which).{0,20}(?:الخدمات|خدمات|services).{0,30}(?:بتقدموها|تقدموها|offer|provide)", RegexOptions.IgnoreCase))
            return false;
        var previous = memory.Read(id, key).LastOrDefault(turn => turn.Role == "user");
        return previous is not null && IsCareServicesQuestion(previous.Content);
    }

    private async Task<AIChatResponse> CareServicesReplyAsync(bool arabic, CancellationToken token)
    {
        // Only these two services have a patient booking flow. Other catalog
        // rows describe internal nursing capabilities and cannot be booked here.
        var services = await db.Set<CareService>().AsNoTracking()
            .Where(service => service.IsActive && (service.ServiceName == "Home Nursing Visit" || service.ServiceName == "Companion Care Visit"))
            .OrderBy(service => service.CareServiceID)
            .Select(service => new { id = service.CareServiceID, name = service.ServiceName, description = service.Description })
            .ToListAsync(token);
        var records = services.GroupBy(service => service.name, StringComparer.OrdinalIgnoreCase).Select(group => group.First()).Select(service => new
        {
            service.id,
            name = arabic ? service.name switch
            {
                "Home Nursing Visit" => "زيارة تمريضية منزلية",
                "Companion Care Visit" => "مرافقة المريض في المستشفى",
                _ => service.name
            } : service.name,
            description = arabic ? service.name switch
            {
                "Home Nursing Visit" => "رعاية تمريضية في المنزل.",
                "Companion Care Visit" => "مرافقة ودعم المريض أثناء وجوده في المستشفى.",
                _ => service.description
            } : service.description,
            serviceKey = service.name
        }).ToArray();
        var answer = records.Length == 0
            ? (arabic ? "لا توجد خدمات رعاية متاحة حالياً." : "No care services are currently available.")
            : (arabic ? "خدمات الرعاية المتاحة حالياً:\n" : "Available care services:\n")
                + string.Join("\n", records.Select(service => "• " + service.name));
        return new("CarePlusAction", answer, false, null, new { type = "CareServices", records });
    }
}
