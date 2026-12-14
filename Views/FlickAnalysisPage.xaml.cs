using System;
using System.Linq;
using cs2Analyzer.Models;
using cs2Analyzer.Parsing;
using cs2Analyzer.Services;
using LiveChartsCore;
using LiveChartsCore.SkiaSharpView;
using LiveChartsCore.SkiaSharpView.Painting;
using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using SkiaSharp;

namespace cs2Analyzer.Views;

public sealed partial class FlickAnalysisPage : Page
{
    public FlickAnalysisPage()
    {
        InitializeComponent();
        Loaded += FlickAnalysisPage_Loaded;
        Unloaded += FlickAnalysisPage_Unloaded;
    }

    private void FlickAnalysisPage_Loaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged += OnDataChanged;
        Refresh();
    }

    private void FlickAnalysisPage_Unloaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged -= OnDataChanged;
    }

    private void OnDataChanged() => DispatcherQueue.TryEnqueue(Refresh);

    private void Refresh()
    {
        var flicks = AppServices.Repository.GetFlickEvents(AppServices.SelectedPlayerSteamId, 5000, AppServices.SelectedTimeframe);
        if (flicks.Count == 0)
        {
            OverflickPctText.Text = "--";
            OnTargetPctText.Text = "--";
            UnderflickPctText.Text = "--";
            AvgMicroText.Text = "--";
            SensitivityDiagnosisText.Text = "No flick telemetry yet. Import a .dem file or load sample data.";
            OvershootHistogramChart.Series = Array.Empty<ISeries>();
            FlickPieChart.Series = Array.Empty<ISeries>();
            FlickLogList.Items.Clear();
            return;
        }

        int over = flicks.Count(f => f.Classification == FlickClassification.Overflick);
        int on = flicks.Count(f => f.Classification == FlickClassification.OnTarget);
        int under = flicks.Count(f => f.Classification == FlickClassification.Underflick);
        double avgOvershoot = flicks.Average(f => f.OvershootDeg);
        double avgMicro = flicks.Average(f => f.MicroCorrectionDeg);

        OverflickPctText.Text = $"{(double)over / flicks.Count * 100.0:0.0}%";
        OnTargetPctText.Text = $"{(double)on / flicks.Count * 100.0:0.0}%";
        UnderflickPctText.Text = $"{(double)under / flicks.Count * 100.0:0.0}%";
        AvgMicroText.Text = $"{avgMicro:0.00}°";

        SensitivityDiagnosisText.Text = avgOvershoot switch
        {
            > 0.6 => $"Habit Diagnosis: Consistent OVERFLICK bias (avg {avgOvershoot:+0.00}° past target). Consider lowering your sensitivity/eDPI by 5–10% or practicing deceleration drills.",
            < -0.6 => $"Habit Diagnosis: Consistent UNDERFLICK bias (avg {avgOvershoot:0.00}° short of target). You stop your crosshair early—consider slightly raising sensitivity or practicing wider flicks.",
            _ => $"Habit Diagnosis: Well-calibrated sensitivity (avg overshoot {avgOvershoot:+0.00;-0.00;0.00}°). Focus on reducing post-shot micro-correction ({avgMicro:0.00}°)."
        };

        // Overshoot histogram: <-3, -3..-2, -2..-1, -1..-0.5, -0.5..+0.5, +0.5..+1, +1..+2, +2..+3, >+3
        var labels = new[] { "<-3°", "-3..-2°", "-2..-1°", "-1..-0.5°", "±0.5°", "+0.5..1°", "+1..2°", "+2..3°", ">+3°" };
        var underBuckets = new double[labels.Length];
        var onBuckets = new double[labels.Length];
        var overBuckets = new double[labels.Length];

        foreach (var f in flicks)
        {
            double o = f.OvershootDeg;
            int idx = o switch
            {
                < -3.0 => 0,
                < -2.0 => 1,
                < -1.0 => 2,
                < -0.5 => 3,
                <= 0.5 => 4,
                <= 1.0 => 5,
                <= 2.0 => 6,
                <= 3.0 => 7,
                _ => 8
            };

            if (idx <= 3) underBuckets[idx]++;
            else if (idx == 4) onBuckets[idx]++;
            else overBuckets[idx]++;
        }

        OvershootHistogramChart.Series = new ISeries[]
        {
            new ColumnSeries<double> { Name = "Underflick", Values = underBuckets, Fill = new SolidColorPaint(new SKColor(56, 189, 248, 220)) },
            new ColumnSeries<double> { Name = "On Target", Values = onBuckets, Fill = new SolidColorPaint(new SKColor(34, 197, 94, 220)) },
            new ColumnSeries<double> { Name = "Overflick", Values = overBuckets, Fill = new SolidColorPaint(new SKColor(249, 115, 22, 220)) }
        };

        OvershootHistogramChart.XAxes = new[]
        {
            new Axis { Labels = labels, LabelsPaint = new SolidColorPaint(SKColors.LightGray), TextSize = 11 }
        };
        OvershootHistogramChart.YAxes = new[]
        {
            new Axis { MinLimit = 0, LabelsPaint = new SolidColorPaint(SKColors.LightGray) }
        };

        FlickPieChart.Series = new ISeries[]
        {
            new PieSeries<double> { Name = "Overflick", Values = new[] { (double)over }, Fill = new SolidColorPaint(new SKColor(249, 115, 22)) },
            new PieSeries<double> { Name = "On Target", Values = new[] { (double)on }, Fill = new SolidColorPaint(new SKColor(34, 197, 94)) },
            new PieSeries<double> { Name = "Underflick", Values = new[] { (double)under }, Fill = new SolidColorPaint(new SKColor(56, 189, 248)) }
        };

        // Recent telemetry log
        FlickLogList.Items.Clear();
        foreach (var f in flicks.Take(40))
        {
            var row = new Grid { Padding = new Thickness(8, 5, 8, 5) };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(80) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(130) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(130) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(130) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(130) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            void Add(int col, string text, SolidColorBrush? brush = null)
            {
                var tb = new TextBlock { Text = text };
                if (brush is not null) tb.Foreground = brush;
                Grid.SetColumn(tb, col);
                row.Children.Add(tb);
            }

            var clsColor = f.Classification switch
            {
                FlickClassification.Overflick => new SolidColorBrush(ColorHelper.FromArgb(255, 249, 115, 22)),
                FlickClassification.Underflick => new SolidColorBrush(ColorHelper.FromArgb(255, 56, 189, 248)),
                _ => new SolidColorBrush(ColorHelper.FromArgb(255, 34, 197, 94))
            };

            Add(0, $"R{f.Round}");
            Add(1, WeaponMetadata.GetDisplayName(f.Weapon));
            Add(2, $"{f.YawDelta100ms:+0.0;-0.0;0.0}°");
            Add(3, $"{f.OvershootDeg:+0.00;-0.00;0.00}°");
            Add(4, $"{f.MicroCorrectionDeg:0.00}°");
            Add(5, $"{f.Classification} {(f.DidHit ? "• HIT" : "")}", clsColor);

            FlickLogList.Items.Add(row);
        }
    }
}
