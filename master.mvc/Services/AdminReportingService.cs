using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class AdminReportingService(CarePlusDbContext db,WorkflowAccessService access, FinancialProjectionService financial)
{
    public async Task<object> DashboardAsync(CancellationToken token)
    {
        var revenue = await financial.PlatformRevenueAsync(null, null, token);
        return new {users=await db.Users.CountAsync(token),doctors=await db.Set<DoctorProfile>().CountAsync(token),nurses=await db.Set<NurseProfile>().CountAsync(token),pharmacies=await db.Set<Pharmacy>().CountAsync(token),appointments=await db.Set<Appointment>().CountAsync(token),careRequests=await db.Set<CareRequest>().CountAsync(token),pendingVerifications=await db.Set<ProfessionalApplication>().CountAsync(a=>a.Status=="Pending Verification",token),verifiedRevenue=revenue.Total,verifiedCommission=revenue.Commissions,collectedPayments=revenue.Collected,storeRevenue=revenue.StoreSales,aiRevenue=revenue.AiSubscriptions,refunded=revenue.Refunded,pendingPayments=revenue.Pending,paymentsWithoutCommission=revenue.PaymentsWithoutCommission};
    }
    public async Task<object> RevenueAsync(CancellationToken token)
    {
        var payments=await db.Set<Payment>().AsNoTracking().Where(p=>p.Status=="Succeeded").OrderByDescending(p=>p.PaidAt)
            .Where(p=>p.PaidAt!=null).Select(p=>new {p.PaymentID,p.UserID,p.Amount,p.PaidAt,p.AppointmentID,p.CareRequestID,p.PharmacyOrderID,p.StoreOrderID,p.AIUsageID,
                CustomerName=db.Users.Where(u=>u.UserId==p.UserID).Select(u=>u.FullName).FirstOrDefault()}).ToListAsync(token);
        var commissions=await (from c in db.Set<Commission>().AsNoTracking() join p in db.Set<Payment>() on c.PaymentID equals p.PaymentID where p.Status=="Succeeded" select new {c.CommissionID,c.PaymentID,c.RateApplied,c.CommissionAmount,c.CreatedAt}).ToListAsync(token);
        var transactions=payments.Select(p=> {
            var service=p.AIUsageID.HasValue?"ai":p.AppointmentID.HasValue?"doctor":p.CareRequestID.HasValue?"care":p.PharmacyOrderID.HasValue?"pharmacy":p.StoreOrderID.HasValue?"store":"other";
            var amount=commissions.Where(c=>c.PaymentID==p.PaymentID).Sum(c=>c.CommissionAmount);
            var customer=string.IsNullOrWhiteSpace(p.CustomerName)?$"User #{p.UserID}":p.CustomerName.Trim();
            return new {id=p.PaymentID.ToString(),transactionId="PAY-"+p.PaymentID,service,serviceLabel=service,customer,provider="Nabda | نبضة",relatedId=(p.AppointmentID??p.CareRequestID??p.PharmacyOrderID??p.StoreOrderID??p.AIUsageID)?.ToString()??"",total=p.Amount,grossPaid=p.Amount,commission=amount,providerEarnings=service is "doctor" or "care" or "pharmacy" ? Math.Max(0,p.Amount-amount) : 0,paymentMethod="Recorded payment",status="Paid",date=p.PaidAt,revenue=service is "store" or "ai"?p.Amount:service == "other" ? 0 : amount,eligible=true,eligibleForGross=true,costKnown=false,paymentVerified=true,demo=false,recordType=service,record=new {paymentStatus="Paid",paymentVerified=true,paidAmount=p.Amount}};
        });
        var revenue = await financial.PlatformRevenueAsync(null, null, token);
        return new {ok=true,transactions,payments,commissions,totalRevenue=revenue.Total,totalCommission=revenue.Commissions,collectedPayments=revenue.Collected,storeRevenue=revenue.StoreSales,aiRevenue=revenue.AiSubscriptions,refunded=revenue.Refunded,pendingPayments=revenue.Pending,paymentsWithoutCommission=revenue.PaymentsWithoutCommission};
    }
    public async Task<int> SaveRateAsync(int actor,string serviceType,int? provider,decimal rate,CancellationToken token)
    {
        if(serviceType=="Doctor") serviceType="Appointment";
        if(serviceType is not ("Appointment" or "Care" or "Pharmacy" or "Store") || rate is <0 or >100) throw new ArgumentException("Choose a valid service and a rate from 0 to 100.");
        if(provider.HasValue && !await db.Users.AnyAsync(u=>u.UserId==provider,token)) throw new ArgumentException("Provider not found.");
        await using var transaction=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,token);
        await db.Set<CommissionRule>().Where(r=>r.ServiceType==serviceType && r.ProviderUserID==provider && r.IsActive).ExecuteUpdateAsync(s=>s.SetProperty(r=>r.IsActive,false),token);
        var rule=new CommissionRule {ServiceType=serviceType,ProviderUserID=provider,RatePercent=rate,EffectiveFrom=DateTime.UtcNow,IsActive=true};db.Add(rule);access.Audit(actor,"Commission rule updated","CommissionRule",0);await db.SaveChangesAsync(token);await transaction.CommitAsync(token);return rule.CommissionRuleID;
    }
}
