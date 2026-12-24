using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Route("api/auth")]
[EnableRateLimiting("account-recovery")]
public sealed class AccountLifecycleController(AccountService accounts) : ControllerBase
{
    [HttpPost("register")]
    public async Task<IActionResult> Register(RegisterRequest request, CancellationToken token)
    {
        try
        {
            var result = await accounts.RegisterAsync(request, token);
            return Ok(new { ok = true, autoLogin = false, role = result.Role, result.RequiresProfessionalApproval, message = result.Message, result.OnboardingToken, result.ApplicationId });
        }
        catch (ArgumentException error)
        {
            return BadRequest(new { ok = false, error = error.Message });
        }
    }

    [HttpPost("forgot-password")]
    public async Task<IActionResult> Forgot(ForgotPasswordRequest request, CancellationToken token)
        => Ok(await accounts.ForgotPasswordAsync(request, $"{Request.Scheme}://{Request.Host}", token));

    [HttpPost("reset-password")]
    public async Task<IActionResult> Reset(ResetPasswordRequest request, CancellationToken token)
    {
        await accounts.ResetPasswordAsync(request, token);
        return Ok(new { ok = true });
    }
}
