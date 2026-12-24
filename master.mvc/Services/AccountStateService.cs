using System.Text.Json;
using System.ComponentModel.DataAnnotations;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.DTOs;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class AccountStateService(CarePlusDbContext db)
{
    private static readonly string[] Prefixes = ["careplusCart", "careplusCheckoutDraft", "careplusLatestOrder", "careplusStoreFavorites", "careplusPharmacy", "careplusCare", "careplusElderly"];
    public static bool Allowed(string key) => key.Length is > 0 and <= 150 && Prefixes.Any(p => key.StartsWith(p, StringComparison.Ordinal));
    public Task<Dictionary<string, string>> GetAsync(int userId, CancellationToken token) =>
        db.UserStates.AsNoTracking().Where(s => s.UserId == userId).ToDictionaryAsync(s => s.StateKey, s => s.StateValue, token);

    public async Task SaveAsync(int userId, StateRequest request, CancellationToken token)
    {
        if (!Allowed(request.Key)) throw new ArgumentException("This state cannot be saved.");
        await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, token);
        var state = await db.UserStates.FromSqlInterpolated($"SELECT * FROM dbo.CarePlusUserState WITH (UPDLOCK,HOLDLOCK) WHERE UserID={userId} AND StateKey={request.Key}")
            .SingleOrDefaultAsync(token);
        if (request.Value is null) { if (state is not null) db.UserStates.Remove(state); }
        else if (state is null) db.UserStates.Add(new UserState { UserId = userId, StateKey = request.Key, StateValue = request.Value });
        else state.StateValue = request.Value;
        await db.SaveChangesAsync(token); await transaction.CommitAsync(token);
    }

    public async Task<object> UpdateProfileAsync(int userId, ProfileRequest request, CancellationToken token)
    {
        var validation = new List<ValidationResult>();
        if (!Validator.TryValidateObject(request, new ValidationContext(request), validation, true))
            throw new ArgumentException(validation[0].ErrorMessage ?? "Invalid profile information.");
        if (request.Name.Trim().Length < 2) throw new ArgumentException("Enter your full name.");
        if (!string.IsNullOrEmpty(request.DateOfBirth) && (!DateOnly.TryParseExact(request.DateOfBirth, "yyyy-MM-dd", out var birth)
            || birth.Year < 1900 || birth > DateOnly.FromDateTime(DateTime.UtcNow))) throw new ArgumentException("Enter a valid date of birth.");
        if (!string.IsNullOrEmpty(request.AvatarData))
        {
            var parts = request.AvatarData.Split(",", 2);
            if (parts.Length != 2 || !new[] { "data:image/png;base64", "data:image/jpeg;base64", "data:image/webp;base64" }.Contains(parts[0]))
                throw new ArgumentException("Choose a JPG, PNG or WebP profile image.");
            try
            {
                var bytes = Convert.FromBase64String(parts[1]);
                var valid = parts[0] switch {
                    "data:image/png;base64" => bytes.AsSpan().StartsWith(new byte[] {137,80,78,71,13,10,26,10}),
                    "data:image/jpeg;base64" => bytes.AsSpan().StartsWith(new byte[] {255,216,255}),
                    _ => bytes.Length >= 12 && bytes.AsSpan(0,4).SequenceEqual("RIFF"u8) && bytes.AsSpan(8,4).SequenceEqual("WEBP"u8) };
                if (!valid) throw new ArgumentException("The image contents do not match its format.");
            }
            catch (FormatException) { throw new ArgumentException("Choose a valid profile image."); }
        }
        var email = request.Email.Trim().ToLowerInvariant();
        var phone = request.Phone.Trim();
        if (await db.Users.AnyAsync(u => u.UserId != userId && u.Email.ToLower() == email, token)) throw new ArgumentException("This email address is already registered.");
        var user = await db.Users.Include(u => u.Role).SingleAsync(u => u.UserId == userId && u.IsActive, token);
        user.FullName = request.Name.Trim(); user.Email = email; user.Phone = phone;
        var details = new { dateOfBirth = request.DateOfBirth ?? "", gender = request.Gender ?? "", city = request.City ?? "", address = request.Address ?? "",
            emergencyName = request.EmergencyName ?? "", emergencyPhone = request.EmergencyPhone ?? "", emergencyContact = request.EmergencyContact ?? "", avatarData = request.AvatarData ?? "" };
        var profile = await db.UserProfiles.SingleOrDefaultAsync(p => p.UserId == userId, token);
        if (profile is null) { profile = new UserProfile { UserId = userId }; db.UserProfiles.Add(profile); }
        var metadata=System.Text.Json.Nodes.JsonNode.Parse(profile.Details)?.AsObject()??new System.Text.Json.Nodes.JsonObject();
        var editable=JsonSerializer.SerializeToNode(details)!.AsObject();
        foreach(var field in editable)metadata[field.Key]=field.Value?.DeepClone();
        profile.Details = metadata.ToJsonString(); await db.SaveChangesAsync(token);
        return new { id = userId.ToString(), name = user.FullName, user.Email, user.Phone, role = AccountService.Role(user), status = "Active",
            details.dateOfBirth, details.gender, details.city, details.address, details.emergencyName, details.emergencyPhone, details.emergencyContact, details.avatarData };
    }
}
