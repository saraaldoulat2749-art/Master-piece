using CarePlus.Mvc.Services;
namespace CarePlus.Mvc.Data;
// Compatibility facade for callers; verification is entirely managed C#.
public static class AccountPasswordVerifier
{
    public static Task<bool> VerifyAsync(string password, string hash, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        return Task.FromResult(new AccountPasswordService().Verify(password, hash));
    }
}
