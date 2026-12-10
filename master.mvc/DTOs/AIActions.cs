using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace CarePlus.Mvc.DTOs;

public sealed record AIActionRequest([Required] string Action, JsonElement Parameters, bool Confirmed = false, string? ConfirmationToken = null);
public sealed record AIActionResult(string Action, bool Success, string Message, object? Data = null, bool RequiresConfirmation = false, string? ConfirmationToken = null);
