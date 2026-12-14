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

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        Converters = { new JsonStringEnumConverter(), new UlongAsStringConverter() }
    };

    [JSImport("reportProgress", "workerBridge")]
    internal static partial void ReportProgress(string fileName, double pct);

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
            if (rounded != lastReported && (rounded % 2 == 0 || rounded >= 100))
            {
                lastReported = rounded;
                try { ReportProgress(fileName, rounded); } catch { }
            }
        });

        await using var ms = new MemoryStream(demBytes, writable: false);
        var bundle = await Analyzer.ParseStreamAsync(
            ms,
            fileName,
            fileName,
            playedAtUtc,
            sid,
            progress,
            CancellationToken.None,
            decodeVoiceInMemory: true,
            decodeVoiceAudio: decodeVoiceAudio);

        // Compact replay rounds for browser WASM/IndexedDB: 8Hz keyframes (smoothly interpolated at 60fps in canvas)
        var compactRounds = new List<ReplayRoundData>(bundle.ReplayRounds.Count);
        foreach (var r in bundle.ReplayRounds)
        {
            var compacted = new List<ReplayFrame>(r.Frames.Count / 4 + 2);
            for (int i = 0; i < r.Frames.Count; i++)
            {
                if (i == 0 || i == r.Frames.Count - 1 || i % 4 == 0)
                {
                    var f = r.Frames[i];
                    var pls = new List<ReplayPlayerState>(f.Players.Count);
                    foreach (var p in f.Players)
                    {
                        pls.Add(p with
                        {
                            PosX = MathF.Round(p.PosX, 1),
                            PosY = MathF.Round(p.PosY, 1),
                            Yaw = MathF.Round(p.Yaw, 1)
                        });
                    }
                    compacted.Add(new ReplayFrame(f.Tick, pls));
                }
            }
            compactRounds.Add(r with { FrameIntervalTicks = 8, Frames = compacted });
        }

        var compactBundle = bundle with { ReplayRounds = compactRounds };
        return JsonSerializer.Serialize(compactBundle, JsonOpts);
    }

    [JSExport]
    public static string GenerateSampleMatches()
    {
        var bundles = SampleDataGenerator.GenerateSampleMatches();
        return JsonSerializer.Serialize(bundles, JsonOpts);
    }

    [JSExport]
    public static string GetMaps() => JsonSerializer.Serialize(Maps.GetAllMaps(), JsonOpts);

    [JSExport]
    public static string GetGlossary() => JsonSerializer.Serialize(StatGlossary.AllStats, JsonOpts);
}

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
