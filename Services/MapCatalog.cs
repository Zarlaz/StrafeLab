using cs2Analyzer.Models;

namespace cs2Analyzer.Services;

public sealed class MapRegistryService
{
    private readonly Dictionary<string, MapMetadata> _maps = new List<MapMetadata>
    {
        new() { MapName = "de_mirage", DisplayName = "Mirage", PosX = -3230f, PosY = 1713f, Scale = 5.0f, Callouts = new[] { new RadarCallout("A Site", -500, -1700), new RadarCallout("B Site", -2050, 350), new RadarCallout("Mid", -450, -350), new RadarCallout("Palace", 450, -2100), new RadarCallout("Ramp", 500, -1300), new RadarCallout("Window", -1050, -400), new RadarCallout("Apps", -1300, 650), new RadarCallout("CT Spawn", -1650, -1900), new RadarCallout("T Spawn", 1250, -150) } },
        new() { MapName = "de_inferno", DisplayName = "Inferno", PosX = -2087f, PosY = 3870f, Scale = 4.9f, Callouts = new[] { new RadarCallout("A Site", 2050, 450), new RadarCallout("B Site", 500, 2900), new RadarCallout("Banana", 450, 1750), new RadarCallout("Mid", 600, 400), new RadarCallout("Apps", 1400, -400), new RadarCallout("CT Spawn", 2400, 2100), new RadarCallout("T Spawn", -1550, 450) } },
        new() { MapName = "de_dust2", DisplayName = "Dust II", PosX = -2476f, PosY = 3239f, Scale = 4.4f, Callouts = new[] { new RadarCallout("A Site", 1100, 2500), new RadarCallout("B Site", -1550, 2500), new RadarCallout("Long A", 1250, 750), new RadarCallout("Mid", -400, 1100), new RadarCallout("Short", 350, 1650), new RadarCallout("Tunnels", -1650, 950), new RadarCallout("CT Spawn", 250, 2150), new RadarCallout("T Spawn", -500, -750) } },
        new() { MapName = "de_ancient", DisplayName = "Ancient", PosX = -2953f, PosY = 2164f, Scale = 5.0f, Callouts = new[] { new RadarCallout("A Site", -1450, 750), new RadarCallout("B Site", 1050, 500), new RadarCallout("Mid", -250, -50), new RadarCallout("Donut", -800, 250), new RadarCallout("Cave", 650, -250), new RadarCallout("CT Spawn", -300, 1650), new RadarCallout("T Spawn", -400, -2250) } },
        new() { MapName = "de_anubis", DisplayName = "Anubis", PosX = -2796f, PosY = 3328f, Scale = 5.22f, Callouts = new[] { new RadarCallout("A Site", 1300, 1450), new RadarCallout("B Site", -950, 1250), new RadarCallout("Mid", 100, 600), new RadarCallout("Water", -450, -50), new RadarCallout("CT Spawn", 250, 2400), new RadarCallout("T Spawn", -200, -1450) } },
        new() { MapName = "de_nuke", DisplayName = "Nuke", PosX = -3453f, PosY = 2887f, Scale = 7.0f, LowerZThreshold = -495f, Callouts = new[] { new RadarCallout("A Site", 650, -950), new RadarCallout("B Site", 650, -950), new RadarCallout("Outside", 400, -1850), new RadarCallout("Ramp", 1250, -350), new RadarCallout("Lobby", -250, -850), new RadarCallout("CT Spawn", 2450, -450), new RadarCallout("T Spawn", -1850, -1050) } },
        new() { MapName = "de_train", DisplayName = "Train", PosX = -2308f, PosY = 2078f, Scale = 4.082f, Callouts = new[] { new RadarCallout("A Site", 500, 100), new RadarCallout("B Site", 350, -1350), new RadarCallout("Ivy", 900, 1150), new RadarCallout("Popdog", -350, -650), new RadarCallout("CT Spawn", 1500, -450), new RadarCallout("T Spawn", -1650, 1150) } },
        new() { MapName = "de_overpass", DisplayName = "Overpass", PosX = -4831f, PosY = 1781f, Scale = 5.2f, Callouts = new[] { new RadarCallout("A Site", -2250, 650), new RadarCallout("B Site", -1150, 150), new RadarCallout("Monster", -700, -800), new RadarCallout("Long A", -3750, -500), new RadarCallout("Connector", -1950, -1050) } },
        new() { MapName = "de_vertigo", DisplayName = "Vertigo", PosX = -3168f, PosY = 1762f, Scale = 4.0f, LowerZThreshold = 11700f, Callouts = new[] { new RadarCallout("A Site", -650, -1050), new RadarCallout("B Site", -2050, 400), new RadarCallout("Mid", -1350, -250), new RadarCallout("A Ramp", -600, -1450) } }
    }.ToDictionary(m => m.MapName, StringComparer.OrdinalIgnoreCase);

    public IReadOnlyList<MapMetadata> GetAllMaps() => _maps.Values.OrderBy(m => m.DisplayName).ToList();

    public MapMetadata GetMap(string? mapName)
    {
        if (!string.IsNullOrWhiteSpace(mapName) && _maps.TryGetValue(mapName.Trim(), out var m))
            return m;
        return new MapMetadata { MapName = mapName ?? "unknown", DisplayName = mapName ?? "Unknown", PosX = -3000f, PosY = 2500f, Scale = 5.5f };
    }
}
