using System;
using System.IO;
using Microsoft.Data.Sqlite;

namespace cs2Analyzer.Data;

public sealed class AppDatabase
{
    public string DatabasePath { get; }
    private readonly string _connectionString;

    public AppDatabase(string? customPath = null)
    {
        if (!string.IsNullOrWhiteSpace(customPath))
        {
            DatabasePath = customPath;
        }
        else
        {
            var appData = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "cs2Analyzer");
            Directory.CreateDirectory(appData);
            DatabasePath = Path.Combine(appData, "cs2analyzer.db");
        }

        var parentDir = Path.GetDirectoryName(DatabasePath);
        if (!string.IsNullOrEmpty(parentDir))
            Directory.CreateDirectory(parentDir);

        _connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = DatabasePath,
            Mode = SqliteOpenMode.ReadWriteCreate,
            Cache = SqliteCacheMode.Shared
        }.ToString();

        InitializeSchema();
    }

    public SqliteConnection CreateConnection()
    {
        var conn = new SqliteConnection(_connectionString);
        conn.Open();

        using var pragma = conn.CreateCommand();
        pragma.CommandText = """
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;
            PRAGMA busy_timeout = 5000;
            """;
        pragma.ExecuteNonQuery();
        return conn;
    }

    private void InitializeSchema()
    {
        using var conn = CreateConnection();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            CREATE TABLE IF NOT EXISTS Settings (
                Key TEXT PRIMARY KEY,
                Value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS Matches (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                FileHash TEXT NOT NULL UNIQUE,
                FilePath TEXT NOT NULL,
                FileName TEXT NOT NULL,
                MapName TEXT NOT NULL,
                Source TEXT NOT NULL,
                PlayedAt TEXT NOT NULL,
                ParsedAt TEXT NOT NULL,
                TotalRounds INTEGER NOT NULL,
                TargetSteamId INTEGER NOT NULL,
                TargetPlayerName TEXT NOT NULL,
                ScoreCt INTEGER NOT NULL,
                ScoreT INTEGER NOT NULL,
                MatchResult TEXT NOT NULL,
                IsSynthetic INTEGER NOT NULL DEFAULT 0,
                CustomNote TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS MatchPlayers (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                SteamId INTEGER NOT NULL,
                Name TEXT NOT NULL,
                Kills INTEGER NOT NULL,
                Deaths INTEGER NOT NULL,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS Shots (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                Tick INTEGER NOT NULL,
                SteamId INTEGER NOT NULL,
                Weapon TEXT NOT NULL,
                SpeedXY REAL NOT NULL,
                MaxWeaponSpeed REAL NOT NULL,
                SpeedRatio REAL NOT NULL,
                IsAbove34Pct INTEGER NOT NULL,
                IsFirstShotInDuel INTEGER NOT NULL,
                IsCrouched INTEGER NOT NULL,
                IsAirborne INTEGER NOT NULL,
                DidHit INTEGER NOT NULL,
                WasHeadshot INTEGER NOT NULL,
                PosX REAL NOT NULL,
                PosY REAL NOT NULL,
                PosZ REAL NOT NULL,
                LossStreak INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS FlickEvents (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                Tick INTEGER NOT NULL,
                SteamId INTEGER NOT NULL,
                Weapon TEXT NOT NULL,
                YawDelta100ms REAL NOT NULL,
                PitchDelta100ms REAL NOT NULL,
                OvershootDeg REAL NOT NULL,
                MicroCorrectionDeg REAL NOT NULL,
                Classification INTEGER NOT NULL,
                DidHit INTEGER NOT NULL,
                LossStreak INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS Duels (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                Tick INTEGER NOT NULL,
                MapName TEXT NOT NULL,
                Side TEXT NOT NULL,
                IsOpeningDuel INTEGER NOT NULL,
                Won INTEGER NOT NULL,
                PlayerSteamId INTEGER NOT NULL,
                EnemySteamId INTEGER NOT NULL,
                Weapon TEXT NOT NULL,
                PlayerX REAL NOT NULL,
                PlayerY REAL NOT NULL,
                PlayerZ REAL NOT NULL,
                EnemyX REAL NOT NULL,
                EnemyY REAL NOT NULL,
                EnemyZ REAL NOT NULL,
                LossStreak INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS IX_Shots_MatchId ON Shots(MatchId);
            CREATE INDEX IF NOT EXISTS IX_Shots_FirstShot ON Shots(IsFirstShotInDuel, SteamId);
            CREATE INDEX IF NOT EXISTS IX_Flicks_MatchId ON FlickEvents(MatchId);
            CREATE INDEX IF NOT EXISTS IX_Duels_MapSide ON Duels(MapName, Side, IsOpeningDuel);
            CREATE INDEX IF NOT EXISTS IX_Duels_MatchId ON Duels(MatchId);

            CREATE TABLE IF NOT EXISTS ReplayRounds (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                StartTick INTEGER NOT NULL,
                EndTick INTEGER NOT NULL,
                FrameIntervalTicks INTEGER NOT NULL,
                FramesBlob BLOB NOT NULL,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS MatchEvents (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                Tick INTEGER NOT NULL,
                EventType INTEGER NOT NULL,
                ActorSteamId INTEGER NOT NULL,
                ActorName TEXT NOT NULL,
                TargetSteamId INTEGER NOT NULL,
                TargetName TEXT NOT NULL,
                Weapon TEXT NOT NULL,
                PosX REAL NOT NULL,
                PosY REAL NOT NULL,
                TargetX REAL NOT NULL,
                TargetY REAL NOT NULL,
                SpeedRatio REAL NOT NULL,
                OvershootDeg REAL NOT NULL,
                IsAbove34Pct INTEGER NOT NULL,
                WasHeadshot INTEGER NOT NULL,
                IsOpeningDuel INTEGER NOT NULL,
                Summary TEXT NOT NULL,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS IX_ReplayRounds_MatchRound ON ReplayRounds(MatchId, Round);
            CREATE INDEX IF NOT EXISTS IX_MatchEvents_MatchRound ON MatchEvents(MatchId, Round, Tick);

            CREATE TABLE IF NOT EXISTS ReplayUtilities (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                StartTick INTEGER NOT NULL,
                EndTick INTEGER NOT NULL,
                UtilityType INTEGER NOT NULL,
                ThrowerSteamId INTEGER NOT NULL,
                ThrowerName TEXT NOT NULL,
                Side INTEGER NOT NULL,
                ThrowX REAL NOT NULL,
                ThrowY REAL NOT NULL,
                LandX REAL NOT NULL,
                LandY REAL NOT NULL,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS IX_ReplayUtilities_MatchRound ON ReplayUtilities(MatchId, Round, StartTick);

            CREATE TABLE IF NOT EXISTS PlayerRoundHabits (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                SteamId INTEGER NOT NULL,
                UnusedUtilityValue INTEGER NOT NULL,
                EnemiesBlinded INTEGER NOT NULL,
                EnemyBlindDurationSec REAL NOT NULL,
                TeamFlashes INTEGER NOT NULL,
                SelfFlashes INTEGER NOT NULL,
                TradeKills INTEGER NOT NULL,
                UntradedDeaths INTEGER NOT NULL,
                AvgTtdMs REAL NOT NULL,
                TapEngagements INTEGER NOT NULL,
                BurstEngagements INTEGER NOT NULL,
                SprayEngagements INTEGER NOT NULL,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS IX_PlayerRoundHabits_Player ON PlayerRoundHabits(SteamId, MatchId);

            CREATE TABLE IF NOT EXISTS ReplayPlayerBlinds (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                VictimSteamId INTEGER NOT NULL,
                VictimName TEXT NOT NULL,
                AttackerSteamId INTEGER NOT NULL,
                AttackerName TEXT NOT NULL,
                StartTick INTEGER NOT NULL,
                EndTick INTEGER NOT NULL,
                DurationSec REAL NOT NULL,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS IX_ReplayPlayerBlinds_MatchRound ON ReplayPlayerBlinds(MatchId, Round, StartTick);

            CREATE TABLE IF NOT EXISTS MatchChatMessages (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                Tick INTEGER NOT NULL,
                SenderSteamId INTEGER NOT NULL,
                SenderName TEXT NOT NULL,
                Side INTEGER NOT NULL,
                IsTeamChat INTEGER NOT NULL,
                Message TEXT NOT NULL,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS IX_MatchChatMessages_MatchRound ON MatchChatMessages(MatchId, Round, Tick);

            CREATE TABLE IF NOT EXISTS MatchVoiceSegments (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                SpeakerSteamId INTEGER NOT NULL,
                SpeakerName TEXT NOT NULL,
                Side INTEGER NOT NULL,
                StartTick INTEGER NOT NULL,
                EndTick INTEGER NOT NULL,
                DurationSec REAL NOT NULL,
                AudioFilePath TEXT NOT NULL,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS IX_MatchVoiceSegments_MatchRound ON MatchVoiceSegments(MatchId, Round, StartTick);

            CREATE TABLE IF NOT EXISTS SavedStrats (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MapName TEXT NOT NULL,
                Name TEXT NOT NULL,
                Side TEXT NOT NULL DEFAULT 'Both',
                StrokesJson TEXT NOT NULL,
                CreatedAt TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS IX_SavedStrats_Map ON SavedStrats(MapName);

            CREATE TABLE IF NOT EXISTS MatchBookmarks (
                Id INTEGER PRIMARY KEY AUTOINCREMENT,
                MatchId INTEGER NOT NULL,
                Round INTEGER NOT NULL,
                Tick INTEGER NOT NULL,
                Note TEXT NOT NULL,
                CreatedAt TEXT NOT NULL,
                FOREIGN KEY (MatchId) REFERENCES Matches(Id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS IX_MatchBookmarks_Match ON MatchBookmarks(MatchId, Round, Tick);
            """;
        cmd.ExecuteNonQuery();

        // Safe schema migration for existing databases created before CustomNote was added
        try
        {
            using var alter = conn.CreateCommand();
            alter.CommandText = "ALTER TABLE Matches ADD COLUMN CustomNote TEXT NOT NULL DEFAULT '';";
            alter.ExecuteNonQuery();
        }
        catch (SqliteException)
        {
            // Column already exists
        }
    }
}
