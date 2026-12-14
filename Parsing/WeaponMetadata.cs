using System;
using System.Collections.Generic;

namespace cs2Analyzer.Parsing;

public static class WeaponMetadata
{
    public const double CounterStrafeThresholdRatio = 0.34;

    private static readonly Dictionary<string, double> MaxRunningSpeeds = new(StringComparer.OrdinalIgnoreCase)
    {
        // Rifles
        ["ak47"] = 215.0,
        ["m4a1"] = 225.0,
        ["m4a1_silencer"] = 225.0,
        ["galilar"] = 215.0,
        ["famas"] = 220.0,
        ["aug"] = 220.0,
        ["sg556"] = 210.0,

        // Snipers
        ["awp"] = 200.0,
        ["ssg08"] = 230.0,
        ["scar20"] = 215.0,
        ["g3sg1"] = 215.0,

        // Pistols
        ["deagle"] = 230.0,
        ["usp_silencer"] = 240.0,
        ["hkp2000"] = 240.0,
        ["glock"] = 240.0,
        ["p250"] = 240.0,
        ["fiveseven"] = 240.0,
        ["tec9"] = 240.0,
        ["cz75a"] = 240.0,
        ["elite"] = 240.0,
        ["revolver"] = 220.0,

        // SMGs
        ["mp9"] = 240.0,
        ["mac10"] = 240.0,
        ["mp7"] = 220.0,
        ["mp5sd"] = 235.0,
        ["ump45"] = 230.0,
        ["p90"] = 230.0,
        ["bizon"] = 240.0,

        // Heavy
        ["nova"] = 220.0,
        ["xm1014"] = 215.0,
        ["mag7"] = 225.0,
        ["sawedoff"] = 210.0,
        ["m249"] = 195.0,
        ["negev"] = 150.0,
    };

    private static readonly HashSet<string> NonFirearmKeywords = new(StringComparer.OrdinalIgnoreCase)
    {
        "knife", "bayonet", "hegrenade", "flashbang", "smokegrenade",
        "molotov", "incgrenade", "decoy", "c4", "taser", "world", "inferno"
    };

    public static string NormalizeWeaponName(string? rawName)
    {
        if (string.IsNullOrWhiteSpace(rawName))
            return "unknown";

        var name = rawName.Trim().ToLowerInvariant();
        if (name.StartsWith("weapon_", StringComparison.Ordinal))
            name = name["weapon_".Length..];

        return name;
    }

    public static bool IsTrackableFirearm(string? rawName)
    {
        var name = NormalizeWeaponName(rawName);
        if (string.IsNullOrEmpty(name) || name == "unknown")
            return false;

        foreach (var keyword in NonFirearmKeywords)
        {
            if (name.Contains(keyword, StringComparison.OrdinalIgnoreCase))
                return false;
        }

        return true;
    }

    public static double GetMaxSpeed(string? rawName)
    {
        var name = NormalizeWeaponName(rawName);
        return MaxRunningSpeeds.TryGetValue(name, out var speed) ? speed : 225.0;
    }

    public static double GetAccurateSpeedThreshold(string? rawName) =>
        GetMaxSpeed(rawName) * CounterStrafeThresholdRatio;

    public static string GetDisplayName(string? rawName)
    {
        var name = NormalizeWeaponName(rawName);
        return name switch
        {
            "ak47" => "AK-47",
            "m4a1" => "M4A4",
            "m4a1_silencer" => "M4A1-S",
            "galilar" => "Galil AR",
            "famas" => "FAMAS",
            "aug" => "AUG",
            "sg556" => "SG 553",
            "awp" => "AWP",
            "ssg08" => "SSG 08",
            "deagle" => "Desert Eagle",
            "usp_silencer" => "USP-S",
            "hkp2000" => "P2000",
            "glock" => "Glock-18",
            "p250" => "P250",
            "fiveseven" => "Five-SeveN",
            "tec9" => "Tec-9",
            "cz75a" => "CZ75-Auto",
            "elite" => "Dual Berettas",
            "mp9" => "MP9",
            "mac10" => "MAC-10",
            "mp7" => "MP7",
            "mp5sd" => "MP5-SD",
            "ump45" => "UMP-45",
            "p90" => "P90",
            "xm1014" => "XM1014",
            "mag7" => "MAG-7",
            "knife" => "Knife",
            "c4" => "C4",
            "smokegrenade" => "Smoke",
            "flashbang" => "Flash",
            "hegrenade" => "HE",
            "molotov" => "Molotov",
            "incgrenade" => "Incendiary",
            _ => name.ToUpperInvariant()
        };
    }

    public static string NormalizeEntityClassName(string? serverClassName)
    {
        if (string.IsNullOrWhiteSpace(serverClassName))
            return string.Empty;

        var c = serverClassName.Trim();
        if (c.Contains("AK47", StringComparison.OrdinalIgnoreCase)) return "ak47";
        if (c.Contains("M4A1Silencer", StringComparison.OrdinalIgnoreCase)) return "m4a1_silencer";
        if (c.Contains("M4A1", StringComparison.OrdinalIgnoreCase)) return "m4a1";
        if (c.Contains("AWP", StringComparison.OrdinalIgnoreCase)) return "awp";
        if (c.Contains("SSG08", StringComparison.OrdinalIgnoreCase)) return "ssg08";
        if (c.Contains("DEagle", StringComparison.OrdinalIgnoreCase)) return "deagle";
        if (c.Contains("USPSilencer", StringComparison.OrdinalIgnoreCase) || c.Contains("USP", StringComparison.OrdinalIgnoreCase)) return "usp_silencer";
        if (c.Contains("HKP2000", StringComparison.OrdinalIgnoreCase)) return "hkp2000";
        if (c.Contains("Glock", StringComparison.OrdinalIgnoreCase)) return "glock";
        if (c.Contains("Galil", StringComparison.OrdinalIgnoreCase)) return "galilar";
        if (c.Contains("Famas", StringComparison.OrdinalIgnoreCase)) return "famas";
        if (c.Contains("AUG", StringComparison.OrdinalIgnoreCase)) return "aug";
        if (c.Contains("SG556", StringComparison.OrdinalIgnoreCase)) return "sg556";
        if (c.Contains("MP9", StringComparison.OrdinalIgnoreCase)) return "mp9";
        if (c.Contains("MAC10", StringComparison.OrdinalIgnoreCase)) return "mac10";
        if (c.Contains("MP7", StringComparison.OrdinalIgnoreCase)) return "mp7";
        if (c.Contains("UMP45", StringComparison.OrdinalIgnoreCase)) return "ump45";
        if (c.Contains("P90", StringComparison.OrdinalIgnoreCase)) return "p90";
        if (c.Contains("P250", StringComparison.OrdinalIgnoreCase)) return "p250";
        if (c.Contains("FiveSeven", StringComparison.OrdinalIgnoreCase)) return "fiveseven";
        if (c.Contains("Tec9", StringComparison.OrdinalIgnoreCase)) return "tec9";
        if (c.Contains("CZ75", StringComparison.OrdinalIgnoreCase)) return "cz75a";
        if (c.Contains("Elite", StringComparison.OrdinalIgnoreCase)) return "elite";
        if (c.Contains("XM1014", StringComparison.OrdinalIgnoreCase)) return "xm1014";
        if (c.Contains("Mag7", StringComparison.OrdinalIgnoreCase)) return "mag7";
        if (c.Contains("Smoke", StringComparison.OrdinalIgnoreCase)) return "smokegrenade";
        if (c.Contains("Flash", StringComparison.OrdinalIgnoreCase)) return "flashbang";
        if (c.Contains("HEGrenade", StringComparison.OrdinalIgnoreCase)) return "hegrenade";
        if (c.Contains("Molotov", StringComparison.OrdinalIgnoreCase)) return "molotov";
        if (c.Contains("Incendiary", StringComparison.OrdinalIgnoreCase)) return "incgrenade";
        if (c.Contains("C4", StringComparison.OrdinalIgnoreCase)) return "c4";
        if (c.Contains("Knife", StringComparison.OrdinalIgnoreCase)) return "knife";

        if (c.StartsWith("CWeapon", StringComparison.OrdinalIgnoreCase))
            return c["CWeapon".Length..].ToLowerInvariant();
        if (c.StartsWith("C", StringComparison.OrdinalIgnoreCase) && c.Length > 1)
            return c[1..].ToLowerInvariant();

        return c.ToLowerInvariant();
    }

    public static string GetShortTag(string? rawName)
    {
        var name = NormalizeWeaponName(rawName);
        return name switch
        {
            "" or "unknown" => "",
            "ak47" => "AK-47",
            "m4a1" => "M4A4",
            "m4a1_silencer" => "M4A1-S",
            "galilar" => "GALIL",
            "famas" => "FAMAS",
            "awp" => "AWP",
            "ssg08" => "SCOUT",
            "deagle" => "DEAGLE",
            "usp_silencer" => "USP-S",
            "hkp2000" => "P2000",
            "glock" => "GLOCK",
            "fiveseven" => "5-7",
            "tec9" => "TEC-9",
            "cz75a" => "CZ-75",
            "elite" => "DUALS",
            "smokegrenade" => "SMOKE",
            "flashbang" => "FLASH",
            "hegrenade" => "HE",
            "molotov" => "MOLLY",
            "incgrenade" => "INC",
            "knife" => "KNIFE",
            "c4" => "C4",
            _ => name.Length > 7 ? name[..7].ToUpperInvariant() : name.ToUpperInvariant()
        };
    }
}
