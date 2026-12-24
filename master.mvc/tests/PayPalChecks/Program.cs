await PayPalChecks.Run();
var connection = new Microsoft.Data.SqlClient.SqlConnection("Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True");
await connection.OpenAsync();
await using (var command = connection.CreateCommand())
{
    command.CommandText = "SELECT DB_NAME(), COUNT(*) FROM dbo.Payment";
    await using var reader = await command.ExecuteReaderAsync();
    if (!await reader.ReadAsync() || reader.GetString(0) != "CarePlusSystemDB_Test") throw new Exception("Payment test database guard failed");
    Console.WriteLine($"PASS: isolated test database payment table ({reader.GetInt32(1)} rows; no writes)");
}
