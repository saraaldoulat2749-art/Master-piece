using System.Security.Claims;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Controllers;

public sealed record GoogleCompleteViewModel(string Email, string Name, bool Linking, string? ErrorKey = null);

[AllowAnonymous]
[Route("Auth/Google")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class GoogleAuthController(GoogleSignInService google, AccountService accounts, IConfiguration configuration) : Controller
{
    [HttpPost("Start")]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("account-recovery")]
    public async Task<IActionResult> Start()
    {
        if (!GoogleSignInConfiguration.IsConfigured(configuration)) return LoginError("unavailable");
        if (User.Identity?.IsAuthenticated == true) return RedirectForRole(User.FindFirstValue(ClaimTypes.Role));
        await HttpContext.SignOutAsync(GoogleSignInConfiguration.ExternalCookie);
        return Challenge(new AuthenticationProperties { RedirectUri = Url.Action(nameof(Callback), "GoogleAuth") },
            GoogleSignInConfiguration.Scheme);
    }

    [HttpGet("Callback")]
    public async Task<IActionResult> Callback(CancellationToken token)
    {
        var identity = await ReadIdentityAsync();
        if (identity is null) return await FailAsync("failed");
        if (User.Identity?.IsAuthenticated == true) return await FinishCurrentAsync();
        var resolution = await google.ResolveAsync(identity, token);
        if (resolution.Kind == GoogleAccountKind.Linked) return await FinishAsync(resolution.User!, token);
        if (resolution.Kind == GoogleAccountKind.Unavailable) return await FailAsync("account");
        return RedirectToAction(nameof(Complete));
    }

    [HttpGet("Complete")]
    public async Task<IActionResult> Complete(CancellationToken token)
    {
        var identity = await ReadIdentityAsync();
        if (identity is null) return await FailAsync("failed");
        if (User.Identity?.IsAuthenticated == true) return await FinishCurrentAsync();
        var resolution = await google.ResolveAsync(identity, token);
        if (resolution.Kind == GoogleAccountKind.Linked) return await FinishAsync(resolution.User!, token);
        if (resolution.Kind == GoogleAccountKind.Unavailable) return await FailAsync("account");
        return CompletionView(identity, resolution);
    }

    [HttpPost("Complete")]
    [ValidateAntiForgeryToken]
    [EnableRateLimiting("account-recovery")]
    public async Task<IActionResult> Complete([FromForm] string? name, [FromForm] string? phone,
        [FromForm] string? password, CancellationToken token)
    {
        var identity = await ReadIdentityAsync();
        if (identity is null) return await FailAsync("failed");
        if (User.Identity?.IsAuthenticated == true) return await FinishCurrentAsync();
        try
        {
            var user = await google.CompleteAsync(identity, name ?? "", phone ?? "", password ?? "", token);
            return await FinishAsync(user, token);
        }
        catch (GoogleSignInException error)
        {
            var resolution = await google.ResolveAsync(identity, token);
            if (resolution.Kind is not (GoogleAccountKind.Existing or GoogleAccountKind.New)) return await FailAsync("account");
            return CompletionView(identity, resolution, error.Key);
        }
        catch (DbUpdateException)
        {
            return await FailAsync("failed");
        }
    }

    private async Task<GoogleIdentity?> ReadIdentityAsync()
    {
        if (!GoogleSignInConfiguration.IsConfigured(configuration)) return null;
        var result = await HttpContext.AuthenticateAsync(GoogleSignInConfiguration.ExternalCookie);
        if (!result.Succeeded || result.Principal is null) return null;
        var principal = result.Principal;
        var subject = principal.FindFirstValue("sub");
        if (string.IsNullOrWhiteSpace(subject) || subject.Length > 255) return null;
        return new GoogleIdentity(subject, principal.FindFirstValue("email") ?? "",
            bool.TryParse(principal.FindFirstValue("email_verified"), out var verified) && verified,
            principal.FindFirstValue("name") ?? "");
    }

    private IActionResult CompletionView(GoogleIdentity identity, GoogleAccountResolution resolution, string? error = null) =>
        View("~/Views/Auth/google-complete.cshtml", new GoogleCompleteViewModel(identity.Email,
            identity.Name.Length <= 150 ? identity.Name : "", resolution.Kind == GoogleAccountKind.Existing, error));

    private async Task<IActionResult> FinishAsync(AppUser user, CancellationToken token)
    {
        await HttpContext.SignOutAsync(GoogleSignInConfiguration.ExternalCookie);
        await accounts.SignInAsync(HttpContext, user, false);
        if (await google.RequiresPasswordChangeAsync(user.UserId, token)) return LocalRedirect("/Auth/ChangePassword");
        return RedirectForRole(AccountService.Role(user));
    }

    private async Task<IActionResult> FinishCurrentAsync()
    {
        await HttpContext.SignOutAsync(GoogleSignInConfiguration.ExternalCookie);
        return RedirectForRole(User.FindFirstValue(ClaimTypes.Role));
    }

    private async Task<IActionResult> FailAsync(string reason)
    {
        if (GoogleSignInConfiguration.IsConfigured(configuration))
            await HttpContext.SignOutAsync(GoogleSignInConfiguration.ExternalCookie);
        return LoginError(reason);
    }

    private IActionResult LoginError(string reason) => LocalRedirect("/Auth/Login?google=" + reason);
    private IActionResult RedirectForRole(string? role) => LocalRedirect(role switch {
        "admin" => "/Admin/Dashboard/Index", "doctor" => "/Doctor/Dashboard/Index",
        "nurse" => "/Nurse/Dashboard/Index", "pharmacy" => "/Pharmacy/Dashboard/Index",
        "user" => "/Patient/Profile/Index",
        _ => "/Home/Master"
    });
}
