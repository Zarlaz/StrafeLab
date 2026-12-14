using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using cs2Analyzer.Models;
using cs2Analyzer.Services;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using SkiaSharp;
using SkiaSharp.Views.Windows;
using Windows.Storage.Pickers;
using WinRT.Interop;

namespace cs2Analyzer.Views;

public sealed partial class RadarPage : Page
{
    private bool _suppressEvents;
    private MapMetadata _currentMap = null!;
    private List<DuelEvent> _currentDuels = new();
    private SKBitmap? _radarBitmap;
    private SKRect _radarBounds = new(0, 0, 1024, 1024);
    private string? _loadedBitmapPath;

    // Hover state in normalized 0..1024 radar coordinates
    private SKPoint? _hoverRadarPt;
    private float _lastScale = 1f;
    private float _lastOffsetX;
    private float _lastOffsetY;

    public RadarPage()
    {
        InitializeComponent();
        Loaded += RadarPage_Loaded;
        Unloaded += RadarPage_Unloaded;
    }

    private void RadarPage_Loaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged += OnDataChanged;

        _suppressEvents = true;
        var maps = AppServices.Maps.GetAllMaps();
        MapCombo.ItemsSource = maps.Select(m => m.MapName).ToList();
        var played = AppServices.Repository.GetPlayedMaps();
        MapCombo.SelectedItem = played.FirstOrDefault() ?? "de_mirage";

        SideCombo.ItemsSource = new[] { "Both", "CT", "T" };
        SideCombo.SelectedIndex = 0;
        _suppressEvents = false;

        ReloadData();
    }

    private void RadarPage_Unloaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged -= OnDataChanged;
        _radarBitmap?.Dispose();
        _radarBitmap = null;
    }

    private void OnDataChanged() => DispatcherQueue.TryEnqueue(ReloadData);

    private void Filter_Changed(object sender, RoutedEventArgs e)
    {
        if (_suppressEvents) return;
        ReloadData();
    }

    private void Filter_Changed(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressEvents) return;
        ReloadData();
    }

    private void LayerToggle_Changed(object sender, RoutedEventArgs e)
    {
        RadarCanvas?.Invalidate();
    }

    private async void ExportRadarPng_Click(object sender, RoutedEventArgs e)
    {
        if (_currentMap is null) return;
        var picker = new FileSavePicker
        {
            SuggestedFileName = $"{_currentMap.MapName}_heatmap"
        };
        picker.FileTypeChoices.Add("PNG Image", new List<string> { ".png" });
        if (App.MainAppWindow is not null)
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(App.MainAppWindow));

        var file = await picker.PickSaveFileAsync();
        if (file is null) return;

        using var surface = SKSurface.Create(new SKImageInfo(1024, 1024));
        RenderRadarBoard(surface.Canvas);
        using var img = surface.Snapshot();
        using var data = img.Encode(SKEncodedImageFormat.Png, 95);
        using var fs = File.Open(file.Path, FileMode.Create, FileAccess.Write);
        data.SaveTo(fs);
    }

    private void ReloadData()
    {
        var mapName = MapCombo.SelectedItem as string ?? "de_mirage";
        var side = SideCombo.SelectedItem as string ?? "Both";
        bool openingOnly = OpeningOnlyCheck.IsChecked == true;

        _currentMap = AppServices.Maps.GetMap(mapName);
        LowerFloorCheck.Visibility = _currentMap.LowerZThreshold.HasValue ? Visibility.Visible : Visibility.Collapsed;
        bool lowerFloor = _currentMap.LowerZThreshold.HasValue && LowerFloorCheck.IsChecked == true;
        _currentDuels = AppServices.Repository.GetDuels(mapName, side, openingOnly, AppServices.SelectedPlayerSteamId);

        // Load official CS2 radar PNG (upper or lower floor)
        var cacheKey = $"{mapName}|{lowerFloor}|{AppServices.GetCustomRadarFolder() ?? ""}";
        if (cacheKey != _loadedBitmapPath)
        {
            _radarBitmap?.Dispose();
            _radarBitmap = AppServices.Maps.LoadRadarBitmap(mapName, AppServices.GetCustomRadarFolder(), lowerFloor);
            _radarBounds = MapRegistryService.ComputeRadarContentBounds(_radarBitmap);
            _loadedBitmapPath = cacheKey;
        }

        UpdateSummaryPanel();
        RadarCanvas?.Invalidate();
    }

    private void UpdateSummaryPanel()
    {
        var opening = _currentDuels.Where(d => d.IsOpeningDuel).ToList();
        int openWon = opening.Count(d => d.Won);
        MapOpeningSummary.Text = opening.Count == 0
            ? "Opening Duels: 0"
            : $"Opening Duels: {(double)openWon / opening.Count * 100.0:0.0}% ({openWon}W / {opening.Count - openWon}L)";

        int allWon = _currentDuels.Count(d => d.Won);
        MapAllDuelsSummary.Text = _currentDuels.Count == 0
            ? "Total Duels Shown: 0"
            : $"Total Duels Shown: {(double)allWon / _currentDuels.Count * 100.0:0.0}% ({allWon}W / {_currentDuels.Count - allWon}L)";

        // Assign each duel to its nearest callout
        ZoneWinrateList.Items.Clear();
        if (_currentMap.Callouts.Count == 0 || _currentDuels.Count == 0)
            return;

        var buckets = new Dictionary<string, (int Won, int Total)>();
        foreach (var d in _currentDuels)
        {
            var nearest = _currentMap.Callouts
                .OrderBy(c =>
                {
                    float dx = d.PlayerX - c.WorldX;
                    float dy = d.PlayerY - c.WorldY;
                    return dx * dx + dy * dy;
                })
                .First();

            var cur = buckets.GetValueOrDefault(nearest.Name);
            buckets[nearest.Name] = (cur.Won + (d.Won ? 1 : 0), cur.Total + 1);
        }

        foreach (var kvp in buckets.OrderByDescending(k => k.Value.Total))
        {
            double wr = 100.0 * kvp.Value.Won / kvp.Value.Total;
            var row = new Grid { Padding = new Thickness(4, 4, 4, 4) };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var nameTb = new TextBlock { Text = kvp.Key, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold };
            var statTb = new TextBlock { Text = $"{wr:0.0}% ({kvp.Value.Won}/{kvp.Value.Total})", Opacity = 0.85 };
            Grid.SetColumn(statTb, 1);

            row.Children.Add(nameTb);
            row.Children.Add(statTb);
            ZoneWinrateList.Items.Add(row);
        }
    }

    private void RadarCanvas_PointerMoved(object sender, PointerRoutedEventArgs e)
    {
        var pt = e.GetCurrentPoint(RadarCanvas).Position;
        float dpiScale = (float)(RadarCanvas.XamlRoot?.RasterizationScale ?? 1.0);
        float canvasX = (float)pt.X * dpiScale;
        float canvasY = (float)pt.Y * dpiScale;

        float rx = (canvasX - _lastOffsetX) / Math.Max(_lastScale, 0.001f);
        float ry = (canvasY - _lastOffsetY) / Math.Max(_lastScale, 0.001f);

        if (rx is >= 0 and <= 1024 && ry is >= 0 and <= 1024)
        {
            _hoverRadarPt = new SKPoint(rx, ry);
            UpdateHoverInspector(rx, ry);
        }
        else
        {
            _hoverRadarPt = null;
        }

        RadarCanvas.Invalidate();
    }

    private void RadarCanvas_PointerExited(object sender, PointerRoutedEventArgs e)
    {
        _hoverRadarPt = null;
        HoverStatsText.Text = "Move cursor over radar";
        HoverSubText.Text = "Shows local duel winrate within radius";
        RadarCanvas.Invalidate();
    }

    private void UpdateHoverInspector(float rx, float ry)
    {
        const float radius = 65f;
        int total = 0, won = 0, opening = 0;

        foreach (var d in _currentDuels)
        {
            var (px, py) = _currentMap.WorldToRadar(d.PlayerX, d.PlayerY, 1024f);
            float dx = px - rx;
            float dy = py - ry;
            if (dx * dx + dy * dy <= radius * radius)
            {
                total++;
                if (d.Won) won++;
                if (d.IsOpeningDuel) opening++;
            }
        }

        if (total == 0)
        {
            HoverStatsText.Text = "No duels in area";
            HoverSubText.Text = "Hover near markers or heatmap hotspots";
        }
        else
        {
            double wr = (double)won / total * 100.0;
            HoverStatsText.Text = $"{wr:0.0}% Winrate";
            HoverSubText.Text = $"{won}W / {total - won}L ({total} duels, {opening} opening)";
        }
    }

    private void RadarCanvas_PaintSurface(object sender, SKPaintSurfaceEventArgs e)
    {
        var canvas = e.Surface.Canvas;
        int w = e.Info.Width;
        int h = e.Info.Height;
        canvas.Clear(new SKColor(11, 17, 32));

        if (_currentMap is null) return;

        float availW = Math.Max(10f, w - 24f);
        float availH = Math.Max(10f, h - 24f);
        _lastScale = Math.Min(availW / Math.Max(_radarBounds.Width, 1f), availH / Math.Max(_radarBounds.Height, 1f));
        _lastOffsetX = (w / 2f) - (_radarBounds.MidX * _lastScale);
        _lastOffsetY = (h / 2f) - (_radarBounds.MidY * _lastScale);

        canvas.Save();
        canvas.Translate(_lastOffsetX, _lastOffsetY);
        canvas.Scale(_lastScale);

        RenderRadarBoard(canvas);

        // 6. Hover inspection ring
        if (_hoverRadarPt is SKPoint hp)
        {
            using var ringFill = new SKPaint { Color = new SKColor(56, 189, 248, 30), IsAntialias = true };
            using var ringStroke = new SKPaint
            {
                Color = new SKColor(56, 189, 248, 200),
                Style = SKPaintStyle.Stroke,
                StrokeWidth = 2.5f,
                IsAntialias = true
            };
            canvas.DrawCircle(hp, 65f, ringFill);
            canvas.DrawCircle(hp, 65f, ringStroke);
        }

        canvas.Restore();
    }

    private void RenderRadarBoard(SKCanvas canvas)
    {
        // 1. Background: custom radar PNG or stylized tactical grid
        var boardRect = new SKRect(0, 0, 1024, 1024);
        if (_radarBitmap is not null)
        {
            canvas.DrawBitmap(_radarBitmap, boardRect);
        }
        else
        {
            DrawTacticalGrid(canvas);
        }

        // 2. Death Heatmap layer (Gaussian radial glows on deaths)
        if (ShowHeatmapCheck.IsChecked == true)
        {
            using var heatPaint = new SKPaint { IsAntialias = true, BlendMode = SKBlendMode.Screen };
            foreach (var d in _currentDuels.Where(x => !x.Won))
            {
                var (px, py) = _currentMap.WorldToRadar(d.PlayerX, d.PlayerY, 1024f);
                if (px < -50 || px > 1074 || py < -50 || py > 1074) continue;

                using var shader = SKShader.CreateRadialGradient(
                    new SKPoint(px, py),
                    68f,
                    new[]
                    {
                        new SKColor(239, 68, 68, 130),
                        new SKColor(249, 115, 22, 65),
                        new SKColor(249, 115, 22, 0)
                    },
                    new[] { 0f, 0.5f, 1f },
                    SKShaderTileMode.Clamp);

                heatPaint.Shader = shader;
                canvas.DrawCircle(px, py, 68f, heatPaint);
            }
        }

        // 3. Engagement lines
        if (ShowLinesCheck.IsChecked == true)
        {
            using var winLine = new SKPaint { Color = new SKColor(34, 197, 94, 70), StrokeWidth = 2f, IsAntialias = true };
            using var lossLine = new SKPaint { Color = new SKColor(239, 68, 68, 70), StrokeWidth = 2f, IsAntialias = true };

            foreach (var d in _currentDuels)
            {
                if (d.EnemyX == 0 && d.EnemyY == 0) continue;
                var (px, py) = _currentMap.WorldToRadar(d.PlayerX, d.PlayerY, 1024f);
                var (ex, ey) = _currentMap.WorldToRadar(d.EnemyX, d.EnemyY, 1024f);
                canvas.DrawLine(px, py, ex, ey, d.Won ? winLine : lossLine);
            }
        }

        // 4. Duel Markers
        using var winFill = new SKPaint { Color = new SKColor(34, 197, 94, 230), IsAntialias = true };
        using var lossFill = new SKPaint { Color = new SKColor(239, 68, 68, 230), IsAntialias = true };
        using var openingRing = new SKPaint
        {
            Color = new SKColor(250, 204, 21, 240),
            Style = SKPaintStyle.Stroke,
            StrokeWidth = 3f,
            IsAntialias = true
        };

        float ms = MapRegistryService.GetMarkerScale(_currentMap);
        foreach (var d in _currentDuels)
        {
            var (px, py) = _currentMap.WorldToRadar(d.PlayerX, d.PlayerY, 1024f);
            if (px < 0 || px > 1024 || py < 0 || py > 1024) continue;

            float r = (d.IsOpeningDuel ? 9.5f : 6f) * ms;
            canvas.DrawCircle(px, py, r, d.Won ? winFill : lossFill);
            if (d.IsOpeningDuel)
                canvas.DrawCircle(px, py, r + 3.5f * ms, openingRing);
        }

        // 5. Map Callouts
        if (ShowCalloutsCheck.IsChecked == true)
        {
            using var font = new SKFont(SKTypeface.Default, 20f);
            using var labelPaint = new SKPaint { Color = new SKColor(226, 232, 240, 210), IsAntialias = true };
            using var pillPaint = new SKPaint { Color = new SKColor(15, 23, 42, 180), IsAntialias = true };

            foreach (var c in _currentMap.Callouts)
            {
                var (cx, cy) = _currentMap.WorldToRadar(c.WorldX, c.WorldY, 1024f);
                float textW = font.MeasureText(c.Name);
                var pill = new SKRect(cx - textW / 2f - 8f, cy - 14f, cx + textW / 2f + 8f, cy + 10f);
                canvas.DrawRoundRect(pill, 6f, 6f, pillPaint);
                canvas.DrawText(c.Name, cx - textW / 2f, cy + 4f, font, labelPaint);
            }
        }
    }

    private void DrawTacticalGrid(SKCanvas canvas)
    {
        using var bg = new SKPaint { Color = new SKColor(15, 23, 42) };
        canvas.DrawRect(0, 0, 1024, 1024, bg);

        using var gridPaint = new SKPaint { Color = new SKColor(30, 41, 59), StrokeWidth = 1.5f };
        for (int i = 0; i <= 1024; i += 64)
        {
            canvas.DrawLine(i, 0, i, 1024, gridPaint);
            canvas.DrawLine(0, i, 1024, i, gridPaint);
        }

        using var borderPaint = new SKPaint
        {
            Color = new SKColor(51, 65, 85),
            Style = SKPaintStyle.Stroke,
            StrokeWidth = 3f
        };
        canvas.DrawRect(2, 2, 1020, 1020, borderPaint);

        using var titleFont = new SKFont(SKTypeface.Default, 28f);
        using var titlePaint = new SKPaint { Color = new SKColor(100, 116, 139, 160), IsAntialias = true };
        canvas.DrawText($"{_currentMap.DisplayName.ToUpperInvariant()} — TACTICAL RADAR", 24, 44, titleFont, titlePaint);
    }
}
