using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Channels;
using cs2Analyzer.Data;
using cs2Analyzer.Models;
using cs2Analyzer.Parsing;
using cs2Analyzer.Services;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 1024L * 1024 * 1024);
builder.Services.Configure<FormOptions>(o => o.MultipartBodyLengthLimit = 1024L * 1024 * 1024);

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
    o.SerializerOptions.Converters.Add(new UlongAsStringConverter());
});

builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));

var db = new AppDatabase();
var repo = new AnalyticsRepository(db);
var maps = new MapRegistryService();
var analyzer = new CsDemoAnalyzer();
var watcher = new DemoWatcherService(repo, analyzer);
var sseHub = new SseHub();

watcher.ProgressChanged += update =>
    sseHub.Publish("parse-progress", new
    {
        fileName = update.FileName,
        stage = update.Status,
        progressPct = Math.Round(update.ProgressPercent, 1),
        isActive = update.IsBusy
    });

watcher.MatchParsed += match =>
    sseHub.Publish("match-parsed", new
    {
        matchId = match.Id,
        mapName = match.MapDisplayName,
        score = $"{match.ScoreCt}-{match.ScoreT}",
        fileName = match.FileName
    });

var initialWatchFolder = repo.GetSetting("WatchFolder");
if (!string.IsNullOrWhiteSpace(initialWatchFolder) && Directory.Exists(initialWatchFolder))
{
    watcher.ConfigureFolders(new[] { initialWatchFolder }, scanExisting: false);
}

builder.Services.AddSingleton(db);
builder.Services.AddSingleton(repo);
builder.Services.AddSingleton(maps);
builder.Services.AddSingleton(analyzer);
builder.Services.AddSingleton(watcher);
builder.Services.AddSingleton(sseHub);

var app = builder.Build();
app.UseCors();

// Serve official CS2 radar PNGs from ../Assets/Maps -> /maps/*
string mapsDir = Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "..", "Assets", "Maps"));
if (Directory.Exists(mapsDir))
{
    app.UseStaticFiles(new StaticFileOptions
    {
        FileProvider = new PhysicalFileProvider(mapsDir),
        RequestPath = "/maps"
    });
}

// Serve built React production bundle from ../Web/dist if present
string webDist = Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "..", "Web", "dist"));
if (Directory.Exists(webDist))
{
    var distProvider = new PhysicalFileProvider(webDist);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = distProvider });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = distProvider });
}

static ulong? ParseSteamId(string? raw) =>
    ulong.TryParse(raw, out var v) && v > 0 ? v : null;

static TimeframeFilter ParseTimeframe(string? raw) => raw?.ToLowerInvariant() switch
{
    "last5" => TimeframeFilter.Last5Matches,
    "last10" => TimeframeFilter.Last10Matches,
    "last7days" => TimeframeFilter.Last7Days,
    "last30days" => TimeframeFilter.Last30Days,
    _ => TimeframeFilter.All
};

// ==================== HEALTH, MAPS & GLOSSARY ====================

app.MapGet("/api/health", () => Results.Ok(new { status = "ok", dbPath = db.DatabasePath }));
app.MapGet("/api/maps", (MapRegistryService m) => Results.Ok(m.GetAllMaps()));
app.MapGet("/api/glossary", () => Results.Ok(StatGlossary.AllStats));

// ==================== SETTINGS ====================

app.MapGet("/api/settings", (AnalyticsRepository r) => Results.Ok(new
{
    steamId = r.GetSetting("PrimarySteamId") ?? "",
    watchFolder = r.GetSetting("WatchFolder") ?? "",
    customRadarFolder = r.GetSetting("CustomRadarFolder") ?? ""
}));

app.MapPost("/api/settings", (SettingsDto dto, AnalyticsRepository r, DemoWatcherService w) =>
{
    if (dto.SteamId is not null) r.SetSetting("PrimarySteamId", dto.SteamId.Trim());
    if (dto.WatchFolder is not null)
    {
        var folder = dto.WatchFolder.Trim();
        r.SetSetting("WatchFolder", folder);
        w.ConfigureFolders(string.IsNullOrWhiteSpace(folder) ? Array.Empty<string>() : new[] { folder }, scanExisting: false);
    }
    if (dto.CustomRadarFolder is not null) r.SetSetting("CustomRadarFolder", dto.CustomRadarFolder.Trim());
    return Results.Ok(new
    {
        saved = true,
        isWatching = w.IsWatching,
        watchedFolders = w.WatchedFolders
    });
});

// ==================== WATCHER & LIVE SSE STREAM ====================

app.MapGet("/api/watch/status", (DemoWatcherService w, AnalyticsRepository r) => Results.Ok(new
{
    isWatching = w.IsWatching,
    watchedFolders = w.WatchedFolders,
    configuredFolder = r.GetSetting("WatchFolder") ?? "",
    detectedDefaultFolder = DemoWatcherService.DetectDefaultCs2ReplaysFolder() ?? ""
}));

app.MapPost("/api/watch/scan", (DemoWatcherService w, AnalyticsRepository r) =>
{
    var folder = r.GetSetting("WatchFolder")?.Trim() ?? "";
    if (string.IsNullOrWhiteSpace(folder) || !Directory.Exists(folder))
        return Results.BadRequest(new { error = "Watch folder does not exist or is not configured." });

    w.ConfigureFolders(new[] { folder }, scanExisting: true);
    int demCount = Directory.EnumerateFiles(folder, "*.dem").Count();
    return Results.Ok(new { scanning = true, folder, demFilesFound = demCount });
});

app.MapGet("/api/events/stream", async (HttpContext ctx, SseHub hub, CancellationToken ct) =>
{
    ctx.Response.Headers.ContentType = "text/event-stream";
    ctx.Response.Headers.CacheControl = "no-cache";
    ctx.Response.Headers.Connection = "keep-alive";

    var (subId, reader) = hub.Subscribe();
    try
    {
        await ctx.Response.WriteAsync("event: connected\ndata: {\"ok\":true}\n\n", ct);
        await ctx.Response.Body.FlushAsync(ct);

        await foreach (var payload in reader.ReadAllAsync(ct))
        {
            await ctx.Response.WriteAsync(payload, ct);
            await ctx.Response.Body.FlushAsync(ct);
        }
    }
    catch (OperationCanceledException)
    {
        // Client disconnected
    }
    finally
    {
        hub.Unsubscribe(subId);
    }
});

// ==================== OVERVIEW, MATCHES & DATA MANAGEMENT ====================

app.MapGet("/api/matches", (int? limit, AnalyticsRepository r) =>
    Results.Ok(r.GetMatches(limit ?? 100)));

app.MapDelete("/api/matches/{id:long}", (long id, AnalyticsRepository r) =>
{
    r.DeleteMatch(id);
    return Results.Ok(new { deleted = true });
});

app.MapPut("/api/matches/{id:long}/note", (long id, NoteDto dto, AnalyticsRepository r) =>
{
    r.UpdateMatchNote(id, dto.Note ?? "");
    return Results.Ok(new { saved = true });
});

app.MapGet("/api/matches/{id:long}/summary", (long id, AnalyticsRepository r, MapRegistryService m) =>
{
    var match = r.GetMatches(500).FirstOrDefault(x => x.Id == id);
    if (match is null) return Results.NotFound(new { error = "Match not found." });

    var map = m.GetMap(match.MapName);
    var rounds = r.GetReplayRoundNumbers(id);
    var winners = r.GetRoundWinners(id);
    var scoreboard = r.GetAllPlayerDetailedStats(id);
    var highlights = r.GetMatchHighlights(null, 50).Where(h => h.MatchId == id).ToList();
    var bookmarks = r.GetMatchBookmarks(id);
    var events = r.GetMatchEvents(id, null);
    var openingKills = events.Where(e => e.EventType == MatchEventType.Kill && e.IsOpeningDuel).ToList();

    return Results.Ok(new { match, map, rounds, winners, scoreboard, highlights, bookmarks, openingKills });
});

app.MapGet("/api/overview", (string? steamId, string? timeframe, AnalyticsRepository r) =>
{
    var sid = ParseSteamId(steamId);
    var tf = ParseTimeframe(timeframe);
    var metrics = r.GetOverviewMetrics(sid, tf);
    var trends = r.GetMatchTrends(15, sid);
    var mapPool = r.GetMapPoolStats(sid, tf);
    var highlights = r.GetMatchHighlights(sid, 12);
    var matches = r.GetMatches(30);
    var players = r.GetKnownPlayers();
    return Results.Ok(new { metrics, trends, mapPool, highlights, matches, players });
});

app.MapPost("/api/sample-data", (AnalyticsRepository r) =>
{
    r.DeleteSyntheticMatches();
    int count = 0;
    foreach (var bundle in SampleDataGenerator.GenerateSampleMatches())
    {
        r.SaveMatchBundle(bundle);
        count++;
    }
    return Results.Ok(new { loaded = count });
});

app.MapDelete("/api/data", (AnalyticsRepository r) =>
{
    r.ClearAllData();
    return Results.Ok(new { cleared = true });
});

app.MapPost("/api/demos/upload", async (HttpRequest req, CsDemoAnalyzer a, AnalyticsRepository r, SseHub hub, CancellationToken ct) =>
{
    if (!req.HasFormContentType)
        return Results.BadRequest(new { error = "Expected multipart/form-data with a .dem file." });

    var form = await req.ReadFormAsync(ct);
    var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
    if (file is null || file.Length == 0)
        return Results.BadRequest(new { error = "No .dem file provided." });

    string uploadsDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "cs2Analyzer", "UploadedDemos");
    Directory.CreateDirectory(uploadsDir);

    string safeName = Path.GetFileName(file.FileName);
    string savedPath = Path.Combine(uploadsDir, safeName);
    await using (var fs = File.Create(savedPath))
    {
        await file.CopyToAsync(fs, ct);
    }

    int lastPct = -1;
    var progress = new Progress<double>(pct =>
    {
        int rounded = (int)Math.Floor(pct);
        if (rounded != lastPct && (rounded % 2 == 0 || rounded >= 100))
        {
            lastPct = rounded;
            hub.Publish("parse-progress", new
            {
                fileName = safeName,
                stage = $"Parsing ({rounded}%)",
                progressPct = rounded,
                isActive = rounded < 100
            });
        }
    });

    var primarySid = ParseSteamId(r.GetSetting("PrimarySteamId"));
    var bundle = await a.ParseAsync(savedPath, primarySid, progress, ct);
    long matchId = r.SaveMatchBundle(bundle, replaceExisting: true);

    hub.Publish("match-parsed", new
    {
        matchId,
        mapName = bundle.Match.MapDisplayName,
        score = $"{bundle.Match.ScoreCt}-{bundle.Match.ScoreT}",
        fileName = safeName
    });

    return Results.Ok(new
    {
        matchId,
        mapName = bundle.Match.MapName,
        score = $"{bundle.Match.ScoreCt}-{bundle.Match.ScoreT}",
        players = bundle.Players.Count,
        chatMessages = bundle.ChatMessages.Count,
        voiceSegments = bundle.VoiceSegments.Count
    });
});

app.MapPost("/api/demos/reparse", async (CsDemoAnalyzer a, AnalyticsRepository r, CancellationToken ct) =>
{
    var primarySid = ParseSteamId(r.GetSetting("PrimarySteamId"));
    var existing = r.GetMatches(500)
        .Where(m => !m.IsSynthetic && !string.IsNullOrWhiteSpace(m.FilePath) && File.Exists(m.FilePath))
        .Select(m => m.FilePath)
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .ToList();

    int reparsed = 0;
    int failed = 0;
    foreach (var path in existing)
    {
        try
        {
            var bundle = await a.ParseAsync(path, primarySid, null, ct);
            r.SaveMatchBundle(bundle, replaceExisting: true);
            reparsed++;
        }
        catch
        {
            failed++;
        }
    }
    return Results.Ok(new { total = existing.Count, reparsed, failed });
});

// ==================== PLAYERS & SCOREBOARD ====================

app.MapGet("/api/players", (long? matchId, AnalyticsRepository r) =>
{
    var tracked = r.GetKnownPlayers();
    var matches = r.GetMatches(50);
    var scoreboard = r.GetAllPlayerDetailedStats(matchId);
    return Results.Ok(new { tracked, matches, matchId, scoreboard });
});

// ==================== MECHANICS, HABITS & RADAR ====================

app.MapGet("/api/counter-strafe", (string? steamId, string? timeframe, AnalyticsRepository r) =>
{
    var sid = ParseSteamId(steamId);
    var tf = ParseTimeframe(timeframe);
    return Results.Ok(new
    {
        metrics = r.GetOverviewMetrics(sid, tf),
        weapons = r.GetWeaponCounterStrafeBreakdown(sid, tf),
        shots = r.GetFirstShots(null, sid, 800, tf)
    });
});

app.MapGet("/api/flicks", (string? steamId, string? timeframe, AnalyticsRepository r) =>
{
    var sid = ParseSteamId(steamId);
    var tf = ParseTimeframe(timeframe);
    return Results.Ok(new
    {
        metrics = r.GetOverviewMetrics(sid, tf),
        flicks = r.GetFlickEvents(sid, 400, tf)
    });
});

app.MapGet("/api/habits", (string? steamId, string? timeframe, AnalyticsRepository r) =>
{
    var sid = ParseSteamId(steamId);
    var tf = ParseTimeframe(timeframe);
    var summary = r.GetHabitLabMetrics(sid, tf);
    var fatigue = r.GetSessionFatigueCurve(sid);
    var overview = r.GetOverviewMetrics(sid, tf);
    var warmup = WarmupCoachService.GenerateDrills(overview, summary);
    return Results.Ok(new { summary, fatigue, warmup });
});

app.MapGet("/api/radar", (string? mapName, string? side, bool? openingOnly, string? steamId, AnalyticsRepository r, MapRegistryService m) =>
{
    var sid = ParseSteamId(steamId);
    var map = m.GetMap(mapName ?? "de_mirage");
    return Results.Ok(new
    {
        map,
        playedMaps = r.GetPlayedMaps(),
        duels = r.GetDuels(map.MapName, side, openingOnly ?? false, sid)
    });
});

// ==================== 2D REPLAY STUDIO ====================

app.MapGet("/api/replay/{matchId:long}/meta", (long matchId, AnalyticsRepository r, MapRegistryService m) =>
{
    var matches = r.GetMatches(200);
    var match = matches.FirstOrDefault(x => x.Id == matchId);
    if (match is null) return Results.NotFound();

    var rounds = r.GetReplayRoundNumbers(matchId);
    var winners = r.GetRoundWinners(matchId);
    var bookmarks = r.GetMatchBookmarks(matchId);
    var map = m.GetMap(match.MapName);

    return Results.Ok(new { match, map, rounds, winners, bookmarks });
});

app.MapGet("/api/replay/{matchId:long}/round/{round:int}", (long matchId, int round, AnalyticsRepository r) =>
{
    var roundData = r.GetReplayRound(matchId, round);
    var events = r.GetMatchEvents(matchId, round);
    var utilities = r.GetReplayUtilities(matchId, round);
    var blinds = r.GetReplayBlinds(matchId, round);
    var chats = r.GetMatchChatMessages(matchId, round);
    var voices = r.GetMatchVoiceSegments(matchId, round).Select(v => new
    {
        v.Id,
        v.MatchId,
        v.Round,
        v.SpeakerSteamId,
        v.SpeakerName,
        v.Side,
        v.StartTick,
        v.EndTick,
        v.DurationSec,
        hasAudio = !string.IsNullOrEmpty(v.AudioFilePath) && File.Exists(v.AudioFilePath)
    }).ToList();

    return Results.Ok(new { roundData, events, utilities, blinds, chats, voices });
});

// ==================== VOICE AUDIO STREAMING, SINGLE SAVE & ROUND MIX ====================

app.MapGet("/api/voice/{segmentId:long}/audio", (long segmentId, bool? download, AnalyticsRepository r) =>
{
    var seg = r.GetVoiceSegmentById(segmentId);
    if (seg is null || string.IsNullOrEmpty(seg.AudioFilePath) || !File.Exists(seg.AudioFilePath))
        return Results.NotFound(new { error = "No embedded audio clip found for this voice segment." });

    string safeSpeaker = string.Concat(seg.SpeakerName.Where(c => char.IsLetterOrDigit(c) || c == '_' || c == '-'));
    if (string.IsNullOrEmpty(safeSpeaker)) safeSpeaker = "player";
    string fileName = $"R{seg.Round}_{safeSpeaker}_tick{seg.StartTick}.wav";

    return download == true
        ? Results.File(seg.AudioFilePath, "audio/wav", fileName)
        : Results.File(seg.AudioFilePath, "audio/wav", enableRangeProcessing: true);
});

app.MapGet("/api/voice/mix/{matchId:long}/{round:int}", (long matchId, int round, string? side, string? mutedIds, AnalyticsRepository r) =>
{
    var segs = r.GetMatchVoiceSegments(matchId, round);
    var muted = new HashSet<ulong>();
    if (!string.IsNullOrWhiteSpace(mutedIds))
    {
        foreach (var part in mutedIds.Split(',', StringSplitOptions.RemoveEmptyEntries))
            if (ulong.TryParse(part.Trim(), out var sid)) muted.Add(sid);
    }

    byte? filterSide = side?.ToLowerInvariant() switch
    {
        "ct" => (byte)3,
        "t" => (byte)2,
        _ => null
    };

    var filtered = segs
        .Where(s => (!filterSide.HasValue || s.Side == filterSide.Value)
                    && !muted.Contains(s.SpeakerSteamId)
                    && !string.IsNullOrEmpty(s.AudioFilePath)
                    && File.Exists(s.AudioFilePath))
        .OrderBy(s => s.StartTick)
        .ToList();

    if (filtered.Count == 0)
        return Results.NotFound(new { error = "No audible voice clips found for the selected filter in this round." });

    int minTick = filtered[0].StartTick;
    var clips = filtered.Select(s => (s.AudioFilePath, (s.StartTick - minTick) / 64.0)).ToList();
    var wavBytes = Cs2VoiceDecoder.MixVoiceClipsToWav(clips);
    if (wavBytes is null)
        return Results.NotFound(new { error = "Could not mix voice clips." });

    string sideTag = filterSide == 3 ? "CT" : filterSide == 2 ? "T" : "ALL";
    return Results.File(wavBytes, "audio/wav", $"match{matchId}_R{round}_{sideTag}_comms.wav");
});

// ==================== SAVED STRATS & VOD BOOKMARKS ====================

app.MapGet("/api/strats", (string mapName, AnalyticsRepository r) =>
    Results.Ok(r.GetSavedStrats(mapName)));

app.MapPost("/api/strats", (StratDto dto, AnalyticsRepository r) =>
{
    long id = r.SaveStrat(new SavedStrat
    {
        MapName = dto.MapName,
        Name = dto.Name,
        Side = dto.Side ?? "Both",
        StrokesJson = dto.StrokesJson ?? "[]"
    });
    return Results.Ok(new { id });
});

app.MapDelete("/api/strats/{id:long}", (long id, AnalyticsRepository r) =>
{
    r.DeleteStrat(id);
    return Results.Ok(new { deleted = true });
});

app.MapGet("/api/bookmarks/{matchId:long}", (long matchId, AnalyticsRepository r) =>
    Results.Ok(r.GetMatchBookmarks(matchId)));

app.MapPost("/api/bookmarks", (BookmarkDto dto, AnalyticsRepository r) =>
{
    long id = r.AddMatchBookmark(new MatchBookmark
    {
        MatchId = dto.MatchId,
        Round = dto.Round,
        Tick = dto.Tick,
        Note = dto.Note ?? ""
    });
    return Results.Ok(new { id });
});

app.MapDelete("/api/bookmarks/{id:long}", (long id, AnalyticsRepository r) =>
{
    r.DeleteMatchBookmark(id);
    return Results.Ok(new { deleted = true });
});

// SPA fallback for client-side routes when serving production build
if (Directory.Exists(webDist))
{
    app.MapFallbackToFile("index.html", new StaticFileOptions
    {
        FileProvider = new PhysicalFileProvider(webDist)
    });
}

app.Run("http://localhost:5050");

record SettingsDto(string? SteamId, string? WatchFolder, string? CustomRadarFolder);
record NoteDto(string? Note);
record StratDto(string MapName, string Name, string? Side, string? StrokesJson);
record BookmarkDto(long MatchId, int Round, int Tick, string? Note);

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

sealed class SseHub
{
    private readonly ConcurrentDictionary<Guid, Channel<string>> _clients = new();
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    public (Guid Id, ChannelReader<string> Reader) Subscribe()
    {
        var id = Guid.NewGuid();
        var ch = Channel.CreateUnbounded<string>(new UnboundedChannelOptions { SingleReader = true });
        _clients[id] = ch;
        return (id, ch.Reader);
    }

    public void Unsubscribe(Guid id)
    {
        if (_clients.TryRemove(id, out var ch))
            ch.Writer.TryComplete();
    }

    public void Publish(string eventName, object data)
    {
        if (_clients.IsEmpty) return;
        string json = JsonSerializer.Serialize(data, JsonOpts);
        string frame = $"event: {eventName}\ndata: {json}\n\n";
        foreach (var ch in _clients.Values)
            ch.Writer.TryWrite(frame);
    }
}
