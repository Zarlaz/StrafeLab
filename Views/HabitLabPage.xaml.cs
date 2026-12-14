using System;
using System.Linq;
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

public sealed partial class HabitLabPage : Page
{
    public HabitLabPage()
    {
        InitializeComponent();
        Loaded += HabitLabPage_Loaded;
        Unloaded += HabitLabPage_Unloaded;
    }

    private void HabitLabPage_Loaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged += OnDataChanged;
        Refresh();
    }

    private void HabitLabPage_Unloaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged -= OnDataChanged;
    }

    private void OnDataChanged() => DispatcherQueue.TryEnqueue(Refresh);

    private void Refresh()
    {
        var sid = AppServices.SelectedPlayerSteamId;
        HabitSubtitleText.Text = sid.HasValue
            ? $"Habit diagnostics & personalized warmup drills for {AppServices.SelectedPlayerName}."
            : "Habit diagnostics & personalized warmup drills across all players in your parsed demos.";

        var overview = AppServices.Repository.GetOverviewMetrics(sid, AppServices.SelectedTimeframe);
        var habits = AppServices.Repository.GetHabitLabMetrics(sid, AppServices.SelectedTimeframe);
        var fatigue = AppServices.Repository.GetSessionFatigueCurve(sid);

        if (habits.RoundsTracked == 0)
        {
            KpiUtilWaste.Text = "--";
            KpiUtilWasteSub.Text = "No round habit telemetry yet";
            KpiFlashes.Text = "--";
            KpiFlashesSub.Text = "Click 'Load Sample Data' or import a .dem";
            KpiTrades.Text = "--";
            KpiTradesSub.Text = "0 trades vs 0 untraded deaths";
            KpiTtd.Text = "--";
            FatigueChart.Series = Array.Empty<ISeries>();
            SprayPieChart.Series = Array.Empty<ISeries>();
            WarmupDrillsPanel.Children.Clear();
            return;
        }

        KpiUtilWaste.Text = $"${habits.AvgUnusedUtilityDollars:0}/rnd";
        KpiUtilWasteSub.Text = $"${habits.TotalUnusedUtilityDollars:N0} wasted across {habits.RoundsTracked} rounds";

        KpiFlashes.Text = habits.EnemiesBlinded.ToString();
        KpiFlashesSub.Text = $"Avg {habits.AvgEnemyBlindSec:0.0}s blind • Team: {habits.TeamFlashes} • Self: {habits.SelfFlashes}";

        KpiTrades.Text = $"{habits.TradeEfficiencyPct:0.0}%";
        KpiTradesSub.Text = $"{habits.TradeKills} trade kills vs {habits.UntradedDeaths} untraded deaths";

        KpiTtd.Text = habits.AvgTtdMs > 0 ? $"{habits.AvgTtdMs:0} ms" : "N/A";

        // Session Fatigue Curve
        FatigueChart.Series = new ISeries[]
        {
            new LineSeries<double>
            {
                Name = "Counter-Strafe %",
                Values = fatigue.Select(f => f.AvgCounterStrafePct).ToArray(),
                Stroke = new SolidColorPaint(new SKColor(34, 197, 94), 3),
                GeometryStroke = new SolidColorPaint(new SKColor(34, 197, 94), 3),
                GeometrySize = 8,
                Fill = null
            },
            new LineSeries<double>
            {
                Name = "Overflick %",
                Values = fatigue.Select(f => f.AvgOverflickPct).ToArray(),
                Stroke = new SolidColorPaint(new SKColor(249, 115, 22), 2.5f),
                GeometryStroke = new SolidColorPaint(new SKColor(249, 115, 22), 2.5f),
                GeometrySize = 7,
                Fill = null
            }
        };
        FatigueChart.XAxes = new[]
        {
            new Axis
            {
                Labels = fatigue.Select(f => $"Game {f.GameNumberInSession}").ToArray(),
                LabelsPaint = new SolidColorPaint(SKColors.LightGray),
                TextSize = 12
            }
        };
        FatigueChart.YAxes = new[]
        {
            new Axis
            {
                MinLimit = 0,
                MaxLimit = 100,
                LabelsPaint = new SolidColorPaint(SKColors.LightGray),
                Labeler = v => $"{v:0}%"
            }
        };

        // Tap / Burst / Spray Pie
        SprayPieChart.Series = new ISeries[]
        {
            new PieSeries<double> { Name = "Tap (1)", Values = new[] { (double)habits.TapCount }, Fill = new SolidColorPaint(new SKColor(34, 197, 94)) },
            new PieSeries<double> { Name = "Burst (2-4)", Values = new[] { (double)habits.BurstCount }, Fill = new SolidColorPaint(new SKColor(56, 189, 248)) },
            new PieSeries<double> { Name = "Spray (5+)", Values = new[] { (double)habits.SprayCount }, Fill = new SolidColorPaint(new SKColor(249, 115, 22)) }
        };

        // Personalized Warmup Drills
        WarmupDrillsPanel.Children.Clear();
        var drills = WarmupCoachService.GenerateDrills(overview, habits);
        foreach (var d in drills)
        {
            var card = new Border
            {
                Padding = new Thickness(14),
                Background = new SolidColorBrush(ColorHelper.FromArgb(24, 255, 255, 255)),
                BorderBrush = new SolidColorBrush(ColorHelper.FromArgb(60, 56, 189, 248)),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(6)
            };

            var stack = new StackPanel { Spacing = 4 };
            var header = new Grid();
            header.Children.Add(new TextBlock
            {
                Text = d.Title,
                FontSize = 15,
                FontWeight = Microsoft.UI.Text.FontWeights.SemiBold
            });
            header.Children.Add(new TextBlock
            {
                Text = d.Duration,
                HorizontalAlignment = HorizontalAlignment.Right,
                FontWeight = Microsoft.UI.Text.FontWeights.SemiBold,
                Foreground = new SolidColorBrush(ColorHelper.FromArgb(255, 56, 189, 248))
            });

            stack.Children.Add(header);
            stack.Children.Add(new TextBlock
            {
                Text = $"Detected Leak: {d.TargetLeak}",
                FontSize = 12.5,
                Foreground = new SolidColorBrush(ColorHelper.FromArgb(255, 251, 191, 36)),
                TextWrapping = TextWrapping.Wrap
            });
            stack.Children.Add(new TextBlock
            {
                Text = d.Instructions,
                FontSize = 13,
                Opacity = 0.88,
                TextWrapping = TextWrapping.Wrap
            });

            card.Child = stack;
            WarmupDrillsPanel.Children.Add(card);
        }
    }
}
