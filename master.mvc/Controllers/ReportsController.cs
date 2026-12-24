using System.Security.Claims;
using System.Runtime.CompilerServices;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CarePlus.Mvc.Controllers;

[Area("Admin")]
[Authorize(Roles = "admin")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ReportsController(UserActivityReportService reports, UserActivityPdfService pdf,
    WorkflowAccessService access, CarePlusDbContext db) : Controller
{
    private int Actor => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    [HttpGet]
    public IActionResult Index() => Redirect(
        Url.RouteUrl("areas", new { area="Admin", controller="Revenue", action="Index" }) + "#user-activity-reports");

    [HttpGet("/api/admin/user-reports/{category}")]
    public async Task<IActionResult> List(string category,string? search,string? status,int page=1,int size=20,CancellationToken ct=default)
    {
        try { return Ok(await reports.ListAsync(category,search,status,page,size,ct)); }
        catch (ArgumentException e) { return BadRequest(new {error=e.Message}); }
    }

    [HttpGet("/api/admin/user-reports/{category}/{id:int}")]
    public async Task<IActionResult> Detail(string category,int id,string? period,string? from,string? to,string? lang,CancellationToken ct)
    {
        try {
            var range = Range(period,from,to);
            var report = await reports.BuildAsync(category,id,range,lang=="ar",ct);
            if (report is null) return NotFound();
            access.Audit(Actor,"User report viewed","User",id);
            await db.SaveChangesAsync(ct);
            return Ok(report);
        } catch (ArgumentException e) { return BadRequest(new {error=e.Message}); }
    }

    [HttpGet("/api/admin/user-reports/{category}/pdf")]
    public async Task<IActionResult> Pdf(string category,int? id,string? search,string? status,string? period,string? from,string? to,
        string? lang,bool preview=false,CancellationToken ct=default)
    {
        try {
            var range = Range(period,from,to); var ar = lang=="ar";
            var accounts = id.HasValue ? null : await reports.AllAsync(category,search,status,ct);
            if (id.HasValue) {
                var single = await reports.BuildAsync(category,id.Value,range,ar,ct);
                if (single is null) return NotFound();
                var data = await pdf.CreateAsync(One(single),category,range.Label,ar,ct);
                access.Audit(Actor,preview?"User report PDF preview":"User report PDF downloaded","User",id.Value);
                await db.SaveChangesAsync(ct);
                return PdfResult(data,$"nabda-{category.ToLowerInvariant()}-{id.Value}.pdf",preview);
            }
            async IAsyncEnumerable<UserActivityReport> Combined([EnumeratorCancellation] CancellationToken token=default) {
                foreach (var account in accounts!) {
                    var report = await reports.BuildAsync(category,account.Id,range,ar,token);
                    if (report is not null) yield return report;
                }
            }
            var bytes = await pdf.CreateAsync(Combined(ct),category,range.Label,ar,ct);
            access.Audit(Actor,preview?"Category report PDF preview":"Category report PDF downloaded","ReportCategory",
                UserActivityReportService.Role(category) switch {"Doctor"=>1,"Nurse"=>2,"Pharmacy"=>3,_=>4});
            await db.SaveChangesAsync(ct);
            return PdfResult(bytes,$"nabda-{category.ToLowerInvariant()}.pdf",preview);
        } catch (ArgumentException e) { return BadRequest(new {error=e.Message}); }
    }
    private static async IAsyncEnumerable<UserActivityReport> One(UserActivityReport report) {
        yield return report; await Task.CompletedTask;
    }
    private FileContentResult PdfResult(byte[] bytes,string name,bool preview) {
        if (preview) { Response.Headers.ContentDisposition = $"inline; filename=\"{name}\""; return File(bytes,"application/pdf"); }
        return File(bytes,"application/pdf",name);
    }
    private static ReportPeriod Range(string? period,string? from,string? to) {
        DateOnly? Parse(string? s) => string.IsNullOrEmpty(s) ? null :
            DateOnly.TryParseExact(s,"yyyy-MM-dd",out var value) ? value : throw new ArgumentException("Invalid date.");
        return ReportPeriod.Create(period,Parse(from),Parse(to));
    }
}
