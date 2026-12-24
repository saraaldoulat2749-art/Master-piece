using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class WorkflowAccessService(CarePlusDbContext db)
{
    public async Task EligibleAsync(int providerUserId, DateTime day, CancellationToken token)
    {
        if (!await db.Users.AnyAsync(u => u.UserId == providerUserId && u.IsActive,token)) throw new ArgumentException("This provider is unavailable.");
        var application = await db.Set<ProfessionalApplication>().Where(a => a.UserID == providerUserId).OrderByDescending(a => a.ApplicationID).FirstOrDefaultAsync(token);
        if(application is not null && application.Status!="Approved") {
            var approved=await db.Set<ProfessionalApplication>().Where(a=>a.UserID==providerUserId && a.Status=="Approved").OrderByDescending(a=>a.ApplicationID).FirstOrDefaultAsync(token);
            if(approved is not null)application=approved;
        }
        if (application is not null && (application.Status != "Approved" || application.LicenseExpiresAt < DateOnly.FromDateTime(day)))
            throw new ArgumentException("This provider does not have a current approved license.");
    }
    public void Notify(int userId,string title,string message,string? referenceKind=null,int referenceId=0) =>
        db.Set<Notification>().Add(new Notification { UserID=userId, Title=title,
            Message=referenceKind is null ? message : NabdaNotificationService.WithReference(message,referenceKind,referenceId),
            CreatedAt=DateTime.UtcNow });
    public void Audit(int actor,string action,string target,int id,string? details = null) => db.Set<ActivityLog>().Add(new ActivityLog {ActorUserID=actor,Action=action,TargetType=target,TargetID=id,Details=details,CreatedAt=DateTime.UtcNow});
}
