using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using cs2Analyzer.Models;
using SkiaSharp;

namespace cs2Analyzer.Services;

public sealed class MapRegistryService
{
    private readonly Dictionary<string, MapMetadata> _maps;

    public MapRegistryService()
    {
        // Standard CS2 1024x1024 radar overview coordinate transforms (pos_x, pos_y, scale)
        var list = new List<MapMetadata>
        {
            new()
            {
                MapName = "de_mirage",
                DisplayName = "Mirage",
                PosX = -3230f,
                PosY = 1713f,
                Scale = 5.0f,
                Callouts = new[]
                {
                    new RadarCallout("A Site", -500, -1700),
                    new RadarCallout("B Site", -2050, 350),
                    new RadarCallout("Mid", -450, -350),
                    new RadarCallout("Palace", 450, -2100),
                    new RadarCallout("Ramp", 500, -1300),
                    new RadarCallout("Window", -1050, -400),
                    new RadarCallout("Apps", -1300, 650),
                    new RadarCallout("CT Spawn", -1650, -1900),
                    new RadarCallout("T Spawn", 1250, -150),
                }
            },
            new()
            {
                MapName = "de_inferno",
                DisplayName = "Inferno",
                PosX = -2087f,
                PosY = 3870f,
                Scale = 4.9f,
                Callouts = new[]
                {
                    new RadarCallout("A Site", 2050, 450),
                    new RadarCallout("B Site", 500, 2900),
                    new RadarCallout("Banana", 450, 1750),
                    new RadarCallout("Mid", 600, 400),
                    new RadarCallout("Apps", 1400, -400),
                    new RadarCallout("CT Spawn", 2400, 2100),
                    new RadarCallout("T Spawn", -1550, 450),
                }
            },
            new()
            {
                MapName = "de_dust2",
                DisplayName = "Dust II",
                PosX = -2476f,
                PosY = 3239f,
                Scale = 4.4f,
                Callouts = new[]
                {
                    new RadarCallout("A Site", 1100, 2500),
                    new RadarCallout("B Site", -1550, 2500),
                    new RadarCallout("Long A", 1250, 750),
                    new RadarCallout("Mid", -400, 1100),
                    new RadarCallout("Short", 350, 1650),
                    new RadarCallout("Tunnels", -1650, 950),
                    new RadarCallout("CT Spawn", 250, 2150),
                    new RadarCallout("T Spawn", -500, -750),
                }
            },
            new()
            {
                MapName = "de_ancient",
                DisplayName = "Ancient",
                PosX = -2953f,
                PosY = 2164f,
                Scale = 5.0f,
                Callouts = new[]
                {
                    new RadarCallout("A Site", -1450, 750),
                    new RadarCallout("B Site", 1050, 500),
                    new RadarCallout("Mid", -250, -50),
                    new RadarCallout("Donut", -800, 250),
                    new RadarCallout("Cave", 650, -250),
                    new RadarCallout("CT Spawn", -300, 1650),
                    new RadarCallout("T Spawn", -400, -2250),
                }
            },
            new()
            {
                MapName = "de_anubis",
                DisplayName = "Anubis",
                PosX = -2796f,
                PosY = 3328f,
                Scale = 5.22f,
                Callouts = new[]
                {
                    new RadarCallout("A Site", 1300, 1450),
                    new RadarCallout("B Site", -950, 1250),
                    new RadarCallout("Mid", 100, 600),
                    new RadarCallout("Water", -450, -50),
                    new RadarCallout("CT Spawn", 250, 2400),
                    new RadarCallout("T Spawn", -200, -1450),
                }
            },
            new()
            {
                MapName = "de_nuke",
                DisplayName = "Nuke",
                PosX = -3453f,
                PosY = 2887f,
                Scale = 7.0f,
                LowerZThreshold = -495f,
                Callouts = new[]
                {
                    new RadarCallout("A Site", 650, -950),
                    new RadarCallout("B Site", 650, -950),
                    new RadarCallout("Outside", 400, -1850),
                    new RadarCallout("Ramp", 1250, -350),
                    new RadarCallout("Lobby", -250, -850),
                    new RadarCallout("CT Spawn", 2450, -450),
                    new RadarCallout("T Spawn", -1850, -1050),
                }
            },
            new()
            {
                MapName = "de_train",
                DisplayName = "Train",
                PosX = -2308f,
                PosY = 2078f,
                Scale = 4.082f,
                Callouts = new[]
                {
                    new RadarCallout("A Site", 500, 100),
                    new RadarCallout("B Site", 350, -1350),
                    new RadarCallout("Ivy", 900, 1150),
                    new RadarCallout("Popdog", -350, -650),
                    new RadarCallout("CT Spawn", 1500, -450),
                    new RadarCallout("T Spawn", -1650, 1150),
                }
            },
            new()
            {
                MapName = "de_overpass",
                DisplayName = "Overpass",
                PosX = -4831f,
                PosY = 1781f,
                Scale = 5.2f,
                Callouts = new[]
                {
                    new RadarCallout("A Site", -2250, 650),
                    new RadarCallout("B Site", -1150, 150),
                    new RadarCallout("Monster", -700, -800),
                    new RadarCallout("Long A", -3750, -500),
                    new RadarCallout("Connector", -1950, -1050),
                }
            },
            new()
            {
                MapName = "de_vertigo",
                DisplayName = "Vertigo",
                PosX = -3168f,
                PosY = 1762f,
                Scale = 4.0f,
                LowerZThreshold = 11700f,
                Callouts = new[]
                {
                    new RadarCallout("A Site", -650, -1050),
                    new RadarCallout("B Site", -2050, 400),
                    new RadarCallout("Mid", -1350, -250),
                    new RadarCallout("A Ramp", -600, -1450),
                }
            }
        };

        _maps = list.ToDictionary(m => m.MapName, StringComparer.OrdinalIgnoreCase);
    }

    public IReadOnlyList<MapMetadata> GetAllMaps() => _maps.Values.OrderBy(m => m.DisplayName).ToList();

    public MapMetadata GetMap(string? mapName)
    {
        if (!string.IsNullOrWhiteSpace(mapName) && _maps.TryGetValue(mapName.Trim(), out var meta))
            return meta;

        return new MapMetadata
        {
            MapName = mapName ?? "unknown",
            DisplayName = string.IsNullOrWhiteSpace(mapName) ? "Unknown Map" : mapName,
            PosX = -3000f,
            PosY = 2500f,
            Scale = 5.5f
        };
    }

    public string? FindRadarImagePath(string mapName, string? customRadarFolder = null, bool lowerLevel = false)
    {
        string key = lowerLevel ? $"{mapName}_lower" : mapName;
        var candidates = new List<string>();
        if (!string.IsNullOrWhiteSpace(customRadarFolder))
        {
            candidates.Add(Path.Combine(customRadarFolder, $"{key}_radar_psd.png"));
            candidates.Add(Path.Combine(customRadarFolder, $"{key}_radar.png"));
            candidates.Add(Path.Combine(customRadarFolder, $"{key}.png"));
        }

        var localAssets = Path.Combine(AppContext.BaseDirectory, "Assets", "Maps");
        candidates.Add(Path.Combine(localAssets, $"{key}_radar.png"));
        candidates.Add(Path.Combine(localAssets, $"{key}.png"));

        // Fall back to upper level if lower level file doesn't exist
        if (lowerLevel)
        {
            candidates.Add(Path.Combine(localAssets, $"{mapName}_radar.png"));
        }

        return candidates.FirstOrDefault(File.Exists);
    }

    public SKBitmap LoadRadarBitmap(string mapName, string? customRadarFolder = null, bool lowerLevel = false)
    {
        var customPath = FindRadarImagePath(mapName, customRadarFolder, lowerLevel);
        if (!string.IsNullOrEmpty(customPath))
        {
            try
            {
                var decoded = SKBitmap.Decode(customPath);
                if (decoded is not null)
                    return decoded;
            }
            catch
            {
                // Fall back to stylized placeholder radar
            }
        }

        var meta = GetMap(mapName);
        try
        {
            var cachedPng = MapRadarRenderer.EnsurePlaceholderPngOnDisk(meta);
            var decoded = SKBitmap.Decode(cachedPng);
            if (decoded is not null)
                return decoded;
        }
        catch
        {
            // Render directly in memory if disk cache is unavailable
        }

        return MapRadarRenderer.RenderPlaceholderBitmap(meta);
    }

    /// <summary>
    /// Computes the tight bounding box (in 0..1024 logical radar space) of non-empty map pixels
    /// so maps with larger transparent/black margins (Mirage, Nuke, Ancient, etc.) fill the viewport cleanly.
    /// </summary>
    public static SKRect ComputeRadarContentBounds(SKBitmap? bitmap)
    {
        var full = new SKRect(0, 0, 1024, 1024);
        if (bitmap is null || bitmap.Width < 32 || bitmap.Height < 32)
            return full;

        int w = bitmap.Width;
        int h = bitmap.Height;
        int minX = w, minY = h, maxX = -1, maxY = -1;

        for (int y = 0; y < h; y += 4)
        {
            for (int x = 0; x < w; x += 4)
            {
                var c = bitmap.GetPixel(x, y);
                if (c.Alpha > 20 && (c.Red > 18 || c.Green > 18 || c.Blue > 18))
                {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }

        if (maxX <= minX + 32 || maxY <= minY + 32)
            return full;

        float sx = 1024f / w;
        float sy = 1024f / h;
        float left = minX * sx;
        float top = minY * sy;
        float right = maxX * sx;
        float bottom = maxY * sy;

        // Add 3.5% breathing margin around the tight map footprint
        float padX = (right - left) * 0.035f;
        float padY = (bottom - top) * 0.035f;

        return new SKRect(
            Math.Max(0f, left - padX),
            Math.Max(0f, top - padY),
            Math.Min(1024f, right + padX),
            Math.Min(1024f, bottom + padY));
    }

    /// <summary>
    /// Scales player dots and overlays proportionally to map world scale (calibrated to Dust II's 4.4 scale).
    /// </summary>
    public static float GetMarkerScale(MapMetadata map) =>
        Math.Clamp(4.4f / Math.Max(map.Scale, 1.0f), 0.62f, 1.15f);
}
