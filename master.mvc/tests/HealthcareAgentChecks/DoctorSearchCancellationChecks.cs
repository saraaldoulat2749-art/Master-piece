using CarePlus.Mvc.Services;
using CarePlus.Mvc.Data;
using System.Data.Common;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

internal static class DoctorSearchCancellationChecks
{
    public static async Task RunAsync()
    {
        const string cancelled = "Operation cancelled by user.";
        const string severe = "A severe error occurred on the current command.  The results, if any, should be discarded.";
        if (!SqlReadCancellation.IsCancellation([(0, severe), (0, cancelled)]) ||
            !SqlReadCancellation.IsCancellation([(0, cancelled)]) ||
            SqlReadCancellation.IsCancellation([(0, severe)]) ||
            SqlReadCancellation.IsCancellation([(0, cancelled), (1205, "Deadlock victim.")]) ||
            SqlReadCancellation.IsCancellation([(-2, "Execution timeout expired.")]) ||
            SqlReadCancellation.IsCancellation([]))
            throw new Exception("SQL cancellation must be distinguished from database failures.");

        // No database connection is needed when the request is already canceled.
        var service = new AppointmentsService(null!, null!, null!, null!);
        var token = new CancellationToken(canceled: true);
        try
        {
            await service.SearchDoctorsAsync(null, null, token);
            throw new Exception("Canceled doctor search should not run.");
        }
        catch (OperationCanceledException error) when (error.CancellationToken == token) { }
    }

    public static async Task RunDatabaseAsync()
    {
        const string connectionString = "Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True;Connect Timeout=8";
        await using var connection = new SqlConnection(connectionString);
        await connection.OpenAsync();
        await using (var guard = connection.CreateCommand())
        {
            guard.CommandText = "SELECT DB_NAME()";
            if (!string.Equals((string?)await guard.ExecuteScalarAsync(), "CarePlusSystemDB_Test", StringComparison.Ordinal))
                throw new InvalidOperationException("The doctor search check requires the test database.");
        }
        var options = new DbContextOptionsBuilder<CarePlusDbContext>().UseSqlServer(connection).Options;
        await using var db = new CarePlusDbContext(options);
        var service = new AppointmentsService(db, null!, null!, null!);
        var doctors = await service.SearchDoctorsAsync(null, null, default);
        var missing = await service.SearchDoctorsAsync(null, "nonexistent-" + Guid.NewGuid(), default);
        if (missing.Count != 0 || doctors.Any(d => d.DoctorID <= 0))
            throw new Exception("Doctor search returned unexpected results.");

        var delayedOptions = new DbContextOptionsBuilder<CarePlusDbContext>()
            .UseSqlServer(connection).AddInterceptors(new DelayRead()).Options;
        await using var delayedDb = new CarePlusDbContext(delayedOptions);
        var delayedService = new AppointmentsService(delayedDb, null!, null!, null!);
        using var cancellation = new CancellationTokenSource(TimeSpan.FromMilliseconds(500));
        try
        {
            await delayedService.SearchDoctorsAsync(null, null, cancellation.Token);
            throw new Exception("The delayed doctor search should have been canceled.");
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested) { }
        catch (SqlException error) when (cancellation.IsCancellationRequested)
        {
            throw new Exception("Unclassified canceled SQL errors: " +
                string.Join(" | ", error.Errors.Cast<SqlError>().Select(e => $"{e.Number}: {e.Message}")), error);
        }
        Console.WriteLine($"PASS: read-only doctor searches against test database ({doctors.Count} available)");
    }

    private sealed class DelayRead : DbCommandInterceptor
    {
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            command.CommandText = "WAITFOR DELAY '00:00:05'; " + command.CommandText;
            return ValueTask.FromResult(result);
        }
    }
}
