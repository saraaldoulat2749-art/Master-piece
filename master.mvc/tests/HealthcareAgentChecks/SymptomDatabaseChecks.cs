using System.Data;
using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

internal static class SymptomDatabaseChecks
{
    public static async Task RunAsync()
    {
        const string connectionString = "Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True;Connect Timeout=8";
        var settings = new SqlConnectionStringBuilder(connectionString);
        if (settings.InitialCatalog != "CarePlusSystemDB_Test") throw new InvalidOperationException("Test database required.");
        await using var connection = new SqlConnection(settings.ConnectionString);
        await connection.OpenAsync();
        await using (var guard = connection.CreateCommand())
        {
            guard.CommandText = "SELECT DB_NAME()";
            if (!string.Equals((string?)await guard.ExecuteScalarAsync(), "CarePlusSystemDB_Test", StringComparison.Ordinal))
                throw new InvalidOperationException("Unexpected database.");
        }
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync();
        var marker = "symptom-" + Guid.NewGuid().ToString("N")[..10];
        async Task<int> Scalar(string sql, params (string Name, object Value)[] parameters)
        {
            await using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = sql;
            foreach (var (name, value) in parameters) command.Parameters.AddWithValue(name, value);
            return Convert.ToInt32(await command.ExecuteScalarAsync());
        }
        var checks = 0;
        void Check(bool condition, string name)
        {
            if (!condition) throw new Exception(name);
            checks++;
        }
        try
        {
            var ent = await Scalar("INSERT dbo.Specialty(SpecialtyName) VALUES(@name); SELECT CAST(SCOPE_IDENTITY() AS int)",
                ("@name", "Otolaryngology " + marker));
            await Scalar("INSERT dbo.Specialty(SpecialtyName) VALUES(@name); SELECT CAST(SCOPE_IDENTITY() AS int)",
                ("@name", "Ophthalmology " + marker));
            async Task<int> CreateUser(string role, string suffix) => await Scalar(
                "INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive) SELECT RoleID,@name,@email,'test-only','0790000000',1 FROM dbo.[Role] WHERE RoleName=@role; SELECT CAST(SCOPE_IDENTITY() AS int)",
                ("@name", marker + " " + suffix), ("@email", marker + "-" + suffix + "@example.test"), ("@role", role));
            var patient = await CreateUser("Patient", "patient");
            var available = await CreateUser("Doctor", "available");
            var unavailable = await CreateUser("Doctor", "unavailable");
            foreach (var (user, isAvailable) in new[] { (available, true), (unavailable, false) })
            {
                await Scalar("INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,LicenseNumber,LicenseExpiresAt,CreatedAt) SELECT UserID,RoleID,'Approved',@marker,DATEADD(year,1,CAST(SYSUTCDATETIME() AS date)),SYSUTCDATETIME() FROM dbo.[User] WHERE UserID=@uid; SELECT 1",
                    ("@marker", marker), ("@uid", user));
                await Scalar("INSERT dbo.DoctorProfile(UserID,SpecialtyID,ClinicName,ClinicAddress,ConsultationFee,IsAvailable) VALUES(@uid,@specialty,'Test clinic','Amman',30,@available); SELECT 1",
                    ("@uid", user), ("@specialty", ent), ("@available", isAvailable));
            }
            var availableId = await Scalar("SELECT DoctorID FROM dbo.DoctorProfile WHERE UserID=@uid", ("@uid", available));
            var unavailableId = await Scalar("SELECT DoctorID FROM dbo.DoctorProfile WHERE UserID=@uid", ("@uid", unavailable));
            var options = new DbContextOptionsBuilder<CarePlusDbContext>().UseSqlServer(connection).Options;
            await using var db = new CarePlusDbContext(options);
            await db.Database.UseTransactionAsync(transaction);
            using var state = new AIConversationState();
            var appointments = new AppointmentsService(db, null!, null!, null!);
            var ai = new AIService(new UnavailableModel(), new AIScopeValidator(), db,
                new ConfigurationBuilder().Build(), null!, new AIActionRegistry(), state, appointments, null!);
            var key = Guid.NewGuid().ToString();
            async Task<AIChatResponse> Chat(string message) => await ai.ChatAsync(
                new AIChatRequest(message, ClientConversationKey: key), patient, default,
                widgetMode: true, responseLanguage: "ar");
            static int[] DoctorIds(AIChatResponse response)
            {
                if (response.Action is null) return [];
                var action = JsonSerializer.SerializeToElement(response.Action, new JsonSerializerOptions(JsonSerializerDefaults.Web));
                return action.TryGetProperty("doctors", out var doctors)
                    ? doctors.EnumerateArray().Select(d => d.GetProperty("doctorID").GetInt32()).ToArray() : [];
            }
            foreach (var message in new[] { "عندي وجع بأذني، عند أي دكتور أروح؟", "ودني بتوجعني، شو الدكتور المناسب؟", "اذني مسكرة وفيها طنين" })
            {
                var response = await Chat(message);
                var ids = DoctorIds(response);
                Check(response.Message.Contains("الأنف والأذن والحنجرة"), "Arabic ENT recommendation");
                Check(ids.Contains(availableId) && !ids.Contains(unavailableId), "Only available approved ENT doctors");
            }
            var ambiguous = await Chat("عندي وجع، عند أي دكتور أروح؟");
            Check(ambiguous.Action is null && ambiguous.Message.Contains("وين المشكلة"), "Ambiguous pain asks for location");
            var clarified = await Chat("بأذني");
            Check(DoctorIds(clarified).Contains(availableId), "Clarification uses prior symptoms");
            var nonWidget = await ai.ChatAsync(new AIChatRequest("ودني مسكرة", ClientConversationKey: Guid.NewGuid().ToString()),
                patient, default, responseLanguage: "ar");
            Check(DoctorIds(nonWidget).Contains(availableId), "Jordanian symptoms in standard chat");
            var urgent = await Chat("فقدت سمعي فجأة بأذني");
            Check(urgent.Message.Contains("عاجلاً اليوم"), "Sudden hearing loss requires prompt assessment");
            var emergency = await Chat("عندي وجع بصدري ومش قادر اتنفس");
            Check(emergency.Message.Contains("911") && emergency.Action is null, "Emergency precedes directory");
            var eyeNames = await db.Set<CarePlus.Mvc.Models.Specialty>().Select(s => s.SpecialtyName).ToListAsync();
            var eyeDoctors = new List<DoctorSearchResult>();
            foreach (var name in eyeNames.Where(n => AISymptomRouter.MatchesDatabaseName(AISpecialty.Ophthalmology, n)))
                eyeDoctors.AddRange(await appointments.SearchDoctorsAsync(name, null, default));
            if (eyeDoctors.Count == 0)
            {
                var noDoctors = await Chat("عيني بتوجعني، عند أي دكتور أروح؟");
                Check(noDoctors.Action is null && noDoctors.Message.Contains("ما لقيت أطباء متاحين"), "No available specialty doctors explained");
            }
            else Console.WriteLine("No-doctor scenario skipped because the test database already has available eye doctors.");
            Console.WriteLine($"PASS: {checks} Arabic conversation and SQL test database checks");
        }
        finally
        {
            await transaction.RollbackAsync();
        }
    }

    private sealed class UnavailableModel : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(new HttpClientHandler { })
        {
            BaseAddress = new Uri("http://127.0.0.1:1/"),
            Timeout = TimeSpan.FromSeconds(2)
        };
    }
}
