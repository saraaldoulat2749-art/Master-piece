using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;

namespace CarePlus.Mvc.Services;

public static class GoogleSignInConfiguration
{
    public const string Scheme = "Nabda.Google";
    public const string ExternalCookie = "Nabda.Google.External";

    public static bool IsConfigured(IConfiguration configuration) =>
        !string.IsNullOrWhiteSpace(configuration["Authentication:Google:ClientId"]) &&
        !string.IsNullOrWhiteSpace(configuration["Authentication:Google:ClientSecret"]);

    public static void AddGoogleSignIn(this IServiceCollection services, IConfiguration configuration, IWebHostEnvironment environment)
    {
        if (!IsConfigured(configuration)) return;
        services.AddAuthentication()
            .AddCookie(ExternalCookie, options => {
                options.Cookie.Name = "Nabda.Google.External";
                options.Cookie.HttpOnly = true;
                options.Cookie.SameSite = SameSiteMode.Lax;
                options.Cookie.SecurePolicy = environment.IsDevelopment() || environment.IsEnvironment("Testing")
                    ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
                options.ExpireTimeSpan = TimeSpan.FromMinutes(5);
                options.SlidingExpiration = false;
            })
            .AddOpenIdConnect(Scheme, options => {
                options.SignInScheme = ExternalCookie;
                options.Authority = "https://accounts.google.com";
                options.ClientId = configuration["Authentication:Google:ClientId"]!;
                options.ClientSecret = configuration["Authentication:Google:ClientSecret"]!;
                options.CallbackPath = "/signin-google";
                options.ResponseType = OpenIdConnectResponseType.Code;
                options.ResponseMode = OpenIdConnectResponseMode.Query;
                options.UsePkce = true;
                options.SaveTokens = false;
                options.MapInboundClaims = false;
                options.GetClaimsFromUserInfoEndpoint = false;
                options.Scope.Clear();
                options.Scope.Add("openid");
                options.Scope.Add("email");
                options.Scope.Add("profile");
                options.TokenValidationParameters.NameClaimType = "name";
                options.Events.OnRemoteFailure = async context => {
                    context.HandleResponse();
                    await context.HttpContext.SignOutAsync(ExternalCookie);
                    context.Response.Redirect(context.Request.PathBase + "/Auth/Login?google=failed");
                };
            });
    }
}
