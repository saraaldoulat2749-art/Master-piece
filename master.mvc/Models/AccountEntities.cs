namespace CarePlus.Mvc.Data.Entities;

// Existing tables previously maintained by user_cycle.py. No automatic DDL is run.
public sealed class UserState
{
    public int UserId { get; set; }
    public string StateKey { get; set; } = "";
    public string StateValue { get; set; } = "";
}

public sealed class UserProfile
{
    public int UserId { get; set; }
    public string Details { get; set; } = "{}";
}

public sealed class PasswordReset
{
    public string TokenHash { get; set; } = "";
    public int UserId { get; set; }
    public long ExpiresAt { get; set; }
}
