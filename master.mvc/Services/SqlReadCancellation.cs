using Microsoft.Data.SqlClient;

namespace CarePlus.Mvc.Services;

internal static class SqlReadCancellation
{
    internal static bool IsCancellation(SqlException error) =>
        IsCancellation(error.Errors.Cast<SqlError>().Select(e => (e.Number, e.Message)));

    internal static bool IsCancellation(IEnumerable<(int Number, string Message)> errors)
    {
        var entries = errors.ToArray();
        return entries.Any(e => IsCancelledMessage(e.Message)) &&
            entries.All(e => e.Number == 0 && (IsCancelledMessage(e.Message) ||
                string.Equals(Normalize(e.Message),
                    "A severe error occurred on the current command. The results, if any, should be discarded.",
                    StringComparison.OrdinalIgnoreCase)));
    }

    private static bool IsCancelledMessage(string message) =>
        string.Equals(Normalize(message), "Operation cancelled by user.", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(Normalize(message), "Operation canceled by user.", StringComparison.OrdinalIgnoreCase);

    private static string Normalize(string message) =>
        string.Join(' ', message.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
}
