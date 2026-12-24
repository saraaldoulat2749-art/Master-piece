using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

// Runs the real conversation service against the guarded test database. The
// patient widget's quota schema is not required for these service-level checks.
internal static class TargetedProbe
{
    public static async Task RunAsync(string[] args)
    {
        if (args.Length != 1 || !System.Text.RegularExpressions.Regex.IsMatch(args[0], @"^ai-role-[a-f0-9]{32}$"))
            throw new ArgumentException("An isolated fixture marker is required.");
        const string connection = "Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True;Connect Timeout=8";
        var options = new DbContextOptionsBuilder<CarePlusDbContext>().UseSqlServer(connection).Options;
        await using var db = new CarePlusDbContext(options);
        var database = await db.Database.SqlQueryRaw<string>("SELECT DB_NAME() AS [Value]").SingleAsync();
        if (database != "CarePlusSystemDB_Test") throw new InvalidOperationException("Test database required.");
        var users = await db.Users.Where(u => u.Email.StartsWith(args[0] + "-"))
            .Select(u => new { u.UserId, u.Email }).ToListAsync();
        var ids = users.ToDictionary(u => u.Email.Substring(args[0].Length + 1).Split('@')[0], u => u.UserId);
        var access = new WorkflowAccessService(db);
        var appointments = new AppointmentsService(db, access, Options.Create(new BookingOptions()), new DepositCalculator());
        var care = new CareRequestsService(db, access, Options.Create(new BookingOptions()), new DepositCalculator());
        var registry = new AIActionRegistry();
        var executor = new AIActionExecutor(registry, new AIConfirmationService(), appointments,
            new UserDataService(db, null!, appointments), db, new StoreService(db, access), care,
            new AccountStateService(db), new PharmacyService(db, access, Options.Create(new PharmacyDeliveryOptions())),
            new PharmacySearchService(db), new AIProductSearchService(db), NullLogger<AIActionExecutor>.Instance,
            null!, new ProviderService(db, access),
            new FinancialProjectionService(db, Options.Create(new BookingOptions()), new DepositCalculator()),
            new NabdaNotificationService(db));
        using var state = new AIConversationState();
        var assistant = new AIService(new OfflineModel(), new AIScopeValidator(), db, new ConfigurationBuilder().Build(),
            executor, registry, state, appointments, care);
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        string? line;
        while ((line = await Console.In.ReadLineAsync()) is not null)
        {
            try
            {
                var request = JsonSerializer.Deserialize<ProbeRequest>(line, json)!;
                var reply = await assistant.ChatAsync(new AIChatRequest(request.Message, ClientConversationKey: request.Key),
                    ids[request.Role], CancellationToken.None, true, request.Language,
                    request.Role.StartsWith("patient", StringComparison.Ordinal) ? "patient" : request.Role);
                Console.WriteLine(JsonSerializer.Serialize(reply, json));
            }
            catch (Exception ex) { Console.WriteLine(JsonSerializer.Serialize(new { probeError = ex.GetType().Name + ": " + ex.Message }, json)); }
        }
    }
    private sealed record ProbeRequest(string Role, string Key, string Message, string Language);
    private sealed class OfflineModel : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new() { BaseAddress = new Uri("http://127.0.0.1:1/"), Timeout = TimeSpan.FromSeconds(2) };
    }
}
