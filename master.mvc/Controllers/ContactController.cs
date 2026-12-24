using System.Security.Claims;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Route("api/contact")]
public sealed class ContactController(CarePlusDbContext db, ContactMessageService contact) : ControllerBase
{
    private int? UserId => int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) && id > 0 ? id : null;

    [HttpGet("form")]
    public async Task<IActionResult> Form(CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        var account = UserId is int id ? await db.Users.AsNoTracking().Where(u => u.UserId == id && u.IsActive)
            .Select(u => new { name = u.FullName, email = u.Email }).SingleOrDefaultAsync(token) : null;
        return Ok(new { account });
    }

    [HttpPost("messages")]
    [EnableRateLimiting("contact-submit")]
    public async Task<IActionResult> Submit(ContactSubmission request, CancellationToken token)
    {
        await contact.SubmitAsync(request, UserId, token);
        return Ok(new { ok = true });
    }

    [HttpGet("feedback")]
    public async Task<IActionResult> Feedback(CancellationToken token) => Ok(await db.Set<ContactMessage>().AsNoTracking()
        .Where(m => m.Type == "Feedback" && m.ConsentToPublish && m.PublishedAt != null && m.PublicExcerpt != null)
        .OrderByDescending(m => m.PublishedAt).ThenByDescending(m => m.Id).Take(30)
        .Select(m => new { excerpt = m.PublicExcerpt, publishedAt = m.PublishedAt }).ToListAsync(token));

    [Authorize]
    [HttpGet("mine")]
    public async Task<IActionResult> Mine(CancellationToken token)
    {
        if (UserId is not int id) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await db.Set<ContactMessage>().AsNoTracking().Where(m => m.UserId == id)
            .OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id).Take(50)
            .Select(m => new { m.Id, m.Subject, m.Type, m.CreatedAt,
                replies = m.Replies.OrderBy(r => r.CreatedAt).Select(r => new { r.Body, r.CreatedAt }).ToList() }).ToListAsync(token));
    }
}

[ApiController]
[Authorize(Roles = "admin")]
[Route("api/admin/contact-messages")]
public sealed class AdminContactController(CarePlusDbContext db, ContactMessageService contact) : ControllerBase
{
    private int Actor => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private static readonly string[] Types = ["Inquiry", "Complaint", "Suggestion", "Feedback"];

    [HttpGet]
    public async Task<IActionResult> List(string? search, string? type, string? state, int page = 1, CancellationToken token = default)
    {
        Response.Headers.CacheControl = "no-store";
        if (page < 1 || page > 100000 || search?.Length > 200 || (!string.IsNullOrEmpty(type) && !Types.Contains(type)) ||
            (!string.IsNullOrEmpty(state) && state is not ("read" or "unread" or "published" or "private"))) return BadRequest();
        var query = db.Set<ContactMessage>().AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(m => m.SenderName.Contains(term) || m.SenderEmail.Contains(term) || m.Subject.Contains(term) || m.Body.Contains(term));
        }
        if (!string.IsNullOrEmpty(type)) query = query.Where(m => m.Type == type);
        query = state switch {
            "read" => query.Where(m => m.IsRead), "unread" => query.Where(m => !m.IsRead),
            "published" => query.Where(m => m.PublishedAt != null), "private" => query.Where(m => m.PublishedAt == null), _ => query
        };
        var total = await query.CountAsync(token);
        var items = await query.OrderByDescending(m => m.CreatedAt).ThenByDescending(m => m.Id).Skip((page - 1) * 25).Take(25)
            .Select(m => new { m.Id, m.SenderName, m.SenderEmail, m.Subject, m.Type, m.CreatedAt, m.IsRead, m.ConsentToPublish, m.PublishedAt }).ToListAsync(token);
        return Ok(new { items, total, page });
    }

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Detail(int id, CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        var message = await db.Set<ContactMessage>().AsNoTracking().Where(m => m.Id == id)
            .Select(m => new { m.Id, m.SenderName, m.SenderEmail, m.Subject, m.Body, m.Type, m.CreatedAt,
                m.IsRead, m.ConsentToPublish, m.PublicExcerpt, m.PublishedAt,
                replies = m.Replies.OrderBy(r => r.CreatedAt).Select(r => new { r.Id, r.Body, r.CreatedAt, r.DeliveryStatus }).ToList() })
            .SingleOrDefaultAsync(token);
        return message is null ? NotFound() : Ok(message);
    }

    [HttpPatch("{id:int}/read")]
    public async Task<IActionResult> Read(int id, ContactRead request, CancellationToken token)
    {
        var count = await db.Set<ContactMessage>().Where(m => m.Id == id).ExecuteUpdateAsync(s => s.SetProperty(m => m.IsRead, request.IsRead), token);
        return count == 0 ? NotFound() : Ok(new { ok = true });
    }

    [HttpPost("{id:int}/reply")]
    public async Task<IActionResult> Reply(int id, ContactReplyRequest request, CancellationToken token)
    {
        try { await contact.ReplyAsync(id, Actor, request, token); return Ok(new { ok = true }); }
        catch (KeyNotFoundException) { return NotFound(); }
    }

    [HttpPost("{id:int}/replies/{replyId:int}/retry")]
    public async Task<IActionResult> Retry(int id, int replyId, CancellationToken token)
    {
        if (!await (from r in db.Set<ContactReply>() join m in db.Set<ContactMessage>() on r.ContactMessageId equals m.Id
            where r.Id == replyId && m.Id == id && m.UserId == null select r.Id).AnyAsync(token)) return NotFound();
        await contact.DeliverAsync(replyId, token);
        return Ok(new { ok = true });
    }

    [HttpPost("{id:int}/publish")]
    public async Task<IActionResult> Publish(int id, ContactPublication request, CancellationToken token)
    {
        try { await contact.PublishAsync(id, request, token); return Ok(new { ok = true }); }
        catch (KeyNotFoundException) { return NotFound(); }
    }

    [HttpPost("{id:int}/unpublish")]
    public async Task<IActionResult> Unpublish(int id, CancellationToken token)
    {
        var count = await db.Set<ContactMessage>().Where(m => m.Id == id)
            .ExecuteUpdateAsync(s => s.SetProperty(m => m.PublishedAt, (DateTime?)null).SetProperty(m => m.PublicExcerpt, (string?)null), token);
        return count == 0 ? NotFound() : Ok(new { ok = true });
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken token)
    {
        var count = await db.Set<ContactMessage>().Where(m => m.Id == id).ExecuteDeleteAsync(token);
        return count == 0 ? NotFound() : Ok(new { ok = true });
    }
}
