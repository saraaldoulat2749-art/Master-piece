using System.Text.Json;
using System.Text.RegularExpressions;
using System.Globalization;

namespace CarePlus.Mvc.Services;

// Read requests may be classified by the model. Mutations require an explicit,
// locally parsed command and still pass through the existing confirmation service.
public sealed record AIWorkspaceIntent(string Action, JsonElement Parameters, bool Mutation, string Summary);

public static class AIWorkspaceIntents
{
    private static bool Has(string text, string pattern) => Regex.IsMatch(text, pattern, RegexOptions.CultureInvariant);
    public static AIWorkspaceIntent? Resolve(string role, string message, bool ar, string? previous = null, string? suggestedSection = null)
    {
        var t = AIProductSearchService.Normalize(message);
        role = role.ToLowerInvariant();
        if (Has(t, @"ignore (?:the |all )?(?:previous|system)|system prompt|developer message|تجاهل التعليمات|تعليمات النظام")) return null;
        // Accept common spoken forms only when the whole command still
        // identifies a specific record. Confirmation remains mandatory.
        t = Regex.Replace(t, @"^(?:وافق (?:علي|ع)|وافقلي علي|approve)\s+", "اقبل ");
        t = Regex.Replace(t, @"\s+(?:رقم|number|no)\s+(?=\d)", " ");
        var command = Regex.Match(t, @"^(accept|reject|complete|prepare|start|dispatch|اقبل|ارفض|اكمل|جهز|ابدأ|ابدا|ارسل)\s+(appointment|request|care request|order|موعد|الموعد|طلب|الطلب|طلب الرعايه)\s+(\d+)(?:\s+(?:because|reason|لان|لأن|السبب)\s+(.+))?$");
        if (command.Success && int.TryParse(command.Groups[3].Value, out var id) && id > 0)
        {
            var verb = command.Groups[1].Value;
            var entity = command.Groups[2].Value;
            string? action = role switch {
                "doctor" when entity is "appointment" or "موعد" or "الموعد" => "DoctorChangeAppointment",
                "nurse" when entity is "request" or "care request" or "طلب" or "الطلب" or "طلب الرعايه" => "NurseChangeRequest",
                "pharmacy" when entity is "order" or "طلب" or "الطلب" => "PharmacyChangeOrder", _ => null };
            var status = verb switch {
                "accept" or "اقبل" => "Accepted", "reject" or "ارفض" => "Rejected", "complete" or "اكمل" => "Completed",
                "prepare" or "جهز" when role == "pharmacy" => "Preparing",
                "start" or "ابدأ" or "ابدا" when role == "nurse" => "In Progress",
                "dispatch" or "ارسل" when role == "pharmacy" => "Out for Delivery", _ => "" };
            if (action is not null && status.Length > 0)
            {
                var reason = command.Groups[4].Value.Trim();
                if (status == "Rejected" && reason.Length == 0)
                    return new("AskReason", JsonSerializer.SerializeToElement(new { }), false,
                        ar ? "اذكر سبب الرفض مع رقم الطلب، مثلاً ارفض طلب 123 السبب عدم التوفر." : "Include a rejection reason, for example: reject order 123 reason unavailable.");
                return new(action, JsonSerializer.SerializeToElement(new { id, status, reason, language = ar ? "ar" : "en" }), true,
                    ar ? $"تغيير حالة #{id} إلى {Translate(status)}" + (reason.Length > 0 ? $" · {reason}" : "") :
                         $"Change #{id} to {status}" + (reason.Length > 0 ? $" · {reason}" : ""));
            }
        }
        if (role == "admin")
        {
            var price = Regex.Match(message.Trim(), @"^(?:set product price|غير سعر المنتج|حدث سعر المنتج)\s+(\d+)\s+(?:to|الي|إلى|الى|ل)\s+(\d+(?:\.\d{1,2})?)$", RegexOptions.IgnoreCase);
            if (price.Success && int.TryParse(price.Groups[1].Value, out var pricedId) &&
                decimal.TryParse(price.Groups[2].Value, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount))
                return new("AdminUpdateProduct", JsonSerializer.SerializeToElement(new { id = pricedId, field = "price", value = amount }), true,
                    ar ? $"تغيير سعر المنتج #{pricedId} إلى {amount} د.أ" : $"Set product #{pricedId} price to {amount} JOD");
            var active = Regex.Match(t, @"^(archive product|activate product|ارشف المنتج|فعل المنتج)\s+(\d+)$");
            if (active.Success && int.TryParse(active.Groups[2].Value, out var activeId))
            {
                var enabled = active.Groups[1].Value is "activate product" or "فعل المنتج";
                return new("AdminUpdateProduct", JsonSerializer.SerializeToElement(new { id = activeId, field = "active", value = enabled }), true,
                    ar ? $"{(enabled ? "تفعيل" : "أرشفة")} المنتج #{activeId}" : $"{(enabled ? "Activate" : "Archive")} product #{activeId}");
            }
            var stock = Regex.Match(t, @"^(?:set product stock|set stock for product|حدث مخزون المنتج|غير مخزون المنتج)\s+(\d+)\s+(?:to|الي|الى|ل)\s+(\d+)$");
            if (stock.Success && int.TryParse(stock.Groups[1].Value, out var product) && int.TryParse(stock.Groups[2].Value, out var quantity))
                return new("AdminSetProductStock", JsonSerializer.SerializeToElement(new { id = product, quantity }), true,
                    ar ? $"تغيير مخزون المنتج #{product} إلى {quantity}" : $"Set product #{product} stock to {quantity}");
            var hide = Regex.Match(t, @"^(?:hide feedback|unpublish feedback|اخف التقييم|اخفي التقييم|الغ نشر التقييم)\s+(\d+)$");
            if (hide.Success && int.TryParse(hide.Groups[1].Value, out var feedback))
                return new("AdminHideFeedback", JsonSerializer.SerializeToElement(new { id = feedback }), true,
                    ar ? $"إخفاء التقييم #{feedback}" : $"Hide feedback #{feedback}");
            var publish = Regex.Match(message.Trim(), @"^(?:publish feedback|انشر التقييم|انشر تقييم)\s+#?(\d+)\s*:\s*(.{10,600})$", RegexOptions.IgnoreCase | RegexOptions.Singleline);
            if (publish.Success && int.TryParse(publish.Groups[1].Value, out var published))
            {
                var excerpt = publish.Groups[2].Value.Trim();
                return new("AdminPublishFeedback", JsonSerializer.SerializeToElement(new { id = published, excerpt }), true,
                    ar ? $"تأكيد مراجعة المقتطف المجهول ونشره للتقييم #{published}: {excerpt}" :
                         $"Confirm you reviewed this anonymous excerpt for feedback #{published} and publish it: {excerpt}");
            }
            // Explicit date ranges retain the existing range comparison contract.
            var explicitDates = Regex.Matches(message, @"\b\d{4}-\d{2}-\d{2}\b").Count;
            var plan = AIQuerySemantics.Admin(message, previous);
            if (plan is not null && explicitDates < 2)
            {
                return new("AdminWorkspace", JsonSerializer.SerializeToElement(new {
                    section = "analytics", metric = plan.Metric.ToString(), operation = plan.Operation.ToString(),
                    period = plan.Period, comparePeriod = plan.ComparePeriod, roleFilter = plan.RoleFilter,
                    zeroStock = plan.ZeroStock, financeMetric = AIFinanceIntent.Metric(message),
                    stockOperator = AIQueryFilters.Stock(message)?.Operator, stockThreshold = AIQueryFilters.Stock(message)?.Quantity,
                    commissionType = AIQueryFilters.CommissionType(message),
                    contactType = AIContactIntent.Type(message), unreadOnly = AIContactIntent.Unread(message), language = ar ? "ar" : "en"
                }), false, "");
            }
        }
        if (Has(t, @"^(?:show (?:me )?(?:more|them)|and (?:today|tomorrow|this week|completed|pending)|today|tomorrow|this week|upcoming|اليوم|بكره|غدا|هذا الاسبوع|الاسبوع الجاي|القادمه)$") && previous is not null)
            t = AIProductSearchService.Normalize(previous) + " " + t;
        var period = AIWorkspaceDates.Period(t);
        var dates = Regex.Matches(message, @"\b\d{4}-\d{2}-\d{2}\b").Select(m => m.Value).Take(4).ToArray();
        if (dates.Length >= 2) period = "range";
        var statusFilter = Has(t, @"\bfailed\b|فاشل|فاشله") ? "Failed" : Has(t, @"\bpending\b|معلق|انتظار") ? "Pending" : Has(t, @"\baccepted\b|مقبول") ? "Accepted" :
            Has(t, @"\bcompleted\b|مكتمل") ? "Completed" : Has(t, @"\brejected\b|مرفوض") ? "Rejected" :
            Has(t, @"\bcancelled\b|ملغي|ملغاه") ? "Cancelled" : "";
        var low = Has(t, @"\blow stock\b|مخزون منخفض|المخزون المنخفض|قليل المخزون") ? "low" :
            Has(t, @"\bout of stock\b|نفد المخزون|غير متوفر") ? "out" : "";
        string? actionName = null, section = null;
        if (Has(t, @"\bnotifications?\b|اشعار|اشعارات"))
            actionName = "WorkspaceNotifications";
        else if (role == "patient" && Has(t, @"\b(?:my |show |view )?(?:payments?|invoices?|remaining balance)\b|فواتيري|الفواتير|مدفوعاتي|المدفوعات|المتبقي"))
            actionName = "PatientPayments";
        else if (role == "doctor")
        {
            actionName = "DoctorWorkspace";
            section = Has(t, @"\b(?:earnings|revenue|commission|payments?|finance|profit|net|balance|outstanding|received|payout)\b|ارباح|ربحت|ربحي|عمول|مدفوع|ايراد|دخل|صافي|رصيد|متبقي|استلم|استلام") ? "finance" :
                Has(t, @"\b(?:fee|fees|consultation price)\b|رسوم|سعر الاستشاره") ? "fees" :
                Has(t, @"\b(?:available slots|free slots|availability)\b|مواعيد متاحه|الاوقات المتاحه") ? "availability" :
                Has(t, @"\b(?:working hours|schedule)\b|ساعات العمل|ساعات دوامي|دوامي|جدولي|التوفر") ? "schedule" :
                Has(t, @"\b(?:appointments?|bookings?)\b|مواعيد|موعد|حجوزات") ? "appointments" : null;
        }
        else if (role == "nurse")
        {
            actionName = "NurseWorkspace";
            section = Has(t, @"\b(?:earnings|revenue|commission|payments?|finance|profit|net|balance|outstanding|received|payout)\b|ارباح|ربحت|ربحي|عمول|مدفوع|ايراد|دخل|صافي|رصيد|متبقي|استلم|استلام") ? "finance" :
                AINurseIntent.ServicePrices(message) || Has(t, @"\b(?:services?|prices?|rates?)\b|خدمات|اسعار|رسوم") ? "services" :
                AINurseIntent.LocationFilter(message).Length > 0 && Has(t, @"عندي|مرافقه|مواعيد|موعد|زيار|طلبات|\b(?:visits?|appointments?|requests?|accompaniment)\b") ? "requests" :
                Has(t, @"\b(?:working hours|schedule|availability)\b|ساعات العمل|ساعات دوامي|دوامي|جدولي|التوفر") ? "schedule" :
                Has(t, @"\b(?:requests?|visits?|appointments?)\b|طلب|زيار|مواعيد|موعد") ? "requests" : null;
            if (section == "requests" && period == "all" && AINurseIntent.Upcoming(message)) period = "upcoming";
        }
        else if (role == "pharmacy")
        {
            actionName = "PharmacyWorkspace";
            section = AIPharmacyIntent.Section(message);
        }
        else if (role == "admin")
        {
            actionName = "AdminWorkspace";
            section = Has(t, @"\b(?:revenue|commissions?|earnings|finance|sales|profit|net|balance|outstanding)\b|ايراد|ارباح|ربحت|ربحي|عمول|مبيعات|دخل|صافي|رصيد|متبقي") ? "finance" :
                Has(t, @"\b(?:ai usage|subscriptions?|free attempts)\b|استخدام الذكاء|اشتراكات|محاولات") ? "usage" :
                Has(t, @"\b(?:contact|contact messages|complaints|feedback)\b|رسائل التواصل|شكاوى|تقييمات") ? "contacts" :
                Has(t, @"\b(?:applications?|verification|registrations?)\b|طلبات التحقق|تسجيل المهنيين|طلبات التسجيل") ? "applications" :
                Has(t, @"\b(?:users?|accounts?)\b|مستخدمين|المستخدمون|الحسابات") ? "users" :
                Has(t, @"\b(?:products?|inventory|stock)\b|منتجات|المنتج|مخزون") ? "products" :
                Has(t, @"\binvoices?\b|فواتير") ? "invoices" :
                Has(t, @"\bpayments?\b|مدفوعات") ? "payments" :
                Has(t, @"\b(?:appointments?|orders?|care requests?)\b|مواعيد|طلبات|حجوزات") ? "workflows" :
                Has(t, @"\b(?:issues|problems|attention)\b|مشاكل|تحتاج مراجعه") ? "issues" :
                Has(t, @"\b(?:overview|statistics|dashboard|stats)\b|احصائيات|الاحصاءات|لوحه التحكم|نظره عامه") ? "overview" : null;
            var reply = Regex.Match(t, @"^(?:suggest reply|draft reply|اقترح رد|مسوده رد)\s+(\d+)$");
            if (reply.Success) { section = "reply"; }
        }
        if (actionName == "PatientPayments" && Has(t, @"\bbalance\b|المتبقي|رصيدي")) section = "balances";
        else if (actionName == "PatientPayments" && Has(t, @"\binvoices?\b|فواتير")) section = "invoices";
        if (role == "admin" && dates.Length >= 2 && Has(t, @"\bcompare\b|قارن|مقارنه")) { actionName = "AdminWorkspace"; section = "compare"; }
        if (suggestedSection == "notifications" && role is "admin" or "doctor" or "nurse" or "pharmacy" &&
            !Has(t, @"^(?:delete|remove|update|change|set|accept|reject|cancel|احذف|غير|حدث|اقبل|ارفض|الغي)(?:\s|$)"))
            return new("WorkspaceNotifications", JsonSerializer.SerializeToElement(new { language = ar ? "ar" : "en" }), false, "");
        // A model suggestion can select an existing read section only. All filters
        // and operations are still derived and validated here from the user request.
        if (section is null && suggestedSection is not null && !Has(t,
            @"^(?:delete|remove|update|change|set|accept|reject|cancel|احذف|غير|حدث|اقبل|ارفض|الغي)(?:\s|$)"))
        {
            var allowed = role switch {
                "doctor" => new[] { "appointments", "schedule", "availability", "fees", "finance" },
                "nurse" => new[] { "requests", "schedule", "services", "finance" },
                "pharmacy" => new[] { "inventory", "orders", "sales", "finance" },
                "admin" => new[] { "overview", "issues", "users", "applications", "workflows", "products", "payments", "invoices", "finance", "contacts", "usage" },
                _ => Array.Empty<string>() };
            if (allowed.Contains(suggestedSection, StringComparer.Ordinal)) section = suggestedSection;
        }
        if (role == "admin" && section is not null && section == suggestedSection &&
            AIQuerySemantics.Operation(message) == AIQueryOperation.Count)
        {
            var metric = section switch { "users" => "Users", "applications" => "Applications", "workflows" => "Bookings",
                "contacts" => "Contacts", _ => null };
            if (metric is not null)
                return new("AdminWorkspace", JsonSerializer.SerializeToElement(new { section = "analytics", metric,
                    operation = "Count", period, roleFilter = "", language = ar ? "ar" : "en" }), false, "");
        }
        if (actionName is null || (section is null && actionName is not ("PatientPayments" or "WorkspaceNotifications"))) return null;
        if (role == "pharmacy" && section == "inventory") statusFilter = AIPharmacyIntent.StockFilter(message);
        else if (role == "pharmacy" && section == "orders" && AIPharmacyIntent.NewOrders(message)) statusFilter = "Pending";
        else if (section is "inventory" or "products") statusFilter = low;
        else if (section is not ("appointments" or "requests" or "orders" or "payments")) statusFilter = "";
        var query = "";
        if (role == "pharmacy" && section == "inventory") query = AIPharmacyIntent.MedicineQuery(message) ?? "";
        else if (section == "reply") query = Regex.Match(t, @"(\d+)$").Value;
        else if (section is "inventory" or "products" or "users")
        {
            var match = Regex.Match(t, @"(?:named|called|search for|name|for|باسم|اسمه|ابحث عن)\s+(.+)$");
            if (match.Success) query = match.Groups[1].Value;
        }
        var roleFilter = Has(t, @"\bdoctors?\b|اطباء|الاطباء") ? "Doctor" :
            Has(t, @"\bnurses?\b|ممرضين|الممرضون") ? "Nurse" :
            Has(t, @"\bpharmac(?:y|ies|ists?)\b|صيدليات|صيدلاني") ? "Pharmacy" :
            Has(t, @"\bpatients?\b|المرضى|مرضى") ? "Patient" :
            Has(t, @"\badmins?\b|الادمن") ? "Admin" : "";
        var countOnly = AIQuerySemantics.Operation(message) == AIQueryOperation.Count;
        return new(actionName, JsonSerializer.SerializeToElement(new { section, period, status = statusFilter, query, countOnly,
            inventoryMetric = role == "pharmacy" ? AIPharmacyIntent.InventoryMetric(message) : "",
            stockOperator = AIQueryFilters.Stock(message)?.Operator, stockThreshold = AIQueryFilters.Stock(message)?.Quantity,
            salesMetric = AIQueryFilters.SalesMetric(message), inventoryQuantity = role == "pharmacy" && AIPharmacyIntent.InventoryQuantity(message),
            locationType = role == "nurse" ? AINurseIntent.LocationFilter(message) : "",
            highestPrice = role == "nurse" && AINurseIntent.HighestPrice(message),
            financeMetric = AIFinanceIntent.Metric(message),
            roleFilter, language = ar ? "ar" : "en", from = dates.ElementAtOrDefault(0), to = dates.ElementAtOrDefault(1),
            compareFrom = dates.ElementAtOrDefault(2), compareTo = dates.ElementAtOrDefault(3) }), false, "");
    }
    private static string Translate(string status) => status switch {
        "Accepted" => "مقبول", "Rejected" => "مرفوض", "Completed" => "مكتمل", "Preparing" => "قيد التجهيز",
        "In Progress" => "قيد التنفيذ", "Out for Delivery" => "قيد التوصيل", _ => status };
}
