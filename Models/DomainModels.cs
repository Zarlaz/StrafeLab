using System;
using System.Collections.Generic;

namespace cs2Analyzer.Models;

public enum FlickClassification
{
    OnTarget = 0,
    Overflick = 1,
    Underflick = 2
}

public enum TimeframeFilter
{
    All = 0,
    Last5Matches = 1,
    Last10Matches = 2,
    Last7Days = 3,
    Last30Days = 4
}

public sealed record MatchRecord
{
    public long Id { get; init; }
    public string FileHash { get; init; } = string.Empty;
    public string FilePath { get; init; } = string.Empty;
    public string FileName { get; init; } = string.Empty;
    public string MapName { get; init; } = "unknown";
    public string Source { get; init; } = "Local";
    public DateTime PlayedAt { get; init; } = DateTime.UtcNow;
    public DateTime ParsedAt { get; init; } = DateTime.UtcNow;
    public int TotalRounds { get; init; }
    public ulong TargetSteamId { get; init; }
    public string TargetPlayerName { get; init; } = string.Empty;
    public int ScoreCt { get; init; }
    public int ScoreT { get; init; }
    public string MatchResult { get; init; } = "Unknown";
    public bool IsSynthetic { get; init; }
    public string CustomNote { get; init; } = string.Empty;

    public string MapDisplayName => MapName.ToLowerInvariant() switch
    {
        "de_mirage" => "Mirage",
        "de_inferno" => "Inferno",
        "de_dust2" => "Dust II",
        "de_ancient" => "Ancient",
        "de_anubis" => "Anubis",
        "de_nuke" => "Nuke",
        "de_train" => "Train",
        "de_overpass" => "Overpass",
        "de_vertigo" => "Vertigo",
        _ => MapName.Replace("de_", "", StringComparison.OrdinalIgnoreCase)
    };

    public string ResultBadge => MatchResult.Equals("Win", StringComparison.OrdinalIgnoreCase)
        ? "W"
        : MatchResult.Equals("Loss", StringComparison.OrdinalIgnoreCase)
            ? "L"
            : MatchResult.Equals("Draw", StringComparison.OrdinalIgnoreCase)
                ? "D"
                : "";

    public string PlayedAtLocalText => PlayedAt.ToLocalTime().ToString("MMM dd, HH:mm");

    public string DropdownLabel
    {
        get
        {
            string res = string.IsNullOrEmpty(ResultBadge) ? $"{ScoreCt}-{ScoreT}" : $"{ScoreCt}-{ScoreT} {ResultBadge}";
            string baseLabel = $"{MapDisplayName} • {PlayedAtLocalText} • {res} ({Source})";
            return string.IsNullOrWhiteSpace(CustomNote) ? baseLabel : $"{baseLabel} — {CustomNote}";
        }
    }
}

public sealed record ShotEvent
{
    public long Id { get; init; }
    public long MatchId { get; init; }
    public int Round { get; init; }
    public int Tick { get; init; }
    public ulong SteamId { get; init; }
    public string Weapon { get; init; } = string.Empty;
    public double SpeedXY { get; init; }
    public double MaxWeaponSpeed { get; init; }
    public double SpeedRatio { get; init; }
    public bool IsAbove34Pct { get; init; }
    public bool IsFirstShotInDuel { get; init; }
    public bool IsCrouched { get; init; }
    public bool IsAirborne { get; init; }
    public bool DidHit { get; init; }
    public bool WasHeadshot { get; init; }
    public float PosX { get; init; }
    public float PosY { get; init; }
    public float PosZ { get; init; }
    public int LossStreak { get; init; }
}

public sealed record FlickEvent
{
    public long Id { get; init; }
    public long MatchId { get; init; }
    public int Round { get; init; }
    public int Tick { get; init; }
    public ulong SteamId { get; init; }
    public string Weapon { get; init; } = string.Empty;
    public double YawDelta100ms { get; init; }
    public double PitchDelta100ms { get; init; }
    public double OvershootDeg { get; init; }
    public double MicroCorrectionDeg { get; init; }
    public FlickClassification Classification { get; init; }
    public bool DidHit { get; init; }
    public int LossStreak { get; init; }
}

public sealed record DuelEvent
{
    public long Id { get; init; }
    public long MatchId { get; init; }
    public int Round { get; init; }
    public int Tick { get; init; }
    public string MapName { get; init; } = string.Empty;
    public string Side { get; init; } = "CT";
    public bool IsOpeningDuel { get; init; }
    public bool Won { get; init; }
    public ulong PlayerSteamId { get; init; }
    public ulong EnemySteamId { get; init; }
    public string Weapon { get; init; } = string.Empty;
    public float PlayerX { get; init; }
    public float PlayerY { get; init; }
    public float PlayerZ { get; init; }
    public float EnemyX { get; init; }
    public float EnemyY { get; init; }
    public float EnemyZ { get; init; }
    public int LossStreak { get; init; }
}

public sealed record ParsedPlayerInfo(
    ulong SteamId,
    string Name,
    int Kills,
    int Deaths,
    int Assists = 0,
    int FlashAssists = 0,
    int TotalDamage = 0,
    int KastRounds = 0,
    int RoundsPlayed = 0,
    int ClutchesWon = 0,
    int FinalTeam = 0);

public sealed record ScoreBreakdown(
    double TotalScore,
    string Grade,
    double CombatPts,
    double OpeningPts,
    double CounterStrafePts,
    double AimPts,
    double ComposurePts);

public sealed record PlayerDetailedStats
{
    public ulong SteamId { get; init; }
    public string PlayerName { get; init; } = string.Empty;
    public int MatchesPlayed { get; init; }
    public int TotalRounds { get; init; }
    public int Kills { get; init; }
    public int Deaths { get; init; }
    public double KdRatio => Deaths == 0 ? Kills : (double)Kills / Deaths;
    public double KillsPerRound => TotalRounds == 0 ? 0 : (double)Kills / TotalRounds;
    public int FirstShots { get; init; }
    public double CounterStrafePct { get; init; }
    public double HeadshotPct { get; init; }
    public int FlickCount { get; init; }
    public double OverflickPct { get; init; }
    public double UnderflickPct { get; init; }
    public double OnTargetPct { get; init; }
    public double AvgOvershootDeg { get; init; }
    public double AvgMicroCorrectionDeg { get; init; }
    public int OpeningDuels { get; init; }
    public double OpeningDuelWinPct { get; init; }
    public double TiltCounterStrafeDelta { get; init; }

    // Scoring & MVP
    public int Rank { get; init; }
    public double Score { get; init; }
    public string Grade { get; init; } = "C";
    public int MvpCount { get; init; }
    public bool IsMvp { get; init; }
    public ScoreBreakdown Breakdown { get; init; } = new(0, "D", 0, 0, 0, 0, 0);
}

public sealed record RoundEconomyInfo(
    int Round,
    int CtEquipValue,
    int TEquipValue,
    string CtBuyType,
    string TBuyType,
    bool IsOvertime = false,
    string WinnerSide = "",
    string WinReason = "Unknown",
    int CtAliveAtFreezeEnd = 5,
    int TAliveAtFreezeEnd = 5,
    int CtCashStart = 0,
    int TCashStart = 0,
    int CtCashSpent = 0,
    int TCashSpent = 0,
    int CtSavedPlayers = 0,
    int TSavedPlayers = 0,
    int CtSavedEquipValue = 0,
    int TSavedEquipValue = 0,
    int CtLossStreak = 0,
    int TLossStreak = 0);

public sealed record PlayerRoundEconomy(
    int Round,
    ulong SteamId,
    string Side,
    int CashStart,
    int CashSpent,
    int CashRemaining,
    int EquipValue,
    int CarriedOverEquipValue,
    int DamageDealt,
    int Kills,
    bool Died,
    bool SurvivedOnLoss,
    string TeamBuyType);

public sealed record MatchPauseSegment(
    int Round,
    int StartTick,
    int EndTick,
    double DurationSec,
    string PauseType);

public sealed record ParsedMatchBundle
{
    public required MatchRecord Match { get; init; }
    public required List<ShotEvent> Shots { get; init; }
    public required List<FlickEvent> Flicks { get; init; }
    public required List<DuelEvent> Duels { get; init; }
    public required List<ParsedPlayerInfo> Players { get; init; }
    public List<ReplayRoundData> ReplayRounds { get; init; } = new();
    public List<MatchTimelineEvent> TimelineEvents { get; init; } = new();
    public List<ReplayUtilityEvent> ReplayUtilities { get; init; } = new();
    public List<ReplayBlindEvent> ReplayBlinds { get; init; } = new();
    public List<MatchChatMessage> ChatMessages { get; init; } = new();
    public List<MatchVoiceSegment> VoiceSegments { get; init; } = new();
    public List<PlayerRoundHabit> RoundHabits { get; init; } = new();
    public List<RoundEconomyInfo> RoundEconomies { get; init; } = new();
    public List<PlayerRoundEconomy> PlayerRoundEconomies { get; init; } = new();
    public List<MatchPauseSegment> PauseSegments { get; init; } = new();
}

public sealed record WeaponStatSummary
{
    public string Weapon { get; init; } = string.Empty;
    public int TotalFirstShots { get; init; }
    public int AccurateShots { get; init; }
    public double CounterStrafePct => TotalFirstShots == 0 ? 0 : (double)AccurateShots / TotalFirstShots * 100.0;
    public double AvgSpeedRatio { get; init; }
    public double HitRateAccuratePct { get; init; }
    public double HitRateMovingPct { get; init; }
}

public sealed record TiltComparison
{
    public int NormalRoundsShots { get; init; }
    public int TiltedRoundsShots { get; init; }
    public double NormalCounterStrafePct { get; init; }
    public double TiltedCounterStrafePct { get; init; }
    public double NormalOverflickPct { get; init; }
    public double TiltedOverflickPct { get; init; }
    public double NormalOpeningWinPct { get; init; }
    public double TiltedOpeningWinPct { get; init; }
    public double CounterStrafeDelta => TiltedCounterStrafePct - NormalCounterStrafePct;
    public double OverflickDelta => TiltedOverflickPct - NormalOverflickPct;
    public double OpeningWinDelta => TiltedOpeningWinPct - NormalOpeningWinPct;
}

public sealed record OverviewMetrics
{
    public int TotalMatches { get; init; }
    public int TotalFirstShots { get; init; }
    public double CounterStrafeAccuracyPct { get; init; }
    public double OverflickPct { get; init; }
    public double UnderflickPct { get; init; }
    public double OnTargetPct { get; init; }
    public double AvgOvershootDeg { get; init; }
    public int OpeningDuelsTotal { get; init; }
    public double OpeningDuelWinratePct { get; init; }
    public TiltComparison Tilt { get; init; } = new();
}

public sealed record MatchTrendPoint(string Label, string MapName, double CounterStrafePct, double OverflickPct, double OpeningWinPct);

public sealed record PlayerRoundHabit
{
    public long Id { get; init; }
    public long MatchId { get; init; }
    public int Round { get; init; }
    public ulong SteamId { get; init; }
    public int UnusedUtilityValue { get; init; }
    public int EnemiesBlinded { get; init; }
    public double EnemyBlindDurationSec { get; init; }
    public int TeamFlashes { get; init; }
    public int SelfFlashes { get; init; }
    public int TradeKills { get; init; }
    public int UntradedDeaths { get; init; }
    public double AvgTtdMs { get; init; }
    public int TapEngagements { get; init; }
    public int BurstEngagements { get; init; }
    public int SprayEngagements { get; init; }
}

public sealed record HabitLabMetrics
{
    public int RoundsTracked { get; init; }
    public double AvgUnusedUtilityDollars { get; init; }
    public int TotalUnusedUtilityDollars { get; init; }
    public int EnemiesBlinded { get; init; }
    public double AvgEnemyBlindSec { get; init; }
    public int TeamFlashes { get; init; }
    public int SelfFlashes { get; init; }
    public int TradeKills { get; init; }
    public int UntradedDeaths { get; init; }
    public double TradeEfficiencyPct => (TradeKills + UntradedDeaths) == 0 ? 0 : 100.0 * TradeKills / (TradeKills + UntradedDeaths);
    public double AvgTtdMs { get; init; }
    public int TapCount { get; init; }
    public int BurstCount { get; init; }
    public int SprayCount { get; init; }
}

public sealed record SessionFatiguePoint(int GameNumberInSession, double AvgCounterStrafePct, double AvgOverflickPct, int SampleMatches);

public sealed record WarmupDrill(string Title, string Duration, string TargetLeak, string Instructions);

public sealed record MapPoolStat(
    string MapName,
    string DisplayName,
    int Matches,
    int Wins,
    int Losses,
    double WinratePct,
    double CounterStrafePct,
    double OpeningWinPct);

public sealed record MatchHighlight(
    long MatchId,
    string MapDisplayName,
    string PlayedAtText,
    int Round,
    int FirstKillTick,
    ulong PlayerSteamId,
    string PlayerName,
    int KillCount,
    string Tag);

public sealed record RadarCallout(string Name, float WorldX, float WorldY);

public sealed record MapMetadata
{
    public string MapName { get; init; } = string.Empty;
    public string DisplayName { get; init; } = string.Empty;
    public float PosX { get; init; }
    public float PosY { get; init; }
    public float Scale { get; init; } = 5.0f;
    public float? LowerZThreshold { get; init; }
    public IReadOnlyList<RadarCallout> Callouts { get; init; } = Array.Empty<RadarCallout>();

    public (float Px, float Py) WorldToRadar(float worldX, float worldY, float radarSize = 1024f)
    {
        float rawX = (worldX - PosX) / Scale;
        float rawY = (PosY - worldY) / Scale;
        float scaleFactor = radarSize / 1024f;
        return (rawX * scaleFactor, rawY * scaleFactor);
    }
}

public sealed record ParseProgressUpdate(string FileName, string Status, double ProgressPercent, bool IsBusy);
