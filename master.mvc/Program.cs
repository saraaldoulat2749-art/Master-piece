using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authentication.Cookies;
using System.Diagnostics;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Localization;
using Microsoft.AspNetCore.Mvc.Localization;
using Microsoft.Extensions.Localization;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Controllers;
using CarePlus.Mvc.Services;
using CarePlus.Mvc.Localization;
using CarePlus.Mvc.Routing;
using Microsoft.AspNetCore.Mvc;

var projectRoot = FindProjectRoot();
var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    ContentRootPath = projectRoot,
    WebRootPath = Path.Combine(projectRoot, "wwwroot")
});
if (builder.Environment.IsEnvironment("Testing"))
{
    builder.Configuration.AddUserSecrets(typeof(PayPalOptions).Assembly, optional: true);
    builder.Configuration.AddEnvironmentVariables();
}
var configuredDatabase = builder.Configuration.GetConnectionString("CarePlusDatabase") ?? "";
if (builder.Environment.IsEnvironment("Testing") && !new Microsoft.Data.SqlClient.SqlConnectionStringBuilder(configuredDatabase).InitialCatalog.Equals("CarePlusSystemDB_Test", StringComparison.OrdinalIgnoreCase))
    throw new InvalidOperationException("Testing environment requires CarePlusSystemDB_Test as the database.");
builder.Services.AddControllersWithViews(options => options.Filters.Add(new AutoValidateAntiforgeryTokenAttribute()))
    .ConfigureApiBehaviorOptions(options => options.InvalidModelStateResponseFactory = context =>
        new BadRequestObjectResult(new { ok = false, error = context.HttpContext.RequestServices.GetRequiredService<IStringLocalizer<SharedResource>>()["Api.CorrectFields"].Value,
            errors = context.ModelState.Where(x => x.Value?.Errors.Count > 0).ToDictionary(x => x.Key, x => x.Value!.Errors.Select(e => e.ErrorMessage).ToArray()) }));
builder.Services.AddLocalization(options => options.ResourcesPath = "Resources");
builder.Services.Configure<RequestLocalizationOptions>(options =>
{
    var supportedCultures = new[] { new System.Globalization.CultureInfo("en"), new System.Globalization.CultureInfo("ar") };
    options.DefaultRequestCulture = new RequestCulture("en");
    options.SupportedCultures = supportedCultures;
    options.SupportedUICultures = supportedCultures;
    options.RequestCultureProviders = new IRequestCultureProvider[]
    {
        new CookieRequestCultureProvider { CookieName = CookieRequestCultureProvider.DefaultCookieName },
        new QueryStringRequestCultureProvider(),
        new AcceptLanguageHeaderRequestCultureProvider()
    };
});
builder.Services.AddAntiforgery(options => { options.HeaderName = "X-CSRF-TOKEN"; options.Cookie.HttpOnly = true; options.Cookie.SameSite = SameSiteMode.Strict; });
builder.Services.AddSingleton<AccountPasswordService>();
builder.Services.AddScoped<AccountService>();
builder.Services.Configure<SmtpOptions>(builder.Configuration.GetSection(SmtpOptions.SectionName));
builder.Services.AddScoped<IEmailSender, SmtpEmailSender>();
builder.Services.AddScoped<AccountStateService>();
builder.Services.AddScoped<UserDataService>();
builder.Services.Configure<BookingOptions>(builder.Configuration.GetSection("Booking"));
builder.Services.Configure<PharmacyDeliveryOptions>(builder.Configuration.GetSection("PharmacyDelivery"));
builder.Services.AddSingleton<DepositCalculator>();
builder.Services.AddScoped<StoreService>();
builder.Services.Configure<PayPalOptions>(builder.Configuration.GetSection("PayPal"));
builder.Services.AddHttpClient<PayPalGateway>();
builder.Services.AddScoped<PayPalCheckoutService>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
{
    options.Cookie.Name = "CarePlus.Mvc.Session";
    options.Cookie.HttpOnly = true;
    options.Cookie.IsEssential = true;
    options.Cookie.SameSite = SameSiteMode.Lax;
    // Local Development/Testing hosts may run over HTTP; deployed hosts must use HTTPS.
    options.Cookie.SecurePolicy = builder.Environment.IsDevelopment() || builder.Environment.IsEnvironment("Testing")
        ? CookieSecurePolicy.SameAsRequest
        : CookieSecurePolicy.Always;
    options.ExpireTimeSpan = TimeSpan.FromDays(7);
    options.SlidingExpiration = true;
    options.Events.OnRedirectToLogin = context => { context.Response.Headers.CacheControl="no-store, no-cache, must-revalidate"; context.Response.Headers.Pragma="no-cache"; if(context.Request.Path.StartsWithSegments("/api"))context.Response.StatusCode=401;else context.Response.Redirect(context.Request.PathBase+"/Auth/Login?returnTo="+Uri.EscapeDataString(context.Request.Path+context.Request.QueryString));return Task.CompletedTask; };
    options.Events.OnRedirectToAccessDenied = context => { context.Response.Headers.CacheControl="no-store, no-cache, must-revalidate"; context.Response.Headers.Pragma="no-cache"; context.Response.StatusCode=403; return Task.CompletedTask; };
    options.Events.OnValidatePrincipal = async context => {
        var id=context.Principal?.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        var db=context.HttpContext.RequestServices.GetRequiredService<CarePlusDbContext>();
        var user=int.TryParse(id,out var uid) ? await db.Users.AsNoTracking().Include(u=>u.Role).SingleOrDefaultAsync(u=>u.UserId==uid && u.IsActive) : null;
        if (user is not null && user.Role.RoleName is "Doctor" or "Nurse" or "Pharmacy")
        {
            var approved = await db.Set<CarePlus.Mvc.Models.ProfessionalApplication>().AsNoTracking().AnyAsync(a => a.UserID == user.UserId && a.Status == "Approved");
            if (!approved) user = null;
        }
        var version=user is null ? "" : Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(user.PasswordHash)));
        var role=user?.Role.RoleName.ToLowerInvariant(); if(role=="patient") role="user";
        if(user is null || version!=context.Principal?.FindFirst("passwordVersion")?.Value || role!=context.Principal?.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value)
            context.RejectPrincipal();
        else {
            var profile=await db.UserProfiles.AsNoTracking().Where(p=>p.UserId==uid).Select(p=>p.Details).SingleOrDefaultAsync();
            if(System.Text.Json.Nodes.JsonNode.Parse(profile??"{}")?["mustChangePassword"]?.ToString().Equals("true",StringComparison.OrdinalIgnoreCase)==true)
                ((System.Security.Claims.ClaimsIdentity)context.Principal!.Identity!).AddClaim(new System.Security.Claims.Claim("mustChangePassword","true"));
        }
    };
});
builder.Services.AddGoogleSignIn(builder.Configuration, builder.Environment);
builder.Services.AddAuthorization();
builder.Services.AddScoped<WorkflowAccessService>();
builder.Services.AddScoped<ScheduledRequestTimeService>();
builder.Services.AddHostedService<ScheduledRequestExpiryWorker>();
builder.Services.AddScoped<NabdaNotificationService>();
builder.Services.AddScoped<ContactMessageService>();
builder.Services.AddScoped<AppointmentsService>();
builder.Services.AddScoped<CareRequestsService>();
builder.Services.AddScoped<PharmacyService>();
builder.Services.AddScoped<PharmacySearchService>();
builder.Services.AddScoped<ProviderService>();
builder.Services.AddScoped<WorkflowRecordsService>();
builder.Services.AddScoped<ProfessionalVerificationService>();
builder.Services.AddScoped<AdminReportingService>();
builder.Services.AddScoped<UserActivityReportService>();
builder.Services.AddScoped<UserActivityPdfService>();
builder.Services.AddScoped<AdminAccountsService>();
builder.Services.AddScoped<GoogleSignInService>();
builder.Services.AddScoped<FinancialProjectionService>();
builder.Services.AddSingleton<AIScopeValidator>();
builder.Services.AddScoped<AIService>();
builder.Services.AddScoped<AIPaidUsageService>();
builder.Services.AddSingleton<AIActionRegistry>();
builder.Services.AddSingleton<AIConfirmationService>();
builder.Services.AddSingleton<AIConversationState>();
builder.Services.AddSingleton<AIConversationMemory>();
builder.Services.AddScoped<AIHistoryService>();
builder.Services.AddScoped<AIProductSearchService>();
builder.Services.AddScoped<AIMedicationReferenceService>();
builder.Services.AddHttpClient("dailymed", client => {
    client.BaseAddress = new Uri("https://dailymed.nlm.nih.gov/dailymed/services/v2/");
    client.Timeout = TimeSpan.FromSeconds(15);
    client.MaxResponseContentBufferSize = 8_000_000;
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddScoped<AIActionExecutor>();
builder.Services.AddTransient<GeminiBridgeHandler>();
builder.Services.AddHttpClient("ollama", client => {
    client.BaseAddress = new Uri(builder.Configuration["Ollama:Url"] ?? "http://localhost:11434/");
    client.Timeout = TimeSpan.FromSeconds(180);
}).AddHttpMessageHandler<GeminiBridgeHandler>();
builder.Services.AddDistributedMemoryCache();
builder.Services.AddSession(options => { options.Cookie.HttpOnly=true; options.Cookie.IsEssential=true; options.IdleTimeout=TimeSpan.FromHours(2); });
builder.Services.AddRateLimiter(options => {
    options.RejectionStatusCode=429;
    // Browser/API integration fixtures authenticate several disposable roles from one
    // loopback address. Keep the production throttle intact while allowing the
    // explicitly selected non-production test host to exercise those roles.
    var accountRecoveryPermitLimit=builder.Environment.IsEnvironment("Testing") ? 100 : 10;
    options.AddPolicy("contact-submit", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "local", key => new FixedWindowRateLimiterOptions {
            PermitLimit = builder.Environment.IsEnvironment("Testing") ? 100 : 8, Window = TimeSpan.FromMinutes(15), QueueLimit = 0 }));
    options.AddPolicy("account-recovery", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "local", key => new FixedWindowRateLimiterOptions {
            PermitLimit=accountRecoveryPermitLimit, Window=TimeSpan.FromMinutes(15), QueueLimit=0 }));
    options.AddPolicy("ai-widget-chat", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
            ?? context.Connection.RemoteIpAddress?.ToString() ?? "local",
        key => new FixedWindowRateLimiterOptions {
            PermitLimit=builder.Environment.IsEnvironment("Testing") ? 200 : 10, Window=TimeSpan.FromMinutes(1), QueueLimit=0, AutoReplenishment=true }));
});
builder.Services.AddDbContext<CarePlusDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("CarePlusDatabase")));

var app = builder.Build();
app.UseRequestLocalization();
app.Use(async (context, next) => {
    try { await next(); }
    catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested) { }
    catch (Exception error) when (!context.Response.HasStarted && context.Request.Path.StartsWithSegments("/api")) {
        var status = error is UnauthorizedAccessException ? 403 : error is ArgumentException ? 400 : error is InvalidOperationException && error.Message.StartsWith("Password recovery delivery") ? 503 : 500;
        if (error is Microsoft.Data.SqlClient.SqlException or DbUpdateException or OperationCanceledException) status = 503;
        app.Logger.LogError(error, "API request failed: {Path}", context.Request.Path);
        context.Response.StatusCode = status;
        var localizer = context.RequestServices.GetRequiredService<IStringLocalizer<SharedResource>>();
        await context.Response.WriteAsJsonAsync(new { ok = false, error = status == 400 ? error.Message : status == 503 ? localizer["Api.ServiceUnavailable"].Value : localizer["Api.GenericFailure"].Value });
    }
});
var webRoot = new PhysicalFileProvider(Path.Combine(projectRoot, "wwwroot"));
var contentTypes = new FileExtensionContentTypeProvider();

// Redirect only known former page URLs. Asset URLs and payment callbacks are excluded.
app.Use(async (context, next) =>
{
    if ((HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method)) &&
        LegacyPageRoutes.TryResolve(context.Request.Path.Value ?? "", out var destination))
    {
        context.Response.Redirect(context.Request.PathBase.Add(new PathString(destination)).ToString() + context.Request.QueryString);
        return;
    }
    await next();
});

app.Use(async (context, next) =>
{
    if (HttpMethods.IsGet(context.Request.Method))
    {
        var requestedPath = context.Request.Path.Value?.TrimStart('/');
        if (!string.IsNullOrWhiteSpace(requestedPath))
        {
            var file = webRoot.GetFileInfo(requestedPath);
            if (file.Exists)
            {
                context.Response.ContentType = contentTypes.TryGetContentType(requestedPath, out var contentType)
                    ? contentType
                    : "application/octet-stream";
                await using var stream = file.CreateReadStream();
                await stream.CopyToAsync(context.Response.Body);
                return;
            }
        }
    }

    await next();
});

// Legacy asset URLs remain stable while source files live only under wwwroot.
app.MapGet("/{folder:regex(^(controllers|models)$)}/{**file}", (string folder, string? file) => {
    if (string.IsNullOrEmpty(file) || file.Contains("..") || !file.EndsWith(".js", StringComparison.OrdinalIgnoreCase)) return Results.NotFound();
    var path = Path.GetFullPath(Path.Combine(projectRoot,"wwwroot","js",folder,file));
    var root = Path.GetFullPath(Path.Combine(projectRoot,"wwwroot","js")) + Path.DirectorySeparatorChar;
    return path.StartsWith(root,StringComparison.OrdinalIgnoreCase) && File.Exists(path) ? Results.File(path,"text/javascript") : Results.NotFound();
});
app.Use(async (context,next) => {
    var asset = context.Request.Path.Value?.TrimStart('/');
    if (HttpMethods.IsGet(context.Request.Method) && asset?.EndsWith(".css",StringComparison.OrdinalIgnoreCase)==true && !asset.Contains("..")) {
        var root = Path.Combine(projectRoot,"wwwroot","css"); var path = Path.GetFullPath(Path.Combine(root,asset));
        if (path.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase) && File.Exists(path)) { context.Response.ContentType="text/css"; await context.Response.SendFileAsync(path); return; }
    }
    await next();
});
app.UseStaticFiles();

app.UseSession();
app.UseAuthentication();
app.UseRateLimiter();
app.Use(async(context,next)=> {
    if(context.User.HasClaim("mustChangePassword","true") && context.Request.Path.StartsWithSegments("/api") && !new[]{"/api/auth/me","/api/auth/antiforgery","/api/auth/logout","/api/auth/change-password","/api/user/bootstrap","/api/user/state"}.Contains(context.Request.Path.Value,StringComparer.OrdinalIgnoreCase)) {
        context.Response.StatusCode=403;var localizer=context.RequestServices.GetRequiredService<IStringLocalizer<SharedResource>>();await context.Response.WriteAsJsonAsync(new {ok=false,error=localizer["Api.ChangeTemporaryPassword"].Value});return;
    }
    await next();
});
app.UseAuthorization();
app.MapControllers();
app.MapControllerRoute("areas", "{area:exists}/{controller}/{action}/{id?}");
app.MapControllerRoute("pages", "{controller}/{action}/{id?}");
app.MapControllerRoute("home-root", "", new { controller = "Home", action = "Index" });

app.MapGet("/health/database", async (CarePlusDbContext database, CancellationToken cancellationToken) =>
    await database.Database.CanConnectAsync(cancellationToken)
        ? Results.Ok(new { connected = true, database = database.Database.GetDbConnection().Database })
        : Results.Problem("Could not connect to the configured CarePlus database.", statusCode: StatusCodes.Status503ServiceUnavailable));

// Schema changes are explicit deployment steps; never create tables at startup.
app.Run();

static string FindProjectRoot()
{
    foreach (var startPath in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
    {
        for (var directory = new DirectoryInfo(startPath); directory is not null; directory = directory.Parent)
        {
            if (Directory.Exists(Path.Combine(directory.FullName, "wwwroot"))
                && File.Exists(Path.Combine(directory.FullName, "CarePlus.Mvc.csproj")))
            {
                return directory.FullName;
            }
        }
    }

    throw new DirectoryNotFoundException("The project views directory could not be located.");
}
