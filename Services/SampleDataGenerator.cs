using System;
using System.Collections.Generic;
using System.Linq;
using cs2Analyzer.Models;
using cs2Analyzer.Parsing;

namespace cs2Analyzer.Services;

/// <summary>
/// Generates realistic multi-player synthetic CS2 match analytics + 2D top-down live playback
/// frames and interactive timeline events so users can explore every tab immediately.
/// </summary>
public static class SampleDataGenerator
{
    public const ulong SampleSteamId = 76561198012345678UL;

    private sealed record PlayerProfile(
        ulong SteamId,
        string Name,
        double NormalFailRate,
        double TiltFailRate,
        double FlickBiasDeg,
        double BaseWinChance,
        double HsChance,
        string FavoriteWeapon);

    private static readonly PlayerProfile[] Profiles =
    {
        new(SampleSteamId, "You (Sample)", 0.23, 0.45, 0.70, 0.56, 0.48, "ak47"),
        new(SampleSteamId + 1, "m0NESY_Clone", 0.14, 0.21, 0.10, 0.65, 0.54, "awp"),
        new(SampleSteamId + 2, "Entry_Vuk", 0.34, 0.54, 1.35, 0.51, 0.44, "ak47"),
        new(SampleSteamId + 3, "Anchor_Milos", 0.18, 0.26, -0.75, 0.54, 0.52, "m4a1_silencer"),
        new(SampleSteamId + 4, "IGL_Stefan", 0.28, 0.36, -0.20, 0.47, 0.41, "m4a1"),
    };

    private static readonly string[] EnemyNames = { "donk_bot", "ropz_bot", "zywoo_bot", "b1t_bot", "karrigan_bot" };

    public static List<ParsedMatchBundle> GenerateSampleMatches()
    {
        var rng = new Random(1337);
        var mapRegistry = new MapRegistryService();
        var bundles = new List<ParsedMatchBundle>();

        var configs = new (string Map, string Source, int Ct, int T, string Result, int DaysAgo)[]
        {
            ("de_mirage", "Faceit", 13, 9, "Win", 6),
            ("de_inferno", "Premier", 11, 13, "Loss", 5),
            ("de_mirage", "Faceit", 13, 10, "Win", 4),
            ("de_dust2", "Premier", 8, 13, "Loss", 3),
            ("de_ancient", "Faceit", 13, 7, "Win", 2),
            ("de_mirage", "Premier", 16, 14, "Win", 1),
        };

        var weapons = new[] { "ak47", "m4a1_silencer", "m4a1", "deagle", "awp", "usp_silencer", "mp9" };

        for (int i = 0; i < configs.Length; i++)
        {
            var cfg = configs[i];
            var mapMeta = mapRegistry.GetMap(cfg.Map);
            int totalRounds = cfg.Ct + cfg.T;
            var shots = new List<ShotEvent>();
            var flicks = new List<FlickEvent>();
            var duels = new List<DuelEvent>();
            var replayRounds = new List<ReplayRoundData>();
            var timelineEvents = new List<MatchTimelineEvent>();
            var replayUtilities = new List<ReplayUtilityEvent>();
            var replayBlinds = new List<ReplayBlindEvent>();
            var chatMessages = new List<MatchChatMessage>();
            var voiceSegments = new List<MatchVoiceSegment>();
            var roundHabits = new List<PlayerRoundHabit>();

            var killsByPlayer = new Dictionary<ulong, int>();
            var deathsByPlayer = new Dictionary<ulong, int>();
            foreach (var p in Profiles)
            {
                killsByPlayer[p.SteamId] = 0;
                deathsByPlayer[p.SteamId] = 0;
            }

            int lossStreak = 0;
            int simCt = 0, simT = 0;

            for (int r = 1; r <= totalRounds; r++)
            {
                bool isTilted = lossStreak >= 3;
                string side = r <= 12 ? "CT" : "T";
                byte teamByte = side == "CT" ? (byte)3 : (byte)2;
                byte enemyByte = side == "CT" ? (byte)2 : (byte)3;
                int baseTick = r * 6400;
                int roundDurationTicks = 2400; // ~37.5 seconds of action per round

                timelineEvents.Add(new MatchTimelineEvent
                {
                    Round = r,
                    Tick = baseTick,
                    EventType = MatchEventType.RoundStart,
                    Summary = $"Round {r} started (CT {simCt} - {simT} T)"
                });

                var openingIdx = rng.Next(Profiles.Length);

                // Build smooth 5v5 paths for live 2D playback
                var ctSpawn = FindCallout(mapMeta, "CT Spawn");
                var tSpawn = FindCallout(mapMeta, "T Spawn");
                var targetSite = FindCallout(mapMeta, rng.NextDouble() < 0.55 ? "A Site" : "B Site");
                var midSpot = FindCallout(mapMeta, "Mid");

                var teamStart = side == "CT" ? ctSpawn : tSpawn;
                var enemyStart = side == "CT" ? tSpawn : ctSpawn;

                var teamWaypoints = new (float X, float Y)[Profiles.Length][];
                var enemyWaypoints = new (float X, float Y)[5][];
                var teamDeathTick = new int[Profiles.Length];
                var enemyDeathTick = new int[5];

                for (int k = 0; k < Profiles.Length; k++)
                {
                    var midPt = PickHotspot(cfg.Map, rng);
                    var endPt = k < 3 ? Jitter(targetSite, 240, rng) : Jitter(midSpot, 260, rng);
                    teamWaypoints[k] = new[] { Jitter(teamStart, 180, rng), midPt, endPt };
                    teamDeathTick[k] = int.MaxValue;
                }
                for (int k = 0; k < 5; k++)
                {
                    var midPt = PickHotspot(cfg.Map, rng);
                    var endPt = k < 3 ? Jitter(targetSite, 260, rng) : Jitter(midSpot, 260, rng);
                    enemyWaypoints[k] = new[] { Jitter(enemyStart, 180, rng), midPt, endPt };
                    enemyDeathTick[k] = int.MaxValue;
                }

                var firingTicks = new Dictionary<ulong, List<int>>();

                for (int pIdx = 0; pIdx < Profiles.Length; pIdx++)
                {
                    var p = Profiles[pIdx];
                    firingTicks[p.SteamId] = new List<int>();
                    int shotsThisRound = rng.Next(1, 4);

                    for (int s = 0; s < shotsThisRound; s++)
                    {
                        string w = rng.NextDouble() < 0.45 ? p.FavoriteWeapon : weapons[rng.Next(weapons.Length)];
                        double maxSpd = WeaponMetadata.GetMaxSpeed(w);

                        double failChance = isTilted ? p.TiltFailRate : p.NormalFailRate;
                        bool movingTooFast = rng.NextDouble() < failChance;
                        double speedRatio = movingTooFast
                            ? 0.35 + rng.NextDouble() * 0.55
                            : rng.NextDouble() * 0.33;
                        double speedXY = speedRatio * maxSpd;
                        bool didHit = rng.NextDouble() < (movingTooFast ? 0.24 : 0.62);
                        bool hs = didHit && rng.NextDouble() < p.HsChance;

                        int shotTick = baseTick + 420 + s * 460 + rng.Next(20, 140);
                        float frac = Math.Clamp((float)(shotTick - baseTick) / roundDurationTicks, 0f, 1f);
                        var (px, py) = SamplePath(teamWaypoints[pIdx], frac);
                        var (ex, ey) = SamplePath(enemyWaypoints[pIdx], frac);
                        firingTicks[p.SteamId].Add(shotTick);

                        shots.Add(new ShotEvent
                        {
                            Round = r,
                            Tick = shotTick,
                            SteamId = p.SteamId,
                            Weapon = w,
                            SpeedXY = Math.Round(speedXY, 1),
                            MaxWeaponSpeed = maxSpd,
                            SpeedRatio = Math.Round(speedRatio, 3),
                            IsAbove34Pct = speedRatio > WeaponMetadata.CounterStrafeThresholdRatio,
                            IsFirstShotInDuel = true,
                            IsCrouched = rng.NextDouble() < 0.22,
                            IsAirborne = rng.NextDouble() < 0.03,
                            DidHit = didHit,
                            WasHeadshot = hs,
                            PosX = px,
                            PosY = py,
                            PosZ = 0f,
                            LossStreak = lossStreak
                        });

                        double overshoot = 0;
                        if (rng.NextDouble() < 0.72)
                        {
                            double bias = isTilted ? p.FlickBiasDeg * 1.45 : p.FlickBiasDeg;
                            overshoot = Math.Round((rng.NextDouble() * 3.6 - 1.8) + bias, 2);
                            var cls = overshoot > 0.5
                                ? FlickClassification.Overflick
                                : overshoot < -0.5
                                    ? FlickClassification.Underflick
                                    : FlickClassification.OnTarget;

                            flicks.Add(new FlickEvent
                            {
                                Round = r,
                                Tick = shotTick,
                                SteamId = p.SteamId,
                                Weapon = w,
                                YawDelta100ms = Math.Round(rng.NextDouble() * 24.0 - 12.0, 2),
                                PitchDelta100ms = Math.Round(rng.NextDouble() * 6.0 - 3.0, 2),
                                OvershootDeg = overshoot,
                                MicroCorrectionDeg = Math.Round(Math.Abs(overshoot) * (0.4 + rng.NextDouble() * 0.5), 2),
                                Classification = cls,
                                DidHit = didHit,
                                LossStreak = lossStreak
                            });
                        }

                        if (s == 0)
                        {
                            timelineEvents.Add(new MatchTimelineEvent
                            {
                                Round = r,
                                Tick = shotTick,
                                EventType = MatchEventType.Engagement,
                                ActorSteamId = p.SteamId,
                                ActorName = p.Name,
                                TargetSteamId = SampleSteamId + 500UL + (ulong)pIdx,
                                TargetName = EnemyNames[pIdx],
                                Weapon = w,
                                PosX = px,
                                PosY = py,
                                TargetX = ex,
                                TargetY = ey,
                                SpeedRatio = Math.Round(speedRatio, 3),
                                OvershootDeg = overshoot,
                                IsAbove34Pct = movingTooFast,
                                WasHeadshot = hs,
                                Summary = $"{p.Name} engaged {EnemyNames[pIdx]} ({WeaponMetadata.GetDisplayName(w)}, {(movingTooFast ? "Moving" : "Stopped")} {speedRatio * 100.0:0}%)"
                            });
                        }
                    }

                    // Duel / kill-death events
                    bool isOpeningPlayer = pIdx == openingIdx;
                    int duelCount = isOpeningPlayer ? rng.Next(1, 3) : (rng.NextDouble() < 0.72 ? 1 : 0);
                    for (int d = 0; d < duelCount; d++)
                    {
                        bool isOpening = isOpeningPlayer && d == 0;
                        double winChance = isTilted ? Math.Max(0.25, p.BaseWinChance - 0.14) : p.BaseWinChance;
                        bool won = rng.NextDouble() < winChance;
                        int duelTick = baseTick + (isOpening ? 560 : 900 + pIdx * 180 + d * 320);
                        float frac = Math.Clamp((float)(duelTick - baseTick) / roundDurationTicks, 0f, 1f);
                        var (px, py) = SamplePath(teamWaypoints[pIdx], frac);
                        var (ex, ey) = SamplePath(enemyWaypoints[pIdx], frac);
                        string w = rng.NextDouble() < 0.5 ? p.FavoriteWeapon : weapons[rng.Next(weapons.Length)];
                        bool hs = rng.NextDouble() < p.HsChance;

                        if (won)
                        {
                            killsByPlayer[p.SteamId]++;
                            enemyDeathTick[pIdx] = Math.Min(enemyDeathTick[pIdx], duelTick);
                        }
                        else
                        {
                            deathsByPlayer[p.SteamId]++;
                            teamDeathTick[pIdx] = Math.Min(teamDeathTick[pIdx], duelTick);
                        }

                        duels.Add(new DuelEvent
                        {
                            Round = r,
                            Tick = duelTick,
                            MapName = cfg.Map,
                            Side = side,
                            IsOpeningDuel = isOpening,
                            Won = won,
                            PlayerSteamId = p.SteamId,
                            EnemySteamId = SampleSteamId + 500UL + (ulong)pIdx,
                            Weapon = w,
                            PlayerX = px,
                            PlayerY = py,
                            PlayerZ = 0f,
                            EnemyX = ex,
                            EnemyY = ey,
                            EnemyZ = 0f,
                            LossStreak = lossStreak
                        });

                        timelineEvents.Add(new MatchTimelineEvent
                        {
                            Round = r,
                            Tick = duelTick,
                            EventType = MatchEventType.Kill,
                            ActorSteamId = won ? p.SteamId : SampleSteamId + 500UL + (ulong)pIdx,
                            ActorName = won ? p.Name : EnemyNames[pIdx],
                            TargetSteamId = won ? SampleSteamId + 500UL + (ulong)pIdx : p.SteamId,
                            TargetName = won ? EnemyNames[pIdx] : p.Name,
                            Weapon = w,
                            PosX = won ? px : ex,
                            PosY = won ? py : ey,
                            TargetX = won ? ex : px,
                            TargetY = won ? ey : py,
                            WasHeadshot = hs,
                            IsOpeningDuel = isOpening,
                            Summary = $"{(won ? p.Name : EnemyNames[pIdx])} killed {(won ? EnemyNames[pIdx] : p.Name)} with {WeaponMetadata.GetDisplayName(w)}{(hs ? " [HS]" : "")}{(isOpening ? " [OPENING]" : "")}"
                        });
                    }
                    // Generate realistic per-round habits (utility waste, flashes, trades, TTD, tap/burst/spray)
                    bool diedThisRound = teamDeathTick[pIdx] < int.MaxValue;
                    int wastedUtil = diedThisRound && rng.NextDouble() < 0.45 ? (rng.Next(1, 4) * 200 + (rng.NextDouble() < 0.4 ? 100 : 0)) : 0;
                    int enemiesBlinded = rng.NextDouble() < 0.35 ? rng.Next(1, 3) : 0;
                    double blindSec = enemiesBlinded > 0 ? Math.Round(enemiesBlinded * (1.2 + rng.NextDouble() * 1.8), 2) : 0;
                    int teamFlashes = rng.NextDouble() < 0.12 ? 1 : 0;
                    int selfFlashes = rng.NextDouble() < 0.05 ? 1 : 0;
                    int tradeKills = rng.NextDouble() < 0.25 ? 1 : 0;
                    int untradedDeaths = diedThisRound && rng.NextDouble() < 0.52 ? 1 : 0;
                    double ttdMs = Math.Round(410 + (p.NormalFailRate * 450) + (isTilted ? 65 : 0) + rng.Next(-45, 55), 0);

                    roundHabits.Add(new PlayerRoundHabit
                    {
                        Round = r,
                        SteamId = p.SteamId,
                        UnusedUtilityValue = wastedUtil,
                        EnemiesBlinded = enemiesBlinded,
                        EnemyBlindDurationSec = blindSec,
                        TeamFlashes = teamFlashes,
                        SelfFlashes = selfFlashes,
                        TradeKills = tradeKills,
                        UntradedDeaths = untradedDeaths,
                        AvgTtdMs = ttdMs,
                        TapEngagements = rng.Next(0, 3),
                        BurstEngagements = rng.Next(1, 4),
                        SprayEngagements = rng.Next(0, 3)
                    });
                }

                // Realistic sample text chat & voice comms segments for immediate preview
                string[] sampleTeamChats = { "smoking mid window", "care ramp push", "flashing over A", "one lit 70 mid", "rotating B fast", "nice try" };
                string[] sampleAllChats = { "ns", "gh", "what a timing", "wp", "glhf" };

                if (r == 1 || rng.NextDouble() < 0.45)
                {
                    var chatter = Profiles[rng.Next(Profiles.Length)];
                    bool isAll = rng.NextDouble() < 0.3;
                    chatMessages.Add(new MatchChatMessage
                    {
                        Round = r,
                        Tick = baseTick + rng.Next(200, 1800),
                        SenderSteamId = chatter.SteamId,
                        SenderName = chatter.Name,
                        Side = teamByte,
                        IsTeamChat = !isAll,
                        Message = isAll ? sampleAllChats[rng.Next(sampleAllChats.Length)] : sampleTeamChats[rng.Next(sampleTeamChats.Length)]
                    });
                }

                // 2-3 sample speaking segments per round so speaking rings & Voice tab work right away
                for (int v = 0; v < 3; v++)
                {
                    var speaker = Profiles[(r + v) % Profiles.Length];
                    int vStart = baseTick + 180 + v * 620 + rng.Next(0, 120);
                    double vDur = Math.Round(1.4 + rng.NextDouble() * 2.1, 2);
                    voiceSegments.Add(new MatchVoiceSegment
                    {
                        Round = r,
                        SpeakerSteamId = speaker.SteamId,
                        SpeakerName = speaker.Name,
                        Side = teamByte,
                        StartTick = vStart,
                        EndTick = vStart + (int)(vDur * 64.0),
                        DurationSec = vDur,
                        AudioFilePath = string.Empty
                    });
                }

                // Tactical utility per round (Smokes, Molotovs, Flashes, HE Grenades)
                var smokeSpot1 = Jitter(midSpot, 140, rng);
                var smokeSpot2 = Jitter(targetSite, 220, rng);
                var mollySpot = Jitter(targetSite, 180, rng);
                var flashSpot = Jitter(midSpot, 200, rng);
                var heSpot = PickHotspot(cfg.Map, rng);

                void AddSampleUtility(UtilityType ut, int startOffset, int duration, int throwerIdx, (float X, float Y) land, string label, string weapon)
                {
                    int st = baseTick + startOffset;
                    float f = Math.Clamp((float)startOffset / roundDurationTicks, 0f, 1f);
                    var (tx, ty) = SamplePath(teamWaypoints[throwerIdx], f);
                    var thrower = Profiles[throwerIdx];
                    replayUtilities.Add(new ReplayUtilityEvent
                    {
                        Round = r,
                        StartTick = st,
                        EndTick = st + duration,
                        UtilityType = ut,
                        ThrowerSteamId = thrower.SteamId,
                        ThrowerName = thrower.Name,
                        Side = teamByte,
                        ThrowX = tx,
                        ThrowY = ty,
                        LandX = land.X,
                        LandY = land.Y
                    });
                    timelineEvents.Add(new MatchTimelineEvent
                    {
                        Round = r,
                        Tick = st,
                        EventType = MatchEventType.Utility,
                        ActorSteamId = thrower.SteamId,
                        ActorName = thrower.Name,
                        Weapon = weapon,
                        PosX = tx,
                        PosY = ty,
                        TargetX = land.X,
                        TargetY = land.Y,
                        Summary = $"{thrower.Name} threw {label}"
                    });
                }

                AddSampleUtility(UtilityType.Smoke, 260, 1152, 4, smokeSpot1, "Mid Smoke", "smokegrenade");
                AddSampleUtility(UtilityType.Flashbang, 390, 56, 2, flashSpot, "Pop Flash", "flashbang");

                // Blind 1-2 enemies when the pop flash detonates
                int blindCount = rng.Next(1, 3);
                for (int b = 0; b < blindCount; b++)
                {
                    int victimIdx = rng.Next(5);
                    double dur = Math.Round(1.6 + rng.NextDouble() * 1.5, 2);
                    int bTick = baseTick + 390;
                    replayBlinds.Add(new ReplayBlindEvent
                    {
                        Round = r,
                        VictimSteamId = SampleSteamId + 500UL + (ulong)victimIdx,
                        VictimName = EnemyNames[victimIdx],
                        AttackerSteamId = Profiles[2].SteamId,
                        AttackerName = Profiles[2].Name,
                        StartTick = bTick,
                        EndTick = bTick + (int)(dur * 64.0),
                        DurationSec = dur
                    });

                    var (vx, vy) = SamplePath(enemyWaypoints[victimIdx], Math.Clamp(390f / roundDurationTicks, 0f, 1f));
                    timelineEvents.Add(new MatchTimelineEvent
                    {
                        Round = r,
                        Tick = bTick,
                        EventType = MatchEventType.Utility,
                        ActorSteamId = Profiles[2].SteamId,
                        ActorName = Profiles[2].Name,
                        TargetSteamId = SampleSteamId + 500UL + (ulong)victimIdx,
                        TargetName = EnemyNames[victimIdx],
                        Weapon = "flashbang",
                        PosX = flashSpot.X,
                        PosY = flashSpot.Y,
                        TargetX = vx,
                        TargetY = vy,
                        Summary = $"{Profiles[2].Name} blinded {EnemyNames[victimIdx]} ({dur:0.0}s)"
                    });
                }

                AddSampleUtility(UtilityType.Molotov, 640, 448, 0, mollySpot, "Site Molotov", "molotov");
                AddSampleUtility(UtilityType.Smoke, 980, 1152, 3, smokeSpot2, "Site Smoke", "smokegrenade");
                if (rng.NextDouble() < 0.7)
                    AddSampleUtility(UtilityType.HeGrenade, 820, 64, 1, heSpot, "HE Grenade", "hegrenade");

                // Occasional Bomb Plant / Defuse events
                if (rng.NextDouble() < 0.65)
                {
                    int plantTick = baseTick + 1450;
                    bool willDefuse = rng.NextDouble() < 0.35;
                    int defuseTick = baseTick + 2150;

                    replayUtilities.Add(new ReplayUtilityEvent
                    {
                        Round = r,
                        StartTick = plantTick,
                        EndTick = willDefuse ? defuseTick : baseTick + roundDurationTicks,
                        UtilityType = UtilityType.Bomb,
                        ThrowerSteamId = side == "T" ? Profiles[0].SteamId : SampleSteamId + 500UL,
                        ThrowerName = side == "T" ? Profiles[0].Name : EnemyNames[0],
                        Side = 2,
                        ThrowX = targetSite.X,
                        ThrowY = targetSite.Y,
                        LandX = targetSite.X,
                        LandY = targetSite.Y
                    });

                    timelineEvents.Add(new MatchTimelineEvent
                    {
                        Round = r,
                        Tick = plantTick,
                        EventType = MatchEventType.BombPlant,
                        ActorSteamId = side == "T" ? Profiles[0].SteamId : SampleSteamId + 500UL,
                        ActorName = side == "T" ? Profiles[0].Name : EnemyNames[0],
                        Weapon = "c4",
                        PosX = targetSite.X,
                        PosY = targetSite.Y,
                        Summary = $"{(side == "T" ? Profiles[0].Name : EnemyNames[0])} planted the bomb"
                    });

                    if (willDefuse)
                    {
                        timelineEvents.Add(new MatchTimelineEvent
                        {
                            Round = r,
                            Tick = defuseTick,
                            EventType = MatchEventType.BombDefuse,
                            ActorSteamId = side == "CT" ? Profiles[3].SteamId : SampleSteamId + 503UL,
                            ActorName = side == "CT" ? Profiles[3].Name : EnemyNames[3],
                            Weapon = "defuser",
                            PosX = targetSite.X,
                            PosY = targetSite.Y,
                            Summary = $"{(side == "CT" ? Profiles[3].Name : EnemyNames[3])} defused the bomb"
                        });
                    }
                }

                bool roundWon = rng.NextDouble() < (cfg.Result == "Win" ? 0.56 : 0.42);
                bool ctWon = (side == "CT" && roundWon) || (side == "T" && !roundWon);
                if (ctWon) simCt++; else simT++;
                lossStreak = roundWon ? 0 : lossStreak + 1;

                timelineEvents.Add(new MatchTimelineEvent
                {
                    Round = r,
                    Tick = baseTick + roundDurationTicks,
                    EventType = MatchEventType.RoundEnd,
                    Summary = $"Round {r} won by {(ctWon ? "CT" : "T")} (CT {simCt} - {simT} T)"
                });

                // Sample 4 Hz frames across this round for smooth 2D playback (with live weapon & utility belts)
                const int interval = 16;
                var frames = new List<ReplayFrame>();
                var enemyWeapons = new[] { "ak47", "m4a1_silencer", "awp", "ak47", "galilar" };
                var roundUtilLookup = replayUtilities.Where(u => u.Round == r).ToList();
                var roundBomb = roundUtilLookup.FirstOrDefault(u => u.UtilityType == UtilityType.Bomb);

                for (int t = baseTick; t <= baseTick + roundDurationTicks; t += interval)
                {
                    float frac = (float)(t - baseTick) / roundDurationTicks;
                    var framePlayers = new List<ReplayPlayerState>(10);

                    for (int k = 0; k < Profiles.Length; k++)
                    {
                        var p = Profiles[k];
                        bool alive = t < teamDeathTick[k];
                        float pFrac = alive ? frac : Math.Clamp((float)(teamDeathTick[k] - baseTick) / roundDurationTicks, 0f, 1f);
                        var (x, y) = SamplePath(teamWaypoints[k], pFrac);
                        var (nx, ny) = SamplePath(teamWaypoints[k], Math.Min(1f, pFrac + 0.04f));
                        float yaw = (float)(Math.Atan2(ny - y, nx - x) * 180.0 / Math.PI);
                        bool firing = alive && firingTicks[p.SteamId].Any(ft => Math.Abs(ft - t) <= interval);

                        UtilityFlags uFlags = UtilityFlags.None;
                        if (alive)
                        {
                            // Start with realistic belt, removing each grenade once thrown
                            uFlags = UtilityFlags.Smoke | UtilityFlags.Flash | UtilityFlags.Molotov | (k % 2 == 0 ? UtilityFlags.HeGrenade : UtilityFlags.Flash2);
                            if (teamByte == 3 && k % 2 == 0) uFlags |= UtilityFlags.DefuseKit;
                            if (teamByte == 2 && k == 0 && (roundBomb is null || t < roundBomb.StartTick)) uFlags |= UtilityFlags.HasC4;

                            foreach (var u in roundUtilLookup)
                            {
                                if (u.ThrowerSteamId == p.SteamId && t >= u.StartTick)
                                {
                                    if (u.UtilityType == UtilityType.Smoke) uFlags &= ~UtilityFlags.Smoke;
                                    else if (u.UtilityType == UtilityType.Flashbang) uFlags &= ~UtilityFlags.Flash;
                                    else if (u.UtilityType == UtilityType.Molotov) uFlags &= ~UtilityFlags.Molotov;
                                    else if (u.UtilityType == UtilityType.HeGrenade) uFlags &= ~UtilityFlags.HeGrenade;
                                }
                            }
                        }

                        framePlayers.Add(new ReplayPlayerState(
                            p.SteamId, p.Name, teamByte, x, y, yaw,
                            alive ? (byte)100 : (byte)0, alive, firing,
                            alive ? p.FavoriteWeapon : string.Empty,
                            (byte)uFlags));
                    }

                    for (int k = 0; k < 5; k++)
                    {
                        ulong eSid = SampleSteamId + 500UL + (ulong)k;
                        bool alive = t < enemyDeathTick[k];
                        float pFrac = alive ? frac : Math.Clamp((float)(enemyDeathTick[k] - baseTick) / roundDurationTicks, 0f, 1f);
                        var (x, y) = SamplePath(enemyWaypoints[k], pFrac);
                        var (nx, ny) = SamplePath(enemyWaypoints[k], Math.Min(1f, pFrac + 0.04f));
                        float yaw = (float)(Math.Atan2(ny - y, nx - x) * 180.0 / Math.PI);

                        UtilityFlags uFlags = UtilityFlags.None;
                        if (alive)
                        {
                            uFlags = UtilityFlags.Smoke | UtilityFlags.Flash | (k % 2 == 1 ? UtilityFlags.Molotov : UtilityFlags.HeGrenade);
                            if (enemyByte == 3 && k % 2 == 0) uFlags |= UtilityFlags.DefuseKit;
                            if (enemyByte == 2 && k == 0 && (roundBomb is null || t < roundBomb.StartTick)) uFlags |= UtilityFlags.HasC4;
                        }

                        framePlayers.Add(new ReplayPlayerState(
                            eSid, EnemyNames[k], enemyByte, x, y, yaw,
                            alive ? (byte)100 : (byte)0, alive, false,
                            alive ? enemyWeapons[k] : string.Empty,
                            (byte)uFlags));
                    }

                    frames.Add(new ReplayFrame(t, framePlayers));
                }

                replayRounds.Add(new ReplayRoundData(r, baseTick, baseTick + roundDurationTicks, interval, frames));
            }

            var players = new List<ParsedPlayerInfo>();
            foreach (var p in Profiles)
                players.Add(new ParsedPlayerInfo(p.SteamId, p.Name, killsByPlayer[p.SteamId], deathsByPlayer[p.SteamId]));

            bundles.Add(new ParsedMatchBundle
            {
                Match = new MatchRecord
                {
                    FileHash = $"SAMPLE_MATCH_{i + 1}_{cfg.Map}",
                    FilePath = $"[Sample] {cfg.Source.ToLowerInvariant()}_{cfg.Map}_{i + 1}.dem",
                    FileName = $"{cfg.Source.ToLowerInvariant()}_{cfg.Map}_{i + 1}.dem",
                    MapName = cfg.Map,
                    Source = cfg.Source,
                    PlayedAt = DateTime.UtcNow.AddDays(-(configs.Length - i) / 3).AddHours(i * 1.2),
                    ParsedAt = DateTime.UtcNow,
                    TotalRounds = totalRounds,
                    TargetSteamId = SampleSteamId,
                    TargetPlayerName = "You (Sample)",
                    ScoreCt = cfg.Ct,
                    ScoreT = cfg.T,
                    MatchResult = cfg.Result,
                    IsSynthetic = true
                },
                Shots = shots,
                Flicks = flicks,
                Duels = duels,
                Players = players,
                ReplayRounds = replayRounds,
                TimelineEvents = timelineEvents.OrderBy(e => e.Round).ThenBy(e => e.Tick).ToList(),
                ReplayUtilities = replayUtilities,
                ReplayBlinds = replayBlinds,
                ChatMessages = chatMessages.OrderBy(c => c.Round).ThenBy(c => c.Tick).ToList(),
                VoiceSegments = voiceSegments.OrderBy(v => v.Round).ThenBy(v => v.StartTick).ToList(),
                RoundHabits = roundHabits
            });
        }

        return bundles;
    }

    private static (float X, float Y) FindCallout(MapMetadata map, string name)
    {
        var found = map.Callouts.FirstOrDefault(c => c.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
        return found is not null ? (found.WorldX, found.WorldY) : (0f, 0f);
    }

    private static (float X, float Y) Jitter((float X, float Y) pt, float radius, Random rng) =>
        (pt.X + (float)(rng.NextDouble() * 2 - 1) * radius, pt.Y + (float)(rng.NextDouble() * 2 - 1) * radius);

    private static (float X, float Y) SamplePath((float X, float Y)[] pts, float t)
    {
        if (pts.Length == 0) return (0f, 0f);
        if (pts.Length == 1 || t <= 0f) return pts[0];
        if (t >= 1f) return pts[^1];

        float scaled = t * (pts.Length - 1);
        int idx = Math.Min((int)scaled, pts.Length - 2);
        float local = scaled - idx;
        var a = pts[idx];
        var b = pts[idx + 1];
        return (a.X + (b.X - a.X) * local, a.Y + (b.Y - a.Y) * local);
    }

    private static (float X, float Y) PickHotspot(string map, Random rng)
    {
        (float X, float Y)[] spots = map switch
        {
            "de_mirage" => new[] { (-450f, -350f), (-1050f, -400f), (500f, -1300f), (-500f, -1700f), (-1300f, 650f), (-2050f, 350f) },
            "de_inferno" => new[] { (450f, 1750f), (600f, 400f), (2050f, 450f), (500f, 2900f), (1400f, -400f) },
            "de_dust2" => new[] { (1250f, 750f), (-400f, 1100f), (350f, 1650f), (-1650f, 950f), (1100f, 2500f) },
            _ => new[] { (-250f, -50f), (-1450f, 750f), (1050f, 500f), (650f, -250f) }
        };

        var anchor = spots[rng.Next(spots.Length)];
        return (anchor.X + (float)(rng.NextDouble() * 340 - 170), anchor.Y + (float)(rng.NextDouble() * 340 - 170));
    }
}
