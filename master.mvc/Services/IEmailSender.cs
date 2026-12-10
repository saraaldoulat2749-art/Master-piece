namespace CarePlus.Mvc.Services;

public interface IEmailSender
{
    // False means delivery is unavailable; the recovery workflow can use local delivery.
    Task<bool> SendAsync(string recipient, string subject, string body, CancellationToken token = default);
}
