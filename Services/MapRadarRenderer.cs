using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using cs2Analyzer.Models;
using SkiaSharp;

namespace cs2Analyzer.Services;

/// <summary>
/// Generates high-contrast 1024x1024 architectural tactical top-down placeholder radar PNGs
/// for all 9 CS2 maps, aligned to each map's exact WorldToRadar coordinate projection.
/// </summary>
public static class MapRadarRenderer
{
    private static readonly Dictionary<string, (string From, string To, float Width)[]> MapLanes =
        new(StringComparer.OrdinalIgnoreCase)
        {
            ["de_mirage"] = new[]
            {
                ("T Spawn", "Ramp", 74f),
                ("T Spawn", "Palace", 58f),
                ("Ramp", "A Site", 92f),
                ("Palace", "A Site", 70f),
                ("A Site", "CT Spawn", 84f),
                ("T Spawn", "Mid", 94f),
                ("Mid", "Window", 76f),
                ("Mid", "A Site", 66f),
                ("Mid", "B Site", 66f),
                ("T Spawn", "Apps", 58f),
                ("Apps", "B Site", 76f),
                ("B Site", "CT Spawn", 84f),
                ("Window", "CT Spawn", 64f),
            },
            ["de_inferno"] = new[]
            {
                ("T Spawn", "Mid", 86f),
                ("T Spawn", "Banana", 70f),
                ("Banana", "B Site", 82f),
                ("Mid", "A Site", 84f),
                ("Mid", "Apps", 58f),
                ("Apps", "A Site", 68f),
                ("A Site", "CT Spawn", 82f),
                ("B Site", "CT Spawn", 82f),
            },
            ["de_dust2"] = new[]
            {
                ("T Spawn", "Long A", 82f),
                ("Long A", "A Site", 88f),
                ("T Spawn", "Mid", 92f),
                ("Mid", "Short", 68f),
                ("Short", "A Site", 70f),
                ("T Spawn", "Tunnels", 68f),
                ("Tunnels", "B Site", 78f),
                ("Mid", "CT Spawn", 80f),
                ("A Site", "CT Spawn", 78f),
                ("B Site", "CT Spawn", 82f),
            },
            ["de_ancient"] = new[]
            {
                ("T Spawn", "Mid", 84f),
                ("T Spawn", "A Site", 68f),
                ("T Spawn", "Cave", 68f),
                ("Mid", "Donut", 66f),
                ("Donut", "A Site", 72f),
                ("Mid", "Cave", 64f),
                ("Cave", "B Site", 78f),
                ("A Site", "CT Spawn", 82f),
                ("B Site", "CT Spawn", 82f),
            },
            ["de_anubis"] = new[]
            {
                ("T Spawn", "Mid", 82f),
                ("T Spawn", "Water", 76f),
                ("T Spawn", "A Site", 68f),
                ("Water", "B Site", 76f),
                ("Water", "Mid", 64f),
                ("Mid", "A Site", 70f),
                ("Mid", "B Site", 70f),
                ("A Site", "CT Spawn", 82f),
                ("B Site", "CT Spawn", 82f),
            },
            ["de_nuke"] = new[]
            {
                ("T Spawn", "Lobby", 86f),
                ("T Spawn", "Outside", 94f),
                ("Lobby", "A Site", 82f),
                ("Lobby", "Ramp", 70f),
                ("Outside", "CT Spawn", 92f),
                ("A Site", "CT Spawn", 78f),
                ("Ramp", "CT Spawn", 78f),
            },
            ["de_train"] = new[]
            {
                ("T Spawn", "Popdog", 70f),
                ("T Spawn", "Ivy", 76f),
                ("Popdog", "B Site", 78f),
                ("Popdog", "A Site", 78f),
                ("Ivy", "A Site", 82f),
                ("A Site", "CT Spawn", 86f),
                ("B Site", "CT Spawn", 86f),
            },
            ["de_overpass"] = new[]
            {
                ("Long A", "A Site", 82f),
                ("Connector", "A Site", 70f),
                ("Connector", "B Site", 70f),
                ("Monster", "B Site", 82f),
                ("A Site", "B Site", 76f),
            },
            ["de_vertigo"] = new[]
            {
                ("A Ramp", "A Site", 82f),
                ("Mid", "A Site", 76f),
                ("Mid", "B Site", 76f),
                ("A Site", "B Site", 72f),
            }
        };

    public static SKBitmap RenderPlaceholderBitmap(MapMetadata map, int size = 1024)
    {
        var info = new SKImageInfo(size, size, SKColorType.Rgba8888, SKAlphaType.Premul);
        var bitmap = new SKBitmap(info);
        using var canvas = new SKCanvas(bitmap);

        // 1. Deep tactical slate background with subtle radial vignette
        using (var bgPaint = new SKPaint())
        {
            bgPaint.Shader = SKShader.CreateRadialGradient(
                new SKPoint(size * 0.5f, size * 0.5f),
                size * 0.72f,
                new[] { new SKColor(18, 28, 48), new SKColor(9, 14, 26) },
                new[] { 0f, 1f },
                SKShaderTileMode.Clamp);
            canvas.DrawRect(0, 0, size, size, bgPaint);
        }

        // 2. Fine architectural blueprint grid (major + minor lines)
        using (var minorGrid = new SKPaint { Color = new SKColor(28, 42, 66, 90), StrokeWidth = 1f })
        using (var majorGrid = new SKPaint { Color = new SKColor(38, 56, 86, 130), StrokeWidth = 1.5f })
        {
            int step = size / 32;
            for (int i = 0; i <= size; i += step)
            {
                var p = (i % (step * 4) == 0) ? majorGrid : minorGrid;
                canvas.DrawLine(i, 0, i, size, p);
                canvas.DrawLine(0, i, size, i, p);
            }
        }

        var calloutLookup = map.Callouts.ToDictionary(c => c.Name, StringComparer.OrdinalIgnoreCase);

        // 3. Architectural map footprint: outer shadow -> crisp concrete wall -> walkable floor -> inner lane centerline
        if (MapLanes.TryGetValue(map.MapName, out var lanes))
        {
            using var shadowPaint = new SKPaint
            {
                Color = new SKColor(3, 7, 15, 190),
                Style = SKPaintStyle.Stroke,
                StrokeCap = SKStrokeCap.Round,
                StrokeJoin = SKStrokeJoin.Round,
                IsAntialias = true
            };
            using var outerWallPaint = new SKPaint
            {
                Color = new SKColor(71, 85, 105),
                Style = SKPaintStyle.Stroke,
                StrokeCap = SKStrokeCap.Round,
                StrokeJoin = SKStrokeJoin.Round,
                IsAntialias = true
            };
            using var innerWallTrim = new SKPaint
            {
                Color = new SKColor(100, 116, 139, 140),
                Style = SKPaintStyle.Stroke,
                StrokeCap = SKStrokeCap.Round,
                StrokeJoin = SKStrokeJoin.Round,
                IsAntialias = true
            };
            using var floorPaint = new SKPaint
            {
                Color = new SKColor(34, 48, 72),
                Style = SKPaintStyle.Stroke,
                StrokeCap = SKStrokeCap.Round,
                StrokeJoin = SKStrokeJoin.Round,
                IsAntialias = true
            };
            using var subFloorPaint = new SKPaint
            {
                Color = new SKColor(42, 58, 86, 160),
                Style = SKPaintStyle.Stroke,
                StrokeCap = SKStrokeCap.Round,
                StrokeJoin = SKStrokeJoin.Round,
                IsAntialias = true
            };

            void DrawLanePass(SKPaint paint, float widthDelta, float offsetX = 0, float offsetY = 0)
            {
                foreach (var (from, to, width) in lanes)
                {
                    if (!calloutLookup.TryGetValue(from, out var c1) || !calloutLookup.TryGetValue(to, out var c2))
                        continue;
                    var (x1, y1) = map.WorldToRadar(c1.WorldX, c1.WorldY, size);
                    var (x2, y2) = map.WorldToRadar(c2.WorldX, c2.WorldY, size);
                    paint.StrokeWidth = Math.Max(4f, width + widthDelta);
                    canvas.DrawLine(x1 + offsetX, y1 + offsetY, x2 + offsetX, y2 + offsetY, paint);
                }
            }

            DrawLanePass(shadowPaint, 28f, 6f, 8f);
            DrawLanePass(outerWallPaint, 16f);
            DrawLanePass(innerWallTrim, 6f);
            DrawLanePass(floorPaint, 0f);
            DrawLanePass(subFloorPaint, -22f);
        }

        // 4. Draw rooms, bombsites (with hazard stripes + corner brackets), spawns, and tactical cover crates
        using var roomWall = new SKPaint { Color = new SKColor(84, 102, 128), Style = SKPaintStyle.Stroke, StrokeWidth = 4f, IsAntialias = true };
        using var roomFill = new SKPaint { Color = new SKColor(40, 56, 84), Style = SKPaintStyle.Fill, IsAntialias = true };
        using var crateFill = new SKPaint { Color = new SKColor(68, 84, 110), Style = SKPaintStyle.Fill, IsAntialias = true };
        using var crateStroke = new SKPaint { Color = new SKColor(120, 140, 170), Style = SKPaintStyle.Stroke, StrokeWidth = 2f, IsAntialias = true };

        using var siteFill = new SKPaint { Color = new SKColor(185, 52, 46, 70), Style = SKPaintStyle.Fill, IsAntialias = true };
        using var siteHatch = new SKPaint { Color = new SKColor(248, 113, 113, 60), Style = SKPaintStyle.Stroke, StrokeWidth = 3f, IsAntialias = true };
        using var siteStroke = new SKPaint { Color = new SKColor(248, 113, 113, 220), Style = SKPaintStyle.Stroke, StrokeWidth = 3.5f, IsAntialias = true };

        using var ctFill = new SKPaint { Color = new SKColor(56, 189, 248, 48), Style = SKPaintStyle.Fill, IsAntialias = true };
        using var ctStroke = new SKPaint { Color = new SKColor(56, 189, 248, 195), Style = SKPaintStyle.Stroke, StrokeWidth = 3f, IsAntialias = true };
        using var tFill = new SKPaint { Color = new SKColor(245, 158, 11, 48), Style = SKPaintStyle.Fill, IsAntialias = true };
        using var tStroke = new SKPaint { Color = new SKColor(245, 158, 11, 195), Style = SKPaintStyle.Stroke, StrokeWidth = 3f, IsAntialias = true };

        using var badgeFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 38f);
        using var badgeTextPaint = new SKPaint { Color = new SKColor(255, 255, 255, 225), IsAntialias = true };
        using var spawnFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 18f);

        foreach (var c in map.Callouts)
        {
            var (cx, cy) = map.WorldToRadar(c.WorldX, c.WorldY, size);
            bool isSiteA = c.Name.Equals("A Site", StringComparison.OrdinalIgnoreCase);
            bool isSiteB = c.Name.Equals("B Site", StringComparison.OrdinalIgnoreCase);
            bool isCt = c.Name.Equals("CT Spawn", StringComparison.OrdinalIgnoreCase);
            bool isT = c.Name.Equals("T Spawn", StringComparison.OrdinalIgnoreCase);

            if (isSiteA || isSiteB)
            {
                // Outer courtyard room
                var outer = new SKRect(cx - 82, cy - 76, cx + 82, cy + 76);
                canvas.DrawRoundRect(outer, 14, 14, roomFill);
                canvas.DrawRoundRect(outer, 14, 14, roomWall);

                // Inner hatched plant zone
                var plant = new SKRect(cx - 54, cy - 50, cx + 54, cy + 50);
                canvas.Save();
                canvas.ClipRoundRect(new SKRoundRect(plant, 8, 8));
                canvas.DrawRect(plant, siteFill);
                for (float d = -120; d <= 160; d += 18)
                {
                    canvas.DrawLine(plant.Left + d, plant.Top, plant.Left + d - 60, plant.Bottom, siteHatch);
                }
                canvas.Restore();
                canvas.DrawRoundRect(plant, 8, 8, siteStroke);

                // Cover crates (e.g., Default / Triple / Ninja boxes)
                var box1 = new SKRect(cx - 42, cy - 38, cx - 20, cy - 18);
                var box2 = new SKRect(cx + 22, cy + 16, cx + 44, cy + 36);
                canvas.DrawRect(box1, crateFill);
                canvas.DrawRect(box1, crateStroke);
                canvas.DrawRect(box2, crateFill);
                canvas.DrawRect(box2, crateStroke);

                string letter = isSiteA ? "A" : "B";
                float tw = badgeFont.MeasureText(letter);
                canvas.DrawText(letter, cx - tw / 2f, cy + 13f, badgeFont, badgeTextPaint);
            }
            else if (isCt || isT)
            {
                var fill = isCt ? ctFill : tFill;
                var stroke = isCt ? ctStroke : tStroke;
                canvas.DrawCircle(cx, cy, 56, roomFill);
                canvas.DrawCircle(cx, cy, 56, roomWall);
                canvas.DrawCircle(cx, cy, 44, fill);
                canvas.DrawCircle(cx, cy, 44, stroke);

                string tag = isCt ? "CT" : "T";
                float tw = spawnFont.MeasureText(tag);
                using var tagPaint = new SKPaint { Color = isCt ? new SKColor(125, 211, 252) : new SKColor(253, 224, 71), IsAntialias = true };
                canvas.DrawText(tag, cx - tw / 2f, cy + 6f, spawnFont, tagPaint);
            }
            else
            {
                var room = new SKRect(cx - 48, cy - 42, cx + 48, cy + 42);
                canvas.DrawRoundRect(room, 10, 10, roomFill);
                canvas.DrawRoundRect(room, 10, 10, roomWall);

                // Small cover pillar / box inside lane rooms (e.g. Xbox, Car, Pillar)
                var prop = new SKRect(cx - 10, cy - 10, cx + 10, cy + 10);
                canvas.DrawRect(prop, crateFill);
                canvas.DrawRect(prop, crateStroke);
            }
        }

        // 5. Crisp architectural frame, title header & compass rose
        using var border = new SKPaint { Color = new SKColor(51, 65, 85), Style = SKPaintStyle.Stroke, StrokeWidth = 4f };
        canvas.DrawRect(2, 2, size - 4, size - 4, border);

        using var headerFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 24f);
        using var headerPaint = new SKPaint { Color = new SKColor(148, 163, 184, 195), IsAntialias = true };
        canvas.DrawText($"{map.DisplayName.ToUpperInvariant()}  •  TACTICAL RADAR", 24, 40, headerFont, headerPaint);

        // Mini compass rose top-right
        float compX = size - 44f;
        float compY = 44f;
        using var compRing = new SKPaint { Color = new SKColor(100, 116, 139, 140), Style = SKPaintStyle.Stroke, StrokeWidth = 2f, IsAntialias = true };
        canvas.DrawCircle(compX, compY, 20f, compRing);
        using var northFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 14f);
        float nw = northFont.MeasureText("N");
        canvas.DrawText("N", compX - nw / 2f, compY + 5f, northFont, headerPaint);

        return bitmap;
    }

    public static string EnsurePlaceholderPngOnDisk(MapMetadata map)
    {
        var dir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "cs2Analyzer",
            "Radars");
        Directory.CreateDirectory(dir);

        var filePath = Path.Combine(dir, $"{map.MapName}_placeholder_v2.png");
        if (!File.Exists(filePath))
        {
            SavePlaceholderPng(map, filePath);
        }

        return filePath;
    }

    public static void SavePlaceholderPng(MapMetadata map, string outputPath, int size = 1024)
    {
        var dir = Path.GetDirectoryName(outputPath);
        if (!string.IsNullOrEmpty(dir))
            Directory.CreateDirectory(dir);

        using var bmp = RenderPlaceholderBitmap(map, size);
        using var image = SKImage.FromBitmap(bmp);
        using var data = image.Encode(SKEncodedImageFormat.Png, 95);
        using var fs = File.Open(outputPath, FileMode.Create, FileAccess.Write);
        data.SaveTo(fs);
    }
}
