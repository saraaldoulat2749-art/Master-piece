using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed record NotificationRecordChoice(int Id, DateTime CreatedAt, string Status);

public sealed partial class NabdaNotificationService
{
    private static string? LegacyKind(string title) => title switch
    {
        "New appointment request" or "Appointment updated" => "appointment",
        "New care request" or "Care request updated" => "care",
        "New pharmacy order" or "Pharmacy order updated" => "pharmacy",
        "Store order created" or "New store order" or "Store order updated" or "Store order cancelled" => "store",
        "Invoice ready" => "invoice",
        "Professional verification requested" or "Application reviewed" => "application",
        "New contact message" or "Contact reply" => "contact",
        _ => null
    };

    // Legacy rows contain no foreign key. These are choices, never inferred
    // associations. The recipient must explicitly select a record.
    public async Task<NotificationRecordChoice[]> LegacyCandidatesAsync(int userId, int notificationId, CancellationToken token)
    {
        var note = await db.Set<Notification>().AsNoTracking()
            .SingleOrDefaultAsync(n => n.NotificationID == notificationId && n.UserID == userId, token);
        if (note is null || Parse(note.Title, note.Message) is not null ||
            note.Message.Contains("[[nabda:", StringComparison.OrdinalIgnoreCase) ||
            note.Title == "New contact message" && note.Message.Contains("Reference:", StringComparison.OrdinalIgnoreCase)) return [];
        var role = await db.Users.Where(u => u.UserId == userId && u.IsActive)
            .Select(u => u.Role.RoleName).SingleOrDefaultAsync(token);
        role = role?.ToLowerInvariant();
        if (role is not ("patient" or "doctor" or "nurse" or "pharmacy" or "admin")) return [];
        var kind = LegacyKind(note.Title);
        if (kind == "appointment")
            return await (from a in db.Set<Appointment>().AsNoTracking()
                join d in db.Set<DoctorProfile>().AsNoTracking() on a.DoctorID equals d.DoctorID
                where role == "admin" || role == "patient" && a.PatientUserID == userId || role == "doctor" && d.UserID == userId
                orderby a.AppointmentID descending select new NotificationRecordChoice(a.AppointmentID, a.CreatedAt, a.Status))
                .Take(20).ToArrayAsync(token);
        if (kind == "care")
            return await db.Set<CareRequest>().AsNoTracking().Where(c => role == "admin" ||
                role == "patient" && c.PatientUserID == userId || role == "nurse" &&
                db.Set<NurseProfile>().Any(n => n.NurseID == c.PreferredNurseID && n.UserID == userId))
                .OrderByDescending(c => c.CareRequestID).Take(20)
                .Select(c => new NotificationRecordChoice(c.CareRequestID, c.CreatedAt, c.Status)).ToArrayAsync(token);
        if (kind == "pharmacy")
            return await db.Set<PharmacyOrder>().AsNoTracking().Where(o => role == "admin" ||
                role == "patient" && o.PatientUserID == userId || role == "pharmacy" &&
                db.Set<Pharmacy>().Any(p => p.PharmacyID == o.PharmacyID && p.UserID == userId))
                .OrderByDescending(o => o.PharmacyOrderID).Take(20)
                .Select(o => new NotificationRecordChoice(o.PharmacyOrderID, o.CreatedAt, o.Status)).ToArrayAsync(token);
        if (kind == "store")
            return await db.StoreOrders.AsNoTracking().Where(o => role == "admin" || role == "patient" && o.PatientUserId == userId)
                .OrderByDescending(o => o.StoreOrderId).Take(20)
                .Select(o => new NotificationRecordChoice(o.StoreOrderId, o.CreatedAt, o.Status)).ToArrayAsync(token);
        if (kind == "invoice")
            return await db.Set<Payment>().AsNoTracking().Where(p => p.Status == "Succeeded" &&
                (role == "admin" || role == "patient" && p.UserID == userId ||
                 role == "doctor" && db.Set<Appointment>().Any(a => a.AppointmentID == p.AppointmentID &&
                    db.Set<DoctorProfile>().Any(d => d.DoctorID == a.DoctorID && d.UserID == userId)) ||
                 role == "nurse" && db.Set<CareRequest>().Any(c => c.CareRequestID == p.CareRequestID &&
                    db.Set<NurseProfile>().Any(n => n.NurseID == c.PreferredNurseID && n.UserID == userId)) ||
                 role == "pharmacy" && db.Set<PharmacyOrder>().Any(o => o.PharmacyOrderID == p.PharmacyOrderID &&
                    db.Set<Pharmacy>().Any(ph => ph.PharmacyID == o.PharmacyID && ph.UserID == userId))))
                .OrderByDescending(p => p.PaymentID).Take(20)
                .Select(p => new NotificationRecordChoice(p.PaymentID, p.CreatedAt, p.Status)).ToArrayAsync(token);
        if (kind == "application")
            return await db.Set<ProfessionalApplication>().AsNoTracking().Where(a => role == "admin" || a.UserID == userId)
                .OrderByDescending(a => a.ApplicationID).Take(20)
                .Select(a => new NotificationRecordChoice(a.ApplicationID, a.CreatedAt, a.Status)).ToArrayAsync(token);
        if (kind == "contact")
            return await db.Set<ContactMessage>().AsNoTracking().Where(c => role == "admin" || role == "patient" && c.UserId == userId)
                .OrderByDescending(c => c.Id).Take(20)
                .Select(c => new NotificationRecordChoice(c.Id, c.CreatedAt, c.IsRead ? "Read" : "Unread")).ToArrayAsync(token);
        return [];
    }
}
