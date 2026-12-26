using System.Data;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class CareRequestsService(CarePlusDbContext db,WorkflowAccessService access,Microsoft.Extensions.Options.IOptions<BookingOptions> bookingOptions,DepositCalculator deposits)
{
    public async Task<object> AvailableAsync(string date,string time,decimal duration,string service,CancellationToken token)
    {
        var start=WorkflowInput.Start(date,time);
        if(duration<=0||duration>24||duration*60!=decimal.Truncate(duration*60))throw new ArgumentException("Choose a valid duration.");
        var serviceName=service switch {"Home care"=>"Home Nursing Visit","Hospital companion"=>"Companion Care Visit",_=>throw new ArgumentException("Choose a valid care service.")};
        var serviceId=await db.Set<CareService>().Where(s=>s.ServiceName==serviceName&&s.IsActive).Select(s=>s.CareServiceID).FirstOrDefaultAsync(token);
        if(serviceId==0)throw new ArgumentException("This service is unavailable.");
        var matchingServiceIds=await db.Set<CareService>().Where(s=>s.ServiceName==serviceName&&s.IsActive).Select(s=>s.CareServiceID).ToListAsync(token);
        var end=start.AddMinutes((double)(duration*60));var day=(byte)(((int)start.DayOfWeek+6)%7+1);
        var nurses=await (from n in db.Set<NurseProfile>().AsNoTracking() join u in db.Users.AsNoTracking() on n.UserID equals u.UserId
            where n.IsAvailable&&n.HourlyRate>0&&u.IsActive&&db.Set<ProfessionalApplication>().Any(a=>a.UserID==u.UserId&&a.Status=="Approved"&&a.LicenseExpiresAt>=DateOnly.FromDateTime(start))
            select new {n.NurseID,n.UserID,n.HourlyRate,u.FullName}).ToListAsync(token);
        var results=new List<object>();
        foreach(var nurse in nurses){
            if(!await CoversVisitAsync(nurse.NurseID,nurse.UserID,start,end,token))continue;
            var busy=await db.Set<CareRequest>().AsNoTracking().Where(c=>c.PreferredNurseID==nurse.NurseID&&c.Status!="Cancelled"&&c.Status!="Rejected"&&c.Status!="Expired"&&c.PreferredStartAt<end).ToListAsync(token);
            if(busy.Any(c=>c.PreferredStartAt.AddMinutes((double)c.DurationHours*60)>start))continue;
            var details=await db.UserProfiles.Where(p=>p.UserId==nurse.UserID).Select(p=>p.Details).FirstOrDefaultAsync(token);
            var meta=System.Text.Json.Nodes.JsonNode.Parse(details??"{}");
            if(!(meta?["careServiceIds"]?.AsArray().Any(id=>id is not null&&matchingServiceIds.Contains(id.GetValue<int>()))??false))continue;
            results.Add(new {id=nurse.UserID.ToString(),nurseId=nurse.NurseID.ToString(),name=nurse.FullName,hourlyRate=nurse.HourlyRate,totalPrice=decimal.Round(nurse.HourlyRate*duration,2),specialty=meta?["specialty"]?.ToString(),experience=meta?["experience"]?.ToString(),avatarData=meta?["avatarData"]?.ToString(),available=true});
        }
        return new {nurses=results,date,time,duration,message="Nurses must publish this service and working hours covering the entire visit, hold a current approved license, and have no overlapping visits. Ask the provider to check Care services I provide in My Profile; try a morning visit or another date within published hours."};
    }
    public async Task<int> CreateAsync(int patient,CareBookingRequest request,CancellationToken token,string? details = null)
    {
        var start=WorkflowInput.Start(request.Date,request.Time);
        if(request.Duration<=0 || request.Duration>24 || request.Duration*60!=decimal.Truncate(request.Duration*60)) throw new ArgumentException("Choose a visit duration between one minute and 24 hours.");
        if(string.IsNullOrWhiteSpace(request.ElderlyName)||request.ElderlyName.Length>150||string.IsNullOrWhiteSpace(request.Address)||request.Address.Length>700) throw new ArgumentException("Enter the recipient and visit address.");
        var serviceName=request.Service switch {"Home care"=>"Home Nursing Visit","Hospital companion"=>"Companion Care Visit",_=>throw new ArgumentException("Choose a valid care service.")};
        if(details is not null && !await CareRequestDetails.HasColumnAsync(db,token))
            throw new ArgumentException("Care request details are unavailable. The administrator must apply database/CareRequestDetails.sql.");
        var end=start.AddMinutes((double)(request.Duration*60));
        await using var transaction=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token);
        var nurse=await db.Set<NurseProfile>().FromSqlInterpolated($"SELECT * FROM dbo.NurseProfile WITH(UPDLOCK,HOLDLOCK) WHERE NurseID={request.NurseId}").SingleOrDefaultAsync(token);
        if(nurse is null || !nurse.IsAvailable || nurse.HourlyRate<=0) throw new ArgumentException("This nurse is unavailable.");
        if(!await db.Set<ProfessionalApplication>().AnyAsync(a=>a.UserID==nurse.UserID&&a.Status=="Approved"&&a.LicenseExpiresAt>=DateOnly.FromDateTime(start),token))throw new ArgumentException("This nurse does not have a current approved license.");
        await access.EligibleAsync(nurse.UserID,start,token);
        var day=(byte)(((int)start.DayOfWeek+6)%7+1);
        if(!await CoversVisitAsync(nurse.NurseID,nurse.UserID,start,end,token)) throw new ArgumentException("Choose a visit within the nurse's working hours.");
        var busy=await db.Set<CareRequest>().Where(c=>c.PreferredNurseID==nurse.NurseID && c.Status!="Cancelled" && c.Status!="Rejected" && c.Status!="Expired" && c.PreferredStartAt<end).ToListAsync(token);
        if(busy.Any(c=>c.PreferredStartAt.AddMinutes((double)c.DurationHours*60)>start)) throw new ArgumentException("This nurse already has an overlapping visit.");
        var service=await db.Set<CareService>().Where(s=>s.ServiceName==serviceName && s.IsActive).OrderBy(s=>s.CareServiceID).FirstOrDefaultAsync(token) ?? throw new ArgumentException("This service is unavailable.");
        var serviceDetails=await db.UserProfiles.Where(p=>p.UserId==nurse.UserID).Select(p=>p.Details).FirstOrDefaultAsync(token);
        var matchingIds=await db.Set<CareService>().Where(s=>s.ServiceName==serviceName&&s.IsActive).Select(s=>s.CareServiceID).ToListAsync(token);
        if(!(System.Text.Json.Nodes.JsonNode.Parse(serviceDetails??"{}")?["careServiceIds"]?.AsArray().Any(id=>id is not null&&matchingIds.Contains(id.GetValue<int>()))??false))throw new ArgumentException("This nurse does not provide the selected care service.");
        var row=new CareRequest {PatientUserID=patient,CareServiceID=service.CareServiceID,PreferredNurseID=nurse.NurseID,VisitAddressSnapshot=request.Address.Trim(),ElderlyName=request.ElderlyName.Trim(),PreferredStartAt=start,DurationHours=request.Duration,QuotedTotal=decimal.Round(nurse.HourlyRate*request.Duration,2,MidpointRounding.AwayFromZero),Status="Pending",CreatedAt=DateTime.UtcNow};
        db.Add(row);await db.SaveChangesAsync(token);
        if(details is not null)
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.CareRequest SET DetailsJson={details} WHERE CareRequestID={row.CareRequestID}",token);
        access.Notify(nurse.UserID,"New care request","A care request requires review.","Care",row.CareRequestID);await db.SaveChangesAsync(token);await transaction.CommitAsync(token);return row.CareRequestID;
    }

    private async Task<bool> CoversVisitAsync(int nurseId,int userId,DateTime start,DateTime end,CancellationToken token)
    {
        var schedules=await db.Set<NurseSchedule>().AsNoTracking().Where(s=>s.NurseID==nurseId).ToListAsync(token);
        var details=await db.UserProfiles.Where(p=>p.UserId==userId).Select(p=>p.Details).FirstOrDefaultAsync(token);
        var fullDays=System.Text.Json.JsonSerializer.Deserialize<int[]>(System.Text.Json.Nodes.JsonNode.Parse(details??"{}")?["nurseFullDayScheduleDays"]?.ToJsonString()??"[]")??[];
        var cursor=start;
        while(cursor<end)
        {
            var day=(byte)(((int)cursor.DayOfWeek+6)%7+1);
            var segmentEnd=end<cursor.Date.AddDays(1)?end:cursor.Date.AddDays(1);
            var covered=schedules.Any(s=>s.DayOfWeek==day&&s.StartTime<=cursor.TimeOfDay&&
                (fullDays.Contains(day)&&s.StartTime==TimeSpan.Zero&&s.EndTime==new TimeSpan(23,59,59)
                    ?segmentEnd<=cursor.Date.AddDays(1):segmentEnd<=cursor.Date.Add(s.EndTime)));
            if(!covered)return false;
            cursor=segmentEnd;
        }
        return true;
    }

    public async Task<int> ChangeAsync(int actor,bool admin,int id,StatusRequest request,CancellationToken token)
    {
        var status=WorkflowInput.Status(request.Status);
        await using var transaction=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token);
        var row=await db.Set<CareRequest>().FromSqlInterpolated($"SELECT * FROM dbo.CareRequest WITH(UPDLOCK,HOLDLOCK) WHERE CareRequestID={id}").SingleOrDefaultAsync(token) ?? throw new ArgumentException("Care request not found.");
        var nurse=await db.Set<NurseProfile>().SingleOrDefaultAsync(n=>n.NurseID==row.PreferredNurseID,token);
        var provider=nurse?.UserID==actor;
        if(!admin && !provider && !(row.PatientUserID==actor && status=="Cancelled")) throw new UnauthorizedAccessException();
        if(ScheduledRequestTimeService.IsDecisionOrCancellation(status) && ScheduledRequestTimeService.HasReached(row.PreferredStartAt,ScheduledRequestTimeService.NowAmman())) {
            if(row.Status=="Pending") {
                row.Status="Expired";
                access.Audit(actor,"Care request Expired","CareRequest",id);
                await db.SaveChangesAsync(token);await transaction.CommitAsync(token);
            }
            throw new ArgumentException(ScheduledRequestTimeService.PassedActionMessage);
        }
        if(row.Status is "Cancelled" or "Rejected" or "Expired" or "Completed") throw new ArgumentException("This request is already closed.");
        if(status=="Accepted" && row.Status=="Pending") {
            await access.EligibleAsync(nurse!.UserID,row.PreferredStartAt,token);
            db.Add(new CareAssignment {CareRequestID=id,NurseID=nurse.NurseID,Decision="Accepted",DecidedAt=DateTime.UtcNow,DepositDueAt=DateTime.UtcNow.AddMinutes(15)});
        }
        else if(status=="Cancelled" && row.Status is "Pending" or "Accepted" or "Awaiting Payment") row.CancelledAt=DateTime.UtcNow;
        else if(status=="Rejected" && row.Status=="Pending" && !string.IsNullOrWhiteSpace(request.Reason)) { }
        else if(status=="In Progress" && row.Status=="Confirmed") {
            var ammanNow=ScheduledRequestTimeService.NowAmman();
            var visitEndsAt=row.PreferredStartAt.AddMinutes((double)(row.DurationHours*60));
            if(ammanNow<row.PreferredStartAt) throw new ArgumentException("The visit cannot be started before its scheduled time.");
            if(ammanNow>=visitEndsAt) throw new ArgumentException("The scheduled visit window has passed and it can no longer be started.");
        }
        else if(status=="Completed" && row.Status=="In Progress") {
            var paid=await db.Set<Payment>().Where(p=>p.CareRequestID==id && p.Status=="Succeeded").SumAsync(p=>(decimal?)p.Amount,token) ?? 0;
            var requiredDeposit=deposits.Calculate(row.QuotedTotal,bookingOptions.Value.DepositPercent).Deposit;
            if(requiredDeposit<=0 || paid<requiredDeposit) throw new ArgumentException("The required deposit must be verified before completing this visit.");
        }
        else throw new ArgumentException("This status transition is not permitted.");
        row.Status=status;access.Audit(actor,"Care request "+status,"CareRequest",id,request.Reason);
        access.Notify(row.PatientUserID,"Care request updated",status=="Rejected" ? "Your care request was rejected. Reason: "+request.Reason : "Your care request is now "+status+".","Care",id);
        if(nurse is not null && nurse.UserID!=actor) access.Notify(nurse.UserID,"Care request updated",status=="Cancelled" ? "The patient cancelled a care request. Reason: "+request.Reason : "A care request is now "+status+".","Care",id);
        await db.SaveChangesAsync(token);await transaction.CommitAsync(token);return id;
    }
}
