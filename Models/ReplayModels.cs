using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Text;

namespace cs2Analyzer.Models;

public enum MatchEventType
{
    RoundStart = 0,
    Engagement = 1,
    Kill = 2,
    BombPlant = 3,
    BombDefuse = 4,
    RoundEnd = 5,
    Utility = 6,
    Pause = 7
}

public enum UtilityType
{
    Smoke = 0,
    Molotov = 1,
    Flashbang = 2,
    HeGrenade = 3,
    Bomb = 4
}

public sealed record ReplayUtilityEvent
{
    public long Id { get; init; }
    public long MatchId { get; init; }
    public int Round { get; init; }
    public int StartTick { get; init; }
    public int EndTick { get; init; }
    public UtilityType UtilityType { get; init; }
    public ulong ThrowerSteamId { get; init; }
    public string ThrowerName { get; init; } = string.Empty;
    public byte Side { get; init; } // 2 = T, 3 = CT
    public float ThrowX { get; init; }
    public float ThrowY { get; init; }
    public float LandX { get; init; }
    public float LandY { get; init; }
}

public sealed record ReplayBlindEvent
{
    public long Id { get; init; }
    public long MatchId { get; init; }
    public int Round { get; init; }
    public ulong VictimSteamId { get; init; }
    public string VictimName { get; init; } = string.Empty;
    public ulong AttackerSteamId { get; init; }
    public string AttackerName { get; init; } = string.Empty;
    public int StartTick { get; init; }
    public int EndTick { get; init; }
    public double DurationSec { get; init; }
}

public sealed record MatchChatMessage
{
    public long Id { get; init; }
    public long MatchId { get; init; }
    public int Round { get; init; }
    public int Tick { get; init; }
    public ulong SenderSteamId { get; init; }
    public string SenderName { get; init; } = string.Empty;
    public byte Side { get; init; } // 2 = T, 3 = CT, 0 = Spec/Server
    public bool IsTeamChat { get; init; }
    public string Message { get; init; } = string.Empty;
}

public sealed record MatchVoiceSegment
{
    public long Id { get; init; }
    public long MatchId { get; init; }
    public int Round { get; init; }
    public ulong SpeakerSteamId { get; init; }
    public string SpeakerName { get; init; } = string.Empty;
    public byte Side { get; init; }
    public int StartTick { get; init; }
    public int EndTick { get; init; }
    public double DurationSec { get; init; }
    public string AudioFilePath { get; init; } = string.Empty;
    public byte[]? AudioWavBytes { get; init; }
}

[Flags]
public enum UtilityFlags : byte
{
    None = 0,
    Smoke = 1 << 0,
    Flash = 1 << 1,
    Flash2 = 1 << 2,
    Molotov = 1 << 3,
    HeGrenade = 1 << 4,
    DefuseKit = 1 << 5,
    HasC4 = 1 << 6
}

public readonly record struct ReplayPlayerState(
    ulong SteamId,
    string Name,
    byte Side,          // 2 = T, 3 = CT
    float PosX,
    float PosY,
    float Yaw,
    byte Health,
    bool IsAlive,
    bool IsFiring,
    string ActiveWeapon = "",
    byte UtilityMask = 0,
    float PosZ = 0f);

public sealed record ReplayFrame(int Tick, List<ReplayPlayerState> Players);

public sealed record ReplayRoundData(
    int Round,
    int StartTick,
    int EndTick,
    int FrameIntervalTicks,
    List<ReplayFrame> Frames);

public sealed record MatchTimelineEvent
{
    public long Id { get; init; }
    public long MatchId { get; init; }
    public int Round { get; init; }
    public int Tick { get; init; }
    public MatchEventType EventType { get; init; }
    public ulong ActorSteamId { get; init; }
    public string ActorName { get; init; } = string.Empty;
    public ulong TargetSteamId { get; init; }
    public string TargetName { get; init; } = string.Empty;
    public string Weapon { get; init; } = string.Empty;
    public float PosX { get; init; }
    public float PosY { get; init; }
    public float TargetX { get; init; }
    public float TargetY { get; init; }
    public double SpeedRatio { get; init; }
    public double OvershootDeg { get; init; }
    public bool IsAbove34Pct { get; init; }
    public bool WasHeadshot { get; init; }
    public bool IsOpeningDuel { get; init; }
    public string Summary { get; init; } = string.Empty;
}

/// <summary>
/// Compact GZip-compressed binary serializer for per-round 2D replay frames (V2 with weapon & utility loadout).
/// Backwards-compatible with V1 blobs.
/// </summary>
public static class ReplayFrameSerializer
{
    private const int Version2Magic = -202602;

    public static byte[] Serialize(List<ReplayFrame> frames)
    {
        using var ms = new MemoryStream();
        using (var gz = new GZipStream(ms, CompressionLevel.Fastest, leaveOpen: true))
        using (var bw = new BinaryWriter(gz, Encoding.UTF8, leaveOpen: true))
        {
            bw.Write(Version2Magic);

            // Build per-round player name & weapon string tables
            var nameTable = new Dictionary<ulong, string>();
            var weaponList = new List<string> { string.Empty };
            var weaponIndex = new Dictionary<string, byte>(StringComparer.OrdinalIgnoreCase) { [string.Empty] = 0 };

            foreach (var f in frames)
            {
                foreach (var p in f.Players)
                {
                    if (!nameTable.ContainsKey(p.SteamId))
                        nameTable[p.SteamId] = p.Name;

                    var w = p.ActiveWeapon ?? string.Empty;
                    if (!weaponIndex.ContainsKey(w) && weaponList.Count < 255)
                    {
                        weaponIndex[w] = (byte)weaponList.Count;
                        weaponList.Add(w);
                    }
                }
            }

            bw.Write(nameTable.Count);
            foreach (var kvp in nameTable)
            {
                bw.Write(kvp.Key);
                bw.Write(kvp.Value ?? string.Empty);
            }

            bw.Write((byte)weaponList.Count);
            foreach (var w in weaponList)
                bw.Write(w);

            bw.Write(frames.Count);
            foreach (var f in frames)
            {
                bw.Write(f.Tick);
                int count = Math.Min(f.Players.Count, 255);
                bw.Write((byte)count);
                for (int i = 0; i < count; i++)
                {
                    var p = f.Players[i];
                    bw.Write(p.SteamId);
                    bw.Write(p.Side);
                    bw.Write(p.PosX);
                    bw.Write(p.PosY);
                    bw.Write(p.Yaw);
                    bw.Write(p.Health);
                    byte flags = (byte)((p.IsAlive ? 1 : 0) | (p.IsFiring ? 2 : 0));
                    bw.Write(flags);
                    bw.Write(weaponIndex.TryGetValue(p.ActiveWeapon ?? string.Empty, out var wIdx) ? wIdx : (byte)0);
                    bw.Write(p.UtilityMask);
                }
            }
        }

        return ms.ToArray();
    }

    public static List<ReplayFrame> Deserialize(byte[] blob)
    {
        var frames = new List<ReplayFrame>();
        if (blob is null || blob.Length == 0) return frames;

        using var ms = new MemoryStream(blob);
        using var gz = new GZipStream(ms, CompressionMode.Decompress);
        using var br = new BinaryReader(gz, Encoding.UTF8);

        int firstInt = br.ReadInt32();
        bool isV2 = firstInt == Version2Magic;
        int nameCount = isV2 ? br.ReadInt32() : firstInt;

        var nameTable = new Dictionary<ulong, string>(nameCount);
        for (int i = 0; i < nameCount; i++)
        {
            ulong sid = br.ReadUInt64();
            string name = br.ReadString();
            nameTable[sid] = name;
        }

        string[] weaponTable = Array.Empty<string>();
        if (isV2)
        {
            int wCount = br.ReadByte();
            weaponTable = new string[wCount];
            for (int i = 0; i < wCount; i++)
                weaponTable[i] = br.ReadString();
        }

        int frameCount = br.ReadInt32();
        frames.Capacity = frameCount;

        for (int i = 0; i < frameCount; i++)
        {
            int tick = br.ReadInt32();
            int pCount = br.ReadByte();
            var players = new List<ReplayPlayerState>(pCount);
            for (int j = 0; j < pCount; j++)
            {
                ulong sid = br.ReadUInt64();
                byte side = br.ReadByte();
                float x = br.ReadSingle();
                float y = br.ReadSingle();
                float yaw = br.ReadSingle();
                byte hp = br.ReadByte();
                byte flags = br.ReadByte();
                bool alive = (flags & 1) != 0;
                bool firing = (flags & 2) != 0;

                string weapon = string.Empty;
                byte utilMask = 0;
                if (isV2)
                {
                    byte wIdx = br.ReadByte();
                    weapon = wIdx < weaponTable.Length ? weaponTable[wIdx] : string.Empty;
                    utilMask = br.ReadByte();
                }

                nameTable.TryGetValue(sid, out var name);
                players.Add(new ReplayPlayerState(sid, name ?? sid.ToString(), side, x, y, yaw, hp, alive, firing, weapon, utilMask));
            }
            frames.Add(new ReplayFrame(tick, players));
        }

        return frames;
    }
}

public sealed class SavedStrat
{
    public long Id { get; set; }
    public string MapName { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Side { get; set; } = "Both";
    public string StrokesJson { get; set; } = "[]";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public sealed class MatchBookmark
{
    public long Id { get; set; }
    public long MatchId { get; set; }
    public int Round { get; set; }
    public int Tick { get; set; }
    public string Note { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
