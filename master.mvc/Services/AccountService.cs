using System.Data;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.Localization;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class AccountService(CarePlusDbContext db, AccountPasswordService passwords,
    IWebHostEnvironment environment, IConfiguration configuration, IEmailSender emailSender, ILogger<AccountService> logger,
    IStringLocalizer<CarePlus.Mvc.Localization.SharedResource> text)
{
    public static string Version(string hash) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(hash)));
    public static string Role(AppUser user) => user.Role.RoleName.ToLowerInvariant() is "patient" ? "user" : user.Role.RoleName.ToLowerInvariant();

    public async Task<RegistrationResult> RegisterAsync(RegisterRequest request, CancellationToken token)
    {
        if (!configuration.GetValue("Registration:Enabled", true))
            throw new ArgumentException(text["Auth.RegistrationClosed"]);
        var email = request.Email.Trim().ToLowerInvariant();
        if (request.Name.Trim().Length < 2) throw new ArgumentException(text["Auth.FullNameRequired"]);
        if (await db.Users.AnyAsync(u => u.Email.ToLower() == email, token))
            throw new ArgumentException(text["Auth.EmailAlreadyRegistered"]);
        var requestedRole = request.Role.Trim().ToLowerInvariant();
        if (requestedRole is not ("patient" or "doctor" or "nurse" or "pharmacy"))
            throw new ArgumentException(text["Auth.InvalidRegistrationRole"]);
        var role = await db.Roles.SingleAsync(r => r.RoleName == "Patient", token);
        var professional = requestedRole is "doctor" or "nurse" or "pharmacy";
        string? onboardingToken = null;
        var newUser = new AppUser { RoleId = role.RoleId, FullName = request.Name.Trim(), Email = email,
            Phone = request.Phone, PasswordHash = passwords.Hash(request.Password), IsActive = !professional, CreatedAt = DateTime.UtcNow };
        await using var transaction=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token);
        db.Users.Add(newUser);await db.SaveChangesAsync(token);
        if (professional)
        {
            onboardingToken = Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
            var requested = await db.Roles.SingleAsync(r => r.RoleName.ToLower() == requestedRole, token);
            var application = new ProfessionalApplication { UserID = newUser.UserId, RequestedRoleID = requested.RoleId, Status = "Draft", CreatedAt = DateTime.UtcNow };
            db.Set<ProfessionalApplication>().Add(application);
            db.UserProfiles.Add(new UserProfile {UserId=newUser.UserId,Details=JsonSerializer.Serialize(new {selectedRole=requestedRole, onboardingTokenHash=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(onboardingToken))), onboardingTokenExpiresAt=DateTimeOffset.UtcNow.AddHours(2).ToUnixTimeSeconds(), applicationId=0})});
            var admins = await db.Users.Where(u => u.Role.RoleName == "Admin" && u.IsActive).Select(u => u.UserId).ToListAsync(token);
            foreach (var admin in admins) db.Set<Notification>().Add(new Notification { UserID = admin, Title = "Professional registration started", Message = $"A {requestedRole} registration requires professional details and review.", CreatedAt = DateTime.UtcNow });
        }
        await db.SaveChangesAsync(token);
        if (professional)
        {
            var profile = await db.UserProfiles.SingleAsync(p => p.UserId == newUser.UserId, token);
            var metadata = System.Text.Json.Nodes.JsonNode.Parse(profile.Details)?.AsObject() ?? new System.Text.Json.Nodes.JsonObject();
            metadata["applicationId"] = db.Set<ProfessionalApplication>().Where(a => a.UserID == newUser.UserId).OrderByDescending(a => a.ApplicationID).Select(a => a.ApplicationID).First();
            profile.Details = metadata.ToJsonString();
            await db.SaveChangesAsync(token);
            await transaction.CommitAsync(token);
            return new RegistrationResult(true, requestedRole, text["Auth.ProfessionalPending"], onboardingToken, (int)metadata["applicationId"]!);
        }
        await transaction.CommitAsync(token);
        return new RegistrationResult(false, "patient", text["Auth.AccountCreated"]);
    }

    public async Task<AppUser?> AuthenticateAsync(LoginRequest request, CancellationToken token)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await db.Users.Include(u => u.Role).SingleOrDefaultAsync(u => u.Email.ToLower() == email && u.IsActive, token);
        // Perform password hashing for unknown accounts as well.
        var hash = user?.PasswordHash ?? DummyHash;
        if (!passwords.Verify(request.Password, hash) || user is null) return null;
        if (user.Role.RoleName is "Doctor" or "Nurse" or "Pharmacy")
        {
            var approved = await db.Set<ProfessionalApplication>().AnyAsync(a => a.UserID == user.UserId && a.Status == "Approved", token);
            if (!approved) return null;
        }
        return user;
    }

    public async Task<string?> GetInactiveProfessionalMessageAsync(LoginRequest request, CancellationToken token)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await db.Users.Include(u => u.Role).SingleOrDefaultAsync(u => u.Email.ToLower() == email, token);
        if (user is null || !passwords.Verify(request.Password, user.PasswordHash) || user.Role.RoleName is not ("Doctor" or "Nurse" or "Pharmacy")) return null;
        var application = await db.Set<ProfessionalApplication>().Where(a => a.UserID == user.UserId)
            .OrderByDescending(a => a.ApplicationID).Select(a => new { a.Status, a.ReviewReason }).FirstOrDefaultAsync(token);
        if (user.IsActive && application?.Status == "Approved") return null;
        return application?.Status switch
        {
            "Rejected" => string.Format(CultureInfo.CurrentCulture, text["Auth.ProfessionalRejected"], application.ReviewReason ?? text["Auth.ContactSupport"]),
            "Approved" => text["Auth.AccountActivating"],
            _ => text["Auth.RegistrationPending"]
        };
    }
    private static readonly string DummyHash = new AccountPasswordService().Hash(Convert.ToHexString(RandomNumberGenerator.GetBytes(32)));

    public async Task SignInAsync(HttpContext context, AppUser user, bool persistent)
    {
        context.Session.Clear();
        var identity = new ClaimsIdentity(new[] { new Claim(ClaimTypes.NameIdentifier, user.UserId.ToString()),
            new Claim(ClaimTypes.Role, Role(user)), new Claim("passwordVersion", Version(user.PasswordHash)) },
            CookieAuthenticationDefaults.AuthenticationScheme);
        await context.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity),
            new AuthenticationProperties { IsPersistent = persistent, ExpiresUtc = DateTimeOffset.UtcNow.AddDays(7) });
    }

    public async Task<object?> GetAccountAsync(int userId, CancellationToken token)
    {
        var user = await db.Users.AsNoTracking().Include(u => u.Role).SingleOrDefaultAsync(u => u.UserId == userId && u.IsActive, token);
        if (user is null) return null;
        // These profiles already exist in the shared schema; only query the matching role.
        var role = Role(user);
        int? doctorId = null, nurseId = null, pharmacyId = null;
        if (role == "doctor") doctorId = await db.Database.SqlQuery<int>($"SELECT DoctorID AS Value FROM dbo.DoctorProfile WHERE UserID={userId}").FirstOrDefaultAsync(token);
        if (role == "nurse") nurseId = await db.Database.SqlQuery<int>($"SELECT NurseID AS Value FROM dbo.NurseProfile WHERE UserID={userId}").FirstOrDefaultAsync(token);
        if (role == "pharmacy") pharmacyId = await db.Database.SqlQuery<int>($"SELECT PharmacyID AS Value FROM dbo.Pharmacy WHERE UserID={userId}").FirstOrDefaultAsync(token);
        var details=await db.UserProfiles.Where(p=>p.UserId==userId).Select(p=>p.Details).SingleOrDefaultAsync(token);
        var selectedRole=role is "doctor" or "nurse" or "pharmacy" ? role : System.Text.Json.Nodes.JsonNode.Parse(details??"{}")?["selectedRole"]?.ToString();
        var mustChangePassword=System.Text.Json.Nodes.JsonNode.Parse(details??"{}")?["mustChangePassword"]?.ToString().Equals("true",StringComparison.OrdinalIgnoreCase)==true;
        return new { mustChangePassword, selectedRole, userId, id = userId.ToString(), name = user.FullName, fullName = user.FullName, user.Email,
            user.Phone, role, status = "Active", doctorId = doctorId?.ToString(), nurseId = nurseId?.ToString(), pharmacyId = pharmacyId?.ToString() };
    }

    public async Task<object> ForgotPasswordAsync(ForgotPasswordRequest request, string requestBaseUrl, CancellationToken token)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await db.Users.SingleOrDefaultAsync(u => u.Email.ToLower() == email && u.IsActive, token);
        if (user is not null)
        {
            var secret = Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
            await db.PasswordResets.Where(r => r.UserId == user.UserId).ExecuteDeleteAsync(token);
            db.PasswordResets.Add(new PasswordReset { UserId = user.UserId, TokenHash = TokenHash(secret), ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(20).ToUnixTimeSeconds() });
            await db.SaveChangesAsync(token);
            var baseUrl = configuration["RecoveryBaseUrl"] ?? requestBaseUrl;
            if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https"))
                throw new InvalidOperationException(text["Auth.RecoveryUrlMisconfigured"]);
            await transaction.CommitAsync(token);
            var link = baseUrl.TrimEnd('/') + "/Auth/ForgotPassword?token=" + secret;
            var sent = await emailSender.SendAsync(user.Email, text["Auth.ResetEmailSubject"],
                text["Auth.ResetEmailBody"] + "\n\n" + link + "\n\n" + text["Auth.ResetEmailIgnore"], token);
            if (!sent)
            {
                try
                {
                    var directory = Path.Combine(environment.ContentRootPath, "App_Data"); Directory.CreateDirectory(directory);
                    await File.AppendAllTextAsync(Path.Combine(directory, "reset-links.local.txt"), email + "\n" + link + "\n\n", CancellationToken.None);
                }
                catch (Exception error) when (error is IOException or UnauthorizedAccessException)
                { logger.LogError("Password recovery local delivery failed ({FailureType}).", error.GetType().Name); }
            }
        }
        return new { ok = true, message = text["Auth.RecoveryInstructionsPrepared"].Value };
    }

    public async Task ResetPasswordAsync(ResetPasswordRequest request, CancellationToken token)
    {
        var hash = TokenHash(request.Token); var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var reset = await db.PasswordResets.SingleOrDefaultAsync(r => r.TokenHash == hash && r.ExpiresAt > now, token);
        var user = reset is null ? null : await db.Users.SingleOrDefaultAsync(u => u.UserId == reset.UserId && u.IsActive, token);
        if (user is null) throw new ArgumentException(text["Auth.ResetExpired"]);
        user.PasswordHash = passwords.Hash(request.Password);
        var profile=await db.UserProfiles.SingleOrDefaultAsync(p=>p.UserId==user.UserId,token);
        if(profile is not null) {var metadata=System.Text.Json.Nodes.JsonNode.Parse(profile.Details)?.AsObject()??new System.Text.Json.Nodes.JsonObject();metadata["mustChangePassword"]=false;profile.Details=metadata.ToJsonString();}
        await db.PasswordResets.Where(r => r.UserId == user.UserId).ExecuteDeleteAsync(token);
        await db.SaveChangesAsync(token); await transaction.CommitAsync(token);
    }

    public async Task ChangePasswordAsync(int userId, ChangePasswordRequest request, CancellationToken token)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var user = await db.Users.SingleOrDefaultAsync(u => u.UserId == userId && u.IsActive, token);
        if (user is null || !passwords.Verify(request.CurrentPassword, user.PasswordHash))
            throw new ArgumentException(text["Auth.CurrentPasswordIncorrect"]);
        if (request.CurrentPassword == request.Password) throw new ArgumentException(text["Auth.ChooseDifferentPassword"]);
        user.PasswordHash = passwords.Hash(request.Password);
        var profile=await db.UserProfiles.SingleOrDefaultAsync(p=>p.UserId==user.UserId,token);
        if(profile is not null) {var metadata=System.Text.Json.Nodes.JsonNode.Parse(profile.Details)?.AsObject()??new System.Text.Json.Nodes.JsonObject();metadata["mustChangePassword"]=false;profile.Details=metadata.ToJsonString();}
        await db.PasswordResets.Where(r => r.UserId == userId).ExecuteDeleteAsync(token);
        await db.SaveChangesAsync(token); await transaction.CommitAsync(token);
    }

    private static string TokenHash(string value) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
}
