using System.Data;
using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class ProviderService(CarePlusDbContext db,WorkflowAccessService access)
{
    public async Task<object> NurseServicesAsync(int actor,CancellationToken token)
    {
        var details=await db.UserProfiles.Where(p=>p.UserId==actor).Select(p=>p.Details).FirstOrDefaultAsync(token);
        var ids=System.Text.Json.Nodes.JsonNode.Parse(details??"{}")?["careServiceIds"]?.Deserialize<int[]>()??[];
        var rows=await db.Set<CareService>().AsNoTracking().Where(s=>s.IsActive).OrderBy(s=>s.CareServiceID).Select(s=>new {id=s.CareServiceID,name=s.ServiceName,description=s.Description}).ToListAsync(token);
        var groups=rows.GroupBy(s=>s.name.Trim(),StringComparer.OrdinalIgnoreCase).ToList();
        return new {selectedIds=groups.Where(g=>g.Any(s=>ids.Contains(s.id))).Select(g=>g.First().id).ToArray(),services=groups.Select(g=>g.First()).ToList()};
    }
    public async Task SaveNurseServicesAsync(int actor,int[] ids,CancellationToken token)
    {
        if(ids.Length>100||ids.Distinct().Count()!=ids.Length)throw new ArgumentException("Choose distinct care services.");
        await using var transaction=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token);
        await db.Set<NurseProfile>().FromSqlInterpolated($"SELECT * FROM dbo.NurseProfile WITH(UPDLOCK,HOLDLOCK) WHERE UserID={actor}").SingleAsync(token);
        if(await db.Set<CareService>().CountAsync(s=>ids.Contains(s.CareServiceID)&&s.IsActive,token)!=ids.Length)throw new ArgumentException("Choose active care services.");
        var profile=await db.UserProfiles.SingleOrDefaultAsync(p=>p.UserId==actor,token);
        if(profile is null){profile=new CarePlus.Mvc.Data.Entities.UserProfile{UserId=actor};db.Add(profile);}
        var meta=System.Text.Json.Nodes.JsonNode.Parse(profile.Details)?.AsObject()??new System.Text.Json.Nodes.JsonObject();meta["careServiceIds"]=JsonSerializer.SerializeToNode(ids);profile.Details=meta.ToJsonString();
        access.Audit(actor,"Nurse services updated","NurseProfile",actor);await db.SaveChangesAsync(token);await transaction.CommitAsync(token);
    }
    public async Task SaveTimeOffAsync(int actor,JsonElement holidays,CancellationToken token)
    {
        if(holidays.ValueKind!=JsonValueKind.Array||holidays.GetArrayLength()>366)throw new ArgumentException("Choose valid unavailable dates.");
        var doctor=await db.Set<DoctorProfile>().SingleAsync(d=>d.UserID==actor,token);
        var today=TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman")).Date;
        var dates=new List<DoctorTimeOff>();
        foreach(var item in holidays.EnumerateArray()) {
            if(!DateOnly.TryParseExact(WorkflowInput.Text(item,"date"),"yyyy-MM-dd",out var day))throw new ArgumentException("Choose a valid unavailable date.");
            var start=day.ToDateTime(TimeOnly.MinValue);var end=start.AddDays(1);if(end<=today)continue;
            if(await db.Set<Appointment>().AnyAsync(a=>a.DoctorID==doctor.DoctorID&&a.StartsAt<end&&a.EndsAt>start&&a.Status!="Cancelled"&&a.Status!="Rejected"&&a.Status!="Expired",token))throw new ArgumentException("An existing appointment overlaps an unavailable date.");
            var reason=WorkflowInput.Text(item,"note");if(reason.Length>500)throw new ArgumentException("The unavailable-date note is too long.");
            if(!dates.Any(d=>d.StartAt==start))dates.Add(new DoctorTimeOff {DoctorID=doctor.DoctorID,StartAt=start,EndAt=end,Reason=reason});
        }
        await db.Set<DoctorTimeOff>().Where(d=>d.DoctorID==doctor.DoctorID&&d.EndAt>today).ExecuteDeleteAsync(token);
        db.AddRange(dates);await db.SaveChangesAsync(token);
    }
    public async Task SaveProfileAsync(int actor,string role,JsonElement data,CancellationToken token)
    {
        var name=WorkflowInput.Text(data,"name").Trim();var address=WorkflowInput.Text(data,"address");var fee=WorkflowInput.Amount(data,role=="doctor"?"fee":"hourlyRate");
        if(name.Length is <2 or >150 || address.Length>700 || fee<=0 || fee>100000) throw new ArgumentException("Enter a valid name, address and service price.");
        var experience=WorkflowInput.Text(data,"experience").Trim();
        if(experience.Length>0 && (!int.TryParse(experience,System.Globalization.NumberStyles.None,System.Globalization.CultureInfo.InvariantCulture,out var years) || years is <0 or >70)) throw new ArgumentException("Enter a valid experience value from 0 to 70 years.");
        var qualifications=WorkflowInput.Text(data,"qualifications").Trim();
        var license=WorkflowInput.Text(data,"license").Trim();
        var photo=WorkflowInput.Text(data,"photo").Trim();
        if(qualifications.Length>250 || license.Length>100 || photo.Length>2048) throw new ArgumentException("One or more profile details are too long.");
        if(photo.Length>0 && (!Uri.TryCreate(photo,UriKind.Absolute,out var photoUri) || photoUri.Scheme is not ("http" or "https"))) throw new ArgumentException("Enter a valid profile photo URL.");
        await using var transaction=db.Database.CurrentTransaction is null?await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token):null;
        var user=await db.Users.SingleAsync(u=>u.UserId==actor && u.IsActive,token);user.FullName=name;
        var phone=WorkflowInput.Text(data,"phone");if(phone.Length>0) {if(!System.Text.RegularExpressions.Regex.IsMatch(phone,@"^07\d{8}$")) throw new ArgumentException("Enter a valid Jordanian phone number.");user.Phone=phone;}
        if(role=="doctor") {
            var row=await db.Set<DoctorProfile>().SingleAsync(d=>d.UserID==actor,token);var specialty=WorkflowInput.Text(data,"specialty");
            if(specialty.Length>0) row.SpecialtyID=(await db.Set<Specialty>().SingleOrDefaultAsync(s=>s.SpecialtyName==specialty,token) ?? throw new ArgumentException("Choose an existing specialty.")).SpecialtyID;
            row.ClinicName=WorkflowInput.Text(data,"workplace");row.ClinicAddress=address;row.ConsultationFee=fee;row.IsAvailable=true;
        } else {
            var row=await db.Set<NurseProfile>().SingleAsync(n=>n.UserID==actor,token);row.HourlyRate=fee;row.IsAvailable=true;row.ServiceArea=WorkflowInput.Text(data,"area");
        }
        // Keep the editable profile fields in the shared user profile record. Admin's
        // bootstrap already expands this JSON onto the user record, so changes made
        // by providers are visible to the admin pages on their next refresh.
        var profile=await db.UserProfiles.SingleOrDefaultAsync(p=>p.UserId==actor,token);
        if(profile is null){profile=new CarePlus.Mvc.Data.Entities.UserProfile{UserId=actor};db.Add(profile);}
        var metadata=System.Text.Json.Nodes.JsonNode.Parse(string.IsNullOrWhiteSpace(profile.Details)?"{}":profile.Details)?.AsObject()??new System.Text.Json.Nodes.JsonObject();
        if(data.TryGetProperty("experience",out _)) metadata["experience"]=experience;
        if(data.TryGetProperty("qualifications",out _)) metadata["qualifications"]=qualifications;
        if(data.TryGetProperty("license",out _)) metadata["license"]=license;
        if(data.TryGetProperty("photo",out _)) metadata["photo"]=photo;
        if(role=="nurse" && data.TryGetProperty("specialty",out var serviceArea)) metadata["specialty"]=serviceArea.ToString().Trim();
        profile.Details=metadata.ToJsonString();
        access.Audit(actor,"Provider profile updated",role,actor);await db.SaveChangesAsync(token);if(transaction is not null)await transaction.CommitAsync(token);
    }

    public async Task SaveScheduleAsync(int actor,string role,List<ScheduleDayRequest> days,CancellationToken token)
    {
        if(days.Count>7 || days.Select(d=>d.Day).Distinct().Count()!=days.Count) throw new ArgumentException("Choose distinct working days.");
        var hours=days.Select(d=>{
            if(d.Day is <0 or >6 || !TimeSpan.TryParseExact(d.Start,@"hh\:mm",null,out var start) || !TimeSpan.TryParseExact(d.End,@"hh\:mm",null,out var end)) throw new ArgumentException("Enter valid working hours.");
            if(role=="nurse"&&d.FullDay){start=TimeSpan.Zero;end=new TimeSpan(23,59,59);}
            else if(start>=end)throw new ArgumentException("The shift end must be after its start. For a full day, select 24-hour availability.");
            TimeSpan? bs=null,be=null;
            if(!string.IsNullOrEmpty(d.BreakStart)||!string.IsNullOrEmpty(d.BreakEnd)) {
                if(!TimeSpan.TryParseExact(d.BreakStart,@"hh\:mm",null,out var b1)||!TimeSpan.TryParseExact(d.BreakEnd,@"hh\:mm",null,out var b2)||b1<start||b1>=b2||b2>end) throw new ArgumentException("Enter a break within working hours.");bs=b1;be=b2;
            }
            return (Day:(byte)(d.Day==0?7:d.Day),Start:start,End:end,BreakStart:bs,BreakEnd:be);
        }).ToList();
        await using var transaction=db.Database.CurrentTransaction is null?await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token):null;
        if(role=="doctor") {
            var provider=await db.Set<DoctorProfile>().SingleAsync(p=>p.UserID==actor,token);
            await db.Set<DoctorSchedule>().Where(s=>s.DoctorID==provider.DoctorID).ExecuteDeleteAsync(token);
            foreach(var d in hours) db.Add(new DoctorSchedule {DoctorID=provider.DoctorID,DayOfWeek=d.Day,StartTime=d.Start,EndTime=d.End,BreakStart=d.BreakStart,BreakEnd=d.BreakEnd});
        } else {
            var provider=await db.Set<NurseProfile>().FromSqlInterpolated($"SELECT * FROM dbo.NurseProfile WITH(UPDLOCK,HOLDLOCK) WHERE UserID={actor}").SingleAsync(token);
            await db.Set<NurseSchedule>().Where(s=>s.NurseID==provider.NurseID).ExecuteDeleteAsync(token);
            foreach(var d in hours) db.Add(new NurseSchedule {NurseID=provider.NurseID,DayOfWeek=d.Day,StartTime=d.Start,EndTime=d.End});
            var profile=await db.UserProfiles.SingleOrDefaultAsync(p=>p.UserId==actor,token);
            if(profile is null){profile=new CarePlus.Mvc.Data.Entities.UserProfile{UserId=actor};db.Add(profile);}
            var meta=System.Text.Json.Nodes.JsonNode.Parse(profile.Details)?.AsObject()??new System.Text.Json.Nodes.JsonObject();
            meta["nurseFullDayScheduleDays"]=JsonSerializer.SerializeToNode(days.Where(d=>d.FullDay).Select(d=>d.Day==0?7:d.Day).ToArray());
            if(days.Count>0&&days.All(d=>d.Start==days[0].Start&&d.End==days[0].End&&d.FullDay==days[0].FullDay))meta["workSchedule"]=JsonSerializer.SerializeToNode(new {days=days.Select(d=>d.Day).ToArray(),start=days[0].FullDay?"00:00":days[0].Start,end=days[0].FullDay?"00:00":days[0].End,fullDay=days[0].FullDay});
            else meta.Remove("workSchedule");
            profile.Details=meta.ToJsonString();
        }
        access.Audit(actor,"Provider schedule updated",role,actor);await db.SaveChangesAsync(token);if(transaction is not null)await transaction.CommitAsync(token);
    }
}
