using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Authorize(Roles="doctor")]
[Route("api/doctors")]
public sealed class DoctorController(ProviderService providers,CarePlus.Mvc.Data.CarePlusDbContext db) : Controller
{
    private int Actor=>int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    [HttpGet("/Doctor/{**page}")]
    public IActionResult Page(string? page)=>LegacyViews.Render(this,"Doctor",page);
    [HttpPut("me/profile")]
    public async Task<IActionResult> Profile([FromBody] JsonElement request,CancellationToken token) {await providers.SaveProfileAsync(Actor,"doctor",request,token);return Ok(new {ok=true});}
    [HttpPut("me/schedule")]
    public async Task<IActionResult> Schedule([FromBody] JsonElement request,CancellationToken token) {
        await using var transaction=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,token);
        var days=request.ValueKind==JsonValueKind.Array?request:request.GetProperty("days");
        var schedule=days.Deserialize<List<ScheduleDayRequest>>(new JsonSerializerOptions(JsonSerializerDefaults.Web))??throw new ArgumentException("Choose working days.");
        await providers.SaveScheduleAsync(Actor,"doctor",schedule,token);
        if(request.ValueKind==JsonValueKind.Object&&request.TryGetProperty("holidays",out var holidays))await providers.SaveTimeOffAsync(Actor,holidays,token);
        await transaction.CommitAsync(token);return Ok(new {ok=true});
    }
}
