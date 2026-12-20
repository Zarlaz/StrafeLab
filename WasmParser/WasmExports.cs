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

    [JSImport("readDemoChunk", "workerBridge")]
    internal static partial byte[] ReadDemoChunk(int offset, int length);

    /// <summary>
    /// Low-memory streaming entry point: keeps the full 150-400MB .dem buffer in JS
    /// outside 32-bit WASM linear memory and streams 1MB chunks on demand, returning
    /// compact UTF-8 JSON bytes (~5-7x smaller replay payload).
    /// </summary>
    [JSExport]
    public static async Task<string> ParseDemoChunkedAsync(
        int totalLength,
        string fileName,
        double lastModifiedMs,
        string preferredSteamId,
        bool decodeVoiceAudio)
    {
        await using var stream = new JsChunkedStream(totalLength);
        return await ParseInternalToCompactJsonAsync(
            stream,
            fileName,
            lastModifiedMs,
            preferredSteamId,
            decodeVoiceAudio);
    }

    [JSExport]
    public static async Task<string> ParseDemoAsync(
        byte[] demBytes,
        string fileName,
        double lastModifiedMs,
        string preferredSteamId,
        bool decodeVoiceAudio)
    {
        string json;
        await using (var ms = new MemoryStream(demBytes, writable: false))
        {
            json = await ParseInternalToCompactJsonAsync(
                ms,
                fileName,
                lastModifiedMs,
                preferredSteamId,
                decodeVoiceAudio);
        }

        demBytes = Array.Empty<byte>();
        GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: false);
        return json;
    }

    private static async Task<string> ParseInternalToCompactJsonAsync(
        Stream demoStream,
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

        var bundle = await Analyzer.ParseStreamAsync(
            demoStream,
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

        var compact = CompactMatchBundle.From(bundle);
        var json = JsonSerializer.Serialize(compact, JsonCtx.CompactMatchBundle);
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

/// <summary>
/// Seekable read-only Stream that pulls 1MB chunks from JS on demand so a 300MB+ .dem file
/// never needs to be allocated contiguously inside 32-bit WASM linear memory.
/// </summary>
[SupportedOSPlatform("browser")]
sealed class JsChunkedStream(int totalLength) : Stream
{
    private const int ChunkSize = 1024 * 1024; // 1 MB
    private readonly long _length = Math.Max(0, totalLength);
    private long _position;
    private long _chunkStart = -1;
    private byte[] _chunkData = Array.Empty<byte>();

    public override bool CanRead => true;
    public override bool CanSeek => true;
    public override bool CanWrite => false;
    public override long Length => _length;

    public override long Position
    {
        get => _position;
        set => _position = Math.Clamp(value, 0, _length);
    }

    public override int Read(byte[] buffer, int offset, int count)
    {
        if (_position >= _length || count <= 0) return 0;
        int totalRead = 0;
        while (totalRead < count && _position < _length)
        {
            if (_chunkStart < 0 || _position < _chunkStart || _position >= _chunkStart + _chunkData.Length)
            {
                int fetchLen = (int)Math.Min(ChunkSize, _length - _position);
                _chunkData = DemoWasmBridge.ReadDemoChunk((int)_position, fetchLen);
                _chunkStart = _position;
                if (_chunkData.Length == 0) break;
            }

            int idxInChunk = (int)(_position - _chunkStart);
            int available = _chunkData.Length - idxInChunk;
            int toCopy = Math.Min(count - totalRead, available);
            Buffer.BlockCopy(_chunkData, idxInChunk, buffer, offset + totalRead, toCopy);
            _position += toCopy;
            totalRead += toCopy;
        }
        return totalRead;
    }

    public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default)
    {
        if (buffer.Length == 0 || _position >= _length) return ValueTask.FromResult(0);
        var tmp = new byte[Math.Min(buffer.Length, 131072)];
        int read = Read(tmp, 0, tmp.Length);
        tmp.AsSpan(0, read).CopyTo(buffer.Span);
        return ValueTask.FromResult(read);
    }

    public override long Seek(long offset, SeekOrigin origin)
    {
        long target = origin switch
        {
            SeekOrigin.Begin => offset,
            SeekOrigin.Current => _position + offset,
            SeekOrigin.End => _length + offset,
            _ => _position
        };
        _position = Math.Clamp(target, 0, _length);
        return _position;
    }

    public override void Flush() { }
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
}

/// <summary>
/// Compact JSON wire format for replay rounds: replaces ~220-byte verbose ReplayPlayerState objects
/// with per-round player/weapon lookup tables + flat 10-element numeric tuples (~38 bytes/player).
/// </summary>
public sealed record CompactReplayFrame(int Tick, List<double[]> P);

public sealed record CompactReplayRound(
    int Round,
    int StartTick,
    int EndTick,
    List<string> SteamIds,
    List<string> Names,
    List<string> Weapons,
    List<CompactReplayFrame> CompactFrames);

public sealed record CompactMatchBundle
{
    public required MatchRecord Match { get; init; }
    public required List<ShotEvent> Shots { get; init; }
    public required List<FlickEvent> Flicks { get; init; }
    public required List<DuelEvent> Duels { get; init; }
    public required List<ParsedPlayerInfo> Players { get; init; }
    public List<CompactReplayRound> ReplayRounds { get; init; } = new();
    public List<MatchTimelineEvent> TimelineEvents { get; init; } = new();
    public List<ReplayUtilityEvent> ReplayUtilities { get; init; } = new();
    public List<ReplayBlindEvent> ReplayBlinds { get; init; } = new();
    public List<MatchChatMessage> ChatMessages { get; init; } = new();
    public List<MatchVoiceSegment> VoiceSegments { get; init; } = new();
    public List<PlayerRoundHabit> RoundHabits { get; init; } = new();
    public List<RoundEconomyInfo> RoundEconomies { get; init; } = new();
    public List<PlayerRoundEconomy> PlayerRoundEconomies { get; init; } = new();
    public List<MatchPauseSegment> PauseSegments { get; init; } = new();

    public static CompactMatchBundle From(ParsedMatchBundle b)
    {
        var compactRounds = new List<CompactReplayRound>(b.ReplayRounds.Count);
        foreach (var rr in b.ReplayRounds)
        {
            var steamIds = new List<string>(12);
            var names = new List<string>(12);
            var playerIdx = new Dictionary<ulong, int>(16);
            var weapons = new List<string>(16) { string.Empty };
            var weaponIdx = new Dictionary<string, int>(32, StringComparer.Ordinal) { [string.Empty] = 0 };

            var cFrames = new List<CompactReplayFrame>(rr.Frames.Count);
            foreach (var f in rr.Frames)
            {
                var pList = new List<double[]>(f.Players.Count);
                foreach (var p in f.Players)
                {
                    if (!playerIdx.TryGetValue(p.SteamId, out int pIdx))
                    {
                        pIdx = steamIds.Count;
                        playerIdx[p.SteamId] = pIdx;
                        steamIds.Add(p.SteamId.ToString());
                        names.Add(p.Name ?? string.Empty);
                    }
                    var w = p.ActiveWeapon ?? string.Empty;
                    if (!weaponIdx.TryGetValue(w, out int wIdx))
                    {
                        wIdx = weapons.Count;
                        weaponIdx[w] = wIdx;
                        weapons.Add(w);
                    }
                    int flags = (p.IsAlive ? 1 : 0) | (p.IsFiring ? 2 : 0);
                    pList.Add(new double[]
                    {
                        pIdx,
                        p.Side,
                        p.PosX,
                        p.PosY,
                        p.PosZ,
                        p.Yaw,
                        p.Health,
                        flags,
                        wIdx,
                        p.UtilityMask
                    });
                }
                cFrames.Add(new CompactReplayFrame(f.Tick, pList));
            }

            compactRounds.Add(new CompactReplayRound(
                rr.Round,
                rr.StartTick,
                rr.EndTick,
                steamIds,
                names,
                weapons,
                cFrames));
        }

        return new CompactMatchBundle
        {
            Match = b.Match,
            Shots = b.Shots,
            Flicks = b.Flicks,
            Duels = b.Duels,
            Players = b.Players,
            ReplayRounds = compactRounds,
            TimelineEvents = b.TimelineEvents,
            ReplayUtilities = b.ReplayUtilities,
            ReplayBlinds = b.ReplayBlinds,
            ChatMessages = b.ChatMessages,
            VoiceSegments = b.VoiceSegments,
            RoundHabits = b.RoundHabits,
            RoundEconomies = b.RoundEconomies,
            PlayerRoundEconomies = b.PlayerRoundEconomies,
            PauseSegments = b.PauseSegments
        };
    }
}

[JsonSerializable(typeof(ParsedMatchBundle))]
[JsonSerializable(typeof(CompactMatchBundle))]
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
