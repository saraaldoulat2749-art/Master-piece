using System.Security.Claims;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Controllers;

public sealed record AnnouncementText(string? TitleEn, string? BodyEn, string? TitleAr, string? BodyAr);
public sealed record AnnouncementCreate(Guid SubmissionId, string? TitleEn, string? BodyEn, string? TitleAr, string? BodyAr);

[ApiController]
[Route("api/announcements")]
public sealed class PublicAnnouncementsController(CarePlusDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List(CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await db.Set<PublicAnnouncement>().AsNoTracking().Where(a => a.PublishedAt != null)
            .OrderByDescending(a => a.PublishedAt).ThenByDescending(a => a.Id).Take(30)
            .Select(a => new { a.Id, a.TitleEn, a.BodyEn, a.TitleAr, a.BodyAr, a.PublishedAt }).ToListAsync(token));
    }
}

[ApiController]
[Authorize(Roles = "admin")]
[Route("api/admin/announcements")]
public sealed class AdminAnnouncementsController(CarePlusDbContext db, WorkflowAccessService audit) : ControllerBase
{
    private int Actor => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static (string? TitleEn, string? BodyEn, string? TitleAr, string? BodyAr) Validate(AnnouncementText input)
    {
        static string? Clean(string? value, int max, bool multiline = false)
        {
            value = value?.Trim();
            if (string.IsNullOrEmpty(value)) return null;
            if (value.Length > max || value.Any(c => char.IsControl(c) && !(multiline && c is '\r' or '\n' or '\t')))
                throw new ArgumentException("Invalid announcement text.");
            return value;
        }
        var enTitle = Clean(input.TitleEn, 150); var enBody = Clean(input.BodyEn, 5000, true);
        var arTitle = Clean(input.TitleAr, 150); var arBody = Clean(input.BodyAr, 5000, true);
        if ((enTitle is null) != (enBody is null) || (arTitle is null) != (arBody is null) || (enTitle is null && arTitle is null))
            throw new ArgumentException("Provide a title and message in at least one language.");
        return (enTitle, enBody, arTitle, arBody);
    }

    [HttpGet]
    public async Task<IActionResult> List(int page = 1, CancellationToken token = default)
    {
        Response.Headers.CacheControl = "no-store";
        if (page < 1 || page > 100000) return BadRequest();
        var query = db.Set<PublicAnnouncement>().AsNoTracking();
        var total = await query.CountAsync(token);
        var items = await query.OrderByDescending(a => a.UpdatedAt).ThenByDescending(a => a.Id)
            .Skip((page - 1) * 25).Take(25)
            .Select(a => new { a.Id, a.TitleEn, a.BodyEn, a.TitleAr, a.BodyAr, a.CreatedAt, a.UpdatedAt, a.PublishedAt }).ToListAsync(token);
        return Ok(new { items, total, page });
    }

    [HttpPost]
    public async Task<IActionResult> Create(AnnouncementCreate request, CancellationToken token)
    {
        if (request.SubmissionId == Guid.Empty) return BadRequest();
        var text = Validate(new(request.TitleEn, request.BodyEn, request.TitleAr, request.BodyAr));
        var existing = await db.Set<PublicAnnouncement>().AsNoTracking().SingleOrDefaultAsync(a => a.SubmissionId == request.SubmissionId, token);
        if (existing is not null) return existing.CreatedByUserId == Actor ? Ok(new { id = existing.Id }) : Forbid();
        var now = DateTime.UtcNow;
        var row = new PublicAnnouncement { SubmissionId = request.SubmissionId, CreatedByUserId = Actor,
            TitleEn = text.TitleEn, BodyEn = text.BodyEn, TitleAr = text.TitleAr, BodyAr = text.BodyAr, CreatedAt = now, UpdatedAt = now };
        db.Add(row);
        await db.SaveChangesAsync(token);
        return Ok(new { id = row.Id });
    }

    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, AnnouncementText request, CancellationToken token)
    {
        var text = Validate(request);
        var count = await db.Set<PublicAnnouncement>().Where(a => a.Id == id && a.PublishedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.TitleEn, text.TitleEn).SetProperty(a => a.BodyEn, text.BodyEn)
                .SetProperty(a => a.TitleAr, text.TitleAr).SetProperty(a => a.BodyAr, text.BodyAr)
                .SetProperty(a => a.UpdatedAt, DateTime.UtcNow), token);
        return count == 0 ? Conflict() : Ok(new { ok = true });
    }

    [HttpPost("{id:int}/publish")]
    public async Task<IActionResult> Publish(int id, CancellationToken token)
    {
        var now = DateTime.UtcNow;
        var count = await db.Set<PublicAnnouncement>().Where(a => a.Id == id && a.PublishedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.PublishedAt, now).SetProperty(a => a.UpdatedAt, now), token);
        if (count == 0) return Conflict();
        audit.Audit(Actor, "Public announcement published", "PublicAnnouncement", id);
        await db.SaveChangesAsync(token);
        return Ok(new { ok = true });
    }

    [HttpPost("{id:int}/unpublish")]
    public async Task<IActionResult> Unpublish(int id, CancellationToken token)
    {
        var count = await db.Set<PublicAnnouncement>().Where(a => a.Id == id && a.PublishedAt != null)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.PublishedAt, (DateTime?)null).SetProperty(a => a.UpdatedAt, DateTime.UtcNow), token);
        if (count == 0) return Conflict();
        audit.Audit(Actor, "Public announcement hidden", "PublicAnnouncement", id);
        await db.SaveChangesAsync(token);
        return Ok(new { ok = true });
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken token)
    {
        var count = await db.Set<PublicAnnouncement>().Where(a => a.Id == id && a.PublishedAt == null).ExecuteDeleteAsync(token);
        return count == 0 ? Conflict() : Ok(new { ok = true });
    }
}
