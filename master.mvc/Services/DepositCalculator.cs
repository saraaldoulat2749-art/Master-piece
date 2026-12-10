namespace CarePlus.Mvc.Services;

public sealed class DepositCalculator
{
    public (decimal Deposit, decimal Remaining) Calculate(decimal total, decimal percent)
    {
        var full = decimal.Round(Math.Max(0m, total), 2, MidpointRounding.AwayFromZero);
        var rate = Math.Clamp(percent, 0m, 100m);
        var deposit = decimal.Round(full * rate / 100m, 2, MidpointRounding.AwayFromZero);
        return (deposit, full - deposit);
    }
}
