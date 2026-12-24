using System.Net;
using System.Net.Mail;
using Microsoft.Extensions.Options;

namespace CarePlus.Mvc.Services;

public sealed class SmtpOptions
{
    public const string SectionName = "Smtp";
    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string Username { get; set; } = "";
    public string Password { get; set; } = "";
    public string FromName { get; set; } = "Nabda | نبضة";
    public string FromAddress { get; set; } = "";
    public bool IsConfigured => !string.IsNullOrWhiteSpace(Host) && Port is > 0 and <= 65535
        && !string.IsNullOrWhiteSpace(Username) && !string.IsNullOrWhiteSpace(Password)
        && !string.IsNullOrWhiteSpace(FromAddress);
}

public sealed class SmtpEmailSender(IOptions<SmtpOptions> options, ILogger<SmtpEmailSender> logger) : IEmailSender
{
    public async Task<bool> SendAsync(string recipient, string subject, string body, CancellationToken token = default)
    {
        var smtp = options.Value;
        if (!smtp.IsConfigured) return false;
        try
        {
            using var message = new MailMessage
            {
                From = new MailAddress(smtp.FromAddress, smtp.FromName),
                Subject = subject, Body = body, IsBodyHtml = false,
                SubjectEncoding = System.Text.Encoding.UTF8, BodyEncoding = System.Text.Encoding.UTF8
            };
            message.To.Add(new MailAddress(recipient));
            using var client = new SmtpClient(smtp.Host, smtp.Port)
            {
                EnableSsl = true, UseDefaultCredentials = false,
                Credentials = new NetworkCredential(smtp.Username, smtp.Password)
            };
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
            await client.SendMailAsync(message, timeout.Token);
            return true;
        }
        catch (Exception error) when (error is SmtpException or FormatException or ArgumentException or OperationCanceledException or InvalidOperationException)
        {
            // Do not log credentials, recipient addresses, reset links or SMTP response text.
            logger.LogError("Password recovery SMTP delivery failed ({FailureType}). Local delivery will be used.", error.GetType().Name);
            return false;
        }
    }
}
