using System.Data;
using System.Text.Json;
using System.Text.Json.Nodes;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class ProfessionalVerificationService(CarePlusDbContext db,WorkflowAccessService access, AccountPasswordService passwords)
{
    public async Task<(string Token, int ApplicationId, string Role)> RenewOnboardingTokenAsync(OnboardingRenewRequest request, CancellationToken token)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await db.Users.Include(u => u.Role).SingleOrDefaultAsync(u => u.Email.ToLower() == email && !u.IsActive, token);
        if (user is null || !passwords.Verify(request.Password, user.PasswordHash)) throw new ArgumentException("The credentials or onboarding request are invalid.");
        var role = request.Role.Trim().ToLowerInvariant();
        var application = await (from a in db.Set<ProfessionalApplication>()
                                 join r in db.Roles on a.RequestedRoleID equals r.RoleId
                                 where a.UserID == user.UserId && r.RoleName.ToLower() == role && a.Status == "Draft"
                                 orderby a.ApplicationID descending select a).FirstOrDefaultAsync(token);
        if (application is null) throw new ArgumentException("Only an eligible draft application can be renewed.");
        var profile = await db.UserProfiles.SingleOrDefaultAsync(p => p.UserId == user.UserId, token) ?? throw new ArgumentException("Onboarding details are unavailable.");
        var fresh = Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlEncode(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32));
        var metadata = JsonNode.Parse(profile.Details)?.AsObject() ?? new JsonObject();
        metadata["onboardingTokenHash"] = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(fresh)));
        metadata["onboardingTokenExpiresAt"] = DateTimeOffset.UtcNow.AddHours(2).ToUnixTimeSeconds();
        metadata["applicationId"] = application.ApplicationID;
        profile.Details = metadata.ToJsonString();
        await db.SaveChangesAsync(token);
        return (fresh, application.ApplicationID, role);
    }
    public async Task<(int UserId, int ApplicationId, string Role)?> ResolveOnboardingTokenAsync(string? rawToken, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(rawToken) || rawToken.Length is < 40 or > 80) return null;
        var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(rawToken)));
        var rows = await (from p in db.UserProfiles.AsNoTracking()
                          join a in db.Set<ProfessionalApplication>().AsNoTracking() on p.UserId equals a.UserID
                          join r in db.Roles.AsNoTracking() on a.RequestedRoleID equals r.RoleId
                          where p.Details.Contains(hash) && a.Status == "Draft"
                          select new { p.UserId, a.ApplicationID, r.RoleName, p.Details }).ToListAsync(token);
        var row = rows.FirstOrDefault();
        if (row is null) return null;
        var meta = JsonNode.Parse(row.Details)?.AsObject();
        if (meta?["onboardingTokenHash"]?.ToString() != hash ||
            meta?["applicationId"]?.GetValue<int>() != row.ApplicationID ||
            meta?["onboardingTokenExpiresAt"] is null ||
            meta["onboardingTokenExpiresAt"]!.GetValue<long>() <= DateTimeOffset.UtcNow.ToUnixTimeSeconds()) return null;
        return (row.UserId, row.ApplicationID, row.RoleName.ToLowerInvariant());
    }

    public async Task<ProfessionalApplication> DraftAsync(int userId,string role,CancellationToken token)
    {
        if(role is not ("doctor" or "nurse" or "pharmacy")) throw new ArgumentException("Choose a professional role.");
        var requested=await db.Roles.SingleAsync(r=>r.RoleName.ToLower()==role,token);
        var row=await db.Set<ProfessionalApplication>().Where(a=>a.UserID==userId && a.RequestedRoleID==requested.RoleId && a.Status!="Approved").OrderByDescending(a=>a.ApplicationID).FirstOrDefaultAsync(token);
        if(row is null) {row=new ProfessionalApplication {UserID=userId,RequestedRoleID=requested.RoleId,Status="Draft",CreatedAt=DateTime.UtcNow};db.Add(row);await db.SaveChangesAsync(token);}
        return row;
    }
    public async Task<int> SubmitAsync(int actor,string role,JsonElement data,bool draft,CancellationToken token)
    {
        await using var transaction=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token);
        var row=await DraftAsync(actor,role,token);
        var license=WorkflowInput.Text(data,"licenseNumber").Trim();var expiryText=WorkflowInput.Text(data,"licenseExpiry");
        DateOnly? expiry=DateOnly.TryParseExact(expiryText,"yyyy-MM-dd",out var day)?day:null;
        if(!draft && (license.Length is <2 or >100 || expiry is null || expiry<DateOnly.FromDateTime(DateTime.UtcNow))) throw new ArgumentException("Enter a current professional license and expiry date.");
        var year=WorkflowInput.Number(data,"graduationYear");if(year!=0 && year is <1900 or >2200) throw new ArgumentException("Enter a valid graduation year.");
        var university=WorkflowInput.Text(data,"university");if(university.Length>250) throw new ArgumentException("University name is too long.");
        if(!draft && !await db.Set<Document>().AnyAsync(d=>d.ApplicationID==row.ApplicationID,token)) throw new ArgumentException("Upload the required verification documents.");
        if (!draft && role is "nurse" or "pharmacy")
        {
            var required = role == "nurse" ? new[] { "nursingDegree", "practiceLicense", "proofOfIdentity" } : new[] { "pharmacyLicense", "pharmacistLicense", "proofOfIdentity" };
            var uploaded = await db.Set<Document>().Where(d => d.ApplicationID == row.ApplicationID).Select(d => d.DocumentType).ToListAsync(token);
            if (required.Any(name => !uploaded.Contains(name))) throw new ArgumentException("Upload every required professional document before submitting.");
            var fields = role == "nurse" ? new[] { "qualification", "university", "graduationYear" } : new[] { "pharmacyName", "responsiblePharmacist", "city", "address", "contactPhone" };
            if (fields.Any(name => string.IsNullOrWhiteSpace(WorkflowInput.Text(data, name)))) throw new ArgumentException("Complete all required professional information.");
        }
        row.LicenseNumber=license;row.LicenseExpiresAt=expiry;row.UniversityName=university;row.GraduationYear=year==0?null:(short)year;row.Status=draft?"Draft":"Pending Verification";row.SubmittedAt=draft?null:DateTime.UtcNow;
        var profile=await db.UserProfiles.SingleOrDefaultAsync(p=>p.UserId==actor,token);if(profile is null) {profile=new UserProfile {UserId=actor};db.Add(profile);}
        var details=JsonNode.Parse(profile.Details)?.AsObject()??new JsonObject();details["selectedRole"]=role;details["professionalApplicationDetails"]=JsonNode.Parse(data.GetRawText());profile.Details=details.ToJsonString();
        if (!draft) { details.Remove("onboardingTokenHash"); details.Remove("onboardingTokenExpiresAt"); profile.Details = details.ToJsonString(); }
        if(!draft) {var admins=await db.Users.Where(u=>u.Role.RoleName=="Admin" && u.IsActive).Select(u=>u.UserId).ToListAsync(token);foreach(var id in admins) access.Notify(id,"Professional verification requested","A "+role+" application requires review.");}
        await db.SaveChangesAsync(token);await transaction.CommitAsync(token);return row.ApplicationID;
    }
    public async Task ReviewAsync(int actor,int id,string decision,string reason,CancellationToken token)
    {
        var status=decision switch {"approve"=>"Approved","reject"=>"Rejected","request"=>"Additional Documents Required",_=>throw new ArgumentException("Choose a valid review decision.")};
        if(decision!="approve" && string.IsNullOrWhiteSpace(reason)) throw new ArgumentException("Enter a review reason.");
        if(reason.Length>1000) throw new ArgumentException("Review reason is too long.");
        await using var transaction=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token);
        var row=await db.Set<ProfessionalApplication>().SingleOrDefaultAsync(a=>a.ApplicationID==id,token)??throw new ArgumentException("Application not found.");
        if(row.Status is not ("Pending Verification" or "Additional Documents Required")) throw new ArgumentException("Only submitted applications can be reviewed.");
        if(row.UserID==actor) throw new ArgumentException("You cannot review your own application.");
        if(decision=="approve") {
            if(string.IsNullOrWhiteSpace(row.LicenseNumber)||row.LicenseExpiresAt<DateOnly.FromDateTime(DateTime.UtcNow)) throw new ArgumentException("A current professional license is required.");
            if(!await db.Set<Document>().AnyAsync(d=>d.ApplicationID==id,token)) throw new ArgumentException("Verification documents are required.");
            var user=await db.Users.SingleAsync(u=>u.UserId==row.UserID,token);var role=await db.Roles.SingleAsync(r=>r.RoleId==row.RequestedRoleID,token);
            var details=await db.UserProfiles.Where(p=>p.UserId==row.UserID).Select(p=>p.Details).SingleOrDefaultAsync(token);
            var meta=JsonNode.Parse(details??"{}")?["professionalApplicationDetails"]?.AsObject()??new JsonObject();
            if(role.RoleName=="Doctor" && !await db.Set<DoctorProfile>().AnyAsync(p=>p.UserID==user.UserId,token)) {
                var specialtyName=meta["specialization"]?.ToString();var specialty=await db.Set<Specialty>().SingleOrDefaultAsync(s=>s.SpecialtyName==specialtyName,token)??throw new ArgumentException("Choose an existing medical specialty before approval.");
                db.Add(new DoctorProfile {UserID=user.UserId,SpecialtyID=specialty.SpecialtyID,ClinicName="",ClinicAddress="",IsAvailable=false,ConsultationFee=0});
            }
            if(role.RoleName=="Nurse" && !await db.Set<NurseProfile>().AnyAsync(p=>p.UserID==user.UserId,token)) db.Add(new NurseProfile {UserID=user.UserId,HourlyRate=0,IsAvailable=false});
            if(role.RoleName=="Pharmacy" && !await db.Set<Pharmacy>().AnyAsync(p=>p.UserID==user.UserId,token)) {
                var name=meta["pharmacyName"]?.ToString();var address=meta["address"]?.ToString();if(string.IsNullOrWhiteSpace(name)||string.IsNullOrWhiteSpace(address)) throw new ArgumentException("A pharmacy name and address are required.");
                db.Add(new Pharmacy {UserID=user.UserId,PharmacyName=name,AddressText=address,IsActive=true,IsOpen=false});
            }
            user.RoleId=role.RoleId;
            user.IsActive=true;
            await db.Set<Document>().Where(d=>d.ApplicationID==id).ExecuteUpdateAsync(s=>s.SetProperty(d=>d.VerificationStatus,"Approved"),token);
        }
        if (decision == "reject")
        {
            var rejectedUser = await db.Users.SingleAsync(u => u.UserId == row.UserID, token);
            rejectedUser.IsActive = false;
        }
        row.Status=status;row.ReviewReason=reason;row.ReviewedByUserID=actor;row.ReviewedAt=DateTime.UtcNow;
        access.Audit(actor,"Application "+status,"ProfessionalApplication",id,reason);access.Notify(row.UserID,"Application reviewed","Your application is now "+status+". "+reason);
        await db.SaveChangesAsync(token);await transaction.CommitAsync(token);
    }
}
