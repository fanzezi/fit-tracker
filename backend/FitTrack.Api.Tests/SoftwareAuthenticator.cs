using System.Formats.Cbor;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace FitTrack.Api.Tests;

/// <summary>
/// A pretend passkey device for tests: makes the same answers a browser would send after
/// navigator.credentials.create() / get(), signed with a real P-256 key.
/// </summary>
public sealed class SoftwareAuthenticator : IDisposable
{
    public const string RpId = "localhost";
    public const string Origin = "http://localhost:4200";

    private readonly ECDsa _key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
    private uint _counter;

    public byte[] CredentialId { get; } = RandomNumberGenerator.GetBytes(16);

    /// <summary>The user handle the server gave at creation; sent back at sign-in.</summary>
    public byte[] UserHandle { get; private set; } = [];

    /// <summary>Answer to the server's creation options: { id, rawId, type, response }.</summary>
    public JsonObject Create(JsonElement options, string origin = Origin)
    {
        UserHandle = FromBase64Url(options.GetProperty("user").GetProperty("id").GetString()!);
        var clientData = ClientData("webauthn.create", options.GetProperty("challenge").GetString()!, origin);

        var authData = AuthData(attested: true);
        var cbor = new CborWriter(CborConformanceMode.Ctap2Canonical);
        cbor.WriteStartMap(3);
        cbor.WriteTextString("fmt");
        cbor.WriteTextString("none");
        cbor.WriteTextString("attStmt");
        cbor.WriteStartMap(0);
        cbor.WriteEndMap();
        cbor.WriteTextString("authData");
        cbor.WriteByteString(authData);
        cbor.WriteEndMap();

        return Credential(new JsonObject
        {
            ["clientDataJSON"] = ToBase64Url(clientData),
            ["attestationObject"] = ToBase64Url(cbor.Encode()),
            ["transports"] = new JsonArray("internal"),
        });
    }

    /// <summary>Answer to the server's sign-in options, signed with this device's key.</summary>
    public JsonObject Get(JsonElement options, ECDsa? signWith = null)
    {
        var clientData = ClientData("webauthn.get", options.GetProperty("challenge").GetString()!, Origin);
        var authData = AuthData(attested: false);
        var signed = authData.Concat(SHA256.HashData(clientData)).ToArray();
        var signature = (signWith ?? _key).SignData(signed, HashAlgorithmName.SHA256, DSASignatureFormat.Rfc3279DerSequence);

        return Credential(new JsonObject
        {
            ["clientDataJSON"] = ToBase64Url(clientData),
            ["authenticatorData"] = ToBase64Url(authData),
            ["signature"] = ToBase64Url(signature),
            ["userHandle"] = ToBase64Url(UserHandle),
        });
    }

    private JsonObject Credential(JsonObject response) => new()
    {
        ["id"] = ToBase64Url(CredentialId),
        ["rawId"] = ToBase64Url(CredentialId),
        ["type"] = "public-key",
        ["response"] = response,
        ["clientExtensionResults"] = new JsonObject(),
    };

    private static byte[] ClientData(string type, string challenge, string origin) =>
        Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new { type, challenge, origin, crossOrigin = false }));

    private byte[] AuthData(bool attested)
    {
        var data = new List<byte>(SHA256.HashData(Encoding.UTF8.GetBytes(RpId)));
        // User present (0x01) + user verified (0x04), plus attested credential data (0x40) at creation.
        data.Add((byte)(0x01 | 0x04 | (attested ? 0x40 : 0)));
        _counter++;
        data.AddRange(BigEndian(_counter, 4));

        if (attested)
        {
            data.AddRange(new byte[16]); // AAGUID: unknown device
            data.AddRange(BigEndian((uint)CredentialId.Length, 2));
            data.AddRange(CredentialId);
            data.AddRange(CosePublicKey());
        }

        return data.ToArray();
    }

    private byte[] CosePublicKey()
    {
        var p = _key.ExportParameters(includePrivateParameters: false);
        var cbor = new CborWriter(CborConformanceMode.Ctap2Canonical);
        cbor.WriteStartMap(5);
        cbor.WriteInt32(1); cbor.WriteInt32(2);   // kty: EC2
        cbor.WriteInt32(3); cbor.WriteInt32(-7);  // alg: ES256
        cbor.WriteInt32(-1); cbor.WriteInt32(1);  // crv: P-256
        cbor.WriteInt32(-2); cbor.WriteByteString(p.Q.X!);
        cbor.WriteInt32(-3); cbor.WriteByteString(p.Q.Y!);
        cbor.WriteEndMap();
        return cbor.Encode();
    }

    private static byte[] BigEndian(uint value, int bytes) =>
        Enumerable.Range(0, bytes).Select(i => (byte)(value >> (8 * (bytes - 1 - i)))).ToArray();

    public static string ToBase64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static byte[] FromBase64Url(string value)
    {
        var s = value.Replace('-', '+').Replace('_', '/');
        return Convert.FromBase64String(s.PadRight(s.Length + (4 - s.Length % 4) % 4, '='));
    }

    public void Dispose() => _key.Dispose();
}
