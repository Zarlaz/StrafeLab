using System;
using System.Collections.Generic;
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
using Windows.Storage.Pickers;
using WinRT.Interop;

namespace cs2Analyzer.Views;

public sealed partial class PlayersPage : Page
{
    private List<MatchRecord> _matches = new();
    private long? _selectedMatchId;
    private List<PlayerDetailedStats> _players = new();
    private PlayerDetailedStats? _selected;

    private string _sortColumn = "score";
    private bool _sortDescending = true;
    private bool _suppressUiEvents;
    private bool _isCompareMode;

    private static readonly Dictionary<string, string> ColumnLabels = new()
    {
        ["name"] = "Player",
        ["score"] = "Score",
        ["mvp"] = "MVPs",
        ["kd"] = "K/D",
        ["cs"] = "Counter-Strafe",
        ["hs"] = "HS %",
        ["overflick"] = "Overflick %",
        ["overshoot"] = "Overshoot",
        ["opening"] = "Opening Win",
        ["tilt"] = "Tilt CS Δ",
    };

    public PlayersPage()
    {
        InitializeComponent();
        Loaded += PlayersPage_Loaded;
        Unloaded += PlayersPage_Unloaded;
    }

    private void PlayersPage_Loaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged += OnDataChanged;
        AttachGlossaryTooltips();
        LoadMatchScopes();
    }

    private void PlayersPage_Unloaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged -= OnDataChanged;
    }

    private void OnDataChanged() => DispatcherQueue.TryEnqueue(LoadMatchScopes);

    private void AttachGlossaryTooltips()
    {
        foreach (var child in PlayersHeaderGrid.Children)
        {
            if (child is Button b && b.Tag is string key)
            {
                var tip = StatGlossary.GetTooltip(key);
                if (!string.IsNullOrEmpty(tip))
                    ToolTipService.SetToolTip(b, tip);
            }
        }

        ToolTipService.SetToolTip(PillarCombatPanel, StatGlossary.GetTooltip("kd"));
        ToolTipService.SetToolTip(PillarOpeningPanel, StatGlossary.GetTooltip("opening"));
        ToolTipService.SetToolTip(PillarCsPanel, StatGlossary.GetTooltip("cs"));
        ToolTipService.SetToolTip(PillarAimPanel, StatGlossary.GetTooltip("overflick"));
        ToolTipService.SetToolTip(PillarComposurePanel, StatGlossary.GetTooltip("tilt"));
    }

    private void LoadMatchScopes()
    {
        _suppressUiEvents = true;
        var pendingId = AppServices.ConsumePendingMatchId();
        if (pendingId.HasValue)
            _selectedMatchId = pendingId.Value;

        _matches = AppServices.Repository.GetMatches(100);

        var scopeItems = new List<string> { "All Matches (Career)" };
        foreach (var m in _matches)
            scopeItems.Add(m.DropdownLabel);

        MatchScopeCombo.ItemsSource = scopeItems;

        int idx = 0;
        if (_selectedMatchId.HasValue)
        {
            int found = _matches.FindIndex(m => m.Id == _selectedMatchId.Value);
            if (found >= 0) idx = found + 1;
            else _selectedMatchId = null;
        }
        MatchScopeCombo.SelectedIndex = idx;
        _suppressUiEvents = false;

        Refresh();
    }

    private void MatchScopeCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        int idx = MatchScopeCombo.SelectedIndex;
        _selectedMatchId = (idx > 0 && idx - 1 < _matches.Count) ? _matches[idx - 1].Id : null;
        Refresh();
    }

    private void LeaderboardModeBtn_Click(object sender, RoutedEventArgs e) => SetCompareMode(false);
    private void CompareModeBtn_Click(object sender, RoutedEventArgs e) => SetCompareMode(true);

    private void SetCompareMode(bool compare)
    {
        _isCompareMode = compare;
        LeaderboardPanel.Visibility = compare ? Visibility.Collapsed : Visibility.Visible;
        ComparePanel.Visibility = compare ? Visibility.Visible : Visibility.Collapsed;

        var accent = Application.Current.Resources["AccentButtonStyle"] as Style;
        LeaderboardModeBtn.Style = compare ? null : accent;
        CompareModeBtn.Style = compare ? accent : null;

        if (compare)
            RefreshComparePanel();
    }

    private void CompareSelectedPlayer_Click(object sender, RoutedEventArgs e)
    {
        SetCompareMode(true);
        if (_selected is not null)
        {
            int idx = _players.FindIndex(p => p.SteamId == _selected.SteamId);
            if (idx >= 0)
            {
                _suppressUiEvents = true;
                ComparePlayerACombo.SelectedIndex = idx;
                if (ComparePlayerBCombo.SelectedIndex == idx && _players.Count > 1)
                    ComparePlayerBCombo.SelectedIndex = idx == 0 ? 1 : 0;
                _suppressUiEvents = false;
                RenderHeadToHead();
            }
        }
    }

    private async void ExportCsvBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_players.Count == 0) return;
        var picker = new FileSavePicker
        {
            SuggestedFileName = _selectedMatchId.HasValue ? $"cs2_match_{_selectedMatchId}_scoreboard" : "cs2_career_leaderboard"
        };
        picker.FileTypeChoices.Add("CSV File", new List<string> { ".csv" });
        if (App.MainAppWindow is not null)
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(App.MainAppWindow));

        var file = await picker.PickSaveFileAsync();
        if (file is null) return;
        ExportService.ExportPlayersToCsv(_players, file.Path);
    }

    private async void StatGuideBtn_Click(object sender, RoutedEventArgs e)
    {
        var panel = new StackPanel { Spacing = 12 };
        foreach (var stat in StatGlossary.AllStats)
        {
            var card = new Border
            {
                Padding = new Thickness(12),
                Background = new SolidColorBrush(ColorHelper.FromArgb(24, 255, 255, 255)),
                CornerRadius = new CornerRadius(6)
            };
            var inner = new StackPanel { Spacing = 4 };
            inner.Children.Add(new TextBlock
            {
                Text = $"{stat.Title}  •  {stat.Category}",
                FontWeight = Microsoft.UI.Text.FontWeights.SemiBold,
                FontSize = 14
            });
            inner.Children.Add(new TextBlock
            {
                Text = $"What it represents: {stat.WhatItRepresents}",
                TextWrapping = TextWrapping.Wrap,
                FontSize = 12.5
            });
            inner.Children.Add(new TextBlock
            {
                Text = $"How it is measured: {stat.HowItIsMeasured}",
                TextWrapping = TextWrapping.Wrap,
                FontSize = 12.5,
                Opacity = 0.8
            });
            card.Child = inner;
            panel.Children.Add(card);
        }

        var dialog = new ContentDialog
        {
            Title = "CS2 Metrics & 0–100 Scoring Guide",
            CloseButtonText = "Close",
            XamlRoot = XamlRoot,
            Content = new ScrollViewer { MaxHeight = 520, Content = panel }
        };

        await dialog.ShowAsync();
    }

    private void SortHeader_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button btn || btn.Tag is not string col) return;
        if (_sortColumn == col)
            _sortDescending = !_sortDescending;
        else
        {
            _sortColumn = col;
            _sortDescending = col != "name";
        }
        UpdateHeaderArrows();
        RenderSortedPlayersList();
    }

    private void UpdateHeaderArrows()
    {
        foreach (var child in PlayersHeaderGrid.Children)
        {
            if (child is Button b && b.Tag is string col && ColumnLabels.TryGetValue(col, out var label))
            {
                if (col == "mvp" && _selectedMatchId.HasValue)
                    label = "MVP";
                b.Content = col == _sortColumn
                    ? $"{label} {(_sortDescending ? "▼" : "▲")}"
                    : label;
            }
        }
    }

    private void Refresh()
    {
        _players = AppServices.Repository.GetAllPlayerDetailedStats(_selectedMatchId);
        BoardTitleText.Text = _selectedMatchId.HasValue
            ? $"Match Scoreboard — {MatchScopeCombo.SelectedItem}"
            : "Career Leaderboard (All Matches)";

        UpdateHeaderArrows();
        RenderSortedPlayersList();
        RefreshComparePanel();
    }

    private void RenderSortedPlayersList()
    {
        var previousSid = _selected?.SteamId ?? AppServices.SelectedPlayerSteamId;

        IEnumerable<PlayerDetailedStats> sorted = _sortColumn switch
        {
            "name" => _sortDescending ? _players.OrderByDescending(p => p.PlayerName) : _players.OrderBy(p => p.PlayerName),
            "mvp" => _sortDescending ? _players.OrderByDescending(p => p.MvpCount).ThenByDescending(p => p.Score) : _players.OrderBy(p => p.MvpCount),
            "kd" => _sortDescending ? _players.OrderByDescending(p => p.KdRatio) : _players.OrderBy(p => p.KdRatio),
            "cs" => _sortDescending ? _players.OrderByDescending(p => p.CounterStrafePct) : _players.OrderBy(p => p.CounterStrafePct),
            "hs" => _sortDescending ? _players.OrderByDescending(p => p.HeadshotPct) : _players.OrderBy(p => p.HeadshotPct),
            "overflick" => _sortDescending ? _players.OrderByDescending(p => p.OverflickPct) : _players.OrderBy(p => p.OverflickPct),
            "overshoot" => _sortDescending ? _players.OrderByDescending(p => p.AvgOvershootDeg) : _players.OrderBy(p => p.AvgOvershootDeg),
            "opening" => _sortDescending ? _players.OrderByDescending(p => p.OpeningDuelWinPct) : _players.OrderBy(p => p.OpeningDuelWinPct),
            "tilt" => _sortDescending ? _players.OrderByDescending(p => p.TiltCounterStrafeDelta) : _players.OrderBy(p => p.TiltCounterStrafeDelta),
            _ => _sortDescending ? _players.OrderByDescending(p => p.Score) : _players.OrderBy(p => p.Score),
        };
        _players = sorted.ToList();

        PlayersListView.Items.Clear();
        if (_players.Count == 0)
        {
            PlayerDetailCard.Visibility = Visibility.Collapsed;
            return;
        }

        int selectIdx = 0;
        for (int i = 0; i < _players.Count; i++)
        {
            var p = _players[i];
            if (previousSid.HasValue && p.SteamId == previousSid.Value)
                selectIdx = i;

            var row = new Grid { Padding = new Thickness(6, 6, 6, 6), Tag = p };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(175) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(105) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(68) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(108) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(120) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(75) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(105) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(100) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(110) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            void Add(int col, string text, bool bold = false, SolidColorBrush? brush = null)
            {
                var tb = new TextBlock
                {
                    Text = text,
                    VerticalAlignment = VerticalAlignment.Center,
                    FontWeight = bold ? Microsoft.UI.Text.FontWeights.SemiBold : Microsoft.UI.Text.FontWeights.Normal
                };
                if (brush is not null) tb.Foreground = brush;
                Grid.SetColumn(tb, col);
                row.Children.Add(tb);
            }

            var gradeBrush = new SolidColorBrush(GetGradeColor(p.Grade));
            var csBrush = new SolidColorBrush(p.CounterStrafePct >= 75
                ? ColorHelper.FromArgb(255, 74, 222, 128)
                : p.CounterStrafePct >= 60
                    ? ColorHelper.FromArgb(255, 250, 204, 21)
                    : ColorHelper.FromArgb(255, 248, 113, 113));
            var tiltBrush = new SolidColorBrush(p.TiltCounterStrafeDelta < -5
                ? ColorHelper.FromArgb(255, 248, 113, 113)
                : ColorHelper.FromArgb(255, 148, 163, 184));
            var mvpBrush = new SolidColorBrush(ColorHelper.FromArgb(255, 250, 204, 21));

            string displayName = p.IsMvp ? $"★ {p.PlayerName}" : $"#{p.Rank} {p.PlayerName}";
            Add(0, displayName, true, p.IsMvp ? mvpBrush : null);
            Add(1, $"{p.Score:0.0} ({p.Grade})", true, gradeBrush);
            Add(2, _selectedMatchId.HasValue ? (p.IsMvp ? "★ MVP" : "—") : (p.MvpCount > 0 ? $"★ {p.MvpCount}" : "0"), p.MvpCount > 0, p.MvpCount > 0 ? mvpBrush : null);
            Add(3, $"{p.Kills}/{p.Deaths} ({p.KdRatio:0.00})");
            Add(4, $"{p.CounterStrafePct:0.0}%", true, csBrush);
            Add(5, $"{p.HeadshotPct:0.0}%");
            Add(6, $"{p.OverflickPct:0.0}%");
            Add(7, $"{p.AvgOvershootDeg:+0.00;-0.00;0.00}°");
            Add(8, $"{p.OpeningDuelWinPct:0.0}% ({p.OpeningDuels})");
            Add(9, $"{p.TiltCounterStrafeDelta:+0.0;-0.0;0.0}%", false, tiltBrush);

            PlayersListView.Items.Add(row);
        }

        PlayersListView.SelectedIndex = selectIdx;
    }

    private void PlayersListView_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (PlayersListView.SelectedIndex < 0 || PlayersListView.SelectedIndex >= _players.Count)
        {
            PlayerDetailCard.Visibility = Visibility.Collapsed;
            return;
        }

        _selected = _players[PlayersListView.SelectedIndex];
        RenderPlayerDetail(_selected);
    }

    private void RenderPlayerDetail(PlayerDetailedStats p)
    {
        PlayerDetailCard.Visibility = Visibility.Visible;

        var gColor = GetGradeColor(p.Grade);
        DetailGradeText.Text = p.Grade;
        DetailGradeText.Foreground = new SolidColorBrush(gColor);
        DetailGradeBadge.BorderBrush = new SolidColorBrush(gColor);
        DetailGradeBadge.Background = new SolidColorBrush(ColorHelper.FromArgb(45, gColor.R, gColor.G, gColor.B));

        DetailPlayerName.Text = p.IsMvp ? $"★ {p.PlayerName}  (MVP)" : p.PlayerName;
        DetailPlayerMeta.Text = $"Rank #{p.Rank}  •  SteamID64: {p.SteamId}  •  {p.MatchesPlayed} match(es)  •  {p.MvpCount} MVP(s)  •  {p.FirstShots} first-shots";

        // 5-Pillar Score Breakdown
        var b = p.Breakdown;
        DetailScoreTotalText.Text = $"{b.TotalScore:0.0} / 100  ({b.Grade})";
        DetailScoreTotalText.Foreground = new SolidColorBrush(gColor);
        PillarCombatText.Text = $"Combat: {b.CombatPts:0.0} / 35";
        PillarCombatBar.Value = b.CombatPts;
        PillarOpeningText.Text = $"Opening: {b.OpeningPts:0.0} / 20";
        PillarOpeningBar.Value = b.OpeningPts;
        PillarCsText.Text = $"Counter-Strafe: {b.CounterStrafePts:0.0} / 20";
        PillarCsBar.Value = b.CounterStrafePts;
        PillarAimText.Text = $"Aim & Flick: {b.AimPts:0.0} / 15";
        PillarAimBar.Value = b.AimPts;
        PillarComposureText.Text = $"Composure: {b.ComposurePts:0.0} / 10";
        PillarComposureBar.Value = b.ComposurePts;

        DetailKd.Text = $"{p.KdRatio:0.00}";
        DetailKdSub.Text = $"{p.Kills}K / {p.Deaths}D • {p.HeadshotPct:0.0}% HS";

        DetailCs.Text = $"{p.CounterStrafePct:0.0}%";
        DetailCsSub.Text = $"Tilt Δ: {p.TiltCounterStrafeDelta:+0.0;-0.0;0.0}%";

        DetailFlick.Text = $"{p.OverflickPct:0.0}% Over";
        DetailFlickSub.Text = $"On: {p.OnTargetPct:0.0}% | Under: {p.UnderflickPct:0.0}%";

        DetailOpening.Text = $"{p.OpeningDuelWinPct:0.0}%";
        DetailOpeningSub.Text = $"{p.OpeningDuels} opening duels";

        DetailMicro.Text = $"{p.AvgMicroCorrectionDeg:0.00}°";
        DetailMicroSub.Text = $"Avg overshoot: {p.AvgOvershootDeg:+0.00;-0.00;0.00}°";

        var notes = new List<string>();
        if (p.CounterStrafePct < 65)
            notes.Add($"Fires while moving too often ({p.CounterStrafePct:0.0}% counter-strafed).");
        else if (p.CounterStrafePct >= 80)
            notes.Add($"Strong counter-strafe discipline ({p.CounterStrafePct:0.0}%).");

        if (p.AvgOvershootDeg > 0.6)
            notes.Add($"Tends to overflick (+{p.AvgOvershootDeg:0.00}° avg).");
        else if (p.AvgOvershootDeg < -0.6)
            notes.Add($"Tends to underflick ({p.AvgOvershootDeg:0.00}° avg).");

        if (p.TiltCounterStrafeDelta < -5)
            notes.Add($"Counter-strafe drops {Math.Abs(p.TiltCounterStrafeDelta):0.0}% on 3+ round loss streaks.");

        DetailHabitSummary.Text = notes.Count > 0
            ? "Player Habit Profile: " + string.Join(" ", notes)
            : "Player Habit Profile: Balanced mechanics with low tilt variance.";

        var weapons = AppServices.Repository.GetWeaponCounterStrafeBreakdown(p.SteamId);
        PlayerWeaponList.Items.Clear();
        foreach (var w in weapons)
        {
            var row = new Grid { Padding = new Thickness(8, 5, 8, 5) };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(150) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(95) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(135) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(125) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(135) });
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
            PlayerWeaponList.Items.Add(row);
        }
    }

    // ==================== HEAD-TO-HEAD COMPARISON ====================

    private void RefreshComparePanel()
    {
        _suppressUiEvents = true;
        var prevA = ComparePlayerACombo.SelectedIndex;
        var prevB = ComparePlayerBCombo.SelectedIndex;

        var names = _players.Select(p => $"{p.PlayerName} ({p.Score:0.0} {p.Grade})").ToList();
        ComparePlayerACombo.ItemsSource = names;
        ComparePlayerBCombo.ItemsSource = names;

        if (_players.Count > 0)
        {
            ComparePlayerACombo.SelectedIndex = (prevA >= 0 && prevA < _players.Count) ? prevA : 0;
            ComparePlayerBCombo.SelectedIndex = (prevB >= 0 && prevB < _players.Count)
                ? prevB
                : (_players.Count > 1 ? 1 : 0);
        }
        _suppressUiEvents = false;

        RenderHeadToHead();
    }

    private void ComparePlayers_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        RenderHeadToHead();
    }

    private void RenderHeadToHead()
    {
        int idxA = ComparePlayerACombo.SelectedIndex;
        int idxB = ComparePlayerBCombo.SelectedIndex;
        if (idxA < 0 || idxB < 0 || idxA >= _players.Count || idxB >= _players.Count)
        {
            CompareScoreAText.Text = "--";
            CompareScoreBText.Text = "--";
            CompareWinnerText.Text = "Need at least 2 players";
            ComparePillarsChart.Series = Array.Empty<ISeries>();
            CompareTableList.Items.Clear();
            return;
        }

        var a = _players[idxA];
        var b = _players[idxB];

        CompareScoreAText.Text = $"{a.Score:0.0} ({a.Grade})";
        CompareScoreBText.Text = $"{b.Score:0.0} ({b.Grade})";
        CompareColAHeader.Text = a.PlayerName;
        CompareColBHeader.Text = b.PlayerName;

        double diff = a.Score - b.Score;
        CompareWinnerText.Text = Math.Abs(diff) < 0.05
            ? "Even Matchup"
            : diff > 0
                ? $"{a.PlayerName} +{diff:0.1} pts"
                : $"{b.PlayerName} +{Math.Abs(diff):0.1} pts";

        // 5-Pillar Grouped Bar Chart
        ComparePillarsChart.Series = new ISeries[]
        {
            new ColumnSeries<double>
            {
                Name = a.PlayerName,
                Values = new[] { a.Breakdown.CombatPts, a.Breakdown.OpeningPts, a.Breakdown.CounterStrafePts, a.Breakdown.AimPts, a.Breakdown.ComposurePts },
                Fill = new SolidColorPaint(new SKColor(56, 189, 248, 230))
            },
            new ColumnSeries<double>
            {
                Name = b.PlayerName,
                Values = new[] { b.Breakdown.CombatPts, b.Breakdown.OpeningPts, b.Breakdown.CounterStrafePts, b.Breakdown.AimPts, b.Breakdown.ComposurePts },
                Fill = new SolidColorPaint(new SKColor(245, 158, 11, 230))
            }
        };
        ComparePillarsChart.XAxes = new[]
        {
            new Axis
            {
                Labels = new[] { "Combat (35)", "Opening (20)", "Counter-Strafe (20)", "Aim/Flick (15)", "Composure (10)" },
                LabelsPaint = new SolidColorPaint(SKColors.LightGray),
                TextSize = 12
            }
        };
        ComparePillarsChart.YAxes = new[]
        {
            new Axis { MinLimit = 0, MaxLimit = 36, LabelsPaint = new SolidColorPaint(SKColors.LightGray) }
        };

        // Stat-by-Stat Comparison Table
        CompareTableList.Items.Clear();
        var greenBrush = new SolidColorBrush(ColorHelper.FromArgb(255, 74, 222, 128));
        var mutedBrush = new SolidColorBrush(ColorHelper.FromArgb(255, 148, 163, 184));

        void AddCompareRow(string glossaryKey, string label, double valA, double valB, string fmtA, string fmtB, string deltaFmt, bool higherIsBetter = true)
        {
            bool aWins = higherIsBetter ? valA > valB : valA < valB;
            bool bWins = higherIsBetter ? valB > valA : valB < valA;

            var row = new Grid { Padding = new Thickness(10, 7, 10, 7) };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(220) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(130) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            var tip = StatGlossary.GetTooltip(glossaryKey);
            if (!string.IsNullOrEmpty(tip))
                ToolTipService.SetToolTip(row, tip);

            var lbl = new TextBlock { Text = label, FontWeight = Microsoft.UI.Text.FontWeights.SemiBold };
            var tbA = new TextBlock
            {
                Text = fmtA,
                HorizontalAlignment = HorizontalAlignment.Right,
                FontWeight = aWins ? Microsoft.UI.Text.FontWeights.Bold : Microsoft.UI.Text.FontWeights.Normal,
                Foreground = aWins ? greenBrush : mutedBrush
            };
            var tbDelta = new TextBlock
            {
                Text = deltaFmt,
                HorizontalAlignment = HorizontalAlignment.Center,
                FontSize = 12,
                Opacity = 0.85
            };
            var tbB = new TextBlock
            {
                Text = fmtB,
                HorizontalAlignment = HorizontalAlignment.Left,
                FontWeight = bWins ? Microsoft.UI.Text.FontWeights.Bold : Microsoft.UI.Text.FontWeights.Normal,
                Foreground = bWins ? greenBrush : mutedBrush
            };

            Grid.SetColumn(tbA, 1);
            Grid.SetColumn(tbDelta, 2);
            Grid.SetColumn(tbB, 3);
            row.Children.Add(lbl);
            row.Children.Add(tbA);
            row.Children.Add(tbDelta);
            row.Children.Add(tbB);

            CompareTableList.Items.Add(row);
        }

        AddCompareRow("score", "Overall Score (0–100)", a.Score, b.Score, $"{a.Score:0.0} ({a.Grade})", $"{b.Score:0.0} ({b.Grade})", $"{a.Score - b.Score:+0.0;-0.0;0.0}");
        AddCompareRow("mvp", "MVPs Earned", a.MvpCount, b.MvpCount, $"{a.MvpCount}", $"{b.MvpCount}", $"{a.MvpCount - b.MvpCount:+0;-0;0}");
        AddCompareRow("kd", "K / D Ratio", a.KdRatio, b.KdRatio, $"{a.KdRatio:0.00} ({a.Kills}/{a.Deaths})", $"{b.KdRatio:0.00} ({b.Kills}/{b.Deaths})", $"{a.KdRatio - b.KdRatio:+0.00;-0.00;0.00}");
        AddCompareRow("cs", "Counter-Strafe %", a.CounterStrafePct, b.CounterStrafePct, $"{a.CounterStrafePct:0.0}%", $"{b.CounterStrafePct:0.0}%", $"{a.CounterStrafePct - b.CounterStrafePct:+0.0;-0.0;0.0}%");
        AddCompareRow("hs", "Headshot %", a.HeadshotPct, b.HeadshotPct, $"{a.HeadshotPct:0.0}%", $"{b.HeadshotPct:0.0}%", $"{a.HeadshotPct - b.HeadshotPct:+0.0;-0.0;0.0}%");
        AddCompareRow("opening", "Opening Duel Win %", a.OpeningDuelWinPct, b.OpeningDuelWinPct, $"{a.OpeningDuelWinPct:0.0}% ({a.OpeningDuels})", $"{b.OpeningDuelWinPct:0.0}% ({b.OpeningDuels})", $"{a.OpeningDuelWinPct - b.OpeningDuelWinPct:+0.0;-0.0;0.0}%");
        AddCompareRow("overflick", "Overflick % (lower better)", a.OverflickPct, b.OverflickPct, $"{a.OverflickPct:0.0}%", $"{b.OverflickPct:0.0}%", $"{a.OverflickPct - b.OverflickPct:+0.0;-0.0;0.0}%", higherIsBetter: false);
        AddCompareRow("overshoot", "|Avg Overshoot| (lower better)", Math.Abs(a.AvgOvershootDeg), Math.Abs(b.AvgOvershootDeg), $"{a.AvgOvershootDeg:+0.00;-0.00;0.00}°", $"{b.AvgOvershootDeg:+0.00;-0.00;0.00}°", $"{Math.Abs(a.AvgOvershootDeg) - Math.Abs(b.AvgOvershootDeg):+0.00;-0.00;0.00}°", higherIsBetter: false);
        AddCompareRow("micro", "Micro-Correction (lower better)", a.AvgMicroCorrectionDeg, b.AvgMicroCorrectionDeg, $"{a.AvgMicroCorrectionDeg:0.00}°", $"{b.AvgMicroCorrectionDeg:0.00}°", $"{a.AvgMicroCorrectionDeg - b.AvgMicroCorrectionDeg:+0.00;-0.00;0.00}°", higherIsBetter: false);
        AddCompareRow("tilt", "Tilt CS Δ (higher better)", a.TiltCounterStrafeDelta, b.TiltCounterStrafeDelta, $"{a.TiltCounterStrafeDelta:+0.0;-0.0;0.0}%", $"{b.TiltCounterStrafeDelta:+0.0;-0.0;0.0}%", $"{a.TiltCounterStrafeDelta - b.TiltCounterStrafeDelta:+0.0;-0.0;0.0}%");
    }

    private static Windows.UI.Color GetGradeColor(string grade) => grade switch
    {
        "S+" or "S" => ColorHelper.FromArgb(255, 250, 204, 21),
        "A" => ColorHelper.FromArgb(255, 34, 197, 94),
        "B" => ColorHelper.FromArgb(255, 56, 189, 248),
        "C" => ColorHelper.FromArgb(255, 249, 115, 22),
        _ => ColorHelper.FromArgb(255, 239, 68, 68)
    };

    private void ApplyPlayerFilter_Click(object sender, RoutedEventArgs e)
    {
        if (_selected is null) return;
        AppServices.SetSelectedPlayer(_selected.SteamId, _selected.PlayerName);
    }

    private void ClearPlayerFilter_Click(object sender, RoutedEventArgs e)
    {
        AppServices.SetSelectedPlayer(null, null);
    }
}
