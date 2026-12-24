using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using System.Text.Json.Nodes;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class AdminAccountsService(CarePlusDbContext db,AccountPasswordService passwords,WorkflowAccessService access)
{
    public async Task<int> SaveAsync(int actor,int? id,JsonElement data,CancellationToken token)
    {
        var name=WorkflowInput.Text(data,"name").Trim();var email=WorkflowInput.Text(data,"email").Trim().ToLowerInvariant();var phone=WorkflowInput.Text(data,"phone").Trim();var password=WorkflowInput.Text(data,"password");
        if(name.Length is <2 or >150||email.Length>254||!new EmailAddressAttribute().IsValid(email)||!System.Text.RegularExpressions.Regex.IsMatch(phone,@"^07\d{8}$"))throw new ArgumentException("Enter a valid name, email and Jordanian phone number.");
        if((id is null || password.Length>0) && password.Length is <8 or >128)throw new ArgumentException("Provide a password between 8 and 128 characters.");
        var roleName=WorkflowInput.Text(data,"role","Customer").ToLowerInvariant() switch {"customer" or "user" or "patient"=>"Patient","doctor"=>"Doctor","nurse"=>"Nurse","pharmacy"=>"Pharmacy","admin" or "administrator"=>"Admin",_=>throw new ArgumentException("Choose a valid role.")};
        if(id is null && roleName is ("Doctor" or "Nurse" or "Pharmacy"))
            throw new ArgumentException("Professional accounts must be created through registration and verification.");
        if(id.HasValue && roleName=="Pharmacy")throw new ArgumentException("Use the pharmacy status control to manage this account.");
        if(await db.Users.AnyAsync(u=>u.Email.ToLower()==email && u.UserId!=id,token))throw new ArgumentException("This email address is already registered.");
        await using var transaction=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,token);
        var role=await db.Roles.SingleAsync(r=>r.RoleName==roleName,token);
        var user=id.HasValue ? await db.Users.SingleOrDefaultAsync(u=>u.UserId==id,token) : null;
        if(id.HasValue && user is null)throw new ArgumentException("Account not found.");
        if(user is not null && user.RoleId!=role.RoleId)throw new ArgumentException("Use professional verification to change an existing account's role.");
        if(user is null) {user=new AppUser {RoleId=role.RoleId,CreatedAt=DateTime.UtcNow,PasswordHash=passwords.Hash(password)};db.Add(user);}
        user.FullName=name;user.Email=email;user.Phone=phone;
        var active=data.TryGetProperty("archived",out var archived)?archived.ValueKind!=JsonValueKind.True:WorkflowInput.Text(data,"status","Active")=="Active";
        if(user.UserId==actor&&!active)throw new ArgumentException("You cannot disable your own administrative account.");
        user.IsActive=active;if(password.Length>0)user.PasswordHash=passwords.Hash(password);
        await db.SaveChangesAsync(token);
        if(roleName=="Doctor" && !await db.Set<DoctorProfile>().AnyAsync(d=>d.UserID==user.UserId,token)) {
            var specialtyName=WorkflowInput.Text(data,"specialty");
            var specialty=await db.Set<Specialty>().Where(s=>s.SpecialtyName==specialtyName).OrderBy(s=>s.SpecialtyID).FirstOrDefaultAsync(token)??throw new ArgumentException("Choose an existing medical specialty.");
            db.Add(new DoctorProfile {UserID=user.UserId,SpecialtyID=specialty.SpecialtyID,ClinicName=WorkflowInput.Text(data,"workplace"),ClinicAddress=WorkflowInput.Text(data,"address"),ConsultationFee=0,IsAvailable=false});
        }
        if(roleName=="Doctor" && id.HasValue && data.TryGetProperty("specialty",out var specialtyValue)) {
            var specialty=await db.Set<Specialty>().Where(s=>s.SpecialtyName==specialtyValue.ToString()).OrderBy(s=>s.SpecialtyID).FirstOrDefaultAsync(token)??throw new ArgumentException("Choose an existing medical specialty.");
            var doctor=await db.Set<DoctorProfile>().SingleAsync(d=>d.UserID==user.UserId,token);doctor.SpecialtyID=specialty.SpecialtyID;
        }
        if(roleName=="Nurse"&&!await db.Set<NurseProfile>().AnyAsync(n=>n.UserID==user.UserId,token))db.Add(new NurseProfile {UserID=user.UserId,HourlyRate=0,IsAvailable=false});
        if(roleName=="Pharmacy"&&!await db.Set<Pharmacy>().AnyAsync(p=>p.UserID==user.UserId,token))db.Add(new Pharmacy {UserID=user.UserId,PharmacyName=name,AddressText=WorkflowInput.Text(data,"address"),IsActive=active,IsOpen=false});
        var profile=await db.UserProfiles.SingleOrDefaultAsync(p=>p.UserId==user.UserId,token);if(profile is null){profile=new UserProfile {UserId=user.UserId};db.Add(profile);}
        var details=JsonNode.Parse(profile.Details)?.AsObject()??new JsonObject();
        foreach(var key in new[]{"specialty","experience","photo","qualifications"})if(data.TryGetProperty(key,out var value)){if(value.ToString().Length>500)throw new ArgumentException("Provider information is too long.");details[key]=value.ToString();}
        if(password.Length>0)details["mustChangePassword"]=true;
        profile.Details=details.ToJsonString();access.Audit(actor,id.HasValue?"Account updated":"Account created","User",user.UserId);
        await db.SaveChangesAsync(token);await transaction.CommitAsync(token);return user.UserId;
    }
    public async Task PasswordAsync(int actor,string email,string password,CancellationToken token)
    {
        if(password.Length is <8 or >128)throw new ArgumentException("Use a password between 8 and 128 characters.");
        var user=await db.Users.SingleOrDefaultAsync(u=>u.Email==email,token)??throw new ArgumentException("Account not found.");
        if(user.UserId==actor)throw new ArgumentException("Use your own change-password form for this account.");
        user.PasswordHash=passwords.Hash(password);
        var profile=await db.UserProfiles.SingleOrDefaultAsync(p=>p.UserId==user.UserId,token);if(profile is null){profile=new UserProfile {UserId=user.UserId};db.Add(profile);}
        var details=JsonNode.Parse(profile.Details)?.AsObject()??new JsonObject();details["mustChangePassword"]=true;profile.Details=details.ToJsonString();
        access.Audit(actor,"Temporary password issued","User",user.UserId);await db.SaveChangesAsync(token);
    }
}
