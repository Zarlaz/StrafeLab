using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using cs2Analyzer.Models;
using cs2Analyzer.Services;
using Microsoft.Data.Sqlite;

namespace cs2Analyzer.Data;

public sealed class AnalyticsRepository
{
    private readonly AppDatabase _db;

    public AnalyticsRepository(AppDatabase db)
    {
        _db = db;
    }

    public string? GetSetting(string key)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT Value FROM Settings WHERE Key = $k;";
        cmd.Parameters.AddWithValue("$k", key);
        return cmd.ExecuteScalar() as string;
    }

    public void SetSetting(string key, string value)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            INSERT INTO Settings (Key, Value) VALUES ($k, $v)
            ON CONFLICT(Key) DO UPDATE SET Value = excluded.Value;
            """;
        cmd.Parameters.AddWithValue("$k", key);
        cmd.Parameters.AddWithValue("$v", value);
        cmd.ExecuteNonQuery();
    }

    public bool MatchExistsByHash(string fileHash)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT 1 FROM Matches WHERE FileHash = $h LIMIT 1;";
        cmd.Parameters.AddWithValue("$h", fileHash);
        return cmd.ExecuteScalar() is not null;
    }

    public long SaveMatchBundle(ParsedMatchBundle bundle, bool replaceExisting = false)
    {
        using var conn = _db.CreateConnection();
        using var tx = conn.BeginTransaction();

        if (replaceExisting)
        {
            using var del = conn.CreateCommand();
            del.Transaction = tx;
            del.CommandText = "DELETE FROM Matches WHERE FileHash = $h;";
            del.Parameters.AddWithValue("$h", bundle.Match.FileHash);
            del.ExecuteNonQuery();
        }

        long matchId;
        using (var cmd = conn.CreateCommand())
        {
            cmd.Transaction = tx;
            cmd.CommandText = """
                INSERT INTO Matches
                    (FileHash, FilePath, FileName, MapName, Source, PlayedAt, ParsedAt, TotalRounds,
                     TargetSteamId, TargetPlayerName, ScoreCt, ScoreT, MatchResult, IsSynthetic, CustomNote)
                VALUES
                    ($hash, $path, $name, $map, $src, $played, $parsed, $rounds,
                     $steamId, $pName, $ct, $t, $res, $syn, $note);
                SELECT last_insert_rowid();
                """;
            cmd.Parameters.AddWithValue("$hash", bundle.Match.FileHash);
            cmd.Parameters.AddWithValue("$path", bundle.Match.FilePath);
            cmd.Parameters.AddWithValue("$name", bundle.Match.FileName);
            cmd.Parameters.AddWithValue("$map", bundle.Match.MapName);
            cmd.Parameters.AddWithValue("$src", bundle.Match.Source);
            cmd.Parameters.AddWithValue("$played", bundle.Match.PlayedAt.ToString("O", CultureInfo.InvariantCulture));
            cmd.Parameters.AddWithValue("$parsed", bundle.Match.ParsedAt.ToString("O", CultureInfo.InvariantCulture));
            cmd.Parameters.AddWithValue("$rounds", bundle.Match.TotalRounds);
            cmd.Parameters.AddWithValue("$steamId", (long)bundle.Match.TargetSteamId);
            cmd.Parameters.AddWithValue("$pName", bundle.Match.TargetPlayerName);
            cmd.Parameters.AddWithValue("$ct", bundle.Match.ScoreCt);
            cmd.Parameters.AddWithValue("$t", bundle.Match.ScoreT);
            cmd.Parameters.AddWithValue("$res", bundle.Match.MatchResult);
            cmd.Parameters.AddWithValue("$syn", bundle.Match.IsSynthetic ? 1 : 0);
            cmd.Parameters.AddWithValue("$note", bundle.Match.CustomNote ?? string.Empty);
            matchId = (long)(cmd.ExecuteScalar() ?? 0L);
        }

        using (var pCmd = conn.CreateCommand())
        {
            pCmd.Transaction = tx;
            pCmd.CommandText = """
                INSERT INTO MatchPlayers (MatchId, SteamId, Name, Kills, Deaths)
                VALUES ($mid, $sid, $name, $k, $d);
                """;
            var pMid = pCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pSid = pCmd.Parameters.Add("$sid", SqliteType.Integer);
            var pName = pCmd.Parameters.Add("$name", SqliteType.Text);
            var pK = pCmd.Parameters.Add("$k", SqliteType.Integer);
            var pD = pCmd.Parameters.Add("$d", SqliteType.Integer);

            foreach (var p in bundle.Players)
            {
                pMid.Value = matchId;
                pSid.Value = (long)p.SteamId;
                pName.Value = p.Name;
                pK.Value = p.Kills;
                pD.Value = p.Deaths;
                pCmd.ExecuteNonQuery();
            }
        }

        using (var sCmd = conn.CreateCommand())
        {
            sCmd.Transaction = tx;
            sCmd.CommandText = """
                INSERT INTO Shots
                    (MatchId, Round, Tick, SteamId, Weapon, SpeedXY, MaxWeaponSpeed, SpeedRatio,
                     IsAbove34Pct, IsFirstShotInDuel, IsCrouched, IsAirborne, DidHit, WasHeadshot,
                     PosX, PosY, PosZ, LossStreak)
                VALUES
                    ($mid, $r, $t, $sid, $w, $spd, $max, $rat,
                     $abv, $fst, $cr, $air, $hit, $hs,
                     $x, $y, $z, $ls);
                """;
            var pMid = sCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = sCmd.Parameters.Add("$r", SqliteType.Integer);
            var pT = sCmd.Parameters.Add("$t", SqliteType.Integer);
            var pSid = sCmd.Parameters.Add("$sid", SqliteType.Integer);
            var pW = sCmd.Parameters.Add("$w", SqliteType.Text);
            var pSpd = sCmd.Parameters.Add("$spd", SqliteType.Real);
            var pMax = sCmd.Parameters.Add("$max", SqliteType.Real);
            var pRat = sCmd.Parameters.Add("$rat", SqliteType.Real);
            var pAbv = sCmd.Parameters.Add("$abv", SqliteType.Integer);
            var pFst = sCmd.Parameters.Add("$fst", SqliteType.Integer);
            var pCr = sCmd.Parameters.Add("$cr", SqliteType.Integer);
            var pAir = sCmd.Parameters.Add("$air", SqliteType.Integer);
            var pHit = sCmd.Parameters.Add("$hit", SqliteType.Integer);
            var pHs = sCmd.Parameters.Add("$hs", SqliteType.Integer);
            var pX = sCmd.Parameters.Add("$x", SqliteType.Real);
            var pY = sCmd.Parameters.Add("$y", SqliteType.Real);
            var pZ = sCmd.Parameters.Add("$z", SqliteType.Real);
            var pLs = sCmd.Parameters.Add("$ls", SqliteType.Integer);

            foreach (var s in bundle.Shots)
            {
                pMid.Value = matchId;
                pR.Value = s.Round;
                pT.Value = s.Tick;
                pSid.Value = (long)s.SteamId;
                pW.Value = s.Weapon;
                pSpd.Value = s.SpeedXY;
                pMax.Value = s.MaxWeaponSpeed;
                pRat.Value = s.SpeedRatio;
                pAbv.Value = s.IsAbove34Pct ? 1 : 0;
                pFst.Value = s.IsFirstShotInDuel ? 1 : 0;
                pCr.Value = s.IsCrouched ? 1 : 0;
                pAir.Value = s.IsAirborne ? 1 : 0;
                pHit.Value = s.DidHit ? 1 : 0;
                pHs.Value = s.WasHeadshot ? 1 : 0;
                pX.Value = s.PosX;
                pY.Value = s.PosY;
                pZ.Value = s.PosZ;
                pLs.Value = s.LossStreak;
                sCmd.ExecuteNonQuery();
            }
        }

        using (var fCmd = conn.CreateCommand())
        {
            fCmd.Transaction = tx;
            fCmd.CommandText = """
                INSERT INTO FlickEvents
                    (MatchId, Round, Tick, SteamId, Weapon, YawDelta100ms, PitchDelta100ms,
                     OvershootDeg, MicroCorrectionDeg, Classification, DidHit, LossStreak)
                VALUES
                    ($mid, $r, $t, $sid, $w, $yaw, $pit, $ovr, $mic, $cls, $hit, $ls);
                """;
            var pMid = fCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = fCmd.Parameters.Add("$r", SqliteType.Integer);
            var pT = fCmd.Parameters.Add("$t", SqliteType.Integer);
            var pSid = fCmd.Parameters.Add("$sid", SqliteType.Integer);
            var pW = fCmd.Parameters.Add("$w", SqliteType.Text);
            var pYaw = fCmd.Parameters.Add("$yaw", SqliteType.Real);
            var pPit = fCmd.Parameters.Add("$pit", SqliteType.Real);
            var pOvr = fCmd.Parameters.Add("$ovr", SqliteType.Real);
            var pMic = fCmd.Parameters.Add("$mic", SqliteType.Real);
            var pCls = fCmd.Parameters.Add("$cls", SqliteType.Integer);
            var pHit = fCmd.Parameters.Add("$hit", SqliteType.Integer);
            var pLs = fCmd.Parameters.Add("$ls", SqliteType.Integer);

            foreach (var f in bundle.Flicks)
            {
                pMid.Value = matchId;
                pR.Value = f.Round;
                pT.Value = f.Tick;
                pSid.Value = (long)f.SteamId;
                pW.Value = f.Weapon;
                pYaw.Value = f.YawDelta100ms;
                pPit.Value = f.PitchDelta100ms;
                pOvr.Value = f.OvershootDeg;
                pMic.Value = f.MicroCorrectionDeg;
                pCls.Value = (int)f.Classification;
                pHit.Value = f.DidHit ? 1 : 0;
                pLs.Value = f.LossStreak;
                fCmd.ExecuteNonQuery();
            }
        }

        using (var dCmd = conn.CreateCommand())
        {
            dCmd.Transaction = tx;
            dCmd.CommandText = """
                INSERT INTO Duels
                    (MatchId, Round, Tick, MapName, Side, IsOpeningDuel, Won,
                     PlayerSteamId, EnemySteamId, Weapon,
                     PlayerX, PlayerY, PlayerZ, EnemyX, EnemyY, EnemyZ, LossStreak)
                VALUES
                    ($mid, $r, $t, $map, $side, $open, $won,
                     $psid, $esid, $w,
                     $px, $py, $pz, $ex, $ey, $ez, $ls);
                """;
            var pMid = dCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = dCmd.Parameters.Add("$r", SqliteType.Integer);
            var pT = dCmd.Parameters.Add("$t", SqliteType.Integer);
            var pMap = dCmd.Parameters.Add("$map", SqliteType.Text);
            var pSide = dCmd.Parameters.Add("$side", SqliteType.Text);
            var pOpen = dCmd.Parameters.Add("$open", SqliteType.Integer);
            var pWon = dCmd.Parameters.Add("$won", SqliteType.Integer);
            var pPsid = dCmd.Parameters.Add("$psid", SqliteType.Integer);
            var pEsid = dCmd.Parameters.Add("$esid", SqliteType.Integer);
            var pW = dCmd.Parameters.Add("$w", SqliteType.Text);
            var pPx = dCmd.Parameters.Add("$px", SqliteType.Real);
            var pPy = dCmd.Parameters.Add("$py", SqliteType.Real);
            var pPz = dCmd.Parameters.Add("$pz", SqliteType.Real);
            var pEx = dCmd.Parameters.Add("$ex", SqliteType.Real);
            var pEy = dCmd.Parameters.Add("$ey", SqliteType.Real);
            var pEz = dCmd.Parameters.Add("$ez", SqliteType.Real);
            var pLs = dCmd.Parameters.Add("$ls", SqliteType.Integer);

            foreach (var d in bundle.Duels)
            {
                pMid.Value = matchId;
                pR.Value = d.Round;
                pT.Value = d.Tick;
                pMap.Value = d.MapName;
                pSide.Value = d.Side;
                pOpen.Value = d.IsOpeningDuel ? 1 : 0;
                pWon.Value = d.Won ? 1 : 0;
                pPsid.Value = (long)d.PlayerSteamId;
                pEsid.Value = (long)d.EnemySteamId;
                pW.Value = d.Weapon;
                pPx.Value = d.PlayerX;
                pPy.Value = d.PlayerY;
                pPz.Value = d.PlayerZ;
                pEx.Value = d.EnemyX;
                pEy.Value = d.EnemyY;
                pEz.Value = d.EnemyZ;
                pLs.Value = d.LossStreak;
                dCmd.ExecuteNonQuery();
            }
        }

        // Insert ReplayRounds
        if (bundle.ReplayRounds.Count > 0)
        {
            using var rCmd = conn.CreateCommand();
            rCmd.Transaction = tx;
            rCmd.CommandText = """
                INSERT INTO ReplayRounds (MatchId, Round, StartTick, EndTick, FrameIntervalTicks, FramesBlob)
                VALUES ($mid, $r, $st, $et, $fi, $blob);
                """;
            var pMid = rCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = rCmd.Parameters.Add("$r", SqliteType.Integer);
            var pSt = rCmd.Parameters.Add("$st", SqliteType.Integer);
            var pEt = rCmd.Parameters.Add("$et", SqliteType.Integer);
            var pFi = rCmd.Parameters.Add("$fi", SqliteType.Integer);
            var pBlob = rCmd.Parameters.Add("$blob", SqliteType.Blob);

            foreach (var rr in bundle.ReplayRounds)
            {
                pMid.Value = matchId;
                pR.Value = rr.Round;
                pSt.Value = rr.StartTick;
                pEt.Value = rr.EndTick;
                pFi.Value = rr.FrameIntervalTicks;
                pBlob.Value = ReplayFrameSerializer.Serialize(rr.Frames);
                rCmd.ExecuteNonQuery();
            }
        }

        // Insert MatchEvents
        if (bundle.TimelineEvents.Count > 0)
        {
            using var eCmd = conn.CreateCommand();
            eCmd.Transaction = tx;
            eCmd.CommandText = """
                INSERT INTO MatchEvents
                    (MatchId, Round, Tick, EventType, ActorSteamId, ActorName, TargetSteamId, TargetName,
                     Weapon, PosX, PosY, TargetX, TargetY, SpeedRatio, OvershootDeg,
                     IsAbove34Pct, WasHeadshot, IsOpeningDuel, Summary)
                VALUES
                    ($mid, $r, $t, $et, $asid, $aname, $tsid, $tname,
                     $w, $px, $py, $tx, $ty, $sr, $ov,
                     $abv, $hs, $op, $sum);
                """;
            var pMid = eCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = eCmd.Parameters.Add("$r", SqliteType.Integer);
            var pT = eCmd.Parameters.Add("$t", SqliteType.Integer);
            var pEt = eCmd.Parameters.Add("$et", SqliteType.Integer);
            var pAsid = eCmd.Parameters.Add("$asid", SqliteType.Integer);
            var pAname = eCmd.Parameters.Add("$aname", SqliteType.Text);
            var pTsid = eCmd.Parameters.Add("$tsid", SqliteType.Integer);
            var pTname = eCmd.Parameters.Add("$tname", SqliteType.Text);
            var pW = eCmd.Parameters.Add("$w", SqliteType.Text);
            var pPx = eCmd.Parameters.Add("$px", SqliteType.Real);
            var pPy = eCmd.Parameters.Add("$py", SqliteType.Real);
            var pTx = eCmd.Parameters.Add("$tx", SqliteType.Real);
            var pTy = eCmd.Parameters.Add("$ty", SqliteType.Real);
            var pSr = eCmd.Parameters.Add("$sr", SqliteType.Real);
            var pOv = eCmd.Parameters.Add("$ov", SqliteType.Real);
            var pAbv = eCmd.Parameters.Add("$abv", SqliteType.Integer);
            var pHs = eCmd.Parameters.Add("$hs", SqliteType.Integer);
            var pOp = eCmd.Parameters.Add("$op", SqliteType.Integer);
            var pSum = eCmd.Parameters.Add("$sum", SqliteType.Text);

            foreach (var ev in bundle.TimelineEvents)
            {
                pMid.Value = matchId;
                pR.Value = ev.Round;
                pT.Value = ev.Tick;
                pEt.Value = (int)ev.EventType;
                pAsid.Value = (long)ev.ActorSteamId;
                pAname.Value = ev.ActorName;
                pTsid.Value = (long)ev.TargetSteamId;
                pTname.Value = ev.TargetName;
                pW.Value = ev.Weapon;
                pPx.Value = ev.PosX;
                pPy.Value = ev.PosY;
                pTx.Value = ev.TargetX;
                pTy.Value = ev.TargetY;
                pSr.Value = ev.SpeedRatio;
                pOv.Value = ev.OvershootDeg;
                pAbv.Value = ev.IsAbove34Pct ? 1 : 0;
                pHs.Value = ev.WasHeadshot ? 1 : 0;
                pOp.Value = ev.IsOpeningDuel ? 1 : 0;
                pSum.Value = ev.Summary;
                eCmd.ExecuteNonQuery();
            }
        }

        // Insert ReplayUtilities
        if (bundle.ReplayUtilities.Count > 0)
        {
            using var uCmd = conn.CreateCommand();
            uCmd.Transaction = tx;
            uCmd.CommandText = """
                INSERT INTO ReplayUtilities
                    (MatchId, Round, StartTick, EndTick, UtilityType, ThrowerSteamId, ThrowerName, Side,
                     ThrowX, ThrowY, LandX, LandY)
                VALUES
                    ($mid, $r, $st, $et, $ut, $tsid, $tname, $side, $tx, $ty, $lx, $ly);
                """;
            var pMid = uCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = uCmd.Parameters.Add("$r", SqliteType.Integer);
            var pSt = uCmd.Parameters.Add("$st", SqliteType.Integer);
            var pEt = uCmd.Parameters.Add("$et", SqliteType.Integer);
            var pUt = uCmd.Parameters.Add("$ut", SqliteType.Integer);
            var pTsid = uCmd.Parameters.Add("$tsid", SqliteType.Integer);
            var pTname = uCmd.Parameters.Add("$tname", SqliteType.Text);
            var pSide = uCmd.Parameters.Add("$side", SqliteType.Integer);
            var pTx = uCmd.Parameters.Add("$tx", SqliteType.Real);
            var pTy = uCmd.Parameters.Add("$ty", SqliteType.Real);
            var pLx = uCmd.Parameters.Add("$lx", SqliteType.Real);
            var pLy = uCmd.Parameters.Add("$ly", SqliteType.Real);

            foreach (var u in bundle.ReplayUtilities)
            {
                pMid.Value = matchId;
                pR.Value = u.Round;
                pSt.Value = u.StartTick;
                pEt.Value = u.EndTick;
                pUt.Value = (int)u.UtilityType;
                pTsid.Value = (long)u.ThrowerSteamId;
                pTname.Value = u.ThrowerName;
                pSide.Value = u.Side;
                pTx.Value = u.ThrowX;
                pTy.Value = u.ThrowY;
                pLx.Value = u.LandX;
                pLy.Value = u.LandY;
                uCmd.ExecuteNonQuery();
            }
        }

        // Insert PlayerRoundHabits
        if (bundle.RoundHabits.Count > 0)
        {
            using var hCmd = conn.CreateCommand();
            hCmd.Transaction = tx;
            hCmd.CommandText = """
                INSERT INTO PlayerRoundHabits
                    (MatchId, Round, SteamId, UnusedUtilityValue, EnemiesBlinded, EnemyBlindDurationSec,
                     TeamFlashes, SelfFlashes, TradeKills, UntradedDeaths, AvgTtdMs,
                     TapEngagements, BurstEngagements, SprayEngagements)
                VALUES
                    ($mid, $r, $sid, $uu, $eb, $ebd, $tf, $sf, $tk, $ud, $ttd, $tap, $bst, $spr);
                """;
            var pMid = hCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = hCmd.Parameters.Add("$r", SqliteType.Integer);
            var pSid = hCmd.Parameters.Add("$sid", SqliteType.Integer);
            var pUu = hCmd.Parameters.Add("$uu", SqliteType.Integer);
            var pEb = hCmd.Parameters.Add("$eb", SqliteType.Integer);
            var pEbd = hCmd.Parameters.Add("$ebd", SqliteType.Real);
            var pTf = hCmd.Parameters.Add("$tf", SqliteType.Integer);
            var pSf = hCmd.Parameters.Add("$sf", SqliteType.Integer);
            var pTk = hCmd.Parameters.Add("$tk", SqliteType.Integer);
            var pUd = hCmd.Parameters.Add("$ud", SqliteType.Integer);
            var pTtd = hCmd.Parameters.Add("$ttd", SqliteType.Real);
            var pTap = hCmd.Parameters.Add("$tap", SqliteType.Integer);
            var pBst = hCmd.Parameters.Add("$bst", SqliteType.Integer);
            var pSpr = hCmd.Parameters.Add("$spr", SqliteType.Integer);

            foreach (var h in bundle.RoundHabits)
            {
                pMid.Value = matchId;
                pR.Value = h.Round;
                pSid.Value = (long)h.SteamId;
                pUu.Value = h.UnusedUtilityValue;
                pEb.Value = h.EnemiesBlinded;
                pEbd.Value = h.EnemyBlindDurationSec;
                pTf.Value = h.TeamFlashes;
                pSf.Value = h.SelfFlashes;
                pTk.Value = h.TradeKills;
                pUd.Value = h.UntradedDeaths;
                pTtd.Value = h.AvgTtdMs;
                pTap.Value = h.TapEngagements;
                pBst.Value = h.BurstEngagements;
                pSpr.Value = h.SprayEngagements;
                hCmd.ExecuteNonQuery();
            }
        }

        // Insert ReplayPlayerBlinds
        if (bundle.ReplayBlinds.Count > 0)
        {
            using var bCmd = conn.CreateCommand();
            bCmd.Transaction = tx;
            bCmd.CommandText = """
                INSERT INTO ReplayPlayerBlinds
                    (MatchId, Round, VictimSteamId, VictimName, AttackerSteamId, AttackerName,
                     StartTick, EndTick, DurationSec)
                VALUES
                    ($mid, $r, $vsid, $vname, $asid, $aname, $st, $et, $dur);
                """;
            var pMid = bCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = bCmd.Parameters.Add("$r", SqliteType.Integer);
            var pVsid = bCmd.Parameters.Add("$vsid", SqliteType.Integer);
            var pVname = bCmd.Parameters.Add("$vname", SqliteType.Text);
            var pAsid = bCmd.Parameters.Add("$asid", SqliteType.Integer);
            var pAname = bCmd.Parameters.Add("$aname", SqliteType.Text);
            var pSt = bCmd.Parameters.Add("$st", SqliteType.Integer);
            var pEt = bCmd.Parameters.Add("$et", SqliteType.Integer);
            var pDur = bCmd.Parameters.Add("$dur", SqliteType.Real);

            foreach (var b in bundle.ReplayBlinds)
            {
                pMid.Value = matchId;
                pR.Value = b.Round;
                pVsid.Value = (long)b.VictimSteamId;
                pVname.Value = b.VictimName;
                pAsid.Value = (long)b.AttackerSteamId;
                pAname.Value = b.AttackerName;
                pSt.Value = b.StartTick;
                pEt.Value = b.EndTick;
                pDur.Value = b.DurationSec;
                bCmd.ExecuteNonQuery();
            }
        }

        // Insert MatchChatMessages
        if (bundle.ChatMessages.Count > 0)
        {
            using var cCmd = conn.CreateCommand();
            cCmd.Transaction = tx;
            cCmd.CommandText = """
                INSERT INTO MatchChatMessages
                    (MatchId, Round, Tick, SenderSteamId, SenderName, Side, IsTeamChat, Message)
                VALUES
                    ($mid, $r, $t, $sid, $name, $side, $team, $msg);
                """;
            var pMid = cCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = cCmd.Parameters.Add("$r", SqliteType.Integer);
            var pT = cCmd.Parameters.Add("$t", SqliteType.Integer);
            var pSid = cCmd.Parameters.Add("$sid", SqliteType.Integer);
            var pName = cCmd.Parameters.Add("$name", SqliteType.Text);
            var pSide = cCmd.Parameters.Add("$side", SqliteType.Integer);
            var pTeam = cCmd.Parameters.Add("$team", SqliteType.Integer);
            var pMsg = cCmd.Parameters.Add("$msg", SqliteType.Text);

            foreach (var c in bundle.ChatMessages)
            {
                pMid.Value = matchId;
                pR.Value = c.Round;
                pT.Value = c.Tick;
                pSid.Value = (long)c.SenderSteamId;
                pName.Value = c.SenderName;
                pSide.Value = c.Side;
                pTeam.Value = c.IsTeamChat ? 1 : 0;
                pMsg.Value = c.Message;
                cCmd.ExecuteNonQuery();
            }
        }

        // Insert MatchVoiceSegments
        if (bundle.VoiceSegments.Count > 0)
        {
            using var vCmd = conn.CreateCommand();
            vCmd.Transaction = tx;
            vCmd.CommandText = """
                INSERT INTO MatchVoiceSegments
                    (MatchId, Round, SpeakerSteamId, SpeakerName, Side, StartTick, EndTick, DurationSec, AudioFilePath)
                VALUES
                    ($mid, $r, $sid, $name, $side, $st, $et, $dur, $path);
                """;
            var pMid = vCmd.Parameters.Add("$mid", SqliteType.Integer);
            var pR = vCmd.Parameters.Add("$r", SqliteType.Integer);
            var pSid = vCmd.Parameters.Add("$sid", SqliteType.Integer);
            var pName = vCmd.Parameters.Add("$name", SqliteType.Text);
            var pSide = vCmd.Parameters.Add("$side", SqliteType.Integer);
            var pSt = vCmd.Parameters.Add("$st", SqliteType.Integer);
            var pEt = vCmd.Parameters.Add("$et", SqliteType.Integer);
            var pDur = vCmd.Parameters.Add("$dur", SqliteType.Real);
            var pPath = vCmd.Parameters.Add("$path", SqliteType.Text);

            foreach (var v in bundle.VoiceSegments)
            {
                pMid.Value = matchId;
                pR.Value = v.Round;
                pSid.Value = (long)v.SpeakerSteamId;
                pName.Value = v.SpeakerName;
                pSide.Value = v.Side;
                pSt.Value = v.StartTick;
                pEt.Value = v.EndTick;
                pDur.Value = v.DurationSec;
                pPath.Value = v.AudioFilePath;
                vCmd.ExecuteNonQuery();
            }
        }

        tx.Commit();
        return matchId;
    }

    public List<MatchRecord> GetMatches(int limit = 100)
    {
        var results = new List<MatchRecord>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Id, FileHash, FilePath, FileName, MapName, Source, PlayedAt, ParsedAt,
                   TotalRounds, TargetSteamId, TargetPlayerName, ScoreCt, ScoreT, MatchResult, IsSynthetic, CustomNote
            FROM Matches
            ORDER BY PlayedAt DESC, Id DESC
            LIMIT $lim;
            """;
        cmd.Parameters.AddWithValue("$lim", limit);
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
        {
            results.Add(new MatchRecord
            {
                Id = reader.GetInt64(0),
                FileHash = reader.GetString(1),
                FilePath = reader.GetString(2),
                FileName = reader.GetString(3),
                MapName = reader.GetString(4),
                Source = reader.GetString(5),
                PlayedAt = DateTime.TryParse(reader.GetString(6), null, DateTimeStyles.RoundtripKind, out var dt) ? dt : DateTime.UtcNow,
                ParsedAt = DateTime.TryParse(reader.GetString(7), null, DateTimeStyles.RoundtripKind, out var pdt) ? pdt : DateTime.UtcNow,
                TotalRounds = reader.GetInt32(8),
                TargetSteamId = (ulong)reader.GetInt64(9),
                TargetPlayerName = reader.GetString(10),
                ScoreCt = reader.GetInt32(11),
                ScoreT = reader.GetInt32(12),
                MatchResult = reader.GetString(13),
                IsSynthetic = reader.GetInt32(14) == 1,
                CustomNote = reader.IsDBNull(15) ? string.Empty : reader.GetString(15)
            });
        }
        return results;
    }

    public void UpdateMatchNote(long matchId, string note)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "UPDATE Matches SET CustomNote = $n WHERE Id = $id;";
        cmd.Parameters.AddWithValue("$n", note?.Trim() ?? string.Empty);
        cmd.Parameters.AddWithValue("$id", matchId);
        cmd.ExecuteNonQuery();
    }

    private static string BuildTimeframeMatchSubquery(TimeframeFilter timeframe) => timeframe switch
    {
        TimeframeFilter.Last5Matches => "SELECT Id FROM Matches ORDER BY PlayedAt DESC, Id DESC LIMIT 5",
        TimeframeFilter.Last10Matches => "SELECT Id FROM Matches ORDER BY PlayedAt DESC, Id DESC LIMIT 10",
        TimeframeFilter.Last7Days => $"SELECT Id FROM Matches WHERE PlayedAt >= '{DateTime.UtcNow.AddDays(-7):O}'",
        TimeframeFilter.Last30Days => $"SELECT Id FROM Matches WHERE PlayedAt >= '{DateTime.UtcNow.AddDays(-30):O}'",
        _ => string.Empty
    };

    private static string TimeframeAndClause(TimeframeFilter timeframe, string col = "MatchId")
    {
        var sub = BuildTimeframeMatchSubquery(timeframe);
        return string.IsNullOrEmpty(sub) ? string.Empty : $"AND {col} IN ({sub})";
    }

    public List<ParsedPlayerInfo> GetKnownPlayers()
    {
        var players = new List<ParsedPlayerInfo>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT SteamId, MAX(Name) AS Name, SUM(Kills), SUM(Deaths)
            FROM MatchPlayers
            GROUP BY SteamId
            ORDER BY COUNT(*) DESC, SUM(Kills) DESC
            LIMIT 100;
            """;
        using var reader = cmd.ExecuteReader();
        while (reader.Read())
        {
            players.Add(new ParsedPlayerInfo(
                (ulong)reader.GetInt64(0),
                reader.GetString(1),
                reader.GetInt32(2),
                reader.GetInt32(3)));
        }
        return players;
    }

    public List<PlayerDetailedStats> GetAllPlayerDetailedStats(long? matchId = null)
    {
        using var conn = _db.CreateConnection();
        var list = BuildPlayerStats(conn, matchId);

        if (!matchId.HasValue)
        {
            // Compute how many individual Match MVPs each player earned across all matches
            var matchIds = new List<long>();
            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = "SELECT Id FROM Matches;";
                using var r = cmd.ExecuteReader();
                while (r.Read()) matchIds.Add(r.GetInt64(0));
            }

            var mvpCounts = new Dictionary<ulong, int>();
            foreach (var mid in matchIds)
            {
                var matchBoard = BuildPlayerStats(conn, mid);
                if (matchBoard.Count > 0)
                {
                    var mvpSid = matchBoard[0].SteamId;
                    mvpCounts[mvpSid] = mvpCounts.GetValueOrDefault(mvpSid) + 1;
                }
            }

            for (int i = 0; i < list.Count; i++)
            {
                list[i] = list[i] with
                {
                    MvpCount = mvpCounts.GetValueOrDefault(list[i].SteamId),
                    IsMvp = i == 0
                };
            }
        }

        return list;
    }

    public PlayerDetailedStats? GetMatchMvp(long matchId)
    {
        using var conn = _db.CreateConnection();
        var board = BuildPlayerStats(conn, matchId);
        return board.Count > 0 ? board[0] : null;
    }

    private static List<PlayerDetailedStats> BuildPlayerStats(SqliteConnection conn, long? matchId)
    {
        var basePlayers = new List<(ulong SteamId, string Name, int Matches, int Rounds, int Kills, int Deaths)>();
        using (var cmd = conn.CreateCommand())
        {
            var matchClause = matchId.HasValue ? "WHERE mp.MatchId = $mid" : string.Empty;
            cmd.CommandText = $"""
                SELECT mp.SteamId,
                       MAX(mp.Name),
                       COUNT(DISTINCT mp.MatchId),
                       COALESCE(SUM(m.TotalRounds), 0),
                       SUM(mp.Kills),
                       SUM(mp.Deaths)
                FROM MatchPlayers mp
                INNER JOIN Matches m ON m.Id = mp.MatchId
                {matchClause}
                GROUP BY mp.SteamId;
                """;
            if (matchId.HasValue) cmd.Parameters.AddWithValue("$mid", matchId.Value);
            using var r = cmd.ExecuteReader();
            while (r.Read())
            {
                basePlayers.Add((
                    (ulong)r.GetInt64(0),
                    r.GetString(1),
                    r.GetInt32(2),
                    r.GetInt32(3),
                    r.GetInt32(4),
                    r.GetInt32(5)));
            }
        }

        // Per-player shot aggregates
        var shotMap = new Dictionary<ulong, (int Total, int Acc, int Hits, int Hs, int NormTot, int NormAcc, int TiltTot, int TiltAcc)>();
        using (var cmd = conn.CreateCommand())
        {
            var matchClause = matchId.HasValue ? "AND MatchId = $mid" : string.Empty;
            cmd.CommandText = $"""
                SELECT SteamId,
                       COUNT(*),
                       COALESCE(SUM(CASE WHEN IsAbove34Pct = 0 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN DidHit = 1 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN WasHeadshot = 1 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN LossStreak < 3 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN LossStreak < 3 AND IsAbove34Pct = 0 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN LossStreak >= 3 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN LossStreak >= 3 AND IsAbove34Pct = 0 THEN 1 ELSE 0 END), 0)
                FROM Shots
                WHERE IsFirstShotInDuel = 1 {matchClause}
                GROUP BY SteamId;
                """;
            if (matchId.HasValue) cmd.Parameters.AddWithValue("$mid", matchId.Value);
            using var r = cmd.ExecuteReader();
            while (r.Read())
            {
                shotMap[(ulong)r.GetInt64(0)] = (
                    r.GetInt32(1), r.GetInt32(2), r.GetInt32(3), r.GetInt32(4),
                    r.GetInt32(5), r.GetInt32(6), r.GetInt32(7), r.GetInt32(8));
            }
        }

        // Per-player flick aggregates
        var flickMap = new Dictionary<ulong, (int Total, int Over, int Under, int On, double AvgOver, double AvgMicro)>();
        using (var cmd = conn.CreateCommand())
        {
            var matchClause = matchId.HasValue ? "WHERE MatchId = $mid" : string.Empty;
            cmd.CommandText = $"""
                SELECT SteamId,
                       COUNT(*),
                       COALESCE(SUM(CASE WHEN Classification = 1 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN Classification = 2 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN Classification = 0 THEN 1 ELSE 0 END), 0),
                       COALESCE(AVG(OvershootDeg), 0),
                       COALESCE(AVG(MicroCorrectionDeg), 0)
                FROM FlickEvents
                {matchClause}
                GROUP BY SteamId;
                """;
            if (matchId.HasValue) cmd.Parameters.AddWithValue("$mid", matchId.Value);
            using var r = cmd.ExecuteReader();
            while (r.Read())
            {
                flickMap[(ulong)r.GetInt64(0)] = (
                    r.GetInt32(1), r.GetInt32(2), r.GetInt32(3), r.GetInt32(4),
                    r.GetDouble(5), r.GetDouble(6));
            }
        }

        // Per-player opening duel aggregates
        var openMap = new Dictionary<ulong, (int Total, int Won)>();
        using (var cmd = conn.CreateCommand())
        {
            var matchClause = matchId.HasValue ? "AND MatchId = $mid" : string.Empty;
            cmd.CommandText = $"""
                SELECT PlayerSteamId,
                       COUNT(*),
                       COALESCE(SUM(CASE WHEN Won = 1 THEN 1 ELSE 0 END), 0)
                FROM Duels
                WHERE IsOpeningDuel = 1 {matchClause}
                GROUP BY PlayerSteamId;
                """;
            if (matchId.HasValue) cmd.Parameters.AddWithValue("$mid", matchId.Value);
            using var r = cmd.ExecuteReader();
            while (r.Read())
            {
                openMap[(ulong)r.GetInt64(0)] = (r.GetInt32(1), r.GetInt32(2));
            }
        }

        var list = new List<PlayerDetailedStats>(basePlayers.Count);
        foreach (var bp in basePlayers)
        {
            var sh = shotMap.GetValueOrDefault(bp.SteamId);
            var fl = flickMap.GetValueOrDefault(bp.SteamId);
            var op = openMap.GetValueOrDefault(bp.SteamId);

            double csPct = sh.Total == 0 ? 0 : 100.0 * sh.Acc / sh.Total;
            double hsPct = sh.Hits == 0 ? 0 : 100.0 * sh.Hs / sh.Hits;
            double overPct = fl.Total == 0 ? 0 : 100.0 * fl.Over / fl.Total;
            double underPct = fl.Total == 0 ? 0 : 100.0 * fl.Under / fl.Total;
            double onPct = fl.Total == 0 ? 0 : 100.0 * fl.On / fl.Total;
            double openWinPct = op.Total == 0 ? 0 : 100.0 * op.Won / op.Total;
            double normCs = sh.NormTot == 0 ? 0 : 100.0 * sh.NormAcc / sh.NormTot;
            double tiltCs = sh.TiltTot == 0 ? 0 : 100.0 * sh.TiltAcc / sh.TiltTot;
            double tiltDelta = sh.TiltTot == 0 ? 0 : tiltCs - normCs;

            var breakdown = PlayerScoringService.Calculate(
                bp.Kills,
                bp.Deaths,
                bp.Rounds,
                csPct,
                hsPct,
                onPct,
                fl.AvgOver,
                op.Total,
                openWinPct,
                tiltDelta);

            list.Add(new PlayerDetailedStats
            {
                SteamId = bp.SteamId,
                PlayerName = bp.Name,
                MatchesPlayed = bp.Matches,
                TotalRounds = bp.Rounds,
                Kills = bp.Kills,
                Deaths = bp.Deaths,
                FirstShots = sh.Total,
                CounterStrafePct = csPct,
                HeadshotPct = hsPct,
                FlickCount = fl.Total,
                OverflickPct = overPct,
                UnderflickPct = underPct,
                OnTargetPct = onPct,
                AvgOvershootDeg = fl.AvgOver,
                AvgMicroCorrectionDeg = fl.AvgMicro,
                OpeningDuels = op.Total,
                OpeningDuelWinPct = openWinPct,
                TiltCounterStrafeDelta = tiltDelta,
                Score = breakdown.TotalScore,
                Grade = breakdown.Grade,
                Breakdown = breakdown
            });
        }

        // Sort by Score descending and assign Rank 1..N + Match MVP
        list = list.OrderByDescending(p => p.Score).ThenByDescending(p => p.KdRatio).ToList();
        for (int i = 0; i < list.Count; i++)
        {
            list[i] = list[i] with
            {
                Rank = i + 1,
                IsMvp = i == 0,
                MvpCount = (matchId.HasValue && i == 0) ? 1 : 0
            };
        }

        return list;
    }

    public void DeleteMatch(long matchId)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "DELETE FROM Matches WHERE Id = $id;";
        cmd.Parameters.AddWithValue("$id", matchId);
        cmd.ExecuteNonQuery();
    }

    public void DeleteSyntheticMatches()
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "DELETE FROM Matches WHERE IsSynthetic = 1;";
        cmd.ExecuteNonQuery();
    }

    public void ClearAllData()
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "DELETE FROM Matches;";
        cmd.ExecuteNonQuery();
    }

    public OverviewMetrics GetOverviewMetrics(ulong? steamId = null, TimeframeFilter timeframe = TimeframeFilter.All)
    {
        using var conn = _db.CreateConnection();
        var tfClause = TimeframeAndClause(timeframe);

        int totalMatches;
        using (var cmd = conn.CreateCommand())
        {
            if (steamId is > 0)
            {
                cmd.CommandText = $"SELECT COUNT(DISTINCT MatchId) FROM MatchPlayers WHERE SteamId = $sid {tfClause};";
                cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
            }
            else
            {
                var sub = BuildTimeframeMatchSubquery(timeframe);
                cmd.CommandText = string.IsNullOrEmpty(sub)
                    ? "SELECT COUNT(*) FROM Matches;"
                    : $"SELECT COUNT(*) FROM ({sub});";
            }
            totalMatches = Convert.ToInt32(cmd.ExecuteScalar());
        }

        int totalFirstShots = 0;
        int accurateShots = 0;
        using (var cmd = conn.CreateCommand())
        {
            var playerClause = steamId is > 0 ? "AND SteamId = $sid" : string.Empty;
            cmd.CommandText = $"""
                SELECT COUNT(*), COALESCE(SUM(CASE WHEN IsAbove34Pct = 0 THEN 1 ELSE 0 END), 0)
                FROM Shots WHERE IsFirstShotInDuel = 1 {playerClause} {tfClause};
                """;
            if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
            using var r = cmd.ExecuteReader();
            if (r.Read())
            {
                totalFirstShots = r.GetInt32(0);
                accurateShots = r.GetInt32(1);
            }
        }

        int totalFlicks = 0, overflicks = 0, underflicks = 0, onTarget = 0;
        double avgOvershoot = 0;
        using (var cmd = conn.CreateCommand())
        {
            var playerClause = steamId is > 0 ? "AND SteamId = $sid" : string.Empty;
            cmd.CommandText = $"""
                SELECT COUNT(*),
                       COALESCE(SUM(CASE WHEN Classification = 1 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN Classification = 2 THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN Classification = 0 THEN 1 ELSE 0 END), 0),
                       COALESCE(AVG(OvershootDeg), 0)
                FROM FlickEvents WHERE 1=1 {playerClause} {tfClause};
                """;
            if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
            using var r = cmd.ExecuteReader();
            if (r.Read())
            {
                totalFlicks = r.GetInt32(0);
                overflicks = r.GetInt32(1);
                underflicks = r.GetInt32(2);
                onTarget = r.GetInt32(3);
                avgOvershoot = r.GetDouble(4);
            }
        }

        int openingTotal = 0, openingWon = 0;
        using (var cmd = conn.CreateCommand())
        {
            var playerClause = steamId is > 0 ? "AND PlayerSteamId = $sid" : string.Empty;
            cmd.CommandText = $"""
                SELECT COUNT(*), COALESCE(SUM(CASE WHEN Won = 1 THEN 1 ELSE 0 END), 0)
                FROM Duels WHERE IsOpeningDuel = 1 {playerClause} {tfClause};
                """;
            if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
            using var r = cmd.ExecuteReader();
            if (r.Read())
            {
                openingTotal = r.GetInt32(0);
                openingWon = r.GetInt32(1);
            }
        }

        var tilt = GetTiltComparison(conn, steamId, tfClause);

        return new OverviewMetrics
        {
            TotalMatches = totalMatches,
            TotalFirstShots = totalFirstShots,
            CounterStrafeAccuracyPct = totalFirstShots == 0 ? 0 : (double)accurateShots / totalFirstShots * 100.0,
            OverflickPct = totalFlicks == 0 ? 0 : (double)overflicks / totalFlicks * 100.0,
            UnderflickPct = totalFlicks == 0 ? 0 : (double)underflicks / totalFlicks * 100.0,
            OnTargetPct = totalFlicks == 0 ? 0 : (double)onTarget / totalFlicks * 100.0,
            AvgOvershootDeg = avgOvershoot,
            OpeningDuelsTotal = openingTotal,
            OpeningDuelWinratePct = openingTotal == 0 ? 0 : (double)openingWon / openingTotal * 100.0,
            Tilt = tilt
        };
    }

    private static TiltComparison GetTiltComparison(SqliteConnection conn, ulong? steamId, string tfClause)
    {
        var shotPlayer = steamId is > 0 ? "AND SteamId = $sid" : string.Empty;
        var duelPlayer = steamId is > 0 ? "AND PlayerSteamId = $sid" : string.Empty;

        int normalShots = 0, normalAcc = 0, tiltedShots = 0, tiltedAcc = 0;
        using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = $"""
                SELECT CASE WHEN LossStreak >= 3 THEN 1 ELSE 0 END AS IsTilted,
                       COUNT(*),
                       COALESCE(SUM(CASE WHEN IsAbove34Pct = 0 THEN 1 ELSE 0 END), 0)
                FROM Shots
                WHERE IsFirstShotInDuel = 1 {shotPlayer} {tfClause}
                GROUP BY IsTilted;
                """;
            if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
            using var r = cmd.ExecuteReader();
            while (r.Read())
            {
                bool tilted = r.GetInt32(0) == 1;
                if (tilted) { tiltedShots = r.GetInt32(1); tiltedAcc = r.GetInt32(2); }
                else { normalShots = r.GetInt32(1); normalAcc = r.GetInt32(2); }
            }
        }

        int normalFlicks = 0, normalOver = 0, tiltedFlicks = 0, tiltedOver = 0;
        using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = $"""
                SELECT CASE WHEN LossStreak >= 3 THEN 1 ELSE 0 END AS IsTilted,
                       COUNT(*),
                       COALESCE(SUM(CASE WHEN Classification = 1 THEN 1 ELSE 0 END), 0)
                FROM FlickEvents
                WHERE 1=1 {shotPlayer} {tfClause}
                GROUP BY IsTilted;
                """;
            if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
            using var r = cmd.ExecuteReader();
            while (r.Read())
            {
                bool tilted = r.GetInt32(0) == 1;
                if (tilted) { tiltedFlicks = r.GetInt32(1); tiltedOver = r.GetInt32(2); }
                else { normalFlicks = r.GetInt32(1); normalOver = r.GetInt32(2); }
            }
        }

        int normalOpen = 0, normalWin = 0, tiltedOpen = 0, tiltedWin = 0;
        using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = $"""
                SELECT CASE WHEN LossStreak >= 3 THEN 1 ELSE 0 END AS IsTilted,
                       COUNT(*),
                       COALESCE(SUM(CASE WHEN Won = 1 THEN 1 ELSE 0 END), 0)
                FROM Duels
                WHERE IsOpeningDuel = 1 {duelPlayer} {tfClause}
                GROUP BY IsTilted;
                """;
            if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
            using var r = cmd.ExecuteReader();
            while (r.Read())
            {
                bool tilted = r.GetInt32(0) == 1;
                if (tilted) { tiltedOpen = r.GetInt32(1); tiltedWin = r.GetInt32(2); }
                else { normalOpen = r.GetInt32(1); normalWin = r.GetInt32(2); }
            }
        }

        return new TiltComparison
        {
            NormalRoundsShots = normalShots,
            TiltedRoundsShots = tiltedShots,
            NormalCounterStrafePct = normalShots == 0 ? 0 : (double)normalAcc / normalShots * 100.0,
            TiltedCounterStrafePct = tiltedShots == 0 ? 0 : (double)tiltedAcc / tiltedShots * 100.0,
            NormalOverflickPct = normalFlicks == 0 ? 0 : (double)normalOver / normalFlicks * 100.0,
            TiltedOverflickPct = tiltedFlicks == 0 ? 0 : (double)tiltedOver / tiltedFlicks * 100.0,
            NormalOpeningWinPct = normalOpen == 0 ? 0 : (double)normalWin / normalOpen * 100.0,
            TiltedOpeningWinPct = tiltedOpen == 0 ? 0 : (double)tiltedWin / tiltedOpen * 100.0
        };
    }

    public List<ShotEvent> GetFirstShots(string? weaponFilter = null, ulong? steamId = null, int limit = 5000, TimeframeFilter timeframe = TimeframeFilter.All)
    {
        var list = new List<ShotEvent>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();

        var clauses = new List<string> { "IsFirstShotInDuel = 1" };
        if (weaponFilter is not null and not "All")
        {
            clauses.Add("Weapon = $w");
            cmd.Parameters.AddWithValue("$w", weaponFilter);
        }
        if (steamId is > 0)
        {
            clauses.Add("SteamId = $sid");
            cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
        }
        var tfSub = BuildTimeframeMatchSubquery(timeframe);
        if (!string.IsNullOrEmpty(tfSub))
            clauses.Add($"MatchId IN ({tfSub})");

        cmd.CommandText = $"""
            SELECT Id, MatchId, Round, Tick, SteamId, Weapon, SpeedXY, MaxWeaponSpeed, SpeedRatio,
                   IsAbove34Pct, IsFirstShotInDuel, IsCrouched, IsAirborne, DidHit, WasHeadshot,
                   PosX, PosY, PosZ, LossStreak
            FROM Shots
            WHERE {string.Join(" AND ", clauses)}
            ORDER BY Id DESC
            LIMIT $lim;
            """;
        cmd.Parameters.AddWithValue("$lim", limit);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new ShotEvent
            {
                Id = r.GetInt64(0),
                MatchId = r.GetInt64(1),
                Round = r.GetInt32(2),
                Tick = r.GetInt32(3),
                SteamId = (ulong)r.GetInt64(4),
                Weapon = r.GetString(5),
                SpeedXY = r.GetDouble(6),
                MaxWeaponSpeed = r.GetDouble(7),
                SpeedRatio = r.GetDouble(8),
                IsAbove34Pct = r.GetInt32(9) == 1,
                IsFirstShotInDuel = r.GetInt32(10) == 1,
                IsCrouched = r.GetInt32(11) == 1,
                IsAirborne = r.GetInt32(12) == 1,
                DidHit = r.GetInt32(13) == 1,
                WasHeadshot = r.GetInt32(14) == 1,
                PosX = r.GetFloat(15),
                PosY = r.GetFloat(16),
                PosZ = r.GetFloat(17),
                LossStreak = r.GetInt32(18)
            });
        }
        return list;
    }

    public List<WeaponStatSummary> GetWeaponCounterStrafeBreakdown(ulong? steamId = null, TimeframeFilter timeframe = TimeframeFilter.All)
    {
        var list = new List<WeaponStatSummary>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        var playerClause = steamId is > 0 ? "AND SteamId = $sid" : string.Empty;
        var tfClause = TimeframeAndClause(timeframe);
        cmd.CommandText = $"""
            SELECT Weapon,
                   COUNT(*) AS Total,
                   SUM(CASE WHEN IsAbove34Pct = 0 THEN 1 ELSE 0 END) AS Accurate,
                   AVG(SpeedRatio) AS AvgRatio,
                   CASE WHEN SUM(CASE WHEN IsAbove34Pct = 0 THEN 1 ELSE 0 END) = 0 THEN 0.0
                        ELSE 100.0 * SUM(CASE WHEN IsAbove34Pct = 0 AND DidHit = 1 THEN 1 ELSE 0 END)
                             / SUM(CASE WHEN IsAbove34Pct = 0 THEN 1 ELSE 0 END) END AS HitAcc,
                   CASE WHEN SUM(CASE WHEN IsAbove34Pct = 1 THEN 1 ELSE 0 END) = 0 THEN 0.0
                        ELSE 100.0 * SUM(CASE WHEN IsAbove34Pct = 1 AND DidHit = 1 THEN 1 ELSE 0 END)
                             / SUM(CASE WHEN IsAbove34Pct = 1 THEN 1 ELSE 0 END) END AS HitMov
            FROM Shots
            WHERE IsFirstShotInDuel = 1 {playerClause} {tfClause}
            GROUP BY Weapon
            ORDER BY Total DESC;
            """;
        if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new WeaponStatSummary
            {
                Weapon = r.GetString(0),
                TotalFirstShots = r.GetInt32(1),
                AccurateShots = r.GetInt32(2),
                AvgSpeedRatio = r.GetDouble(3),
                HitRateAccuratePct = r.GetDouble(4),
                HitRateMovingPct = r.GetDouble(5)
            });
        }
        return list;
    }

    public List<FlickEvent> GetFlickEvents(ulong? steamId = null, int limit = 5000, TimeframeFilter timeframe = TimeframeFilter.All)
    {
        var list = new List<FlickEvent>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        var playerClause = steamId is > 0 ? "AND SteamId = $sid" : string.Empty;
        var tfClause = TimeframeAndClause(timeframe);
        cmd.CommandText = $"""
            SELECT Id, MatchId, Round, Tick, SteamId, Weapon, YawDelta100ms, PitchDelta100ms,
                   OvershootDeg, MicroCorrectionDeg, Classification, DidHit, LossStreak
            FROM FlickEvents
            WHERE 1=1 {playerClause} {tfClause}
            ORDER BY Id DESC
            LIMIT $lim;
            """;
        if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
        cmd.Parameters.AddWithValue("$lim", limit);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new FlickEvent
            {
                Id = r.GetInt64(0),
                MatchId = r.GetInt64(1),
                Round = r.GetInt32(2),
                Tick = r.GetInt32(3),
                SteamId = (ulong)r.GetInt64(4),
                Weapon = r.GetString(5),
                YawDelta100ms = r.GetDouble(6),
                PitchDelta100ms = r.GetDouble(7),
                OvershootDeg = r.GetDouble(8),
                MicroCorrectionDeg = r.GetDouble(9),
                Classification = (FlickClassification)r.GetInt32(10),
                DidHit = r.GetInt32(11) == 1,
                LossStreak = r.GetInt32(12)
            });
        }
        return list;
    }

    public List<DuelEvent> GetDuels(string? mapName = null, string? side = null, bool openingOnly = false, ulong? steamId = null)
    {
        var list = new List<DuelEvent>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();

        var clauses = new List<string>();
        if (!string.IsNullOrWhiteSpace(mapName) && mapName != "All")
        {
            clauses.Add("MapName = $map");
            cmd.Parameters.AddWithValue("$map", mapName);
        }
        if (!string.IsNullOrWhiteSpace(side) && side != "Both")
        {
            clauses.Add("Side = $side");
            cmd.Parameters.AddWithValue("$side", side);
        }
        if (openingOnly)
        {
            clauses.Add("IsOpeningDuel = 1");
        }
        if (steamId is > 0)
        {
            clauses.Add("PlayerSteamId = $sid");
            cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
        }

        var where = clauses.Count > 0 ? "WHERE " + string.Join(" AND ", clauses) : string.Empty;
        cmd.CommandText = $"""
            SELECT Id, MatchId, Round, Tick, MapName, Side, IsOpeningDuel, Won,
                   PlayerSteamId, EnemySteamId, Weapon,
                   PlayerX, PlayerY, PlayerZ, EnemyX, EnemyY, EnemyZ, LossStreak
            FROM Duels
            {where}
            ORDER BY Id DESC;
            """;

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new DuelEvent
            {
                Id = r.GetInt64(0),
                MatchId = r.GetInt64(1),
                Round = r.GetInt32(2),
                Tick = r.GetInt32(3),
                MapName = r.GetString(4),
                Side = r.GetString(5),
                IsOpeningDuel = r.GetInt32(6) == 1,
                Won = r.GetInt32(7) == 1,
                PlayerSteamId = (ulong)r.GetInt64(8),
                EnemySteamId = (ulong)r.GetInt64(9),
                Weapon = r.GetString(10),
                PlayerX = r.GetFloat(11),
                PlayerY = r.GetFloat(12),
                PlayerZ = r.GetFloat(13),
                EnemyX = r.GetFloat(14),
                EnemyY = r.GetFloat(15),
                EnemyZ = r.GetFloat(16),
                LossStreak = r.GetInt32(17)
            });
        }
        return list;
    }

    public List<string> GetPlayedMaps()
    {
        var maps = new List<string>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT DISTINCT MapName FROM Matches ORDER BY MapName;";
        using var r = cmd.ExecuteReader();
        while (r.Read())
            maps.Add(r.GetString(0));
        return maps;
    }

    public List<MatchTrendPoint> GetMatchTrends(int lastN = 15, ulong? steamId = null)
    {
        var matches = GetMatches(lastN).OrderBy(m => m.PlayedAt).ToList();
        if (matches.Count == 0) return new List<MatchTrendPoint>();

        using var conn = _db.CreateConnection();
        var points = new List<MatchTrendPoint>(matches.Count);
        var shotPlayerClause = steamId is > 0 ? "AND SteamId = $sid" : string.Empty;
        var duelPlayerClause = steamId is > 0 ? "AND PlayerSteamId = $sid" : string.Empty;

        foreach (var m in matches)
        {
            double csPct = 0, overPct = 0, openPct = 0;

            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = $"""
                    SELECT COUNT(*), COALESCE(SUM(CASE WHEN IsAbove34Pct = 0 THEN 1 ELSE 0 END), 0)
                    FROM Shots WHERE MatchId = $mid AND IsFirstShotInDuel = 1 {shotPlayerClause};
                    """;
                cmd.Parameters.AddWithValue("$mid", m.Id);
                if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
                using var r = cmd.ExecuteReader();
                if (r.Read() && r.GetInt32(0) > 0)
                    csPct = 100.0 * r.GetInt32(1) / r.GetInt32(0);
            }

            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = $"""
                    SELECT COUNT(*), COALESCE(SUM(CASE WHEN Classification = 1 THEN 1 ELSE 0 END), 0)
                    FROM FlickEvents WHERE MatchId = $mid {shotPlayerClause};
                    """;
                cmd.Parameters.AddWithValue("$mid", m.Id);
                if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
                using var r = cmd.ExecuteReader();
                if (r.Read() && r.GetInt32(0) > 0)
                    overPct = 100.0 * r.GetInt32(1) / r.GetInt32(0);
            }

            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = $"""
                    SELECT COUNT(*), COALESCE(SUM(CASE WHEN Won = 1 THEN 1 ELSE 0 END), 0)
                    FROM Duels WHERE MatchId = $mid AND IsOpeningDuel = 1 {duelPlayerClause};
                    """;
                cmd.Parameters.AddWithValue("$mid", m.Id);
                if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
                using var r = cmd.ExecuteReader();
                if (r.Read() && r.GetInt32(0) > 0)
                    openPct = 100.0 * r.GetInt32(1) / r.GetInt32(0);
            }

            points.Add(new MatchTrendPoint(
                $"{m.PlayedAt:MM/dd} {m.MapName.Replace("de_", "")}",
                m.MapName,
                csPct,
                overPct,
                openPct));
        }

        return points;
    }

    public List<int> GetReplayRoundNumbers(long matchId)
    {
        var rounds = new List<int>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT Round FROM ReplayRounds WHERE MatchId = $mid ORDER BY Round;";
        cmd.Parameters.AddWithValue("$mid", matchId);
        using var r = cmd.ExecuteReader();
        while (r.Read())
            rounds.Add(r.GetInt32(0));
        return rounds;
    }

    public ReplayRoundData? GetReplayRound(long matchId, int round)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Round, StartTick, EndTick, FrameIntervalTicks, FramesBlob
            FROM ReplayRounds
            WHERE MatchId = $mid AND Round = $r
            LIMIT 1;
            """;
        cmd.Parameters.AddWithValue("$mid", matchId);
        cmd.Parameters.AddWithValue("$r", round);
        using var r = cmd.ExecuteReader();
        if (!r.Read()) return null;

        var blob = (byte[])r.GetValue(4);
        var frames = ReplayFrameSerializer.Deserialize(blob);
        return new ReplayRoundData(r.GetInt32(0), r.GetInt32(1), r.GetInt32(2), r.GetInt32(3), frames);
    }

    public List<MatchTimelineEvent> GetMatchEvents(long matchId, int? round = null)
    {
        var list = new List<MatchTimelineEvent>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = round.HasValue
            ? """
              SELECT Id, MatchId, Round, Tick, EventType, ActorSteamId, ActorName, TargetSteamId, TargetName,
                     Weapon, PosX, PosY, TargetX, TargetY, SpeedRatio, OvershootDeg,
                     IsAbove34Pct, WasHeadshot, IsOpeningDuel, Summary
              FROM MatchEvents
              WHERE MatchId = $mid AND Round = $r
              ORDER BY Tick ASC, Id ASC;
              """
            : """
              SELECT Id, MatchId, Round, Tick, EventType, ActorSteamId, ActorName, TargetSteamId, TargetName,
                     Weapon, PosX, PosY, TargetX, TargetY, SpeedRatio, OvershootDeg,
                     IsAbove34Pct, WasHeadshot, IsOpeningDuel, Summary
              FROM MatchEvents
              WHERE MatchId = $mid
              ORDER BY Round ASC, Tick ASC, Id ASC;
              """;
        cmd.Parameters.AddWithValue("$mid", matchId);
        if (round.HasValue) cmd.Parameters.AddWithValue("$r", round.Value);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new MatchTimelineEvent
            {
                Id = r.GetInt64(0),
                MatchId = r.GetInt64(1),
                Round = r.GetInt32(2),
                Tick = r.GetInt32(3),
                EventType = (MatchEventType)r.GetInt32(4),
                ActorSteamId = (ulong)r.GetInt64(5),
                ActorName = r.GetString(6),
                TargetSteamId = (ulong)r.GetInt64(7),
                TargetName = r.GetString(8),
                Weapon = r.GetString(9),
                PosX = r.GetFloat(10),
                PosY = r.GetFloat(11),
                TargetX = r.GetFloat(12),
                TargetY = r.GetFloat(13),
                SpeedRatio = r.GetDouble(14),
                OvershootDeg = r.GetDouble(15),
                IsAbove34Pct = r.GetInt32(16) == 1,
                WasHeadshot = r.GetInt32(17) == 1,
                IsOpeningDuel = r.GetInt32(18) == 1,
                Summary = r.GetString(19)
            });
        }
        return list;
    }

    public List<ReplayUtilityEvent> GetReplayUtilities(long matchId, int round)
    {
        var list = new List<ReplayUtilityEvent>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Id, MatchId, Round, StartTick, EndTick, UtilityType,
                   ThrowerSteamId, ThrowerName, Side, ThrowX, ThrowY, LandX, LandY
            FROM ReplayUtilities
            WHERE MatchId = $mid AND Round = $r
            ORDER BY StartTick ASC;
            """;
        cmd.Parameters.AddWithValue("$mid", matchId);
        cmd.Parameters.AddWithValue("$r", round);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new ReplayUtilityEvent
            {
                Id = r.GetInt64(0),
                MatchId = r.GetInt64(1),
                Round = r.GetInt32(2),
                StartTick = r.GetInt32(3),
                EndTick = r.GetInt32(4),
                UtilityType = (UtilityType)r.GetInt32(5),
                ThrowerSteamId = (ulong)r.GetInt64(6),
                ThrowerName = r.GetString(7),
                Side = (byte)r.GetInt32(8),
                ThrowX = r.GetFloat(9),
                ThrowY = r.GetFloat(10),
                LandX = r.GetFloat(11),
                LandY = r.GetFloat(12)
            });
        }
        return list;
    }

    public List<ReplayBlindEvent> GetReplayBlinds(long matchId, int round)
    {
        var list = new List<ReplayBlindEvent>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Id, MatchId, Round, VictimSteamId, VictimName, AttackerSteamId, AttackerName,
                   StartTick, EndTick, DurationSec
            FROM ReplayPlayerBlinds
            WHERE MatchId = $mid AND Round = $r
            ORDER BY StartTick ASC;
            """;
        cmd.Parameters.AddWithValue("$mid", matchId);
        cmd.Parameters.AddWithValue("$r", round);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new ReplayBlindEvent
            {
                Id = r.GetInt64(0),
                MatchId = r.GetInt64(1),
                Round = r.GetInt32(2),
                VictimSteamId = (ulong)r.GetInt64(3),
                VictimName = r.GetString(4),
                AttackerSteamId = (ulong)r.GetInt64(5),
                AttackerName = r.GetString(6),
                StartTick = r.GetInt32(7),
                EndTick = r.GetInt32(8),
                DurationSec = r.GetDouble(9)
            });
        }
        return list;
    }

    public List<MatchChatMessage> GetMatchChatMessages(long matchId, int? round = null)
    {
        var list = new List<MatchChatMessage>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = round.HasValue
            ? """
              SELECT Id, MatchId, Round, Tick, SenderSteamId, SenderName, Side, IsTeamChat, Message
              FROM MatchChatMessages
              WHERE MatchId = $mid AND Round = $r
              ORDER BY Tick ASC, Id ASC;
              """
            : """
              SELECT Id, MatchId, Round, Tick, SenderSteamId, SenderName, Side, IsTeamChat, Message
              FROM MatchChatMessages
              WHERE MatchId = $mid
              ORDER BY Round ASC, Tick ASC, Id ASC;
              """;
        cmd.Parameters.AddWithValue("$mid", matchId);
        if (round.HasValue) cmd.Parameters.AddWithValue("$r", round.Value);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new MatchChatMessage
            {
                Id = r.GetInt64(0),
                MatchId = r.GetInt64(1),
                Round = r.GetInt32(2),
                Tick = r.GetInt32(3),
                SenderSteamId = (ulong)r.GetInt64(4),
                SenderName = r.GetString(5),
                Side = (byte)r.GetInt32(6),
                IsTeamChat = r.GetInt32(7) == 1,
                Message = r.GetString(8)
            });
        }
        return list;
    }

    public List<MatchVoiceSegment> GetMatchVoiceSegments(long matchId, int round)
    {
        var list = new List<MatchVoiceSegment>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Id, MatchId, Round, SpeakerSteamId, SpeakerName, Side, StartTick, EndTick, DurationSec, AudioFilePath
            FROM MatchVoiceSegments
            WHERE MatchId = $mid AND Round = $r
            ORDER BY StartTick ASC, Id ASC;
            """;
        cmd.Parameters.AddWithValue("$mid", matchId);
        cmd.Parameters.AddWithValue("$r", round);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new MatchVoiceSegment
            {
                Id = r.GetInt64(0),
                MatchId = r.GetInt64(1),
                Round = r.GetInt32(2),
                SpeakerSteamId = (ulong)r.GetInt64(3),
                SpeakerName = r.GetString(4),
                Side = (byte)r.GetInt32(5),
                StartTick = r.GetInt32(6),
                EndTick = r.GetInt32(7),
                DurationSec = r.GetDouble(8),
                AudioFilePath = r.GetString(9)
            });
        }
        return list;
    }

    public HabitLabMetrics GetHabitLabMetrics(ulong? steamId = null, TimeframeFilter timeframe = TimeframeFilter.All)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        var playerClause = steamId is > 0 ? "AND SteamId = $sid" : string.Empty;
        var tfClause = TimeframeAndClause(timeframe);
        cmd.CommandText = $"""
            SELECT COUNT(*),
                   COALESCE(AVG(UnusedUtilityValue), 0),
                   COALESCE(SUM(UnusedUtilityValue), 0),
                   COALESCE(SUM(EnemiesBlinded), 0),
                   COALESCE(SUM(EnemyBlindDurationSec), 0),
                   COALESCE(SUM(TeamFlashes), 0),
                   COALESCE(SUM(SelfFlashes), 0),
                   COALESCE(SUM(TradeKills), 0),
                   COALESCE(SUM(UntradedDeaths), 0),
                   COALESCE(AVG(CASE WHEN AvgTtdMs > 0 THEN AvgTtdMs END), 0),
                   COALESCE(SUM(TapEngagements), 0),
                   COALESCE(SUM(BurstEngagements), 0),
                   COALESCE(SUM(SprayEngagements), 0)
            FROM PlayerRoundHabits
            WHERE 1=1 {playerClause} {tfClause};
            """;
        if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);

        using var r = cmd.ExecuteReader();
        if (!r.Read()) return new HabitLabMetrics();

        int enemiesBlinded = r.GetInt32(3);
        double totalBlindSec = r.GetDouble(4);

        return new HabitLabMetrics
        {
            RoundsTracked = r.GetInt32(0),
            AvgUnusedUtilityDollars = r.GetDouble(1),
            TotalUnusedUtilityDollars = r.GetInt32(2),
            EnemiesBlinded = enemiesBlinded,
            AvgEnemyBlindSec = enemiesBlinded == 0 ? 0 : totalBlindSec / enemiesBlinded,
            TeamFlashes = r.GetInt32(5),
            SelfFlashes = r.GetInt32(6),
            TradeKills = r.GetInt32(7),
            UntradedDeaths = r.GetInt32(8),
            AvgTtdMs = r.GetDouble(9),
            TapCount = r.GetInt32(10),
            BurstCount = r.GetInt32(11),
            SprayCount = r.GetInt32(12)
        };
    }

    public List<SessionFatiguePoint> GetSessionFatigueCurve(ulong? steamId = null)
    {
        var matches = GetMatches(100).OrderBy(m => m.PlayedAt).ToList();
        if (matches.Count == 0) return new List<SessionFatiguePoint>();

        // Group consecutive matches played within 3 hours into a gaming session
        var buckets = new Dictionary<int, List<(double CsPct, double OverPct)>>();
        int gameNum = 1;
        DateTime? prevTime = null;

        using var conn = _db.CreateConnection();
        var shotClause = steamId is > 0 ? "AND SteamId = $sid" : string.Empty;

        foreach (var m in matches)
        {
            if (prevTime.HasValue && (m.PlayedAt - prevTime.Value).TotalHours <= 3.0)
                gameNum = Math.Min(gameNum + 1, 5);
            else
                gameNum = 1;
            prevTime = m.PlayedAt;

            double csPct = 0, overPct = 0;
            bool hasShots = false;

            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = $"""
                    SELECT COUNT(*), COALESCE(SUM(CASE WHEN IsAbove34Pct = 0 THEN 1 ELSE 0 END), 0)
                    FROM Shots WHERE MatchId = $mid AND IsFirstShotInDuel = 1 {shotClause};
                    """;
                cmd.Parameters.AddWithValue("$mid", m.Id);
                if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
                using var r = cmd.ExecuteReader();
                if (r.Read() && r.GetInt32(0) > 0)
                {
                    hasShots = true;
                    csPct = 100.0 * r.GetInt32(1) / r.GetInt32(0);
                }
            }

            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = $"""
                    SELECT COUNT(*), COALESCE(SUM(CASE WHEN Classification = 1 THEN 1 ELSE 0 END), 0)
                    FROM FlickEvents WHERE MatchId = $mid {shotClause};
                    """;
                cmd.Parameters.AddWithValue("$mid", m.Id);
                if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
                using var r = cmd.ExecuteReader();
                if (r.Read() && r.GetInt32(0) > 0)
                    overPct = 100.0 * r.GetInt32(1) / r.GetInt32(0);
            }

            if (!hasShots) continue;
            if (!buckets.TryGetValue(gameNum, out var list))
            {
                list = new List<(double, double)>();
                buckets[gameNum] = list;
            }
            list.Add((csPct, overPct));
        }

        return buckets
            .OrderBy(k => k.Key)
            .Select(k => new SessionFatiguePoint(
                k.Key,
                Math.Round(k.Value.Average(x => x.CsPct), 1),
                Math.Round(k.Value.Average(x => x.OverPct), 1),
                k.Value.Count))
            .ToList();
    }

    public List<MapPoolStat> GetMapPoolStats(ulong? steamId = null, TimeframeFilter timeframe = TimeframeFilter.All)
    {
        using var conn = _db.CreateConnection();
        var tfClause = TimeframeAndClause(timeframe, "Id");
        var matchesByMap = new Dictionary<string, (int Count, int Wins, int Losses)>(StringComparer.OrdinalIgnoreCase);

        using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = $"""
                SELECT MapName,
                       COUNT(*),
                       COALESCE(SUM(CASE WHEN MatchResult = 'Win' THEN 1 ELSE 0 END), 0),
                       COALESCE(SUM(CASE WHEN MatchResult = 'Loss' THEN 1 ELSE 0 END), 0)
                FROM Matches
                WHERE 1=1 {tfClause}
                GROUP BY MapName
                ORDER BY COUNT(*) DESC;
                """;
            using var r = cmd.ExecuteReader();
            while (r.Read())
                matchesByMap[r.GetString(0)] = (r.GetInt32(1), r.GetInt32(2), r.GetInt32(3));
        }

        var csByMap = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        using (var cmd = conn.CreateCommand())
        {
            var pClause = steamId is > 0 ? "AND s.SteamId = $sid" : string.Empty;
            var tfJoin = TimeframeAndClause(timeframe, "s.MatchId");
            cmd.CommandText = $"""
                SELECT m.MapName,
                       CASE WHEN COUNT(*) = 0 THEN 0.0
                            ELSE 100.0 * SUM(CASE WHEN s.IsAbove34Pct = 0 THEN 1 ELSE 0 END) / COUNT(*) END
                FROM Shots s
                INNER JOIN Matches m ON m.Id = s.MatchId
                WHERE s.IsFirstShotInDuel = 1 {pClause} {tfJoin}
                GROUP BY m.MapName;
                """;
            if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
            using var r = cmd.ExecuteReader();
            while (r.Read()) csByMap[r.GetString(0)] = r.GetDouble(1);
        }

        var openByMap = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        using (var cmd = conn.CreateCommand())
        {
            var pClause = steamId is > 0 ? "AND PlayerSteamId = $sid" : string.Empty;
            var tfJoin = TimeframeAndClause(timeframe, "MatchId");
            cmd.CommandText = $"""
                SELECT MapName,
                       CASE WHEN COUNT(*) = 0 THEN 0.0
                            ELSE 100.0 * SUM(CASE WHEN Won = 1 THEN 1 ELSE 0 END) / COUNT(*) END
                FROM Duels
                WHERE IsOpeningDuel = 1 {pClause} {tfJoin}
                GROUP BY MapName;
                """;
            if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
            using var r = cmd.ExecuteReader();
            while (r.Read()) openByMap[r.GetString(0)] = r.GetDouble(1);
        }

        var results = new List<MapPoolStat>();
        foreach (var kvp in matchesByMap)
        {
            var dummy = new MatchRecord { MapName = kvp.Key };
            int decided = kvp.Value.Wins + kvp.Value.Losses;
            double wr = decided == 0 ? 0.0 : 100.0 * kvp.Value.Wins / decided;
            results.Add(new MapPoolStat(
                kvp.Key,
                dummy.MapDisplayName,
                kvp.Value.Count,
                kvp.Value.Wins,
                kvp.Value.Losses,
                Math.Round(wr, 1),
                Math.Round(csByMap.GetValueOrDefault(kvp.Key), 1),
                Math.Round(openByMap.GetValueOrDefault(kvp.Key), 1)));
        }

        return results.OrderByDescending(m => m.Matches).ThenByDescending(m => m.WinratePct).ToList();
    }

    public List<MatchHighlight> GetMatchHighlights(ulong? steamId = null, int limit = 15)
    {
        var list = new List<MatchHighlight>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        var pClause = steamId is > 0 ? "AND d.PlayerSteamId = $sid" : string.Empty;
        cmd.CommandText = $"""
            SELECT d.MatchId, m.MapName, m.PlayedAt, d.Round, MIN(d.Tick), d.PlayerSteamId,
                   COALESCE((SELECT mp.Name FROM MatchPlayers mp WHERE mp.MatchId = d.MatchId AND mp.SteamId = d.PlayerSteamId LIMIT 1), CAST(d.PlayerSteamId AS TEXT)),
                   COUNT(*) AS Kills
            FROM Duels d
            INNER JOIN Matches m ON m.Id = d.MatchId
            WHERE d.Won = 1 {pClause}
            GROUP BY d.MatchId, d.Round, d.PlayerSteamId
            HAVING COUNT(*) >= 3
            ORDER BY Kills DESC, m.PlayedAt DESC
            LIMIT $lim;
            """;
        if (steamId is > 0) cmd.Parameters.AddWithValue("$sid", (long)steamId.Value);
        cmd.Parameters.AddWithValue("$lim", limit);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            int kills = r.GetInt32(7);
            string tag = kills >= 5 ? "ACE" : kills == 4 ? "4K" : "3K";
            var dt = DateTime.TryParse(r.GetString(2), null, DateTimeStyles.RoundtripKind, out var parsed) ? parsed : DateTime.UtcNow;
            var mr = new MatchRecord { MapName = r.GetString(1), PlayedAt = dt };

            list.Add(new MatchHighlight(
                r.GetInt64(0),
                mr.MapDisplayName,
                mr.PlayedAtLocalText,
                r.GetInt32(3),
                r.GetInt32(4),
                (ulong)r.GetInt64(5),
                r.GetString(6),
                kills,
                tag));
        }

        return list;
    }

    /// <summary>
    /// Returns a map of Round -> WinningSide (3 = CT, 2 = T, 0 = Unknown) inferred from RoundEnd timeline events.
    /// </summary>
    public Dictionary<int, byte> GetRoundWinners(long matchId)
    {
        var result = new Dictionary<int, byte>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Round, Summary
            FROM MatchEvents
            WHERE MatchId = $mid AND EventType = $et
            ORDER BY Round ASC;
            """;
        cmd.Parameters.AddWithValue("$mid", matchId);
        cmd.Parameters.AddWithValue("$et", (int)MatchEventType.RoundEnd);

        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            int round = r.GetInt32(0);
            string summary = r.IsDBNull(1) ? "" : r.GetString(1);
            byte side = 0;
            if (summary.Contains("won by CT", StringComparison.OrdinalIgnoreCase) ||
                summary.Contains("CT won", StringComparison.OrdinalIgnoreCase) ||
                summary.Contains("CT win", StringComparison.OrdinalIgnoreCase) ||
                summary.Contains("Counter-Terrorist", StringComparison.OrdinalIgnoreCase) ||
                summary.Contains("Defus", StringComparison.OrdinalIgnoreCase))
            {
                side = 3;
            }
            else if (summary.Contains("won by T", StringComparison.OrdinalIgnoreCase) ||
                     summary.Contains("T won", StringComparison.OrdinalIgnoreCase) ||
                     summary.Contains("T win", StringComparison.OrdinalIgnoreCase) ||
                     summary.Contains("Terrorist", StringComparison.OrdinalIgnoreCase) ||
                     summary.Contains("Bomb exploded", StringComparison.OrdinalIgnoreCase))
            {
                side = 2;
            }
            result[round] = side;
        }
        return result;
    }

    public MatchVoiceSegment? GetVoiceSegmentById(long id)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Id, MatchId, Round, SpeakerSteamId, SpeakerName, Side, StartTick, EndTick, DurationSec, AudioFilePath
            FROM MatchVoiceSegments
            WHERE Id = $id;
            """;
        cmd.Parameters.AddWithValue("$id", id);
        using var r = cmd.ExecuteReader();
        if (!r.Read()) return null;
        return new MatchVoiceSegment
        {
            Id = r.GetInt64(0),
            MatchId = r.GetInt64(1),
            Round = r.GetInt32(2),
            SpeakerSteamId = (ulong)r.GetInt64(3),
            SpeakerName = r.GetString(4),
            Side = (byte)r.GetInt32(5),
            StartTick = r.GetInt32(6),
            EndTick = r.GetInt32(7),
            DurationSec = r.GetDouble(8),
            AudioFilePath = r.GetString(9)
        };
    }

    public List<SavedStrat> GetSavedStrats(string mapName)
    {
        var list = new List<SavedStrat>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Id, MapName, Name, Side, StrokesJson, CreatedAt
            FROM SavedStrats
            WHERE MapName = $map
            ORDER BY CreatedAt DESC;
            """;
        cmd.Parameters.AddWithValue("$map", mapName);
        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new SavedStrat
            {
                Id = r.GetInt64(0),
                MapName = r.GetString(1),
                Name = r.GetString(2),
                Side = r.GetString(3),
                StrokesJson = r.GetString(4),
                CreatedAt = DateTime.TryParse(r.GetString(5), null, DateTimeStyles.RoundtripKind, out var dt) ? dt : DateTime.UtcNow
            });
        }
        return list;
    }

    public long SaveStrat(SavedStrat strat)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            INSERT INTO SavedStrats (MapName, Name, Side, StrokesJson, CreatedAt)
            VALUES ($map, $name, $side, $json, $at);
            SELECT last_insert_rowid();
            """;
        cmd.Parameters.AddWithValue("$map", strat.MapName);
        cmd.Parameters.AddWithValue("$name", strat.Name);
        cmd.Parameters.AddWithValue("$side", strat.Side);
        cmd.Parameters.AddWithValue("$json", strat.StrokesJson);
        cmd.Parameters.AddWithValue("$at", strat.CreatedAt.ToString("O"));
        return Convert.ToInt64(cmd.ExecuteScalar());
    }

    public void DeleteStrat(long id)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "DELETE FROM SavedStrats WHERE Id = $id;";
        cmd.Parameters.AddWithValue("$id", id);
        cmd.ExecuteNonQuery();
    }

    public List<MatchBookmark> GetMatchBookmarks(long matchId)
    {
        var list = new List<MatchBookmark>();
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            SELECT Id, MatchId, Round, Tick, Note, CreatedAt
            FROM MatchBookmarks
            WHERE MatchId = $mid
            ORDER BY Round ASC, Tick ASC;
            """;
        cmd.Parameters.AddWithValue("$mid", matchId);
        using var r = cmd.ExecuteReader();
        while (r.Read())
        {
            list.Add(new MatchBookmark
            {
                Id = r.GetInt64(0),
                MatchId = r.GetInt64(1),
                Round = r.GetInt32(2),
                Tick = r.GetInt32(3),
                Note = r.GetString(4),
                CreatedAt = DateTime.TryParse(r.GetString(5), null, DateTimeStyles.RoundtripKind, out var dt) ? dt : DateTime.UtcNow
            });
        }
        return list;
    }

    public long AddMatchBookmark(MatchBookmark bm)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            INSERT INTO MatchBookmarks (MatchId, Round, Tick, Note, CreatedAt)
            VALUES ($mid, $r, $t, $note, $at);
            SELECT last_insert_rowid();
            """;
        cmd.Parameters.AddWithValue("$mid", bm.MatchId);
        cmd.Parameters.AddWithValue("$r", bm.Round);
        cmd.Parameters.AddWithValue("$t", bm.Tick);
        cmd.Parameters.AddWithValue("$note", bm.Note);
        cmd.Parameters.AddWithValue("$at", bm.CreatedAt.ToString("O"));
        return Convert.ToInt64(cmd.ExecuteScalar());
    }

    public void DeleteMatchBookmark(long id)
    {
        using var conn = _db.CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = "DELETE FROM MatchBookmarks WHERE Id = $id;";
        cmd.Parameters.AddWithValue("$id", id);
        cmd.ExecuteNonQuery();
    }
}
