using System;
using System.Collections.Generic;

namespace cs2Analyzer.Services;

public sealed record StatDefinition(
    string Key,
    string Title,
    string Category,
    string WhatItRepresents,
    string HowItIsMeasured);

public static class StatGlossary
{
    public static readonly IReadOnlyList<StatDefinition> AllStats = new List<StatDefinition>
    {
        new(
            "score",
            "Match Score (0–100) & Grade",
            "Overall Rating",
            "A composite 0–100 performance rating combining fragging impact and mechanical discipline. Grades range from S+ (90+) down to D (<52).",
            "Weighted sum of 5 pillars: Combat Impact (35 pts), Opening Duels (20 pts), Counter-Strafe Discipline (20 pts), Aim & Flick Precision (15 pts), and Anti-Tilt Composure (10 pts)."),

        new(
            "mvp",
            "Match MVP (★ MVP)",
            "Overall Rating",
            "Identifies who had the strongest all-around impact and mechanics in a match.",
            "Automatically awarded to the #1 highest-scoring player in each match. In Career view, shows total MVPs earned across all parsed matches."),

        new(
            "kd",
            "K / D Ratio & KPR",
            "Combat Impact (35 pts)",
            "Measures raw combat efficiency—how many kills you secure per death and per round played.",
            "Total kills divided by total deaths from PlayerDeath demo events, paired with Kills Per Round (Kills / TotalRounds)."),

        new(
            "opening",
            "Opening Duel Win %",
            "Opening Duels (20 pts)",
            "How consistently you win first-contact engagements that give your team a 5v4 man advantage.",
            "Tracks the very first kill/death exchange of each round (IsOpeningDuel = true) and calculates Won / Total Opening Duels."),

        new(
            "cs",
            "Counter-Strafe %",
            "Counter-Strafe (20 pts)",
            "How often you properly decelerate before firing your first bullet in a duel, avoiding moving inaccuracy.",
            "At the exact tick of each duel's first WeaponFire event, reads horizontal pawn speed √(Vx² + Vy²) from m_vecVelocity and checks if it is ≤ 34% of that weapon's max running speed (e.g., ≤ 73.1 u/s for AK-47)."),

        new(
            "hs",
            "Headshot % (HS %)",
            "Aim & Flick (15 pts)",
            "Precision of your first-bullet contact—how often your landing duel shots hit the opponent's head.",
            "Correlates PlayerHurt events within ±2 ticks of your first shot and checks Hitgroup == 1 (HITGROUP_HEAD)."),

        new(
            "overflick",
            "Overflick / Underflick / On-Target %",
            "Aim & Flick (15 pts)",
            "Diagnoses whether you systematically swing past targets (Overflick) or stop short of them (Underflick).",
            "Compares your EyeAngles 100ms (~6 ticks) before firing vs. the fire tick, projected onto the ideal angle to the enemy head/chest. Overshoot > +0.5° = Overflick; < -0.5° = Underflick; within ±0.5° = On-Target."),

        new(
            "overshoot",
            "Avg Overshoot (°)",
            "Aim & Flick (15 pts)",
            "Your average directional flick error in degrees. Positive values suggest sensitivity may be slightly high; negative values suggest stopping short.",
            "Mean signed projection error (in degrees) across all tracked first-shot duel flicks."),

        new(
            "micro",
            "Avg Micro-Correction (°)",
            "Aim & Flick (15 pts)",
            "How much you have to readjust your crosshair immediately after firing your first shot.",
            "Measures total angular crosshair movement √(ΔYaw² + ΔPitch²) during the 100ms (~6 ticks) window immediately after the fire tick."),

        new(
            "tilt",
            "Tilt CS Δ (Composure)",
            "Composure (10 pts)",
            "Measures whether your mechanical discipline breaks down when your team is losing consecutive rounds.",
            "Subtracts your normal-round Counter-Strafe % from your Counter-Strafe % in rounds entered on a 3+ round loss streak. Negative values indicate rushing shots while tilted."),

        new(
            "buy_sync",
            "Buy-Sync Discipline",
            "Economy & Buy Rounds",
            "Measures how well you coordinate your buys with your team's economy—avoiding eco-breaking or under-buying on full-buy rounds.",
            "Flags eco-breaking when your team is on Eco, you spend >$1,500 this round (ignoring carried-over guns), and finish freeze time under $2,000 cash. Flags under-buying when your team is on Full-Buy, you start with ≥$4,000, and end freeze time with <$2,500 equipment."),

        new(
            "dmg_per_1k",
            "Damage per $1k Spent",
            "Economy & Buy Rounds",
            "Measures combat return on investment—how much enemy damage you generate for every $1,000 invested into your loadout.",
            "Total enemy damage dealt divided by total cash spent across tracked rounds, multiplied by 1,000."),

        new(
            "pistol_conversion",
            "2nd-Round Conversion %",
            "Economy & Buy Rounds",
            "How reliably your team converts a pistol round victory into a Round 2 / Round 14 win instead of getting force-buy upset.",
            "Percentage of rounds immediately following a pistol win (R2 and R14) that your team also wins."),

        new(
            "anti_eco",
            "Anti-Eco Win Rate",
            "Economy & Buy Rounds",
            "How consistently your team closes out rounds when holding a Force or Full-Buy against an enemy Eco.",
            "Win percentage in rounds where your team buy tier is Force or Full-Buy and the enemy team is on Eco."),

        new(
            "save_impact",
            "Save Impact",
            "Economy & Buy Rounds",
            "Evaluates how much equipment value your team preserves on lost rounds and how often saving leads to winning the following round.",
            "Tracks losing-team survivors and their surviving CurrentEquipmentValue at RoundEnd, then compares next-round win rate after a save vs. a full wipe."),
    };

    private static readonly Dictionary<string, StatDefinition> ByKey;

    static StatGlossary()
    {
        ByKey = new Dictionary<string, StatDefinition>(StringComparer.OrdinalIgnoreCase);
        foreach (var s in AllStats)
            ByKey[s.Key] = s;
    }

    public static string GetTooltip(string key)
    {
        if (!ByKey.TryGetValue(key, out var def))
            return string.Empty;

        return $"{def.Title}\n\nWhat it represents:\n{def.WhatItRepresents}\n\nHow it is measured:\n{def.HowItIsMeasured}";
    }
}
