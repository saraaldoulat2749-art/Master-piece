using System.Data;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class AppointmentsService(CarePlusDbContext db, WorkflowAccessService access, Microsoft.Extensions.Options.IOptions<BookingOptions> bookingOptions, DepositCalculator deposits)
{
    public async Task<List<DoctorSearchResult>> SearchDoctorsAsync(string? specialty,string? query,CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        specialty=specialty?.Trim()??"";query=query?.Trim()??"";
        if(specialty.Length>150||query.Length>150)throw new ArgumentException("Doctor search text must not exceed 150 characters.");
        var today=DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman")));
        var doctors = (from d in db.Set<DoctorProfile>().AsNoTracking()
                      join u in db.Users.AsNoTracking() on d.UserID equals u.UserId
                      join s in db.Set<Specialty>().AsNoTracking() on d.SpecialtyID equals s.SpecialtyID
                      where d.IsAvailable&&u.IsActive&&u.Role.RoleName=="Doctor"
                      && db.Set<ProfessionalApplication>().Any(a=>a.UserID==u.UserId&&a.RequestedRoleID==u.RoleId&&a.Status=="Approved"&&a.LicenseExpiresAt>=today)
                      && (specialty==""||s.SpecialtyName.ToLower().Contains(specialty.ToLower()))
                      && (query==""||u.FullName.ToLower().Contains(query.ToLower()))
                      orderby u.FullName,d.DoctorID
                      select new DoctorSearchResult {DoctorID=d.DoctorID,DoctorName=u.FullName,SpecialtyName=s.SpecialtyName,ConsultationFee=d.ConsultationFee,ClinicName=d.ClinicName,ClinicAddress=string.IsNullOrWhiteSpace(d.ClinicAddress)?d.ClinicName:d.ClinicAddress});
        try
        {
            return await doctors.ToListAsync(token);
        }
        catch (SqlException error) when (SqlReadCancellation.IsCancellation(error))
        {
            // SqlClient can report a canceled command before the request token is signaled.
            throw new OperationCanceledException("Doctor search was canceled.", error, token);
        }
    }
    public async Task<List<string>> AvailableAsync(int doctorId,string date,CancellationToken token)
    {
        if(!DateOnly.TryParseExact(date,"yyyy-MM-dd",out var day))throw new ArgumentException("Choose a valid date.");
        var doctor=await db.Set<DoctorProfile>().AsNoTracking().SingleOrDefaultAsync(d=>d.DoctorID==doctorId && d.IsAvailable,token);
        if(doctor is null)return [];
        var start=day.ToDateTime(TimeOnly.MinValue);var end=start.AddDays(1);await access.EligibleAsync(doctor.UserID,start,token);
        var weekday=(byte)(((int)day.DayOfWeek+6)%7+1);
        var hours=await db.Set<DoctorSchedule>().AsNoTracking().Where(h=>h.DoctorID==doctorId&&h.DayOfWeek==weekday).ToListAsync(token);
        var appointments=await db.Set<Appointment>().AsNoTracking().Where(a=>a.DoctorID==doctorId&&a.StartsAt<end&&a.EndsAt>start&&a.Status!="Cancelled"&&a.Status!="Rejected"&&a.Status!="Expired").ToListAsync(token);
        var timeOff=await db.Set<DoctorTimeOff>().AsNoTracking().Where(t=>t.DoctorID==doctorId&&t.StartAt<end&&t.EndAt>start).ToListAsync(token);
        var slots=new List<string>();var now=TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman"));
        foreach(var shift in hours)for(var time=shift.StartTime;time.Add(TimeSpan.FromMinutes(30))<=shift.EndTime;time=time.Add(TimeSpan.FromMinutes(30))) {
            var candidate=start.Add(time);var finish=candidate.AddMinutes(30);
            if(candidate<=now||shift.BreakStart.HasValue&&time<shift.BreakEnd&&finish.TimeOfDay>shift.BreakStart||appointments.Any(a=>WorkflowInput.Overlaps(candidate,finish,a.StartsAt,a.EndsAt))||timeOff.Any(t=>WorkflowInput.Overlaps(candidate,finish,t.StartAt,t.EndAt)))continue;
            slots.Add(time.ToString(@"hh\:mm"));
        }
        return slots.Distinct().Order().ToList();
    }
    public async Task<int> BookAsync(int patient, BookingRequest request, CancellationToken token, int? appointmentId = null)
    {
        var start=WorkflowInput.Start(request.Date,request.Time); var end=start.AddMinutes(30);
        if (request.DoctorId <= 0) throw new ArgumentException("Choose a doctor.");
        await using var transaction=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token);
        var doctor=await db.Set<DoctorProfile>().FromSqlInterpolated($"SELECT * FROM dbo.DoctorProfile WITH(UPDLOCK,HOLDLOCK) WHERE DoctorID={request.DoctorId}").SingleOrDefaultAsync(token);
        if(doctor is null || !doctor.IsAvailable || doctor.ConsultationFee <= 0) throw new ArgumentException("This doctor is unavailable.");
        await access.EligibleAsync(doctor.UserID,start,token);
        var weekday=(byte)(((int)start.DayOfWeek+6)%7+1);
        var hours=await db.Set<DoctorSchedule>().Where(s=>s.DoctorID==doctor.DoctorID && s.DayOfWeek==weekday).ToListAsync(token);
        if(!hours.Any(s=>start.Date==end.Date && s.StartTime<=start.TimeOfDay && s.EndTime>=end.TimeOfDay && (s.BreakStart is null || end.TimeOfDay<=s.BreakStart || start.TimeOfDay>=s.BreakEnd))) throw new ArgumentException("Choose a time within the doctor's working hours.");
        if(await db.Set<DoctorTimeOff>().AnyAsync(s=>s.DoctorID==doctor.DoctorID && s.StartAt<end && s.EndAt>start,token)) throw new ArgumentException("The doctor is on leave at that time.");
        if(await db.Set<Appointment>().AnyAsync(a=>a.DoctorID==doctor.DoctorID && a.AppointmentID!=appointmentId && a.StartsAt<end && a.EndsAt>start && a.Status!="Cancelled" && a.Status!="Rejected" && a.Status!="Expired",token)) throw new ArgumentException("That appointment time is no longer available.");
        Appointment? row=null;
        if(appointmentId.HasValue) {
            row=await db.Set<Appointment>().SingleOrDefaultAsync(a=>a.AppointmentID==appointmentId && a.PatientUserID==patient,token);
            if(row is null || row.DoctorID!=doctor.DoctorID || row.Status is not ("Pending" or "Accepted")) throw new ArgumentException("Only pending or accepted appointments can be rescheduled.");
            if(ScheduledRequestTimeService.HasReached(row.StartsAt,ScheduledRequestTimeService.NowAmman())) throw new ArgumentException(ScheduledRequestTimeService.RescheduleAfterStartMessage);
            if(row.StartsAt==start && row.EndsAt==end) return row.AppointmentID;
        }
        if(row is null) { var fee=decimal.Round(doctor.ConsultationFee,2,MidpointRounding.AwayFromZero); var amounts=deposits.Calculate(fee,bookingOptions.Value.DepositPercent); row=new Appointment {PatientUserID=patient,DoctorID=doctor.DoctorID,ConsultationFee=fee,DepositAmount=amounts.Deposit,CreatedAt=DateTime.UtcNow};db.Add(row); }
        row.StartsAt=start; row.EndsAt=end;row.Status="Pending";row.PaymentDueAt=null;
        await db.SaveChangesAsync(token);
        var patientName=request.PatientName?.Trim();
        if (!string.IsNullOrWhiteSpace(patientName)) {
            if (patientName.Length>150) throw new ArgumentException("Patient name must not exceed 150 characters.");
            access.Audit(patient,"Appointment Patient","Appointment",row.AppointmentID,patientName);
        }
        access.Notify(doctor.UserID,"New appointment request","An appointment request requires review.","Appointment",row.AppointmentID);
        if(appointmentId.HasValue) access.Notify(patient,"Appointment rescheduled","Your appointment request was moved to a new date or time.","Appointment",row.AppointmentID);
        await db.SaveChangesAsync(token);await transaction.CommitAsync(token);return row.AppointmentID;
    }

    public async Task<int> ChangeAsync(int actor,bool admin,int id,StatusRequest request,CancellationToken token)
    {
        var status=WorkflowInput.Status(request.Status);
        await using var transaction=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token);
        var row=await db.Set<Appointment>().FromSqlInterpolated($"SELECT * FROM dbo.Appointment WITH(UPDLOCK,HOLDLOCK) WHERE AppointmentID={id}").SingleOrDefaultAsync(token) ?? throw new ArgumentException("Appointment not found.");
        var doctor=await db.Set<DoctorProfile>().SingleAsync(d=>d.DoctorID==row.DoctorID,token);
        var owner=row.PatientUserID==actor;var provider=doctor.UserID==actor;
        if(!admin && !provider && !(owner && status=="Cancelled")) throw new UnauthorizedAccessException();
        if(ScheduledRequestTimeService.IsDecisionOrCancellation(status) && ScheduledRequestTimeService.HasReached(row.StartsAt,ScheduledRequestTimeService.NowAmman())) {
            if(row.Status=="Pending") {
                row.Status="Expired";
                access.Audit(actor,"Appointment Expired","Appointment",id);
                await db.SaveChangesAsync(token);await transaction.CommitAsync(token);
            }
            throw new ArgumentException(ScheduledRequestTimeService.PassedActionMessage);
        }
        if(row.Status is "Cancelled" or "Rejected" or "Completed" or "Expired") throw new ArgumentException("This appointment is already closed.");
        if(status=="Accepted") {
            if(row.Status!="Pending") throw new ArgumentException("Only pending appointments can be accepted.");
            var ammanNow=TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman"));
            if(row.StartsAt<=ammanNow) throw new ArgumentException("The appointment time has passed. This request can no longer be accepted.");
            await access.EligibleAsync(doctor.UserID,row.StartsAt,token); row.PaymentDueAt=DateTime.UtcNow.AddHours(1);
        }
        else if(status=="Completed") {
            var ammanNow=TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,TimeZoneInfo.FindSystemTimeZoneById("Asia/Amman"));
            if(row.StartsAt>ammanNow) throw new ArgumentException("This appointment cannot be completed before its scheduled start time.");
            if(row.Status!="Confirmed") throw new ArgumentException("Only confirmed appointments can be completed.");
        }
        else if(status=="Cancelled") {row.CancelledAt=DateTime.UtcNow;}
        else if(status=="Rejected" && row.Status=="Pending") {if(string.IsNullOrWhiteSpace(request.Reason)) throw new ArgumentException("Enter a rejection reason.");}
        else throw new ArgumentException("This status transition is not permitted.");
        row.Status=status;access.Audit(actor,"Appointment "+status,"Appointment",id,request.Reason);access.Notify(row.PatientUserID,"Appointment updated",status=="Rejected" ? "Your appointment was rejected. Reason: "+request.Reason : "Your appointment is now "+status+".","Appointment",id);
        if(status=="Cancelled" && owner) access.Notify(doctor.UserID,"Appointment cancelled","The patient cancelled an appointment. Reason: "+request.Reason,"Appointment",id);
        await db.SaveChangesAsync(token);await transaction.CommitAsync(token);return id;
    }
}
