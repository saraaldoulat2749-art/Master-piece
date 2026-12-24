using System.Text.Json.Nodes;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class FinancialProjectionService(CarePlusDbContext db,Microsoft.Extensions.Options.IOptions<BookingOptions> bookingOptions,DepositCalculator deposits)
{
    public static decimal CommissionFor(decimal value, decimal rate) =>
        decimal.Round(value * rate / 100m, 2, MidpointRounding.AwayFromZero);

    private sealed record WorkItem(string Type, int Id, int Provider, decimal Value, decimal Total, string Status);
    public sealed record WorkspaceSummary(decimal Value, decimal CompletedValue, decimal EstimatedCommission,
        decimal EstimatedNet, decimal Collected, decimal Outstanding, decimal Pending, decimal RecordedCommission);

    public sealed record PlatformRevenue(decimal Total, decimal Commissions, decimal StoreSales,
        decimal AiSubscriptions, decimal Collected, decimal Pending, decimal Refunded, int PaymentsWithoutCommission);

    private IQueryable<Payment> PaidLedger(DateTime? start, DateTime? end)
    {
        var from = AIWorkspaceDates.ToUtc(start);
        var to = AIWorkspaceDates.ToUtc(end);
        var paid = db.Set<Payment>().AsNoTracking().Where(p => p.Status == "Succeeded" && p.PaidAt != null);
        if (from.HasValue) paid = paid.Where(p => p.PaidAt >= from.Value);
        if (to.HasValue) paid = paid.Where(p => p.PaidAt < to.Value);
        return paid;
    }

    private static IQueryable<Payment> ProviderPayments(IQueryable<Payment> paid) => paid.Where(p =>
        p.AIUsageID == null && p.StoreOrderID == null &&
        (p.AppointmentID != null || p.CareRequestID != null || p.PharmacyOrderID != null));

    public async Task<(decimal Amount, int Missing)> CommissionLedgerAsync(string type, DateTime? start, DateTime? end, CancellationToken token)
    {
        var paid = ProviderPayments(PaidLedger(start, end));
        paid = type switch {
            "Appointment" => paid.Where(p => p.AppointmentID != null),
            "Care" => paid.Where(p => p.CareRequestID != null),
            "Pharmacy" => paid.Where(p => p.PharmacyOrderID != null),
            "" => paid,
            _ => throw new ArgumentException("Unsupported commission type.") };
        var amount = await (from c in db.Set<Commission>().AsNoTracking()
            join p in paid on c.PaymentID equals p.PaymentID select (decimal?)c.CommissionAmount).SumAsync(token) ?? 0;
        var missing = await paid.CountAsync(p => !db.Set<Commission>().Any(c => c.PaymentID == p.PaymentID), token);
        return (amount, missing);
    }

    // One row per payment. Invoices and subscription activations refer to these
    // payments and must not be added to revenue a second time.
    public async Task<PlatformRevenue> PlatformRevenueAsync(DateTime? start, DateTime? end, CancellationToken token)
    {
        var from = AIWorkspaceDates.ToUtc(start);
        var to = AIWorkspaceDates.ToUtc(end);
        var ledger = db.Set<Payment>().AsNoTracking();
        var paid = PaidLedger(start, end);
        var ai = await paid.Where(p => p.AIUsageID != null).SumAsync(p => (decimal?)p.Amount, token) ?? 0;
        var store = await paid.Where(p => p.AIUsageID == null && p.StoreOrderID != null)
            .SumAsync(p => (decimal?)p.Amount, token) ?? 0;
        var (commission, missing) = await CommissionLedgerAsync("", start, end, token);
        var collected = await paid.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
        var pending = ledger.Where(p => p.Status == "Pending");
        if (from.HasValue) pending = pending.Where(p => p.CreatedAt >= from.Value);
        if (to.HasValue) pending = pending.Where(p => p.CreatedAt < to.Value);
        var refunded = ledger.Where(p => (p.Status == "Refunded" || p.Status == "Reversed") && p.PaidAt != null);
        if (from.HasValue) refunded = refunded.Where(p => p.PaidAt >= from.Value);
        if (to.HasValue) refunded = refunded.Where(p => p.PaidAt < to.Value);
        return new(commission + store + ai, commission, store, ai, collected,
            await pending.SumAsync(p => (decimal?)p.Amount, token) ?? 0,
            await refunded.SumAsync(p => (decimal?)p.Amount, token) ?? 0, missing);
    }

    // The dashboard projects a provider's share from completed service values and
    // configured rates. Payment and commission ledger totals are reported separately.
    public async Task<WorkspaceSummary> SummarizeWorkspaceAsync(string role, int userId,
        DateTime? start, DateTime? end, CancellationToken token)
    {
        var utcStart = AIWorkspaceDates.ToUtc(start);
        var utcEnd = AIWorkspaceDates.ToUtc(end);
        var items = new List<WorkItem>();
        if (role is "doctor" or "admin")
        {
            var q = from a in db.Set<Appointment>().AsNoTracking()
                    join d in db.Set<DoctorProfile>().AsNoTracking() on a.DoctorID equals d.DoctorID
                    where (role == "admin" || d.UserID == userId) &&
                        (!start.HasValue || a.StartsAt >= start.Value)
                        && (!end.HasValue || a.StartsAt < end.Value)
                    select new { a.AppointmentID, d.UserID, a.ConsultationFee, a.Status };
            items.AddRange((await q.ToListAsync(token)).Select(a => new WorkItem("Appointment", a.AppointmentID, a.UserID, a.ConsultationFee, a.ConsultationFee, a.Status)));
        }
        if (role is "nurse" or "admin")
        {
            var q = from c in db.Set<CareRequest>().AsNoTracking()
                    join n in db.Set<NurseProfile>().AsNoTracking() on c.PreferredNurseID equals (int?)n.NurseID
                    where (role == "admin" || n.UserID == userId) &&
                        (!start.HasValue || c.PreferredStartAt >= start.Value)
                        && (!end.HasValue || c.PreferredStartAt < end.Value)
                    select new { c.CareRequestID, n.UserID, c.QuotedTotal, c.Status };
            items.AddRange((await q.ToListAsync(token)).Select(c => new WorkItem("Care", c.CareRequestID, c.UserID, c.QuotedTotal, c.QuotedTotal, c.Status)));
        }
        if (role is "pharmacy" or "admin")
        {
            var q = from o in db.Set<PharmacyOrder>().AsNoTracking()
                    join p in db.Set<Pharmacy>().AsNoTracking() on o.PharmacyID equals p.PharmacyID
                    where (role == "admin" || p.UserID == userId) &&
                        (!utcStart.HasValue || ((o.Status == "Completed" || o.Status == "Delivered") ? o.DeliveredAt ?? o.CreatedAt : o.CreatedAt) >= utcStart.Value) &&
                        (!utcEnd.HasValue || ((o.Status == "Completed" || o.Status == "Delivered") ? o.DeliveredAt ?? o.CreatedAt : o.CreatedAt) < utcEnd.Value)
                    select new { o.PharmacyOrderID, p.UserID, o.TotalAmount, o.DeliveryFee, o.Status };
            // The existing pharmacy dashboard projects the customer commission
            // on the stored order total when no separate subtotal is available.
            items.AddRange((await q.ToListAsync(token)).Select(o => new WorkItem("Pharmacy", o.PharmacyOrderID, o.UserID,
                o.TotalAmount, o.TotalAmount, o.Status)));
        }
        if (role == "admin")
        {
            var orders = await db.StoreOrders.AsNoTracking().Where(o =>
                (!utcStart.HasValue || o.CreatedAt >= utcStart.Value) && (!utcEnd.HasValue || o.CreatedAt < utcEnd.Value))
                .Select(o => new { o.StoreOrderId, o.TotalAmount, o.Status }).ToListAsync(token);
            items.AddRange(orders.Select(o => new WorkItem("Store", o.StoreOrderId, 0, o.TotalAmount, o.TotalAmount, o.Status)));
        }
        var rules = await db.Set<CommissionRule>().AsNoTracking().Where(r => r.IsActive && r.EffectiveFrom <= DateTime.UtcNow)
            .OrderByDescending(r => r.EffectiveFrom).ThenByDescending(r => r.CommissionRuleID).ToListAsync(token);
        decimal Rate(WorkItem item) => rules.FirstOrDefault(r => r.ServiceType == item.Type && r.ProviderUserID == item.Provider && item.Provider != 0)?.RatePercent
            ?? rules.FirstOrDefault(r => r.ServiceType == item.Type && r.ProviderUserID == null)?.RatePercent
            ?? (item.Type is "Appointment" or "Care" or "Pharmacy" ? 20m : 0m);
        var appointmentIds = items.Where(i => i.Type == "Appointment").Select(i => i.Id).ToArray();
        var careIds = items.Where(i => i.Type == "Care").Select(i => i.Id).ToArray();
        var pharmacyIds = items.Where(i => i.Type == "Pharmacy").Select(i => i.Id).ToArray();
        var storeIds = items.Where(i => i.Type == "Store").Select(i => i.Id).ToArray();
        var payments = await db.Set<Payment>().AsNoTracking().Where(p =>
            (p.AppointmentID.HasValue && appointmentIds.Contains(p.AppointmentID.Value)) ||
            (p.CareRequestID.HasValue && careIds.Contains(p.CareRequestID.Value)) ||
            (p.PharmacyOrderID.HasValue && pharmacyIds.Contains(p.PharmacyOrderID.Value)) ||
            (p.StoreOrderID.HasValue && storeIds.Contains(p.StoreOrderID.Value)))
            .Select(p => new { p.PaymentID, p.AppointmentID, p.CareRequestID, p.PharmacyOrderID, p.StoreOrderID, p.Amount, p.Status }).ToListAsync(token);
        static (string, int) Key(int? appointment, int? care, int? pharmacy, int? store) =>
            appointment.HasValue ? ("Appointment", appointment.Value) : care.HasValue ? ("Care", care.Value) :
            pharmacy.HasValue ? ("Pharmacy", pharmacy.Value) : ("Store", store!.Value);
        var reversed = payments.Where(p => p.Status is "Refunded" or "Reversed")
            .Select(p => Key(p.AppointmentID, p.CareRequestID, p.PharmacyOrderID, p.StoreOrderID)).ToHashSet();
        // Match the profiles' exclusion of reversed services from earned amounts.
        var active = items.Where(i => i.Status is not ("Cancelled" or "Rejected" or "Expired") && !reversed.Contains((i.Type, i.Id))).ToList();
        var completed = active.Where(i => i.Status == "Completed" ||
            i.Type is "Pharmacy" or "Store" && i.Status == "Delivered").ToList();
        var estimated = completed.Sum(i => CommissionFor(i.Value, Rate(i)));
        var providerNet = completed.Sum(i => i.Type switch {
            "Appointment" or "Care" => i.Value - CommissionFor(i.Value, Rate(i)),
            "Pharmacy" => i.Value,
            _ => 0m
        });
        var collected = payments.Where(p => p.Status == "Succeeded").Sum(p => p.Amount);
        var paidByItem = new Dictionary<(string, int), decimal>();
        foreach (var p in payments.Where(p => p.Status == "Succeeded"))
        {
            var key = Key(p.AppointmentID, p.CareRequestID, p.PharmacyOrderID, p.StoreOrderID);
            paidByItem[key] = paidByItem.GetValueOrDefault(key) + p.Amount;
        }
        var outstanding = active.Sum(i => Math.Max(0, i.Total - paidByItem.GetValueOrDefault((i.Type, i.Id))));
        var paidIds = payments.Where(p => p.Status == "Succeeded").Select(p => p.PaymentID).ToArray();
        var recorded = await db.Set<Commission>().Where(c => paidIds.Contains(c.PaymentID))
            .SumAsync(c => (decimal?)c.CommissionAmount, token) ?? 0;
        var pending = payments.Where(p => p.Status == "Pending").Sum(p => p.Amount);
        if (role == "doctor")
        {
            var doctorLedger = from p in db.Set<Payment>().AsNoTracking()
                join a in db.Set<Appointment>().AsNoTracking() on p.AppointmentID equals (int?)a.AppointmentID
                join d in db.Set<DoctorProfile>().AsNoTracking() on a.DoctorID equals d.DoctorID
                where d.UserID == userId select p;
            var received = doctorLedger.Where(p => p.Status == "Succeeded");
            if (utcStart.HasValue) received = received.Where(p => p.PaidAt >= utcStart.Value);
            if (utcEnd.HasValue) received = received.Where(p => p.PaidAt < utcEnd.Value);
            collected = await received.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
            recorded = await (from c in db.Set<Commission>().AsNoTracking() join p in received on c.PaymentID equals p.PaymentID
                select (decimal?)c.CommissionAmount).SumAsync(token) ?? 0;
            var waiting = doctorLedger.Where(p => p.Status == "Pending");
            if (utcStart.HasValue) waiting = waiting.Where(p => p.CreatedAt >= utcStart.Value);
            if (utcEnd.HasValue) waiting = waiting.Where(p => p.CreatedAt < utcEnd.Value);
            pending = await waiting.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
        }
        if (role == "nurse")
        {
            // Service values and balances use the visit date. Cash and ledger
            // commission use the payment date, including deposits for visits
            // scheduled outside the requested period.
            var nurseLedger = from p in db.Set<Payment>().AsNoTracking()
                join c in db.Set<CareRequest>().AsNoTracking() on p.CareRequestID equals (int?)c.CareRequestID
                join n in db.Set<NurseProfile>().AsNoTracking() on c.PreferredNurseID equals (int?)n.NurseID
                where n.UserID == userId select p;
            var received = nurseLedger.Where(p => p.Status == "Succeeded");
            if (utcStart.HasValue) received = received.Where(p => p.PaidAt >= utcStart.Value);
            if (utcEnd.HasValue) received = received.Where(p => p.PaidAt < utcEnd.Value);
            collected = await received.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
            recorded = await (from c in db.Set<Commission>().AsNoTracking() join p in received on c.PaymentID equals p.PaymentID
                select (decimal?)c.CommissionAmount).SumAsync(token) ?? 0;
            var waiting = nurseLedger.Where(p => p.Status == "Pending");
            if (utcStart.HasValue) waiting = waiting.Where(p => p.CreatedAt >= utcStart.Value);
            if (utcEnd.HasValue) waiting = waiting.Where(p => p.CreatedAt < utcEnd.Value);
            pending = await waiting.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
        }
        if (role == "pharmacy")
        {
            // Pharmacy platform payments can be deposits; the medicine sale
            // itself may be settled outside the gateway.
            var pharmacyLedger = from p in db.Set<Payment>().AsNoTracking()
                join o in db.Set<PharmacyOrder>().AsNoTracking() on p.PharmacyOrderID equals (int?)o.PharmacyOrderID
                join ph in db.Set<Pharmacy>().AsNoTracking() on o.PharmacyID equals ph.PharmacyID
                where ph.UserID == userId select p;
            var received = pharmacyLedger.Where(p => p.Status == "Succeeded");
            if (utcStart.HasValue) received = received.Where(p => p.PaidAt >= utcStart.Value);
            if (utcEnd.HasValue) received = received.Where(p => p.PaidAt < utcEnd.Value);
            collected = await received.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
            recorded = await (from c in db.Set<Commission>().AsNoTracking() join p in received on c.PaymentID equals p.PaymentID
                select (decimal?)c.CommissionAmount).SumAsync(token) ?? 0;
            var waiting = pharmacyLedger.Where(p => p.Status == "Pending");
            if (utcStart.HasValue) waiting = waiting.Where(p => p.CreatedAt >= utcStart.Value);
            if (utcEnd.HasValue) waiting = waiting.Where(p => p.CreatedAt < utcEnd.Value);
            pending = await waiting.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
        }
        if (role == "admin")
        {
            // Match the admin dashboard's verified-payment ledger, including AI
            // subscription payments. PaidAt is stored in UTC.
            var ledger = db.Set<Payment>().AsNoTracking().Where(p =>
                (!utcStart.HasValue || p.PaidAt >= utcStart.Value) && (!utcEnd.HasValue || p.PaidAt < utcEnd.Value));
            collected = await ledger.Where(p => p.Status == "Succeeded").SumAsync(p => (decimal?)p.Amount, token) ?? 0;
            recorded = await (from c in db.Set<Commission>().AsNoTracking() join p in ledger on c.PaymentID equals p.PaymentID
                where p.Status == "Succeeded" select (decimal?)c.CommissionAmount).SumAsync(token) ?? 0;
            var pendingLedger = db.Set<Payment>().AsNoTracking().Where(p => p.Status == "Pending" &&
                (!utcStart.HasValue || p.CreatedAt >= utcStart.Value) && (!utcEnd.HasValue || p.CreatedAt < utcEnd.Value));
            pending = await pendingLedger.SumAsync(p => (decimal?)p.Amount, token) ?? 0;
        }
        return new(active.Sum(i => i.Value), completed.Sum(i => i.Value), estimated,
            providerNet, collected, outstanding,
            pending, recorded);
    }
    public async Task<decimal> CommissionRateAsync(string type,int? provider,CancellationToken token)
    {
        var rules=await db.Set<CommissionRule>().AsNoTracking().Where(r=>r.IsActive&&r.EffectiveFrom<=DateTime.UtcNow&&r.ServiceType==type&&(r.ProviderUserID==null||r.ProviderUserID==provider)).OrderByDescending(r=>r.EffectiveFrom).ToListAsync(token);
        return rules.FirstOrDefault(r=>provider.HasValue&&r.ProviderUserID==provider)?.RatePercent??rules.FirstOrDefault(r=>r.ProviderUserID==null)?.RatePercent??(type is "Appointment" or "Pharmacy" or "Care"?20m:0m);
    }
    public async Task ApplyAsync(JsonObject result,CancellationToken token)
    {
        var rules=await db.Set<CommissionRule>().AsNoTracking().Where(r=>r.IsActive && r.EffectiveFrom<=DateTime.UtcNow).OrderByDescending(r=>r.EffectiveFrom).ToListAsync(token);
        decimal Default(string type)=>rules.FirstOrDefault(r=>r.ServiceType==type && r.ProviderUserID==null)?.RatePercent??(type is "Appointment" or "Pharmacy" or "Care"?20m:0m);
        var settings=new JsonObject { ["defaultRate"]=Default("Pharmacy"),["doctorCommissionRate"]=Default("Appointment"),["careCommissionRate"]=Default("Care"),["pharmacyRates"]=new JsonObject(),["doctorRates"]=new JsonObject(),["careProviderRates"]=new JsonObject() };
        var users=result["users"]?.AsArray()??new JsonArray();
        foreach(var user in users.OfType<JsonObject>()) {
            if(!int.TryParse(user["id"]?.ToString(),out var userId))continue;
            var kind=user["role"]?.ToString().ToLowerInvariant();var type=kind=="doctor"?"Appointment":kind=="nurse"?"Care":"Pharmacy";
            var rate=rules.FirstOrDefault(r=>r.ProviderUserID==userId && r.ServiceType==type)?.RatePercent??Default(type);
            var providerId=user[(kind??"")+"Id"]?.ToString();
            if(providerId is not null) ((JsonObject)settings[kind=="doctor"?"doctorRates":kind=="nurse"?"careProviderRates":"pharmacyRates"]!)[providerId]=rate;
        }
        result["commissionSettings"]=settings;
        var appointments=result["appointments"]?.AsArray()??new JsonArray();var care=result["careRequests"]?.AsArray()??new JsonArray();var orders=result["orders"]?.AsArray()??new JsonArray();
        var appointmentIds=appointments.Select(a=>int.Parse(a!["id"]!.ToString())).ToArray();
        var careIds=care.Select(a=>int.Parse(a!["id"]!.ToString())).ToArray();
        var storeIds=orders.Where(o=>o!["id"]!.ToString().StartsWith("s-")).Select(o=>int.Parse(o!["id"]!.ToString()[2..])).ToArray();
        var pharmacyIds=orders.Where(o=>o!["id"]!.ToString().StartsWith("p-")).Select(o=>int.Parse(o!["id"]!.ToString()[2..])).ToArray();
        var payments=await db.Set<Payment>().AsNoTracking().Where(p=>(p.Status=="Succeeded"||p.Status=="Refunded"||p.Status=="Reversed") && ((p.AppointmentID.HasValue && appointmentIds.Contains(p.AppointmentID.Value))||(p.CareRequestID.HasValue&&careIds.Contains(p.CareRequestID.Value))||(p.StoreOrderID.HasValue&&storeIds.Contains(p.StoreOrderID.Value))||(p.PharmacyOrderID.HasValue&&pharmacyIds.Contains(p.PharmacyOrderID.Value)))).Select(p=>new {p.Amount,p.Status,p.AppointmentID,p.CareRequestID,p.StoreOrderID,p.PharmacyOrderID}).ToListAsync(token);
        foreach(var row in appointments.Concat(care).Concat(orders).OfType<JsonObject>()) {
            var id=row["id"]!.ToString();var isAppointment=row["consultationFee"] is not null;var isCare=row["totalPrice"] is not null;
            var numeric=int.Parse(id.StartsWith("s-")||id.StartsWith("p-")?id[2..]:id);
            var related=payments.Where(p=>isAppointment?p.AppointmentID==numeric:isCare?p.CareRequestID==numeric:id.StartsWith("s-")?p.StoreOrderID==numeric:p.PharmacyOrderID==numeric).ToList();
            var paid=related.Where(p=>p.Status=="Succeeded").Sum(p=>p.Amount);
            var reversed=related.Any(p=>p.Status is "Refunded" or "Reversed");
            var total=decimal.Parse(row[isAppointment?"consultationFee":isCare?"totalPrice":"total"]!.ToString(),System.Globalization.CultureInfo.InvariantCulture);
            var rate=isAppointment?Default("Appointment"):isCare?Default("Care"):Default("Pharmacy");
            var providerId=row[isAppointment?"doctorId":isCare?"assignedNurseId":"pharmacyId"]?.ToString();
            if(providerId is not null && settings[isAppointment?"doctorRates":isCare?"careProviderRates":"pharmacyRates"]?[providerId] is JsonNode specific)rate=decimal.Parse(specific.ToString(),System.Globalization.CultureInfo.InvariantCulture);
            var commission=CommissionFor(total,rate);var deposit=isAppointment?decimal.Parse(row["depositAmount"]!.ToString(),System.Globalization.CultureInfo.InvariantCulture):isCare||id.StartsWith("p-",StringComparison.Ordinal)?deposits.Calculate(total,bookingOptions.Value.DepositPercent).Deposit:0;
            row["totalPaid"]=paid;row["paymentVerified"]=paid>0;row["paymentStatus"]=paid>=total&&total>0?"Paid":paid>0?"Partially Paid":"Pending";
            row["remainingBalance"]=Math.Max(0,total-paid);row["depositAmount"]=deposit;row["depositPaid"]=Math.Min(deposit,paid);row["depositPaymentStatus"]=deposit>0&&paid>=deposit?"Paid":"Pending";row["balancePaymentStatus"]=paid>=total?"Paid":"Pending";
            row["commissionRate"]=rate;row["commissionAmount"]=commission;row["commissionStatus"]=row["status"]?.ToString()=="Completed"&&paid>=total?"Pending Review":"Not earned";
            if(reversed) { row["refundStatus"]="Refunded"; row["paymentStatus"]="Refunded"; row["commissionStatus"]="Reversed"; row["remainingBalance"]=0; }
            if(isAppointment) row["doctorNetEarnings"]=Math.Max(0,total-commission);
            if(isCare) {row["careCommissionRate"]=rate;row["careCommissionAmount"]=commission;row["depositRate"]=rate/100;}
            if(id.StartsWith("p-",StringComparison.Ordinal)) {
                row["customerCommissionAmount"]=commission;
            }
            // Closing a request removes its outstanding obligation. A successful
            // payment remains in the ledger until the payment system records a refund.
            if (row["status"]?.ToString() is "Cancelled" or "Rejected" or "Expired")
                row["remainingBalance"]=0;
            if(row["paymentDueAt"] is JsonValue due && DateTime.TryParse(due.ToString(),out var dueAt))row["paymentDueAt"]=DateTime.SpecifyKind(dueAt,DateTimeKind.Utc).ToString("O");
        }
    }
}
