using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Channels;
using System.Threading.Tasks;
using cs2Analyzer.Data;
using cs2Analyzer.Models;
using cs2Analyzer.Parsing;

namespace cs2Analyzer.Services;

public sealed class DemoWatcherService : IDisposable
{
    private readonly AnalyticsRepository _repo;
    private readonly CsDemoAnalyzer _analyzer;
    private readonly List<FileSystemWatcher> _watchers = new();
    private readonly Channel<(string Path, bool ForceReparse)> _parseQueue = Channel.CreateUnbounded<(string, bool)>();
    private readonly ConcurrentDictionary<string, byte> _inFlight = new(StringComparer.OrdinalIgnoreCase);
    private readonly CancellationTokenSource _cts = new();
    private readonly Task _workerTask;

    public event Action<ParseProgressUpdate>? ProgressChanged;
    public event Action<MatchRecord>? MatchParsed;

    public bool IsWatching => _watchers.Count > 0;
    public IReadOnlyList<string> WatchedFolders => _watchedFolders;
    private List<string> _watchedFolders = new();

    public DemoWatcherService(AnalyticsRepository repo, CsDemoAnalyzer analyzer)
    {
        _repo = repo;
        _analyzer = analyzer;
        _workerTask = Task.Run(() => ProcessQueueLoopAsync(_cts.Token));
    }

    public static string? DetectDefaultCs2ReplaysFolder()
    {
        var candidates = new[]
        {
            @"C:\Program Files (x86)\Steam\steamapps\common\Counter-Strike Global Offensive\game\csgo\replays",
            @"D:\SteamLibrary\steamapps\common\Counter-Strike Global Offensive\game\csgo\replays",
            @"E:\SteamLibrary\steamapps\common\Counter-Strike Global Offensive\game\csgo\replays",
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads")
        };

        return candidates.FirstOrDefault(Directory.Exists);
    }

    public void ConfigureFolders(IEnumerable<string> folders, bool scanExisting = false)
    {
        StopWatchers();

        var valid = folders
            .Where(f => !string.IsNullOrWhiteSpace(f) && Directory.Exists(f))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        _watchedFolders = valid;

        foreach (var dir in valid)
        {
            try
            {
                var fsw = new FileSystemWatcher(dir, "*.dem")
                {
                    IncludeSubdirectories = false,
                    NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size,
                    EnableRaisingEvents = true
                };

                fsw.Created += (_, e) => EnqueueDemoFile(e.FullPath);
                fsw.Renamed += (_, e) =>
                {
                    if (e.FullPath.EndsWith(".dem", StringComparison.OrdinalIgnoreCase))
                        EnqueueDemoFile(e.FullPath);
                };

                _watchers.Add(fsw);

                if (scanExisting)
                {
                    foreach (var file in Directory.EnumerateFiles(dir, "*.dem"))
                        EnqueueDemoFile(file);
                }
            }
            catch
            {
                // Ignore inaccessible folders
            }
        }
    }

    public void EnqueueDemoFile(string filePath, bool forceReparse = false)
    {
        if (string.IsNullOrWhiteSpace(filePath) || !filePath.EndsWith(".dem", StringComparison.OrdinalIgnoreCase))
            return;

        if (_inFlight.TryAdd(filePath, 0))
            _parseQueue.Writer.TryWrite((filePath, forceReparse));
    }

    private async Task ProcessQueueLoopAsync(CancellationToken ct)
    {
        await foreach (var (path, forceReparse) in _parseQueue.Reader.ReadAllAsync(ct))
        {
            var fileName = Path.GetFileName(path);
            try
            {
                ProgressChanged?.Invoke(new ParseProgressUpdate(fileName, "Waiting for file ready...", 0, true));

                if (!await WaitForFileReadyAsync(path, ct))
                {
                    ProgressChanged?.Invoke(new ParseProgressUpdate(fileName, "File locked or removed", 0, false));
                    continue;
                }

                var hash = await CsDemoAnalyzer.ComputeFileHashAsync(path, ct);
                if (!forceReparse && _repo.MatchExistsByHash(hash))
                {
                    ProgressChanged?.Invoke(new ParseProgressUpdate(fileName, "Already parsed (skipped)", 100, false));
                    continue;
                }

                ulong? targetSteamId = null;
                var savedId = _repo.GetSetting("PrimarySteamId");
                if (string.IsNullOrWhiteSpace(savedId))
                    savedId = _repo.GetSetting("TargetSteamId");
                if (ulong.TryParse(savedId, out var parsedId) && parsedId > 0)
                    targetSteamId = parsedId;

                var progress = new Progress<double>(pct =>
                    ProgressChanged?.Invoke(new ParseProgressUpdate(fileName, $"Parsing ({pct:0}%)", pct, true)));

                var bundle = await _analyzer.ParseAsync(path, targetSteamId, progress, ct);
                _repo.SaveMatchBundle(bundle, replaceExisting: forceReparse);

                ProgressChanged?.Invoke(new ParseProgressUpdate(fileName, $"Parsed {bundle.Match.MapName}", 100, false));
                MatchParsed?.Invoke(bundle.Match);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (Exception ex)
            {
                ProgressChanged?.Invoke(new ParseProgressUpdate(fileName, $"Error: {ex.Message}", 0, false));
            }
            finally
            {
                _inFlight.TryRemove(path, out _);
            }
        }
    }

    private static async Task<bool> WaitForFileReadyAsync(string path, CancellationToken ct)
    {
        long previousSize = -1;
        for (int attempt = 0; attempt < 20; attempt++)
        {
            ct.ThrowIfCancellationRequested();
            if (!File.Exists(path)) return false;

            try
            {
                var fi = new FileInfo(path);
                if (fi.Length > 0 && fi.Length == previousSize)
                {
                    await using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
                    return true;
                }
                previousSize = fi.Length;
            }
            catch (IOException)
            {
                // Still being written by CS2 or browser download
            }

            await Task.Delay(500, ct);
        }

        return File.Exists(path);
    }

    private void StopWatchers()
    {
        foreach (var w in _watchers)
        {
            w.EnableRaisingEvents = false;
            w.Dispose();
        }
        _watchers.Clear();
    }

    public void Dispose()
    {
        StopWatchers();
        _cts.Cancel();
        _parseQueue.Writer.TryComplete();
        _cts.Dispose();
    }
}
