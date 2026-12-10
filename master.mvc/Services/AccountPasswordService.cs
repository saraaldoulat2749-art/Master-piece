using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;

namespace CarePlus.Mvc.Services;

public sealed class AccountPasswordService
{
    private readonly PasswordHasher<object> hasher = new();
    private static readonly object Subject = new();
    public string Hash(string password) => hasher.HashPassword(Subject, password);

    public bool Verify(string password, string hash)
    {
        if (password.Length is < 8 or > 128 || hash.Length > 500) return false;
        try
        {
            if (!hash.StartsWith("scrypt$", StringComparison.Ordinal))
                return hasher.VerifyHashedPassword(Subject, hash, password) != PasswordVerificationResult.Failed;
            var parts = hash.Split('$');
            // Only accept the existing, bounded Python hashlib.scrypt format.
            if (parts.Length != 6 || parts[1] != "16384" || parts[2] != "8" || parts[3] != "1"
                || parts[4].Length != 32 || parts[5].Length != 128) return false;
            var expected = Convert.FromHexString(parts[5]);
            var actual = Scrypt(Encoding.UTF8.GetBytes(password), Convert.FromHexString(parts[4]));
            try { return CryptographicOperations.FixedTimeEquals(expected, actual); }
            finally { CryptographicOperations.ZeroMemory(actual); }
        }
        catch (Exception error) when (error is FormatException or ArgumentException or CryptographicException)
        { return false; }
    }

    private static byte[] Scrypt(byte[] password, byte[] salt)
    {
        const int n = 16384, words = 256; // r=8, p=1, block size=128*r bytes
        var block = Rfc2898DeriveBytes.Pbkdf2(password, salt, 1, HashAlgorithmName.SHA256, words * 4);
        var x = new uint[words]; var scratch = new uint[words]; var memory = new uint[n * words];
        try
        {
            for (var i = 0; i < words; i++) x[i] = BinaryPrimitives.ReadUInt32LittleEndian(block.AsSpan(i * 4));
            for (var i = 0; i < n; i++) { x.CopyTo(memory, i * words); BlockMix(x, scratch); }
            for (var i = 0; i < n; i++)
            {
                var offset = (int)(x[words - 16] & (n - 1)) * words;
                for (var k = 0; k < words; k++) x[k] ^= memory[offset + k];
                BlockMix(x, scratch);
            }
            for (var i = 0; i < words; i++) BinaryPrimitives.WriteUInt32LittleEndian(block.AsSpan(i * 4), x[i]);
            return Rfc2898DeriveBytes.Pbkdf2(password, block, 1, HashAlgorithmName.SHA256, 64);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(password); CryptographicOperations.ZeroMemory(block);
            Array.Clear(x); Array.Clear(scratch); Array.Clear(memory);
        }
    }

    private static void BlockMix(uint[] block, uint[] output)
    {
        Span<uint> x = stackalloc uint[16]; block.AsSpan(240, 16).CopyTo(x);
        for (var i = 0; i < 16; i++)
        {
            for (var j = 0; j < 16; j++) x[j] ^= block[i * 16 + j];
            Salsa(x); x.CopyTo(output.AsSpan((i / 2 + (i % 2) * 8) * 16, 16));
        }
        output.CopyTo(block, 0);
    }

    private static uint Rotate(uint x, int n) => (x << n) | (x >> (32 - n));
    private static void Salsa(Span<uint> block)
    {
        Span<uint> x = stackalloc uint[16]; block.CopyTo(x);
        unchecked
        {
            for (var i = 0; i < 8; i += 2)
            {
                x[4]^=Rotate(x[0]+x[12],7); x[8]^=Rotate(x[4]+x[0],9); x[12]^=Rotate(x[8]+x[4],13); x[0]^=Rotate(x[12]+x[8],18);
                x[9]^=Rotate(x[5]+x[1],7); x[13]^=Rotate(x[9]+x[5],9); x[1]^=Rotate(x[13]+x[9],13); x[5]^=Rotate(x[1]+x[13],18);
                x[14]^=Rotate(x[10]+x[6],7); x[2]^=Rotate(x[14]+x[10],9); x[6]^=Rotate(x[2]+x[14],13); x[10]^=Rotate(x[6]+x[2],18);
                x[3]^=Rotate(x[15]+x[11],7); x[7]^=Rotate(x[3]+x[15],9); x[11]^=Rotate(x[7]+x[3],13); x[15]^=Rotate(x[11]+x[7],18);
                x[1]^=Rotate(x[0]+x[3],7); x[2]^=Rotate(x[1]+x[0],9); x[3]^=Rotate(x[2]+x[1],13); x[0]^=Rotate(x[3]+x[2],18);
                x[6]^=Rotate(x[5]+x[4],7); x[7]^=Rotate(x[6]+x[5],9); x[4]^=Rotate(x[7]+x[6],13); x[5]^=Rotate(x[4]+x[7],18);
                x[11]^=Rotate(x[10]+x[9],7); x[8]^=Rotate(x[11]+x[10],9); x[9]^=Rotate(x[8]+x[11],13); x[10]^=Rotate(x[9]+x[8],18);
                x[12]^=Rotate(x[15]+x[14],7); x[13]^=Rotate(x[12]+x[15],9); x[14]^=Rotate(x[13]+x[12],13); x[15]^=Rotate(x[14]+x[13],18);
            }
            for (var i = 0; i < 16; i++) block[i] += x[i];
        }
    }
}
