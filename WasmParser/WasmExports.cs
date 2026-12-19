using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Text.Json;
using System.Text.Json.Serialization;
using cs2Analyzer.Models;
using cs2Analyzer.Parsing;
using cs2Analyzer.Services;

namespace cs2Analyzer.Wasm;

[SupportedOSPlatform("browser")]
public static partial class DemoWasmBridge
{
    private static readonly CsDemoAnalyzer Analyzer = new();
    private static readonly MapRegistryService Maps = new();

    private static readonly WasmJsonContext JsonCtx = new(new JsonSerializerOptions
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        Converters = { new JsonStringEnumConverter(), new UlongAsStringConverter() }
    });

    [JSImport("reportProgress", "workerBridge")]
    internal static partial void ReportProgress(string fileName, double pct);

    [JSImport("yieldToBrowser", "workerBridge")]
    internal static partial Task YieldToBrowserAsync();

    [JSExport]
    public static async Task<string> ParseDemoAsync(
        byte[] demBytes,
        string fileName,
        double lastModifiedMs,
        string preferredSteamId,
        bool decodeVoiceAudio)
    {
        ulong? sid = ulong.TryParse(preferredSteamId, out var parsed) && parsed > 0 ? parsed : null;
        var playedAtUtc = lastModifiedMs > 0
            ? DateTimeOffset.FromUnixTimeMilliseconds((long)lastModifiedMs).UtcDateTime
            : DateTime.UtcNow;

        int lastReported = -1;
        var progress = new DirectProgress<double>(pct =>
        {
            int rounded = (int)Math.Floor(pct);
            if (rounded != lastReported && (rounded % 4 == 0 || rounded >= 100))
            {
                lastReported = rounded;
                try { ReportProgress(fileName, rounded); } catch { }
            }
        });

        string json;
        await using (var ms = new MemoryStream(demBytes, writable: false))
        {
            var bundle = await Analyzer.ParseStreamAsync(
                ms,
                fileName,
                fileName,
                playedAtUtc,
                sid,
                progress,
                CancellationToken.None,
                decodeVoiceInMemory: true,
                decodeVoiceAudio: decodeVoiceAudio,
                yieldCallback: static () =>
                {
                    try { return YieldToBrowserAsync(); }
                    catch { return Task.CompletedTask; }
                });

            json = JsonSerializer.Serialize(bundle, JsonCtx.ParsedMatchBundle);
        }

        // Release Large Object Heap buffers promptly (especially important for main-thread fallback)
        demBytes = Array.Empty<byte>();
        GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: false);
        return json;
    }

    [JSExport]
    public static string GenerateSampleMatches()
    {
        var bundles = SampleDataGenerator.GenerateSampleMatches();
        return JsonSerializer.Serialize(bundles, JsonCtx.ListParsedMatchBundle);
    }

    [JSExport]
    public static string GetMaps() => JsonSerializer.Serialize(Maps.GetAllMaps(), JsonCtx.IReadOnlyListMapMetadata);

    [JSExport]
    public static string GetGlossary() => JsonSerializer.Serialize(StatGlossary.AllStats, JsonCtx.IReadOnlyListStatDefinition);
}

[JsonSerializable(typeof(ParsedMatchBundle))]
[JsonSerializable(typeof(List<ParsedMatchBundle>))]
[JsonSerializable(typeof(IReadOnlyList<MapMetadata>))]
[JsonSerializable(typeof(IReadOnlyList<StatDefinition>))]
internal partial class WasmJsonContext : JsonSerializerContext;

sealed class DirectProgress<T>(Action<T> handler) : IProgress<T>
{
    public void Report(T value) => handler(value);
}

sealed class UlongAsStringConverter : JsonConverter<ulong>
{
    public override ulong Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.String && ulong.TryParse(reader.GetString(), out var s))
            return s;
        if (reader.TokenType == JsonTokenType.Number && reader.TryGetUInt64(out var n))
            return n;
        return 0;
    }

    public override void Write(Utf8JsonWriter writer, ulong value, JsonSerializerOptions options)
        => writer.WriteStringValue(value.ToString());
}
