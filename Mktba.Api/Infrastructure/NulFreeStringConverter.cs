using System.Text.Json;
using System.Text.Json.Serialization;

namespace Mktba.Api.Infrastructure;

/// <summary>
/// Reads the strings of request bodies without U+0000. PostgreSQL cannot store that character in text,
/// and no text needs it, so a pasted or malicious one is dropped here instead of failing the save with a 500.
/// </summary>
public sealed class NulFreeStringConverter : JsonConverter<string>
{
    public override string? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
        reader.TokenType == JsonTokenType.String
            ? reader.GetString()!.Replace("\0", string.Empty)
            : throw new JsonException("A string is expected.");

    public override void Write(Utf8JsonWriter writer, string value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value);
}
