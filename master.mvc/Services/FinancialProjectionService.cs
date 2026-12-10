using System.Text.Json.Nodes;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class FinancialProjectionService(CarePlusDbContext db,Microsoft.Extensions.Options.IOptions<BookingOptions> bookingOptions,DepositCalculator deposits)
{
    public async Task<decimal> CommissionRateAsync(string type,int? provider,CancellationToken token)
    {
        var rules=await db.Set<CommissionRule>().AsNoTracking().Where(r=>r.IsActive&&r.EffectiveFrom<=DateTime.UtcNow&&r.ServiceType==type&&(r.ProviderUserID==null||r.ProviderUserID==provider)).OrderByDescending(r=>r.EffectiveFrom).ToListAsync(token);
        return rules.FirstOrDefault(r=>provider.HasValue&&r.ProviderUserID==provider)?.RatePercent??rules.FirstOrDefault(r=>r.ProviderUserID==null)?.RatePercent??0;
    }
    public async Task ApplyAsync(JsonObject result,CancellationToken token)
    {
        var rules=await db.Set<CommissionRule>().AsNoTracking().Where(r=>r.IsActive && r.EffectiveFrom<=DateTime.UtcNow).OrderByDescending(r=>r.EffectiveFrom).ToListAsync(token);
        decimal Default(string type)=>rules.FirstOrDefault(r=>r.ServiceType==type && r.ProviderUserID==null)?.RatePercent??0;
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
        var payments=await db.Set<Payment>().AsNoTracking().Where(p=>p.Status=="Succeeded" && ((p.AppointmentID.HasValue && appointmentIds.Contains(p.AppointmentID.Value))||(p.CareRequestID.HasValue&&careIds.Contains(p.CareRequestID.Value))||(p.StoreOrderID.HasValue&&storeIds.Contains(p.StoreOrderID.Value))||(p.PharmacyOrderID.HasValue&&pharmacyIds.Contains(p.PharmacyOrderID.Value)))).Select(p=>new {p.Amount,p.AppointmentID,p.CareRequestID,p.StoreOrderID,p.PharmacyOrderID}).ToListAsync(token);
        foreach(var row in appointments.Concat(care).Concat(orders).OfType<JsonObject>()) {
            var id=row["id"]!.ToString();var isAppointment=row["consultationFee"] is not null;var isCare=row["totalPrice"] is not null;
            var numeric=int.Parse(id.StartsWith("s-")||id.StartsWith("p-")?id[2..]:id);
            var paid=payments.Where(p=>isAppointment?p.AppointmentID==numeric:isCare?p.CareRequestID==numeric:id.StartsWith("s-")?p.StoreOrderID==numeric:p.PharmacyOrderID==numeric).Sum(p=>p.Amount);
            var total=decimal.Parse(row[isAppointment?"consultationFee":isCare?"totalPrice":"total"]!.ToString(),System.Globalization.CultureInfo.InvariantCulture);
            var rate=isAppointment?Default("Appointment"):isCare?Default("Care"):Default("Pharmacy");
            var providerId=row[isAppointment?"doctorId":isCare?"assignedNurseId":"pharmacyId"]?.ToString();
            if(providerId is not null && settings[isAppointment?"doctorRates":isCare?"careProviderRates":"pharmacyRates"]?[providerId] is JsonNode specific)rate=decimal.Parse(specific.ToString(),System.Globalization.CultureInfo.InvariantCulture);
            var commission=decimal.Round(total*rate/100,2,MidpointRounding.AwayFromZero);var deposit=isAppointment?decimal.Parse(row["depositAmount"]!.ToString(),System.Globalization.CultureInfo.InvariantCulture):isCare||id.StartsWith("p-",StringComparison.Ordinal)?deposits.Calculate(total,bookingOptions.Value.DepositPercent).Deposit:0;
            row["totalPaid"]=paid;row["paymentVerified"]=paid>0;row["paymentStatus"]=paid>=total&&total>0?"Paid":paid>0?"Partially Paid":"Pending";
            row["remainingBalance"]=Math.Max(0,total-paid);row["depositAmount"]=deposit;row["depositPaid"]=Math.Min(deposit,paid);row["depositPaymentStatus"]=deposit>0&&paid>=deposit?"Paid":"Pending";row["balancePaymentStatus"]=paid>=total?"Paid":"Pending";
            row["commissionRate"]=rate;row["commissionAmount"]=commission;row["commissionStatus"]=row["status"]?.ToString()=="Completed"&&paid>=total?"Pending Review":"Not earned";
            if(isAppointment) row["doctorNetEarnings"]=Math.Max(0,total-commission);
            if(isCare) {row["careCommissionRate"]=rate;row["careCommissionAmount"]=commission;row["depositRate"]=rate/100;}
            if(id.StartsWith("p-",StringComparison.Ordinal))row["customerCommissionAmount"]=commission;
            if(row["paymentDueAt"] is JsonValue due && DateTime.TryParse(due.ToString(),out var dueAt))row["paymentDueAt"]=DateTime.SpecifyKind(dueAt,DateTimeKind.Utc).ToString("O");
        }
    }
}
