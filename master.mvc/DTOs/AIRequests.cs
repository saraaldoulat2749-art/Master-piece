using System.ComponentModel.DataAnnotations;

namespace CarePlus.Mvc.DTOs;

public sealed record AIChatRequest(
    [param: Required, StringLength(4000)] string Message,
    int? ConversationId = null,
    [param: StringLength(100)] string? ClientConversationKey = null,
    [param: StringLength(36)] string? RequestId = null,
    [param: RegularExpression("^(en|ar)$")] string? Language = null);
public sealed record AIWidgetChatRequest(
    [param: Required, StringLength(800, MinimumLength = 1)] string Message,
    [param: Required, StringLength(36)] string RequestId,
    [param: Required, RegularExpression("^(en|ar)$")] string Language,
    [param: StringLength(36)] string? ConversationKey = null,
    int? SavedConversationId = null,
    bool Consent = false);
public sealed record AIWidgetMedicineImageRequest(
    [param: Required] Microsoft.AspNetCore.Http.IFormFile Image,
    [param: Required, StringLength(36)] string RequestId,
    [param: Required, RegularExpression("^(en|ar)$")] string Language,
    [param: StringLength(800)] string? Question = null,
    bool Consent = false,
    [param: RegularExpression("^(medicine|store)$")] string ImageKind = "medicine",
    [param: StringLength(36)] string? ConversationKey = null);
public sealed record AISafetyRequest([param: Required, StringLength(800, MinimumLength = 1)] string Message,
    [param: Required, RegularExpression("^(en|ar)$")] string Language);
public sealed record AIHistoryConsent(bool Consent, [param: StringLength(36)] string? ConversationKey = null);
public sealed record AIFeedbackRequest([param: Required, StringLength(36)] string RequestId, bool Helpful);
public sealed record AIMedicationSearchRequest([param: Required, StringLength(150, MinimumLength = 2)] string Name, bool Consent);
public sealed record AIChatResponse(string Category, string Message, bool Refused = false, string? Clarification = null, object? Action = null,
    bool Failed = false, int? FreeRemaining = null, bool? HasPaidAccess = null, bool FeedbackAvailable = false);
