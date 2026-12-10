using System.Security.Claims;
using System.Text.Json;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Authorize]
[Route("api/appointments")]
public sealed class AppointmentsController(WorkflowRecordsService records,AppointmentsService appointments, Microsoft.Extensions.Options.IOptions<BookingOptions> bookingOptions) : Controller
{
    private int Actor=>int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    [AllowAnonymous,HttpGet("availability")]
    public async Task<IActionResult> Availability([FromQuery] int doctorId,[FromQuery] string date,CancellationToken token)=>Ok(new {ok=true,slots=await appointments.AvailableAsync(doctorId,date,token)});
    [HttpGet("deposit-settings")]
    public IActionResult DepositSettings()=>Ok(new {ok=true,depositPercent=Math.Clamp(bookingOptions.Value.DepositPercent,0m,100m)});
    [HttpGet("/Book/{**page}")]
    public IActionResult Page(string? page)=>LegacyViews.Render(this,"Appointments",page);
    [Authorize(Roles="user")]
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] JsonElement data,CancellationToken token)=>Ok(new {ok=true,record=await records.ChangeAsync(Actor,false,"appointments",null,data,token)});
    [HttpPatch("{id:int}")]
    public async Task<IActionResult> Update(int id,[FromBody] JsonElement data,CancellationToken token)=>Ok(new {ok=true,record=await records.ChangeAsync(Actor,User.IsInRole("admin"),"appointments",id.ToString(),data,token)});
    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id,CancellationToken token)=>Ok(new {ok=true,record=await records.FindAsync(Actor,User.IsInRole("admin"),"appointments",id.ToString(),token)});
}

internal static class LegacyViews
{
    public static IActionResult Render(Controller controller,string folder,string? page)
    {
        if(string.IsNullOrEmpty(page)) page="index.html";
        if(!page.EndsWith(".html",StringComparison.OrdinalIgnoreCase)||page.Contains("..")||page.Contains('\\')) return controller.NotFound();
        var environment=controller.HttpContext.RequestServices.GetRequiredService<IWebHostEnvironment>();
        var view="Views/"+folder+"/"+page[..^5]+".cshtml";
        return System.IO.File.Exists(Path.Combine(environment.ContentRootPath,view))?controller.View("~/"+view):controller.NotFound();
    }
}
