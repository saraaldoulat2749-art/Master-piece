using System.Security.Claims;
using System.Text.Json;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Authorize]
[Route("api/care-requests")]
public sealed class CareRequestsController(WorkflowRecordsService records,CareRequestsService care) : Controller
{
    private int Actor=>int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    [HttpGet("available-nurses")]
    public async Task<IActionResult> Available(string date,string time,decimal duration,string service,CancellationToken token)
    {
        var now=TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman"));
        if(!DateTime.TryParseExact(date+"T"+time,"yyyy-MM-ddTHH:mm",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out var start)||start<=now)
            return BadRequest(new {ok=false,error="اختر تاريخاً ووقتاً قادمين. Please choose a future date and time."});
        try {return Ok(await care.AvailableAsync(date,time,duration,service,token));}
        catch(ArgumentException error){return BadRequest(new {ok=false,error=error.Message});}
    }
    [AllowAnonymous, HttpGet("/elederly/{**page}")]
    public IActionResult Page(string? page)=>LegacyViews.Render(this,"CareRequests",page);
    [Authorize(Roles="user"), HttpPost]
    public async Task<IActionResult> Create([FromBody] JsonElement data,CancellationToken token)=>Ok(new {ok=true,record=await records.ChangeAsync(Actor,false,"careRequests",null,data,token)});
    [HttpPatch("{id:int}")]
    public async Task<IActionResult> Update(int id,[FromBody] JsonElement data,CancellationToken token)=>Ok(new {ok=true,record=await records.ChangeAsync(Actor,User.IsInRole("admin"),"careRequests",id.ToString(),data,token)});
    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id,CancellationToken token)=>Ok(new {ok=true,record=await records.FindAsync(Actor,User.IsInRole("admin"),"careRequests",id.ToString(),token)});
}
