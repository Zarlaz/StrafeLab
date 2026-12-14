using System;
using System.Collections.Generic;
using System.Linq;
using cs2Analyzer.Data;
using cs2Analyzer.Models;
using cs2Analyzer.Parsing;

namespace cs2Analyzer.Services;

public static class AppServices
{
    public static AppDatabase Database { get; private set; } = null!;
    public static AnalyticsRepository Repository { get; private set; } = null!;
    public static CsDemoAnalyzer Analyzer { get; private set; } = null!;
    public static DemoWatcherService Watcher { get; private set; } = null!;
    public static MapRegistryService Maps { get; private set; } = null!;

    public static event Action? DataChanged;
    public static event Action? SelectedPlayerChanged;
    public static event Action<string, long>? NavigateToMatchRequested;

    public static ulong? SelectedPlayerSteamId { get; private set; }
    public static string SelectedPlayerName { get; private set; } = "All Players";
    public static TimeframeFilter SelectedTimeframe { get; private set; } = TimeframeFilter.All;
    public static long? PendingMatchIdForNavigation { get; private set; }
    public static int? PendingRoundForNavigation { get; private set; }

    private static bool _initialized;

    public static void SetSelectedPlayer(ulong? steamId, string? name)
    {
        SelectedPlayerSteamId = steamId is > 0 ? steamId : null;
        SelectedPlayerName = SelectedPlayerSteamId is null
            ? "All Players"
            : (string.IsNullOrWhiteSpace(name) ? SelectedPlayerSteamId.Value.ToString() : name);
        SelectedPlayerChanged?.Invoke();
        DataChanged?.Invoke();
    }

    public static void SetTimeframe(TimeframeFilter timeframe)
    {
        if (SelectedTimeframe == timeframe) return;
        SelectedTimeframe = timeframe;
        DataChanged?.Invoke();
    }

    public static void NavigateToMatch(string pageTag, long matchId, int? round = null)
    {
        PendingMatchIdForNavigation = matchId;
        PendingRoundForNavigation = round;
        NavigateToMatchRequested?.Invoke(pageTag, matchId);
    }

    public static long? ConsumePendingMatchId()
    {
        var id = PendingMatchIdForNavigation;
        PendingMatchIdForNavigation = null;
        return id;
    }

    public static int? ConsumePendingRound()
    {
        var r = PendingRoundForNavigation;
        PendingRoundForNavigation = null;
        return r;
    }

    public static void Initialize()
    {
        if (_initialized) return;
        _initialized = true;

        Database = new AppDatabase();
        Repository = new AnalyticsRepository(Database);
        Analyzer = new CsDemoAnalyzer();
        Maps = new MapRegistryService();
        Watcher = new DemoWatcherService(Repository, Analyzer);

        Watcher.MatchParsed += _ => NotifyDataChanged();

        var folders = GetSavedWatchFolders();
        if (folders.Count == 0)
        {
            var detected = DemoWatcherService.DetectDefaultCs2ReplaysFolder();
            if (!string.IsNullOrWhiteSpace(detected))
            {
                folders.Add(detected);
                SaveWatchFolders(folders);
            }
        }

        Watcher.ConfigureFolders(folders, scanExisting: false);
    }

    public static void NotifyDataChanged() => DataChanged?.Invoke();

    public static List<string> GetSavedWatchFolders()
    {
        var raw = Repository.GetSetting("WatchFolders") ?? string.Empty;
        return raw.Split('|', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public static void SaveWatchFolders(IEnumerable<string> folders)
    {
        var clean = folders
            .Where(f => !string.IsNullOrWhiteSpace(f))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        Repository.SetSetting("WatchFolders", string.Join('|', clean));
        Watcher.ConfigureFolders(clean, scanExisting: false);
    }

    public static string? GetCustomRadarFolder() => Repository.GetSetting("RadarFolder");

    public static void SetCustomRadarFolder(string folder) =>
        Repository.SetSetting("RadarFolder", folder ?? string.Empty);

    public static void LoadSampleData()
    {
        var samples = SampleDataGenerator.GenerateSampleMatches();
        foreach (var bundle in samples)
        {
            Repository.SaveMatchBundle(bundle, replaceExisting: true);
        }
        NotifyDataChanged();
    }
}
