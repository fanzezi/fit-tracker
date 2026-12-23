namespace FitTrack.Api.Data;

/// <summary>
/// A WebAuthn credential (passkey). The private key stays on the person's device or in their
/// password manager; we only keep the public key to check signatures.
/// </summary>
public class Passkey
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid UserId { get; set; }

    /// <summary>The credential id the authenticator chose. Unique across all users.</summary>
    public required byte[] CredentialId { get; set; }

    /// <summary>COSE-encoded public key.</summary>
    public required byte[] PublicKey { get; set; }

    /// <summary>Signature counter; many synced passkeys always report 0.</summary>
    public uint SignCount { get; set; }

    /// <summary>Hints such as "internal" or "hybrid", passed back to the browser at sign-in.</summary>
    public string[] Transports { get; set; } = [];

    /// <summary>A name the person can recognise, such as "Windows · Chrome".</summary>
    public required string Name { get; set; }

    /// <summary>True when the passkey is synced (for example iCloud Keychain or Google Password Manager).</summary>
    public bool IsBackedUp { get; set; }

    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? LastUsedAt { get; set; }
}
