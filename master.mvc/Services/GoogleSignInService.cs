using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed record GoogleIdentity(string Subject, string Email, bool EmailVerified, string Name);
public enum GoogleAccountKind { Linked, Existing, New, Unavailable }
public sealed record GoogleAccountResolution(GoogleAccountKind Kind, AppUser? User = null);
public sealed class GoogleSignInException(string key) : Exception(key)
{
    public string Key { get; } = key;
}

public sealed class GoogleSignInService(CarePlusDbContext db, AccountService accounts,
    AccountPasswordService passwords, IConfiguration configuration)
{
    private const string Provider = "Google";

    public async Task<GoogleAccountResolution> ResolveAsync(GoogleIdentity identity, CancellationToken token)
    {
        if (string.IsNullOrWhiteSpace(identity.Subject) || identity.Subject.Length > 255)
            return new(GoogleAccountKind.Unavailable);
        var link = await db.ExternalLogins.AsNoTracking()
            .SingleOrDefaultAsync(x => x.Provider == Provider && x.Subject == identity.Subject, token);
        if (link is not null)
        {
            var user = await db.Users.AsNoTracking().Include(x => x.Role).SingleOrDefaultAsync(x => x.UserId == link.UserId, token);
            return user is not null && await CanSignInAsync(user, token)
                ? new(GoogleAccountKind.Linked, user) : new(GoogleAccountKind.Unavailable);
        }
        if (!ValidEmail(identity)) return new(GoogleAccountKind.Unavailable);
        var email = identity.Email.Trim().ToLowerInvariant();
        var existing = await db.Users.AsNoTracking().Include(x => x.Role)
            .SingleOrDefaultAsync(x => x.Email.ToLower() == email, token);
        if (existing is not null)
        {
            if (!await CanSignInAsync(existing, token) ||
                await db.ExternalLogins.AnyAsync(x => x.UserId == existing.UserId && x.Provider == Provider, token))
                return new(GoogleAccountKind.Unavailable);
            return new(GoogleAccountKind.Existing, existing);
        }
        return configuration.GetValue("Registration:Enabled", true)
            ? new(GoogleAccountKind.New) : new(GoogleAccountKind.Unavailable);
    }

    public async Task<AppUser> CompleteAsync(GoogleIdentity identity, string name, string phone,
        string password, CancellationToken token)
    {
        var resolution = await ResolveAsync(identity, token);
        if (resolution.Kind is not (GoogleAccountKind.Existing or GoogleAccountKind.New))
            throw new GoogleSignInException("googleRestart");

        int? verifiedUserId = null;
        string? verifiedHash = null;
        if (resolution.Kind == GoogleAccountKind.Existing)
        {
            if (password.Length is < 8 or > 128)
                throw new GoogleSignInException("googleLinkFailed");
            var verified = await accounts.AuthenticateAsync(new LoginRequest(identity.Email, password), token);
            if (verified is null || verified.UserId != resolution.User!.UserId)
                throw new GoogleSignInException("googleLinkFailed");
            verifiedUserId = verified.UserId;
            verifiedHash = verified.PasswordHash;
            // Re-read the account under the transaction after password verification.
            db.ChangeTracker.Clear();
        }
        else if (name.Trim().Length is < 2 or > 150 || !Regex.IsMatch(phone.Trim(), @"^07\d{8}$"))
            throw new GoogleSignInException("googleDetailsInvalid");

        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        if (await db.ExternalLogins.AnyAsync(x => x.Provider == Provider && x.Subject == identity.Subject, token))
            throw new GoogleSignInException("googleRestart");
        var email = identity.Email.Trim().ToLowerInvariant();
        var user = await db.Users.Include(x => x.Role).SingleOrDefaultAsync(x => x.Email.ToLower() == email, token);
        if (resolution.Kind == GoogleAccountKind.Existing)
        {
            if (user is null || user.UserId != verifiedUserId || user.PasswordHash != verifiedHash ||
                !await CanSignInAsync(user, token) ||
                await db.ExternalLogins.AnyAsync(x => x.UserId == user.UserId && x.Provider == Provider, token))
                throw new GoogleSignInException("googleRestart");
        }
        else
        {
            if (user is not null || !configuration.GetValue("Registration:Enabled", true))
                throw new GoogleSignInException("googleRestart");
            var role = await db.Roles.SingleAsync(x => x.RoleName == "Patient", token);
            user = new AppUser {
                RoleId = role.RoleId, Role = role, FullName = name.Trim(), Email = email, Phone = phone.Trim(),
                PasswordHash = passwords.Hash(Convert.ToHexString(RandomNumberGenerator.GetBytes(32))),
                IsActive = true, CreatedAt = DateTime.UtcNow
            };
            db.Users.Add(user);
            await db.SaveChangesAsync(token);
        }
        db.ExternalLogins.Add(new ExternalLogin {
            Provider = Provider, Subject = identity.Subject, UserId = user.UserId,
            CreatedAt = DateTime.UtcNow, EmailVerifiedAt = DateTime.UtcNow
        });
        try
        {
            await db.SaveChangesAsync(token);
            await transaction.CommitAsync(token);
        }
        catch (DbUpdateException)
        {
            throw new GoogleSignInException("googleRestart");
        }
        return user;
    }

    public async Task<bool> RequiresPasswordChangeAsync(int userId, CancellationToken token)
    {
        var details = await db.UserProfiles.AsNoTracking().Where(x => x.UserId == userId)
            .Select(x => x.Details).SingleOrDefaultAsync(token);
        return JsonNode.Parse(details ?? "{}")?["mustChangePassword"]?.ToString()
            .Equals("true", StringComparison.OrdinalIgnoreCase) == true;
    }

    private async Task<bool> CanSignInAsync(AppUser user, CancellationToken token)
    {
        if (!user.IsActive) return false;
        return user.Role.RoleName is not ("Doctor" or "Nurse" or "Pharmacy") ||
            await db.Set<ProfessionalApplication>().AnyAsync(x => x.UserID == user.UserId && x.Status == "Approved", token);
    }

    private static bool ValidEmail(GoogleIdentity identity) =>
        identity.EmailVerified && identity.Email.Length <= 254 &&
        new EmailAddressAttribute().IsValid(identity.Email.Trim()) && !string.IsNullOrWhiteSpace(identity.Email);
}
