using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using cs2Analyzer.Models;

namespace cs2Analyzer.Services;

public static class ExportService
{
    public static void ExportPlayersToCsv(IEnumerable<PlayerDetailedStats> players, string filePath)
    {
        var sb = new StringBuilder();
        sb.AppendLine("Rank,Player,SteamID64,Score,Grade,MVPs,Matches,Kills,Deaths,KD,CounterStrafePct,HeadshotPct,OverflickPct,AvgOvershootDeg,AvgMicroCorrectionDeg,OpeningDuels,OpeningWinPct,TiltCounterStrafeDelta");

        foreach (var p in players)
        {
            var safeName = p.PlayerName.Replace("\"", "\"\"");
            sb.AppendLine(string.Format(
                CultureInfo.InvariantCulture,
                "{0},\"{1}\",{2},{3:0.0},{4},{5},{6},{7},{8},{9:0.00},{10:0.0},{11:0.0},{12:0.0},{13:0.00},{14:0.00},{15},{16:0.0},{17:0.0}",
                p.Rank,
                safeName,
                p.SteamId,
                p.Score,
                p.Grade,
                p.MvpCount,
                p.MatchesPlayed,
                p.Kills,
                p.Deaths,
                p.KdRatio,
                p.CounterStrafePct,
                p.HeadshotPct,
                p.OverflickPct,
                p.AvgOvershootDeg,
                p.AvgMicroCorrectionDeg,
                p.OpeningDuels,
                p.OpeningDuelWinPct,
                p.TiltCounterStrafeDelta));
        }

        File.WriteAllText(filePath, sb.ToString(), Encoding.UTF8);
    }
}
