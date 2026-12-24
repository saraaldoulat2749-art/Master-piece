using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using CarePlus.Mvc.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

internal static class ArabicWorkflowChecks
{
    public static async Task RunAsync(string marker)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(marker, @"^ai-role-[a-f0-9]{32}$"))
            throw new ArgumentException("An isolated fixture marker is required.");
        const string connection = "Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True;Connect Timeout=8";
        var options = new DbContextOptionsBuilder<CarePlusDbContext>().UseSqlServer(connection).Options;
        await using var db = new CarePlusDbContext(options);
        var database = await db.Database.SqlQueryRaw<string>("SELECT DB_NAME() AS [Value]").SingleAsync();
        if (database != "CarePlusSystemDB_Test") throw new InvalidOperationException("Test database required.");
        var patient = await db.Users.Where(u => u.Email == marker + "-patient@example.test").Select(u => u.UserId).SingleAsync();
        var foreignPatient = await db.Users.Where(u => u.Email == marker + "-patient2@example.test").Select(u => u.UserId).SingleAsync();
        var doctorId = await (from d in db.Set<DoctorProfile>() join u in db.Users on d.UserID equals u.UserId
                              where u.Email == marker + "-doctor@example.test" select d.DoctorID).SingleAsync();
        var access = new WorkflowAccessService(db);
        var appointments = new AppointmentsService(db, access, Options.Create(new BookingOptions()), new DepositCalculator());
        var care = new CareRequestsService(db, access, Microsoft.Extensions.Options.Options.Create(new BookingOptions()), new DepositCalculator());
        var pharmacy = new PharmacyService(db, access, Options.Create(new PharmacyDeliveryOptions()));
        var search = new PharmacySearchService(db);
        var registry = new AIActionRegistry();
        var executor = new AIActionExecutor(registry, new AIConfirmationService(), appointments,
            new UserDataService(db, null!, appointments), db, new StoreService(db, access), care,
            new AccountStateService(db), pharmacy, search, new AIProductSearchService(db),
            NullLogger<AIActionExecutor>.Instance, null!, new ProviderService(db, access),
            new FinancialProjectionService(db, Microsoft.Extensions.Options.Options.Create(new BookingOptions()), new DepositCalculator()),
            new NabdaNotificationService(db));
        using var state = new AIConversationState();
        var assistant = new AIService(new UnavailableModel(), new AIScopeValidator(), db,
            new ConfigurationBuilder().Build(), executor, registry, state, appointments, care);
        var key = Guid.NewGuid().ToString();
        var jsonOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        int checks = 0;
        void Check(bool condition, string name)
        {
            if (!condition) throw new Exception("FAIL: " + name);
            Console.WriteLine("PASS: " + name);
            checks++;
        }
        JsonElement Action(AIChatResponse response) => JsonSerializer.SerializeToElement(response.Action, jsonOptions);
        string? Kind(AIChatResponse response) => response.Action is null ? null : Action(response).GetProperty("type").GetString();
        Task<AIChatResponse> Chat(string message) => assistant.ChatAsync(new AIChatRequest(message, ClientConversationKey: key),
            patient, default, widgetMode: true, responseLanguage: "ar", authenticatedRole: "patient");

        var doctors = await Chat("عندي وجع بأذني، عند أي دكتور أروح؟");
        Check(Kind(doctors) == "SearchDoctors" && Action(doctors).GetProperty("doctors").EnumerateArray()
            .Any(d => d.GetProperty("doctorID").GetInt32() == doctorId), "1: ENT search returns the actual approved doctor");
        var slots = await Chat("شو المواعيد المتاحة عند أول دكتور؟");
        Check(Kind(slots) == "AppointmentAvailability" && Action(slots).GetProperty("doctorName").GetString() is { Length: > 0 },
            "2: first doctor resolves to availability");
        var cheapest = await Chat("مين الأرخص بينهم؟");
        Check(Kind(cheapest) == "SearchDoctors" && Action(cheapest).GetProperty("doctors").GetArrayLength() == 1
            && Action(cheapest).GetProperty("doctors")[0].GetProperty("doctorID").GetInt32() == doctorId,
            "2: cheapest doctor from actual displayed fees");
        var expensive = await Chat("شو أغلى دكتور بينهم؟");
        Check(Kind(expensive) == "SearchDoctors" && Action(expensive).GetProperty("doctors")[0]
            .GetProperty("doctorID").GetInt32() != doctorId, "2: most expensive doctor from actual fees");
        await Chat("الأرخص");
        var selectedDoctor = await Chat("هاد");
        Check(Kind(selectedDoctor) == "AppointmentAvailability", "2: selected doctor reference");
        var beforeUnavailable = await db.Set<Appointment>().AsNoTracking().CountAsync(a => a.PatientUserID == patient);
        var unavailable = await Chat("احجزلي بموعد مش متاح بكرا");
        Check(Kind(unavailable) == "AppointmentAvailability" && unavailable.Message.Contains("لا يمكن حجز موعد غير متاح") &&
            Action(unavailable).GetProperty("doctorName").GetString() == Action(selectedDoctor).GetProperty("doctorName").GetString() &&
            await db.Set<Appointment>().AsNoTracking().CountAsync(a => a.PatientUserID == patient) == beforeUnavailable,
            "2: unavailable booking preserves selected doctor and creates no appointment");
        var tomorrow = await Chat("احجزلي بكرا");
        var expectedTomorrow = TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTime.UtcNow, "Asia/Amman").Date.AddDays(1).ToString("yyyy-MM-dd");
        Check(Kind(tomorrow) == "AppointmentAvailability" && Action(tomorrow).GetProperty("dates").EnumerateArray()
            .All(d => d.GetProperty("date").GetString() == expectedTomorrow), "2: tomorrow availability uses Jordan date");
        var dates = Action(tomorrow).GetProperty("dates");
        Check(dates.GetArrayLength() > 0 && dates[0].GetProperty("slots").GetArrayLength() > 0, "2: actual available dates returned");
        var date = dates[0].GetProperty("date").GetString()!;
        var time = dates[0].GetProperty("slots")[0].GetString()!;
        var prepared = await Chat("slot " + date + " " + time);
        Check(Kind(prepared) == "ConfirmationRequired", "booking requires confirmation");
        var booked = await Chat("أكد");
        Check(Kind(booked) == "AppointmentCreated", "confirmed booking creates appointment");
        var appointmentId = Action(booked).GetProperty("appointmentId").GetInt32();
        Check(await db.Set<Appointment>().AsNoTracking().AnyAsync(a => a.AppointmentID == appointmentId && a.PatientUserID == patient
            && a.DoctorID == doctorId && a.Status == "Pending"), "booking persisted for owner");

        var list = await Chat("بدي ألغي موعدي");
        Check(Kind(list) == "MyAppointments" && Action(list).GetProperty("records").GetArrayLength() > 0, "3: eligible appointments listed");
        var cancelId = Action(list).GetProperty("records")[0].GetProperty("id").GetInt32();
        var cancel = await Chat("الأول");
        Check(Kind(cancel) == "ConfirmationRequired" && await db.Set<Appointment>().AsNoTracking()
            .AnyAsync(a => a.AppointmentID == cancelId && a.Status != "Cancelled"), "3: cancellation waits for confirmation");
        await Chat("أكد");
        Check(await db.Set<Appointment>().AsNoTracking().AnyAsync(a => a.AppointmentID == cancelId && a.PatientUserID == patient
            && a.Status == "Cancelled"), "3: cancellation persisted");
        Check(await db.Set<Notification>().AsNoTracking().AnyAsync(n => n.UserID == patient && n.Title == "Appointment updated"),
            "3: patient dashboard notification created");

        var hospital = await Chat("بدي مرافقة بالمستشفى");
        Check(Kind(hospital) == "CareSchedule" && Action(hospital).GetProperty("records").EnumerateArray()
            .Any(r => r.GetProperty("name").GetString() == "Companion Care Visit"), "4: hospital companion service listed");
        var careList = await Chat("بدي ممرض يجي عالبيت");
        Check(Kind(careList) == "CareSchedule" && Action(careList).GetProperty("records").EnumerateArray()
            .Any(r => r.GetProperty("name").GetString() == "Home Nursing Visit"), "4: existing nursing service listed");
        Check(Kind(await Chat("home care")) == "CareSchedule", "4: nursing schedule opened");
        var visitDate = TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTime.UtcNow, "Asia/Amman").Date.AddDays(3).ToString("yyyy-MM-dd");
        var nurses = await Chat(visitDate + " 10:00 1");
        Check(Kind(nurses) == "CareNurses" && Action(nurses).GetProperty("records").GetArrayLength() > 0, "4: available nurses retrieved");
        var nurseId = Action(nurses).GetProperty("records")[0].GetProperty("nurseId").GetString();
        Check(Kind(await Chat("nurse " + nurseId)) == "CareInput", "4: nurse selected");
        await Chat("name: Test recipient");
        Check(Kind(await Chat("address: Test address")) == "ConfirmationRequired", "4: care request requires confirmation");
        await Chat("أكد");
        Check(await db.Set<CareRequest>().AsNoTracking().AnyAsync(c => c.PatientUserID == patient && c.ElderlyName == "Test recipient"),
            "4: confirmed care request persisted");

        foreach (var phrase in new[] { "وين بلاقي بنادول؟", "وين ألاقي بانادول", "بدي دواء Panadol" })
        {
            var found = await Chat(phrase);
            Check(Kind(found) == "PharmacySearch" && Action(found).GetProperty("result").GetProperty("pharmacies")
                .EnumerateArray().Any(p => p.GetProperty("name").GetString() == marker + " pharmacy"),
                "5: inventory match for " + phrase);
        }
        var nearby = await Chat("بدي أقرب صيدلية علي");
        Check(Kind(nearby) == "PharmacyQuery" && Action(nearby).GetProperty("sort").GetString() == "distance"
            && Action(nearby).GetProperty("medicine").GetString() == "Panadol", "6: nearby query reuses prior medication");
        var directory = await search.SearchAsync(new PharmacySearchRequest { Latitude = 31.95m, Longitude = 35.91m, Sort = "distance" }, default);
        var distances = directory.Pharmacies.Where(p => p.DistanceKm.HasValue).Select(p => p.DistanceKm!.Value).ToArray();
        Check(directory.Pharmacies.Any(p => p.Name == marker + " pharmacy") && distances.SequenceEqual(distances.Order()),
            "6: no-medicine directory sorted by actual distance");
        Check(Kind(await Chat("رجعني عالصفحة الرئيسية")) == "Navigation", "7: home navigation");
        var education = await Chat("شو أعراض السكري؟");
        Check(education.Message.Contains("العطش") && !education.Failed, "8: safe diabetes education with model unavailable");
        var emergency = await Chat("عندي وجع بصدري ومش قادر اتنفس");
        Check(emergency.Message.Contains("911") && emergency.Action is null, "emergency overrides workflows");
        var denied = await executor.ExecuteAsync(foreignPatient, false,
            new("CancelAppointment", JsonSerializer.SerializeToElement(new { appointmentId = cancelId })), default);
        if (denied.RequiresConfirmation)
            denied = await executor.ExecuteAsync(foreignPatient, false,
                new("CancelAppointment", JsonSerializer.SerializeToElement(new { appointmentId = cancelId }), true, denied.ConfirmationToken), default);
        Check(!denied.Success, "foreign appointment mutation denied");
        Console.WriteLine($"PASS: {checks} SQL-backed Arabic workflow checks");
    }

    private sealed class UnavailableModel : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new() { BaseAddress = new Uri("http://127.0.0.1:1/"), Timeout = TimeSpan.FromSeconds(2) };
    }
}
