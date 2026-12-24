using System.Globalization;
using System.Text.Json;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed record AIWorkspaceRow(string Title, string[] Lines);
public sealed record AIWorkspaceLocation(int Id, string Address, string LocationType, string? MapUrl);
public sealed record AIPharmacyDelivery(int Id, string Address, string? Category, string? Distance, string? Fee, string? MapUrl);

public sealed partial class AIActionExecutor
{
    private async Task<bool> CanPrepareWorkspaceActionAsync(string action, int userId, JsonElement p, CancellationToken token)
    {
        if (action == "BookAppointment")
        {
            if (p.ValueKind != JsonValueKind.Object || !p.TryGetProperty("doctorId", out var doctor) ||
                doctor.ValueKind != JsonValueKind.Number || !doctor.TryGetInt32(out var doctorId) || doctorId <= 0 ||
                !DateOnly.TryParseExact(Param(p, "date"), "yyyy-MM-dd", out var day) || day < DateOnly.FromDateTime(AIWorkspaceDates.Today) ||
                !TimeOnly.TryParseExact(Param(p, "time"), "HH:mm", out var time)) return false;
            try { return (await appointments.AvailableAsync(doctorId, day.ToString("yyyy-MM-dd"), token)).Contains(time.ToString("HH:mm")); }
            catch (ArgumentException) { return false; }
        }
        if (action is not ("DoctorChangeAppointment" or "NurseChangeRequest" or "PharmacyChangeOrder" or
            "AdminSetProductStock" or "AdminUpdateProduct" or "AdminPublishFeedback" or "AdminHideFeedback")) return true;
        if (p.ValueKind != JsonValueKind.Object || !p.TryGetProperty("id", out var v) || !v.TryGetInt32(out var id) || id <= 0) return false;
        var status = Param(p, "status");
        var reason = Param(p, "reason");
        if (reason.Length > 1000 || status == "Rejected" && string.IsNullOrWhiteSpace(reason)) return false;
        if (action == "DoctorChangeAppointment")
            return await (from a in db.Set<Appointment>().AsNoTracking()
                join d in db.Set<DoctorProfile>().AsNoTracking() on a.DoctorID equals d.DoctorID
                where a.AppointmentID == id && d.UserID == userId &&
                    (a.Status == "Pending" && (status == "Accepted" || status == "Rejected") || a.Status == "Confirmed" && status == "Completed")
                select a.AppointmentID).AnyAsync(token);
        if (action == "NurseChangeRequest")
            return await (from c in db.Set<CareRequest>().AsNoTracking()
                join n in db.Set<NurseProfile>().AsNoTracking() on c.PreferredNurseID equals (int?)n.NurseID
                where c.CareRequestID == id && n.UserID == userId &&
                    (c.Status == "Pending" && (status == "Accepted" || status == "Rejected") ||
                     c.Status == "Confirmed" && status == "In Progress" || c.Status == "In Progress" && status == "Completed")
                select c.CareRequestID).AnyAsync(token);
        if (action == "PharmacyChangeOrder")
            return await (from o in db.Set<PharmacyOrder>().AsNoTracking()
                join ph in db.Set<Pharmacy>().AsNoTracking() on o.PharmacyID equals ph.PharmacyID
                where o.PharmacyOrderID == id && ph.UserID == userId &&
                    (o.Status == "Pending" && (status == "Accepted" || status == "Rejected") ||
                     (o.Status == "Accepted" || o.Status == "Confirmed") && status == "Preparing" ||
                     (o.Status == "Preparing" || o.Status == "Preparing for Delivery") && status == "Out for Delivery" ||
                     (o.Status == "Out for Delivery" || o.Status == "Ready for Pickup") && status == "Completed")
                select o.PharmacyOrderID).AnyAsync(token);
        if (action == "AdminSetProductStock")
            return p.TryGetProperty("quantity", out var q) && q.TryGetInt32(out var quantity) && quantity is >= 0 and <= 1000000
                && await db.Products.AnyAsync(x => x.ProductId == id, token);
        if (action == "AdminUpdateProduct")
            return ValidProductUpdate(p) && await db.Products.AnyAsync(x => x.ProductId == id, token);
        if (action == "AdminPublishFeedback")
            return Param(p, "excerpt").Length is >= 10 and <= 600 &&
                await db.Set<ContactMessage>().AnyAsync(m => m.Id == id && m.Type == "Feedback" && m.ConsentToPublish, token);
        return await db.Set<ContactMessage>().AnyAsync(m => m.Id == id && m.Type == "Feedback" && m.PublishedAt != null, token);
    }

    private static string Local(bool ar, string english, string arabic) => ar ? arabic : english;
    private static string WorkspaceStatus(string s, bool ar) => !ar ? s : s switch
    {
        "Pending" => "قيد الانتظار", "Accepted" => "مقبول", "Rejected" => "مرفوض",
        "Confirmed" => "مؤكد", "Cancelled" => "ملغى", "Completed" => "مكتمل",
        "In Progress" => "قيد التنفيذ", "Preparing" => "قيد التجهيز", "Out for Delivery" => "قيد التوصيل",
        "Ready for Pickup" => "جاهز للاستلام", "Delivered" => "تم التوصيل", "Placed" => "تم تقديمه",
        "Paid" => "مدفوع", "Partially Paid" => "مدفوع جزئياً", "Expired" => "منتهي",
        "Pending Deposit" => "بانتظار العربون", "Awaiting Payment" => "بانتظار الدفع",
        "Approved" => "معتمد", "Pending Verification" => "بانتظار التحقق",
        "Additional Documents Required" => "بحاجة إلى مستندات إضافية", "Draft" => "مسودة",
        "Succeeded" => "ناجح", "Failed" => "فشل", "Processing" => "قيد المعالجة",
        _ => s
    };
    private static string WorkspaceRole(string role, bool ar) => !ar ? role : role.ToLowerInvariant() switch {
        "doctor" => "طبيب", "nurse" => "ممرض", "pharmacy" => "صيدلية", "patient" => "مريض", "admin" => "مشرف", _ => role };
    private static string WorkspaceMoney(decimal n, bool ar) =>
        n.ToString("N2", CultureInfo.InvariantCulture) + (ar ? " د.أ" : " JOD");
    private static string WorkspaceDate(DateTime d, bool ar = false, bool utc = false) => AIWorkspaceDates.Format(d, ar, utc);
    private static string WorkspaceDay(byte day, bool ar) =>
        CultureInfo.GetCultureInfo(ar ? "ar-JO" : "en-GB").DateTimeFormat.GetDayName((DayOfWeek)(day % 7));
    private static string WorkspaceTime(TimeSpan time) => time.ToString(@"hh\:mm", CultureInfo.InvariantCulture);
    private static string Param(JsonElement p, string key, string fallback = "") =>
        p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString() ?? fallback : fallback;
    private static bool ValidProductUpdate(JsonElement p) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty("value", out var value) &&
        (Param(p, "field") == "price" && value.ValueKind == JsonValueKind.Number && value.TryGetDecimal(out var price)
            && price is >= 0.01m and <= 9999999999.99m && decimal.Round(price, 2) == price ||
         Param(p, "field") == "active" && value.ValueKind is JsonValueKind.True or JsonValueKind.False);

    private async Task<AIActionResult> ExecuteWorkspaceAsync(string action, int userId, JsonElement p, CancellationToken token)
    {
        var ar = Param(p, "language") == "ar";
        string L(string en, string arabic) => Local(ar, en, arabic);
        string Money(decimal n) => WorkspaceMoney(n, ar);
        string Status(string s) => WorkspaceStatus(s, ar);
        string Field(string en, string arabic, string value) => L(en, arabic) + ": " + value;
        AIActionResult Rows(IEnumerable<AIWorkspaceRow> rows) => new(action, true, L("Records retrieved.", "تم جلب السجلات."), rows.ToArray());
        var section = Param(p, "section");
        var period = Param(p, "period", "all");
        var filter = Param(p, "status");
        var query = Param(p, "query").Trim();
        if (query.Length > 100 || period is not ("all" or "today" or "tomorrow" or "dayAfterTomorrow" or "week" or "nextWeek" or "month" or "previousMonth" or "previousWeek" or "upcoming" or "range"))
            throw new ArgumentException("Invalid search filters.");
        var today = AIWorkspaceDates.Today;
        var (start, end) = AIWorkspaceDates.Bounds(period == "range" ? "all" : period, today);
        if (period == "range")
        {
            if (!DateTime.TryParseExact(Param(p, "from"), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var from) ||
                !DateTime.TryParseExact(Param(p, "to"), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var to) ||
                to < from || (to - from).TotalDays > 366) throw new ArgumentException("Choose a valid date range of up to 366 days.");
            start = from; end = to.AddDays(1);
        }
        if (action is "DoctorChangeAppointment" or "NurseChangeRequest" or "PharmacyChangeOrder")
        {
            var id = RequiredInt(p, "id");
            var status = Param(p, "status");
            var reason = Param(p, "reason");
            if (reason.Length > 1000 || status is not ("Accepted" or "Rejected" or "Completed" or "In Progress" or "Preparing" or "Out for Delivery"))
                throw new ArgumentException("Invalid status or reason.");
            if (status == "Rejected" && string.IsNullOrWhiteSpace(reason)) throw new ArgumentException("A rejection reason is required.");
            if (action == "DoctorChangeAppointment") await appointments.ChangeAsync(userId, false, id, new(status, reason), token);
            else if (action == "NurseChangeRequest") await care.ChangeAsync(userId, false, id, new(status, reason), token);
            else await pharmacy.ChangeOrderAsync(userId, false, id, new(status, reason), token);
            return new(action, true, L("Status updated.", "تم تحديث الحالة."));
        }
        if (action == "AdminSetProductStock")
        {
            var id = RequiredInt(p, "id");
            if (!p.TryGetProperty("quantity", out var q) || !q.TryGetInt32(out var quantity) || quantity is < 0 or > 1000000)
                throw new ArgumentException("Invalid stock quantity.");
            await store.SetProductStockAsync(id, quantity, token);
            return new(action, true, L("Stock updated.", "تم تحديث المخزون."));
        }
        if (action == "AdminUpdateProduct")
        {
            var id = RequiredInt(p, "id");
            if (!ValidProductUpdate(p)) throw new ArgumentException("Invalid product update.");
            var value = p.GetProperty("value");
            if (Param(p, "field") == "price") await store.SetProductPriceAsync(id, value.GetDecimal(), token);
            else await store.SetProductActiveAsync(id, value.GetBoolean(), token);
            return new(action, true, L("Product updated.", "تم تحديث المنتج."));
        }
        if (action == "AdminPublishFeedback")
        {
            await contact.PublishAsync(RequiredInt(p, "id"), new(Param(p, "excerpt"), true), token);
            return new(action, true, L("Reviewed feedback published.", "تم نشر التقييم الذي تمت مراجعته."));
        }
        if (action == "AdminHideFeedback")
        {
            var id = RequiredInt(p, "id");
            var changed = await db.Set<ContactMessage>().Where(m => m.Id == id && m.Type == "Feedback" && m.PublishedAt != null)
                .ExecuteUpdateAsync(s => s.SetProperty(m => m.PublishedAt, (DateTime?)null).SetProperty(m => m.PublicExcerpt, (string?)null), token);
            if (changed == 0) throw new ArgumentException("Published feedback not found.");
            return new(action, true, L("Feedback hidden.", "تم إخفاء التقييم."));
        }
        if (action == "WorkspaceNotifications")
            return new(action, true, L("Notifications retrieved.", "تم جلب الإشعارات."), await notifications.ListAsync(userId, ar, token));
        if (action == "PatientPayments")
        {
            if (section == "balances")
            {
                var paymentsForUser = db.Set<Payment>().AsNoTracking().Where(p => p.UserID == userId && p.Status == "Succeeded");
                var rows = new List<AIWorkspaceRow>();
                var appointmentsRows = await db.Set<Appointment>().AsNoTracking()
                    .Where(a => a.PatientUserID == userId && a.Status != "Cancelled" && a.Status != "Rejected" && a.Status != "Expired")
                    .OrderByDescending(a => a.AppointmentID).Take(50).Select(a => new { a.AppointmentID, a.ConsultationFee,
                        paid = paymentsForUser.Where(p => p.AppointmentID == a.AppointmentID).Sum(p => (decimal?)p.Amount) ?? 0 }).ToListAsync(token);
                foreach (var a in appointmentsRows)
                    rows.Add(new(L("Appointment", "موعد") + " #" + a.AppointmentID, [Field("Remaining after recorded payments", "المتبقي بعد المدفوعات المسجلة", Money(Math.Max(0, a.ConsultationFee - a.paid)))]));
                var careRows = await db.Set<CareRequest>().AsNoTracking()
                    .Where(c => c.PatientUserID == userId && c.Status != "Cancelled" && c.Status != "Rejected" && c.Status != "Expired")
                    .OrderByDescending(c => c.CareRequestID).Take(50).Select(c => new { c.CareRequestID, c.QuotedTotal,
                        paid = paymentsForUser.Where(p => p.CareRequestID == c.CareRequestID).Sum(p => (decimal?)p.Amount) ?? 0 }).ToListAsync(token);
                foreach (var c in careRows)
                    rows.Add(new(L("Care request", "طلب رعاية") + " #" + c.CareRequestID, [Field("Remaining after recorded payments", "المتبقي بعد المدفوعات المسجلة", Money(Math.Max(0, c.QuotedTotal - c.paid)))]));
                var pharmacyRows = await db.Set<PharmacyOrder>().AsNoTracking()
                    .Where(o => o.PatientUserID == userId && o.Status != "Cancelled" && o.Status != "Rejected")
                    .OrderByDescending(o => o.PharmacyOrderID).Take(50).Select(o => new { o.PharmacyOrderID, o.TotalAmount,
                        paid = paymentsForUser.Where(p => p.PharmacyOrderID == o.PharmacyOrderID).Sum(p => (decimal?)p.Amount) ?? 0 }).ToListAsync(token);
                foreach (var o in pharmacyRows)
                    rows.Add(new(L("Pharmacy order", "طلب صيدلية") + " #" + o.PharmacyOrderID, [Field("Remaining after recorded payments", "المتبقي بعد المدفوعات المسجلة", Money(Math.Max(0, o.TotalAmount - o.paid)))]));
                var storeRows = await db.StoreOrders.AsNoTracking().Where(o => o.PatientUserId == userId && o.Status != "Cancelled")
                    .OrderByDescending(o => o.StoreOrderId).Take(50).Select(o => new { o.StoreOrderId, o.TotalAmount,
                        paid = paymentsForUser.Where(p => p.StoreOrderID == o.StoreOrderId).Sum(p => (decimal?)p.Amount) ?? 0 }).ToListAsync(token);
                foreach (var o in storeRows)
                    rows.Add(new(L("Store order", "طلب متجر") + " #" + o.StoreOrderId, [Field("Remaining after recorded payments", "المتبقي بعد المدفوعات المسجلة", Money(Math.Max(0, o.TotalAmount - o.paid)))]));
                return Rows(rows);
            }
            var paymentQuery = db.Set<Payment>().AsNoTracking().Where(x => x.UserID == userId);
            if (section == "invoices") paymentQuery = paymentQuery.Where(x => x.Status == "Succeeded" && x.PaidAt != null);
            var payments = await paymentQuery
                .OrderByDescending(x => x.PaymentID).Take(50)
                .Select(x => new { x.PaymentID, x.Amount, x.Status, x.PaidAt, x.CreatedAt, x.AppointmentID, x.CareRequestID, x.PharmacyOrderID, x.StoreOrderID }).ToListAsync(token);
            return Rows(payments.Select(x => new AIWorkspaceRow(section == "invoices" ? $"INV-{x.PaymentID:D5}" : "PAY-" + x.PaymentID, [
                Field("Amount", "المبلغ", Money(x.Amount)), Field("Status", "الحالة", Status(x.Status)),
                Field("Date", "التاريخ", WorkspaceDate(x.PaidAt ?? x.CreatedAt, ar, true)),
                Field("Reference", "المرجع", (x.AppointmentID ?? x.CareRequestID ?? x.PharmacyOrderID ?? x.StoreOrderID)?.ToString() ?? "—")])));
        }
        if (action == "DoctorWorkspace")
        {
            var doctor = await db.Set<DoctorProfile>().AsNoTracking().Where(d => d.UserID == userId)
                .Select(d => new { d.DoctorID, d.ConsultationFee, d.ClinicName, d.ClinicAddress }).SingleOrDefaultAsync(token)
                ?? throw new ArgumentException("Doctor profile not found.");
            if (section == "fees") return Rows([new(doctor.ClinicName, [Field("Consultation fee", "رسوم الاستشارة", Money(doctor.ConsultationFee)), doctor.ClinicAddress])]);
            if (section == "availability")
            {
                var date = Param(p, "from", start?.ToString("yyyy-MM-dd") ?? today.ToString("yyyy-MM-dd"));
                if (string.IsNullOrWhiteSpace(date)) date = start?.ToString("yyyy-MM-dd") ?? today.ToString("yyyy-MM-dd");
                var slots = await appointments.AvailableAsync(doctor.DoctorID, date, token);
                return Rows(slots.Select(s => new AIWorkspaceRow(date, [s])));
            }
            if (section == "schedule")
            {
                var schedule = await db.Set<DoctorSchedule>().AsNoTracking().Where(s => s.DoctorID == doctor.DoctorID)
                    .OrderBy(s => s.DayOfWeek).Select(s => new { s.DayOfWeek, s.StartTime, s.EndTime, s.BreakStart, s.BreakEnd }).ToListAsync(token);
                return Rows(schedule.Select(s => new AIWorkspaceRow(L("Working hours", "ساعات العمل") + " · " + WorkspaceDay(s.DayOfWeek, ar),
                    [$"{WorkspaceTime(s.StartTime)} – {WorkspaceTime(s.EndTime)}", s.BreakStart.HasValue && s.BreakEnd.HasValue
                        ? L("Break", "استراحة") + $": {WorkspaceTime(s.BreakStart.Value)} – {WorkspaceTime(s.BreakEnd.Value)}" : ""])));
            }
            if (section == "finance") return await WorkspaceFinanceAsync(action, "doctor", userId, ar, start, end, token, Param(p, "financeMetric", "summary"));
            if (section != "appointments") throw new ArgumentException("Unknown doctor section.");
            var appts = db.Set<Appointment>().AsNoTracking().Where(a => a.DoctorID == doctor.DoctorID);
            if (start.HasValue) appts = appts.Where(a => a.StartsAt >= start.Value);
            if (end.HasValue) appts = appts.Where(a => a.StartsAt < end.Value);
            if (filter.Length > 0) appts = appts.Where(a => a.Status == filter);
            var count = await appts.CountAsync(token);
            var arows = await (from a in appts join u in db.Users.AsNoTracking() on a.PatientUserID equals u.UserId
                orderby a.StartsAt descending select new { a.AppointmentID, a.StartsAt, a.Status, a.ConsultationFee, u.FullName }).Take(50).ToListAsync(token);
            return new(action, true, L($"Matching appointments: {count}", $"عدد المواعيد المطابقة: {count}"),
                arows.Select(a => new AIWorkspaceRow("#" + a.AppointmentID, [
                Field("Patient", "المريض", a.FullName), WorkspaceDate(a.StartsAt, ar), Status(a.Status),
                Field("Fee", "الرسوم", Money(a.ConsultationFee))])).ToArray());
        }
        if (action == "NurseWorkspace")
        {
            var nurse = await db.Set<NurseProfile>().AsNoTracking().Where(n => n.UserID == userId)
                .Select(n => new { n.NurseID, n.HourlyRate, n.ServiceArea }).SingleOrDefaultAsync(token)
                ?? throw new ArgumentException("Nurse profile not found.");
            if (section == "location")
            {
                var id = RequiredInt(p, "id");
                var visit = await (from c in db.Set<CareRequest>().AsNoTracking()
                    join s in db.Set<CareService>().AsNoTracking() on c.CareServiceID equals s.CareServiceID
                    where c.CareRequestID == id && c.PreferredNurseID == nurse.NurseID
                    select new { c.CareRequestID, c.VisitAddressSnapshot, s.ServiceName }).SingleOrDefaultAsync(token);
                if (visit is null) return new(action, false, L("Visit unavailable.", "الزيارة غير متاحة."));
                var type = AINurseIntent.ServiceLocation(visit.ServiceName);
                return new(action, true, L("Visit location retrieved.", "تم جلب موقع الزيارة."),
                    new AIWorkspaceLocation(id, visit.VisitAddressSnapshot, AINurseIntent.LocationLabel(type, ar), AINurseIntent.MapUrl(visit.VisitAddressSnapshot)));
            }
            if (section == "schedule")
            {
                var schedule = await db.Set<NurseSchedule>().AsNoTracking().Where(s => s.NurseID == nurse.NurseID)
                    .OrderBy(s => s.DayOfWeek).Select(s => new { s.DayOfWeek, s.StartTime, s.EndTime }).ToListAsync(token);
                return Rows(schedule.Select(s => new AIWorkspaceRow(L("Working hours", "ساعات العمل") + " · " + WorkspaceDay(s.DayOfWeek, ar),
                    [$"{WorkspaceTime(s.StartTime)} – {WorkspaceTime(s.EndTime)}"])));
            }
            if (section == "services")
            {
                if (period is not ("all" or "today"))
                    return new(action, true, L("Historical service prices are not available.", "لا تتوفر أسعار تاريخية للخدمات."),
                        Array.Empty<AIWorkspaceRow>());
                var services = await providers.NurseServicesAsync(userId, token);
                var json = JsonSerializer.SerializeToElement(services);
                var ids = json.GetProperty("selectedIds").EnumerateArray().Select(x => x.GetInt32()).ToHashSet();
                return Rows(json.GetProperty("services").EnumerateArray().Where(x => ids.Contains(x.GetProperty("id").GetInt32()))
                    .Select(x => {
                        var name = x.GetProperty("name").GetString() ?? "";
                        return new AIWorkspaceRow(AINurseIntent.ServiceLabel(name, ar), [
                            Field("Hourly rate", "السعر بالساعة", Money(nurse.HourlyRate)),
                            Field("Pricing type", "نوع التسعير", L("Hourly", "بالساعة")),
                            Field("Location type", "نوع الموقع", AINurseIntent.LocationLabel(AINurseIntent.ServiceLocation(name), ar))]);
                    }));
            }
            if (section == "finance") return await WorkspaceFinanceAsync(action, "nurse", userId, ar, start, end, token, Param(p, "financeMetric", "summary"));
            if (section != "requests") throw new ArgumentException("Unknown nurse section.");
            var requests = db.Set<CareRequest>().AsNoTracking().Where(c => c.PreferredNurseID == nurse.NurseID);
            if (start.HasValue) requests = requests.Where(c => c.PreferredStartAt >= start.Value);
            if (end.HasValue) requests = requests.Where(c => c.PreferredStartAt < end.Value);
            if (period == "upcoming")
            {
                var now = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, AIWorkspaceDates.Jordan);
                requests = requests.Where(c => c.PreferredStartAt >= now && c.Status != "Cancelled" && c.Status != "Rejected" && c.Status != "Completed" && c.Status != "Expired");
            }
            var locationType = Param(p, "locationType");
            if (locationType is "home" or "clinic" or "hospital")
            {
                var catalog = await db.Set<CareService>().AsNoTracking().Select(s => new { s.CareServiceID, s.ServiceName }).ToListAsync(token);
                var serviceIds = catalog.Where(s => AINurseIntent.ServiceLocation(s.ServiceName) == locationType).Select(s => s.CareServiceID).ToArray();
                requests = requests.Where(c => serviceIds.Contains(c.CareServiceID));
            }
            if (filter.Length > 0) requests = requests.Where(c => c.Status == filter);
            var count = await requests.CountAsync(token);
            var crows = await (from c in requests join s in db.Set<CareService>().AsNoTracking() on c.CareServiceID equals s.CareServiceID
                orderby c.PreferredStartAt, c.CareRequestID select new { c.CareRequestID, c.PreferredStartAt, c.Status, c.QuotedTotal, s.ServiceName }).Take(50).ToListAsync(token);
            return new(action, true, L($"Matching care requests: {count}", $"عدد طلبات الرعاية المطابقة: {count}"), crows.Select(c => new AIWorkspaceRow("#" + c.CareRequestID + " · " + AINurseIntent.ServiceLabel(c.ServiceName, ar), [
                WorkspaceDate(c.PreferredStartAt, ar), Status(c.Status), Field("Location type", "نوع الموقع", AINurseIntent.LocationLabel(AINurseIntent.ServiceLocation(c.ServiceName), ar)), Money(c.QuotedTotal)])).ToArray());
        }
        if (action == "PharmacyWorkspace")
        {
            var pharmacyId = await db.Set<Pharmacy>().AsNoTracking().Where(x => x.UserID == userId).Select(x => (int?)x.PharmacyID).SingleOrDefaultAsync(token)
                ?? throw new ArgumentException("Pharmacy profile not found.");
            if (section == "order")
            {
                var id = RequiredInt(p, "id");
                var order = await db.Set<PharmacyOrder>().AsNoTracking().Where(o => o.PharmacyID == pharmacyId && o.PharmacyOrderID == id)
                    .Select(o => new { o.PharmacyOrderID, o.Status, o.TotalAmount, o.CreatedAt }).SingleOrDefaultAsync(token);
                if (order is null) return new(action, false, L("Order unavailable.", "الطلب غير متاح."));
                return Rows([new AIWorkspaceRow("#" + order.PharmacyOrderID,
                    [order.Status == "Out for Delivery" ? L("Ready for Pickup", "جاهز للاستلام") : Status(order.Status),
                    Money(order.TotalAmount), WorkspaceDate(order.CreatedAt, ar, true)])]);
            }
            if (section == "delivery")
            {
                var id = RequiredInt(p, "id");
                var order = await db.Set<PharmacyOrder>().AsNoTracking().Where(o => o.PharmacyID == pharmacyId && o.PharmacyOrderID == id)
                    .Select(o => new { o.DeliveryAddressSnapshot, o.DeliveryCategory, o.DeliveryDistanceKm, o.DeliveryFee, o.DeliveryLatitude, o.DeliveryLongitude }).SingleOrDefaultAsync(token);
                if (order is null) return new(action, false, L("Order unavailable.", "الطلب غير متاح."));
                return new(action, true, L("Delivery details retrieved.", "تم جلب تفاصيل التوصيل."),
                    new AIPharmacyDelivery(id, order.DeliveryAddressSnapshot, order.DeliveryCategory switch {
                        "Nearby" => L("Nearby", "قريب"), "SameCity" => L("Same city", "المدينة نفسها"),
                        "Far" => L("Far", "بعيد"), _ => null },
                        order.DeliveryDistanceKm.HasValue ? order.DeliveryDistanceKm.Value.ToString("0.##", CultureInfo.InvariantCulture) + L(" km", " كم") : null,
                        order.DeliveryFee.HasValue ? Money(order.DeliveryFee.Value) : null,
                        AIPharmacyIntent.MapUrl(order.DeliveryLatitude, order.DeliveryLongitude)));
            }
            if (section == "inventory")
            {
                if (period is not ("all" or "today"))
                    return new(action, true, L("Historical inventory snapshots are not available.", "لا تتوفر سجلات تاريخية لكميات المخزون."),
                        Array.Empty<AIWorkspaceRow>());
                var meds = from m in db.Set<PharmacyMedicine>().AsNoTracking()
                    join medicine in db.Set<Medicine>().AsNoTracking() on m.MedicineID equals medicine.MedicineID
                    where m.PharmacyID == pharmacyId && medicine.IsActive
                    select new { m.PharmacyMedicineID, medicine.MedicineID, medicine.MedicineName, medicine.Strength, m.UnitPrice, m.IsListed, medicine.IsActive,
                        quantity = db.Set<InventoryBatch>().Where(b => b.PharmacyMedicineID == m.PharmacyMedicineID).Sum(b => (int?)b.QuantityAvailable) ?? 0,
                        usable = db.Set<InventoryBatch>().Where(b => b.PharmacyMedicineID == m.PharmacyMedicineID && b.ExpiresAt >= DateOnly.FromDateTime(today)).Sum(b => (int?)b.QuantityAvailable) ?? 0 };
                if (filter == "low") meds = meds.Where(m => m.usable > 0 && m.usable <= 5);
                if (filter == "out") meds = meds.Where(m => m.usable == 0);
                if (AIQueryFilters.Stock(p) is { } stock)
                {
                    var n = stock.Quantity;
                    meds = stock.Operator switch {
                        "lt" => meds.Where(m => m.usable < n), "le" => meds.Where(m => m.usable <= n),
                        "gt" => meds.Where(m => m.usable > n), "ge" => meds.Where(m => m.usable >= n),
                        _ => meds.Where(m => m.usable == n) };
                }
                var metric = Param(p, "inventoryMetric");
                if (metric == "types" && query.Length == 0)
                {
                    var typeCount = await meds.Select(m => m.MedicineID).Distinct().CountAsync(token);
                    return Rows([new AIWorkspaceRow(L("Medication types", "أنواع الأدوية"), [typeCount.ToString(CultureInfo.InvariantCulture)])]);
                }
                if (metric is "min" or "max")
                {
                    meds = meds.Where(m => m.IsListed && m.usable > 0);
                    var extreme = metric == "min" ? await meds.MinAsync(m => (decimal?)m.UnitPrice, token)
                        : await meds.MaxAsync(m => (decimal?)m.UnitPrice, token);
                    if (!extreme.HasValue) return Rows([]);
                    meds = meds.Where(m => m.UnitPrice == extreme.Value);
                }
                var matching = (await meds.OrderBy(m => m.MedicineName).ToListAsync(token))
                    .Where(m => query == "" || PharmacySearchService.MatchesInventory(m.MedicineName + " " + m.Strength, query))
                    .ToArray();
                var rows = matching.Take(metric is "min" or "max" ? int.MaxValue : 50).ToArray();
                if (p.TryGetProperty("inventoryQuantity", out var quantityRequest) && quantityRequest.ValueKind == JsonValueKind.True && rows.Length == 1)
                    return new(action, true, L($"{rows[0].MedicineName}: {rows[0].usable} units in stock.",
                        $"{rows[0].MedicineName}: الكمية المتوفرة في المخزون {rows[0].usable} وحدة."), 
                        new AIWorkspaceRow[] { new(rows[0].MedicineName, [Field("Quantity", "الكمية", rows[0].usable.ToString(CultureInfo.InvariantCulture))]) });
                var result = Rows(rows.Select(m => {
                    var lines = new List<string> { "#" + m.PharmacyMedicineID, Field("Price", "السعر", Money(m.UnitPrice)),
                        Field("Quantity", "الكمية", m.quantity.ToString(CultureInfo.InvariantCulture)) };
                    if (m.usable != m.quantity) lines.Add(Field("Unexpired quantity", "الكمية غير المنتهية", m.usable.ToString(CultureInfo.InvariantCulture)));
                    lines.Add(m.IsListed && m.usable > 0 ? L("Available", "متوفر") : L("Unavailable", "غير متوفر"));
                    return new AIWorkspaceRow(m.MedicineName + (string.IsNullOrWhiteSpace(m.Strength) ? "" : " · " + m.Strength), lines.ToArray());
                }));
                if (AIQueryFilters.Stock(p) is not null)
                    return result with { Message = L($"Matching medications: {matching.Length}", $"عدد الأدوية المطابقة: {matching.Length}") };
                return result;
            }
            if (section == "finance") return await WorkspaceFinanceAsync(action, "pharmacy", userId, ar, start, end, token, Param(p, "financeMetric", "summary"));
            if (section == "sales")
            {
                var eligible = db.Set<PharmacyOrder>().AsNoTracking().Where(o => o.PharmacyID == pharmacyId &&
                    (o.Status == "Completed" || o.Status == "Delivered") &&
                    !db.Set<Payment>().Any(p => p.PharmacyOrderID == o.PharmacyOrderID && (p.Status == "Refunded" || p.Status == "Reversed")));
                var utcStart = AIWorkspaceDates.ToUtc(start);
                var utcEnd = AIWorkspaceDates.ToUtc(end);
                if (utcStart.HasValue) eligible = eligible.Where(o => (o.DeliveredAt ?? o.CreatedAt) >= utcStart.Value);
                if (utcEnd.HasValue) eligible = eligible.Where(o => (o.DeliveredAt ?? o.CreatedAt) < utcEnd.Value);
                var grouped = from i in db.Set<PharmacyOrderItem>().AsNoTracking()
                    join o in eligible on i.PharmacyOrderID equals o.PharmacyOrderID
                    join m in db.Set<PharmacyMedicine>().AsNoTracking() on i.PharmacyMedicineID equals m.PharmacyMedicineID
                    join med in db.Set<Medicine>().AsNoTracking() on m.MedicineID equals med.MedicineID
                    where m.PharmacyID == pharmacyId
                    group i by new { med.MedicineID, med.MedicineName, med.Strength } into g
                    select new { g.Key.MedicineName, g.Key.Strength, quantity = g.Sum(i => i.Quantity), amount = g.Sum(i => i.UnitPriceAtOrder * i.Quantity) };
                var total = await grouped.SumAsync(g => (int?)g.quantity, token) ?? 0;
                var amount = await grouped.SumAsync(g => (decimal?)g.amount, token) ?? 0;
                var salesMetric = Param(p, "salesMetric", "summary");
                if (salesMetric == "units")
                {
                    var (enPeriod, arPeriod) = period switch {
                        "today" => ("today", "اليوم"), "week" => ("this week", "هاد الأسبوع"),
                        "month" => ("this month", "هاد الشهر"), "previousMonth" => ("last month", "الشهر الماضي"),
                        "previousWeek" => ("last week", "الأسبوع الماضي"), _ => ("in the requested period", "في الفترة المطلوبة") };
                    return new(action, true, L($"You sold {total} medication units {enPeriod}.",
                        $"بعت {total} وحدات دواء {arPeriod}."), new AIWorkspaceRow[] {
                        new(L("Units sold", "الوحدات المباعة"), [total.ToString(CultureInfo.InvariantCulture)]) });
                }
                if (salesMetric == "top")
                {
                    var highest = await grouped.MaxAsync(g => (int?)g.quantity, token);
                    if (!highest.HasValue) return Rows([]);
                    var best = await grouped.Where(g => g.quantity == highest.Value).OrderBy(g => g.MedicineName).ToListAsync(token);
                    return Rows(best.Select(g => new AIWorkspaceRow(g.MedicineName + (string.IsNullOrWhiteSpace(g.Strength) ? "" : " · " + g.Strength),
                        [Field("Sold", "المباع", g.quantity.ToString(CultureInfo.InvariantCulture))])));
                }
                var sales = await grouped.OrderByDescending(g => g.quantity).ThenBy(g => g.MedicineName).Take(20).ToListAsync(token);
                var rows = new List<AIWorkspaceRow> { new(L("Sales summary", "ملخص المبيعات"),
                    [Field("Units sold", "الوحدات المباعة", total.ToString(CultureInfo.InvariantCulture)), Field("Medicine sales", "قيمة الأدوية المباعة", Money(amount))]) };
                rows.AddRange(sales.Select(s => new AIWorkspaceRow(s.MedicineName + (string.IsNullOrWhiteSpace(s.Strength) ? "" : " · " + s.Strength),
                    [Field("Sold", "المباع", s.quantity.ToString(CultureInfo.InvariantCulture)), Field("Sales", "قيمة المبيعات", Money(s.amount))])));
                return Rows(rows);
            }
            if (section != "orders") throw new ArgumentException("Unknown pharmacy section.");
            var orders = db.Set<PharmacyOrder>().AsNoTracking().Where(o => o.PharmacyID == pharmacyId);
            if (filter.Length > 0) orders = orders.Where(o => o.Status == filter);
            if (start.HasValue) orders = orders.Where(o => o.CreatedAt >= AIWorkspaceDates.ToUtc(start)!.Value);
            if (end.HasValue) orders = orders.Where(o => o.CreatedAt < AIWorkspaceDates.ToUtc(end)!.Value);
            var count = await orders.CountAsync(token);
            var orows = await orders.OrderByDescending(o => o.PharmacyOrderID).Take(50)
                .Select(o => new { o.PharmacyOrderID, o.Status, o.TotalAmount, o.CreatedAt }).ToListAsync(token);
            return new(action, true, L($"Matching pharmacy orders: {count}", $"عدد طلبات الصيدلية المطابقة: {count}"), orows.Select(o => new AIWorkspaceRow("#" + o.PharmacyOrderID, [
                o.Status == "Out for Delivery" ? L("Ready for Pickup", "جاهز للاستلام") : Status(o.Status),
                Money(o.TotalAmount), WorkspaceDate(o.CreatedAt, ar, true)])).ToArray());
        }
        if (action == "AdminWorkspace")
        {
            if (section == "analytics")
                return await AdminAnalyticsAsync(p, ar, start, end, token);
            return await AdminWorkspaceAsync(section, ar, query, filter, start, end, p, userId, token);
        }
        throw new ArgumentException("Unknown workspace action.");
    }

    private async Task<AIActionResult> WorkspaceFinanceAsync(string action, string role, int userId, bool ar,
        DateTime? start, DateTime? end, CancellationToken token, string metric = "summary", string commissionType = "")
    {
        var s = await financial.SummarizeWorkspaceAsync(role, userId, start, end, token);
        string F(string en, string arabic, decimal amount) => Local(ar, en, arabic) + ": " + WorkspaceMoney(amount, ar);
        AIActionResult Answer(string title, params string[] lines) => new(action, true, Local(ar, "Financial figures retrieved.", "تم جلب البيانات المالية."),
            new AIWorkspaceRow[] { new(title, lines) });
        var platform = role == "admin" ? await financial.PlatformRevenueAsync(start, end, token) : null;
        if (metric == "aiRevenue" && platform is not null)
            return Answer(Local(ar, "AI subscription revenue", "إيرادات اشتراكات الذكاء الاصطناعي"),
                F("Verified AI subscription payments", "مدفوعات اشتراكات الذكاء الاصطناعي المؤكدة", platform.AiSubscriptions));
        if (metric is "commission" or "commissionRate")
        {
            var types = role switch { "doctor" => new[] { "Appointment" }, "nurse" => ["Care"],
                "pharmacy" => ["Pharmacy"], "admin" => ["Appointment", "Care", "Pharmacy", "Store"], _ => Array.Empty<string>() };
            if (role == "admin" && commissionType is "Appointment" or "Care" or "Pharmacy" or "Store")
                types = [commissionType];
            var lines = new List<string>();
            foreach (var type in types)
            {
                var rate = await financial.CommissionRateAsync(type, role == "admin" ? null : userId, token);
                var label = type switch { "Appointment" => Local(ar, "Appointments", "المواعيد"), "Care" => Local(ar, "Care", "الرعاية"),
                    "Pharmacy" => Local(ar, "Pharmacy", "الصيدلية"), _ => Local(ar, "Store", "المتجر") };
                lines.Add((role == "admin" ? Local(ar, "Current default rate", "النسبة الافتراضية الحالية") :
                    Local(ar, "Current rate", "النسبة الحالية")) + " · " + label + ": " + rate.ToString("0.##", CultureInfo.InvariantCulture) + "%");
            }
            if (metric == "commissionRate") return Answer(Local(ar, "Commission rates", "نسب العمولة"), lines.ToArray());
            if (role == "admin")
            {
                if (commissionType == "Store")
                    lines.Add(Local(ar, "Store sales are recorded separately from provider commissions.", "تُسجل مبيعات المتجر بشكل منفصل عن عمولات مقدمي الخدمات."));
                else
                {
                    var ledger = await financial.CommissionLedgerAsync(commissionType, start, end, token);
                    lines.Add(F("Recorded commission on payments", "العمولة المسجلة على المدفوعات", ledger.Amount));
                    if (ledger.Missing > 0) lines.Add(Local(ar, "Some payments have no recorded commission.", "بعض المدفوعات لا تتضمن عمولة مسجلة."));
                }
            }
            else
            {
                lines.Add(F("Commission on completed services in profile", "عمولة الخدمات المكتملة حسب الملف", s.EstimatedCommission));
                if (metric == "commission" && s.RecordedCommission > 0)
                    lines.Add(F("Recorded payment commissions", "عمولات المدفوعات المسجلة", s.RecordedCommission));
            }
            return Answer(Local(ar, "Commission", "العمولة"), lines.ToArray());
        }
        if (metric == "received" && role is "admin" or "pharmacy") return Answer(Local(ar, "Collected payments", "المدفوعات المحصلة"),
            F("Collected by payment date", "المحصل حسب تاريخ الدفع", platform?.Collected ?? s.Collected));
        if (metric == "received" && role is "doctor" or "nurse")
        {
            // The provider profile defines earned amounts from completed services,
            // after the configured commission. A deposit is not that amount.
            return Answer(Local(ar, "Profile earnings", "أرباح الملف"),
                F(role == "doctor" ? "Earnings from completed visits" : "Earnings from completed services",
                  role == "doctor" ? "المبلغ المستلم بعد إتمام الزيارات" : "المبلغ المستلم بعد إتمام الخدمات", s.EstimatedNet));
        }
        if (metric == "earnings")
        {
            if (role == "admin")
            {
                var lines = new List<string> { F("Recorded platform revenue", "إيرادات المنصة المسجلة", platform!.Total) };
                if (platform.PaymentsWithoutCommission > 0) lines.Add(Local(ar,
                    "Some provider payments have no commission record; total may be incomplete.",
                    "بعض مدفوعات مقدمي الخدمات بلا سجل عمولة، لذا قد يكون الإجمالي غير مكتمل."));
                return Answer(Local(ar, "Platform revenue", "إيرادات المنصة"), lines.ToArray());
            }
            if (role == "pharmacy")
            {
                return Answer(Local(ar, "Pharmacy earnings", "إيرادات الصيدلية"),
                    F("Pharmacy revenue before costs in profile", "صافي إيرادات الصيدلية قبل التكاليف حسب الملف", s.EstimatedNet),
                    Local(ar, "Actual net profit and cash collected outside Nabda are not recorded here.",
                        "صافي الربح الفعلي والنقد المحصل خارج نبضة غير مسجلين هنا."));
            }
            return Answer(Local(ar, "Net earnings", "صافي الأرباح"),
                F("Net from completed services in profile", "صافي الخدمات المكتملة حسب الملف", s.EstimatedNet));
        }
        if (metric == "collected") return Answer(Local(ar, "Collected payments", "المدفوعات المحصلة"),
            F("Collected by payment date", "المحصل حسب تاريخ الدفع", s.Collected));
        if (metric == "balance") return Answer(Local(ar, "Outstanding balance", "الرصيد المتبقي"),
            F("Remaining on records in the period after recorded payments", "المتبقي على سجلات الفترة بعد المدفوعات المسجلة", s.Outstanding));
        if (metric == "pending") return Answer(Local(ar, "Pending payments", "المدفوعات المعلقة"),
            F("Pending by creation date", "المعلق حسب تاريخ الإنشاء", s.Pending));
        if (role == "admin" && platform is not null)
        {
            var lines = new List<string> {
                F("Total platform revenue", "إجمالي إيرادات المنصة", platform.Total),
                F("Platform commissions", "عمولات المنصة", platform.Commissions),
                F("Store sales revenue", "إيرادات مبيعات المتجر", platform.StoreSales),
                F("AI subscription revenue", "إيرادات اشتراكات الذكاء الاصطناعي", platform.AiSubscriptions),
                F("Collected payments", "المدفوعات المحصلة", platform.Collected),
                F("Pending payments", "المدفوعات المعلقة", platform.Pending),
                F("Refunded payments", "المدفوعات المستردة", platform.Refunded) };
            if (platform.PaymentsWithoutCommission > 0) lines.Add(Local(ar,
                "Some provider payments have no commission record; total may be incomplete.",
                "بعض مدفوعات مقدمي الخدمات بلا سجل عمولة، لذا قد يكون الإجمالي غير مكتمل."));
            return Answer(Local(ar, "Platform revenue summary", "ملخص إيرادات المنصة"), lines.ToArray());
        }
        if (role == "pharmacy")
            return new(action, true, Local(ar, "Financial summary retrieved.", "تم جلب الملخص المالي."),
                new AIWorkspaceRow[] { new(Local(ar, "Pharmacy financial summary", "الملخص المالي للصيدلية"), [
                    F("Non-cancelled order value", "قيمة الطلبات غير الملغاة", s.Value),
                    F("Gross completed order value including delivery", "إجمالي قيمة الطلبات المكتملة مع التوصيل", s.CompletedValue),
                    F("Estimated platform commission charged to customer", "عمولة المنصة المقدرة على العميل", s.EstimatedCommission),
                    F("Pharmacy net earnings before costs", "صافي إيرادات الصيدلية قبل التكاليف", s.EstimatedNet),
                    F("Collected payments", "المدفوعات المحصلة", s.Collected),
                    F("Outstanding balance", "الرصيد المتبقي على الطلبات", s.Outstanding),
                    F("Pending payments", "المدفوعات المعلقة", s.Pending),
                    F("Recorded commission", "العمولة المسجلة", s.RecordedCommission)]) });
        return new(action, true, Local(ar, "Financial summary retrieved.", "تم جلب الملخص المالي."), new AIWorkspaceRow[] {
            new(Local(ar, "Financial summary", "الملخص المالي"), [
                F("Service value", "قيمة الخدمات غير الملغاة", s.Value), F("Completed value", "قيمة الخدمات المكتملة", s.CompletedValue),
                F("Estimated commission on completed services", "العمولة المقدرة للخدمات المكتملة", s.EstimatedCommission),
                F("Estimated provider net", "صافي مقدم الخدمة المقدر", s.EstimatedNet),
                F("Collected payments", "المدفوعات المحصلة حسب تاريخ الدفع", s.Collected), F("Outstanding balance", "الرصيد المتبقي", s.Outstanding),
                F("Pending payments", "المدفوعات المعلقة", s.Pending), F("Recorded commission", "العمولة المسجلة", s.RecordedCommission)]) });
    }

    private async Task<AIActionResult> AdminWorkspaceAsync(string section, bool ar, string query, string filter,
        DateTime? start, DateTime? end, JsonElement parameters, int userId, CancellationToken token)
    {
        const string action = "AdminWorkspace";
        string L(string en, string arabic) => Local(ar, en, arabic);
        string F(string en, string arabic, object value) => L(en, arabic) + ": " + value;
        string Money(decimal value) => WorkspaceMoney(value, ar);
        string Status(string value) => WorkspaceStatus(value, ar);
        AIActionResult Rows(IEnumerable<AIWorkspaceRow> rows) => new(action, true, L("Records retrieved.", "تم جلب السجلات."), rows.ToArray());
        if (section == "overview" || section == "issues")
        {
            var pending = await db.Set<ProfessionalApplication>().CountAsync(a => a.Status == "Pending Verification", token);
            var low = await db.Products.CountAsync(p => p.IsActive && p.StockQuantity <= 5, token);
            var failed = await db.Set<Payment>().CountAsync(p => p.Status == "Failed", token);
            var unread = await db.Set<ContactMessage>().CountAsync(m => !m.IsRead, token);
            var issues = new AIWorkspaceRow(L("Items to review", "عناصر تحتاج مراجعة"), [
                F("Pending applications", "طلبات التحقق المعلقة", pending), F("Low or out of stock products (5 or fewer)", "منتجات مخزونها 5 أو أقل", low),
                F("Failed payments", "مدفوعات فاشلة", failed), F("Unread contact messages", "رسائل تواصل غير مقروءة", unread)]);
            if (section == "issues") return Rows([issues]);
            var payments = db.Set<Payment>().AsNoTracking().Where(p => p.Status == "Succeeded");
            if (start.HasValue) payments = payments.Where(p => p.PaidAt >= AIWorkspaceDates.ToUtc(start)!.Value);
            if (end.HasValue) payments = payments.Where(p => p.PaidAt < AIWorkspaceDates.ToUtc(end)!.Value);
            var revenue = await payments.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
            var commission = await (from c in db.Set<Commission>().AsNoTracking() join p in payments on c.PaymentID equals p.PaymentID
                select (decimal?)c.CommissionAmount).SumAsync(token) ?? 0;
            return Rows([new(L("Platform overview", "نظرة عامة على المنصة"), [
                F("Users", "المستخدمون", await db.Users.CountAsync(token)),
                F("Doctors", "الأطباء", await db.Set<DoctorProfile>().CountAsync(token)),
                F("Nurses", "الممرضون", await db.Set<NurseProfile>().CountAsync(token)),
                F("Pharmacies", "الصيدليات", await db.Set<Pharmacy>().CountAsync(token)),
                F("Verified payments", "المدفوعات المؤكدة", Money(revenue)), F("Commission", "العمولة", Money(commission))]), issues]);
        }
        if (section == "compare")
        {
            if (!start.HasValue || !end.HasValue) throw new ArgumentException("Specify the date ranges.");
            // With one range, compare it with the immediately preceding equal-length range.
            var firstStart = start.Value;
            var firstEnd = end.Value;
            var secondStart = firstStart - (firstEnd - firstStart);
            var secondEnd = firstStart;
            var compareFrom = Param(parameters, "compareFrom");
            var compareTo = Param(parameters, "compareTo");
            if (compareFrom.Length > 0 || compareTo.Length > 0)
            {
                if (!DateTime.TryParseExact(compareFrom, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out secondStart) ||
                    !DateTime.TryParseExact(compareTo, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var last) ||
                    last < secondStart || (last - secondStart).TotalDays > 366)
                    throw new ArgumentException("Choose a valid second date range.");
                secondEnd = last.AddDays(1);
            }
            var request = db.Set<Payment>().AsNoTracking();
            var rows = new List<AIWorkspaceRow>();
            foreach (var (from, to) in new[] { (firstStart, firstEnd), (secondStart, secondEnd) })
            {
                var utcFrom = AIWorkspaceDates.ToUtc(from)!.Value;
                var utcTo = AIWorkspaceDates.ToUtc(to)!.Value;
                var payments = request.Where(p => p.Status == "Succeeded" && p.PaidAt >= utcFrom && p.PaidAt < utcTo);
                var gross = await payments.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
                var commissions = await (from c in db.Set<Commission>().AsNoTracking()
                    join p in payments on c.PaymentID equals p.PaymentID select (decimal?)c.CommissionAmount).SumAsync(token) ?? 0;
                rows.Add(new($"{from:yyyy-MM-dd} – {to.AddDays(-1):yyyy-MM-dd}", [
                    F("Appointments", "المواعيد", await db.Set<Appointment>().CountAsync(a => a.CreatedAt >= utcFrom && a.CreatedAt < utcTo, token)),
                    F("Care requests", "طلبات الرعاية", await db.Set<CareRequest>().CountAsync(a => a.CreatedAt >= utcFrom && a.CreatedAt < utcTo, token)),
                    F("Pharmacy orders", "طلبات الصيدلية", await db.Set<PharmacyOrder>().CountAsync(a => a.CreatedAt >= utcFrom && a.CreatedAt < utcTo, token)),
                    F("Store orders", "طلبات المتجر", await db.StoreOrders.CountAsync(a => a.CreatedAt >= utcFrom && a.CreatedAt < utcTo, token)),
                    F("Verified payments", "المدفوعات المؤكدة", Money(gross)), F("Commission", "العمولة", Money(commissions))]));
            }
            return Rows(rows);
        }
        if (section == "users")
        {
            var users = db.Users.AsNoTracking().Where(u => query == "" || u.FullName.Contains(query) || u.Email.Contains(query));
            var role = Param(parameters, "roleFilter");
            if (role is "Patient" or "Doctor" or "Nurse" or "Pharmacy" or "Admin") users = users.Where(u => u.Role.RoleName == role);
            var rows = await users.OrderByDescending(u => u.UserId).Take(50)
                .Select(u => new { u.UserId, u.FullName, role = u.Role.RoleName, u.IsActive }).ToListAsync(token);
            return Rows(rows.Select(u => new AIWorkspaceRow(u.FullName, ["#" + u.UserId, WorkspaceRole(u.role, ar), u.IsActive ? L("Active", "نشط") : L("Inactive", "غير نشط")])));
        }
        if (section == "applications")
        {
            var role = Param(parameters, "roleFilter");
            var apps = await (from a in db.Set<ProfessionalApplication>().AsNoTracking()
                join u in db.Users.AsNoTracking() on a.UserID equals u.UserId
                join r in db.Roles.AsNoTracking() on a.RequestedRoleID equals r.RoleId
                where a.Status == "Pending Verification" && (query == "" || u.FullName.Contains(query)) &&
                    (role == "" || r.RoleName == role)
                orderby a.ApplicationID descending
                select new { a.ApplicationID, u.FullName, role = r.RoleName, a.Status, a.LicenseNumber, a.LicenseExpiresAt }).Take(50).ToListAsync(token);
            var ids = apps.Select(a => a.ApplicationID).ToArray();
            var docs = await db.Set<Document>().AsNoTracking().Where(d => ids.Contains(d.ApplicationID))
                .Select(d => new { d.ApplicationID, d.DocumentType }).ToListAsync(token);
            return Rows(apps.Select(a => {
                string[] required = a.role.ToLowerInvariant() switch {
                    "nurse" => ["nursingDegree", "practiceLicense", "proofOfIdentity"],
                    "pharmacy" => ["pharmacyLicense", "pharmacistLicense", "proofOfIdentity"], _ => [] };
                var uploaded = docs.Where(d => d.ApplicationID == a.ApplicationID).Select(d => d.DocumentType).ToHashSet(StringComparer.OrdinalIgnoreCase);
                var missing = required.Where(d => !uploaded.Contains(d)).ToArray();
                return new AIWorkspaceRow("#" + a.ApplicationID + " · " + a.FullName, [WorkspaceRole(a.role, ar), Status(a.Status),
                    F("License expiry", "انتهاء الترخيص", a.LicenseExpiresAt?.ToString("yyyy-MM-dd") ?? "—"),
                    F("Missing required documents", "المستندات المطلوبة الناقصة", missing.Length > 0 ? string.Join(", ", missing) :
                        uploaded.Count == 0 ? L("No documents uploaded", "لم ترفع مستندات") : L("None detected", "لم يكتشف نقص"))]);
            }));
        }
        if (section == "workflows")
        {
            var a = db.Set<Appointment>().AsNoTracking();
            var c = db.Set<CareRequest>().AsNoTracking();
            var p = db.Set<PharmacyOrder>().AsNoTracking();
            var s = db.StoreOrders.AsNoTracking();
            if (start.HasValue) { var utc = AIWorkspaceDates.ToUtc(start)!.Value; a = a.Where(x => x.CreatedAt >= utc); c = c.Where(x => x.CreatedAt >= utc); p = p.Where(x => x.CreatedAt >= utc); s = s.Where(x => x.CreatedAt >= utc); }
            if (end.HasValue) { var utc = AIWorkspaceDates.ToUtc(end)!.Value; a = a.Where(x => x.CreatedAt < utc); c = c.Where(x => x.CreatedAt < utc); p = p.Where(x => x.CreatedAt < utc); s = s.Where(x => x.CreatedAt < utc); }
            var result = new List<AIWorkspaceRow>();
            foreach (var x in await a.GroupBy(x => x.Status).Select(g => new { status = g.Key, count = g.Count() }).ToListAsync(token))
                result.Add(new(L("Appointments", "المواعيد") + " · " + Status(x.status), [x.count.ToString()]));
            foreach (var x in await c.GroupBy(x => x.Status).Select(g => new { status = g.Key, count = g.Count() }).ToListAsync(token))
                result.Add(new(L("Care requests", "طلبات الرعاية") + " · " + Status(x.status), [x.count.ToString()]));
            foreach (var x in await p.GroupBy(x => x.Status).Select(g => new { status = g.Key, count = g.Count() }).ToListAsync(token))
                result.Add(new(L("Pharmacy orders", "طلبات الصيدلية") + " · " + Status(x.status), [x.count.ToString()]));
            foreach (var x in await s.GroupBy(x => x.Status).Select(g => new { status = g.Key, count = g.Count() }).ToListAsync(token))
                result.Add(new(L("Store orders", "طلبات المتجر") + " · " + Status(x.status), [x.count.ToString()]));
            return Rows(result);
        }
        if (section == "products")
        {
            var products = db.Products.AsNoTracking().Where(p => query == "" || p.ProductName.Contains(query));
            if (filter == "low") products = products.Where(p => p.IsActive && p.StockQuantity > 0 && p.StockQuantity <= 5);
            if (filter == "out") products = products.Where(p => p.IsActive && p.StockQuantity == 0);
            var rows = await products.OrderBy(p => p.ProductName).Take(50)
                .Select(p => new { p.ProductId, p.ProductName, p.UnitPrice, p.StockQuantity, p.IsActive }).ToListAsync(token);
            return Rows(rows.Select(p => new AIWorkspaceRow(p.ProductName, ["#" + p.ProductId, Money(p.UnitPrice),
                F("Stock", "المخزون", p.StockQuantity), p.IsActive ? L("Active", "نشط") : L("Inactive", "غير نشط")])));
        }
        if (section == "invoices")
        {
            var invoices = from p in db.Set<Payment>().AsNoTracking()
                join u in db.Users.AsNoTracking() on p.UserID equals u.UserId
                where p.Status == "Succeeded" && p.PaidAt != null
                    && (!start.HasValue || p.PaidAt >= AIWorkspaceDates.ToUtc(start)) && (!end.HasValue || p.PaidAt < AIWorkspaceDates.ToUtc(end))
                orderby p.PaidAt descending
                select new { p.PaymentID, p.Amount, p.PaidAt, u.FullName };
            var rows = await invoices.Take(50).ToListAsync(token);
            return Rows(rows.Select(p => new AIWorkspaceRow($"INV-{p.PaymentID:D5}", [p.FullName, Money(p.Amount), WorkspaceDate(p.PaidAt!.Value, ar, true)])));
        }
        if (section == "payments" || section == "finance")
        {
            var payments = db.Set<Payment>().AsNoTracking();
            if (section == "finance") return await WorkspaceFinanceAsync(action, "admin", userId, ar, start, end, token,
                Param(parameters, "financeMetric", "summary"));
            if (start.HasValue) payments = payments.Where(p => p.CreatedAt >= AIWorkspaceDates.ToUtc(start)!.Value);
            if (end.HasValue) payments = payments.Where(p => p.CreatedAt < AIWorkspaceDates.ToUtc(end)!.Value);
            if (filter is "Pending" or "Failed" or "Succeeded" or "Processing") payments = payments.Where(p => p.Status == filter);
            var rows = await payments.OrderByDescending(p => p.PaymentID).Take(50)
                .Select(p => new { p.PaymentID, p.Amount, p.Status, p.CreatedAt }).ToListAsync(token);
            return Rows(rows.Select(p => new AIWorkspaceRow("PAY-" + p.PaymentID, [Money(p.Amount), Status(p.Status), WorkspaceDate(p.CreatedAt, ar, true)])));
        }
        if (section == "contacts" || section == "reply")
        {
            var messages = db.Set<ContactMessage>().AsNoTracking();
            if (section == "reply")
            {
                // Draft only. Sending remains in the existing admin contact workflow.
                if (!int.TryParse(query, out var id) || id <= 0) throw new ArgumentException("Provide a contact message ID.");
                var expectedType = Param(parameters, "contactType");
                if (expectedType is "Complaint" or "Inquiry" or "Suggestion" or "Feedback")
                    messages = messages.Where(m => m.Type == expectedType);
                var item = await messages.Where(m => m.Id == id).Select(m => new { m.Id, m.Type, m.Subject, m.Body }).SingleOrDefaultAsync(token)
                    ?? throw new ArgumentException("Contact message not found.");
                // The message is untrusted data. Classify it into a fixed topic
                // and include only a bounded subject in the draft.
                var subject = string.Join(" ", item.Subject.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
                if (subject.Length > 100) subject = subject[..100] + "…";
                var topic = string.IsNullOrWhiteSpace(subject) ? "" : L(" regarding ", " بخصوص ") + "«" + subject + "»";
                var draftTopic = AIContactIntent.DraftTopic(item.Subject, item.Body);
                var review = draftTopic switch {
                    "payment" => L("We will review the payment details you mentioned.", "سنراجع تفاصيل الدفع التي ذكرتها."),
                    "booking" => L("We will review the appointment and booking details.", "سنراجع تفاصيل الموعد والحجز."),
                    "delivery" => L("We will review the order and delivery details.", "سنراجع تفاصيل الطلب والتوصيل."),
                    "account" => L("We will review the account or access issue you reported.", "سنراجع مشكلة الحساب أو الدخول التي أبلغتنا عنها."),
                    _ => L("We will review your message and follow up with an update.", "سنراجع رسالتك ونتواصل معك بالمستجدات.")
                };
                var draft = item.Type switch {
                    "Complaint" => L("Thank you for contacting Nabda", "شكراً لتواصلك مع نبضة") + topic +
                        L(". We are sorry for the difficulty you experienced. ", ". نأسف للصعوبة التي واجهتها. ") + review,
                    "Suggestion" => L("Thank you for your suggestion. We appreciate the time you took to share it and will review it with the team.",
                        "شكراً على اقتراحك. نقدر الوقت الذي خصصته لمشاركته وسنراجعه مع الفريق."),
                    "Feedback" => L("Thank you for sharing your feedback with Nabda. We appreciate hearing about your experience.",
                        "شكراً لمشاركة ملاحظاتك مع نبضة. نقدر اهتمامك وإخبارنا بتجربتك."),
                    _ => L("Thank you for contacting Nabda", "شكراً لتواصلك مع نبضة") + topic +
                        L(". We received your inquiry. ", ". استلمنا استفسارك. ") +
                        (draftTopic == "general" ? L("We will follow up if we need more information.", "سنتواصل معك إذا احتجنا إلى معلومات إضافية.") : review)
                };
                return Rows([new("#" + item.Id, [L("Suggested reply for review", "رد مقترح للمراجعة"),
                    draft])]);
            }
            var counts = await messages.GroupBy(m => m.Type).Select(g => new { type = g.Key, count = g.Count() }).ToListAsync(token);
            return Rows(counts.Select(m => new AIWorkspaceRow(m.type, [F("Messages", "الرسائل", m.count)])));
        }
        if (section == "usage")
        {
            var users = await db.Set<AIUsage>().AsNoTracking().CountAsync(token);
            var sends = await db.Set<AIUsage>().AsNoTracking().SumAsync(u => (int?)u.FreeSendsUsed, token) ?? 0;
            var paid = await db.Set<AIUsage>().AsNoTracking().CountAsync(u => u.PaidAccessExpiresAt > DateTime.UtcNow, token);
            return Rows([new(L("AI usage", "استخدام المساعد"), [F("Users with usage records", "مستخدمون لديهم سجل استخدام", users),
                F("Free attempts used", "المحاولات المجانية المستخدمة", sends), F("Active paid access", "اشتراكات مفعلة", paid)])]);
        }
        throw new ArgumentException("Unknown admin section.");
    }
}
