using System.Security.Claims;
using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Authorize(Roles="admin")]
[Route("api/admin")]
public sealed class AdminController(AdminReportingService reporting,CarePlusDbContext db,WorkflowAccessService access,AdminAccountsService accounts,UserDataService reads) : Controller
{
    private int Actor=>int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    [HttpPost("users")]
    public async Task<IActionResult> CreateUser([FromBody] JsonElement data,CancellationToken token) {var id=await accounts.SaveAsync(Actor,null,data,token);var result=await reads.BootstrapAsync(Actor,token,true);return Ok(new {ok=true,record=result["users"]!.AsArray().First(u=>u!["id"]!.ToString()==id.ToString())});}
    [HttpPut("users/{id:int}")]
    public async Task<IActionResult> SaveUser(int id,[FromBody] JsonElement data,CancellationToken token) {await accounts.SaveAsync(Actor,id,data,token);var result=await reads.BootstrapAsync(Actor,token,true);return Ok(new {ok=true,record=result["users"]!.AsArray().First(u=>u!["id"]!.ToString()==id.ToString())});}
    [HttpPost("users/password")]
    public async Task<IActionResult> Password([FromBody] JsonElement data,CancellationToken token) {await accounts.PasswordAsync(Actor,WorkflowInput.Text(data,"email"),WorkflowInput.Text(data,"password"),token);return Ok(new {ok=true});}
    [HttpDelete("users/{id:int}")]
    public async Task<IActionResult> ArchiveUser(int id,CancellationToken token) {if(id==Actor)return BadRequest(new {ok=false,error="You cannot archive your own account."});var row=await db.Users.FindAsync([id],token);if(row is null)return NotFound();row.IsActive=false;access.Audit(Actor,"Account archived","User",id);await db.SaveChangesAsync(token);return Ok(new {ok=true});}
    [HttpPost("pharmacies")]
    public async Task<IActionResult> CreatePharmacy([FromBody] JsonElement data,CancellationToken token) {
        var input=System.Text.Json.Nodes.JsonNode.Parse(data.GetRawText())!.AsObject();input["role"]="Pharmacy";
        var userId=await accounts.SaveAsync(Actor,null,JsonSerializer.SerializeToElement(input),token);
        var result=await reads.BootstrapAsync(Actor,token,true);var user=result["users"]!.AsArray().First(u=>u!["id"]!.ToString()==userId.ToString());
        return Ok(new {ok=true,record=result["pharmacies"]!.AsArray().First(p=>p!["id"]!.ToString()==user!["pharmacyId"]!.ToString())});
    }
    [HttpDelete("commission-rules")]
    public async Task<IActionResult> ClearRate([FromBody] JsonElement data,CancellationToken token) {
        var service=WorkflowInput.Text(data,"serviceType");if(service=="Doctor")service="Appointment";
        if(service is not ("Appointment" or "Care" or "Pharmacy" or "Store"))throw new ArgumentException("Choose a valid service.");
        var provider=WorkflowInput.Number(data,"providerUserId");if(provider<=0)throw new ArgumentException("Choose a provider.");
        await db.Set<CommissionRule>().Where(r=>r.ServiceType==service&&r.ProviderUserID==provider&&r.IsActive).ExecuteUpdateAsync(s=>s.SetProperty(r=>r.IsActive,false),token);
        access.Audit(Actor,"Commission override removed","User",provider);await db.SaveChangesAsync(token);return Ok(new {ok=true});
    }
    [HttpGet("/Admin/{**page}")]
    public IActionResult Page(string? page)=>LegacyViews.Render(this,"Admin",page);
    [HttpGet("dashboard")]
    public async Task<IActionResult> Dashboard(CancellationToken token)=>Ok(await reporting.DashboardAsync(token));
    [HttpGet("revenue")]
    public async Task<IActionResult> Revenue(CancellationToken token)=>Ok(await reporting.RevenueAsync(token));
    [HttpGet("commission-rules")]
    public async Task<IActionResult> Rules(CancellationToken token)=>Ok(new {ok=true,rules=await db.Set<CommissionRule>().AsNoTracking().Where(r=>r.IsActive).OrderByDescending(r=>r.EffectiveFrom).ToListAsync(token)});
    [HttpPost("commission-rules")]
    public async Task<IActionResult> Rate([FromBody] JsonElement data,CancellationToken token)=>Ok(new {ok=true,id=await reporting.SaveRateAsync(Actor,WorkflowInput.Text(data,"serviceType"),WorkflowInput.Number(data,"providerUserId") is >0 and var provider?provider:null,WorkflowInput.Amount(data,"rate"),token)});
    [HttpPatch("users/{id:int}")]
    public async Task<IActionResult> UserStatus(int id,[FromBody] JsonElement data,CancellationToken token)
    {
        if(id==Actor) return BadRequest(new {ok=false,error="You cannot disable your own administrative account."});
        var status=WorkflowInput.Text(data,"status");if(status is not ("Active" or "Inactive")) return BadRequest(new {ok=false,error="Choose Active or Inactive."});
        var user=await db.Users.SingleOrDefaultAsync(u=>u.UserId==id,token);if(user is null) return NotFound();user.IsActive=status=="Active";access.Audit(Actor,"Account "+status,"User",id);await db.SaveChangesAsync(token);return Ok(new {ok=true});
    }
}
