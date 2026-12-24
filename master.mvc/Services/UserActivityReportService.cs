using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed record ReportPeriod(DateTime? Start, DateTime? End, string Label)
{
    public DateTime? UtcStart => AIWorkspaceDates.ToUtc(Start);
    public DateTime? UtcEnd => AIWorkspaceDates.ToUtc(End);
    public static ReportPeriod Create(string? period, DateOnly? from, DateOnly? to)
    {
        if (period == "custom")
        {
            if (!from.HasValue || !to.HasValue || to < from || to == DateOnly.MaxValue)
                throw new ArgumentException("A valid inclusive date range is required.");
            return new(from.Value.ToDateTime(TimeOnly.MinValue), to.Value.AddDays(1).ToDateTime(TimeOnly.MinValue), $"{from:yyyy-MM-dd} – {to:yyyy-MM-dd}");
        }
        var key = period ?? "all";
        if (key is not ("today" or "week" or "month" or "all")) throw new ArgumentException("Invalid period.");
        var (start, end) = AIWorkspaceDates.Bounds(key, AIWorkspaceDates.Today);
        return new(start, end, key);
    }
}
public sealed record ReportAccount
{
    public int Id { get; init; }
    public string Name { get; init; } = "";
    public string Email { get; init; } = "";
    public bool Active { get; init; }
    public DateTime Registered { get; init; }
    public string? Approval { get; init; }
}
public sealed record ReportPage(int Total, int Page, int PageSize, List<ReportAccount> Accounts);
public sealed record ReportTable(string Title, string[] Columns, List<string[]> Rows);
public sealed record UserActivityReport(string Category, ReportAccount Account, string Period, DateTime GeneratedAt,
    Dictionary<string,string> Summary, List<ReportTable> Tables);

public sealed class UserActivityReportService(CarePlusDbContext db, FinancialProjectionService finance)
{
    public static string Role(string category) => category.ToLowerInvariant() switch {
        "doctors" => "Doctor", "nurses" => "Nurse", "pharmacies" => "Pharmacy", "patients" => "Patient",
        _ => throw new ArgumentException("Invalid report category.") };
    private static string L(bool ar, string en, string arabic) => ar ? arabic : en;
    private static string Money(decimal value) => value.ToString("0.00", CultureInfo.InvariantCulture) + " JOD";
    private static string N(int value) => value.ToString(CultureInfo.InvariantCulture);
    private static string Date(DateTime? value, bool utc = false) => value.HasValue
        ? (utc ? TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(value.Value, DateTimeKind.Utc), AIWorkspaceDates.Jordan) : value.Value).ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture) : "—";
    private IQueryable<ReportAccount> Accounts(string category, string? search, string? status)
    {
        var role = Role(category);
        // New professionals remain inactive Patient accounts until approval.
        // Include their latest requested role so drafts and pending applications
        // appear in the appropriate professional category.
        var q = db.Users.AsNoTracking().Where(u =>
            (u.Role.RoleName == role && (role != "Patient" || !db.Set<ProfessionalApplication>().Any(a =>
                a.UserID == u.UserId && db.Roles.Any(r => r.RoleId == a.RequestedRoleID &&
                    (r.RoleName == "Doctor" || r.RoleName == "Nurse" || r.RoleName == "Pharmacy"))))) ||
            (role != "Patient" && u.Role.RoleName == "Patient" &&
                (from a in db.Set<ProfessionalApplication>()
                 join r in db.Roles on a.RequestedRoleID equals r.RoleId
                 where a.UserID == u.UserId
                 orderby a.ApplicationID descending
                 select r.RoleName).FirstOrDefault() == role));
        if (!string.IsNullOrWhiteSpace(search)) {
            var term = search.Trim();
            q = q.Where(u => u.FullName.Contains(term) || u.Email.Contains(term));
        }
        if (status == "active") q = q.Where(u => u.IsActive);
        else if (status == "inactive") q = q.Where(u => !u.IsActive);
        else if (status is "Approved" or "Rejected" or "Pending Verification" or "Draft")
            q = q.Where(u => db.Set<ProfessionalApplication>().Where(a => a.UserID == u.UserId)
                .OrderByDescending(a => a.ApplicationID).Select(a => a.Status).FirstOrDefault() == status);
        else if (!string.IsNullOrEmpty(status) && status != "all") throw new ArgumentException("Invalid status.");
        return q.Select(u => new ReportAccount { Id=u.UserId, Name=u.FullName, Email=u.Email, Active=u.IsActive, Registered=u.CreatedAt,
            Approval=db.Set<ProfessionalApplication>().Where(a => a.UserID == u.UserId)
                .OrderByDescending(a => a.ApplicationID).Select(a => a.Status).FirstOrDefault() });
    }
    public async Task<ReportPage> ListAsync(string category, string? search, string? status, int page, int size, CancellationToken ct)
    {
        page = Math.Clamp(page, 1, 1000000); size = Math.Clamp(size, 1, 100);
        var q = Accounts(category, search, status);
        var total = await q.CountAsync(ct);
        var rows = await q.OrderBy(u => u.Name).ThenBy(u => u.Id).Skip((page-1)*size).Take(size).ToListAsync(ct);
        return new(total,page,size,rows);
    }
    public Task<List<ReportAccount>> AllAsync(string category, string? search, string? status, CancellationToken ct) =>
        Accounts(category,search,status).OrderBy(u => u.Name).ThenBy(u => u.Id).ToListAsync(ct);

    public async Task<UserActivityReport?> BuildAsync(string category, int id, ReportPeriod period, bool ar, CancellationToken ct)
    {
        var account = await Accounts(category,null,null).SingleOrDefaultAsync(u => u.Id == id, ct);
        if (account is null) return null;
        var role = Role(category).ToLowerInvariant();
        var tables = new List<ReportTable>();
        var summary = new Dictionary<string,string>();
        string T(string en,string arabic) => L(ar,en,arabic);
        void Table(string title, string[] columns, IEnumerable<string[]> rows) => tables.Add(new(title,columns,rows.ToList()));
        var start = period.Start; var end = period.End; var us = period.UtcStart; var ue = period.UtcEnd;
        var statusCol = T("Status","الحالة"); var dateCol = T("Date","التاريخ");
        var idCol = "ID"; var valueCol = T("Value","القيمة");
        void Counts(IEnumerable<string> statuses, string label) {
            var list = statuses.ToList(); summary[label] = N(list.Count);
            foreach (var s in new[] {"Pending","Accepted","Rejected","Cancelled","Completed"}.Concat(list).Distinct().OrderBy(s => s))
                summary[T("Status","الحالة") + " · " + Status(s,ar)] = N(list.Count(x => x == s));
        }
        if (role == "doctor") {
            var profile = await db.Set<DoctorProfile>().AsNoTracking().Where(d => d.UserID == id)
                .Select(d => new { d.DoctorID, d.ClinicName, d.ClinicAddress, d.ConsultationFee, d.IsAvailable,
                    Specialty = db.Set<Specialty>().Where(s => s.SpecialtyID == d.SpecialtyID).Select(s => s.SpecialtyName).FirstOrDefault() }).SingleOrDefaultAsync(ct);
            if (profile is not null) {
                Table(T("Professional profile","الملف المهني"),[T("Field","الحقل"),T("Value","القيمة")], [
                    [T("Specialty","التخصص"),profile.Specialty ?? "—"],[T("Clinic","العيادة"),profile.ClinicName],
                    [T("Clinic address","عنوان العيادة"),profile.ClinicAddress],[T("Consultation fee","أجر الاستشارة"),Money(profile.ConsultationFee)],
                    [T("Availability","التوفر"),profile.IsAvailable ? T("Available","متاح") : T("Unavailable","غير متاح")]]);
                var schedules = await db.Set<DoctorSchedule>().AsNoTracking().Where(s => s.DoctorID == profile.DoctorID).OrderBy(s => s.DayOfWeek).ToListAsync(ct);
                Table(T("Working hours","ساعات العمل"),[T("Day","اليوم"),T("Start","البداية"),T("End","النهاية"),T("Break","الاستراحة")],
                    schedules.Select(s => new[] { Day(s.DayOfWeek,ar), s.StartTime.ToString(@"hh\:mm"),s.EndTime.ToString(@"hh\:mm"),
                        s.BreakStart.HasValue ? s.BreakStart.Value.ToString(@"hh\:mm") + " – " + (s.BreakEnd?.ToString(@"hh\:mm") ?? "—") : "—" }));
                var appointments = await db.Set<Appointment>().AsNoTracking().Where(a => a.DoctorID == profile.DoctorID &&
                    (!start.HasValue || a.StartsAt >= start) && (!end.HasValue || a.StartsAt < end))
                    .OrderByDescending(a => a.StartsAt).Select(a => new {a.AppointmentID,a.StartsAt,a.Status,a.ConsultationFee}).ToListAsync(ct);
                Counts(appointments.Select(a => a.Status),T("Total appointments","إجمالي المواعيد"));
                Table(T("Appointment history","سجل المواعيد"),[idCol,dateCol,statusCol,valueCol], appointments.Select(a =>
                    new[] {N(a.AppointmentID),Date(a.StartsAt),Status(a.Status,ar),Money(a.ConsultationFee)}));
            }
        } else if (role == "nurse") {
            var profile = await db.Set<NurseProfile>().AsNoTracking().SingleOrDefaultAsync(n => n.UserID == id,ct);
            var raw = await db.UserProfiles.AsNoTracking().Where(p => p.UserId == id).Select(p => p.Details).FirstOrDefaultAsync(ct);
            int[] ids = [];
            try { ids = JsonNode.Parse(raw ?? "{}")?["careServiceIds"]?.Deserialize<int[]>() ?? []; } catch (System.Text.Json.JsonException) { }
            var services = await db.Set<CareService>().AsNoTracking().Where(s => ids.Contains(s.CareServiceID)).OrderBy(s => s.ServiceName).ToListAsync(ct);
            Table(T("Offered services","الخدمات المقدمة"),[T("Service","الخدمة"),T("Hourly rate","السعر بالساعة"),T("Location type","نوع الموقع")],
                services.Select(s => new[] {s.ServiceName,profile is null ? "—" : Money(profile.HourlyRate), Location(s.ServiceName,ar)}));
            if (profile is not null) {
                Table(T("Professional profile","الملف المهني"),[T("Service area","منطقة الخدمة"),T("Hourly rate","السعر بالساعة")],
                    [new[] {profile.ServiceArea ?? "—",Money(profile.HourlyRate)}]);
                var schedules = await db.Set<NurseSchedule>().AsNoTracking().Where(s => s.NurseID == profile.NurseID).OrderBy(s => s.DayOfWeek).ToListAsync(ct);
                Table(T("Working hours","ساعات العمل"),[T("Day","اليوم"),T("Start","البداية"),T("End","النهاية")],
                    schedules.Select(s => new[] {Day(s.DayOfWeek,ar),s.StartTime.ToString(@"hh\:mm"),s.EndTime.ToString(@"hh\:mm")}));
                var requests = await CareQuery().Where(c => c.NurseId == profile.NurseID &&
                    (!start.HasValue || c.Date >= start) && (!end.HasValue || c.Date < end))
                    .OrderByDescending(c => c.Date).ToListAsync(ct);
                Counts(requests.Select(c => c.Status),T("Total requests","إجمالي الطلبات"));
                summary[T("Completed visits","الزيارات المكتملة")] = N(requests.Count(c => c.Status == "Completed"));
                Table(T("Care request history","سجل طلبات الرعاية"),[idCol,dateCol,T("Service","الخدمة"),statusCol,valueCol],
                    requests.Select(c => new[] {N(c.Id),Date(c.Date),c.Service,Status(c.Status,ar),Money(c.Value)}));
            }
        } else if (role == "pharmacy") {
            var profile = await db.Set<Pharmacy>().AsNoTracking().SingleOrDefaultAsync(p => p.UserID == id,ct);
            if (profile is not null) {
                Table(T("Pharmacy","الصيدلية"),[T("Name","الاسم"),T("Address","العنوان"),T("Open","مفتوحة")],
                    [new[] {profile.PharmacyName,profile.AddressText,profile.IsOpen ? T("Yes","نعم") : T("No","لا")}]);
                var inventory = await (from p in db.Set<PharmacyMedicine>().AsNoTracking()
                    join m in db.Set<Medicine>() on p.MedicineID equals m.MedicineID
                    where p.PharmacyID == profile.PharmacyID
                    select new {m.MedicineName,p.UnitPrice,p.IsListed, Quantity = db.Set<InventoryBatch>()
                        .Where(b => b.PharmacyMedicineID == p.PharmacyMedicineID && b.ExpiresAt >= DateOnly.FromDateTime(AIWorkspaceDates.Today))
                        .Sum(b => (int?)b.QuantityAvailable) ?? 0}).OrderBy(x => x.MedicineName).ToListAsync(ct);
                // Explicit reporting threshold where no per-item threshold exists in the schema.
                const int lowStock = 10;
                summary[T("Out of stock","نفد المخزون")] = N(inventory.Count(m => m.Quantity == 0));
                summary[T("Low stock (1–10)","مخزون منخفض (1–10)")] = N(inventory.Count(m => m.Quantity > 0 && m.Quantity <= lowStock));
                Table(T("Current inventory","المخزون الحالي"),[T("Medicine","الدواء"),T("Price","السعر"),T("Quantity","الكمية"),T("Listed","مدرج"),statusCol],
                    inventory.Select(m => new[] {m.MedicineName,Money(m.UnitPrice),N(m.Quantity),m.IsListed ? T("Yes","نعم") : T("No","لا"),
                        m.Quantity == 0 ? T("Out of stock","نفد المخزون") : m.Quantity <= lowStock ? T("Low stock","مخزون منخفض") : T("Available","متوفر")}));
                var orders = await db.Set<PharmacyOrder>().AsNoTracking().Where(o => o.PharmacyID == profile.PharmacyID &&
                    (!us.HasValue || ((o.Status == "Completed" || o.Status == "Delivered") ? o.DeliveredAt ?? o.CreatedAt : o.CreatedAt) >= us) &&
                    (!ue.HasValue || ((o.Status == "Completed" || o.Status == "Delivered") ? o.DeliveredAt ?? o.CreatedAt : o.CreatedAt) < ue))
                    .OrderByDescending(o => o.CreatedAt)
                    .Select(o => new {o.PharmacyOrderID,Date = (o.Status == "Completed" || o.Status == "Delivered") ? o.DeliveredAt ?? o.CreatedAt : o.CreatedAt,o.Status,o.TotalAmount}).ToListAsync(ct);
                Counts(orders.Select(o => o.Status),T("Total orders","إجمالي الطلبات"));
                Table(T("Order history","سجل الطلبات"),[idCol,dateCol,statusCol,valueCol],
                    orders.Select(o => new[] {N(o.PharmacyOrderID),Date(o.Date,true),Status(o.Status,ar),Money(o.TotalAmount)}));
                var eligible = orders.Where(o => o.Status is "Completed" or "Delivered").Select(o => o.PharmacyOrderID).ToArray();
                var reversed = await db.Set<Payment>().AsNoTracking().Where(p => p.PharmacyOrderID.HasValue && eligible.Contains(p.PharmacyOrderID.Value) &&
                    (p.Status == "Refunded" || p.Status == "Reversed")).Select(p => p.PharmacyOrderID!.Value).ToListAsync(ct);
                eligible = eligible.Except(reversed).ToArray();
                summary[T("Completed sales","قيمة الطلبات المكتملة")] = Money(orders.Where(o => eligible.Contains(o.PharmacyOrderID)).Sum(o => o.TotalAmount));
                var sales = await (from i in db.Set<PharmacyOrderItem>().AsNoTracking()
                    join pm in db.Set<PharmacyMedicine>() on i.PharmacyMedicineID equals pm.PharmacyMedicineID
                    join m in db.Set<Medicine>() on pm.MedicineID equals m.MedicineID
                    where eligible.Contains(i.PharmacyOrderID)
                    group i by new {m.MedicineID,m.MedicineName} into g
                    select new {g.Key.MedicineName, Quantity = g.Sum(i => i.Quantity), Total = g.Sum(i => i.Quantity * i.UnitPriceAtOrder)})
                    .OrderByDescending(s => s.Quantity).ToListAsync(ct);
                if (sales.Count > 0) {
                    var leaders = sales.Where(s => s.Quantity == sales[0].Quantity).Select(s => s.MedicineName);
                    summary[T("Best-selling medicines","الأدوية الأكثر مبيعًا")] = string.Join(", ",leaders) + " · " + N(sales[0].Quantity);
                }
                Table(T("Completed sales by medicine","المبيعات المكتملة حسب الدواء"),[T("Medicine","الدواء"),T("Sold","المباع"),valueCol],
                    sales.Select(s => new[] {s.MedicineName,N(s.Quantity),Money(s.Total)}));
            }
        } else if (role == "patient") {
            var appts = await (from a in db.Set<Appointment>().AsNoTracking()
                join d in db.Set<DoctorProfile>() on a.DoctorID equals d.DoctorID join u in db.Users on d.UserID equals u.UserId
                where a.PatientUserID == id && (!start.HasValue || a.StartsAt >= start) && (!end.HasValue || a.StartsAt < end)
                orderby a.StartsAt descending select new {a.AppointmentID,a.StartsAt,a.Status,a.ConsultationFee, u.FullName}).ToListAsync(ct);
            Counts(appts.Select(a => a.Status),T("Total appointments","إجمالي المواعيد"));
            Table(T("Appointments","المواعيد"),[idCol,dateCol,T("Doctor","الطبيب"),statusCol,valueCol],
                appts.Select(a => new[] {N(a.AppointmentID),Date(a.StartsAt),a.FullName,Status(a.Status,ar),Money(a.ConsultationFee)}));
            var care = await CareQuery().Where(c => c.PatientId == id && (!start.HasValue || c.Date >= start) && (!end.HasValue || c.Date < end))
                .OrderByDescending(c => c.Date).ToListAsync(ct);
            summary[T("Nursing requests","طلبات التمريض")] = N(care.Count);
            Table(T("Nursing requests","طلبات التمريض"),[idCol,dateCol,T("Service","الخدمة"),statusCol,valueCol],
                care.Select(c => new[] {N(c.Id),Date(c.Date),c.Service,Status(c.Status,ar),Money(c.Value)}));
            var pharmacy = await db.Set<PharmacyOrder>().AsNoTracking().Where(o => o.PatientUserID == id &&
                (!us.HasValue || o.CreatedAt >= us) && (!ue.HasValue || o.CreatedAt < ue)).OrderByDescending(o => o.CreatedAt)
                .Select(o => new {o.PharmacyOrderID,o.CreatedAt,o.Status,o.TotalAmount}).ToListAsync(ct);
            summary[T("Pharmacy orders","طلبات الصيدلية")] = N(pharmacy.Count);
            Table(T("Pharmacy orders","طلبات الصيدلية"),[idCol,dateCol,statusCol,valueCol],
                pharmacy.Select(o => new[] {N(o.PharmacyOrderID),Date(o.CreatedAt,true),Status(o.Status,ar),Money(o.TotalAmount)}));
            var store = await db.StoreOrders.AsNoTracking().Where(o => o.PatientUserId == id &&
                (!us.HasValue || o.CreatedAt >= us) && (!ue.HasValue || o.CreatedAt < ue)).OrderByDescending(o => o.CreatedAt)
                .Select(o => new {o.StoreOrderId,o.CreatedAt,o.Status,o.TotalAmount}).ToListAsync(ct);
            summary[T("Store orders","طلبات المتجر")] = N(store.Count);
            Table(T("Store orders","طلبات المتجر"),[idCol,dateCol,statusCol,valueCol],
                store.Select(o => new[] {N(o.StoreOrderId),Date(o.CreatedAt,true),Status(o.Status,ar),Money(o.TotalAmount)}));
            var usage = await db.Set<AIUsage>().AsNoTracking().Where(u => u.UserID == id).Select(u => new {u.PaidAccessExpiresAt,u.FreeSendsUsed}).SingleOrDefaultAsync(ct);
            summary[T("AI subscription","اشتراك المساعد")] = usage?.PaidAccessExpiresAt is DateTime expiry && expiry > DateTime.UtcNow
                ? T("Active","نشط") + " · " + Date(expiry,true) : T("No active paid access","لا يوجد اشتراك مدفوع نشط");
            var payments = await db.Set<Payment>().AsNoTracking().Where(p => p.UserID == id &&
                (!us.HasValue || (p.PaidAt ?? p.CreatedAt) >= us) && (!ue.HasValue || (p.PaidAt ?? p.CreatedAt) < ue))
                .OrderByDescending(p => p.PaidAt ?? p.CreatedAt)
                .Select(p => new {p.PaymentID,p.Amount,p.Status,p.PaidAt,p.CreatedAt,p.AIUsageID}).ToListAsync(ct);
            summary[T("Successful payments","الدفعات الناجحة")] = Money(payments.Where(p => p.Status == "Succeeded").Sum(p => p.Amount));
            summary[T("Refunded or reversed","المسترد أو المعكوس")] = Money(payments.Where(p => p.Status is "Refunded" or "Reversed").Sum(p => p.Amount));
            // Refunded payments are excluded from successful payments, avoiding a second subtraction.
            summary[T("Net spending","صافي الإنفاق")] = Money(payments.Where(p => p.Status == "Succeeded").Sum(p => p.Amount));
            Table(T("Payments / invoice references","الدفعات ومراجع الفواتير"),[idCol,T("Invoice","الفاتورة"),dateCol,T("Type","النوع"),statusCol,valueCol],
                payments.Select(p => new[] {N(p.PaymentID),p.Status == "Succeeded" && p.PaidAt.HasValue ? $"INV-{p.PaymentID:D5}" : "—",
                    Date(p.PaidAt ?? p.CreatedAt,true),p.AIUsageID.HasValue ? T("AI subscription","اشتراك المساعد") : T("Service payment","دفعة خدمة"),Status(p.Status,ar),Money(p.Amount)}));
        }
        if (role is "doctor" or "nurse" or "pharmacy") {
            var f = await finance.SummarizeWorkspaceAsync(role,id,start,end,ct);
            summary[T("Service value","قيمة الخدمات")] = Money(f.Value);
            summary[T("Completed service value","قيمة الخدمات المكتملة")] = Money(f.CompletedValue);
            summary[T("Estimated commission","العمولة التقديرية")] = Money(f.EstimatedCommission);
            summary[T("Recorded commission","العمولة المسجلة")] = Money(f.RecordedCommission);
            summary[T("Net earnings (dashboard)","صافي الأرباح حسب اللوحة")] = Money(f.EstimatedNet);
            summary[T("Collected payments","الدفعات المحصلة")] = Money(f.Collected);
            summary[T("Outstanding balance","الرصيد المتبقي")] = Money(f.Outstanding);
            summary[T("Pending payments","الدفعات المعلقة")] = Money(f.Pending);
        }
        return new(category,account,period.Label,DateTime.UtcNow,summary,tables);
    }

    private IQueryable<CareRow> CareQuery() => from c in db.Set<CareRequest>().AsNoTracking()
        join s in db.Set<CareService>() on c.CareServiceID equals s.CareServiceID
        select new CareRow {Id=c.CareRequestID,PatientId=c.PatientUserID,NurseId=c.PreferredNurseID,Date=c.PreferredStartAt,
            Service=s.ServiceName,Status=c.Status,Value=c.QuotedTotal};
    private sealed class CareRow {
        public int Id {get; init;} public int PatientId {get; init;} public int? NurseId {get; init;}
        public DateTime Date {get; init;} public string Service {get; init;} = ""; public string Status {get; init;} = "";
        public decimal Value {get; init;}
    }
    private static string Location(string s,bool ar) {
        var location = AINurseIntent.ServiceLocation(s);
        return location switch { "home" => L(ar,"Home","المنزل"), "clinic" => L(ar,"Clinic","العيادة"),
            "hospital" => L(ar,"Hospital accompaniment","مرافقة المستشفى"), _ => "—" };
    }
    private static string Day(int day,bool ar) => (ar ? new[] {"الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"} :
        new[] {"Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"})[Math.Clamp(day,0,6)];
    public static string Status(string s,bool ar) => !ar ? s : s switch {
        "Pending" => "معلق", "Accepted" => "مقبول", "Approved" => "معتمد", "Rejected" => "مرفوض", "Cancelled" => "ملغى",
        "Completed" => "مكتمل", "Delivered" => "تم التوصيل", "Succeeded" => "ناجحة", "Failed" => "فاشلة",
        "Refunded" => "مستردة", "Reversed" => "معكوسة", "Pending Verification" => "بانتظار التحقق", _ => s };
}
