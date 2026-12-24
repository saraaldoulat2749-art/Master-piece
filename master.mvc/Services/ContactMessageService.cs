using System.Net.Mail;
using System.Text.RegularExpressions;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed record ContactSubmission(Guid SubmissionId, string? Name, string? Email, string? Subject,
    string? Message, string? Type, bool ConsentToPublish, string? Website);
public sealed record ContactReplyRequest(Guid SubmissionId, string? Message);
public sealed record ContactPublication(string? Excerpt, bool Reviewed);
public sealed record ContactRead(bool IsRead);

public sealed class ContactMessageService(CarePlusDbContext db, WorkflowAccessService notifications, IEmailSender email)
{
    private static readonly string[] Types = ["Inquiry", "Complaint", "Suggestion", "Feedback"];
    private static string Required(string? value, int max, bool multiline = false)
    {
        value = value?.Trim();
        if (string.IsNullOrEmpty(value) || value.Length > max || value.Any(c => char.IsControl(c) && !(multiline && c is '\r' or '\n' or '\t')))
            throw new ArgumentException("Invalid contact fields.");
        return value;
    }

    public async Task SubmitAsync(ContactSubmission request, int? userId, CancellationToken token)
    {
        if (!string.IsNullOrEmpty(request.Website)) return;
        if (request.SubmissionId == Guid.Empty || !Types.Contains(request.Type)) throw new ArgumentException("Invalid contact fields.");
        var name = request.Name;
        var address = request.Email;
        if (userId is int id)
        {
            var account = await db.Users.AsNoTracking().Where(u => u.UserId == id && u.IsActive)
                .Select(u => new { u.FullName, u.Email }).SingleOrDefaultAsync(token) ?? throw new UnauthorizedAccessException();
            name = account.FullName;
            address = account.Email;
        }
        name = Required(name, 150);
        address = Required(address, 254);
        if (!MailAddress.TryCreate(address, out var parsed) || !string.Equals(parsed.Address, address, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Invalid contact fields.");
        var subject = Required(request.Subject, 200);
        var body = Required(request.Message, 5000, true);
        var existing = await db.Set<ContactMessage>().AsNoTracking().SingleOrDefaultAsync(x => x.SubmissionId == request.SubmissionId, token);
        if (existing is not null)
        {
            if (existing.UserId != userId || !string.Equals(existing.SenderEmail, address, StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Invalid submission.");
            return;
        }
        var row = new ContactMessage { SubmissionId = request.SubmissionId, UserId = userId, SenderName = name,
            SenderEmail = address, Subject = subject, Body = body, Type = request.Type!, CreatedAt = DateTime.UtcNow,
            ConsentToPublish = request.Type == "Feedback" && request.ConsentToPublish };
        db.Set<ContactMessage>().Add(row);
        var admins = await db.Users.Where(u => u.IsActive && u.Role.RoleName == "Admin").Select(u => u.UserId).ToListAsync(token);
        foreach (var admin in admins) notifications.Notify(admin, "New contact message", $"A contact message is ready for review. Reference: {request.SubmissionId:D}.");
        try { await db.SaveChangesAsync(token); }
        catch (DbUpdateException)
        {
            // Concurrent retries can race the unique submission ID. The failed save is rolled back.
            db.ChangeTracker.Clear();
            var duplicate = await db.Set<ContactMessage>().AsNoTracking().SingleOrDefaultAsync(x => x.SubmissionId == request.SubmissionId, token);
            if (duplicate is null || duplicate.UserId != userId || !string.Equals(duplicate.SenderEmail, address, StringComparison.OrdinalIgnoreCase)) throw;
        }
    }

    public async Task ReplyAsync(int id, int adminId, ContactReplyRequest request, CancellationToken token)
    {
        if (request.SubmissionId == Guid.Empty) throw new ArgumentException("Invalid submission.");
        var body = Required(request.Message, 5000, true);
        var message = await db.Set<ContactMessage>().SingleOrDefaultAsync(x => x.Id == id, token) ?? throw new KeyNotFoundException();
        var previous = await db.Set<ContactReply>().AsNoTracking().SingleOrDefaultAsync(x => x.SubmissionId == request.SubmissionId, token);
        if (previous is not null)
        {
            if (previous.ContactMessageId != id || previous.AdminUserId != adminId) throw new ArgumentException("Invalid submission.");
            if (previous.DeliveryStatus == "Failed" || previous.DeliveryStatus == "Pending") await DeliverAsync(previous.Id, token);
            return;
        }
        var reply = new ContactReply { SubmissionId = request.SubmissionId, ContactMessageId = id, AdminUserId = adminId,
            Body = body, CreatedAt = DateTime.UtcNow, DeliveryStatus = message.UserId.HasValue ? "InApp" : "Pending" };
        db.Set<ContactReply>().Add(reply);
        if (message.UserId is int userId)
        notifications.Notify(userId, "Contact reply", "Nabda has replied to your contact message. Open Contact Us to read it.", "Contact", id);
        await db.SaveChangesAsync(token);
        if (!message.UserId.HasValue) await DeliverAsync(reply.Id, token);
    }

    public async Task DeliverAsync(int replyId, CancellationToken token)
    {
        var now = DateTime.UtcNow;
        var stale = now.AddMinutes(-5);
        var claimed = await db.Set<ContactReply>().Where(r => r.Id == replyId &&
            (r.DeliveryStatus == "Pending" || r.DeliveryStatus == "Failed" ||
             (r.DeliveryStatus == "Sending" && r.LastAttemptAt < stale)))
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.DeliveryStatus, "Sending").SetProperty(r => r.LastAttemptAt, now), token);
        if (claimed == 0) return;
        var delivery = await (from r in db.Set<ContactReply>().AsNoTracking()
            join m in db.Set<ContactMessage>().AsNoTracking() on r.ContactMessageId equals m.Id
            where r.Id == replyId select new { m.SenderEmail, r.Body }).SingleAsync(token);
        // A disconnected admin must not leave a reply permanently marked as Sending.
        var sent = await email.SendAsync(delivery.SenderEmail, "Nabda contact reply", delivery.Body, CancellationToken.None);
        await db.Set<ContactReply>().Where(r => r.Id == replyId).ExecuteUpdateAsync(s =>
            s.SetProperty(r => r.DeliveryStatus, sent ? "Sent" : "Failed"), CancellationToken.None);
    }

    public async Task PublishAsync(int id, ContactPublication request, CancellationToken token)
    {
        var message = await db.Set<ContactMessage>().SingleOrDefaultAsync(x => x.Id == id, token) ?? throw new KeyNotFoundException();
        var excerpt = Required(request.Excerpt, 600, true);
        // Only a manually reviewed, anonymous excerpt can be published. Block common contact identifiers as an extra check.
        if (message.Type != "Feedback" || !message.ConsentToPublish || !request.Reviewed || excerpt.Length < 10 ||
            excerpt.Contains(message.SenderEmail, StringComparison.OrdinalIgnoreCase) ||
            excerpt.Contains(message.SenderName, StringComparison.OrdinalIgnoreCase) ||
            Regex.IsMatch(excerpt, @"[\w.+-]+@[\w.-]+\.[\p{L}]{2,}|(?:\+?\d[\s().-]*){7,}|https?://|www\.", RegexOptions.IgnoreCase))
            throw new ArgumentException("Publication requires consent and a reviewed anonymous excerpt.");
        message.PublicExcerpt = excerpt;
        message.PublishedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(token);
    }
}
