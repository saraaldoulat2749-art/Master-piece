using System.Security.Claims;
using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.RateLimiting;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Authorize]
[Route("api/professional-verification")]
public sealed class ProfessionalVerificationController(ProfessionalVerificationService applications,CarePlusDbContext db,IWebHostEnvironment environment) : Controller
{
    private int Actor=>int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    [AllowAnonymous, EnableRateLimiting("account-recovery"), HttpPost("onboarding/renew")]
    public async Task<IActionResult> Renew(OnboardingRenewRequest request, CancellationToken token)
    {
        var result = await applications.RenewOnboardingTokenAsync(request, token);
        return Ok(new { ok = true, onboardingToken = result.Token, applicationId = result.ApplicationId, role = result.Role });
    }
    [AllowAnonymous, HttpPost("{role:regex(^(doctor|nurse|pharmacy)$)}")]
    public async Task<IActionResult> Submit(string role,[FromBody] JsonElement data,CancellationToken token)
    {
        var onboarding = await applications.ResolveOnboardingTokenAsync(Request.Headers["X-Onboarding-Token"].FirstOrDefault(), token);
        if (User.Identity?.IsAuthenticated != true && onboarding?.Role != role) return Unauthorized(new {ok=false,error="Your onboarding session is missing or expired."});
        var actor = User.Identity?.IsAuthenticated == true ? Actor : onboarding?.UserId ?? 0;
        if (actor == 0) return Unauthorized(new { ok = false, error = "Your onboarding session is missing or expired." });
        return Ok(new {ok=true,applicationId=await applications.SubmitAsync(actor,role,data,WorkflowInput.Text(data,"draft")=="True" || WorkflowInput.Text(data,"draft")=="true",token)});
    }
    [Authorize(Roles="admin"),HttpPost("{id:int}/review")]
    public async Task<IActionResult> Review(int id,[FromBody] JsonElement data,CancellationToken token) {await applications.ReviewAsync(Actor,id,WorkflowInput.Text(data,"decision"),WorkflowInput.Text(data,"reason"),token);return Ok(new {ok=true});}

    [HttpPost("{role:regex(^(doctor|nurse|pharmacy)$)}/renewal")]
    public async Task<IActionResult> SubmitRenewal(string role, [FromBody] JsonElement data, CancellationToken token) =>
        Ok(new { ok = true, applicationId = await applications.SubmitRenewalAsync(Actor, role, data, token) });

    [AllowAnonymous, HttpPost("documents"),RequestSizeLimit(11*1024*1024)]
    public async Task<IActionResult> Upload(IFormFile file,[FromForm] string role,[FromForm] string documentType,CancellationToken token)
    {
        var grant = await applications.ResolveOnboardingTokenAsync(Request.Headers["X-Onboarding-Token"].FirstOrDefault(), token);
        if (User.Identity?.IsAuthenticated != true && grant?.Role != role) return Unauthorized(new {ok=false,error="Your onboarding session is missing or expired."});
        var onboarding = User.Identity?.IsAuthenticated == true ? (int?)Actor : grant?.UserId;
        if (onboarding is null) return Unauthorized(new { ok = false, error = "Your onboarding session is missing or expired." });
        if(file.Length is <=0 or >10*1024*1024 || documentType.Length is <1 or >100) return BadRequest(new {ok=false,error="Choose a document up to 10 MB."});
        await using var input=file.OpenReadStream();var header=new byte[8];var count=await input.ReadAsync(header,token);
        var type=count>=4 && header.AsSpan(0,4).SequenceEqual("%PDF"u8)?"application/pdf":count>=8 && header.AsSpan().SequenceEqual(new byte[]{137,80,78,71,13,10,26,10})?"image/png":count>=3 && header[0]==255&&header[1]==216&&header[2]==255?"image/jpeg":null;
        if(type is null) return BadRequest(new {ok=false,error="Choose a valid PDF, PNG or JPEG document."});
        var app = documentType == "renewedLicense"
            ? await applications.RenewalDraftAsync(onboarding.Value, role, token)
            : await applications.DraftAsync(onboarding.Value,role,token);
        var directory=Path.Combine(environment.ContentRootPath,"App_Data","Documents");Directory.CreateDirectory(directory);var name=Guid.NewGuid().ToString("N");var path=Path.Combine(directory,name);
        try {
            await using(var output=System.IO.File.Create(path)) {await output.WriteAsync(header.AsMemory(0,count),token);await input.CopyToAsync(output,token);}
            await System.IO.File.WriteAllTextAsync(path+".json", JsonSerializer.Serialize(new {name=Path.GetFileName(file.FileName),type}),token);
            var record=new Document {ApplicationID=app.ApplicationID,DocumentType=documentType,FileUrl=name,VerificationStatus="Pending",UploadedAt=DateTime.UtcNow};db.Add(record);await db.SaveChangesAsync(token);
            return Ok(new {ok=true,id=record.DocumentID.ToString(),name=Path.GetFileName(file.FileName),type,size=file.Length});
        } catch {System.IO.File.Delete(path);throw;}
    }
    [HttpGet("documents/{id:int}")]
    public async Task<IActionResult> Download(int id,CancellationToken token, bool download=false)
    {
        var row=await (from d in db.Set<Document>() join a in db.Set<ProfessionalApplication>() on d.ApplicationID equals a.ApplicationID where d.DocumentID==id && (a.UserID==Actor || User.IsInRole("admin")) select d).SingleOrDefaultAsync(token);
        if(row is null || !Guid.TryParseExact(row.FileUrl,"N",out _)) return NotFound();
        var path=Path.Combine(environment.ContentRootPath,"App_Data","Documents",row.FileUrl);
        if(!System.IO.File.Exists(path))return NotFound();
        var bytes=new byte[12];await using(var stream=System.IO.File.OpenRead(path)){await stream.ReadExactlyAsync(bytes.AsMemory(0,(int)Math.Min(bytes.Length,stream.Length)),token);}
        var type=bytes.AsSpan(0,4).SequenceEqual("%PDF"u8)?"application/pdf":bytes.AsSpan(0,4).SequenceEqual(new byte[]{137,80,78,71})?"image/png":bytes[0]==255&&bytes[1]==216?"image/jpeg":"application/octet-stream";
        var extension=type=="application/pdf"?".pdf":type=="image/png"?".png":type=="image/jpeg"?".jpg":".bin";
        var filename=row.DocumentType+extension;
        if(System.IO.File.Exists(path+".json")){var metadata=JsonDocument.Parse(await System.IO.File.ReadAllTextAsync(path+".json",token));filename=Path.GetFileName(metadata.RootElement.GetProperty("name").GetString())??filename;}
        else {
            var details=await db.UserProfiles.Where(p=>p.UserId==db.Set<ProfessionalApplication>().Where(a=>a.ApplicationID==row.ApplicationID).Select(a=>a.UserID).First()).Select(p=>p.Details).FirstOrDefaultAsync(token);
            if(details is not null){var metadata=System.Text.Json.Nodes.JsonNode.Parse(details);filename=Path.GetFileName(metadata?["professionalApplicationDetails"]?["documents"]?[row.DocumentType]?["name"]?.ToString())??filename;}
        }
        if(!Path.HasExtension(filename))filename+=extension;
        Response.Headers.CacheControl="private, no-store";Response.Headers["X-Content-Type-Options"]="nosniff";
        var disposition=new Microsoft.Net.Http.Headers.ContentDispositionHeaderValue(download?"attachment":"inline");disposition.SetHttpFileName(filename);Response.Headers.ContentDisposition=disposition.ToString();
        return PhysicalFile(path,type,enableRangeProcessing:true);
    }
    [AllowAnonymous, HttpDelete("documents/{id:int}")]
    public async Task<IActionResult> Delete(int id,CancellationToken token)
    {
        var owner = User.Identity?.IsAuthenticated == true ? (int?)Actor : (await applications.ResolveOnboardingTokenAsync(Request.Headers["X-Onboarding-Token"].FirstOrDefault(), token))?.UserId;
        if (owner is null) return Unauthorized(new { ok = false, error = "Your onboarding session is missing or expired." });
        var row=await (from d in db.Set<Document>() join a in db.Set<ProfessionalApplication>() on d.ApplicationID equals a.ApplicationID where d.DocumentID==id && a.UserID==owner && (a.Status=="Draft"||a.Status=="Additional Documents Required"||a.Status=="Rejected") select d).SingleOrDefaultAsync(token);
        if(row is null) return NotFound();db.Remove(row);await db.SaveChangesAsync(token);
        if(Guid.TryParseExact(row.FileUrl,"N",out _)) System.IO.File.Delete(Path.Combine(environment.ContentRootPath,"App_Data","Documents",row.FileUrl));return Ok(new {ok=true});
    }
}
