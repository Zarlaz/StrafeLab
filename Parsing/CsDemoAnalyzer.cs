using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using cs2Analyzer.Models;
using DemoFile;
using DemoFile.Game.Cs;

namespace cs2Analyzer.Parsing;

public sealed class CsDemoAnalyzer
{
    private const int TicksPer100Ms = 6;      // ~93.75ms at 64 tick
    private const int DuelResetTicks = 64;    // 1.0s between shots starts a new first-shot burst

    private sealed class PendingEngagement
    {
        public int FireTick { get; init; }
        public int Round { get; init; }
        public ulong SteamId { get; init; }
        public string ShooterName { get; init; } = string.Empty;
        public ulong TargetSteamId { get; set; }
        public string TargetName { get; set; } = string.Empty;
        public string Weapon { get; init; } = string.Empty;
        public float FirePitch { get; init; }
        public float FireYaw { get; init; }
        public float ShooterX { get; init; }
        public float ShooterY { get; init; }
        public float TargetX { get; set; }
        public float TargetY { get; set; }
        public double SpeedRatio { get; init; }
        public bool IsAbove34Pct { get; init; }
        public double YawDelta100ms { get; init; }
        public double PitchDelta100ms { get; init; }
        public double OvershootDeg { get; init; }
        public FlickClassification Classification { get; init; }
        public bool HasFlick { get; init; }
        public bool IsConfirmed { get; set; }
        public bool DidHit { get; set; }
        public int LossStreak { get; init; }
        public int ShotIndex { get; init; }
    }

    public static async Task<string> ComputeStreamHashAsync(Stream stream, CancellationToken ct = default)
    {
        if (stream.CanSeek) stream.Position = 0;
        using var sha = SHA256.Create();
        // Hash first 2MB + stream length for near-instant, collision-free demo identification
        var buffer = new byte[Math.Min(stream.Length, 2 * 1024 * 1024)];
        int read = await stream.ReadAsync(buffer.AsMemory(0, buffer.Length), ct);
        sha.TransformBlock(buffer, 0, read, null, 0);
        var lenBytes = BitConverter.GetBytes(stream.Length);
        sha.TransformFinalBlock(lenBytes, 0, lenBytes.Length);
        if (stream.CanSeek) stream.Position = 0;
        return Convert.ToHexString(sha.Hash!);
    }

    public static async Task<string> ComputeFileHashAsync(string filePath, CancellationToken ct = default)
    {
        await using var stream = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 65536, true);
        return await ComputeStreamHashAsync(stream, ct);
    }

    public async Task<ParsedMatchBundle> ParseAsync(
        string demoPath,
        ulong? preferredSteamId,
        IProgress<double>? progress = null,
        CancellationToken ct = default)
    {
        var fileInfo = new FileInfo(demoPath);
        await using var fileStream = new FileStream(demoPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 131072, true);
        return await ParseStreamAsync(
            fileStream,
            fileInfo.Name,
            demoPath,
            fileInfo.LastWriteTimeUtc,
            preferredSteamId,
            progress,
            ct,
            decodeVoiceInMemory: false);
    }

    public async Task<ParsedMatchBundle> ParseStreamAsync(
        Stream demoStream,
        string fileName,
        string sourceHint,
        DateTime playedAtUtc,
        ulong? preferredSteamId,
        IProgress<double>? progress = null,
        CancellationToken ct = default,
        bool decodeVoiceInMemory = true,
        bool decodeVoiceAudio = true,
        Func<Task>? yieldCallback = null)
    {
        var fileHash = await ComputeStreamHashAsync(demoStream, ct);

        var demo = new CsDemoParser();
        var history = new TickHistoryBuffer();

        var allShots = new List<ShotEvent>(1024);
        var allFlicks = new List<FlickEvent>(512);
        var allDuels = new List<DuelEvent>(256);
        var pendingEngagements = new List<PendingEngagement>(32);
        var replayRounds = new List<ReplayRoundData>(32);
        var timelineEvents = new List<MatchTimelineEvent>(512);
        var replayUtilities = new List<ReplayUtilityEvent>(256);
        var replayBlinds = new List<ReplayBlindEvent>(256);
        var chatMessages = new List<MatchChatMessage>(128);
        var voiceSegments = new List<MatchVoiceSegment>(128);
        var activeVoiceBySpeaker = new Dictionary<ulong, (int Round, int StartTick, int LastTick, string Name, byte Side, List<byte[]> Packets)>();
        var roundHabits = new List<PlayerRoundHabit>(512);
        var roundEconomies = new List<RoundEconomyInfo>(32);
        var playerRoundEconomies = new List<PlayerRoundEconomy>(256);
        var pauseSegments = new List<MatchPauseSegment>(16);
        var roundStartCashByPlayer = new Dictionary<ulong, int>();
        var roundCarryOverEquipByPlayer = new Dictionary<ulong, int>();
        var roundFreezeEconByPlayer = new Dictionary<ulong, (string Side, int CashStart, int CashSpent, int CashRemaining, int EquipValue, int CarriedOverEquipValue, string TeamBuyType)>();
        var roundDamageByPlayer = new Dictionary<ulong, int>();
        var roundKillsByPlayer = new Dictionary<ulong, int>();
        int currentRoundEconomyIndex = -1;
        string? activePauseType = null;
        int activePauseStartTick = 0;
        int activePauseRound = 0;
        bool capturedPauseAnchorFrame = false;
        bool roundEndRecordedForCurrentRound = false;
        int maxCompletedRound = 0;
        var voiceDir = decodeVoiceInMemory
            ? string.Empty
            : Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "cs2Analyzer", "Voice", fileHash[..Math.Min(12, fileHash.Length)]);
        var playerLastTeam = new Dictionary<ulong, int>();
        var lastVisibleTick = new Dictionary<(ulong Observer, ulong Enemy), int>();
        var currentRoundFrames = new List<ReplayFrame>(512);

        // Per-round habit accumulators keyed by SteamId
        var blindEnemyCount = new Dictionary<ulong, int>();
        var blindEnemySec = new Dictionary<ulong, double>();
        var teamFlashCount = new Dictionary<ulong, int>();
        var selfFlashCount = new Dictionary<ulong, int>();
        var tradeKillCount = new Dictionary<ulong, int>();
        var untradedDeathCount = new Dictionary<ulong, int>();
        var unusedUtilOnDeath = new Dictionary<ulong, int>();
        var lastKnownUtilityValue = new Dictionary<ulong, int>();
        var sightWindows = new Dictionary<(ulong Observer, ulong Enemy), (int FirstTick, int LastTick)>();
        var ttdSamplesByPlayer = new Dictionary<ulong, List<double>>();
        var recentDeathsThisRound = new List<(int Tick, ulong VictimSid, ulong KillerSid, int VictimTeam)>();
        var burstShotCountByPlayer = new Dictionary<ulong, int>();
        var tapCountByPlayer = new Dictionary<ulong, int>();
        var burstCountByPlayer = new Dictionary<ulong, int>();
        var sprayCountByPlayer = new Dictionary<ulong, int>();
        int currentRoundStartTick = 0;
        int lastReplayCaptureTick = -100;
        const int ReplayFrameIntervalTicks = 8; // 8 Hz keyframes (paired with snappy CS2 angular curve in UI, 50% smaller JSON/DB)

        var lastShotTickByPlayer = new Dictionary<ulong, int>();
        var lastFireTickForReplay = new Dictionary<ulong, int>();
        var playerNames = new Dictionary<ulong, string>();
        var playerKills = new Dictionary<ulong, int>();
        var playerDeaths = new Dictionary<ulong, int>();
        var playerAssists = new Dictionary<ulong, int>();
        var playerFlashAssists = new Dictionary<ulong, int>();
        var playerDamage = new Dictionary<ulong, int>();
        var playerKastRounds = new Dictionary<ulong, int>();
        var playerRoundsPlayed = new Dictionary<ulong, int>();
        var playerClutchesWon = new Dictionary<ulong, int>();

        // Per-round KAST & 1vX clutch state
        var roundParticipants = new HashSet<ulong>();
        var roundKillOrAssist = new HashSet<ulong>();
        var roundDeaths = new HashSet<ulong>();
        var roundTradedVictims = new HashSet<ulong>();
        ulong clutchCandidateCt = 0;
        ulong clutchCandidateT = 0;
        bool roundKastCommitted = false;

        string mapName = "unknown";
        int currentRound = 0;
        bool isFreezeTime = true;
        bool openingDuelRecordedThisRound = false;
        int ctScore = 0;
        int tScore = 0;
        int ctLossStreak = 0;
        int tLossStreak = 0;
        int lastSampledTick = -1;
        int lastHeavySampleTick = -100;
        var aliveList = new List<CCSPlayerController>(12);
        var utilClassCache = new Dictionary<string, (int Value, UtilityFlags Flag)>(32, StringComparer.Ordinal);
        var weaponClassCache = new Dictionary<string, string>(64, StringComparer.Ordinal);
        var lastUtilityFlags = new Dictionary<ulong, UtilityFlags>(16);

        string GetNormalizedActiveWeapon(string? rawClassName)
        {
            if (string.IsNullOrEmpty(rawClassName)) return string.Empty;
            if (weaponClassCache.TryGetValue(rawClassName, out var cached)) return cached;
            var norm = WeaponMetadata.NormalizeEntityClassName(rawClassName);
            weaponClassCache[rawClassName] = norm;
            return norm;
        }

        (int Value, UtilityFlags Flag) ClassifyUtility(string className)
        {
            if (utilClassCache.TryGetValue(className, out var cached))
                return cached;
            (int Value, UtilityFlags Flag) res =
                className.Contains("Smoke", StringComparison.OrdinalIgnoreCase) ? (300, UtilityFlags.Smoke) :
                className.Contains("Flash", StringComparison.OrdinalIgnoreCase) ? (200, UtilityFlags.Flash) :
                className.Contains("HEGrenade", StringComparison.OrdinalIgnoreCase) ? (300, UtilityFlags.HeGrenade) :
                className.Contains("Molotov", StringComparison.OrdinalIgnoreCase) ? (400, UtilityFlags.Molotov) :
                className.Contains("Incendiary", StringComparison.OrdinalIgnoreCase) ? (500, UtilityFlags.Molotov) :
                className.Contains("Decoy", StringComparison.OrdinalIgnoreCase) ? (50, UtilityFlags.None) :
                className.Contains("C4", StringComparison.OrdinalIgnoreCase) ? (0, UtilityFlags.HasC4) :
                (0, UtilityFlags.None);
            utilClassCache[className] = res;
            return res;
        }

        bool IsLiveMatchState()
        {
            var gr = demo.GameRules;
            if (gr is null) return true;
            if (gr.WarmupPeriod) return false;
            if (gr.CSGamePhase == CSGamePhase.MatchEnded) return false;
            return true;
        }

        string? GetActivePauseType()
        {
            var gr = demo.GameRules;
            if (gr is null) return null;
            if (gr.CTTimeOutActive) return "TacticalCT";
            if (gr.TerroristTimeOutActive) return "TacticalT";
            if (gr.TechnicalTimeOut) return "Technical";
            if (gr.MatchWaitingForResume || gr.GamePaused) return "AdminPause";
            return null;
        }

        static string FormatPauseLabel(string pauseType) => pauseType switch
        {
            "TacticalCT" => "CT Tactical Timeout",
            "TacticalT" => "T Tactical Timeout",
            "Technical" => "Technical Pause",
            _ => "Admin Pause"
        };

        void CloseActivePause(int endTick)
        {
            if (activePauseType is null) return;
            double durSec = Math.Max(0.0, (endTick - activePauseStartTick) / 64.0);
            if (durSec >= 2.0 && activePauseRound > 0)
            {
                double rounded = Math.Round(durSec, 1);
                pauseSegments.Add(new MatchPauseSegment(
                    activePauseRound,
                    activePauseStartTick,
                    endTick,
                    rounded,
                    activePauseType));
                string durText = rounded >= 60.0
                    ? $"{(int)(rounded / 60)}m {(int)(rounded % 60)}s"
                    : $"{Math.Round(rounded)}s";
                timelineEvents.Add(new MatchTimelineEvent
                {
                    Round = activePauseRound,
                    Tick = activePauseStartTick,
                    EventType = MatchEventType.Pause,
                    Summary = $"{FormatPauseLabel(activePauseType)} ({durText})"
                });
            }
            activePauseType = null;
            capturedPauseAnchorFrame = false;
        }

        void UpdatePauseState(int tick)
        {
            if (currentRound <= 0 || !IsLiveMatchState())
            {
                CloseActivePause(tick);
                return;
            }
            string? nowPause = GetActivePauseType();
            if (nowPause != activePauseType)
            {
                CloseActivePause(tick);
                if (nowPause is not null)
                {
                    activePauseType = nowPause;
                    activePauseStartTick = tick;
                    activePauseRound = currentRound;
                    capturedPauseAnchorFrame = false;
                }
            }
        }

        void ResetMatchState()
        {
            allShots.Clear();
            allFlicks.Clear();
            allDuels.Clear();
            pendingEngagements.Clear();
            replayRounds.Clear();
            timelineEvents.Clear();
            replayUtilities.Clear();
            replayBlinds.Clear();
            roundHabits.Clear();
            roundEconomies.Clear();
            playerRoundEconomies.Clear();
            pauseSegments.Clear();
            currentRoundFrames.Clear();
            playerKills.Clear();
            playerDeaths.Clear();
            playerAssists.Clear();
            playerFlashAssists.Clear();
            playerDamage.Clear();
            playerKastRounds.Clear();
            playerRoundsPlayed.Clear();
            playerClutchesWon.Clear();
            roundParticipants.Clear();
            roundKillOrAssist.Clear();
            roundDeaths.Clear();
            roundTradedVictims.Clear();
            roundStartCashByPlayer.Clear();
            roundCarryOverEquipByPlayer.Clear();
            roundFreezeEconByPlayer.Clear();
            roundDamageByPlayer.Clear();
            roundKillsByPlayer.Clear();
            blindEnemyCount.Clear();
            blindEnemySec.Clear();
            teamFlashCount.Clear();
            selfFlashCount.Clear();
            tradeKillCount.Clear();
            untradedDeathCount.Clear();
            unusedUtilOnDeath.Clear();
            lastKnownUtilityValue.Clear();
            lastVisibleTick.Clear();
            sightWindows.Clear();
            ttdSamplesByPlayer.Clear();
            recentDeathsThisRound.Clear();
            burstShotCountByPlayer.Clear();
            tapCountByPlayer.Clear();
            burstCountByPlayer.Clear();
            sprayCountByPlayer.Clear();
            lastShotTickByPlayer.Clear();
            currentRound = 0;
            maxCompletedRound = 0;
            ctScore = 0;
            tScore = 0;
            ctLossStreak = 0;
            tLossStreak = 0;
            isFreezeTime = true;
            openingDuelRecordedThisRound = false;
            roundKastCommitted = false;
            roundEndRecordedForCurrentRound = false;
            clutchCandidateCt = 0;
            clutchCandidateT = 0;
            currentRoundEconomyIndex = -1;
            activePauseType = null;
            capturedPauseAnchorFrame = false;
        }

        void RollbackAbortedRound(int targetRound)
        {
            allShots.RemoveAll(s => s.Round >= targetRound);
            allFlicks.RemoveAll(f => f.Round >= targetRound);
            allDuels.RemoveAll(d => d.Round >= targetRound);
            pendingEngagements.RemoveAll(pe => pe.Round >= targetRound);
            replayRounds.RemoveAll(rr => rr.Round >= targetRound);
            timelineEvents.RemoveAll(te => te.Round >= targetRound);
            replayUtilities.RemoveAll(u => u.Round >= targetRound);
            replayBlinds.RemoveAll(b => b.Round >= targetRound);
            roundHabits.RemoveAll(h => h.Round >= targetRound);
            roundEconomies.RemoveAll(ec => ec.Round >= targetRound);
            playerRoundEconomies.RemoveAll(pe => pe.Round >= targetRound);
            pauseSegments.RemoveAll(ps => ps.Round >= targetRound);
            currentRoundFrames.Clear();
            roundParticipants.Clear();
            roundKillOrAssist.Clear();
            roundDeaths.Clear();
            roundTradedVictims.Clear();
            recentDeathsThisRound.Clear();
            burstShotCountByPlayer.Clear();
            tapCountByPlayer.Clear();
            burstCountByPlayer.Clear();
            sprayCountByPlayer.Clear();
            roundKastCommitted = false;
            roundEndRecordedForCurrentRound = false;
            currentRoundEconomyIndex = -1;
            activePauseType = null;
            capturedPauseAnchorFrame = false;
        }

        void SampleAllPlayers()
        {
            if (!IsLiveMatchState())
                return;

            int tick = demo.CurrentDemoTick.Value;
            if (tick == lastSampledTick)
                return;
            lastSampledTick = tick;

            UpdatePauseState(tick);
            bool isPaused = activePauseType is not null;

            bool doHeavySample = !isPaused && (tick - lastHeavySampleTick) >= 16;
            if (doHeavySample)
            {
                lastHeavySampleTick = tick;
                aliveList.Clear();
            }

            int effectiveInterval = currentRound > 24 ? 12 : ReplayFrameIntervalTicks;
            bool captureReplayFrame;
            if (isPaused)
            {
                captureReplayFrame = currentRound > 0 && !capturedPauseAnchorFrame;
                if (captureReplayFrame) capturedPauseAnchorFrame = true;
            }
            else
            {
                captureReplayFrame = currentRound > 0 && (tick - lastReplayCaptureTick) >= effectiveInterval;
            }
            List<ReplayPlayerState>? framePlayers = null;
            if (captureReplayFrame)
            {
                lastReplayCaptureTick = tick;
                framePlayers = new List<ReplayPlayerState>(10);
            }

            foreach (var controller in demo.Players)
            {
                ulong sid = controller.SteamID;
                if (sid == 0) continue;
                string pName = controller.PlayerName ?? sid.ToString();
                playerNames[sid] = pName;
                int teamNum = controller.TeamNum;
                bool isPlayingTeam = teamNum is 2 or 3;
                if (isPlayingTeam)
                {
                    playerLastTeam[sid] = teamNum;
                    if (currentRound > 0) roundParticipants.Add(sid);
                }

                var pawn = controller.PlayerPawn;
                bool alive = pawn is { IsAlive: true };

                if (alive && pawn is not null)
                {
                    var origin = pawn.Origin;
                    var vel = pawn.Velocity;
                    var eye = pawn.EyeAngles;
                    bool crouched = (pawn.Flags & 2) != 0;      // FL_DUCKING
                    bool onGround = (pawn.Flags & 1) != 0;      // FL_ONGROUND

                    history.Record(sid, new PlayerTickSample(
                        tick,
                        origin.X, origin.Y, origin.Z,
                        vel.X, vel.Y, vel.Z,
                        eye.Pitch, eye.Yaw,
                        crouched, !onGround));

                    if (doHeavySample)
                    {
                        if (isPlayingTeam)
                            aliveList.Add(controller);

                        int utilVal = 0;
                        UtilityFlags uFlags = UtilityFlags.None;
                        int flashSeen = 0;
                        foreach (var w in pawn.Weapons)
                        {
                            var (val, flg) = ClassifyUtility(w.ServerClass.Name);
                            utilVal += val;
                            if (flg == UtilityFlags.Flash)
                            {
                                flashSeen++;
                                uFlags |= flashSeen == 1 ? UtilityFlags.Flash : UtilityFlags.Flash2;
                            }
                            else if (flg != UtilityFlags.None)
                            {
                                uFlags |= flg;
                            }
                        }
                        if (pawn.ItemServices?.HasDefuser == true)
                            uFlags |= UtilityFlags.DefuseKit;

                        lastKnownUtilityValue[sid] = utilVal;
                        lastUtilityFlags[sid] = uFlags;
                    }

                    if (framePlayers is not null && isPlayingTeam)
                    {
                        byte hp = (byte)Math.Clamp(pawn.Health, 0, 100);
                        bool firing = lastFireTickForReplay.TryGetValue(sid, out int fTick) && (tick - fTick) <= ReplayFrameIntervalTicks;
                        string activeWeapon = GetNormalizedActiveWeapon(pawn.ActiveWeapon?.ServerClass.Name);
                        UtilityFlags uFlags = lastUtilityFlags.GetValueOrDefault(sid, UtilityFlags.None);

                        framePlayers.Add(new ReplayPlayerState(
                            sid,
                            pName,
                            (byte)teamNum,
                            MathF.Round(origin.X, 1),
                            MathF.Round(origin.Y, 1),
                            MathF.Round(eye.Yaw, 1),
                            hp,
                            true,
                            firing,
                            activeWeapon,
                            (byte)uFlags,
                            MathF.Round(origin.Z, 1)));
                    }
                }
                else if (framePlayers is not null && isPlayingTeam)
                {
                    var origin = pawn?.Origin ?? default;
                    framePlayers.Add(new ReplayPlayerState(
                        sid,
                        pName,
                        (byte)teamNum,
                        MathF.Round(origin.X, 1),
                        MathF.Round(origin.Y, 1),
                        0f,
                        0,
                        false,
                        false,
                        string.Empty,
                        0,
                        MathF.Round(origin.Z, 1)));
                }
            }

            if (framePlayers is { Count: > 0 })
                currentRoundFrames.Add(new ReplayFrame(tick, framePlayers));

            // Update TRUE visibility cache & FOV sight windows at 4Hz (every 16 ticks)
            if (doHeavySample)
            {
                for (int i = 0; i < aliveList.Count; i++)
                {
                    var obs = aliveList[i];
                    var obsPawn = obs.PlayerPawn!;
                    var obsPos = obsPawn.Origin;
                    var obsEye = obsPawn.EyeAngles;

                    for (int j = 0; j < aliveList.Count; j++)
                    {
                        if (i == j) continue;
                        var foe = aliveList[j];
                        if (foe.TeamNum == obs.TeamNum) continue;

                        var foePawn = foe.PlayerPawn!;
                        if (!IsEnemyVisibleTo(obs, foePawn))
                            continue;

                        var visKey = (obs.SteamID, foe.SteamID);
                        lastVisibleTick[visKey] = tick;

                        var foePos = foePawn.Origin;
                        float dx = foePos.X - obsPos.X;
                        float dy = foePos.Y - obsPos.Y;
                        float dz = foePos.Z - obsPos.Z;
                        float distSq = dx * dx + dy * dy + dz * dz;
                        if (distSq > 2400f * 2400f || MathF.Abs(dz) > 400f) continue;

                        var (idealPitch, idealYaw) = TickHistoryBuffer.ComputeIdealAngles(
                            obsPos.X, obsPos.Y, obsPos.Z + 60f,
                            foePos.X, foePos.Y, foePos.Z + 60f);

                        double dYaw = TickHistoryBuffer.NormalizeAngleDeg(obsEye.Yaw - idealYaw);
                        double dPitch = TickHistoryBuffer.NormalizeAngleDeg(obsEye.Pitch - idealPitch);
                        if (dYaw * dYaw + dPitch * dPitch <= 25.0 * 25.0)
                        {
                            if (!sightWindows.TryGetValue(visKey, out var win) || (tick - win.LastTick) > 96)
                                sightWindows[visKey] = (tick, tick);
                            else
                                sightWindows[visKey] = (win.FirstTick, tick);
                        }
                    }
                }
            }

            // Flush any voice segments that have gone silent for >= 1.0s
            if (activeVoiceBySpeaker.Count > 0)
                FlushExpiredVoiceSegments(tick);

            // Finalize pending engagements once their confirmation/micro-correction window elapses
            for (int i = pendingEngagements.Count - 1; i >= 0; i--)
            {
                var pe = pendingEngagements[i];
                int age = tick - pe.FireTick;
                bool readyToCommit = pe.IsConfirmed && age >= TicksPer100Ms;
                bool expiredUnconfirmed = !pe.IsConfirmed && age >= 48; // 0.75s combat confirmation window

                if (readyToCommit)
                {
                    if (pe.ShotIndex >= 0 && pe.ShotIndex < allShots.Count)
                        allShots[pe.ShotIndex] = allShots[pe.ShotIndex] with { IsFirstShotInDuel = true };

                    if (pe.HasFlick)
                    {
                        double microCorr = 0.0;
                        if (history.TryGetClosestSample(pe.SteamId, pe.FireTick + TicksPer100Ms, 3, out var post))
                        {
                            double dy = TickHistoryBuffer.NormalizeAngleDeg(post.Yaw - pe.FireYaw);
                            double dp = TickHistoryBuffer.NormalizeAngleDeg(post.Pitch - pe.FirePitch);
                            microCorr = Math.Round(Math.Sqrt(dy * dy + dp * dp), 2);
                        }

                        allFlicks.Add(new FlickEvent
                        {
                            Round = pe.Round,
                            Tick = pe.FireTick,
                            SteamId = pe.SteamId,
                            Weapon = pe.Weapon,
                            YawDelta100ms = pe.YawDelta100ms,
                            PitchDelta100ms = pe.PitchDelta100ms,
                            OvershootDeg = pe.OvershootDeg,
                            MicroCorrectionDeg = microCorr,
                            Classification = pe.Classification,
                            DidHit = pe.DidHit,
                            LossStreak = pe.LossStreak
                        });
                    }

                    timelineEvents.Add(new MatchTimelineEvent
                    {
                        Round = pe.Round,
                        Tick = pe.FireTick,
                        EventType = MatchEventType.Engagement,
                        ActorSteamId = pe.SteamId,
                        ActorName = pe.ShooterName,
                        TargetSteamId = pe.TargetSteamId,
                        TargetName = string.IsNullOrWhiteSpace(pe.TargetName) ? "Enemy" : pe.TargetName,
                        Weapon = pe.Weapon,
                        PosX = pe.ShooterX,
                        PosY = pe.ShooterY,
                        TargetX = pe.TargetX,
                        TargetY = pe.TargetY,
                        SpeedRatio = pe.SpeedRatio,
                        OvershootDeg = pe.OvershootDeg,
                        IsAbove34Pct = pe.IsAbove34Pct,
                        Summary = $"{pe.ShooterName} engaged {(string.IsNullOrWhiteSpace(pe.TargetName) ? "enemy" : pe.TargetName)} ({WeaponMetadata.GetDisplayName(pe.Weapon)}, {(pe.IsAbove34Pct ? "Moving" : "Stopped")} {pe.SpeedRatio * 100.0:0}%)"
                    });

                    pendingEngagements.RemoveAt(i);
                }
                else if (expiredUnconfirmed)
                {
                    // Random wall/smoke/air shot with no visible enemy and no combat -> discard
                    pendingEngagements.RemoveAt(i);
                }
            }
        }

        void FinalizeVoiceSegment(ulong speakerSid)
        {
            if (!activeVoiceBySpeaker.TryGetValue(speakerSid, out var seg))
                return;
            activeVoiceBySpeaker.Remove(speakerSid);

            int endTick = Math.Max(seg.StartTick + 16, seg.LastTick + 16);
            double durSec = Math.Round((endTick - seg.StartTick) / 64.0, 2);
            if (durSec < 0.25) return;

            string? savedPath = null;
            byte[]? wavBytes = null;
            if (decodeVoiceAudio)
            {
                if (decodeVoiceInMemory)
                {
                    wavBytes = Cs2VoiceDecoder.DecodeToWavBytes(seg.Packets);
                }
                else
                {
                    string wavPath = Path.Combine(voiceDir, $"r{seg.Round}_{speakerSid}_{seg.StartTick}.wav");
                    savedPath = Cs2VoiceDecoder.DecodeAndWriteWav(seg.Packets, wavPath);
                }
            }

            voiceSegments.Add(new MatchVoiceSegment
            {
                Round = seg.Round,
                SpeakerSteamId = speakerSid,
                SpeakerName = seg.Name,
                Side = seg.Side,
                StartTick = seg.StartTick,
                EndTick = endTick,
                DurationSec = durSec,
                AudioFilePath = savedPath ?? string.Empty,
                AudioWavBytes = wavBytes
            });
        }

        void FlushExpiredVoiceSegments(int currentTick, bool forceAll = false)
        {
            var keys = activeVoiceBySpeaker.Keys.ToList();
            foreach (var k in keys)
            {
                if (forceAll || (currentTick - activeVoiceBySpeaker[k].LastTick) >= 64)
                    FinalizeVoiceSegment(k);
            }
        }

        void FlushCurrentReplayRound(int endTick)
        {
            FlushExpiredVoiceSegments(endTick, forceAll: true);
            if (currentRound > 0 && currentRoundFrames.Count > 0)
            {
                replayRounds.Add(new ReplayRoundData(
                    currentRound,
                    currentRoundStartTick,
                    Math.Max(endTick, currentRoundFrames[^1].Tick),
                    ReplayFrameIntervalTicks,
                    new List<ReplayFrame>(currentRoundFrames)));
                currentRoundFrames.Clear();
            }

            if (currentRound > 0)
            {
                if (!roundKastCommitted && roundParticipants.Count > 0)
                {
                    foreach (var sid in roundParticipants)
                    {
                        playerRoundsPlayed[sid] = playerRoundsPlayed.GetValueOrDefault(sid) + 1;
                        bool survived = !roundDeaths.Contains(sid);
                        bool ka = roundKillOrAssist.Contains(sid);
                        bool traded = roundTradedVictims.Contains(sid);
                        if (ka || survived || traded)
                            playerKastRounds[sid] = playerKastRounds.GetValueOrDefault(sid) + 1;
                    }
                    roundKastCommitted = true;
                }

                // Finalize burst classification for any remaining shots
                foreach (var kvp in burstShotCountByPlayer)
                {
                    if (kvp.Value == 1) tapCountByPlayer[kvp.Key] = tapCountByPlayer.GetValueOrDefault(kvp.Key) + 1;
                    else if (kvp.Value <= 4) burstCountByPlayer[kvp.Key] = burstCountByPlayer.GetValueOrDefault(kvp.Key) + 1;
                    else sprayCountByPlayer[kvp.Key] = sprayCountByPlayer.GetValueOrDefault(kvp.Key) + 1;
                }

                // Emit PlayerRoundHabit rows for every player seen in this round
                foreach (var sid in playerNames.Keys)
                {
                    int taps = tapCountByPlayer.GetValueOrDefault(sid);
                    int bursts = burstCountByPlayer.GetValueOrDefault(sid);
                    int sprays = sprayCountByPlayer.GetValueOrDefault(sid);
                    int uu = unusedUtilOnDeath.GetValueOrDefault(sid);
                    int eb = blindEnemyCount.GetValueOrDefault(sid);
                    double ebd = blindEnemySec.GetValueOrDefault(sid);
                    int tf = teamFlashCount.GetValueOrDefault(sid);
                    int sf = selfFlashCount.GetValueOrDefault(sid);
                    int tk = tradeKillCount.GetValueOrDefault(sid);
                    int ud = untradedDeathCount.GetValueOrDefault(sid);
                    double avgTtd = ttdSamplesByPlayer.TryGetValue(sid, out var ttdList) && ttdList.Count > 0
                        ? Math.Round(ttdList.Average(), 1)
                        : 0.0;

                    if (taps + bursts + sprays + uu + eb + tf + sf + tk + ud == 0 && avgTtd == 0)
                        continue;

                    roundHabits.Add(new PlayerRoundHabit
                    {
                        Round = currentRound,
                        SteamId = sid,
                        UnusedUtilityValue = uu,
                        EnemiesBlinded = eb,
                        EnemyBlindDurationSec = Math.Round(ebd, 2),
                        TeamFlashes = tf,
                        SelfFlashes = sf,
                        TradeKills = tk,
                        UntradedDeaths = ud,
                        AvgTtdMs = avgTtd,
                        TapEngagements = taps,
                        BurstEngagements = bursts,
                        SprayEngagements = sprays
                    });
                }

                blindEnemyCount.Clear();
                blindEnemySec.Clear();
                teamFlashCount.Clear();
                selfFlashCount.Clear();
                tradeKillCount.Clear();
                untradedDeathCount.Clear();
                unusedUtilOnDeath.Clear();
                lastKnownUtilityValue.Clear();
                lastVisibleTick.Clear();
                sightWindows.Clear();
                ttdSamplesByPlayer.Clear();
                recentDeathsThisRound.Clear();
                burstShotCountByPlayer.Clear();
                tapCountByPlayer.Clear();
                burstCountByPlayer.Clear();
                sprayCountByPlayer.Clear();
                roundParticipants.Clear();
                roundKillOrAssist.Clear();
                roundDeaths.Clear();
                roundTradedVictims.Clear();
                clutchCandidateCt = 0;
                clutchCandidateT = 0;
                roundKastCommitted = false;
            }
        }

        // Text Chat extraction (SayText2)
        demo.BaseUserMessageEvents.UserMessageSayText2 += e =>
        {
            string msg = e.Param2?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(msg)) return;

            string senderName = e.Param1?.Trim() ?? string.Empty;
            var senderCtrl = demo.Players.FirstOrDefault(p => p.EntityIndex.Value == e.Entityindex)
                ?? demo.Players.FirstOrDefault(p => !string.IsNullOrEmpty(senderName) && string.Equals(p.PlayerName, senderName, StringComparison.OrdinalIgnoreCase));

            ulong senderSid = senderCtrl?.SteamID ?? 0;
            if (string.IsNullOrWhiteSpace(senderName))
                senderName = senderCtrl?.PlayerName ?? "Player";
            byte side = (byte)(senderCtrl?.TeamNum ?? 0);
            bool isTeam = e.Messagename?.Contains("Team", StringComparison.OrdinalIgnoreCase) == true
                || e.Messagename?.Contains("T_", StringComparison.OrdinalIgnoreCase) == true
                || e.Messagename?.Contains("CT_", StringComparison.OrdinalIgnoreCase) == true;

            chatMessages.Add(new MatchChatMessage
            {
                Round = Math.Max(1, currentRound),
                Tick = demo.CurrentDemoTick.Value,
                SenderSteamId = senderSid,
                SenderName = senderName,
                Side = side,
                IsTeamChat = isTeam,
                Message = msg
            });
        };

        // Voice Chat extraction (SvcVoiceData — present in Faceit & community server demos)
        demo.PacketEvents.SvcVoiceData += e =>
        {
            if (e.Audio?.VoiceData is null || e.Audio.VoiceData.Length == 0)
                return;

            ulong speakerSid = e.Xuid;
            if (speakerSid == 0)
                return;

            int tick = demo.CurrentDemoTick.Value;
            string name = playerNames.GetValueOrDefault(speakerSid, speakerSid.ToString());
            byte side = (byte)playerLastTeam.GetValueOrDefault(speakerSid, 0);
            byte[]? rawBytes = decodeVoiceAudio ? e.Audio.VoiceData.ToByteArray() : null;

            if (activeVoiceBySpeaker.TryGetValue(speakerSid, out var existing))
            {
                if (tick - existing.LastTick >= 64)
                {
                    FinalizeVoiceSegment(speakerSid);
                    var pkts = rawBytes is not null ? new List<byte[]> { rawBytes } : new List<byte[]>(0);
                    activeVoiceBySpeaker[speakerSid] = (Math.Max(1, currentRound), tick, tick, name, side, pkts);
                }
                else
                {
                    if (rawBytes is not null) existing.Packets.Add(rawBytes);
                    activeVoiceBySpeaker[speakerSid] = (existing.Round, existing.StartTick, tick, name, side, existing.Packets);
                }
            }
            else
            {
                var pkts = rawBytes is not null ? new List<byte[]> { rawBytes } : new List<byte[]>(0);
                activeVoiceBySpeaker[speakerSid] = (Math.Max(1, currentRound), tick, tick, name, side, pkts);
            }
        };

        demo.Source1GameEvents.BeginNewMatch += _ =>
        {
            if ((demo.GameRules?.TotalRoundsPlayed ?? 0) == 0)
                ResetMatchState();
        };

        demo.Source1GameEvents.RoundStart += _ =>
        {
            if (!IsLiveMatchState()) return;
            int tick = demo.CurrentDemoTick.Value;
            CloseActivePause(tick);

            int serverCompleted = demo.GameRules?.TotalRoundsPlayed ?? maxCompletedRound;
            int authoritativeRound = serverCompleted + 1;

            if (authoritativeRound == 1 && currentRound >= 1 && (allDuels.Count > 0 || allShots.Count > 0 || replayRounds.Count > 0 || ctScore + tScore > 0))
            {
                // FACEIT knife round or pre-live restart ended -> wipe pre-live data cleanly
                ResetMatchState();
            }
            else if (authoritativeRound <= currentRound)
            {
                // Mid-match round restart or FACEIT round backup restore -> discard aborted attempt
                RollbackAbortedRound(authoritativeRound);
            }
            else
            {
                FlushCurrentReplayRound(tick);
            }

            currentRound = authoritativeRound;
            isFreezeTime = true;
            roundEndRecordedForCurrentRound = false;
            currentRoundStartTick = tick;
            lastReplayCaptureTick = tick - ReplayFrameIntervalTicks;
            openingDuelRecordedThisRound = false;
            lastShotTickByPlayer.Clear();
            roundStartCashByPlayer.Clear();
            roundCarryOverEquipByPlayer.Clear();
            roundFreezeEconByPlayer.Clear();
            roundDamageByPlayer.Clear();
            roundKillsByPlayer.Clear();
            currentRoundEconomyIndex = -1;

            foreach (var c in demo.Players)
            {
                if (c.SteamID == 0 || (c.TeamNum != 2 && c.TeamNum != 3)) continue;
                var p = c.PlayerPawn;
                roundStartCashByPlayer[c.SteamID] = c.InGameMoneyServices?.Account ?? 0;
                roundCarryOverEquipByPlayer[c.SteamID] = p is not null && p.IsAlive ? p.CurrentEquipmentValue : 0;
            }

            timelineEvents.Add(new MatchTimelineEvent
            {
                Round = currentRound,
                Tick = tick,
                EventType = MatchEventType.RoundStart,
                Summary = $"Round {currentRound} started (CT {ctScore} - {tScore} T)"
            });
        };

        static string ClassifyTeamBuy(int roundNum, int teamEquip, int aliveCount, bool isCt)
        {
            if (roundNum == 1 || roundNum == 13) return "Pistol";
            double avgEquip = (double)teamEquip / Math.Max(1, aliveCount);
            if (avgEquip < 1000.0) return "Eco";
            double fullThreshold = isCt ? 3600.0 : 3400.0;
            if (avgEquip < fullThreshold) return "Force";
            return "Full-Buy";
        }

        static string MapWinReason(int reason) => reason switch
        {
            1 => "BombExploded",
            7 => "BombDefused",
            12 => "Time",
            8 or 9 => "Elimination",
            _ => "Unknown"
        };

        demo.Source1GameEvents.RoundFreezeEnd += _ =>
        {
            isFreezeTime = false;
            if (!IsLiveMatchState() || currentRound <= 0) return;
            CloseActivePause(demo.CurrentDemoTick.Value);
            int ctEquip = 0, tEquip = 0;
            int ctAlive = 0, tAlive = 0;
            int ctCashStart = 0, tCashStart = 0;
            int ctCashSpent = 0, tCashSpent = 0;

            var aliveSnapshots = new List<(ulong SteamId, int TeamNum, int CashStart, int CashSpent, int CashRemaining, int EquipValue, int CarryOver)>(10);

            foreach (var c in demo.Players)
            {
                var p = c.PlayerPawn;
                if (p is null || !p.IsAlive || (c.TeamNum != 2 && c.TeamNum != 3)) continue;
                int eq = p.CurrentEquipmentValue;
                int cashRem = c.InGameMoneyServices?.Account ?? 0;
                int cashSpent = c.InGameMoneyServices?.CashSpentThisRound ?? 0;
                int cashStart = roundStartCashByPlayer.TryGetValue(c.SteamID, out var cs) ? cs : cashRem + cashSpent;
                if (cashSpent <= 0 && cashStart > cashRem)
                    cashSpent = cashStart - cashRem;
                int carryOver = roundCarryOverEquipByPlayer.TryGetValue(c.SteamID, out var co) ? co : 0;

                if (c.TeamNum == 3)
                {
                    ctEquip += eq;
                    ctAlive++;
                    ctCashStart += cashStart;
                    ctCashSpent += cashSpent;
                }
                else
                {
                    tEquip += eq;
                    tAlive++;
                    tCashStart += cashStart;
                    tCashSpent += cashSpent;
                }

                if (c.SteamID != 0)
                    aliveSnapshots.Add((c.SteamID, c.TeamNum, cashStart, cashSpent, cashRem, eq, carryOver));
            }

            if (ctEquip > 0 || tEquip > 0 || ctAlive > 0 || tAlive > 0)
            {
                string ctBuy = ClassifyTeamBuy(currentRound, ctEquip, ctAlive, true);
                string tBuy = ClassifyTeamBuy(currentRound, tEquip, tAlive, false);
                currentRoundEconomyIndex = roundEconomies.Count;
                roundEconomies.Add(new RoundEconomyInfo(
                    Round: currentRound,
                    CtEquipValue: ctEquip,
                    TEquipValue: tEquip,
                    CtBuyType: ctBuy,
                    TBuyType: tBuy,
                    IsOvertime: currentRound >= 25,
                    WinnerSide: "",
                    WinReason: "Unknown",
                    CtAliveAtFreezeEnd: ctAlive,
                    TAliveAtFreezeEnd: tAlive,
                    CtCashStart: ctCashStart,
                    TCashStart: tCashStart,
                    CtCashSpent: ctCashSpent,
                    TCashSpent: tCashSpent,
                    CtSavedPlayers: 0,
                    TSavedPlayers: 0,
                    CtSavedEquipValue: 0,
                    TSavedEquipValue: 0,
                    CtLossStreak: ctLossStreak,
                    TLossStreak: tLossStreak));

                roundFreezeEconByPlayer.Clear();
                foreach (var snap in aliveSnapshots)
                {
                    string side = snap.TeamNum == 3 ? "CT" : "T";
                    string teamBuy = snap.TeamNum == 3 ? ctBuy : tBuy;
                    roundFreezeEconByPlayer[snap.SteamId] = (
                        side,
                        snap.CashStart,
                        snap.CashSpent,
                        snap.CashRemaining,
                        snap.EquipValue,
                        snap.CarryOver,
                        teamBuy);
                }
            }
        };

        demo.Source1GameEvents.RoundEnd += e =>
        {
            if (!IsLiveMatchState() || currentRound <= 0 || roundEndRecordedForCurrentRound) return;
            roundEndRecordedForCurrentRound = true;
            maxCompletedRound = Math.Max(maxCompletedRound, currentRound);
            int tick = demo.CurrentDemoTick.Value;
            CloseActivePause(tick);
            // CS2 TeamNumber: 2 = T, 3 = CT
            string winnerLabel = "Draw";
            if (e.Winner == 3)
            {
                ctScore++;
                ctLossStreak = 0;
                tLossStreak++;
                winnerLabel = "CT";
                if (clutchCandidateCt != 0)
                    playerClutchesWon[clutchCandidateCt] = playerClutchesWon.GetValueOrDefault(clutchCandidateCt) + 1;
            }
            else if (e.Winner == 2)
            {
                tScore++;
                tLossStreak = 0;
                ctLossStreak++;
                winnerLabel = "T";
                if (clutchCandidateT != 0)
                    playerClutchesWon[clutchCandidateT] = playerClutchesWon.GetValueOrDefault(clutchCandidateT) + 1;
            }

            string winReason = MapWinReason(e.Reason);
            int ctSavedPlayers = 0, tSavedPlayers = 0;
            int ctSavedEquip = 0, tSavedEquip = 0;
            var savedSids = new HashSet<ulong>();

            foreach (var c in demo.Players)
            {
                var p = c.PlayerPawn;
                if (p is null || !p.IsAlive) continue;
                if (e.Winner == 2 && c.TeamNum == 3)
                {
                    ctSavedPlayers++;
                    ctSavedEquip += p.CurrentEquipmentValue;
                    if (c.SteamID != 0) savedSids.Add(c.SteamID);
                }
                else if (e.Winner == 3 && c.TeamNum == 2)
                {
                    tSavedPlayers++;
                    tSavedEquip += p.CurrentEquipmentValue;
                    if (c.SteamID != 0) savedSids.Add(c.SteamID);
                }
            }

            if (currentRoundEconomyIndex >= 0 && currentRoundEconomyIndex < roundEconomies.Count)
            {
                roundEconomies[currentRoundEconomyIndex] = roundEconomies[currentRoundEconomyIndex] with
                {
                    WinnerSide = winnerLabel,
                    WinReason = winReason,
                    CtSavedPlayers = ctSavedPlayers,
                    TSavedPlayers = tSavedPlayers,
                    CtSavedEquipValue = ctSavedEquip,
                    TSavedEquipValue = tSavedEquip
                };
            }

            int rnd = Math.Max(1, currentRound);
            foreach (var kvp in roundFreezeEconByPlayer)
            {
                ulong sid = kvp.Key;
                var fe = kvp.Value;
                bool died = roundDeaths.Contains(sid);
                bool survivedOnLoss = !died && savedSids.Contains(sid);
                playerRoundEconomies.Add(new PlayerRoundEconomy(
                    Round: rnd,
                    SteamId: sid,
                    Side: fe.Side,
                    CashStart: fe.CashStart,
                    CashSpent: fe.CashSpent,
                    CashRemaining: fe.CashRemaining,
                    EquipValue: fe.EquipValue,
                    CarriedOverEquipValue: fe.CarriedOverEquipValue,
                    DamageDealt: roundDamageByPlayer.GetValueOrDefault(sid),
                    Kills: roundKillsByPlayer.GetValueOrDefault(sid),
                    Died: died,
                    SurvivedOnLoss: survivedOnLoss,
                    TeamBuyType: fe.TeamBuyType));
            }
            roundFreezeEconByPlayer.Clear();

            timelineEvents.Add(new MatchTimelineEvent
            {
                Round = rnd,
                Tick = tick,
                EventType = MatchEventType.RoundEnd,
                Summary = $"Round {rnd} won by {winnerLabel} (CT {ctScore} - {tScore} T)"
            });
        };

        demo.Source1GameEvents.BombPlanted += e =>
        {
            var p = e.Player;
            var pos = p?.PlayerPawn?.Origin ?? default;
            int tick = demo.CurrentDemoTick.Value;
            int rnd = Math.Max(1, currentRound);

            replayUtilities.Add(new ReplayUtilityEvent
            {
                Round = rnd,
                StartTick = tick,
                EndTick = tick + 2560, // 40s C4 timer at 64 tick
                UtilityType = UtilityType.Bomb,
                ThrowerSteamId = p?.SteamID ?? 0,
                ThrowerName = p?.PlayerName ?? "Terrorist",
                Side = 2,
                ThrowX = pos.X,
                ThrowY = pos.Y,
                LandX = pos.X,
                LandY = pos.Y
            });

            timelineEvents.Add(new MatchTimelineEvent
            {
                Round = rnd,
                Tick = tick,
                EventType = MatchEventType.BombPlant,
                ActorSteamId = p?.SteamID ?? 0,
                ActorName = p?.PlayerName ?? "Terrorist",
                Weapon = "c4",
                PosX = pos.X,
                PosY = pos.Y,
                Summary = $"{p?.PlayerName ?? "T"} planted the bomb"
            });
        };

        demo.Source1GameEvents.BombDefused += e =>
        {
            var p = e.Player;
            var pos = p?.PlayerPawn?.Origin ?? default;
            int tick = demo.CurrentDemoTick.Value;
            int rnd = Math.Max(1, currentRound);

            // End the active C4 timer at defuse tick
            for (int i = replayUtilities.Count - 1; i >= 0; i--)
            {
                if (replayUtilities[i].Round == rnd && replayUtilities[i].UtilityType == UtilityType.Bomb)
                {
                    replayUtilities[i] = replayUtilities[i] with { EndTick = tick };
                    break;
                }
            }

            timelineEvents.Add(new MatchTimelineEvent
            {
                Round = rnd,
                Tick = tick,
                EventType = MatchEventType.BombDefuse,
                ActorSteamId = p?.SteamID ?? 0,
                ActorName = p?.PlayerName ?? "Counter-Terrorist",
                Weapon = "defuser",
                PosX = pos.X,
                PosY = pos.Y,
                Summary = $"{p?.PlayerName ?? "CT"} defused the bomb"
            });
        };

        demo.Source1GameEvents.SmokegrenadeDetonate += e =>
        {
            var p = e.Player;
            var tPos = p?.PlayerPawn?.Origin ?? default;
            int tick = demo.CurrentDemoTick.Value;
            int rnd = Math.Max(1, currentRound);
            replayUtilities.Add(new ReplayUtilityEvent
            {
                Round = rnd,
                StartTick = tick,
                EndTick = tick + 1152, // 18s smoke duration
                UtilityType = UtilityType.Smoke,
                ThrowerSteamId = p?.SteamID ?? 0,
                ThrowerName = p?.PlayerName ?? "Player",
                Side = (byte)(p?.TeamNum ?? 2),
                ThrowX = tPos.X,
                ThrowY = tPos.Y,
                LandX = e.X,
                LandY = e.Y
            });
            timelineEvents.Add(new MatchTimelineEvent
            {
                Round = rnd,
                Tick = tick,
                EventType = MatchEventType.Utility,
                ActorSteamId = p?.SteamID ?? 0,
                ActorName = p?.PlayerName ?? "Player",
                Weapon = "smokegrenade",
                PosX = tPos.X,
                PosY = tPos.Y,
                TargetX = e.X,
                TargetY = e.Y,
                Summary = $"{p?.PlayerName ?? "Player"} popped a Smoke"
            });
        };

        demo.Source1GameEvents.InfernoStartburn += e =>
        {
            int tick = demo.CurrentDemoTick.Value;
            int rnd = Math.Max(1, currentRound);
            replayUtilities.Add(new ReplayUtilityEvent
            {
                Round = rnd,
                StartTick = tick,
                EndTick = tick + 448, // ~7s molotov burn
                UtilityType = UtilityType.Molotov,
                ThrowerSteamId = 0,
                ThrowerName = "Player",
                Side = 2,
                ThrowX = e.X,
                ThrowY = e.Y,
                LandX = e.X,
                LandY = e.Y
            });
            timelineEvents.Add(new MatchTimelineEvent
            {
                Round = rnd,
                Tick = tick,
                EventType = MatchEventType.Utility,
                Weapon = "molotov",
                PosX = e.X,
                PosY = e.Y,
                TargetX = e.X,
                TargetY = e.Y,
                Summary = "Molotov / Incendiary ignited"
            });
        };

        demo.Source1GameEvents.FlashbangDetonate += e =>
        {
            var p = e.Player;
            var tPos = p?.PlayerPawn?.Origin ?? default;
            int tick = demo.CurrentDemoTick.Value;
            int rnd = Math.Max(1, currentRound);
            replayUtilities.Add(new ReplayUtilityEvent
            {
                Round = rnd,
                StartTick = tick,
                EndTick = tick + 54, // ~0.85s visual pop
                UtilityType = UtilityType.Flashbang,
                ThrowerSteamId = p?.SteamID ?? 0,
                ThrowerName = p?.PlayerName ?? "Player",
                Side = (byte)(p?.TeamNum ?? 2),
                ThrowX = tPos.X,
                ThrowY = tPos.Y,
                LandX = e.X,
                LandY = e.Y
            });
            timelineEvents.Add(new MatchTimelineEvent
            {
                Round = rnd,
                Tick = tick,
                EventType = MatchEventType.Utility,
                ActorSteamId = p?.SteamID ?? 0,
                ActorName = p?.PlayerName ?? "Player",
                Weapon = "flashbang",
                PosX = tPos.X,
                PosY = tPos.Y,
                TargetX = e.X,
                TargetY = e.Y,
                Summary = $"{p?.PlayerName ?? "Player"} popped a Flashbang"
            });
        };

        demo.Source1GameEvents.HegrenadeDetonate += e =>
        {
            var p = e.Player;
            var tPos = p?.PlayerPawn?.Origin ?? default;
            int tick = demo.CurrentDemoTick.Value;
            int rnd = Math.Max(1, currentRound);
            replayUtilities.Add(new ReplayUtilityEvent
            {
                Round = rnd,
                StartTick = tick,
                EndTick = tick + 64, // 1.0s shockwave
                UtilityType = UtilityType.HeGrenade,
                ThrowerSteamId = p?.SteamID ?? 0,
                ThrowerName = p?.PlayerName ?? "Player",
                Side = (byte)(p?.TeamNum ?? 2),
                ThrowX = tPos.X,
                ThrowY = tPos.Y,
                LandX = e.X,
                LandY = e.Y
            });
            timelineEvents.Add(new MatchTimelineEvent
            {
                Round = rnd,
                Tick = tick,
                EventType = MatchEventType.Utility,
                ActorSteamId = p?.SteamID ?? 0,
                ActorName = p?.PlayerName ?? "Player",
                Weapon = "hegrenade",
                PosX = tPos.X,
                PosY = tPos.Y,
                TargetX = e.X,
                TargetY = e.Y,
                Summary = $"{p?.PlayerName ?? "Player"} detonated an HE Grenade"
            });
        };

        demo.Source1GameEvents.PlayerBlind += e =>
        {
            var attacker = e.Attacker;
            var victim = e.Player;
            if (victim is null || victim.SteamID == 0 || e.BlindDuration < 0.4f)
                return;

            int tick = demo.CurrentDemoTick.Value;
            int rnd = Math.Max(1, currentRound);
            ulong aSid = attacker?.SteamID ?? 0;
            string aName = attacker?.PlayerName ?? "Flashbang";
            string vName = victim.PlayerName ?? victim.SteamID.ToString();

            replayBlinds.Add(new ReplayBlindEvent
            {
                Round = rnd,
                VictimSteamId = victim.SteamID,
                VictimName = vName,
                AttackerSteamId = aSid,
                AttackerName = aName,
                StartTick = tick,
                EndTick = tick + (int)(e.BlindDuration * 64.0f),
                DurationSec = Math.Round(e.BlindDuration, 2)
            });

            if (e.BlindDuration >= 0.8f)
            {
                var aPos = attacker?.PlayerPawn?.Origin ?? default;
                var vPos = victim.PlayerPawn?.Origin ?? default;
                bool isTeam = attacker is not null && victim.SteamID != aSid && victim.TeamNum == attacker.TeamNum;
                timelineEvents.Add(new MatchTimelineEvent
                {
                    Round = rnd,
                    Tick = tick,
                    EventType = MatchEventType.Utility,
                    ActorSteamId = aSid,
                    ActorName = aName,
                    TargetSteamId = victim.SteamID,
                    TargetName = vName,
                    Weapon = "flashbang",
                    PosX = aPos.X,
                    PosY = aPos.Y,
                    TargetX = vPos.X,
                    TargetY = vPos.Y,
                    Summary = $"{aName} blinded {vName} ({e.BlindDuration:0.0}s){(isTeam ? " [TEAM]" : "")}"
                });
            }

            if (attacker is null || aSid == 0)
                return;
            if (victim.SteamID == aSid)
            {
                selfFlashCount[aSid] = selfFlashCount.GetValueOrDefault(aSid) + 1;
            }
            else if (victim.TeamNum == attacker.TeamNum)
            {
                teamFlashCount[aSid] = teamFlashCount.GetValueOrDefault(aSid) + 1;
            }
            else
            {
                blindEnemyCount[aSid] = blindEnemyCount.GetValueOrDefault(aSid) + 1;
                blindEnemySec[aSid] = blindEnemySec.GetValueOrDefault(aSid) + e.BlindDuration;
            }
        };

        demo.Source1GameEvents.WeaponFire += e =>
        {
            SampleAllPlayers();
            if (isFreezeTime || currentRound <= 0)
                return;

            var player = e.Player;
            var pawn = player?.PlayerPawn;
            if (player is null || pawn is null || player.SteamID == 0)
                return;

            if (!WeaponMetadata.IsTrackableFirearm(e.Weapon))
                return;

            ulong sid = player.SteamID;
            int tick = demo.CurrentDemoTick.Value;
            string weapon = WeaponMetadata.NormalizeWeaponName(e.Weapon);

            bool isFirstShot = !lastShotTickByPlayer.TryGetValue(sid, out int prevTick) || (tick - prevTick) >= DuelResetTicks;
            if (isFirstShot && burstShotCountByPlayer.TryGetValue(sid, out int prevBurstCount) && prevBurstCount > 0)
            {
                if (prevBurstCount == 1) tapCountByPlayer[sid] = tapCountByPlayer.GetValueOrDefault(sid) + 1;
                else if (prevBurstCount <= 4) burstCountByPlayer[sid] = burstCountByPlayer.GetValueOrDefault(sid) + 1;
                else sprayCountByPlayer[sid] = sprayCountByPlayer.GetValueOrDefault(sid) + 1;
                burstShotCountByPlayer[sid] = 1;
            }
            else
            {
                burstShotCountByPlayer[sid] = burstShotCountByPlayer.GetValueOrDefault(sid) + 1;
            }
            lastShotTickByPlayer[sid] = tick;
            lastFireTickForReplay[sid] = tick;

            var vel = pawn.Velocity;
            double speedXY = Math.Sqrt((double)vel.X * vel.X + (double)vel.Y * vel.Y);
            double maxSpeed = WeaponMetadata.GetMaxSpeed(weapon);
            double speedRatio = maxSpeed > 0 ? speedXY / maxSpeed : 0.0;
            bool above34 = speedRatio > WeaponMetadata.CounterStrafeThresholdRatio;

            var origin = pawn.Origin;
            bool crouched = (pawn.Flags & 2) != 0;
            bool airborne = (pawn.Flags & 1) == 0;
            int lossStreak = player.TeamNum == 3 ? ctLossStreak : tLossStreak;

            int shotIdx = allShots.Count;
            allShots.Add(new ShotEvent
            {
                Round = Math.Max(1, currentRound),
                Tick = tick,
                SteamId = sid,
                Weapon = weapon,
                SpeedXY = Math.Round(speedXY, 1),
                MaxWeaponSpeed = maxSpeed,
                SpeedRatio = Math.Round(speedRatio, 3),
                IsAbove34Pct = above34,
                IsFirstShotInDuel = false, // Promoted to true only when enemy is truly visible or combat is confirmed
                IsCrouched = crouched,
                IsAirborne = airborne,
                DidHit = false,
                WasHeadshot = false,
                PosX = origin.X,
                PosY = origin.Y,
                PosZ = origin.Z,
                LossStreak = lossStreak
            });

            // Only count as a duel/engagement if enemy is actually visible (EntitySpottedState) or confirmed by combat
            if (isFirstShot)
            {
                var eye = pawn.EyeAngles;
                var visibleTarget = FindClosestVisibleEnemyInCone(
                    demo, player, origin, eye.Pitch, eye.Yaw,
                    maxConeDeg: 15.0, maxDist: 2800f, tick: tick, lastVisibleTick: lastVisibleTick);

                bool hasFlick = false;
                double overshoot = 0, yawDelta = 0, pitchDelta = 0;
                var cls = FlickClassification.OnTarget;
                ulong targetSid = 0;
                string targetName = string.Empty;
                float tx = 0, ty = 0;

                if (visibleTarget is not null)
                {
                    var tOrigin = visibleTarget.Origin;
                    var targetCtrl = visibleTarget.Controller;
                    targetSid = targetCtrl?.SteamID ?? 0;
                    targetName = targetCtrl?.PlayerName ?? "Enemy";
                    tx = tOrigin.X;
                    ty = tOrigin.Y;

                    if (history.TryGetClosestSample(sid, tick - TicksPer100Ms, 4, out var preSample))
                    {
                        float shooterEyeZ = origin.Z + (crouched ? 46f : 64f);
                        float targetHeadZ = tOrigin.Z + ((visibleTarget.Flags & 2) != 0 ? 46f : 64f);

                        var (idealPitch, idealYaw) = TickHistoryBuffer.ComputeIdealAngles(
                            origin.X, origin.Y, shooterEyeZ,
                            tOrigin.X, tOrigin.Y, targetHeadZ);

                        (overshoot, cls, yawDelta, pitchDelta) = TickHistoryBuffer.EvaluateFlick(
                            preSample.Pitch, preSample.Yaw,
                            eye.Pitch, eye.Yaw,
                            idealPitch, idealYaw);
                        hasFlick = true;
                    }
                }

                pendingEngagements.Add(new PendingEngagement
                {
                    FireTick = tick,
                    Round = Math.Max(1, currentRound),
                    SteamId = sid,
                    ShooterName = player.PlayerName ?? sid.ToString(),
                    TargetSteamId = targetSid,
                    TargetName = targetName,
                    Weapon = weapon,
                    FirePitch = eye.Pitch,
                    FireYaw = eye.Yaw,
                    ShooterX = origin.X,
                    ShooterY = origin.Y,
                    TargetX = tx,
                    TargetY = ty,
                    SpeedRatio = Math.Round(speedRatio, 3),
                    IsAbove34Pct = above34,
                    YawDelta100ms = yawDelta,
                    PitchDelta100ms = pitchDelta,
                    OvershootDeg = overshoot,
                    Classification = cls,
                    HasFlick = hasFlick,
                    IsConfirmed = visibleTarget is not null, // True visibility immediately confirms; otherwise waits for combat hit/kill
                    DidHit = false,
                    LossStreak = lossStreak,
                    ShotIndex = shotIdx
                });
            }
        };

        demo.Source1GameEvents.PlayerHurt += e =>
        {
            var attacker = e.Attacker;
            if (attacker is null || attacker.SteamID == 0 || !IsLiveMatchState() || currentRound <= 0) return;

            int tick = demo.CurrentDemoTick.Value;
            ulong sid = attacker.SteamID;
            bool hs = e.Hitgroup == 1; // HITGROUP_HEAD

            if (e.Player is not null && e.Player.TeamNum != attacker.TeamNum && e.DmgHealth > 0)
            {
                int dmg = Math.Clamp(e.DmgHealth, 0, 100);
                playerDamage[sid] = playerDamage.GetValueOrDefault(sid) + dmg;
                roundDamageByPlayer[sid] = roundDamageByPlayer.GetValueOrDefault(sid) + dmg;
            }

            // Mark matching recent shot (within 2 ticks) as a hit
            for (int i = allShots.Count - 1; i >= Math.Max(0, allShots.Count - 16); i--)
            {
                var s = allShots[i];
                if (s.SteamId == sid && Math.Abs(tick - s.Tick) <= 2)
                {
                    allShots[i] = s with { DidHit = true, WasHeadshot = s.WasHeadshot || hs };
                    break;
                }
            }

            var victim = e.Player;
            foreach (var pe in pendingEngagements)
            {
                if (pe.SteamId == sid && Math.Abs(tick - pe.FireTick) <= 48 && victim is not null && victim.TeamNum != attacker.TeamNum)
                {
                    pe.IsConfirmed = true;
                    if (Math.Abs(tick - pe.FireTick) <= 2) pe.DidHit = true;
                    if (pe.TargetSteamId == 0)
                    {
                        pe.TargetSteamId = victim.SteamID;
                        pe.TargetName = victim.PlayerName ?? victim.SteamID.ToString();
                        var vp = victim.PlayerPawn?.Origin ?? default;
                        pe.TargetX = vp.X;
                        pe.TargetY = vp.Y;
                    }
                }
                else if (victim is not null && pe.SteamId == victim.SteamID && Math.Abs(tick - pe.FireTick) <= 48 && attacker.TeamNum != victim.TeamNum)
                {
                    // Shooter was actively taking fire from an enemy -> real combat exchange
                    pe.IsConfirmed = true;
                    if (pe.TargetSteamId == 0)
                    {
                        pe.TargetSteamId = sid;
                        pe.TargetName = attacker.PlayerName ?? sid.ToString();
                        var ap = attacker.PlayerPawn?.Origin ?? default;
                        pe.TargetX = ap.X;
                        pe.TargetY = ap.Y;
                    }
                }
            }

            // Compute Time-to-Damage (TTD) from sight window when damaging an enemy with a firearm
            if (victim is not null && victim.SteamID != 0 && victim.TeamNum != attacker.TeamNum &&
                WeaponMetadata.IsTrackableFirearm(e.Weapon))
            {
                var key = (sid, victim.SteamID);
                if (sightWindows.TryGetValue(key, out var win) && (tick - win.LastTick) <= 32)
                {
                    double ttdMs = (tick - win.FirstTick) * (1000.0 / 64.0);
                    if (ttdMs is >= 100.0 and <= 1500.0)
                    {
                        if (!ttdSamplesByPlayer.TryGetValue(sid, out var list))
                        {
                            list = new List<double>();
                            ttdSamplesByPlayer[sid] = list;
                        }
                        list.Add(ttdMs);
                    }
                    sightWindows.Remove(key); // Count only first damage in this engagement
                }
            }
        };

        demo.Source1GameEvents.PlayerDeath += e =>
        {
            SampleAllPlayers();

            var victim = e.Player;
            var attacker = e.Attacker;
            if (victim is null || victim.SteamID == 0 || !IsLiveMatchState() || currentRound <= 0) return;

            bool isOpening = !openingDuelRecordedThisRound;
            openingDuelRecordedThisRound = true;

            ulong victimSid = victim.SteamID;
            ulong attackerSid = attacker?.SteamID ?? 0;

            roundParticipants.Add(victimSid);
            roundDeaths.Add(victimSid);
            playerDeaths[victimSid] = playerDeaths.GetValueOrDefault(victimSid) + 1;
            if (attackerSid != 0 && attackerSid != victimSid)
            {
                playerKills[attackerSid] = playerKills.GetValueOrDefault(attackerSid) + 1;
                roundKillsByPlayer[attackerSid] = roundKillsByPlayer.GetValueOrDefault(attackerSid) + 1;
                roundParticipants.Add(attackerSid);
                roundKillOrAssist.Add(attackerSid);
            }

            var assister = e.Assister;
            if (assister is not null && assister.SteamID != 0 && assister.SteamID != victimSid && assister.SteamID != attackerSid && assister.TeamNum != victim.TeamNum)
            {
                ulong assistSid = assister.SteamID;
                playerAssists[assistSid] = playerAssists.GetValueOrDefault(assistSid) + 1;
                if (e.Assistedflash)
                    playerFlashAssists[assistSid] = playerFlashAssists.GetValueOrDefault(assistSid) + 1;
                roundParticipants.Add(assistSid);
                roundKillOrAssist.Add(assistSid);
            }

            // Detect 1vX clutch situations after this death
            int aliveCtCount = 0;
            int aliveTCount = 0;
            ulong lastCtSid = 0;
            ulong lastTSid = 0;
            foreach (var pl in demo.Players)
            {
                if (pl.SteamID == 0 || pl.SteamID == victimSid) continue;
                if (pl.PlayerPawn is not { IsAlive: true }) continue;
                if (pl.TeamNum == 3) { aliveCtCount++; lastCtSid = pl.SteamID; }
                else if (pl.TeamNum == 2) { aliveTCount++; lastTSid = pl.SteamID; }
            }
            if (clutchCandidateCt == 0 && aliveCtCount == 1 && aliveTCount >= 1)
                clutchCandidateCt = lastCtSid;
            if (clutchCandidateT == 0 && aliveTCount == 1 && aliveCtCount >= 1)
                clutchCandidateT = lastTSid;

            var vPos = victim.PlayerPawn?.Origin ?? default;
            var aPos = attacker?.PlayerPawn?.Origin ?? default;
            int tick = demo.CurrentDemoTick.Value;
            string weapon = WeaponMetadata.NormalizeWeaponName(e.Weapon);
            int round = Math.Max(1, currentRound);

            // Track trade kills (within 3.5s = 224 ticks of a teammate dying to this victim)
            if (attacker is not null && attackerSid != 0 && attackerSid != victimSid)
            {
                bool wasTrade = false;
                for (int rdi = 0; rdi < recentDeathsThisRound.Count; rdi++)
                {
                    var rd = recentDeathsThisRound[rdi];
                    if (rd.VictimTeam == attacker.TeamNum && rd.KillerSid == victimSid && (tick - rd.Tick) <= 224)
                    {
                        wasTrade = true;
                        roundTradedVictims.Add(rd.VictimSid);
                    }
                }

                if (wasTrade)
                    tradeKillCount[attackerSid] = tradeKillCount.GetValueOrDefault(attackerSid) + 1;
                else
                    untradedDeathCount[victimSid] = untradedDeathCount.GetValueOrDefault(victimSid) + 1;
            }

            // Record pre-death snapshotted unused utility value (Weapons is already empty on PlayerDeath)
            int wasted = lastKnownUtilityValue.GetValueOrDefault(victimSid);
            if (wasted > 0)
                unusedUtilOnDeath[victimSid] = unusedUtilOnDeath.GetValueOrDefault(victimSid) + wasted;
            lastKnownUtilityValue[victimSid] = 0;

            recentDeathsThisRound.Add((tick, victimSid, attackerSid, victim.TeamNum));

            // Emit Kill timeline event for live replay log
            string killerName = attacker?.PlayerName ?? "World";
            string victimName = victim.PlayerName ?? victimSid.ToString();
            timelineEvents.Add(new MatchTimelineEvent
            {
                Round = round,
                Tick = tick,
                EventType = MatchEventType.Kill,
                ActorSteamId = attackerSid,
                ActorName = killerName,
                TargetSteamId = victimSid,
                TargetName = victimName,
                Weapon = weapon,
                PosX = aPos.X,
                PosY = aPos.Y,
                TargetX = vPos.X,
                TargetY = vPos.Y,
                WasHeadshot = e.Headshot,
                IsOpeningDuel = isOpening,
                Summary = $"{killerName} killed {victimName} with {WeaponMetadata.GetDisplayName(weapon)}{(e.Headshot ? " [HS]" : "")}{(isOpening ? " [OPENING]" : "")}"
            });

            // Record death perspective for victim
            string victimSide = victim.TeamNum == 3 ? "CT" : "T";
            allDuels.Add(new DuelEvent
            {
                Round = round,
                Tick = tick,
                MapName = mapName,
                Side = victimSide,
                IsOpeningDuel = isOpening,
                Won = false,
                PlayerSteamId = victimSid,
                EnemySteamId = attackerSid,
                Weapon = weapon,
                PlayerX = vPos.X,
                PlayerY = vPos.Y,
                PlayerZ = vPos.Z,
                EnemyX = aPos.X,
                EnemyY = aPos.Y,
                EnemyZ = aPos.Z,
                LossStreak = victim.TeamNum == 3 ? ctLossStreak : tLossStreak
            });

            // Record kill perspective for attacker
            if (attacker is not null && attackerSid != 0 && attackerSid != victimSid)
            {
                string attackerSide = attacker.TeamNum == 3 ? "CT" : "T";
                allDuels.Add(new DuelEvent
                {
                    Round = round,
                    Tick = tick,
                    MapName = mapName,
                    Side = attackerSide,
                    IsOpeningDuel = isOpening,
                    Won = true,
                    PlayerSteamId = attackerSid,
                    EnemySteamId = victimSid,
                    Weapon = weapon,
                    PlayerX = aPos.X,
                    PlayerY = aPos.Y,
                    PlayerZ = aPos.Z,
                    EnemyX = vPos.X,
                    EnemyY = vPos.Y,
                    EnemyZ = vPos.Z,
                    LossStreak = attacker.TeamNum == 3 ? ctLossStreak : tLossStreak
                });
            }
        };

        // Parse the demo stream tick-by-tick using DemoFile.Net reader
        if (demoStream.CanSeek) demoStream.Position = 0;
        var reader = DemoFileReader.Create(demo, demoStream);
        await reader.StartReadingAsync(ct);

        if (!string.IsNullOrWhiteSpace(demo.FileHeader?.MapName))
            mapName = demo.FileHeader.MapName;

        int tickCounter = 0;
        int sampleStride = decodeVoiceInMemory ? 4 : 2;
        while (await reader.MoveNextAsync(ct))
        {
            tickCounter++;
            if (tickCounter % sampleStride == 0)
                SampleAllPlayers();

            if (progress is not null && tickCounter % 4000 == 0 && demoStream.CanSeek && demoStream.Length > 0)
            {
                progress.Report((double)demoStream.Position / demoStream.Length * 100.0);
                if (yieldCallback is not null && tickCounter % 24000 == 0)
                    await yieldCallback();
            }
        }

        if (!string.IsNullOrWhiteSpace(demo.ServerInfo?.MapName))
            mapName = demo.ServerInfo.MapName;

        FlushCurrentReplayRound(demo.CurrentDemoTick.Value);
        CloseActivePause(demo.CurrentDemoTick.Value);

        // Reconcile final team scores with authoritative server team entities when available
        int serverCtScore = demo.TeamCounterTerrorist?.Score ?? 0;
        int serverTScore = demo.TeamTerrorist?.Score ?? 0;
        if (serverCtScore + serverTScore > 0)
        {
            ctScore = serverCtScore;
            tScore = serverTScore;
        }

        // Flush remaining confirmed engagements
        foreach (var pe in pendingEngagements)
        {
            if (!pe.IsConfirmed) continue;
            if (pe.ShotIndex >= 0 && pe.ShotIndex < allShots.Count)
                allShots[pe.ShotIndex] = allShots[pe.ShotIndex] with { IsFirstShotInDuel = true };
            if (pe.HasFlick)
            {
                allFlicks.Add(new FlickEvent
                {
                    Round = pe.Round,
                    Tick = pe.FireTick,
                    SteamId = pe.SteamId,
                    Weapon = pe.Weapon,
                    YawDelta100ms = pe.YawDelta100ms,
                    PitchDelta100ms = pe.PitchDelta100ms,
                    OvershootDeg = pe.OvershootDeg,
                    MicroCorrectionDeg = 0,
                    Classification = pe.Classification,
                    DidHit = pe.DidHit,
                    LossStreak = pe.LossStreak
                });
            }
        }

        // Backfill mapName on duels in case ServerInfo arrived after round 1
        for (int i = 0; i < allDuels.Count; i++)
        {
            if (allDuels[i].MapName != mapName)
                allDuels[i] = allDuels[i] with { MapName = mapName };
        }

        int totalMatchRounds = Math.Max(1, Math.Max(maxCompletedRound > 0 ? maxCompletedRound : currentRound, ctScore + tScore));
        var players = playerNames
            .Select(kvp =>
            {
                ulong sid = kvp.Key;
                int rPlayed = playerRoundsPlayed.GetValueOrDefault(sid);
                if (rPlayed <= 0) rPlayed = totalMatchRounds;
                return new ParsedPlayerInfo(
                    sid,
                    kvp.Value,
                    playerKills.GetValueOrDefault(sid),
                    playerDeaths.GetValueOrDefault(sid),
                    playerAssists.GetValueOrDefault(sid),
                    playerFlashAssists.GetValueOrDefault(sid),
                    playerDamage.GetValueOrDefault(sid),
                    playerKastRounds.GetValueOrDefault(sid),
                    rPlayed,
                    playerClutchesWon.GetValueOrDefault(sid),
                    playerLastTeam.GetValueOrDefault(sid));
            })
            .OrderByDescending(p => p.Kills)
            .ToList();

        // Pick target player: user's configured SteamID64 if present in match, else top fragger
        ulong targetSteamId = preferredSteamId is > 0 && playerNames.ContainsKey(preferredSteamId.Value)
            ? preferredSteamId.Value
            : players.FirstOrDefault()?.SteamId ?? 0UL;

        string targetName = targetSteamId != 0 && playerNames.TryGetValue(targetSteamId, out var tn)
            ? tn
            : "Unknown";

        // Determine true Win/Loss/Draw relative to target player's final team
        string matchResult = "Draw";
        if (ctScore != tScore)
        {
            if (targetSteamId != 0 && playerLastTeam.TryGetValue(targetSteamId, out int team))
            {
                bool won = (team == 3 && ctScore > tScore) || (team == 2 && tScore > ctScore);
                matchResult = won ? "Win" : "Loss";
            }
            else
            {
                matchResult = $"{ctScore}-{tScore}";
            }
        }

        // Store events for ALL players in the demo so per-player detailed stats are available for everyone
        string source = DetectMatchSource(sourceHint, demo.FileHeader?.ServerName);
        progress?.Report(100.0);

        return new ParsedMatchBundle
        {
            Match = new MatchRecord
            {
                FileHash = fileHash,
                FilePath = sourceHint,
                FileName = fileName,
                MapName = mapName,
                Source = source,
                PlayedAt = playedAtUtc,
                ParsedAt = DateTime.UtcNow,
                TotalRounds = totalMatchRounds,
                TargetSteamId = targetSteamId,
                TargetPlayerName = targetName,
                ScoreCt = ctScore,
                ScoreT = tScore,
                MatchResult = matchResult,
                IsSynthetic = false
            },
            Shots = allShots,
            Flicks = allFlicks,
            Duels = allDuels,
            Players = players,
            ReplayRounds = replayRounds,
            TimelineEvents = timelineEvents,
            ReplayUtilities = replayUtilities,
            ReplayBlinds = replayBlinds,
            ChatMessages = chatMessages,
            VoiceSegments = voiceSegments,
            RoundHabits = roundHabits,
            RoundEconomies = roundEconomies,
            PlayerRoundEconomies = playerRoundEconomies,
            PauseSegments = pauseSegments
        };
    }

    /// <summary>
    /// Checks CS2's server-replicated EntitySpottedState bitmask to verify whether the observer
    /// actually has line-of-sight to the enemy pawn (eliminates through-wall false positives).
    /// </summary>
    private static bool IsEnemyVisibleTo(CCSPlayerController observer, CCSPlayerPawn enemyPawn)
    {
        var spotted = enemyPawn.EntitySpottedState;
        if (spotted is null) return false;

        int slot = (int)observer.EntityIndex.Value - 1;
        if (slot < 0 || slot >= 64) return false;

        var mask = spotted.SpottedByMask;
        int word = slot / 32;
        if (word >= mask.Length) return false;

        return (mask[word] & (1u << (slot % 32))) != 0;
    }

    private static CCSPlayerPawn? FindClosestVisibleEnemyInCone(
        CsDemoParser demo,
        CCSPlayerController shooter,
        Vector shooterOrigin,
        float shooterPitch,
        float shooterYaw,
        double maxConeDeg,
        float maxDist,
        int tick,
        Dictionary<(ulong Observer, ulong Enemy), int> lastVisibleTick)
    {
        CCSPlayerPawn? best = null;
        double bestAngle = maxConeDeg;
        float maxDistSq = maxDist * maxDist;

        foreach (var other in demo.Players)
        {
            if (other.SteamID == 0 || other.SteamID == shooter.SteamID) continue;
            if (other.TeamNum == shooter.TeamNum) continue;

            var pawn = other.PlayerPawn;
            if (pawn is null || !pawn.IsAlive) continue;

            // Require true server-side visibility now or within the last 16 ticks (~250ms peek grace)
            bool visibleNow = IsEnemyVisibleTo(shooter, pawn);
            bool visibleRecently = !visibleNow
                && lastVisibleTick.TryGetValue((shooter.SteamID, other.SteamID), out int visTick)
                && (tick - visTick) <= 16;

            if (!visibleNow && !visibleRecently)
                continue;

            var targetOrigin = pawn.Origin;
            float dx = targetOrigin.X - shooterOrigin.X;
            float dyDist = targetOrigin.Y - shooterOrigin.Y;
            float dz = targetOrigin.Z - shooterOrigin.Z;
            if (dx * dx + dyDist * dyDist + dz * dz > maxDistSq)
                continue;

            var (idealPitch, idealYaw) = TickHistoryBuffer.ComputeIdealAngles(
                shooterOrigin.X, shooterOrigin.Y, shooterOrigin.Z + 60f,
                targetOrigin.X, targetOrigin.Y, targetOrigin.Z + 60f);

            double dy = TickHistoryBuffer.NormalizeAngleDeg(shooterYaw - idealYaw);
            double dp = TickHistoryBuffer.NormalizeAngleDeg(shooterPitch - idealPitch);
            double angDist = Math.Sqrt(dy * dy + dp * dp);

            if (angDist < bestAngle)
            {
                bestAngle = angDist;
                best = pawn;
            }
        }

        return best;
    }

    private static string DetectMatchSource(string path, string? serverName)
    {
        var combined = $"{path} {serverName}".ToLowerInvariant();
        if (combined.Contains("faceit")) return "Faceit";
        if (combined.Contains("valve") || combined.Contains("match730")) return "Premier";
        if (combined.Contains("esea")) return "ESEA";
        return "Local";
    }
}
