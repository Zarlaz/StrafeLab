using System;
using System.Collections.Generic;
using cs2Analyzer.Models;

namespace cs2Analyzer.Services;

/// <summary>
/// Generates a personalized 10-15 minute CS2 warmup & habit-fixing prescription
/// based on the player's biggest measurable statistical leaks.
/// </summary>
public static class WarmupCoachService
{
    public static List<WarmupDrill> GenerateDrills(OverviewMetrics overview, HabitLabMetrics habits)
    {
        var drills = new List<WarmupDrill>();

        if (overview.TotalMatches == 0)
            return drills;

        if (overview.CounterStrafeAccuracyPct < 75.0)
        {
            drills.Add(new WarmupDrill(
                "Counter-Strafe & Stop-Shoot Drill",
                "5 min",
                $"Counter-Strafe Accuracy is {overview.CounterStrafeAccuracyPct:0.0}% (target: 80%+)",
                "Load Aim Botz or Refrag Prefire. Strafe wide with A/D, tap the opposite key, and only fire 1-tap headshots once velocity drops below 34%. Enable cl_showpos 1 to verify speed < 73 u/s."));
        }

        if (overview.AvgOvershootDeg > 0.55)
        {
            drills.Add(new WarmupDrill(
                "Deceleration & Overflick Control",
                "4 min",
                $"Consistent overflick bias (+{overview.AvgOvershootDeg:0.00}° avg, {overview.OverflickPct:0.0}% overflicks)",
                "Practice wide-to-micro flicks on stationary bots: flick 80% of the distance fast, then consciously brake onto the head. Consider testing a 5–8% lower eDPI."));
        }
        else if (overview.AvgOvershootDeg < -0.55)
        {
            drills.Add(new WarmupDrill(
                "Full-Extension Flick Calibration",
                "4 min",
                $"Consistent underflick bias ({overview.AvgOvershootDeg:0.00}° avg)",
                "You stop your crosshair short of moving targets. Practice fast 90° target switching with full arm commitment before micro-correcting."));
        }

        if (habits.AvgUnusedUtilityDollars >= 250)
        {
            drills.Add(new WarmupDrill(
                "Early-Round Utility Discipline",
                "In-Game Rule",
                $"Dying with an average of ${habits.AvgUnusedUtilityDollars:0} unused utility per round",
                "Set a rule for your next 3 matches: throw at least 1 smoke or flash before taking any dry mid/site duel. Don't dry-peek with a full $1,000 utility belt."));
        }

        if (habits.TeamFlashes > Math.Max(3, habits.EnemiesBlinded / 3))
        {
            drills.Add(new WarmupDrill(
                "Pop-Flash Lineup Refresh",
                "3 min",
                $"High team-flash rate ({habits.TeamFlashes} team flashes vs {habits.EnemiesBlinded} enemies blinded)",
                "Review 2 standard high pop-flashes on your most-played map (e.g., Mirage Mid/Ramp or Inferno Banana) that pop behind teammates' sightlines."));
        }

        if (habits.AvgTtdMs > 560)
        {
            drills.Add(new WarmupDrill(
                "Crosshair Placement & Pre-Aim",
                "4 min",
                $"Average Time-to-Damage is {habits.AvgTtdMs:0} ms (target: <500 ms)",
                "Focus on holding angles 1 character-width wider from corners so enemies walk into your crosshair rather than forcing reactive flicks."));
        }

        if (overview.Tilt.CounterStrafeDelta < -5.0)
        {
            drills.Add(new WarmupDrill(
                "Loss-Streak Reset Habit",
                "Mental Cue",
                $"Counter-Strafe drops {Math.Abs(overview.Tilt.CounterStrafeDelta):0.0}% on 3+ round loss streaks",
                "When down 3 rounds in a row, take 3 seconds during freeze time to reset posture and consciously slow down your first peek instead of rushing."));
        }

        if (drills.Count == 0)
        {
            drills.Add(new WarmupDrill(
                "Maintenance DM & Spray Transfer",
                "10 min",
                "Mechanics are well-balanced across tracked pillars",
                "Run 5 min AK/M4 headshot-only deathmatch followed by 5 min 2-target spray transfers to keep your form sharp."));
        }

        return drills;
    }
}
