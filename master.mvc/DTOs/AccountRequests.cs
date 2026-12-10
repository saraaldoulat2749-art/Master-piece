using System.ComponentModel.DataAnnotations;

namespace CarePlus.Mvc.DTOs;

public sealed record LoginRequest(
    [Required, EmailAddress, StringLength(254)] string Email,
    [Required, StringLength(128, MinimumLength = 8)] string Password,
    bool RememberMe = false);

public sealed record RegisterRequest(
    [Required, StringLength(150, MinimumLength = 2)] string Name,
    [Required, EmailAddress, StringLength(254)] string Email,
    [Required, RegularExpression(@"07\d{8}")] string Phone,
    [Required, StringLength(128, MinimumLength = 8)] string Password,
    [RegularExpression("patient|doctor|nurse|pharmacy")] string Role = "patient");
public sealed record RegistrationResult(bool RequiresProfessionalApproval, string Role, string Message, string? OnboardingToken = null, int? ApplicationId = null);
public sealed record OnboardingRenewRequest(
    [Required, EmailAddress, StringLength(254)] string Email,
    [Required, StringLength(128, MinimumLength = 8)] string Password,
    [Required, RegularExpression("doctor|nurse|pharmacy")] string Role);

public sealed record ForgotPasswordRequest([Required, EmailAddress, StringLength(254)] string Email);
public sealed record ResetPasswordRequest(
    [Required, RegularExpression(@"[A-Za-z0-9_-]{43}")] string Token,
    [Required, StringLength(128, MinimumLength = 8)] string Password);
public sealed record ChangePasswordRequest(
    [Required, StringLength(128, MinimumLength = 8)] string CurrentPassword,
    [Required, StringLength(128, MinimumLength = 8)] string Password);
public sealed record StateRequest([Required, StringLength(150)] string Key, [StringLength(60000)] string? Value);

public sealed record ProfileRequest(
    [Required, StringLength(150, MinimumLength = 2)] string Name,
    [Required, EmailAddress, StringLength(254)] string Email,
    [Required, RegularExpression(@"07\d{8}")] string Phone,
    [StringLength(10)] string? DateOfBirth = null,
    [RegularExpression("Female|Male|Prefer not to say|^$")] string? Gender = null,
    [StringLength(500)] string? City = null,
    [StringLength(500)] string? Address = null,
    [StringLength(500)] string? EmergencyName = null,
    [StringLength(500)] string? EmergencyPhone = null,
    [StringLength(500)] string? EmergencyContact = null,
    [StringLength(800000)] string? AvatarData = null);
