using System.Security.Claims;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Route("api/auth")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AuthController(AccountService accounts) : ControllerBase
{
    [HttpGet("antiforgery")]
    public IActionResult Antiforgery([FromServices] IAntiforgery antiforgery)
        => Ok(new { token = antiforgery.GetAndStoreTokens(HttpContext).RequestToken });

    [HttpPost("login")]
    [EnableRateLimiting("account-recovery")]
    public async Task<IActionResult> Login(LoginRequest request, CancellationToken token)
    {
        var user = await accounts.AuthenticateAsync(request, token);
        if (user is null)
        {
            var inactiveMessage = await accounts.GetInactiveProfessionalMessageAsync(request, token);
            return Unauthorized(new { ok = false, error = inactiveMessage ?? "Incorrect email or password." });
        }
        await accounts.SignInAsync(HttpContext, user, request.RememberMe);
        return Ok(new { ok = true, userId = user.UserId, name = user.FullName, user.Email, user.Phone, role = AccountService.Role(user) });
    }

    [HttpGet("me")]
    public async Task<IActionResult> Me(CancellationToken token)
        => Ok(new { account = int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
            ? await accounts.GetAccountAsync(id, token) : null });

    [Authorize]
    [HttpPost("change-password")]
    [EnableRateLimiting("account-recovery")]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest request, CancellationToken token)
    {
        await accounts.ChangePasswordAsync(int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!), request, token);
        HttpContext.Session.Clear();
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Ok(new { ok = true, requireLogin = true });
    }

    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        HttpContext.Session.Clear();
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Ok(new { ok = true });
    }
}
