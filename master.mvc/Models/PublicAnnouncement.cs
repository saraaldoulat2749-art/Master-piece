namespace CarePlus.Mvc.Models;

public sealed class PublicAnnouncement
{
    public int Id { get; set; }
    public Guid SubmissionId { get; set; }
    public int CreatedByUserId { get; set; }
    public string? TitleEn { get; set; }
    public string? BodyEn { get; set; }
    public string? TitleAr { get; set; }
    public string? BodyAr { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public DateTime? PublishedAt { get; set; }
}
