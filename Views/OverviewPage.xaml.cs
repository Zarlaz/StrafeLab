using System;
using System.Collections.Generic;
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

public sealed partial class OverviewPage : Page
{
    public OverviewPage()
    {
        InitializeComponent();
        Loaded += OverviewPage_Loaded;
        Unloaded += OverviewPage_Unloaded;
    }

    private void OverviewPage_Loaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged += OnDataChanged;
        Refresh();
    }

    private void OverviewPage_Unloaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged -= OnDataChanged;
    }

    private void OnDataChanged() => DispatcherQueue.TryEnqueue(Refresh);

    private void Refresh()
    {
        var sid = AppServices.SelectedPlayerSteamId;
        SubtitleText.Text = sid.HasValue
            ? $"Showing mechanics breakdown for {AppServices.SelectedPlayerName} (SteamID: {sid.Value})"
            : "Local CS2 mechanics breakdown across all players in your parsed demos.";

        var metrics = AppServices.Repository.GetOverviewMetrics(sid, AppServices.SelectedTimeframe);

        if (metrics.TotalMatches == 0)
        {
            KpiCounterStrafe.Text = "--";
            KpiOverflick.Text = "--";
            KpiOpening.Text = "--";
            KpiMatches.Text = "0";
            KpiMatchesSub.Text = "0 first-bullet engagements";
            TiltCsValues.Text = "-- → --";
            TiltOverValues.Text = "-- → --";
            TiltOpenValues.Text = "-- → --";
            TiltDiagnosisText.Text = "No matches yet. Click 'Import .dem' or 'Load Sample Data' in the top bar to get started.";
            TrendChart.Series = Array.Empty<ISeries>();
            RecentMatchesList.Items.Clear();
            return;
        }

        KpiCounterStrafe.Text = $"{metrics.CounterStrafeAccuracyPct:0.0}%";
        KpiCounterStrafeSub.Text = $"{metrics.TotalFirstShots} duel first-shots analyzed";

        KpiOverflick.Text = $"{metrics.OverflickPct:0.0}%";
        KpiOverflickSub.Text = $"Avg overshoot: {metrics.AvgOvershootDeg:+0.00;-0.00;0.00}° (On-target: {metrics.OnTargetPct:0.0}%)";

        KpiOpening.Text = $"{metrics.OpeningDuelWinratePct:0.0}%";
        KpiOpeningSub.Text = $"{metrics.OpeningDuelsTotal} opening duels tracked";

        KpiMatches.Text = metrics.TotalMatches.ToString();
        KpiMatchesSub.Text = $"{metrics.TotalFirstShots} first-bullet engagements";

        var t = metrics.Tilt;
        TiltCsValues.Text = $"{t.NormalCounterStrafePct:0.0}% → {t.TiltedCounterStrafePct:0.0}%";
        TiltCsDelta.Text = $"Delta: {t.CounterStrafeDelta:+0.0;-0.0;0.0}% ({t.TiltedRoundsShots} tilted shots)";
        TiltCsDelta.Foreground = new SolidColorBrush(t.CounterStrafeDelta < -3
            ? ColorHelper.FromArgb(255, 248, 113, 113)
            : ColorHelper.FromArgb(255, 74, 222, 128));

        TiltOverValues.Text = $"{t.NormalOverflickPct:0.0}% → {t.TiltedOverflickPct:0.0}%";
        TiltOverDelta.Text = $"Delta: {t.OverflickDelta:+0.0;-0.0;0.0}%";
        TiltOverDelta.Foreground = new SolidColorBrush(t.OverflickDelta > 3
            ? ColorHelper.FromArgb(255, 248, 113, 113)
            : ColorHelper.FromArgb(255, 74, 222, 128));

        TiltOpenValues.Text = $"{t.NormalOpeningWinPct:0.0}% → {t.TiltedOpeningWinPct:0.0}%";
        TiltOpenDelta.Text = $"Delta: {t.OpeningWinDelta:+0.0;-0.0;0.0}%";
        TiltOpenDelta.Foreground = new SolidColorBrush(t.OpeningWinDelta < -3
            ? ColorHelper.FromArgb(255, 248, 113, 113)
            : ColorHelper.FromArgb(255, 74, 222, 128));

        var insights = new List<string>();
        if (t.CounterStrafeDelta < -5.0)
            insights.Add($"Your counter-strafing drops by {Math.Abs(t.CounterStrafeDelta):0.0}% on 3+ round loss streaks — you start rushing shots while moving.");
        if (t.OverflickDelta > 5.0)
            insights.Add($"Your overflick rate spikes by +{t.OverflickDelta:0.0}% when tilted — tension is causing you to swing past targets.");
        if (t.OpeningWinDelta < -5.0)
            insights.Add($"Opening duel winrate falls {Math.Abs(t.OpeningWinDelta):0.0}% during loss streaks — avoid dry-peeking first contact when down.");
        if (insights.Count == 0)
            insights.Add("Your mechanics stay relatively stable even during loss streaks. Keep tracking more demos for deeper tilt detection.");

        TiltDiagnosisText.Text = "Habit Insight: " + string.Join(" ", insights);

        // Trend chart
        var trends = AppServices.Repository.GetMatchTrends(15, sid);
        TrendChart.Series = new ISeries[]
        {
            new LineSeries<double>
            {
                Name = "Counter-Strafe %",
                Values = trends.Select(x => Math.Round(x.CounterStrafePct, 1)).ToArray(),
                Stroke = new SolidColorPaint(new SKColor(34, 197, 94), 3),
                GeometryStroke = new SolidColorPaint(new SKColor(34, 197, 94), 3),
                GeometrySize = 8,
                Fill = null
            },
            new LineSeries<double>
            {
                Name = "Opening Win %",
                Values = trends.Select(x => Math.Round(x.OpeningWinPct, 1)).ToArray(),
                Stroke = new SolidColorPaint(new SKColor(56, 189, 248), 3),
                GeometryStroke = new SolidColorPaint(new SKColor(56, 189, 248), 3),
                GeometrySize = 8,
                Fill = null
            },
            new LineSeries<double>
            {
                Name = "Overflick %",
                Values = trends.Select(x => Math.Round(x.OverflickPct, 1)).ToArray(),
                Stroke = new SolidColorPaint(new SKColor(249, 115, 22), 2),
                GeometryStroke = new SolidColorPaint(new SKColor(249, 115, 22), 2),
                GeometrySize = 6,
                Fill = null
            }
        };

        TrendChart.XAxes = new[]
        {
            new Axis
            {
                Labels = trends.Select(x => x.Label).ToArray(),
                LabelsPaint = new SolidColorPaint(SKColors.LightGray),
                TextSize = 11
            }
        };
        TrendChart.YAxes = new[]
        {
            new Axis
            {
                MinLimit = 0,
                MaxLimit = 100,
                LabelsPaint = new SolidColorPaint(SKColors.LightGray),
                Labeler = v => $"{v:0}%"
            }
        };

        // Map Pool & Premier Ban Helper
        var mapPool = AppServices.Repository.GetMapPoolStats(sid, AppServices.SelectedTimeframe);
        MapPoolList.Items.Clear();
        string? bestMap = mapPool.Count >= 2 ? mapPool.OrderByDescending(m => m.WinratePct).ThenByDescending(m => m.CounterStrafePct).First().MapName : null;
        string? worstMap = mapPool.Count >= 2 ? mapPool.OrderBy(m => m.WinratePct).ThenBy(m => m.CounterStrafePct).First().MapName : null;
        if (bestMap == worstMap) worstMap = null;
        MapPoolSummaryText.Text = mapPool.Count > 0 ? $"{mapPool.Count} map(s) played" : "No maps yet";

        foreach (var mp in mapPool)
        {
            var row = new Grid { Padding = new Thickness(4, 5, 4, 5), ColumnSpacing = 8 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(105) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(85) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(85) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            var nameTb = new TextBlock { Text = mp.DisplayName, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center };
            var wlTb = new TextBlock { Text = $"{mp.WinratePct:0.0}% ({mp.Wins}-{mp.Losses})", FontSize = 12.5, VerticalAlignment = VerticalAlignment.Center };
            var csTb = new TextBlock { Text = $"CS {mp.CounterStrafePct:0.0}%", FontSize = 12, Opacity = 0.85, VerticalAlignment = VerticalAlignment.Center };

            string tag = mp.MapName == bestMap ? "BEST PICK" : mp.MapName == worstMap ? "SUGGEST BAN" : $"Open {mp.OpeningWinPct:0.0}%";
            var tagColor = mp.MapName == bestMap
                ? ColorHelper.FromArgb(255, 34, 197, 94)
                : mp.MapName == worstMap
                    ? ColorHelper.FromArgb(255, 239, 68, 68)
                    : ColorHelper.FromArgb(255, 148, 163, 184);
            var tagTb = new TextBlock
            {
                Text = tag,
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Center,
                FontSize = 11.5,
                FontWeight = Microsoft.UI.Text.FontWeights.SemiBold,
                Foreground = new SolidColorBrush(tagColor)
            };

            Grid.SetColumn(wlTb, 1);
            Grid.SetColumn(csTb, 2);
            Grid.SetColumn(tagTb, 3);
            row.Children.Add(nameTb);
            row.Children.Add(wlTb);
            row.Children.Add(csTb);
            row.Children.Add(tagTb);
            MapPoolList.Items.Add(row);
        }

        // Multi-Kill Highlights (3K / 4K / ACE) with one-click Replay jump
        var highlights = AppServices.Repository.GetMatchHighlights(sid, 12);
        HighlightsList.Items.Clear();
        if (highlights.Count == 0)
        {
            HighlightsList.Items.Add(new TextBlock
            {
                Text = "No 3K / 4K / ACE rounds recorded yet.",
                Opacity = 0.7,
                Margin = new Thickness(4)
            });
        }
        else
        {
            foreach (var hl in highlights)
            {
                var row = new Grid { Padding = new Thickness(4, 5, 4, 5), ColumnSpacing = 8 };
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(46) });
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

                var badgeCol = hl.Tag == "ACE"
                    ? ColorHelper.FromArgb(255, 250, 204, 21)
                    : hl.Tag == "4K"
                        ? ColorHelper.FromArgb(255, 249, 115, 22)
                        : ColorHelper.FromArgb(255, 56, 189, 248);

                var badge = new Border
                {
                    Background = new SolidColorBrush(ColorHelper.FromArgb(45, badgeCol.R, badgeCol.G, badgeCol.B)),
                    BorderBrush = new SolidColorBrush(badgeCol),
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(4),
                    Padding = new Thickness(5, 2, 5, 2),
                    VerticalAlignment = VerticalAlignment.Center,
                    Child = new TextBlock
                    {
                        Text = hl.Tag,
                        FontSize = 11,
                        FontWeight = Microsoft.UI.Text.FontWeights.Bold,
                        Foreground = new SolidColorBrush(badgeCol),
                        HorizontalAlignment = HorizontalAlignment.Center
                    }
                };

                var info = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
                info.Children.Add(new TextBlock { Text = $"{hl.PlayerName} — {hl.MapDisplayName} R{hl.Round}", FontWeight = Microsoft.UI.Text.FontWeights.SemiBold, FontSize = 12.5 });
                info.Children.Add(new TextBlock { Text = hl.PlayedAtText, FontSize = 11, Opacity = 0.7 });

                var watchBtn = new Button
                {
                    Content = "Watch Replay",
                    FontSize = 11.5,
                    Padding = new Thickness(8, 3, 8, 3),
                    Tag = hl
                };
                watchBtn.Click += (s, _) =>
                {
                    if (s is Button b && b.Tag is cs2Analyzer.Models.MatchHighlight h)
                        AppServices.NavigateToMatch("replay", h.MatchId, h.Round);
                };

                Grid.SetColumn(info, 1);
                Grid.SetColumn(watchBtn, 2);
                row.Children.Add(badge);
                row.Children.Add(info);
                row.Children.Add(watchBtn);
                HighlightsList.Items.Add(row);
            }
        }

        // Recent matches (with Date/Time, W/L Badge, Match MVP, Custom Note, and quick-jump buttons)
        var matches = AppServices.Repository.GetMatches(15);
        RecentMatchesList.Items.Clear();
        foreach (var m in matches)
        {
            var mvp = AppServices.Repository.GetMatchMvp(m.Id);
            var grid = new Grid { Padding = new Thickness(4, 6, 4, 6), ColumnSpacing = 10 };
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(110) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(115) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(95) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(70) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var tMap = new TextBlock { Text = m.MapDisplayName, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center };
            var tDate = new TextBlock { Text = m.PlayedAtLocalText, Opacity = 0.75, FontSize = 12, VerticalAlignment = VerticalAlignment.Center };

            var resColor = m.ResultBadge switch
            {
                "W" => ColorHelper.FromArgb(255, 34, 197, 94),
                "L" => ColorHelper.FromArgb(255, 239, 68, 68),
                _ => ColorHelper.FromArgb(255, 250, 204, 21)
            };
            var tRes = new TextBlock
            {
                Text = string.IsNullOrEmpty(m.ResultBadge) ? $"{m.ScoreCt}-{m.ScoreT}" : $"{m.ScoreCt}-{m.ScoreT} {m.ResultBadge}",
                Foreground = new SolidColorBrush(resColor),
                FontWeight = Microsoft.UI.Text.FontWeights.SemiBold,
                VerticalAlignment = VerticalAlignment.Center
            };
            var tSrc = new TextBlock { Text = m.Source, Opacity = 0.8, FontSize = 12, VerticalAlignment = VerticalAlignment.Center };

            string mvpStr = mvp is not null ? $"★ {mvp.PlayerName} ({mvp.Score:0.0} {mvp.Grade})" : "—";
            if (!string.IsNullOrWhiteSpace(m.CustomNote))
                mvpStr += $"  •  {m.CustomNote}";
            var tMvp = new TextBlock
            {
                Text = mvpStr,
                Foreground = new SolidColorBrush(ColorHelper.FromArgb(255, 250, 204, 21)),
                FontSize = 12.5,
                VerticalAlignment = VerticalAlignment.Center,
                TextTrimming = TextTrimming.CharacterEllipsis
            };

            var actions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
            var boardBtn = new Button { Content = "Scoreboard", FontSize = 11.5, Padding = new Thickness(8, 3, 8, 3), Tag = m.Id };
            boardBtn.Click += (s, _) => { if (s is Button b && b.Tag is long id) AppServices.NavigateToMatch("players", id); };
            var replayBtn = new Button { Content = "Replay", FontSize = 11.5, Padding = new Thickness(8, 3, 8, 3), Tag = m.Id };
            replayBtn.Click += (s, _) => { if (s is Button b && b.Tag is long id) AppServices.NavigateToMatch("replay", id); };
            actions.Children.Add(boardBtn);
            actions.Children.Add(replayBtn);

            Grid.SetColumn(tDate, 1);
            Grid.SetColumn(tRes, 2);
            Grid.SetColumn(tSrc, 3);
            Grid.SetColumn(tMvp, 4);
            Grid.SetColumn(actions, 5);

            grid.Children.Add(tMap);
            grid.Children.Add(tDate);
            grid.Children.Add(tRes);
            grid.Children.Add(tSrc);
            grid.Children.Add(tMvp);
            grid.Children.Add(actions);
            RecentMatchesList.Items.Add(grid);
        }
    }
}
