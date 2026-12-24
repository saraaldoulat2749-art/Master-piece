using System.Globalization;
using System.Text.Json;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed partial class AIActionExecutor
{
    private async Task<AIActionResult> AdminAnalyticsAsync(JsonElement p, bool ar, DateTime? start, DateTime? end, CancellationToken token)
    {
        const string action = "AdminWorkspace";
        if (!Enum.TryParse<AIAdminMetric>(Param(p, "metric"), out var metric) || !Enum.IsDefined(metric) ||
            !Enum.TryParse<AIQueryOperation>(Param(p, "operation"), out var operation) || !Enum.IsDefined(operation))
            throw new ArgumentException("Invalid analytics plan.");
        string L(string en, string arabic) => Local(ar, en, arabic);
        string F(string en, string arabic, object value) => L(en, arabic) + ": " + value;
        string Money(decimal value) => WorkspaceMoney(value, ar);
        AIActionResult Rows(IEnumerable<AIWorkspaceRow> rows) => new(action, true, L("Records retrieved.", "تم جلب السجلات."), rows.ToArray());
        var utcStart = AIWorkspaceDates.ToUtc(start);
        var utcEnd = AIWorkspaceDates.ToUtc(end);
        var role = Param(p, "roleFilter");
        if (role is not ("" or "Doctor" or "Nurse" or "Pharmacy" or "Patient" or "Admin"))
            throw new ArgumentException("Invalid role filter.");
        bool zero = p.TryGetProperty("zeroStock", out var z) && z.ValueKind == JsonValueKind.True;

        if (operation == AIQueryOperation.Compare && metric != AIAdminMetric.Finance)
        {
            if (metric is AIAdminMetric.Stock or AIAdminMetric.Subscriptions)
                return Rows([new(L("Historical snapshots are unavailable for this metric.", "لا تتوفر لقطات تاريخية لهذا المؤشر."), [])]);
            if (!start.HasValue || !end.HasValue) throw new ArgumentException("Specify the periods to compare.");
            var compare = Param(p, "comparePeriod");
            var priorStart = compare == "previousMonth" ? start.Value.AddMonths(-1) :
                compare == "previousWeek" ? start.Value.AddDays(-7) : start.Value - (end.Value - start.Value);
            var countPlan = JsonSerializer.SerializeToElement(new { metric = metric.ToString(), operation = "Count", roleFilter = role, zeroStock = zero });
            var current = await AdminAnalyticsAsync(countPlan, ar, start, end, token);
            var previous = await AdminAnalyticsAsync(countPlan, ar, priorStart, start, token);
            if (current.Data is not AIWorkspaceRow[] { Length: > 0 } a || previous.Data is not AIWorkspaceRow[] { Length: > 0 } b)
                return Rows([new(L("No matching records.", "لا توجد سجلات مطابقة."), [])]);
            return Rows([new(L("Selected period", "الفترة المحددة") + " · " + a[0].Title, a[0].Lines),
                new(L("Previous period", "الفترة السابقة") + " · " + b[0].Title, b[0].Lines)]);
        }
        if (metric is AIAdminMetric.Stock or AIAdminMetric.Subscriptions && (start.HasValue || end.HasValue))
            return new(action, true, L("Historical snapshots are unavailable for this metric. Ask for the current value.",
                "لا تتوفر لقطات تاريخية لهذا المؤشر. يمكنك طلب القيمة الحالية."), Array.Empty<AIWorkspaceRow>());

        if (metric is AIAdminMetric.Users or AIAdminMetric.Doctors or AIAdminMetric.Providers)
        {
            var users = db.Users.AsNoTracking();
            if (metric == AIAdminMetric.Doctors)
                users = users.Where(u => db.Set<DoctorProfile>().Any(d => d.UserID == u.UserId));
            else if (metric == AIAdminMetric.Providers)
            {
                if (role == "Nurse") users = users.Where(u => db.Set<NurseProfile>().Any(n => n.UserID == u.UserId));
                else if (role == "Pharmacy") users = users.Where(u => db.Set<Pharmacy>().Any(p => p.UserID == u.UserId));
                else throw new ArgumentException("Select a provider role.");
            }
            else if (role.Length > 0)
            {
                users = users.Where(u => u.Role.RoleName == role);
            }
            if (utcStart.HasValue) users = users.Where(u => u.CreatedAt >= utcStart.Value);
            if (utcEnd.HasValue) users = users.Where(u => u.CreatedAt < utcEnd.Value);
            if (operation == AIQueryOperation.Count)
                return Rows([new(metric == AIAdminMetric.Doctors ? L("Registered doctors", "الأطباء المسجلون") :
                    metric == AIAdminMetric.Providers ? (role == "Nurse" ? L("Registered nurses", "الممرضون المسجلون") : L("Registered pharmacies", "الصيدليات المسجلة")) :
                    L("Registered users", "المستخدمون المسجلون"),
                    [F("Count", "العدد", await users.CountAsync(token))])]);
            var count = await users.CountAsync(token);
            var list = await users.OrderByDescending(u => u.UserId).Take(50)
                .Select(u => new { u.UserId, u.FullName, role = u.Role.RoleName, u.IsActive }).ToListAsync(token);
            var result = new List<AIWorkspaceRow> { new(L("Users", "المستخدمون"), [F("Count", "العدد", count)]) };
            result.AddRange(list.Select(u => new AIWorkspaceRow(u.FullName, ["#" + u.UserId, WorkspaceRole(u.role, ar),
                u.IsActive ? L("Active", "نشط") : L("Inactive", "غير نشط")])));
            return Rows(result);
        }
        if (metric == AIAdminMetric.Bookings)
        {
            var appointments = db.Set<Appointment>().AsNoTracking();
            var care = db.Set<CareRequest>().AsNoTracking();
            if (utcStart.HasValue) { appointments = appointments.Where(a => a.CreatedAt >= utcStart.Value); care = care.Where(c => c.CreatedAt >= utcStart.Value); }
            if (utcEnd.HasValue) { appointments = appointments.Where(a => a.CreatedAt < utcEnd.Value); care = care.Where(c => c.CreatedAt < utcEnd.Value); }
            var a = role == "Nurse" ? 0 : await appointments.CountAsync(token);
            var c = role == "Doctor" ? 0 : await care.CountAsync(token);
            return Rows([new(L("Bookings created", "الحجوزات المنشأة"), [F("Total", "الإجمالي", a + c),
                F("Appointments", "مواعيد الأطباء", a), F("Care requests", "طلبات الرعاية", c)])]);
        }
        if (metric == AIAdminMetric.Stock)
        {
            var products = db.Products.AsNoTracking().Where(x => x.IsActive && (!zero || x.StockQuantity == 0));
            if (AIQueryFilters.Stock(p) is { } stock)
            {
                var n = stock.Quantity;
                products = stock.Operator switch {
                    "lt" => products.Where(x => x.StockQuantity < n), "le" => products.Where(x => x.StockQuantity <= n),
                    "gt" => products.Where(x => x.StockQuantity > n), "ge" => products.Where(x => x.StockQuantity >= n),
                    _ => products.Where(x => x.StockQuantity == n) };
            }
            var count = await products.CountAsync(token);
            if (operation == AIQueryOperation.Count)
                return Rows([new(L("Matching products", "المنتجات المطابقة"), [F("Count", "العدد", count)])]);
            if (zero && count == 0)
                return Rows([new(L("All active products are in stock.", "جميع المنتجات النشطة متوفرة في المخزون."), [])]);
            var list = await products.OrderBy(x => x.ProductName).Take(50)
                .Select(x => new { x.ProductName, x.StockQuantity }).ToListAsync(token);
            if (AIQueryFilters.Stock(p) is not null)
                return new(action, true, L($"Matching products: {count}", $"عدد المنتجات المطابقة: {count}"),
                    list.Select(x => new AIWorkspaceRow(x.ProductName, [F("Stock", "المخزون", x.StockQuantity)])).ToArray());
            var rows = new List<AIWorkspaceRow> { new(L(zero ? "Out-of-stock products" : "Active products", zero ? "المنتجات النافدة" : "المنتجات النشطة"),
                [F("Count", "العدد", count)]) };
            rows.AddRange(list.Select(x => new AIWorkspaceRow(x.ProductName, [F("Stock", "المخزون", x.StockQuantity)])));
            return Rows(rows);
        }
        if (metric == AIAdminMetric.ProductSales)
        {
            var payments = db.Set<Payment>().AsNoTracking();
            // Store checkout records payment separately from fulfillment. A fully
            // paid order can remain Pending until the admin processes it.
            var orders = db.StoreOrders.AsNoTracking().Where(o =>
                (o.Status == "Pending" || o.Status == "Confirmed" || o.Status == "Preparing" ||
                 o.Status == "Out for Delivery" || o.Status == "Completed" || o.Status == "Delivered" ||
                 o.Status == "Placed" || o.Status == "Processing" || o.Status == "Accepted") &&
                !payments.Any(p => p.StoreOrderID == o.StoreOrderId && (p.Status == "Refunded" || p.Status == "Reversed")) &&
                (((o.Status == "Completed" || o.Status == "Delivered") && !payments.Any(p => p.StoreOrderID == o.StoreOrderId)) ||
                 (o.TotalAmount > 0 && (payments.Where(p => p.StoreOrderID == o.StoreOrderId &&
                    p.Status == "Succeeded" && p.PaidAt != null).Sum(p => (decimal?)p.Amount) ?? 0) >= o.TotalAmount)))
                .Select(o => new { o.StoreOrderId, SoldAt = o.DeliveredAt ??
                    payments.Where(p => p.StoreOrderID == o.StoreOrderId && p.Status == "Succeeded" && p.PaidAt != null)
                        .Max(p => p.PaidAt) ?? o.CreatedAt });
            if (utcStart.HasValue) orders = orders.Where(o => o.SoldAt >= utcStart.Value);
            if (utcEnd.HasValue) orders = orders.Where(o => o.SoldAt < utcEnd.Value);
            var items = from i in db.Set<StoreOrderItem>().AsNoTracking()
                join o in orders on i.StoreOrderId equals o.StoreOrderId
                join product in db.Products.AsNoTracking() on i.ProductId equals product.ProductId
                select new { product.ProductId, product.ProductName, i.Quantity, i.UnitPriceAtOrder };
            var sales = from i in items
                group i by new { i.ProductId, i.ProductName } into g
                select new { g.Key.ProductName, Units = g.Sum(i => i.Quantity), Sales = g.Sum(i => i.Quantity * i.UnitPriceAtOrder) };
            if (operation == AIQueryOperation.Rank)
            {
                var highest = await sales.MaxAsync(x => (int?)x.Units, token);
                if (!highest.HasValue) return new(action, true,
                    L("There are no eligible store sales in this period.", "لا توجد مبيعات متجر مؤهلة خلال هذه الفترة."),
                    Array.Empty<AIWorkspaceRow>());
                var best = await sales.Where(x => x.Units == highest.Value).OrderBy(x => x.ProductName).ToListAsync(token);
                var bestRows = best.Select(x => new AIWorkspaceRow(x.ProductName, [F("Units sold", "الوحدات المباعة", x.Units)])).ToArray();
                return new(action, true, L("Best-selling products: ", "الأكثر مبيعاً: ") +
                    string.Join("، ", best.Select(x => x.ProductName + " (" + x.Units + ")")), bestRows);
            }
            if (operation == AIQueryOperation.Count)
            {
                var products = await items.Select(i => i.ProductId).Distinct().CountAsync(token);
                var units = await items.SumAsync(i => (int?)i.Quantity, token) ?? 0;
                var value = await items.SumAsync(i => (decimal?)(i.Quantity * i.UnitPriceAtOrder), token) ?? 0;
                return Rows([new(L("Product sales", "مبيعات المنتجات"), [F("Distinct products", "المنتجات المختلفة", products),
                    F("Units sold", "الوحدات المباعة", units), F("Sales", "قيمة المبيعات", Money(value))])]);
            }
            var ranked = await sales
                .OrderByDescending(x => x.Units).ThenBy(x => x.ProductName).Take(20).ToListAsync(token);
            return Rows(ranked.Select(x => new AIWorkspaceRow(x.ProductName,
                [F("Units sold", "الوحدات المباعة", x.Units), F("Sales", "قيمة المبيعات", Money(x.Sales))])));
        }
        if (metric == AIAdminMetric.ServiceDemand)
        {
            var appointments = db.Set<Appointment>().AsNoTracking();
            var care = db.Set<CareRequest>().AsNoTracking();
            if (utcStart.HasValue) { appointments = appointments.Where(a => a.CreatedAt >= utcStart.Value); care = care.Where(c => c.CreatedAt >= utcStart.Value); }
            if (utcEnd.HasValue) { appointments = appointments.Where(a => a.CreatedAt < utcEnd.Value); care = care.Where(c => c.CreatedAt < utcEnd.Value); }
            var doctors = await (from a in appointments join d in db.Set<DoctorProfile>() on a.DoctorID equals d.DoctorID
                join s in db.Set<Specialty>() on d.SpecialtyID equals s.SpecialtyID
                group a by s.SpecialtyName into g select new { Name = g.Key, Count = g.Count() }).ToListAsync(token);
            var services = await (from c in care join s in db.Set<CareService>() on c.CareServiceID equals s.CareServiceID
                group c by s.ServiceName into g select new { Name = g.Key, Count = g.Count() }).ToListAsync(token);
            var grouped = doctors.Concat(services).GroupBy(x => x.Name)
                .Select(g => new { Name = g.Key, Count = g.Sum(x => x.Count) });
            if (operation == AIQueryOperation.Rank)
            {
                if (!grouped.Any()) return Rows([]);
                var highest = grouped.Max(x => x.Count);
                return Rows(grouped.Where(x => x.Count == highest).OrderBy(x => x.Name)
                    .Select(x => new AIWorkspaceRow(x.Name, [F("Requests created", "الطلبات المنشأة", x.Count)])));
            }
            var ranked = grouped.OrderByDescending(x => x.Count).ThenBy(x => x.Name).Take(20);
            if (operation == AIQueryOperation.Count)
                return Rows([new(L("Service demand", "الطلب على الخدمات"), [F("Distinct services", "الخدمات المختلفة", doctors.Concat(services).Select(x => x.Name).Distinct().Count()),
                    F("Requests created", "الطلبات المنشأة", doctors.Sum(x => x.Count) + services.Sum(x => x.Count))])]);
            return Rows(ranked.Select(x => new AIWorkspaceRow(x.Name, [F("Requests created", "الطلبات المنشأة", x.Count)])));
        }
        if (metric == AIAdminMetric.Contacts)
        {
            var messages = db.Set<ContactMessage>().AsNoTracking();
            var contactType = Param(p, "contactType");
            if (contactType is "Complaint" or "Inquiry" or "Suggestion" or "Feedback")
                messages = messages.Where(m => m.Type == contactType);
            if (p.TryGetProperty("unreadOnly", out var unread) && unread.ValueKind == JsonValueKind.True)
                messages = messages.Where(m => !m.IsRead);
            if (utcStart.HasValue) messages = messages.Where(m => m.CreatedAt >= utcStart.Value);
            if (utcEnd.HasValue) messages = messages.Where(m => m.CreatedAt < utcEnd.Value);
            var groups = await messages.GroupBy(m => m.Type).Select(g => new { Type = g.Key, Count = g.Count(), Unread = g.Count(m => !m.IsRead) }).ToListAsync(token);
            if (operation == AIQueryOperation.Count)
                return Rows([new(L("Contact messages", "رسائل التواصل"), [
                    F("Count", "العدد", groups.Sum(g => g.Count))])]);
            var rows = new List<AIWorkspaceRow> { new(L("Contact messages", "رسائل التواصل"),
                [F("Count", "العدد", groups.Sum(g => g.Count)), F("Unread", "غير المقروءة", groups.Sum(g => g.Unread))]) };
            rows.AddRange(groups.Select(g => new AIWorkspaceRow(ContactType(g.Type, ar),
                [F("Count", "العدد", g.Count), F("Unread", "غير المقروءة", g.Unread)])));
            if (operation is AIQueryOperation.List or AIQueryOperation.Summarize)
            {
                var recent = await messages.OrderByDescending(m => m.CreatedAt).Take(50)
                    .Select(m => new { m.Id, m.Subject, m.Type, m.CreatedAt, m.Body }).ToListAsync(token);
                rows.AddRange(recent.Select(m => new AIWorkspaceRow("#" + m.Id + " · " + m.Subject,
                    operation == AIQueryOperation.Summarize
                        ? [ContactType(m.Type, ar), WorkspaceDate(m.CreatedAt, ar, true),
                           F("Message excerpt", "مقتطف الرسالة", m.Body.Length > 160 ? m.Body[..160] + "…" : m.Body)]
                        : [ContactType(m.Type, ar), WorkspaceDate(m.CreatedAt, ar, true)])));
            }
            return Rows(rows);
        }
        if (metric is AIAdminMetric.Applications or AIAdminMetric.MissingDocuments)
        {
            var apps = from a in db.Set<ProfessionalApplication>().AsNoTracking()
                join u in db.Users.AsNoTracking() on a.UserID equals u.UserId
                join r in db.Roles.AsNoTracking() on a.RequestedRoleID equals r.RoleId
                where a.Status == "Pending Verification" && (role == "" || r.RoleName == role)
                select new { a.ApplicationID, a.CreatedAt, a.SubmittedAt, u.FullName, Role = r.RoleName };
            if (utcStart.HasValue) apps = apps.Where(a => (a.SubmittedAt ?? a.CreatedAt) >= utcStart.Value);
            if (utcEnd.HasValue) apps = apps.Where(a => (a.SubmittedAt ?? a.CreatedAt) < utcEnd.Value);
            if (metric == AIAdminMetric.MissingDocuments)
            {
                var documents = db.Set<Document>().AsNoTracking();
                apps = apps.Where(a =>
                    a.Role == "Nurse" && (!documents.Any(d => d.ApplicationID == a.ApplicationID && d.DocumentType == "nursingDegree") ||
                        !documents.Any(d => d.ApplicationID == a.ApplicationID && d.DocumentType == "practiceLicense") ||
                        !documents.Any(d => d.ApplicationID == a.ApplicationID && d.DocumentType == "proofOfIdentity")) ||
                    a.Role == "Pharmacy" && (!documents.Any(d => d.ApplicationID == a.ApplicationID && d.DocumentType == "pharmacyLicense") ||
                        !documents.Any(d => d.ApplicationID == a.ApplicationID && d.DocumentType == "pharmacistLicense") ||
                        !documents.Any(d => d.ApplicationID == a.ApplicationID && d.DocumentType == "proofOfIdentity")) ||
                    a.Role != "Nurse" && a.Role != "Pharmacy" && !documents.Any(d => d.ApplicationID == a.ApplicationID));
            }
            if (operation == AIQueryOperation.Count && metric == AIAdminMetric.Applications)
                return Rows([new(L("Pending applications", "طلبات الموافقة المعلقة"), [F("Count", "العدد", await apps.CountAsync(token))])]);
            if (operation == AIQueryOperation.Count && metric == AIAdminMetric.MissingDocuments)
                return Rows([new(L("Applications missing documents", "الطلبات التي تنقصها مستندات"), [F("Count", "العدد", await apps.CountAsync(token))])]);
            var list = await apps.OrderByDescending(a => a.ApplicationID).Take(50).ToListAsync(token);
            var ids = list.Select(a => a.ApplicationID).ToArray();
            var docs = await db.Set<Document>().AsNoTracking().Where(d => ids.Contains(d.ApplicationID))
                .Select(d => new { d.ApplicationID, d.DocumentType }).ToListAsync(token);
            var rows = new List<AIWorkspaceRow>();
            foreach (var a in list)
            {
                var uploaded = docs.Where(d => d.ApplicationID == a.ApplicationID).Select(d => d.DocumentType).ToHashSet(StringComparer.OrdinalIgnoreCase);
                var required = ProfessionalVerificationService.RequiredDocuments(a.Role);
                var missing = required.Where(d => !uploaded.Contains(d)).Select(d => DocumentLabel(d, ar)).ToArray();
                if (required.Length == 0 && uploaded.Count == 0) missing = [L("At least one document", "مستند واحد على الأقل")];
                if (metric == AIAdminMetric.MissingDocuments && missing.Length == 0) continue;
                rows.Add(new("#" + a.ApplicationID + " · " + a.FullName, [WorkspaceRole(a.Role, ar),
                    F("Missing documents", "المستندات الناقصة", missing.Length == 0 ? L("None detected", "لم يكتشف نقص") : string.Join(", ", missing))]));
            }
            return Rows(rows);
        }
        if (metric == AIAdminMetric.Subscriptions)
        {
            var count = await db.Set<AIUsage>().Where(u => u.PaidAccessExpiresAt > DateTime.UtcNow)
                .Select(u => u.UserID).Distinct().CountAsync(token);
            return Rows([new(L("Active AI subscriptions", "اشتراكات المساعد النشطة"), [F("Users", "المستخدمون", count)])]);
        }
        if (metric == AIAdminMetric.Finance)
        {
            var financeMetric = Param(p, "financeMetric", "summary");
            if (operation != AIQueryOperation.Compare && financeMetric != "summary")
                return await WorkspaceFinanceAsync(action, "admin", 0, ar, start, end, token, financeMetric, Param(p, "commissionType"));
            var first = await financial.PlatformRevenueAsync(start, end, token);
            var rows = new List<AIWorkspaceRow> { FinanceRow(L("Platform revenue · selected period", "إيرادات المنصة · الفترة المحددة"), first) };
            if (operation == AIQueryOperation.Compare)
            {
                if (!start.HasValue || !end.HasValue) throw new ArgumentException("Specify the periods to compare.");
                var compare = Param(p, "comparePeriod");
                var secondStart = compare == "previousMonth" ? start.Value.AddMonths(-1) :
                    compare == "previousWeek" ? start.Value.AddDays(-7) : start.Value - (end.Value - start.Value);
                var second = await financial.PlatformRevenueAsync(secondStart, start, token);
                rows.Add(FinanceRow(L("Previous period", "الفترة السابقة"), second));
                var difference = first.Total - second.Total;
                rows.Add(new(L("Platform revenue change", "تغير إيرادات المنصة"), [
                    F("Difference", "الفرق", Money(difference)),
                    F("Percentage change", "نسبة التغير", second.Total == 0 ? L("Not defined", "غير محددة") :
                        (difference / second.Total * 100).ToString("0.##", CultureInfo.InvariantCulture) + "%")]));
                var paymentChange = first.Collected - second.Collected;
                rows.Add(new(L("Verified payment change", "تغير المدفوعات المؤكدة"), [
                    F("Difference", "الفرق", Money(paymentChange)),
                    F("Percentage change", "نسبة التغير", second.Collected == 0 ? L("Not defined", "غير محددة") :
                        (paymentChange / second.Collected * 100).ToString("0.##", CultureInfo.InvariantCulture) + "%")]));
            }
            return Rows(rows);
            AIWorkspaceRow FinanceRow(string title, FinancialProjectionService.PlatformRevenue s) => new(title, [
                F("Total platform revenue", "إجمالي إيرادات المنصة", Money(s.Total)),
                F("Platform commissions", "عمولات المنصة", Money(s.Commissions)),
                F("Store sales", "مبيعات المتجر", Money(s.StoreSales)),
                F("AI subscriptions", "اشتراكات الذكاء الاصطناعي", Money(s.AiSubscriptions)),
                F("Verified payments", "المدفوعات المؤكدة", Money(s.Collected)),
                F("Pending payments", "المدفوعات المعلقة", Money(s.Pending)),
                F("Refunded payments", "المدفوعات المستردة", Money(s.Refunded)),
                F("Provider payments without commission records", "مدفوعات مقدمي الخدمات دون سجل عمولة", s.PaymentsWithoutCommission)]);
        }
        throw new ArgumentException("Unknown analytics metric.");
    }

    private static string ContactType(string type, bool ar) => !ar ? type : type switch {
        "Inquiry" => "استفسار", "Complaint" => "شكوى", "Suggestion" => "اقتراح", "Feedback" => "ملاحظة", _ => type };
    private static string DocumentLabel(string type, bool ar) => !ar ? type : type switch {
        "nursingDegree" => "شهادة التمريض", "practiceLicense" => "ترخيص الممارسة", "proofOfIdentity" => "إثبات الهوية",
        "pharmacyLicense" => "ترخيص الصيدلية", "pharmacistLicense" => "ترخيص الصيدلاني", _ => type };
}
