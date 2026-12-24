namespace CarePlus.Mvc.Models;

public sealed class ExternalLogin
{
    public string Provider { get; set; } = "";
    public string Subject { get; set; } = "";
    public int UserId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? EmailVerifiedAt { get; set; }
}
