using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using System.Security.Claims;

namespace CarePlus.Mvc.Controllers;

[ApiController, Route("api/ai")]
public sealed class AIController(AIService service, AIActionExecutor actions) : ControllerBase
{
    [HttpPost("chat")]
    public async Task<ActionResult<AIChatResponse>> Chat([FromBody] AIChatRequest request, CancellationToken cancellationToken)
    {
        int? userId = int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var value) ? value : null;
        return Ok(await service.ChatAsync(request, userId, cancellationToken));
    }

    [Authorize, HttpPost("action")]
    public async Task<ActionResult<AIActionResult>> Action([FromBody] AIActionRequest request, CancellationToken cancellationToken)
    {
        if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirst("userId")?.Value, out var userId)) return Unauthorized();
        return Ok(await actions.ExecuteAsync(userId, User.IsInRole("admin"), request, cancellationToken));
    }
}
