using System;
using System.Collections.Generic;
using System.Linq;
using cs2Analyzer.Parsing;
using cs2Analyzer.Services;
using LiveChartsCore;
using LiveChartsCore.SkiaSharpView;
using LiveChartsCore.SkiaSharpView.Painting;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using SkiaSharp;

namespace cs2Analyzer.Views;

public sealed partial class CounterStrafePage : Page
{
    private bool _suppressSelection;
    private List<cs2Analyzer.Models.WeaponStatSummary> _weaponStats = new();
    private string _weaponSortCol = "shots";
    private bool _weaponSortDesc = true;

    private static readonly Dictionary<string, string> WeaponColLabels = new()
    {
        ["weapon"] = "Weapon",
        ["shots"] = "1st Shots",
        ["cs"] = "Counter-Strafe %",
        ["speed"] = "Avg Speed %",
        ["hitacc"] = "Hit % (Stopped)",
        ["hitmov"] = "Hit % (Moving)",
    };

    public CounterStrafePage()
    {
        InitializeComponent();
        Loaded += CounterStrafePage_Loaded;
        Unloaded += CounterStrafePage_Unloaded;
    }

    private void CounterStrafePage_Loaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged += OnDataChanged;
        Refresh();
    }

    private void CounterStrafePage_Unloaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged -= OnDataChanged;
    }

    private void OnDataChanged() => DispatcherQueue.TryEnqueue(Refresh);

    private void WeaponFilterCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressSelection) return;
        RefreshChartsOnly();
    }

    private void SortWeaponHeader_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button btn || btn.Tag is not string col) return;
        if (_weaponSortCol == col)
            _weaponSortDesc = !_weaponSortDesc;
        else
        {
            _weaponSortCol = col;
            _weaponSortDesc = col != "weapon";
        }
        RenderWeaponTable();
    }

    private void Refresh()
    {
        _weaponStats = AppServices.Repository.GetWeaponCounterStrafeBreakdown(AppServices.SelectedPlayerSteamId, AppServices.SelectedTimeframe);

        _suppressSelection = true;
        var prev = WeaponFilterCombo.SelectedItem as string ?? "All";
        var items = new List<string> { "All" };
        items.AddRange(_weaponStats.Select(w => w.Weapon));
        WeaponFilterCombo.ItemsSource = items;
        WeaponFilterCombo.SelectedItem = items.Contains(prev) ? prev : "All";
        _suppressSelection = false;

        RenderWeaponTable();
        RefreshChartsOnly();
    }

    private void RenderWeaponTable()
    {
        foreach (var child in WeaponHeaderGrid.Children)
        {
            if (child is Button b && b.Tag is string col && WeaponColLabels.TryGetValue(col, out var label))
            {
                b.Content = col == _weaponSortCol
                    ? $"{label} {(_weaponSortDesc ? "▼" : "▲")}"
                    : label;
            }
        }

        IEnumerable<cs2Analyzer.Models.WeaponStatSummary> sorted = _weaponSortCol switch
        {
            "weapon" => _weaponSortDesc ? _weaponStats.OrderByDescending(w => WeaponMetadata.GetDisplayName(w.Weapon)) : _weaponStats.OrderBy(w => WeaponMetadata.GetDisplayName(w.Weapon)),
            "cs" => _weaponSortDesc ? _weaponStats.OrderByDescending(w => w.CounterStrafePct) : _weaponStats.OrderBy(w => w.CounterStrafePct),
            "speed" => _weaponSortDesc ? _weaponStats.OrderByDescending(w => w.AvgSpeedRatio) : _weaponStats.OrderBy(w => w.AvgSpeedRatio),
            "hitacc" => _weaponSortDesc ? _weaponStats.OrderByDescending(w => w.HitRateAccuratePct) : _weaponStats.OrderBy(w => w.HitRateAccuratePct),
            "hitmov" => _weaponSortDesc ? _weaponStats.OrderByDescending(w => w.HitRateMovingPct) : _weaponStats.OrderBy(w => w.HitRateMovingPct),
            _ => _weaponSortDesc ? _weaponStats.OrderByDescending(w => w.TotalFirstShots) : _weaponStats.OrderBy(w => w.TotalFirstShots),
        };

        WeaponTableList.Items.Clear();
        foreach (var w in sorted)
        {
            var row = new Grid { Padding = new Thickness(8, 6, 8, 6) };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(160) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(105) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(150) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(135) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(150) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            void AddCell(int col, string text, bool bold = false)
            {
                var tb = new TextBlock
                {
                    Text = text,
                    FontWeight = bold ? Microsoft.UI.Text.FontWeights.SemiBold : Microsoft.UI.Text.FontWeights.Normal
                };
                Grid.SetColumn(tb, col);
                row.Children.Add(tb);
            }

            AddCell(0, WeaponMetadata.GetDisplayName(w.Weapon), true);
            AddCell(1, w.TotalFirstShots.ToString());
            AddCell(2, $"{w.CounterStrafePct:0.0}%");
            AddCell(3, $"{w.AvgSpeedRatio * 100.0:0.0}%");
            AddCell(4, $"{w.HitRateAccuratePct:0.0}%");
            AddCell(5, $"{w.HitRateMovingPct:0.0}%");

            WeaponTableList.Items.Add(row);
        }
    }

    private void RefreshChartsOnly()
    {
        var filter = WeaponFilterCombo.SelectedItem as string;
        var shots = AppServices.Repository.GetFirstShots(filter, AppServices.SelectedPlayerSteamId, 5000, AppServices.SelectedTimeframe);

        if (shots.Count == 0)
        {
            AccuratePctText.Text = "--";
            AccurateCountText.Text = "0 / 0 first shots";
            HitAccText.Text = "--";
            HitMovingText.Text = "--";
            VelocityHistogramChart.Series = Array.Empty<ISeries>();
            return;
        }

        var accurate = shots.Where(s => !s.IsAbove34Pct).ToList();
        var moving = shots.Where(s => s.IsAbove34Pct).ToList();

        AccuratePctText.Text = $"{(double)accurate.Count / shots.Count * 100.0:0.0}%";
        AccurateCountText.Text = $"{accurate.Count} / {shots.Count} first shots below 34% speed";

        double hitAcc = accurate.Count == 0 ? 0 : (double)accurate.Count(s => s.DidHit) / accurate.Count * 100.0;
        double hitMov = moving.Count == 0 ? 0 : (double)moving.Count(s => s.DidHit) / moving.Count * 100.0;
        HitAccText.Text = $"{hitAcc:0.0}%";
        HitMovingText.Text = $"{hitMov:0.0}%";

        // Build 10 buckets: 0-10%, 10-20%, 20-34%, 34-45%, 45-55%, 55-65%, 65-75%, 75-85%, 85-95%, 95%+
        var labels = new[] { "0-10%", "10-20%", "20-34%", "34-45%", "45-55%", "55-65%", "65-75%", "75-85%", "85-95%", "95%+" };
        var accBuckets = new double[labels.Length];
        var movBuckets = new double[labels.Length];

        foreach (var s in shots)
        {
            double pct = s.SpeedRatio * 100.0;
            int idx = pct switch
            {
                < 10 => 0,
                < 20 => 1,
                <= 34 => 2,
                < 45 => 3,
                < 55 => 4,
                < 65 => 5,
                < 75 => 6,
                < 85 => 7,
                < 95 => 8,
                _ => 9
            };

            if (idx <= 2) accBuckets[idx]++;
            else movBuckets[idx]++;
        }

        VelocityHistogramChart.Series = new ISeries[]
        {
            new ColumnSeries<double>
            {
                Name = "Accurate (<= 34%)",
                Values = accBuckets,
                Fill = new SolidColorPaint(new SKColor(34, 197, 94, 220))
            },
            new ColumnSeries<double>
            {
                Name = "Moving (> 34%)",
                Values = movBuckets,
                Fill = new SolidColorPaint(new SKColor(239, 68, 68, 220))
            }
        };

        VelocityHistogramChart.XAxes = new[]
        {
            new Axis
            {
                Labels = labels,
                LabelsPaint = new SolidColorPaint(SKColors.LightGray),
                TextSize = 12
            }
        };

        VelocityHistogramChart.YAxes = new[]
        {
            new Axis
            {
                MinLimit = 0,
                LabelsPaint = new SolidColorPaint(SKColors.LightGray)
            }
        };

        VelocityHistogramChart.Sections = new[]
        {
            new RectangularSection
            {
                Xi = 2.5,
                Xj = 2.5,
                Stroke = new SolidColorPaint(new SKColor(250, 204, 21), 2)
            }
        };
    }
}
