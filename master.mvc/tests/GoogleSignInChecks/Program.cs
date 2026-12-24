using CarePlus.Mvc.Data;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.Services;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

// This check only uses disposable, uniquely named accounts in the local test database.
const string connection = "Server=localhost;Database=CarePlusSystemDB_Test;Trusted_Connection=True;TrustServerCertificate=True;MultipleActiveResultSets=True";
var settings = new SqlConnectionStringBuilder(connection);
if (settings.DataSource != "localhost" || settings.InitialCatalog != "CarePlusSystemDB_Test")
    throw new InvalidOperationException("The local test database is required.");
var options = new DbContextOptionsBuilder<CarePlusDbContext>().UseSqlServer(connection).Options;
await using var db = new CarePlusDbContext(options);
var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
var passwords = new AccountPasswordService();
var accounts = new AccountService(db, passwords, null!, config, null!, null!, null!);
var google = new GoogleSignInService(db, accounts, passwords, config);
var marker = Guid.NewGuid().ToString("N");
var createdIds = new List<int>();
var fresh = new GoogleIdentity($"test-new-{marker}", $"google-new-{marker}@example.test", true, "Test Patient");
var existing = new GoogleIdentity($"test-existing-{marker}", $"google-existing-{marker}@example.test", true, "Test Patient");
const string password = "Test-password-123!";
void Check(bool condition, string message)
{
    if (!condition) throw new InvalidOperationException(message);
}
async Task ExpectError(Func<Task> action, string key)
{
    try { await action(); }
    catch (GoogleSignInException error) when (error.Key == key) { return; }
    throw new InvalidOperationException($"Expected {key}.");
}

try
{
    Check((await google.ResolveAsync(fresh with { EmailVerified = false }, default)).Kind == GoogleAccountKind.Unavailable, "Unverified email accepted.");
    Check((await google.ResolveAsync(fresh, default)).Kind == GoogleAccountKind.New, "New account not recognized.");
    await ExpectError(async () => { await google.CompleteAsync(fresh, "Test Patient", "invalid", "", default); }, "googleDetailsInvalid");
    var patient = await google.CompleteAsync(fresh, "Test Patient", "0790000000", "", default);
    createdIds.Add(patient.UserId);
    Check(patient.Role.RoleName == "Patient", "Unexpected default role.");
    db.ChangeTracker.Clear();
    var linked = await google.ResolveAsync(fresh with { Email = "changed@example.test" }, default);
    Check(linked.Kind == GoogleAccountKind.Linked && linked.User?.UserId == patient.UserId, "Stable subject lookup failed.");
    Check((await google.ResolveAsync(fresh with { Subject = $"other-{marker}" }, default)).Kind == GoogleAccountKind.Unavailable,
        "An already linked account accepted a second Google identity.");

    var role = await db.Roles.SingleAsync(x => x.RoleName == "Patient");
    var local = new AppUser { RoleId = role.RoleId, Role = role, FullName = "Existing Patient", Email = existing.Email,
        Phone = "0790000001", PasswordHash = passwords.Hash(password), IsActive = true, CreatedAt = DateTime.UtcNow };
    db.Users.Add(local);
    await db.SaveChangesAsync();
    createdIds.Add(local.UserId);
    db.ChangeTracker.Clear();
    Check((await google.ResolveAsync(existing, default)).Kind == GoogleAccountKind.Existing, "Existing account not recognized.");
    await ExpectError(async () => { await google.CompleteAsync(existing, "", "", "Wrong-password-123!", default); }, "googleLinkFailed");
    Check(!await db.ExternalLogins.AnyAsync(x => x.Subject == existing.Subject), "Email alone linked the account.");
    var result = await google.CompleteAsync(existing, "", "", password, default);
    Check(result.UserId == local.UserId, "Link created a duplicate account.");
    Check((await google.ResolveAsync(existing, default)).Kind == GoogleAccountKind.Linked, "Linked account not recognized.");
    db.ChangeTracker.Clear();
    await db.Users.Where(x => x.UserId == local.UserId).ExecuteUpdateAsync(x => x.SetProperty(u => u.IsActive, false));
    Check((await google.ResolveAsync(existing, default)).Kind == GoogleAccountKind.Unavailable, "Disabled account accepted.");
    var closedConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Registration:Enabled"] = "false" }).Build();
    var closed = new GoogleSignInService(db, accounts, passwords, closedConfig);
    Check((await closed.ResolveAsync(fresh with { Subject = $"new-{marker}", Email = $"closed-{marker}@example.test" }, default)).Kind == GoogleAccountKind.Unavailable,
        "Closed registration accepted a new account.");
    Console.WriteLine("Google sign-in database checks passed.");
}
finally
{
    db.ChangeTracker.Clear();
    if (createdIds.Count > 0)
    {
        await db.ExternalLogins.Where(x => createdIds.Contains(x.UserId)).ExecuteDeleteAsync();
        await db.Users.Where(x => createdIds.Contains(x.UserId)).ExecuteDeleteAsync();
    }
}
