namespace CarePlus.Mvc.Models;

public sealed class ContactMessage
{
    public int Id { get; set; }
    public Guid SubmissionId { get; set; }
    public int? UserId { get; set; }
    public string SenderName { get; set; } = "";
    public string SenderEmail { get; set; } = "";
    public string Subject { get; set; } = "";
    public string Body { get; set; } = "";
    public string Type { get; set; } = "Inquiry";
    public DateTime CreatedAt { get; set; }
    public bool IsRead { get; set; }
    public bool ConsentToPublish { get; set; }
    public string? PublicExcerpt { get; set; }
    public DateTime? PublishedAt { get; set; }
    public ICollection<ContactReply> Replies { get; set; } = new List<ContactReply>();
}

public sealed class ContactReply
{
    public int Id { get; set; }
    public Guid SubmissionId { get; set; }
    public int ContactMessageId { get; set; }
    public int AdminUserId { get; set; }
    public string Body { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public string DeliveryStatus { get; set; } = "";
    public DateTime? LastAttemptAt { get; set; }
}
