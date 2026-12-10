using System.Security.Claims;
using System.Text.Json;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Authorize(Roles="nurse")]
[Route("api/nurses")]
public sealed class NurseController(ProviderService providers) : Controller
{
    private int Actor=>int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    [HttpGet("me/services")]
    public async Task<IActionResult> Services(CancellationToken token)=>Ok(await providers.NurseServicesAsync(Actor,token));
    [HttpPut("me/services")]
    public async Task<IActionResult> Services([FromBody]int[] ids,CancellationToken token){await providers.SaveNurseServicesAsync(Actor,ids,token);return Ok(new {ok=true});}
    [HttpGet("/Nurse/{**page}")]
    public IActionResult Page(string? page)=>LegacyViews.Render(this,"Nurse",page);
    [HttpPut("me/profile")]
    public async Task<IActionResult> Profile([FromBody] JsonElement request,CancellationToken token) {await providers.SaveProfileAsync(Actor,"nurse",request,token);return Ok(new {ok=true});}
    [HttpPut("me/schedule")]
    public async Task<IActionResult> Schedule([FromBody] List<ScheduleDayRequest> request,CancellationToken token) {await providers.SaveScheduleAsync(Actor,"nurse",request,token);return Ok(new {ok=true});}
}
