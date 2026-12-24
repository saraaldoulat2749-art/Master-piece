using CarePlus.Mvc.Services;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Data.SqlClient;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Route("api/user")]
public sealed class UserCycleController(WorkflowRecordsService workflows, AccountStateService state, CarePlusDbContext db, UserDataService reads, StoreService store, NabdaNotificationService notifications) : ControllerBase
{
    private int UserId => int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : 0;

    [HttpGet("bootstrap")]
    public async Task<IActionResult> Bootstrap(CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        try
        {
            return Ok(await reads.BootstrapAsync(UserId, token, User.IsInRole("admin")));
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            // The browser left the page or cancelled this read. There is no response to send.
            return new EmptyResult();
        }
        catch (SqlException error) when (SqlReadCancellation.IsCancellation(error))
        {
            // SqlClient may surface a request-aborted query as SqlException instead
            // of OperationCanceledException. Treat only that confirmed abort as normal.
            return new EmptyResult();
        }
    }

    [HttpGet("state")]
    public async Task<IActionResult> State(CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        try
        {
            var values = new Dictionary<string, string>();
            foreach (var key in HttpContext.Session.Keys.Where(key => key.StartsWith("ui:")))
                values[key[3..]] = HttpContext.Session.GetString(key)!;
            if (UserId > 0)
            {
                var saved = await state.GetAsync(UserId, token);
                foreach (var property in saved) values[property.Key] = property.Value;
            }
            return Ok(values);
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            // A navigation or reload may disconnect this read before SQL returns.
            return new EmptyResult();
        }
        catch (SqlException error) when (SqlReadCancellation.IsCancellation(error))
        {
            return new EmptyResult();
        }
    }

    [HttpPost("state")]
    [Consumes("application/json")]
    public async Task<IActionResult> SaveState(StateRequest request, CancellationToken token)
    {
        if (!AccountStateService.Allowed(request.Key))
            return BadRequest(new { ok = false, error = "This state cannot be saved." });
        if (token.IsCancellationRequested) return new EmptyResult();
        if (UserId > 0)
        {
            // A navigation can disconnect the browser after the write was accepted.
            // Finish the idempotent save within a server-side time limit.
            using var saveTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            try { await state.SaveAsync(UserId, request, saveTimeout.Token); }
            catch (OperationCanceledException) when (saveTimeout.IsCancellationRequested)
            {
                return token.IsCancellationRequested ? new EmptyResult() : StatusCode(StatusCodes.Status503ServiceUnavailable,
                    new { ok = false, error = "The state could not be saved in time. Please retry." });
            }
        }
        if (token.IsCancellationRequested) return new EmptyResult();
        if (request.Value is null) HttpContext.Session.Remove("ui:" + request.Key);
        else HttpContext.Session.SetString("ui:" + request.Key, request.Value);
        return Ok(new { ok = true });
    }

    [Authorize(Roles = "user")]
    [HttpPost("records/{collection}")]
    [Consumes("application/json")]
    public async Task<IActionResult> Create(string collection, [FromBody] JsonElement data, CancellationToken token)
        => await Change("create", collection, null, data, token);

    [Authorize]
    [HttpPatch("records/{collection}/{id}")]
    [Consumes("application/json")]
    public async Task<IActionResult> Update(string collection, string id, [FromBody] JsonElement data, CancellationToken token)
    {
        try { return await Change("update", collection, id, data, token); }
        catch (ArgumentException error) { return BadRequest(new { ok = false, error = error.Message }); }
    }

    [Authorize]
    [HttpPatch("profile")]
    public async Task<IActionResult> Profile(ProfileRequest request, CancellationToken token)
        => Ok(new { ok = true, record = await state.UpdateProfileAsync(UserId, request, token) });

    [Authorize]
    [HttpPost("notifications/{id:int}/open")]
    public async Task<IActionResult> OpenNotification(int id, CancellationToken token, [FromQuery] int? recordId = null)
    {
        var destination = await notifications.OpenAsync(UserId, id, token, recordId);
        if (destination is null)
            return Ok(new { available = false, choices = recordId.HasValue
                ? [] : await notifications.LegacyCandidatesAsync(UserId, id, token) });
        var values = NotificationRoutes.Values(destination);
        var href = Url.Action(destination.Action, destination.Controller, values);
        return Ok(new { available = href is not null, href });
    }

    [Authorize]
    [HttpPatch("notifications/read-all")]
    public async Task<IActionResult> MarkAllNotificationsRead(CancellationToken token)
    {
        var count = await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.Notification SET IsRead=1 WHERE UserID={UserId} AND IsRead=0", token);
        return Ok(new { ok = true, updated = count });
    }

    [Authorize]
    [HttpDelete("notifications/{id:int}")]
    public async Task<IActionResult> DeleteNotification(int id, CancellationToken token)
    {
        var count = await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM dbo.Notification WHERE NotificationID={id} AND UserID={UserId}", token);
        return count == 0 ? NotFound(new { ok = false, error = "Notification not found." }) : Ok(new { ok = true, id });
    }

    private async Task<IActionResult> Change(string action, string collection, string? id, JsonElement data, CancellationToken token)
    {
        if (action == "update" && collection == "users")
        {
            if (id != UserId.ToString()) return Forbid();
            var request = data.Deserialize<ProfileRequest>(new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            if (request is null || !TryValidateModel(request)) return ValidationProblem(ModelState);
            return Ok(new { ok = true, record = await state.UpdateProfileAsync(UserId, request, token) });
        }
        if (action == "update" && collection == "notifications")
        {
            if (!int.TryParse(id, out var notificationId)) return BadRequest(new { ok = false, error = "Invalid notification." });
            var count = await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.Notification SET IsRead=1 WHERE NotificationID={notificationId} AND UserID={UserId}", token);
            if (count == 0) return NotFound(new { ok = false, error = "Notification not found." });
            return Ok(new { ok = true, record = new { id, readAt = DateTime.UtcNow } });
        }
        if (collection == "orders" && action == "create" && data.TryGetProperty("source", out var source) && source.GetString() == "store-checkout")
            return Ok(new {ok = true, record = StoreService.OrderRecord(await store.CheckoutAsync(UserId, StoreRequestAdapter.Checkout(data), token))});
        if (collection == "orders" && action == "update" && id?.StartsWith("s-", StringComparison.Ordinal) == true)
        {
            if (!int.TryParse(id[2..], out var orderId) || !data.TryGetProperty("status", out var status) || status.ValueKind != JsonValueKind.String)
                return BadRequest(new {ok = false, error = "Choose a valid store order status."});
            return Ok(new {ok = true, record = StoreService.OrderRecord(await store.ChangeStatusAsync(UserId, User.IsInRole("admin"), orderId, status.GetString()!, token))});
        }
        return Ok(new {ok=true,record=await workflows.ChangeAsync(UserId,User.IsInRole("admin"),collection,id,data,token)});
    }


}
