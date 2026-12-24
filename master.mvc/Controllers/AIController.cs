using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;
using System.Security.Claims;
using System.Text.Json;

namespace CarePlus.Mvc.Controllers;

[ApiController, Route("api/ai"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AIController(AIService service, AIActionExecutor actions, AIPaidUsageService paidUsage,
    AIHistoryService history, AIConversationMemory memory, AIMedicationReferenceService medication,
    PharmacySearchService pharmacySearch) : ControllerBase
{
    private string? WorkspaceRole => User.IsInRole("user") ? "patient" : User.IsInRole("doctor") ? "doctor" :
        User.IsInRole("nurse") ? "nurse" : User.IsInRole("pharmacy") ? "pharmacy" : User.IsInRole("admin") ? "admin" : null;
    private bool Professional => WorkspaceRole is "doctor" or "nurse" or "pharmacy" or "admin";
    [Authorize(Roles = "user"), EnableRateLimiting("ai-widget-chat"), HttpPost("pharmacy-search")]
    public async Task<IActionResult> PharmacySearch([FromBody] AIPharmacySearchRequest request, CancellationToken token)
    {
        if ((request.Latitude.HasValue || request.Longitude.HasValue) && !request.LocationConsent) return BadRequest();
        if ((request.Latitude.HasValue || request.Longitude.HasValue) &&
            !PharmacyLocationPolicy.ValidBrowserFix(request.Latitude, request.Longitude,
                request.LocationTimestamp, request.AccuracyMeters, DateTimeOffset.UtcNow))
            return BadRequest(new { error = "A fresh, accurate location is required." });
        if (request.RadiusKm is double radius && (!double.IsFinite(radius) || radius is < 1 or > 50)) return BadRequest();
        try { return Ok(await pharmacySearch.SearchAsync(new PharmacySearchRequest
            { Medicines = request.Medicine, Area = request.Area, Latitude = request.Latitude, Longitude = request.Longitude,
                Sort = request.Sort, RadiusKm = request.RadiusKm }, token)); }
        catch (ArgumentException) { return BadRequest(new { error = "Invalid search or location." }); }
    }
    [AllowAnonymous, EnableRateLimiting("account-recovery"), HttpPost("safety")]
    public IActionResult Safety([FromBody] AISafetyRequest request)
    {
        var reply = AIMedicalSafety.EmergencyReply(request.Message, request.Language == "ar");
        return Ok(new { emergency = reply is not null, message = reply });
    }
    [Authorize(Roles = "user"), HttpPost("chat")]
    public async Task<ActionResult<AIChatResponse>> Chat([FromBody] AIChatRequest request, CancellationToken cancellationToken)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        if (!Guid.TryParse(request.RequestId, out var parsedRequestId)) return BadRequest(new { error = "A valid request identifier is required." });
        if (AIMedicalSafety.EmergencyReply(request.Message, request.Language == "ar" || request.Language is null && request.Message.Any(c => c >= '\u0600' && c <= '\u06ff')) is string emergency)
            return Ok(new AIChatResponse("Medical", emergency));
        var reservation = await paidUsage.ReserveAsync(userId, "chat:" + parsedRequestId.ToString("D"), cancellationToken);
        if (!reservation.Allowed)
        {
            if (reservation.IsInProgress) return Conflict(new { error = reservation.Error, code = "request_in_progress" });
            var snapshot = await paidUsage.GetSnapshotAsync(userId, cancellationToken);
            return StatusCode(StatusCodes.Status402PaymentRequired, new { error = reservation.Error, code = "ai_limit_reached", usage = snapshot });
        }
        if (reservation.IsDuplicate && reservation.CachedResponse is null)
            return Conflict(new { error = "This request was already completed and cannot be replayed." });
        if (reservation.CachedResponse is not null)
        {
            var cachedSnapshot = await paidUsage.GetSnapshotAsync(userId, cancellationToken);
            return Ok(reservation.CachedResponse with { FreeRemaining = cachedSnapshot.FreeRemaining, HasPaidAccess = cachedSnapshot.HasPaidAccess });
        }

        try
        {
            var response = await service.ChatAsync(request, userId, cancellationToken, responseLanguage: request.Language);
            await paidUsage.CompleteAsync(reservation.Request!, response, cancellationToken, cacheResponse: false);
            if (response.Failed) return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error = response.Message, code = "ai_unavailable" });
            var snapshot = await paidUsage.GetSnapshotAsync(userId, cancellationToken);
            return Ok(response with { FreeRemaining = snapshot.FreeRemaining, HasPaidAccess = snapshot.HasPaidAccess });
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            await paidUsage.FailAsync(reservation.Request!);
            return new EmptyResult();
        }
        catch
        {
            await paidUsage.FailAsync(reservation.Request!);
            throw;
        }
    }

    [Authorize(Roles = "user,doctor,nurse,pharmacy,admin"), EnableRateLimiting("ai-widget-chat"), HttpPost("widget-chat")]
    public async Task<ActionResult<AIChatResponse>> WidgetChat([FromBody] AIWidgetChatRequest request, CancellationToken cancellationToken)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        if (!Guid.TryParse(request.RequestId, out var parsedRequestId)) return BadRequest(new { error = "A valid request identifier is required." });
        if (request.ConversationKey is not null && !Guid.TryParse(request.ConversationKey, out _))
            return BadRequest(new { error = "Invalid conversation identifier." });
        var key = request.ConversationKey ?? "widget";
        if (request.SavedConversationId is int savedId)
        {
            var saved = await history.ReadAsync(userId, savedId, cancellationToken);
            if (saved is null) return NotFound();
            memory.RestoreIfEmpty(userId, key, saved);
        }
        var emergency = AIMedicalSafety.EmergencyReply(request.Message, request.Language == "ar");
        if (emergency is not null)
            return Ok(new AIChatResponse("Medical", emergency));
        if (!request.Consent) return BadRequest(new { error = "Consent is required before processing chat messages." });
        // Professional access is role-authorized and does not consume patient AI credits.
        if (Professional)
        {
            var response = await service.ChatAsync(new AIChatRequest(request.Message.Trim(), ClientConversationKey: key, RequestId: request.RequestId),
                userId, cancellationToken, true, request.Language, WorkspaceRole);
            if (!response.Failed)
            {
                memory.Add(userId, key, request.Message, response.Message);
                if (request.SavedConversationId is int professionalConversation)
                    await history.SaveTurnAsync(userId, professionalConversation, request.Message, response.Message, cancellationToken);
            }
            return Ok(response);
        }
        // Check current access before any workflow or reservation. Expired access must
        // produce a payment-required response even if the reservation store is unavailable.
        var access = await paidUsage.GetSnapshotAsync(userId, cancellationToken);
        if (!access.HasPaidAccess && access.FreeRemaining <= 0)
            return StatusCode(StatusCodes.Status402PaymentRequired, new { code = "ai_limit_reached", usage = access });

        // A prepared workflow can continue without consuming another attempt while access is active.
        if (service.HasPendingConfirmation(userId, request.ConversationKey, request.Message)
            || service.HasWorkflowSelection(userId, request.ConversationKey, request.Message))
        {
            var confirmed = await service.ChatAsync(new AIChatRequest(request.Message.Trim(), ClientConversationKey: key), userId, cancellationToken, true, request.Language);
            if (request.SavedConversationId is int confirmedId)
                await history.SaveTurnAsync(userId, confirmedId, request.Message, confirmed.Message, cancellationToken);
            var current = await paidUsage.GetSnapshotAsync(userId, cancellationToken);
            return Ok(confirmed with { FreeRemaining = current.FreeRemaining, HasPaidAccess = current.HasPaidAccess });
        }
        var reservation = await paidUsage.ReserveAsync(userId, "widget-chat:" + parsedRequestId.ToString("D"), cancellationToken);
        if (!reservation.Allowed)
        {
            if (reservation.IsInProgress) return Conflict(new { error = reservation.Error, code = "request_in_progress" });
            return StatusCode(StatusCodes.Status402PaymentRequired, new { error = reservation.Error, code = "ai_limit_reached", usage = await paidUsage.GetSnapshotAsync(userId, cancellationToken) });
        }
        if (reservation.IsDuplicate) return Conflict(new { error = "This message was already handled. Send it again to continue.", code = "duplicate_request" });

        try
        {
            var chatRequest = new AIChatRequest(request.Message.Trim(), ClientConversationKey: key, RequestId: request.RequestId);
            var response = await service.ChatAsync(chatRequest, userId, cancellationToken, widgetMode: true, responseLanguage: request.Language, authenticatedRole: "patient");
            if (!response.Failed)
            {
                memory.Add(userId, key, request.Message, response.Message);
                if (request.SavedConversationId is int conversationId)
                    await history.SaveTurnAsync(userId, conversationId, request.Message, response.Message, cancellationToken);
            }
            await paidUsage.CompleteAsync(reservation.Request!, response, cancellationToken, cacheResponse: false);
            if (response.Failed) return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error = response.Message, code = "ai_unavailable" });
            var snapshot = await paidUsage.GetSnapshotAsync(userId, cancellationToken);
            return Ok(response with { FreeRemaining = snapshot.FreeRemaining, HasPaidAccess = snapshot.HasPaidAccess, FeedbackAvailable = true });
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            await paidUsage.FailAsync(reservation.Request!);
            return new EmptyResult();
        }
        catch
        {
            await paidUsage.FailAsync(reservation.Request!);
            throw;
        }
    }

    [Authorize(Roles = "user,doctor,nurse,pharmacy,admin"), EnableRateLimiting("ai-widget-chat"), HttpPost("widget-medicine-image"),
     Consumes("multipart/form-data"), RequestSizeLimit(5_500_000)]
    public async Task<ActionResult<AIChatResponse>> WidgetMedicineImage([FromForm] AIWidgetMedicineImageRequest request, CancellationToken cancellationToken)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        if (!Guid.TryParse(request.RequestId, out var parsedRequestId)) return BadRequest(new { error = "A valid request identifier is required." });
        if (request.ConversationKey is not null && !Guid.TryParse(request.ConversationKey, out _))
            return BadRequest(new { error = "A valid conversation identifier is required." });
        if (AIMedicalSafety.EmergencyReply(request.Question ?? "", request.Language == "ar") is string emergency)
            return Ok(new AIChatResponse("Medical", emergency));
        if (!request.Consent) return BadRequest(new { error = "Consent is required before processing a photo." });
        if (Professional && request.ImageKind == "store")
            return BadRequest(new { error = "Store image search is available in the patient workflow." });
        if (request.Image is null || request.Image.Length is <= 0 or > 5_000_000)
            return BadRequest(new { error = "Choose a photo smaller than 5 MB." });

        await using var buffer = new MemoryStream((int)request.Image.Length);
        await request.Image.CopyToAsync(buffer, cancellationToken);
        var imageBytes = buffer.ToArray();
        if (!IsSupportedMedicineImage(request.Image.ContentType, imageBytes))
            return BadRequest(new { error = "Use a valid JPG, PNG or WebP image." });

        // Keep this operation key within the existing AIUsageRequest.RequestKey limit (50 chars).
        var reservation = Professional ? null : await paidUsage.ReserveAsync(userId, "widget-image:" + parsedRequestId.ToString("D"), cancellationToken);
        if (reservation is { Allowed: false })
        {
            if (reservation.IsInProgress) return Conflict(new { error = reservation.Error, code = "request_in_progress" });
            return StatusCode(StatusCodes.Status402PaymentRequired, new { error = reservation.Error, code = "ai_limit_reached", usage = await paidUsage.GetSnapshotAsync(userId, cancellationToken) });
        }
        if (reservation?.IsDuplicate == true) return Conflict(new { error = "This image was already analyzed. Upload it again to start a new request.", code = "duplicate_request" });

        try
        {
            var response = request.ImageKind == "store"
                ? await service.AnalyzeStoreProductImageAsync(imageBytes, request.Language, request.ConversationKey, userId, cancellationToken)
                : await service.AnalyzeMedicineImageAsync(imageBytes, request.Question ?? string.Empty, request.Language, cancellationToken);
            // The image is read locally. External reference and pharmacy searches start
            // only after the user chooses one of the actions shown in the widget.
            var action = JsonSerializer.SerializeToElement(response.Action);
            if (request.ImageKind != "store" && !response.Failed && action.ValueKind == JsonValueKind.Object
                && action.TryGetProperty("name", out var nameValue) && nameValue.GetString() is { Length: >= 3 } name)
            {
                var strength = action.TryGetProperty("strength", out var strengthValue) ? strengthValue.GetString() : "";
                response = response with
                {
                    Message = request.Language == "ar"
                        ? "قرأت اسماً محتملاً من الصورة. تأكد من الاسم والتركيز على العبوة، ثم اختر البحث في الصيدليات أو معلومات الدواء."
                        : "I found a possible name in the photo. Check the name and strength on the package, then choose pharmacy search or medicine information.",
                    Action = new { type = "MedicationReference", name, strength }
                };
            }
            if (reservation is not null) await paidUsage.CompleteAsync(reservation.Request!, response, cancellationToken, cacheResponse: false);
            if (response.Failed) return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error = response.Message, code = "ai_unavailable" });
            if (Professional) return Ok(response);
            var snapshot = await paidUsage.GetSnapshotAsync(userId, cancellationToken);
            return Ok(response with { FreeRemaining = snapshot.FreeRemaining, HasPaidAccess = snapshot.HasPaidAccess, FeedbackAvailable = true });
        }
        catch
        {
            if (reservation is not null) await paidUsage.FailAsync(reservation.Request!);
            throw;
        }
    }

    [Authorize(Roles = "user,doctor,nurse,pharmacy,admin"), EnableRateLimiting("ai-widget-chat"), HttpPost("medication-labels")]
    public async Task<IActionResult> MedicationLabels([FromBody] AIMedicationSearchRequest request, CancellationToken token)
    {
        if (!request.Consent) return BadRequest(new { error = "Consent is required for the external label lookup." });
        try { return Ok(await medication.SearchAsync(request.Name, token)); }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or TaskCanceledException && !token.IsCancellationRequested)
        { return StatusCode(503, new { error = "The medication reference is unavailable." }); }
        catch (ArgumentException) { return BadRequest(new { error = "Enter the name shown on the package." }); }
    }
    [Authorize(Roles = "user,doctor,nurse,pharmacy,admin"), EnableRateLimiting("ai-widget-chat"), HttpGet("medication-labels/{id:guid}")]
    public async Task<IActionResult> MedicationLabel(Guid id, CancellationToken token)
    {
        try { return Ok(await medication.ReadAsync(id, token)); }
        catch (Exception ex) when (ex is HttpRequestException or System.Xml.XmlException or TaskCanceledException && !token.IsCancellationRequested)
        { return StatusCode(503, new { error = "The medication reference is unavailable." }); }
    }

    [Authorize(Roles = "user,doctor,nurse,pharmacy,admin"), HttpGet("usage")]
    public async Task<IActionResult> Usage(CancellationToken cancellationToken)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        if (Professional) return Ok(new { unlimited = true });
        return Ok(await paidUsage.GetSnapshotAsync(userId, cancellationToken));
    }

    [Authorize(Roles = "user,doctor,nurse,pharmacy,admin"), HttpGet("history"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> History(CancellationToken token)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        return Ok(await history.ListAsync(userId, token));
    }
    [Authorize(Roles = "user,doctor,nurse,pharmacy,admin"), HttpPost("history")]
    public async Task<IActionResult> CreateHistory([FromBody] AIHistoryConsent request, CancellationToken token)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        if (!request.Consent) return BadRequest(new { error = "Consent is required to save conversation history." });
        if (request.ConversationKey is not null && !Guid.TryParse(request.ConversationKey, out _)) return BadRequest();
        var turns = request.ConversationKey is null ? [] : memory.Read(userId, request.ConversationKey);
        return Ok(new { id = await history.CreateAsync(userId, turns, token) });
    }
    [Authorize(Roles = "user,doctor,nurse,pharmacy,admin"), HttpGet("history/{id:int}"), ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> ReadHistory(int id, CancellationToken token)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        var turns = await history.ReadAsync(userId, id, token);
        return turns is null ? NotFound() : Ok(turns);
    }
    [Authorize(Roles = "user,doctor,nurse,pharmacy,admin"), HttpDelete("history/{id:int}")]
    public async Task<IActionResult> DeleteHistory(int id, CancellationToken token)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        return await history.DeleteAsync(userId, id, token) ? NoContent() : NotFound();
    }
    [Authorize(Roles = "user"), HttpPost("feedback")]
    public async Task<IActionResult> Feedback([FromBody] AIFeedbackRequest request, CancellationToken token)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)) return Unauthorized();
        if (!Guid.TryParse(request.RequestId, out var id)) return BadRequest();
        return await history.RateAsync(userId, id, request.Helpful, token) ? NoContent() : NotFound();
    }

    [Authorize, HttpPost("action")]
    [EnableRateLimiting("ai-widget-chat")]
    public async Task<ActionResult<AIActionResult>> Action([FromBody] AIActionRequest request, CancellationToken cancellationToken)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirst("userId")?.Value, out var userId)) return Unauthorized();
        if (!Guid.TryParse(request.RequestId, out var parsedRequestId)) return BadRequest(new { error = "A valid request identifier is required." });
        // Preparing and consuming a confirmation does not invoke the model.
        // The executor validates the role, exact parameters and single-use token.
        var registry = HttpContext.RequestServices.GetRequiredService<AIActionRegistry>();
        if (registry.TryGet(request.Action, out var definition) && definition.RequiresConfirmation)
        {
            var confirmed = await actions.ExecuteAsync(userId, User.IsInRole("admin"), request, cancellationToken);
            return confirmed.Success || confirmed.RequiresConfirmation ? Ok(confirmed) : BadRequest(new { error = confirmed.Message });
        }
        if (Professional)
        {
            var professionalResult = await actions.ExecuteAsync(userId, User.IsInRole("admin"), request, cancellationToken);
            return professionalResult.Success ? Ok(professionalResult) : BadRequest(new { error = professionalResult.Message });
        }
        var reservation = await paidUsage.ReserveAsync(userId, "action:" + parsedRequestId.ToString("D"), cancellationToken);
        if (!reservation.Allowed)
        {
            if (reservation.IsInProgress) return Conflict(new { error = reservation.Error, code = "request_in_progress" });
            return StatusCode(StatusCodes.Status402PaymentRequired, new { error = reservation.Error, code = "ai_limit_reached", usage = await paidUsage.GetSnapshotAsync(userId, cancellationToken) });
        }
        if (reservation.IsDuplicate && reservation.CachedResponse is null) return Conflict(new { error = "This request was already completed and cannot be replayed." });
        if (reservation.CachedResponse?.Action is System.Text.Json.JsonElement cachedJson
            && cachedJson.Deserialize<AIActionResult>() is { } cachedAction) return Ok(cachedAction);
        if (reservation.CachedResponse is not null) return Conflict(new { error = "The request identifier belongs to a different AI operation." });
        try
        {
            var result = await actions.ExecuteAsync(userId, User.IsInRole("admin"), request, cancellationToken);
            var reply = new AIChatResponse("CarePlusAction", result.Message, !result.Success, Action: result,
                Failed: !result.Success && !result.RequiresConfirmation);
            await paidUsage.CompleteAsync(reservation.Request!, reply, cancellationToken, cacheResponse: false);
            if (reply.Failed) return BadRequest(new { error = result.Message, code = "ai_action_failed" });
            return Ok(result);
        }
        catch
        {
            await paidUsage.FailAsync(reservation.Request!);
            throw;
        }
    }

    private static bool IsSupportedMedicineImage(string contentType, byte[] bytes)
    {
        if (contentType.Equals("image/jpeg", StringComparison.OrdinalIgnoreCase))
            return bytes.AsSpan().StartsWith(new byte[] { 0xff, 0xd8, 0xff });
        if (contentType.Equals("image/png", StringComparison.OrdinalIgnoreCase))
            return bytes.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
        if (contentType.Equals("image/webp", StringComparison.OrdinalIgnoreCase))
            return bytes.Length >= 12 && bytes.AsSpan(0, 4).SequenceEqual("RIFF"u8) && bytes.AsSpan(8, 4).SequenceEqual("WEBP"u8);
        return false;
    }
}
