[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
try {
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $connection = New-Object System.Data.SqlClient.SqlConnection $request.connection
    $connection.Open()
    $command = $connection.CreateCommand()
    $command.CommandText = $request.query
    foreach ($property in $request.parameters.PSObject.Properties) {
        $value = $property.Value
        if ($null -eq $value) { $value = [DBNull]::Value }
        [void]$command.Parameters.AddWithValue('@' + $property.Name, $value)
    }
    $reader = $command.ExecuteReader()
    $rows = [System.Collections.Generic.List[object]]::new()
    do {
        while ($reader.Read()) {
            $row = @{}
            for ($i = 0; $i -lt $reader.FieldCount; $i++) {
                $value = $reader.GetValue($i)
                if ($value -is [DBNull]) { $value = $null }
                $row[$reader.GetName($i)] = $value
            }
            $rows.Add($row)
        }
    } while ($reader.NextResult())
    $reader.Close()
    [Console]::Out.Write((ConvertTo-Json -InputObject @($rows.ToArray()) -Depth 8 -Compress))
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    if ($connection) { $connection.Dispose() }
}
