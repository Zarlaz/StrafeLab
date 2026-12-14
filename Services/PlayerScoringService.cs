using System;
using cs2Analyzer.Models;

namespace cs2Analyzer.Services;

/// <summary>
/// Deterministic 0-100 CS2 Performance & Mechanics Scoring Engine.
/// Weights: Combat Impact (35) + Opening Duels (20) + Counter-Strafe (20) + Aim & Flick (15) + Composure (10).
/// </summary>
public static class PlayerScoringService
{
    public static ScoreBreakdown Calculate(
        int kills,
        int deaths,
        int totalRounds,
        double counterStrafePct,
        double headshotPct,
        double onTargetPct,
        double avgOvershootDeg,
        int openingDuels,
        double openingDuelWinPct,
        double tiltCounterStrafeDelta)
    {
        // 1. Combat Impact (0..35): combines Kills Per Round (KPR) + K/D ratio
        double kpr = totalRounds > 0 ? (double)kills / totalRounds : 0.0;
        double kd = deaths > 0 ? (double)kills / deaths : kills;
        double kprNorm = Math.Clamp(kpr / 1.05, 0.0, 1.0);          // 1.05+ KPR = full marks
        double kdNorm = Math.Clamp(kd / 1.65, 0.0, 1.0);            // 1.65+ K/D = full marks
        double combatPts = Math.Round((kprNorm * 0.55 + kdNorm * 0.45) * 35.0, 1);

        // 2. Opening Duels (0..20): rewards winning first contact with small volume confidence factor
        double openingPts;
        if (openingDuels <= 0)
        {
            openingPts = 8.0; // Neutral baseline when player took no opening duels
        }
        else
        {
            double winNorm = Math.Clamp(openingDuelWinPct / 75.0, 0.0, 1.0);
            double volumeWeight = Math.Clamp(0.65 + openingDuels * 0.07, 0.65, 1.0);
            openingPts = Math.Round(winNorm * volumeWeight * 20.0, 1);
        }

        // 3. Counter-Strafe Discipline (0..20): 88%+ accurate first shots = full 20 pts
        double csNorm = Math.Clamp(counterStrafePct / 88.0, 0.0, 1.0);
        double csPts = Math.Round(csNorm * 20.0, 1);

        // 4. Aim & Flick Precision (0..15): Headshot % (7.5) + Low Overshoot / On-Target (7.5)
        double hsNorm = Math.Clamp(headshotPct / 60.0, 0.0, 1.0);
        double overshootAccuracy = Math.Clamp(1.0 - Math.Abs(avgOvershootDeg) / 2.5, 0.0, 1.0);
        double onTargetNorm = Math.Clamp(onTargetPct / 45.0, 0.0, 1.0);
        double flickNorm = overshootAccuracy * 0.65 + onTargetNorm * 0.35;
        double aimPts = Math.Round((hsNorm * 7.5) + (flickNorm * 7.5), 1);

        // 5. Composure / Anti-Tilt (0..10): starts at 10, penalized if counter-strafing drops on 3+ loss streaks
        double penalty = tiltCounterStrafeDelta < 0
            ? Math.Clamp(Math.Abs(tiltCounterStrafeDelta) / 3.5, 0.0, 10.0)
            : 0.0;
        double composurePts = Math.Round(Math.Clamp(10.0 - penalty, 0.0, 10.0), 1);

        double total = Math.Round(Math.Clamp(combatPts + openingPts + csPts + aimPts + composurePts, 0.0, 100.0), 1);
        string grade = GetGrade(total);

        return new ScoreBreakdown(total, grade, combatPts, openingPts, csPts, aimPts, composurePts);
    }

    public static string GetGrade(double score) => score switch
    {
        >= 90.0 => "S+",
        >= 82.0 => "S",
        >= 74.0 => "A",
        >= 64.0 => "B",
        >= 52.0 => "C",
        _ => "D"
    };
}
