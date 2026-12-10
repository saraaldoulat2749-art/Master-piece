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
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Controllers;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Mvc;

var projectRoot = FindProjectRoot();
var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    ContentRootPath = projectRoot,
    WebRootPath = Path.Combine(projectRoot, "wwwroot")
});
var configuredDatabase = builder.Configuration.GetConnectionString("CarePlusDatabase") ?? "";
if (builder.Environment.IsEnvironment("Testing") && !new Microsoft.Data.SqlClient.SqlConnectionStringBuilder(configuredDatabase).InitialCatalog.Equals("CarePlusSystemDB_Test", StringComparison.OrdinalIgnoreCase))
    throw new InvalidOperationException("Testing environment requires CarePlusSystemDB_Test as the database.");
builder.Services.AddControllersWithViews(options => options.Filters.Add(new AutoValidateAntiforgeryTokenAttribute()))
    .ConfigureApiBehaviorOptions(options => options.InvalidModelStateResponseFactory = context =>
        new BadRequestObjectResult(new { ok = false, error = "Please correct the highlighted fields.",
            errors = context.ModelState.Where(x => x.Value?.Errors.Count > 0).ToDictionary(x => x.Key, x => x.Value!.Errors.Select(e => e.ErrorMessage).ToArray()) }));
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
builder.Services.Configure<StripeOptions>(builder.Configuration.GetSection("Stripe"));
Stripe.StripeConfiguration.ApiKey = builder.Configuration["Stripe:SecretKey"];
builder.Services.AddScoped<StripeCheckoutService>();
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
    options.Events.OnRedirectToLogin = context => { if(context.Request.Path.StartsWithSegments("/api"))context.Response.StatusCode=401;else context.Response.Redirect("/log%20in/login.html?returnTo="+Uri.EscapeDataString(context.Request.Path+context.Request.QueryString));return Task.CompletedTask; };
    options.Events.OnRedirectToAccessDenied = context => { context.Response.StatusCode=403; return Task.CompletedTask; };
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
builder.Services.AddAuthorization();
builder.Services.AddScoped<WorkflowAccessService>();
builder.Services.AddScoped<AppointmentsService>();
builder.Services.AddScoped<CareRequestsService>();
builder.Services.AddScoped<PharmacyService>();
builder.Services.AddScoped<PharmacySearchService>();
builder.Services.AddScoped<ProviderService>();
builder.Services.AddScoped<WorkflowRecordsService>();
builder.Services.AddScoped<ProfessionalVerificationService>();
builder.Services.AddScoped<AdminReportingService>();
builder.Services.AddScoped<AdminAccountsService>();
builder.Services.AddScoped<FinancialProjectionService>();
builder.Services.AddSingleton<AIScopeValidator>();
builder.Services.AddScoped<AIService>();
builder.Services.AddSingleton<AIActionRegistry>();
builder.Services.AddSingleton<AIConfirmationService>();
builder.Services.AddSingleton<AIConversationState>();
builder.Services.AddScoped<AIActionExecutor>();
builder.Services.AddHttpClient("ollama", client => {
    client.BaseAddress = new Uri(builder.Configuration["Ollama:Url"] ?? "http://localhost:11434/");
    client.Timeout = TimeSpan.FromSeconds(90);
});
builder.Services.AddDistributedMemoryCache();
builder.Services.AddSession(options => { options.Cookie.HttpOnly=true; options.Cookie.IsEssential=true; options.IdleTimeout=TimeSpan.FromHours(2); });
builder.Services.AddRateLimiter(options => {
    options.RejectionStatusCode=429;
    // Browser/API integration fixtures authenticate several disposable roles from one
    // loopback address. Keep the production throttle intact while allowing the
    // explicitly selected non-production test host to exercise those roles.
    var accountRecoveryPermitLimit=builder.Environment.IsEnvironment("Testing") ? 100 : 10;
    options.AddPolicy("account-recovery", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "local", key => new FixedWindowRateLimiterOptions {
            PermitLimit=accountRecoveryPermitLimit, Window=TimeSpan.FromMinutes(15), QueueLimit=0 }));
});
builder.Services.AddDbContext<CarePlusDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("CarePlusDatabase")));

var app = builder.Build();
app.Use(async (context, next) => {
    try { await next(); }
    catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested) { }
    catch (Exception error) when (!context.Response.HasStarted && context.Request.Path.StartsWithSegments("/api")) {
        var status = error is UnauthorizedAccessException ? 403 : error is ArgumentException ? 400 : error is InvalidOperationException && error.Message.StartsWith("Password recovery delivery") ? 503 : 500;
        if (error is Microsoft.Data.SqlClient.SqlException || error is DbUpdateException) status = 503;
        app.Logger.LogError(error, "API request failed: {Path}", context.Request.Path);
        context.Response.StatusCode = status;
        await context.Response.WriteAsJsonAsync(new { ok = false, error = status == 400 ? error.Message : status == 503 ? "The service is unavailable. Please try again later." : "The request could not be completed." });
    }
});
var webRoot = new PhysicalFileProvider(Path.Combine(projectRoot, "wwwroot"));
var contentTypes = new FileExtensionContentTypeProvider();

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
        context.Response.StatusCode=403;await context.Response.WriteAsJsonAsync(new {ok=false,error="Change your temporary password before continuing."});return;
    }
    await next();
});
app.UseAuthorization();
app.MapControllers();

app.MapGet("/health/database", async (CarePlusDbContext database, CancellationToken cancellationToken) =>
    await database.Database.CanConnectAsync(cancellationToken)
        ? Results.Ok(new { connected = true, database = "CarePlusSystemDB" })
        : Results.Problem("Could not connect to CarePlusSystemDB.", statusCode: StatusCodes.Status503ServiceUnavailable));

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
