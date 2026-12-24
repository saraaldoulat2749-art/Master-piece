using System.Text.RegularExpressions;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed record NabdaNotificationCard(int Id, string Title, string Message, DateTime CreatedAt, bool IsRead);
public sealed record NabdaNotificationList(int UnreadCount, NabdaNotificationCard[] Records);
public sealed record NotificationDestination(string Area, string Controller, string Action, string? QueryKey = null, int? Id = null);

public sealed partial class NabdaNotificationService(CarePlusDbContext db)
{
    private static readonly Regex Reference = new(@"\s*\[\[nabda:(Appointment|Care|Pharmacy|Store|Invoice|Application|Contact):(\d+)\]\]$",
        RegexOptions.CultureInvariant | RegexOptions.IgnoreCase, TimeSpan.FromMilliseconds(100));
    public static string WithReference(string message, string kind, int id)
    {
        if (id <= 0 || kind is not ("Appointment" or "Care" or "Pharmacy" or "Store" or "Invoice" or "Application" or "Contact"))
            throw new ArgumentException("Invalid notification reference.");
        var suffix = $" [[nabda:{kind}:{id}]]";
        return message[..Math.Min(message.Length, 1500 - suffix.Length)] + suffix;
    }
    public static string DisplayMessage(string message) => Reference.Replace(message, "");

    private static (string Kind, int Id)? Parse(string title, string message)
    {
        var match = Reference.Match(message);
        if (match.Success && int.TryParse(match.Groups[2].Value, out var id)) return (match.Groups[1].Value.ToLowerInvariant(), id);
        // Older notifications sometimes contain a real invoice or store order reference.
        var legacy = title == "Invoice ready" ? Regex.Match(message, @"\bINV-(\d+)\b", RegexOptions.IgnoreCase) :
            title == "New store order" ? Regex.Match(message, @"\bCP-S-(\d+)\b", RegexOptions.IgnoreCase) : Match.Empty;
        return legacy.Success && int.TryParse(legacy.Groups[1].Value, out var oldId)
            ? (title == "Invoice ready" ? "invoice" : "store", oldId) : null;
    }

    private static (string Title, string Message) Localize(string title, string message, bool ar)
    {
        message = DisplayMessage(message);
        if (!ar) return (title, message);
        var titles = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            ["New appointment request"] = "طلب موعد جديد", ["Appointment updated"] = "تحديث الموعد",
            ["New care request"] = "طلب رعاية جديد", ["Care request updated"] = "تحديث طلب الرعاية",
            ["New pharmacy order"] = "طلب صيدلية جديد", ["Pharmacy order updated"] = "تحديث طلب الصيدلية",
            ["Store order created"] = "تم إنشاء طلب المتجر", ["New store order"] = "طلب متجر جديد",
            ["Store order updated"] = "تحديث طلب المتجر", ["Store order cancelled"] = "إلغاء طلب المتجر",
            ["Invoice ready"] = "الفاتورة جاهزة", ["New contact message"] = "رسالة تواصل جديدة",
            ["Contact reply"] = "رد على رسالة التواصل", ["Professional registration started"] = "بدء التسجيل المهني",
            ["Professional verification requested"] = "طلب تحقق مهني", ["Application reviewed"] = "تمت مراجعة الطلب"
        };
        var messages = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            ["An appointment request requires review."] = "يوجد طلب موعد يحتاج إلى المراجعة.",
            ["A care request requires review."] = "يوجد طلب رعاية يحتاج إلى المراجعة.",
            ["A medicine order requires review."] = "يوجد طلب دواء يحتاج إلى المراجعة.",
            ["Your store order has been created and payment is pending."] = "تم إنشاء طلب المتجر والدفع قيد الانتظار.",
            ["Your store order has been cancelled."] = "تم إلغاء طلب المتجر.",
            ["Nabda has replied to your contact message. Open Contact Us to read it."] = "ردّت نبضة على رسالة التواصل. افتح صفحة تواصل معنا لقراءتها."
        };
        var localized = messages.GetValueOrDefault(message);
        var status = Regex.Match(message, @"^Your (appointment|care request|medicine order|store order) is now (.+)\.$", RegexOptions.IgnoreCase);
        if (status.Success)
        {
            var subject = status.Groups[1].Value.ToLowerInvariant() switch {
                "appointment" => "الموعد", "care request" => "طلب الرعاية", "medicine order" => "طلب الدواء", _ => "طلب المتجر" };
            var value = status.Groups[2].Value switch {
                "Pending" => "قيد الانتظار", "Accepted" => "مقبول", "Confirmed" => "مؤكد", "Rejected" => "مرفوض",
                "Cancelled" => "ملغى", "Completed" => "مكتمل", "Preparing" => "قيد التجهيز", "In Progress" => "قيد التنفيذ",
                "Out for Delivery" => "قيد التوصيل", "Delivered" => "تم التوصيل", _ => status.Groups[2].Value };
            localized = $"{subject} الآن {value}.";
        }
        var invoice = Regex.Match(message, @"\bINV-\d+\b");
        if (title == "Invoice ready" && invoice.Success) localized = $"تم تأكيد دفعتك. الفاتورة {invoice.Value} جاهزة.";
        var application = Regex.Match(message, @"^A (doctor|nurse|pharmacy) application requires review\.$", RegexOptions.IgnoreCase);
        if (application.Success)
        {
            var profession = application.Groups[1].Value.ToLowerInvariant() switch { "doctor" => "طبيب", "nurse" => "ممرض", _ => "صيدلية" };
            localized = $"يوجد طلب تسجيل {profession} يحتاج إلى المراجعة.";
        }
        var store = Regex.Match(message, @"^Store order (CP-S-\d+) requires fulfilment\.$", RegexOptions.IgnoreCase);
        if (store.Success) localized = $"طلب المتجر {store.Groups[1].Value} يحتاج إلى التجهيز.";
        var review = Regex.Match(message, @"^Your application is now (Approved|Rejected|Additional Documents Required)\.\s*(.*)$", RegexOptions.IgnoreCase);
        if (review.Success)
        {
            var statusText = review.Groups[1].Value.ToLowerInvariant() switch {
                "approved" => "مقبولاً", "rejected" => "مرفوضاً", _ => "بحاجة إلى مستندات إضافية" };
            localized = $"طلبك الآن {statusText}. {review.Groups[2].Value}".TrimEnd();
        }
        if (localized is null && title == "New contact message") localized = "توجد رسالة تواصل جديدة للمراجعة.";
        if (localized is null && title == "Professional verification requested") localized = "يوجد طلب مهني يحتاج إلى المراجعة.";
        if (localized is null && title == "New store order") localized = "يوجد طلب متجر جديد يحتاج إلى التجهيز.";
        return (titles.GetValueOrDefault(title) ?? title, localized ?? message);
    }

    public async Task<NabdaNotificationList> ListAsync(int userId, bool ar, CancellationToken token)
    {
        var q = db.Set<Notification>().AsNoTracking().Where(n => n.UserID == userId);
        var unread = await q.CountAsync(n => !n.IsRead, token);
        var rows = await q.OrderByDescending(n => n.CreatedAt).ThenByDescending(n => n.NotificationID).Take(50)
            .Select(n => new { n.NotificationID, n.Title, n.Message, n.CreatedAt, n.IsRead }).ToListAsync(token);
        return new(unread, rows.Select(n => {
            var copy = Localize(n.Title, n.Message, ar);
            return new NabdaNotificationCard(n.NotificationID, copy.Title, copy.Message, n.CreatedAt, n.IsRead);
        }).ToArray());
    }

    // A notification is owned by the recipient. Its target is checked independently
    // against current permissions before the caller generates an MVC URL.
    public async Task<NotificationDestination?> OpenAsync(int userId, int notificationId, CancellationToken token, int? selectedId = null)
    {
        var note = await db.Set<Notification>().SingleOrDefaultAsync(n => n.NotificationID == notificationId && n.UserID == userId, token);
        if (note is null) return null;
        var role = await db.Users.Where(u => u.UserId == userId && u.IsActive).Select(u => u.Role.RoleName).SingleOrDefaultAsync(token);
        if (role is null) return null;
        role = role.ToLowerInvariant();
        var reference = Parse(note.Title, note.Message);
        if (reference is null && note.Title == "New contact message" && role == "admin")
        {
            var match = Regex.Match(note.Message, @"Reference:\s*([0-9a-fA-F-]{36})");
            if (match.Success && Guid.TryParse(match.Groups[1].Value, out var submission))
            {
                var id = await db.Set<ContactMessage>().Where(c => c.SubmissionId == submission).Select(c => (int?)c.Id).SingleOrDefaultAsync(token);
                if (id.HasValue) reference = ("contact", id.Value);
            }
        }
        // Older notifications have no record ID. Only a record explicitly chosen
        // from the recipient's authorized candidates can be used in that case.
        if (reference is null && selectedId is int chosen)
        {
            var kind = LegacyKind(note.Title);
            if (kind is null || !(await LegacyCandidatesAsync(userId, notificationId, token)).Any(c => c.Id == chosen))
                return null;
            reference = (kind, chosen);
        }
        else if (selectedId.HasValue) return null;
        NotificationDestination? destination = null;
        if (reference is { } r)
        {
            var id = r.Id;
            bool admin = role == "admin";
            if (r.Kind == "appointment" && await (from a in db.Set<Appointment>()
                join d in db.Set<DoctorProfile>() on a.DoctorID equals d.DoctorID
                where a.AppointmentID == id && (admin || role == "patient" && a.PatientUserID == userId ||
                    role == "doctor" && d.UserID == userId) select a.AppointmentID).AnyAsync(token))
                destination = admin ? new("Admin", "Appointments", "Index", "appointmentId", id) :
                    role == "doctor" ? new("Doctor", "Dashboard", "Index", "appointmentId", id) : new("Patient", "Profile", "Index", "appointmentId", id);
            if (r.Kind == "care" && await db.Set<CareRequest>().AnyAsync(c => c.CareRequestID == id && (admin ||
                role == "patient" && c.PatientUserID == userId || role == "nurse" &&
                db.Set<NurseProfile>().Any(n => n.NurseID == c.PreferredNurseID && n.UserID == userId)), token))
                destination = admin ? new("Admin", "CareRequests", "Index", "requestId", id) :
                    role == "nurse" ? new("Nurse", "Dashboard", "Index", "requestId", id) : new("Patient", "Profile", "Index", "requestId", id);
            if (r.Kind == "pharmacy" && await db.Set<PharmacyOrder>().AnyAsync(o => o.PharmacyOrderID == id && (admin ||
                role == "patient" && o.PatientUserID == userId || role == "pharmacy" &&
                db.Set<Pharmacy>().Any(p => p.PharmacyID == o.PharmacyID && p.UserID == userId)), token))
                destination = admin ? new("Admin", "Orders", "Index", "pharmacyOrderId", id) :
                    role == "pharmacy" ? new("Pharmacy", "Dashboard", "Index", "orderId", id) : new("Patient", "Profile", "Index", "pharmacyOrderId", id);
            if (r.Kind == "store" && await db.StoreOrders.AnyAsync(o => o.StoreOrderId == id && (admin || role == "patient" && o.PatientUserId == userId), token))
                destination = admin ? new("Admin", "Orders", "Index", "storeOrderId", id) : new("Patient", "Profile", "Index", "storeOrderId", id);
            if (r.Kind == "invoice" && await db.Set<Payment>().AnyAsync(p => p.PaymentID == id && (admin || role == "patient" && p.UserID == userId) && p.Status == "Succeeded", token))
                destination = admin ? new("Admin", "Revenue", "Index", "paymentId", id) : new("Patient", "Profile", "Index", "paymentId", id);
            if (r.Kind == "invoice" && role == "doctor")
            {
                var appointmentId = await (from p in db.Set<Payment>()
                    join a in db.Set<Appointment>() on p.AppointmentID equals (int?)a.AppointmentID
                    join d in db.Set<DoctorProfile>() on a.DoctorID equals d.DoctorID
                    where p.PaymentID == id && p.Status == "Succeeded" && d.UserID == userId
                    select (int?)a.AppointmentID).SingleOrDefaultAsync(token);
                if (appointmentId.HasValue) destination = new("Doctor", "Dashboard", "Index", "appointmentId", appointmentId.Value);
            }
            if (r.Kind == "invoice" && role == "nurse")
            {
                var careId = await (from p in db.Set<Payment>()
                    join c in db.Set<CareRequest>() on p.CareRequestID equals (int?)c.CareRequestID
                    join n in db.Set<NurseProfile>() on c.PreferredNurseID equals (int?)n.NurseID
                    where p.PaymentID == id && p.Status == "Succeeded" && n.UserID == userId
                    select (int?)c.CareRequestID).SingleOrDefaultAsync(token);
                if (careId.HasValue) destination = new("Nurse", "Dashboard", "Index", "requestId", careId.Value);
            }
            if (r.Kind == "invoice" && role == "pharmacy")
            {
                var orderId = await (from p in db.Set<Payment>()
                    join o in db.Set<PharmacyOrder>() on p.PharmacyOrderID equals (int?)o.PharmacyOrderID
                    join ph in db.Set<Pharmacy>() on o.PharmacyID equals ph.PharmacyID
                    where p.PaymentID == id && p.Status == "Succeeded" && ph.UserID == userId
                    select (int?)o.PharmacyOrderID).SingleOrDefaultAsync(token);
                if (orderId.HasValue) destination = new("Pharmacy", "Dashboard", "Index", "orderId", orderId.Value);
            }
            if (r.Kind == "application")
            {
                var application = await (from a in db.Set<ProfessionalApplication>() join roleRow in db.Roles
                    on a.RequestedRoleID equals roleRow.RoleId where a.ApplicationID == id
                    select new { a.UserID, a.Status, roleRow.RoleName }).SingleOrDefaultAsync(token);
                var kind = application?.RoleName.ToLowerInvariant() switch { "doctor" => "Doctor", "nurse" => "Nurse", "pharmacy" => "Pharmacy", _ => null };
                var controller = kind switch { "Doctor" => "Doctors", "Nurse" => "Nurses", "Pharmacy" => "Pharmacies", _ => null };
                if (admin && controller is not null && application!.Status is "Pending Verification" or "Additional Documents Required" or "Rejected")
                    destination = new("Admin", controller, "Index", "applicationId", id);
                else if (application?.UserID == userId && kind is not null)
                    destination = new("", "Verification", kind, "applicationId", id);
            }
            if (r.Kind == "contact" && await db.Set<ContactMessage>().AnyAsync(c => c.Id == id && (admin || role == "patient" && c.UserId == userId), token))
                destination = admin ? new("Admin", "ContactMessages", "Index", "messageId", id) : new("", "Contact", "Index", "messageId", id);
        }
        note.IsRead = true;
        await db.SaveChangesAsync(token);
        return destination;
    }
}
