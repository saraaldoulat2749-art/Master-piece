using System.ComponentModel.DataAnnotations;

namespace CarePlus.Mvc.DTOs;

public sealed record AIChatRequest(
    [param: Required, StringLength(4000)] string Message,
    int? ConversationId = null,
    [param: StringLength(100)] string? ClientConversationKey = null);
public sealed record AIChatResponse(string Category, string Message, bool Refused = false, string? Clarification = null, object? Action = null);
