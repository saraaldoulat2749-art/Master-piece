using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class AdminReportingService(CarePlusDbContext db,WorkflowAccessService access)
{
    public async Task<object> DashboardAsync(CancellationToken token)
    {
        var paid=await db.Set<Payment>().Where(p=>p.Status=="Succeeded").SumAsync(p=>(decimal?)p.Amount,token)??0;
        var commissions=await (from c in db.Set<Commission>() join p in db.Set<Payment>() on c.PaymentID equals p.PaymentID where p.Status=="Succeeded" select (decimal?)c.CommissionAmount).SumAsync(token)??0;
        return new {users=await db.Users.CountAsync(token),doctors=await db.Set<DoctorProfile>().CountAsync(token),nurses=await db.Set<NurseProfile>().CountAsync(token),pharmacies=await db.Set<Pharmacy>().CountAsync(token),appointments=await db.Set<Appointment>().CountAsync(token),careRequests=await db.Set<CareRequest>().CountAsync(token),pendingVerifications=await db.Set<ProfessionalApplication>().CountAsync(a=>a.Status=="Pending Verification",token),verifiedRevenue=paid,verifiedCommission=commissions};
    }
    public async Task<object> RevenueAsync(CancellationToken token)
    {
        var payments=await db.Set<Payment>().AsNoTracking().Where(p=>p.Status=="Succeeded").OrderByDescending(p=>p.PaidAt).Select(p=>new {p.PaymentID,p.Amount,p.PaidAt,p.AppointmentID,p.CareRequestID,p.PharmacyOrderID,p.StoreOrderID}).ToListAsync(token);
        var commissions=await (from c in db.Set<Commission>().AsNoTracking() join p in db.Set<Payment>() on c.PaymentID equals p.PaymentID where p.Status=="Succeeded" select new {c.CommissionID,c.PaymentID,c.RateApplied,c.CommissionAmount,c.CreatedAt}).ToListAsync(token);
        var transactions=payments.Select(p=> {
            var service=p.AppointmentID.HasValue?"doctor":p.CareRequestID.HasValue?"care":p.PharmacyOrderID.HasValue?"pharmacy":"store";
            var amount=commissions.Where(c=>c.PaymentID==p.PaymentID).Sum(c=>c.CommissionAmount);
            return new {id=p.PaymentID.ToString(),transactionId="PAY-"+p.PaymentID,service,serviceLabel=service,customer="Account",provider="CarePlus",relatedId=(p.AppointmentID??p.CareRequestID??p.PharmacyOrderID??p.StoreOrderID)?.ToString()??"",total=p.Amount,grossPaid=p.Amount,commission=amount,providerEarnings=Math.Max(0,p.Amount-amount),paymentMethod="Recorded payment",status="Paid",date=p.PaidAt,revenue=service=="store"?p.Amount:amount,eligible=true,eligibleForGross=true,costKnown=false,paymentVerified=true,demo=false,recordType=service,record=new {paymentStatus="Paid",paymentVerified=true,paidAmount=p.Amount}};
        });
        return new {ok=true,transactions,payments,commissions,totalRevenue=payments.Sum(p=>p.Amount),totalCommission=commissions.Sum(c=>c.CommissionAmount)};
    }
    public async Task<int> SaveRateAsync(int actor,string serviceType,int? provider,decimal rate,CancellationToken token)
    {
        if(serviceType=="Doctor") serviceType="Appointment";
        if(serviceType is not ("Appointment" or "Care" or "Pharmacy" or "Store") || rate is <0 or >100) throw new ArgumentException("Choose a valid service and a rate from 0 to 100.");
        if(provider.HasValue && !await db.Users.AnyAsync(u=>u.UserId==provider && u.IsActive,token)) throw new ArgumentException("Provider not found.");
        await using var transaction=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,token);
        await db.Set<CommissionRule>().Where(r=>r.ServiceType==serviceType && r.ProviderUserID==provider && r.IsActive).ExecuteUpdateAsync(s=>s.SetProperty(r=>r.IsActive,false),token);
        var rule=new CommissionRule {ServiceType=serviceType,ProviderUserID=provider,RatePercent=rate,EffectiveFrom=DateTime.UtcNow,IsActive=true};db.Add(rule);access.Audit(actor,"Commission rule updated","CommissionRule",0);await db.SaveChangesAsync(token);await transaction.CommitAsync(token);return rule.CommissionRuleID;
    }
}
