using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using cs2Analyzer.Models;
using cs2Analyzer.Parsing;
using cs2Analyzer.Services;
using Microsoft.UI;
using Microsoft.UI.Input;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using SkiaSharp;
using SkiaSharp.Views.Windows;
using Windows.ApplicationModel.DataTransfer;
using Windows.Media.Core;
using Windows.Media.Playback;
using Windows.System;
using Windows.UI.Core;

namespace cs2Analyzer.Views;

public sealed partial class ReplayPage : Page
{
    private enum DrawTool { Brush, Arrow, Line, Circle, Eraser }

    private sealed class TelestratorStroke
    {
        public DrawTool Tool { get; init; }
        public SKColor Color { get; init; }
        public float Width { get; init; }
        public bool IsDashed { get; init; }
        public List<SKPoint> Points { get; } = new();
    }

    private readonly DispatcherTimer _playbackTimer;
    private readonly DispatcherTimer _toastTimer;
    private readonly MediaPlayer _voicePlayer = new();
    private readonly HashSet<long> _playedVoiceIdsThisRound = new();
    private DateTime _lastFrameUtc = DateTime.UtcNow;
    private bool _isPlaying;
    private double _playbackSpeed = 1.0;
    private bool _suppressUiEvents;
    private bool _isTheaterMode;

    private List<MatchRecord> _matches = new();
    private MatchRecord? _currentMatch;
    private MapMetadata _currentMap = null!;
    private SKBitmap? _radarBitmap;
    private SKRect _radarBounds = new(0, 0, 1024, 1024);
    private string? _loadedBitmapKey;

    private List<int> _rounds = new();
    private int _currentRoundIndex = -1;
    private Dictionary<int, byte> _roundWinners = new();

    private ReplayRoundData? _currentRoundData;
    private List<MatchTimelineEvent> _roundEvents = new();
    private List<MatchTimelineEvent> _filteredEvents = new();
    private List<ReplayUtilityEvent> _roundUtilities = new();
    private List<ReplayBlindEvent> _roundBlinds = new();
    private List<MatchChatMessage> _roundChats = new();
    private List<MatchVoiceSegment> _roundVoices = new();
    private MatchTimelineEvent? _selectedEvent;
    private ulong? _followedPlayerSteamId;
    private double _currentTick;

    // Interactive Zoom & Pan state (Right-click drag ALWAYS pans; Scroll zooms toward cursor)
    private float _zoom = 1.0f;
    private float _panX;
    private float _panY;
    private bool _isPanning;
    private Windows.Foundation.Point _lastDragPt;
    private DateTime _lastRightClickUtc = DateTime.MinValue;
    private float _lastScale = 1f;
    private float _lastOffsetX;
    private float _lastOffsetY;
    private int _lastCanvasW = 1280;
    private int _lastCanvasH = 800;

    // Tactical Drawing / Telestrator state (Left-click ALWAYS draws; stored in 0..1024 radar coordinates)
    private DrawTool _activeTool = DrawTool.Brush;
    private SKColor _brushColor = new(56, 189, 248);
    private float _brushWidth = 4.5f;
    private readonly List<TelestratorStroke> _strokes = new();
    private readonly Stack<TelestratorStroke> _redoStack = new();
    private TelestratorStroke? _activeStroke;

    public ReplayPage()
    {
        InitializeComponent();

        _playbackTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(16) };
        _playbackTimer.Tick += PlaybackTimer_Tick;

        _toastTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3) };
        _toastTimer.Tick += (_, _) =>
        {
            _toastTimer.Stop();
            SnapshotToast.Visibility = Visibility.Collapsed;
        };

        Loaded += ReplayPage_Loaded;
        Unloaded += ReplayPage_Unloaded;
    }

    private void ReplayPage_Loaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged += OnDataChanged;

        _suppressUiEvents = true;
        SpeedCombo.ItemsSource = new[] { "0.25x", "0.5x", "1x", "2x", "4x" };
        SpeedCombo.SelectedIndex = 2;

        EventFilterCombo.ItemsSource = new[] { "All Events", "Kills Only", "Engagements", "Utility", "Bomb & Rounds" };
        EventFilterCombo.SelectedIndex = 0;
        _suppressUiEvents = false;

        LoadMatches();
    }

    private void ReplayPage_Unloaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged -= OnDataChanged;
        StopPlayback();
        _toastTimer.Stop();
        _voicePlayer.Pause();
        _radarBitmap?.Dispose();
        _radarBitmap = null;
    }

    private void OnDataChanged() => DispatcherQueue.TryEnqueue(LoadMatches);

    private void LayerCheck_Changed(object sender, RoutedEventArgs e) => ReplayCanvas?.Invalidate();

    // ==================== THEATER MODE & SHORTCUTS OVERLAY ====================

    private void TheaterModeBtn_Click(object sender, RoutedEventArgs e)
    {
        _isTheaterMode = !_isTheaterMode;
        RightPanelCol.Width = _isTheaterMode ? new GridLength(0) : new GridLength(385);
        RightPanelGrid.Visibility = _isTheaterMode ? Visibility.Collapsed : Visibility.Visible;
        var accent = Application.Current.Resources["AccentButtonStyle"] as Style;
        TheaterModeBtn.Style = _isTheaterMode ? accent : null;
        ReplayCanvas.Invalidate();
    }

    private void ShortcutsHelpBtn_Click(object sender, RoutedEventArgs e)
    {
        ShortcutsOverlay.Visibility = ShortcutsOverlay.Visibility == Visibility.Visible
            ? Visibility.Collapsed
            : Visibility.Visible;
    }

    private void ClearFollowBtn_Click(object sender, RoutedEventArgs e)
    {
        _followedPlayerSteamId = null;
        FollowBanner.Visibility = Visibility.Collapsed;
        ReplayCanvas.Invalidate();
    }

    // ==================== TELESTRATOR DRAWING CONTROLS ====================

    private void SetDrawTool(DrawTool tool)
    {
        _activeTool = tool;
        var accent = Application.Current.Resources["AccentButtonStyle"] as Style;
        ToolBrushBtn.Style = _activeTool == DrawTool.Brush ? accent : null;
        ToolArrowBtn.Style = _activeTool == DrawTool.Arrow ? accent : null;
        ToolLineBtn.Style = _activeTool == DrawTool.Line ? accent : null;
        ToolCircleBtn.Style = _activeTool == DrawTool.Circle ? accent : null;
        ToolEraserBtn.Style = _activeTool == DrawTool.Eraser ? accent : null;
    }

    private void DrawToolBtn_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button btn || btn.Tag is not string tag) return;
        SetDrawTool(tag switch
        {
            "arrow" => DrawTool.Arrow,
            "line" => DrawTool.Line,
            "circle" => DrawTool.Circle,
            "eraser" => DrawTool.Eraser,
            _ => DrawTool.Brush
        });
    }

    private void BrushColorBtn_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button btn || btn.Tag is not string hex) return;
        if (SKColor.TryParse(hex, out var col))
            _brushColor = col;

        if (btn.Parent is StackPanel sp)
        {
            foreach (var child in sp.Children)
            {
                if (child is Button b && b.Tag is string t && t.StartsWith('#'))
                {
                    b.BorderBrush = new SolidColorBrush(ReferenceEquals(b, btn) ? Colors.White : Colors.Transparent);
                }
            }
        }
    }

    private void BrushSizeBtn_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button btn || btn.Tag is not string tag) return;
        if (float.TryParse(tag, System.Globalization.CultureInfo.InvariantCulture, out float w))
            _brushWidth = w;

        var accent = Application.Current.Resources["AccentButtonStyle"] as Style;
        SizeSmallBtn.Style = ReferenceEquals(btn, SizeSmallBtn) ? accent : null;
        SizeMedBtn.Style = ReferenceEquals(btn, SizeMedBtn) ? accent : null;
        SizeLargeBtn.Style = ReferenceEquals(btn, SizeLargeBtn) ? accent : null;
    }

    private void UndoDrawBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_strokes.Count > 0)
        {
            var last = _strokes[^1];
            _strokes.RemoveAt(_strokes.Count - 1);
            _redoStack.Push(last);
            ReplayCanvas.Invalidate();
        }
    }

    private void RedoDrawBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_redoStack.Count > 0)
        {
            _strokes.Add(_redoStack.Pop());
            ReplayCanvas.Invalidate();
        }
    }

    private void ClearDrawBtn_Click(object sender, RoutedEventArgs e)
    {
        _strokes.Clear();
        _redoStack.Clear();
        _activeStroke = null;
        ReplayCanvas.Invalidate();
    }

    private void SnapshotBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_currentMatch is null || _currentRoundData is null) return;

        try
        {
            int w = Math.Max(1024, _lastCanvasW);
            int h = Math.Max(720, _lastCanvasH);
            using var bmp = new SKBitmap(w, h);
            using var canvas = new SKCanvas(bmp);
            RenderReplayFrame(canvas, w, h);

            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "cs2Analyzer");
            Directory.CreateDirectory(folder);
            string file = Path.Combine(folder, $"{_currentMatch.MapName}_R{_currentRoundData.Round}_{DateTime.Now:yyyyMMdd_HHmmss}.png");
            using var img = SKImage.FromBitmap(bmp);
            using var data = img.Encode(SKEncodedImageFormat.Png, 100);
            using var fs = File.OpenWrite(file);
            data.SaveTo(fs);

            SnapshotToastText.Text = $"📷 Saved snapshot: {Path.GetFileName(file)}";
            SnapshotToast.Visibility = Visibility.Visible;
            _toastTimer.Stop();
            _toastTimer.Start();
        }
        catch (Exception ex)
        {
            SnapshotToastText.Text = $"Snapshot failed: {ex.Message}";
            SnapshotToast.Visibility = Visibility.Visible;
            _toastTimer.Stop();
            _toastTimer.Start();
        }
    }

    // ==================== RIGHT PANEL TABS (EVENTS / CHAT / VOICE) ====================

    private void RightTabBtn_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button btn || btn.Tag is not string tag) return;
        var accent = Application.Current.Resources["AccentButtonStyle"] as Style;
        TabEventsBtn.Style = tag == "events" ? accent : null;
        TabChatBtn.Style = tag == "chat" ? accent : null;
        TabVoiceBtn.Style = tag == "voice" ? accent : null;

        EventLogListView.Visibility = tag == "events" ? Visibility.Visible : Visibility.Collapsed;
        EventFilterCombo.Visibility = tag == "events" ? Visibility.Visible : Visibility.Collapsed;
        ChatLogListView.Visibility = tag == "chat" ? Visibility.Visible : Visibility.Collapsed;
        VoicePanel.Visibility = tag == "voice" ? Visibility.Visible : Visibility.Collapsed;
    }

    private void LowerFloorCheck_Changed(object sender, RoutedEventArgs e)
    {
        if (_currentMatch is null) return;
        bool lower = _currentMap.LowerZThreshold.HasValue && LowerFloorCheck.IsChecked == true;
        var key = $"{_currentMatch.MapName}|{lower}|{AppServices.GetCustomRadarFolder() ?? ""}";
        if (key != _loadedBitmapKey)
        {
            _radarBitmap?.Dispose();
            _radarBitmap = AppServices.Maps.LoadRadarBitmap(_currentMatch.MapName, AppServices.GetCustomRadarFolder(), lower);
            _radarBounds = MapRegistryService.ComputeRadarContentBounds(_radarBitmap);
            _loadedBitmapKey = key;
        }
        ReplayCanvas?.Invalidate();
    }

    private void LoadMatches()
    {
        StopPlayback();
        _suppressUiEvents = true;

        var pendingId = AppServices.ConsumePendingMatchId();
        var prevMatchId = pendingId ?? _currentMatch?.Id;
        _matches = AppServices.Repository.GetMatches(100);
        MatchCombo.ItemsSource = _matches.Select(m => m.DropdownLabel).ToList();

        if (_matches.Count == 0)
        {
            _currentMatch = null;
            _currentRoundData = null;
            _roundEvents.Clear();
            _filteredEvents.Clear();
            _roundUtilities.Clear();
            _roundBlinds.Clear();
            _roundChats.Clear();
            _roundVoices.Clear();
            EventLogListView.Items.Clear();
            ChatLogListView.Items.Clear();
            VoiceLogListView.Items.Clear();
            RoundStripPanel.Children.Clear();
            _rounds.Clear();
            _currentRoundIndex = -1;
            DetailTitleText.Text = "No matches available yet";
            DetailMetricsText.Text = "Click 'Load Sample Data' or 'Import .dem' in the top bar to watch live 2D playback.";
            _suppressUiEvents = false;
            ReplayCanvas.Invalidate();
            return;
        }

        int idx = prevMatchId.HasValue ? _matches.FindIndex(m => m.Id == prevMatchId.Value) : 0;
        if (idx < 0) idx = 0;
        MatchCombo.SelectedIndex = idx;
        _suppressUiEvents = false;

        SelectMatch(_matches[idx]);
    }

    private void SelectMatch(MatchRecord match)
    {
        StopPlayback();
        _currentMatch = match;
        _currentMap = AppServices.Maps.GetMap(match.MapName);
        LowerFloorCheck.Visibility = _currentMap.LowerZThreshold.HasValue ? Visibility.Visible : Visibility.Collapsed;
        bool lower = _currentMap.LowerZThreshold.HasValue && LowerFloorCheck.IsChecked == true;

        var key = $"{match.MapName}|{lower}|{AppServices.GetCustomRadarFolder() ?? ""}";
        if (key != _loadedBitmapKey)
        {
            _radarBitmap?.Dispose();
            _radarBitmap = AppServices.Maps.LoadRadarBitmap(match.MapName, AppServices.GetCustomRadarFolder(), lower);
            _radarBounds = MapRegistryService.ComputeRadarContentBounds(_radarBitmap);
            _loadedBitmapKey = key;
        }

        _rounds = AppServices.Repository.GetReplayRoundNumbers(match.Id);
        _roundWinners = AppServices.Repository.GetRoundWinners(match.Id);
        var pendingRound = AppServices.ConsumePendingRound();
        int roundIdx = 0;
        if (pendingRound.HasValue)
        {
            int found = _rounds.IndexOf(pendingRound.Value);
            if (found >= 0) roundIdx = found;
        }

        _currentRoundIndex = _rounds.Count > 0 ? roundIdx : -1;
        RebuildRoundStrip();

        if (_rounds.Count > 0)
        {
            LoadRound(_rounds[roundIdx]);
        }
        else
        {
            _currentRoundData = null;
            _roundEvents.Clear();
            _roundUtilities.Clear();
            _roundBlinds.Clear();
            _roundChats.Clear();
            _roundVoices.Clear();
            RebuildEventLog();
            RebuildChatAndVoiceLogs();
            DetailTitleText.Text = "No replay frames stored for this match";
            DetailMetricsText.Text = "Click 'Load Sample Data' again or re-import the .dem file to generate 2D replay frames.";
            ReplayCanvas.Invalidate();
        }
    }

    private void RebuildRoundStrip()
    {
        RoundStripPanel.Children.Clear();
        for (int i = 0; i < _rounds.Count; i++)
        {
            int r = _rounds[i];
            if (r == 13 && i > 0)
            {
                RoundStripPanel.Children.Add(new Border
                {
                    Width = 2,
                    Height = 20,
                    Margin = new Thickness(3, 0, 3, 0),
                    Background = new SolidColorBrush(ColorHelper.FromArgb(120, 148, 163, 184)),
                    CornerRadius = new CornerRadius(1)
                });
            }

            byte winner = _roundWinners.GetValueOrDefault(r, (byte)0);
            bool isSelected = i == _currentRoundIndex;
            var bgColor = winner switch
            {
                3 => isSelected ? ColorHelper.FromArgb(230, 14, 165, 233) : ColorHelper.FromArgb(55, 56, 189, 248),
                2 => isSelected ? ColorHelper.FromArgb(230, 245, 158, 11) : ColorHelper.FromArgb(55, 245, 158, 11),
                _ => isSelected ? ColorHelper.FromArgb(220, 100, 116, 139) : ColorHelper.FromArgb(40, 148, 163, 184)
            };
            var borderColor = isSelected
                ? Colors.White
                : winner == 3
                    ? ColorHelper.FromArgb(140, 56, 189, 248)
                    : winner == 2
                        ? ColorHelper.FromArgb(140, 245, 158, 11)
                        : ColorHelper.FromArgb(80, 148, 163, 184);

            int capturedIdx = i;
            var btn = new Button
            {
                Content = r.ToString(),
                MinWidth = 30,
                Height = 28,
                Padding = new Thickness(6, 0, 6, 0),
                FontSize = 11.5,
                FontWeight = isSelected ? Microsoft.UI.Text.FontWeights.Bold : Microsoft.UI.Text.FontWeights.SemiBold,
                Background = new SolidColorBrush(bgColor),
                BorderBrush = new SolidColorBrush(borderColor),
                BorderThickness = new Thickness(isSelected ? 2 : 1),
                Foreground = new SolidColorBrush(isSelected && winner == 2 ? ColorHelper.FromArgb(255, 15, 23, 42) : Colors.White),
                CornerRadius = new CornerRadius(5)
            };
            ToolTipService.SetToolTip(btn, winner == 3 ? $"Round {r} (CT Win)" : winner == 2 ? $"Round {r} (T Win)" : $"Round {r}");
            btn.Click += (_, _) => SelectRoundByIndex(capturedIdx);
            RoundStripPanel.Children.Add(btn);
        }
    }

    private void SelectRoundByIndex(int idx, bool autoPlay = false)
    {
        if (idx < 0 || idx >= _rounds.Count) return;
        _currentRoundIndex = idx;
        RebuildRoundStrip();
        LoadRound(_rounds[idx]);
        if (autoPlay)
        {
            _isPlaying = true;
            _lastFrameUtc = DateTime.UtcNow;
            PlayPauseBtn.Content = "⏸ Pause";
            _playbackTimer.Start();
        }
    }

    private void LoadRound(int round)
    {
        if (_currentMatch is null) return;
        StopPlayback();
        _voicePlayer.Pause();
        _playedVoiceIdsThisRound.Clear();
        _strokes.Clear();
        _redoStack.Clear();
        _activeStroke = null;

        _currentRoundData = AppServices.Repository.GetReplayRound(_currentMatch.Id, round);
        _roundEvents = AppServices.Repository.GetMatchEvents(_currentMatch.Id, round);
        _roundUtilities = AppServices.Repository.GetReplayUtilities(_currentMatch.Id, round);
        _roundBlinds = AppServices.Repository.GetReplayBlinds(_currentMatch.Id, round);
        _roundChats = AppServices.Repository.GetMatchChatMessages(_currentMatch.Id, round);
        _roundVoices = AppServices.Repository.GetMatchVoiceSegments(_currentMatch.Id, round);
        _selectedEvent = null;

        _suppressUiEvents = true;
        if (_currentRoundData is not null)
        {
            TimelineSlider.Minimum = _currentRoundData.StartTick;
            TimelineSlider.Maximum = Math.Max(_currentRoundData.StartTick + 1, _currentRoundData.EndTick);
            _currentTick = SkipFreezeCheck.IsChecked == true
                ? FindFirstMovementTick(_currentRoundData)
                : _currentRoundData.StartTick;
            TimelineSlider.Value = _currentTick;
        }
        _suppressUiEvents = false;

        UpdateClockText();
        RebuildEventLog();
        RebuildChatAndVoiceLogs();
        TimelineMarkersCanvas?.Invalidate();
        ReplayCanvas.Invalidate();
    }

    private void RebuildChatAndVoiceLogs()
    {
        int startTick = _currentRoundData?.StartTick ?? 0;

        // Chat tab
        ChatLogListView.Items.Clear();
        TabChatBtn.Content = _roundChats.Count > 0 ? $"Chat ({_roundChats.Count})" : "Chat";
        if (_roundChats.Count == 0)
        {
            ChatLogListView.Items.Add(new TextBlock { Text = "No text chat messages in this round.", Opacity = 0.65, Margin = new Thickness(4) });
        }
        else
        {
            foreach (var c in _roundChats)
            {
                double sec = Math.Max(0, (c.Tick - startTick) / 64.0);
                var row = new Grid { Padding = new Thickness(2, 5, 2, 5), ColumnSpacing = 8 };
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(44) });
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

                var timeTb = new TextBlock
                {
                    Text = $"{(int)(sec / 60)}:{sec % 60:00}",
                    FontFamily = new FontFamily("Consolas"),
                    FontSize = 11.5,
                    Opacity = 0.7,
                    VerticalAlignment = VerticalAlignment.Top
                };

                var sideCol = c.Side == 3
                    ? ColorHelper.FromArgb(255, 56, 189, 248)
                    : c.Side == 2
                        ? ColorHelper.FromArgb(255, 245, 158, 11)
                        : ColorHelper.FromArgb(255, 203, 213, 225);

                var msgStack = new StackPanel { Spacing = 1 };
                msgStack.Children.Add(new TextBlock
                {
                    Text = $"{(c.IsTeamChat ? "[TEAM] " : "[ALL] ")}{c.SenderName}",
                    FontSize = 11.5,
                    FontWeight = Microsoft.UI.Text.FontWeights.SemiBold,
                    Foreground = new SolidColorBrush(sideCol)
                });
                msgStack.Children.Add(new TextBlock
                {
                    Text = c.Message,
                    FontSize = 12.5,
                    TextWrapping = TextWrapping.Wrap
                });

                Grid.SetColumn(msgStack, 1);
                row.Children.Add(timeTb);
                row.Children.Add(msgStack);
                ChatLogListView.Items.Add(row);
            }
        }

        // Voice tab
        VoiceLogListView.Items.Clear();
        TabVoiceBtn.Content = _roundVoices.Count > 0 ? $"Voice ({_roundVoices.Count})" : "Voice";
        bool hasAudioFiles = _roundVoices.Any(v => !string.IsNullOrEmpty(v.AudioFilePath) && File.Exists(v.AudioFilePath));
        VoiceInfoText.Text = _roundVoices.Count == 0
            ? "No embedded voice packets in this round (Valve Premier demos don't record voice; Faceit & community demos do)."
            : hasAudioFiles
                ? $"Found {_roundVoices.Count} voice clip(s) with decoded audio. Click any clip to jump & play."
                : $"Found {_roundVoices.Count} speaking segment(s). Click any item to jump to that callout.";

        foreach (var v in _roundVoices)
        {
            double sec = Math.Max(0, (v.StartTick - startTick) / 64.0);
            bool hasWav = !string.IsNullOrEmpty(v.AudioFilePath) && File.Exists(v.AudioFilePath);

            var row = new Grid { Padding = new Thickness(2, 5, 2, 5), ColumnSpacing = 8 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(44) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var timeTb = new TextBlock
            {
                Text = $"{(int)(sec / 60)}:{sec % 60:00}",
                FontFamily = new FontFamily("Consolas"),
                FontSize = 11.5,
                Opacity = 0.7,
                VerticalAlignment = VerticalAlignment.Center
            };

            var sideCol = v.Side == 3 ? ColorHelper.FromArgb(255, 56, 189, 248) : ColorHelper.FromArgb(255, 245, 158, 11);
            var speakerTb = new TextBlock
            {
                Text = $"🔊 {v.SpeakerName} ({v.DurationSec:0.0}s)",
                FontSize = 12.5,
                FontWeight = Microsoft.UI.Text.FontWeights.SemiBold,
                Foreground = new SolidColorBrush(sideCol),
                VerticalAlignment = VerticalAlignment.Center
            };

            var playTag = new TextBlock
            {
                Text = hasWav ? "▶ Audio" : "● Comms",
                FontSize = 11.5,
                Foreground = new SolidColorBrush(hasWav ? ColorHelper.FromArgb(255, 34, 197, 94) : ColorHelper.FromArgb(255, 148, 163, 184)),
                VerticalAlignment = VerticalAlignment.Center
            };

            Grid.SetColumn(speakerTb, 1);
            Grid.SetColumn(playTag, 2);
            row.Children.Add(timeTb);
            row.Children.Add(speakerTb);
            row.Children.Add(playTag);
            VoiceLogListView.Items.Add(row);
        }
    }

    private void ChatLogListView_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        int idx = ChatLogListView.SelectedIndex;
        if (idx < 0 || idx >= _roundChats.Count) return;

        var chat = _roundChats[idx];
        StopPlayback();
        _currentTick = chat.Tick;
        _suppressUiEvents = true;
        TimelineSlider.Value = Math.Clamp(_currentTick, TimelineSlider.Minimum, TimelineSlider.Maximum);
        _suppressUiEvents = false;
        UpdateClockText();

        DetailBadgeText.Text = chat.IsTeamChat ? "TEAM CHAT" : "ALL CHAT";
        DetailTitleText.Text = $"{chat.SenderName}: \"{chat.Message}\"";
        DetailMetricsText.Text = $"Round {chat.Round} • Tick {chat.Tick}";
        ReplayCanvas.Invalidate();
    }

    private void VoiceLogListView_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        int idx = VoiceLogListView.SelectedIndex;
        if (idx < 0 || idx >= _roundVoices.Count) return;

        var v = _roundVoices[idx];
        StopPlayback();
        _currentTick = v.StartTick;
        _followedPlayerSteamId = v.SpeakerSteamId;
        _suppressUiEvents = true;
        TimelineSlider.Value = Math.Clamp(_currentTick, TimelineSlider.Minimum, TimelineSlider.Maximum);
        _suppressUiEvents = false;
        UpdateClockText();

        DetailBadgeText.Text = "VOICE COMMS";
        DetailTitleText.Text = $"🔊 {v.SpeakerName} spoke for {v.DurationSec:0.1}s";
        DetailMetricsText.Text = !string.IsNullOrEmpty(v.AudioFilePath) && File.Exists(v.AudioFilePath)
            ? $"Round {v.Round} • Tick {v.StartTick}–{v.EndTick}\nPlaying decoded WAV clip."
            : $"Round {v.Round} • Tick {v.StartTick}–{v.EndTick}\n(Visual speaking indicator — no WAV audio clip on disk.)";

        PlayVoiceClip(v);
        ReplayCanvas.Invalidate();
    }

    private void PlayVoiceClip(MatchVoiceSegment seg)
    {
        if (VoiceAudioToggle.IsChecked != true) return;
        if (string.IsNullOrEmpty(seg.AudioFilePath) || !File.Exists(seg.AudioFilePath)) return;

        try
        {
            _voicePlayer.Source = MediaSource.CreateFromUri(new Uri(seg.AudioFilePath));
            _voicePlayer.Play();
        }
        catch
        {
            // Ignore audio device errors safely
        }
    }

    // ==================== KEYBOARD SHORTCUTS (PreviewKeyDown) & DEDICATED MOUSE CONTROLS ====================

    private static bool IsKeyDown(VirtualKey key) =>
        (InputKeyboardSource.GetKeyStateForCurrentThread(key) & CoreVirtualKeyStates.Down) == CoreVirtualKeyStates.Down;

    private void ReplayPage_PreviewKeyDown(object sender, KeyRoutedEventArgs e)
    {
        // Only yield to text input boxes if any exist
        if (FocusManager.GetFocusedElement(XamlRoot) is TextBox)
            return;

        bool shift = IsKeyDown(VirtualKey.Shift);
        bool ctrl = IsKeyDown(VirtualKey.Control);

        switch (e.Key)
        {
            case VirtualKey.Space:
                PlayPauseBtn_Click(this, new RoutedEventArgs());
                e.Handled = true;
                break;

            case VirtualKey.Left:
            case VirtualKey.J:
                SeekByTicks(shift ? -640 : -192); // -10s or -3s
                e.Handled = true;
                break;

            case VirtualKey.Right:
            case VirtualKey.L:
                SeekByTicks(shift ? 640 : 192); // +10s or +3s
                e.Handled = true;
                break;

            case (VirtualKey)188: // ',' step -1 replay frame
                SeekByTicks(-16);
                e.Handled = true;
                break;

            case (VirtualKey)190: // '.' step +1 replay frame
                SeekByTicks(16);
                e.Handled = true;
                break;

            case (VirtualKey)219: // '['
            case VirtualKey.P:
            case VirtualKey.PageUp:
                PrevRoundBtn_Click(this, new RoutedEventArgs());
                e.Handled = true;
                break;

            case (VirtualKey)221: // ']'
            case VirtualKey.N:
            case VirtualKey.PageDown:
                NextRoundBtn_Click(this, new RoutedEventArgs());
                e.Handled = true;
                break;

            case VirtualKey.K:
                JumpToKill(forward: !shift);
                e.Handled = true;
                break;

            case VirtualKey.Home:
                if (_currentRoundData is not null)
                {
                    double start = SkipFreezeCheck.IsChecked == true ? FindFirstMovementTick(_currentRoundData) : _currentRoundData.StartTick;
                    SeekToTick(start);
                }
                e.Handled = true;
                break;

            case VirtualKey.End:
                if (_currentRoundData is not null)
                    SeekToTick(_currentRoundData.EndTick);
                e.Handled = true;
                break;

            case (VirtualKey)189: // '-'
            case VirtualKey.Subtract:
                if (SpeedCombo.SelectedIndex > 0) SpeedCombo.SelectedIndex--;
                e.Handled = true;
                break;

            case (VirtualKey)187: // '=' / '+'
            case VirtualKey.Add:
                if (SpeedCombo.SelectedIndex < 4) SpeedCombo.SelectedIndex++;
                e.Handled = true;
                break;

            case VirtualKey.Number1:
                SetDrawTool(DrawTool.Brush);
                e.Handled = true;
                break;
            case VirtualKey.Number2:
                SetDrawTool(DrawTool.Arrow);
                e.Handled = true;
                break;
            case VirtualKey.Number3:
                SetDrawTool(DrawTool.Line);
                e.Handled = true;
                break;
            case VirtualKey.Number4:
                SetDrawTool(DrawTool.Circle);
                e.Handled = true;
                break;
            case VirtualKey.Number5:
                SetDrawTool(DrawTool.Eraser);
                e.Handled = true;
                break;

            case VirtualKey.Z:
                UndoDrawBtn_Click(this, new RoutedEventArgs());
                e.Handled = true;
                break;

            case VirtualKey.Y:
                RedoDrawBtn_Click(this, new RoutedEventArgs());
                e.Handled = true;
                break;

            case VirtualKey.X:
            case VirtualKey.Delete:
                ClearDrawBtn_Click(this, new RoutedEventArgs());
                e.Handled = true;
                break;

            case VirtualKey.R:
            case VirtualKey.Number0:
                if (!ctrl)
                {
                    ResetZoomBtn_Click(this, new RoutedEventArgs());
                    e.Handled = true;
                }
                break;

            case VirtualKey.M:
                VoiceAudioToggle.IsChecked = VoiceAudioToggle.IsChecked != true;
                if (VoiceAudioToggle.IsChecked != true) _voicePlayer.Pause();
                e.Handled = true;
                break;

            case VirtualKey.H:
                TheaterModeBtn_Click(this, new RoutedEventArgs());
                e.Handled = true;
                break;

            case (VirtualKey)191: // '/' or '?'
                ShortcutsHelpBtn_Click(this, new RoutedEventArgs());
                e.Handled = true;
                break;

            case VirtualKey.Escape:
                if (ShortcutsOverlay.Visibility == Visibility.Visible)
                {
                    ShortcutsOverlay.Visibility = Visibility.Collapsed;
                    e.Handled = true;
                }
                else if (_followedPlayerSteamId.HasValue)
                {
                    ClearFollowBtn_Click(this, new RoutedEventArgs());
                    e.Handled = true;
                }
                break;
        }
    }

    private void SeekToTick(double targetTick)
    {
        if (_currentRoundData is null) return;
        _currentTick = Math.Clamp(targetTick, _currentRoundData.StartTick, _currentRoundData.EndTick);
        _playedVoiceIdsThisRound.Clear();
        _suppressUiEvents = true;
        TimelineSlider.Value = _currentTick;
        _suppressUiEvents = false;
        UpdateClockText();
        ReplayCanvas.Invalidate();
    }

    private void SeekByTicks(int delta) => SeekToTick(_currentTick + delta);

    private void SeekBackBtn_Click(object sender, RoutedEventArgs e) => SeekByTicks(-192);
    private void SeekFwdBtn_Click(object sender, RoutedEventArgs e) => SeekByTicks(192);
    private void NextKillBtn_Click(object sender, RoutedEventArgs e) => JumpToKill(forward: true);

    private void JumpToKill(bool forward)
    {
        if (_currentRoundData is null) return;
        var kills = _roundEvents
            .Where(ev => ev.EventType == MatchEventType.Kill)
            .OrderBy(ev => ev.Tick)
            .ToList();
        if (kills.Count == 0) return;

        MatchTimelineEvent? target = forward
            ? kills.FirstOrDefault(k => k.Tick > _currentTick + 32)
            : kills.LastOrDefault(k => k.Tick < _currentTick - 64);

        if (target is null)
            target = forward ? kills[0] : kills[^1];

        _selectedEvent = target;
        // Jump 1.5 seconds before the kill so you see the setup & peek!
        SeekToTick(Math.Max(_currentRoundData.StartTick, target.Tick - 96));
        ShowEventDetails(target);
    }

    private void ResetZoomBtn_Click(object sender, RoutedEventArgs e)
    {
        _zoom = 1.0f;
        _panX = 0f;
        _panY = 0f;
        _followedPlayerSteamId = null;
        FollowBanner.Visibility = Visibility.Collapsed;
        ResetZoomBtn.Content = "1.0x";
        ReplayCanvas.Invalidate();
    }

    private void ReplayCanvas_PointerWheelChanged(object sender, PointerRoutedEventArgs e)
    {
        var cp = e.GetCurrentPoint(ReplayCanvas);
        var delta = cp.Properties.MouseWheelDelta;
        float dpi = (float)(ReplayCanvas.XamlRoot?.RasterizationScale ?? 1.0);
        float mouseX = (float)cp.Position.X * dpi;
        float mouseY = (float)cp.Position.Y * dpi;

        // Keep radar point under cursor stationary while zooming
        var radarBefore = ScreenToRadar(cp.Position);
        float factor = delta > 0 ? 1.18f : 0.85f;
        float newZoom = Math.Clamp(_zoom * factor, 1.0f, 4.0f);

        if (newZoom <= 1.02f)
        {
            _zoom = 1.0f;
            _panX = 0f;
            _panY = 0f;
        }
        else
        {
            float baseScale = _lastScale / Math.Max(_zoom, 0.001f);
            float newScale = baseScale * newZoom;
            float newCenterOffX = (_lastCanvasW / 2f) - (_radarBounds.MidX * newScale);
            float newCenterOffY = (_lastCanvasH / 2f) - (_radarBounds.MidY * newScale);
            _panX = mouseX - (newCenterOffX + radarBefore.X * newScale);
            _panY = mouseY - (newCenterOffY + radarBefore.Y * newScale);
            _zoom = newZoom;
        }

        ResetZoomBtn.Content = $"{_zoom:0.0}x";
        ReplayCanvas.Invalidate();
    }

    private SKPoint ScreenToRadar(Windows.Foundation.Point pt)
    {
        float dpi = (float)(ReplayCanvas.XamlRoot?.RasterizationScale ?? 1.0);
        float cx = (float)pt.X * dpi;
        float cy = (float)pt.Y * dpi;
        float rx = (cx - _lastOffsetX) / Math.Max(_lastScale, 0.001f);
        float ry = (cy - _lastOffsetY) / Math.Max(_lastScale, 0.001f);
        return new SKPoint(rx, ry);
    }

    private void ReplayCanvas_PointerPressed(object sender, PointerRoutedEventArgs e)
    {
        var cp = e.GetCurrentPoint(ReplayCanvas);
        var props = cp.Properties;
        var pt = cp.Position;
        var radarPt = ScreenToRadar(pt);

        // Right-click or Middle-click: ALWAYS Pan (and Double-Right-Click resets zoom/pan)
        if (props.IsRightButtonPressed || props.IsMiddleButtonPressed)
        {
            if (props.IsRightButtonPressed)
            {
                var now = DateTime.UtcNow;
                if ((now - _lastRightClickUtc).TotalMilliseconds <= 320)
                {
                    _lastRightClickUtc = DateTime.MinValue;
                    ResetZoomBtn_Click(this, new RoutedEventArgs());
                    return;
                }
                _lastRightClickUtc = now;
            }

            _isPanning = true;
            _lastDragPt = pt;
            _followedPlayerSteamId = null;
            FollowBanner.Visibility = Visibility.Collapsed;
            ReplayCanvas.CapturePointer(e.Pointer);
            return;
        }

        // Left-click: Ctrl+Click inspects/follows player; otherwise ALWAYS Draws/Erases!
        if (!props.IsLeftButtonPressed)
            return;

        if (IsKeyDown(VirtualKey.Control))
        {
            var players = GetInterpolatedPlayers(_currentTick);
            ReplayPlayerState? hit = null;
            float bestDistSq = 28f * 28f;
            foreach (var p in players)
            {
                if (!p.IsAlive) continue;
                var (px, py) = _currentMap.WorldToRadar(p.PosX, p.PosY, 1024f);
                float d2 = (px - radarPt.X) * (px - radarPt.X) + (py - radarPt.Y) * (py - radarPt.Y);
                if (d2 < bestDistSq)
                {
                    bestDistSq = d2;
                    hit = p;
                }
            }

            if (hit is ReplayPlayerState hp)
            {
                _followedPlayerSteamId = hp.SteamId;
                if (_zoom < 1.5f)
                {
                    _zoom = 1.8f;
                    ResetZoomBtn.Content = $"{_zoom:0.0}x";
                }
                FollowBannerText.Text = $"Following: {hp.Name}";
                FollowBanner.Visibility = Visibility.Visible;
                DetailBadgeText.Text = hp.Side == 3 ? "CT PLAYER" : "T PLAYER";
                DetailTitleText.Text = $"{hp.Name}  •  {hp.Health} HP";
                DetailMetricsText.Text = $"Weapon: {WeaponMetadata.GetDisplayName(hp.ActiveWeapon)} | Util: {(UtilityFlags)hp.UtilityMask}\nPosition: ({hp.PosX:0}, {hp.PosY:0}) | Yaw: {hp.Yaw:0}°";
                ReplayCanvas.Invalidate();
            }
            return;
        }

        if (_activeTool == DrawTool.Eraser)
        {
            EraseNearestStroke(radarPt);
            ReplayCanvas.Invalidate();
            return;
        }

        _redoStack.Clear();
        _activeStroke = new TelestratorStroke
        {
            Tool = _activeTool,
            Color = _brushColor,
            Width = _brushWidth,
            IsDashed = BrushDashedToggle.IsChecked == true
        };
        _activeStroke.Points.Add(radarPt);
        _activeStroke.Points.Add(radarPt);
        _strokes.Add(_activeStroke);
        ReplayCanvas.CapturePointer(e.Pointer);
        ReplayCanvas.Invalidate();
    }

    private void ReplayCanvas_PointerMoved(object sender, PointerRoutedEventArgs e)
    {
        var pt = e.GetCurrentPoint(ReplayCanvas).Position;

        if (_isPanning)
        {
            float dpi = (float)(ReplayCanvas.XamlRoot?.RasterizationScale ?? 1.0);
            _panX += (float)(pt.X - _lastDragPt.X) * dpi;
            _panY += (float)(pt.Y - _lastDragPt.Y) * dpi;
            _lastDragPt = pt;
            ReplayCanvas.Invalidate();
            return;
        }

        if (_activeStroke is not null)
        {
            var radarPt = ScreenToRadar(pt);
            if (_activeStroke.Tool == DrawTool.Brush)
            {
                var last = _activeStroke.Points[^1];
                float dx = radarPt.X - last.X;
                float dy = radarPt.Y - last.Y;
                if (dx * dx + dy * dy >= 9f)
                    _activeStroke.Points.Add(radarPt);
            }
            else
            {
                _activeStroke.Points[^1] = radarPt;
            }
            ReplayCanvas.Invalidate();
        }
    }

    private void ReplayCanvas_PointerReleased(object sender, PointerRoutedEventArgs e)
    {
        if (_isPanning || _activeStroke is not null)
            ReplayCanvas.ReleasePointerCapture(e.Pointer);

        _isPanning = false;
        _activeStroke = null;
        ReplayCanvas.Invalidate();
    }

    private void EraseNearestStroke(SKPoint radarPt)
    {
        const float hitRadiusSq = 22f * 22f;
        for (int i = _strokes.Count - 1; i >= 0; i--)
        {
            foreach (var p in _strokes[i].Points)
            {
                float dx = p.X - radarPt.X;
                float dy = p.Y - radarPt.Y;
                if (dx * dx + dy * dy <= hitRadiusSq)
                {
                    _strokes.RemoveAt(i);
                    return;
                }
            }
        }
    }

    // ==================== PLAYBACK & EVENT LOG ====================

    private void CopyGoToTickBtn_Click(object sender, RoutedEventArgs e)
    {
        int targetTick = Math.Max(0, (int)(_selectedEvent?.Tick ?? _currentTick) - 320);
        string cmd = $"demo_gototick {targetTick}";
        var dp = new DataPackage();
        dp.SetText(cmd);
        Clipboard.SetContent(dp);
        CopyGoToTickBtn.Content = $"Copied: {cmd}";
    }

    private void TimelineMarkersCanvas_PaintSurface(object sender, SKPaintSurfaceEventArgs e)
    {
        var canvas = e.Surface.Canvas;
        canvas.Clear(SKColors.Transparent);
        if (_currentRoundData is null || _roundEvents.Count == 0) return;

        int start = _currentRoundData.StartTick;
        int span = Math.Max(1, _currentRoundData.EndTick - start);
        int w = e.Info.Width;
        int h = e.Info.Height;

        foreach (var ev in _roundEvents)
        {
            if (ev.EventType is MatchEventType.RoundStart or MatchEventType.RoundEnd) continue;
            float x = Math.Clamp((float)(ev.Tick - start) / span, 0f, 1f) * w;
            var col = ev.EventType switch
            {
                MatchEventType.Kill => new SKColor(239, 68, 68),
                MatchEventType.Utility => new SKColor(168, 85, 247),
                MatchEventType.BombPlant or MatchEventType.BombDefuse => new SKColor(250, 204, 21),
                _ => new SKColor(56, 189, 248, 150)
            };
            using var p = new SKPaint { Color = col, StrokeWidth = ev.EventType == MatchEventType.Kill ? 3.5f : 2f };
            canvas.DrawLine(x, 0, x, h - 3, p);
        }

        // Voice comms bars along the bottom strip
        using var voiceBar = new SKPaint { Color = new SKColor(34, 197, 94, 210), StrokeWidth = 3f };
        foreach (var v in _roundVoices)
        {
            float x1 = Math.Clamp((float)(v.StartTick - start) / span, 0f, 1f) * w;
            float x2 = Math.Clamp((float)(v.EndTick - start) / span, 0f, 1f) * w;
            canvas.DrawLine(x1, h - 1.5f, Math.Max(x1 + 3f, x2), h - 1.5f, voiceBar);
        }
    }

    private void PrevRoundBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_currentRoundIndex > 0)
            SelectRoundByIndex(_currentRoundIndex - 1);
    }

    private void NextRoundBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_currentRoundIndex >= 0 && _currentRoundIndex < _rounds.Count - 1)
            SelectRoundByIndex(_currentRoundIndex + 1);
    }

    private void RebuildEventLog()
    {
        var filter = EventFilterCombo.SelectedIndex;
        _filteredEvents = filter switch
        {
            1 => _roundEvents.Where(e => e.EventType == MatchEventType.Kill).ToList(),
            2 => _roundEvents.Where(e => e.EventType == MatchEventType.Engagement).ToList(),
            3 => _roundEvents.Where(e => e.EventType == MatchEventType.Utility).ToList(),
            4 => _roundEvents.Where(e => e.EventType is MatchEventType.BombPlant or MatchEventType.BombDefuse or MatchEventType.RoundStart or MatchEventType.RoundEnd).ToList(),
            _ => _roundEvents.ToList()
        };

        EventLogListView.Items.Clear();
        TabEventsBtn.Content = _roundEvents.Count > 0 ? $"Events ({_roundEvents.Count})" : "Events";
        int startTick = _currentRoundData?.StartTick ?? 0;

        foreach (var ev in _filteredEvents)
        {
            double sec = Math.Max(0, (ev.Tick - startTick) / 64.0);
            var (badge, color) = ev.EventType switch
            {
                MatchEventType.Kill => (ev.IsOpeningDuel ? "OPEN" : "KILL", ColorHelper.FromArgb(255, 239, 68, 68)),
                MatchEventType.Engagement => (ev.IsAbove34Pct ? "MOVE" : "DUEL", ev.IsAbove34Pct ? ColorHelper.FromArgb(255, 249, 115, 22) : ColorHelper.FromArgb(255, 34, 197, 94)),
                MatchEventType.Utility => ("UTIL", ColorHelper.FromArgb(255, 168, 85, 247)),
                MatchEventType.BombPlant or MatchEventType.BombDefuse => ("BOMB", ColorHelper.FromArgb(255, 250, 204, 21)),
                _ => ("RND", ColorHelper.FromArgb(255, 148, 163, 184))
            };

            var row = new Grid { Padding = new Thickness(2, 5, 2, 5), ColumnSpacing = 8 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(46) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(48) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            var timeTb = new TextBlock
            {
                Text = $"{(int)(sec / 60)}:{sec % 60:00}",
                FontFamily = new FontFamily("Consolas"),
                FontSize = 12,
                Opacity = 0.7,
                VerticalAlignment = VerticalAlignment.Center
            };

            var badgeBorder = new Border
            {
                Background = new SolidColorBrush(ColorHelper.FromArgb(45, color.R, color.G, color.B)),
                BorderBrush = new SolidColorBrush(color),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(4),
                Padding = new Thickness(4, 1, 4, 1),
                VerticalAlignment = VerticalAlignment.Center,
                Child = new TextBlock
                {
                    Text = badge,
                    FontSize = 10,
                    FontWeight = Microsoft.UI.Text.FontWeights.Bold,
                    Foreground = new SolidColorBrush(color),
                    HorizontalAlignment = HorizontalAlignment.Center
                }
            };

            var summaryTb = new TextBlock
            {
                Text = ev.Summary,
                FontSize = 12.5,
                TextWrapping = TextWrapping.Wrap,
                VerticalAlignment = VerticalAlignment.Center
            };

            Grid.SetColumn(badgeBorder, 1);
            Grid.SetColumn(summaryTb, 2);
            row.Children.Add(timeTb);
            row.Children.Add(badgeBorder);
            row.Children.Add(summaryTb);

            EventLogListView.Items.Add(row);
        }
    }

    private void MatchCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents || MatchCombo.SelectedIndex < 0 || MatchCombo.SelectedIndex >= _matches.Count)
            return;
        SelectMatch(_matches[MatchCombo.SelectedIndex]);
    }

    private void SpeedCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        _playbackSpeed = SpeedCombo.SelectedIndex switch
        {
            0 => 0.25,
            1 => 0.5,
            2 => 1.0,
            3 => 2.0,
            4 => 4.0,
            _ => 1.0
        };
    }

    private void EventFilterCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (_suppressUiEvents) return;
        RebuildEventLog();
    }

    private void EventLogListView_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        int idx = EventLogListView.SelectedIndex;
        if (idx < 0 || idx >= _filteredEvents.Count) return;

        _selectedEvent = _filteredEvents[idx];
        StopPlayback();

        _currentTick = _selectedEvent.Tick;
        _suppressUiEvents = true;
        TimelineSlider.Value = Math.Clamp(_currentTick, TimelineSlider.Minimum, TimelineSlider.Maximum);
        _suppressUiEvents = false;
        UpdateClockText();

        ShowEventDetails(_selectedEvent);
        ReplayCanvas.Invalidate();
    }

    private void ShowEventDetails(MatchTimelineEvent ev)
    {
        int startTick = _currentRoundData?.StartTick ?? ev.Tick;
        double sec = Math.Max(0, (ev.Tick - startTick) / 64.0);
        DetailBadgeText.Text = $"R{ev.Round} • {sec:0.0}s (Tick {ev.Tick})";
        DetailTitleText.Text = ev.Summary;

        var lines = new List<string>();
        if (!string.IsNullOrWhiteSpace(ev.Weapon))
            lines.Add($"Item / Weapon: {WeaponMetadata.GetDisplayName(ev.Weapon)}");

        if (ev.EventType == MatchEventType.Engagement)
        {
            lines.Add($"Speed at 1st Shot: {ev.SpeedRatio * 100.0:0.0}% ({(ev.IsAbove34Pct ? "Moving > 34% — Inaccurate" : "Counter-Strafed <= 34%")})");
            lines.Add($"Flick Overshoot: {ev.OvershootDeg:+0.00;-0.00;0.00}°");
        }
        else if (ev.EventType == MatchEventType.Kill)
        {
            var tags = new List<string>();
            if (ev.WasHeadshot) tags.Add("Headshot");
            if (ev.IsOpeningDuel) tags.Add("Opening Duel");
            if (tags.Count > 0) lines.Add($"Tags: {string.Join(" • ", tags)}");
        }
        else if (ev.EventType == MatchEventType.Utility)
        {
            lines.Add($"Thrower: {ev.ActorName}");
        }

        if ((ev.TargetX != 0 || ev.TargetY != 0) && (ev.PosX != 0 || ev.PosY != 0))
        {
            double dx = ev.TargetX - ev.PosX;
            double dy = ev.TargetY - ev.PosY;
            double distUnits = Math.Sqrt(dx * dx + dy * dy);
            if (distUnits > 1)
                lines.Add($"Distance: {distUnits:0} u ({distUnits * 0.0254:0.0} m)");
        }

        DetailMetricsText.Text = lines.Count > 0 ? string.Join("\n", lines) : "Round state transition event.";
    }

    private void PlayPauseBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_currentRoundData is null) return;
        if (_isPlaying)
        {
            StopPlayback();
        }
        else
        {
            if (_currentTick >= _currentRoundData.EndTick)
            {
                _currentTick = _currentRoundData.StartTick;
                _playedVoiceIdsThisRound.Clear();
            }
            _selectedEvent = null;
            _isPlaying = true;
            _lastFrameUtc = DateTime.UtcNow;
            PlayPauseBtn.Content = "⏸ Pause";
            _playbackTimer.Start();
        }
    }

    private void StopPlayback()
    {
        _isPlaying = false;
        _playbackTimer.Stop();
        PlayPauseBtn.Content = "▶ Play";
    }

    private void TimelineSlider_ValueChanged(object sender, RangeBaseValueChangedEventArgs e)
    {
        if (_suppressUiEvents || _currentRoundData is null) return;
        _currentTick = e.NewValue;
        _playedVoiceIdsThisRound.Clear();
        UpdateClockText();
        ReplayCanvas.Invalidate();
    }

    private void PlaybackTimer_Tick(object? sender, object e)
    {
        if (!_isPlaying || _currentRoundData is null) return;

        var now = DateTime.UtcNow;
        double dt = Math.Clamp((now - _lastFrameUtc).TotalSeconds, 0.001, 0.1);
        _lastFrameUtc = now;

        _currentTick += 64.0 * _playbackSpeed * dt;

        // Trigger synced voice clips if Voice Audio is enabled
        if (VoiceAudioToggle.IsChecked == true && _playbackSpeed <= 1.5)
        {
            foreach (var v in _roundVoices)
            {
                if (_currentTick >= v.StartTick && _currentTick <= v.StartTick + 18 && _playedVoiceIdsThisRound.Add(v.Id))
                {
                    PlayVoiceClip(v);
                }
            }
        }

        if (_currentTick >= _currentRoundData.EndTick)
        {
            if (AutoAdvanceCheck.IsChecked == true &&
                _currentRoundIndex >= 0 &&
                _currentRoundIndex < _rounds.Count - 1)
            {
                SelectRoundByIndex(_currentRoundIndex + 1, autoPlay: true);
                return;
            }

            _currentTick = _currentRoundData.EndTick;
            StopPlayback();
        }

        _suppressUiEvents = true;
        TimelineSlider.Value = Math.Clamp(_currentTick, TimelineSlider.Minimum, TimelineSlider.Maximum);
        _suppressUiEvents = false;

        UpdateClockText();
        ReplayCanvas.Invalidate();
    }

    private void UpdateClockText()
    {
        if (_currentRoundData is null)
        {
            ClockText.Text = "0:00.0 / 0:00.0";
            return;
        }
        double sec = Math.Max(0, (_currentTick - _currentRoundData.StartTick) / 64.0);
        double total = Math.Max(0, (_currentRoundData.EndTick - _currentRoundData.StartTick) / 64.0);
        ClockText.Text = $"{(int)(sec / 60)}:{sec % 60:00.0} / {(int)(total / 60)}:{total % 60:00.0}";
    }

    private List<ReplayPlayerState> GetInterpolatedPlayers(double tick)
    {
        var result = new List<ReplayPlayerState>();
        if (_currentRoundData is null || _currentRoundData.Frames.Count == 0)
            return result;

        var frames = _currentRoundData.Frames;
        if (tick <= frames[0].Tick) return frames[0].Players;
        if (tick >= frames[^1].Tick) return frames[^1].Players;

        int lo = 0, hi = frames.Count - 1;
        while (lo <= hi)
        {
            int mid = (lo + hi) / 2;
            if (frames[mid].Tick < tick) lo = mid + 1;
            else hi = mid - 1;
        }

        int i1 = Math.Clamp(lo, 1, frames.Count - 1);
        int i0 = i1 - 1;
        var f0 = frames[i0];
        var f1 = frames[i1];
        float alpha = f1.Tick == f0.Tick ? 0f : (float)((tick - f0.Tick) / (f1.Tick - f0.Tick));

        var map1 = f1.Players.ToDictionary(p => p.SteamId);
        foreach (var p0 in f0.Players)
        {
            if (map1.TryGetValue(p0.SteamId, out var p1))
            {
                float x = p0.PosX + (p1.PosX - p0.PosX) * alpha;
                float y = p0.PosY + (p1.PosY - p0.PosY) * alpha;
                float dyaw = (float)TickHistoryBuffer.NormalizeAngleDeg(p1.Yaw - p0.Yaw);
                float yaw = p0.Yaw + dyaw * alpha;
                bool alive = p0.IsAlive && (alpha < 0.5f || p1.IsAlive);
                bool firing = p0.IsFiring || p1.IsFiring;
                result.Add(new ReplayPlayerState(
                    p0.SteamId, p0.Name, p0.Side, x, y, yaw, p1.Health, alive, firing,
                    alpha < 0.5f ? p0.ActiveWeapon : p1.ActiveWeapon,
                    alpha < 0.5f ? p0.UtilityMask : p1.UtilityMask));
            }
            else
            {
                result.Add(p0);
            }
        }

        return result;
    }

    // ==================== 2D CANVAS RENDERING ====================

    private void ReplayCanvas_PaintSurface(object sender, SKPaintSurfaceEventArgs e)
    {
        _lastCanvasW = e.Info.Width;
        _lastCanvasH = e.Info.Height;
        RenderReplayFrame(e.Surface.Canvas, e.Info.Width, e.Info.Height);
    }

    private void RenderReplayFrame(SKCanvas canvas, int w, int h)
    {
        canvas.Clear(new SKColor(9, 14, 26));

        if (_currentMap is null) return;

        var players = GetInterpolatedPlayers(_currentTick);

        float availW = Math.Max(10f, w - 24f);
        float availH = Math.Max(10f, h - 24f);
        float baseScale = Math.Min(availW / Math.Max(_radarBounds.Width, 1f), availH / Math.Max(_radarBounds.Height, 1f));
        float scale = baseScale * _zoom;

        // Smooth camera follow when a player is locked
        if (_followedPlayerSteamId.HasValue && _zoom > 1.02f)
        {
            var fp = players.FirstOrDefault(p => p.SteamId == _followedPlayerSteamId.Value && p.IsAlive);
            if (fp.SteamId != 0)
            {
                var (fpx, fpy) = _currentMap.WorldToRadar(fp.PosX, fp.PosY, 1024f);
                _panX = (_radarBounds.MidX - fpx) * scale;
                _panY = (_radarBounds.MidY - fpy) * scale;
            }
        }

        float offsetX = (w / 2f) - (_radarBounds.MidX * scale) + _panX;
        float offsetY = (h / 2f) - (_radarBounds.MidY * scale) + _panY;
        _lastScale = scale;
        _lastOffsetX = offsetX;
        _lastOffsetY = offsetY;

        float ms = MapRegistryService.GetMarkerScale(_currentMap);

        canvas.Save();
        canvas.Translate(offsetX, offsetY);
        canvas.Scale(scale);

        // 1. Official CS2 Radar Image
        if (_radarBitmap is not null)
            canvas.DrawBitmap(_radarBitmap, new SKRect(0, 0, 1024, 1024));

        // 2. Movement Trails
        if (ShowTrailsCheck.IsChecked == true && _currentRoundData is not null)
            DrawMovementTrails(canvas);

        // 3. Tactical Utility Layer
        bool bombActive = false;
        double bombRemainingSec = 0;
        if (ShowUtilityCheck.IsChecked == true)
            DrawUtilities(canvas, out bombActive, out bombRemainingSec);

        // 4. Active / Selected Event Vectors
        var activeEvents = _roundEvents
            .Where(ev => ev.EventType is MatchEventType.Kill or MatchEventType.Engagement or MatchEventType.Utility
                         && Math.Abs(ev.Tick - _currentTick) <= 44)
            .ToList();
        if (_selectedEvent is not null && !activeEvents.Contains(_selectedEvent))
            activeEvents.Add(_selectedEvent);

        foreach (var ev in activeEvents)
        {
            if (ev.PosX == 0 && ev.PosY == 0) continue;
            var (ax, ay) = _currentMap.WorldToRadar(ev.PosX, ev.PosY, 1024f);
            bool isSelected = ReferenceEquals(ev, _selectedEvent);

            if (ev.TargetX != 0 || ev.TargetY != 0)
            {
                var (tx, ty) = _currentMap.WorldToRadar(ev.TargetX, ev.TargetY, 1024f);
                var lineColor = ev.EventType switch
                {
                    MatchEventType.Kill => new SKColor(239, 68, 68, isSelected ? (byte)245 : (byte)165),
                    MatchEventType.Utility => new SKColor(192, 132, 252, isSelected ? (byte)230 : (byte)120),
                    _ => new SKColor(250, 204, 21, isSelected ? (byte)245 : (byte)140)
                };
                using var linePaint = new SKPaint { Color = lineColor, StrokeWidth = (isSelected ? 4.5f : 2.5f) * ms, IsAntialias = true };
                canvas.DrawLine(ax, ay, tx, ty, linePaint);

                if (isSelected)
                {
                    using var ring = new SKPaint { Color = lineColor, Style = SKPaintStyle.Stroke, StrokeWidth = 3.2f * ms, IsAntialias = true };
                    canvas.DrawCircle(ax, ay, 22f * ms, ring);
                    canvas.DrawCircle(tx, ty, 22f * ms, ring);
                }
            }
        }

        // 5. Interpolated Players + Blind Effect + Speaking Rings + HP Bars
        bool showCones = ShowConesCheck.IsChecked == true;
        bool showNames = ShowNamesCheck.IsChecked == true;

        using var nameFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 13.5f * ms);
        using var namePaint = new SKPaint { Color = SKColors.White, IsAntialias = true };
        using var nameBg = new SKPaint { Color = new SKColor(15, 23, 42, 195), IsAntialias = true };
        using var whiteStroke = new SKPaint { Color = SKColors.White, Style = SKPaintStyle.Stroke, StrokeWidth = 2.2f * ms, IsAntialias = true };
        using var highlightStroke = new SKPaint { Color = new SKColor(250, 204, 21), Style = SKPaintStyle.Stroke, StrokeWidth = 3.5f * ms, IsAntialias = true };

        int ctAlive = 0, tAlive = 0;

        foreach (var p in players)
        {
            var (px, py) = _currentMap.WorldToRadar(p.PosX, p.PosY, 1024f);
            if (px < -20 || px > 1044 || py < -20 || py > 1044) continue;

            var teamColor = p.Side == 3 ? new SKColor(56, 189, 248) : new SKColor(245, 158, 11);
            float dotR = 10.5f * ms;

            if (!p.IsAlive)
            {
                float xr = 6.5f * ms;
                using var deadPaint = new SKPaint { Color = teamColor.WithAlpha(115), StrokeWidth = 2.8f * ms, IsAntialias = true };
                canvas.DrawLine(px - xr, py - xr, px + xr, py + xr, deadPaint);
                canvas.DrawLine(px + xr, py - xr, px - xr, py + xr, deadPaint);
                continue;
            }

            if (p.Side == 3) ctAlive++; else tAlive++;

            float rad = -p.Yaw * (MathF.PI / 180f);

            var activeBlind = _roundBlinds.FirstOrDefault(b =>
                b.VictimSteamId == p.SteamId && _currentTick >= b.StartTick && _currentTick <= b.EndTick);
            bool isSpeaking = _roundVoices.Any(v =>
                v.SpeakerSteamId == p.SteamId && _currentTick >= v.StartTick && _currentTick <= v.EndTick);

            float blindRemRatio = 0f;
            double blindRemSec = 0.0;
            double blindElapsedTicks = 0.0;
            if (activeBlind is not null)
            {
                double totalBlindTicks = Math.Max(1.0, activeBlind.EndTick - activeBlind.StartTick);
                blindRemRatio = (float)Math.Clamp((activeBlind.EndTick - _currentTick) / totalBlindTicks, 0.0, 1.0);
                blindRemSec = Math.Max(0.0, (activeBlind.EndTick - _currentTick) / 64.0);
                blindElapsedTicks = _currentTick - activeBlind.StartTick;
            }

            // Animated green voice speaking ring around player dot
            if (isSpeaking)
            {
                float wave = (float)(0.5 + 0.5 * Math.Sin(_currentTick * 0.35));
                float r1 = (15f + wave * 8f) * ms;
                using var voiceRing = new SKPaint
                {
                    Color = new SKColor(34, 197, 94, (byte)(215 - wave * 110)),
                    Style = SKPaintStyle.Stroke,
                    StrokeWidth = 2.6f * ms,
                    IsAntialias = true
                };
                canvas.DrawCircle(px, py, r1, voiceRing);
            }

            // FOV / look direction cone
            if (showCones)
            {
                float coneLen = (activeBlind is not null ? 28f : 36f) * ms;
                float spread = 0.42f;
                using var conePath = new SKPath();
                conePath.MoveTo(px, py);
                conePath.LineTo(px + MathF.Cos(rad - spread) * coneLen, py + MathF.Sin(rad - spread) * coneLen);
                conePath.LineTo(px + MathF.Cos(rad + spread) * coneLen, py + MathF.Sin(rad + spread) * coneLen);
                conePath.Close();
                var coneColor = activeBlind is not null
                    ? new SKColor(255, 255, 255, (byte)(50 + 95 * blindRemRatio))
                    : teamColor.WithAlpha(75);
                using var conePaint = new SKPaint { Color = coneColor, IsAntialias = true };
                canvas.DrawPath(conePath, conePaint);
            }

            // Muzzle flash burst
            if (p.IsFiring)
            {
                using var flashPaint = new SKPaint { Color = new SKColor(254, 240, 138, 235), IsAntialias = true };
                canvas.DrawCircle(px + MathF.Cos(rad) * 15f * ms, py + MathF.Sin(rad) * 15f * ms, 6.5f * ms, flashPaint);
                using var tracerPaint = new SKPaint { Color = new SKColor(254, 240, 138, 150), StrokeWidth = 2f * ms, IsAntialias = true };
                canvas.DrawLine(px + MathF.Cos(rad) * 13f * ms, py + MathF.Sin(rad) * 13f * ms, px + MathF.Cos(rad) * 60f * ms, py + MathF.Sin(rad) * 60f * ms, tracerPaint);
            }

            // Blinded animated starburst aura & initial hit shockwave
            if (activeBlind is not null)
            {
                if (blindElapsedTicks <= 26)
                {
                    float hitProg = (float)(blindElapsedTicks / 26.0);
                    float ripR = (13f + hitProg * 26f) * ms;
                    using var ripPaint = new SKPaint
                    {
                        Color = new SKColor(255, 255, 255, (byte)((1f - hitProg) * 230)),
                        Style = SKPaintStyle.Stroke,
                        StrokeWidth = 2.8f * ms,
                        IsAntialias = true
                    };
                    canvas.DrawCircle(px, py, ripR, ripPaint);
                }

                using var blindGlow = new SKPaint { IsAntialias = true };
                blindGlow.Shader = SKShader.CreateRadialGradient(
                    new SKPoint(px, py),
                    26f * ms,
                    new[]
                    {
                        new SKColor(255, 255, 255, (byte)(220 * blindRemRatio + 35)),
                        new SKColor(186, 230, 253, (byte)(165 * blindRemRatio)),
                        new SKColor(255, 255, 255, 0)
                    },
                    new[] { 0f, 0.55f, 1f },
                    SKShaderTileMode.Clamp);
                canvas.DrawCircle(px, py, 26f * ms, blindGlow);

                float rot = (float)(_currentTick * 0.06);
                using var rayPaint = new SKPaint
                {
                    Color = new SKColor(255, 255, 255, (byte)(120 + 120 * blindRemRatio)),
                    StrokeWidth = 2f * ms,
                    IsAntialias = true
                };
                for (int rIdx = 0; rIdx < 6; rIdx++)
                {
                    float ang = rot + rIdx * (MathF.PI / 3f);
                    canvas.DrawLine(
                        px + MathF.Cos(ang) * 13f * ms,
                        py + MathF.Sin(ang) * 13f * ms,
                        px + MathF.Cos(ang) * 22f * ms,
                        py + MathF.Sin(ang) * 22f * ms,
                        rayPaint);
                }
            }

            // Player dot (blends to pure white while blinded)
            var dotColor = activeBlind is not null
                ? new SKColor(
                    (byte)(teamColor.Red + (255 - teamColor.Red) * blindRemRatio),
                    (byte)(teamColor.Green + (255 - teamColor.Green) * blindRemRatio),
                    (byte)(teamColor.Blue + (255 - teamColor.Blue) * blindRemRatio))
                : teamColor;
            using var fillPaint = new SKPaint { Color = dotColor, IsAntialias = true };
            canvas.DrawCircle(px, py, dotR, fillPaint);

            // Bomb carrier badge
            if (((UtilityFlags)p.UtilityMask).HasFlag(UtilityFlags.HasC4))
            {
                using var c4Bg = new SKPaint { Color = new SKColor(239, 68, 68, 240), IsAntialias = true };
                using var c4Ring = new SKPaint { Color = new SKColor(250, 204, 21), Style = SKPaintStyle.Stroke, StrokeWidth = 2f * ms, IsAntialias = true };
                canvas.DrawCircle(px + 11f * ms, py - 9f * ms, 6.5f * ms, c4Bg);
                canvas.DrawCircle(px + 11f * ms, py - 9f * ms, 6.5f * ms, c4Ring);
            }

            if (activeBlind is not null)
            {
                using var blindArc = new SKPaint
                {
                    Color = new SKColor(255, 255, 255, 250),
                    Style = SKPaintStyle.Stroke,
                    StrokeWidth = 3.2f * ms,
                    IsAntialias = true
                };
                float arcR = 15f * ms;
                var arcRect = new SKRect(px - arcR, py - arcR, px + arcR, py + arcR);
                canvas.DrawArc(arcRect, -90f, 360f * blindRemRatio, false, blindArc);

                string bText = $"☀ BLIND {blindRemSec:0.0}s";
                using var bFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 11f * ms);
                float bw = bFont.MeasureText(bText);
                var bRect = new SKRect(px - bw / 2f - 4f * ms, py - 33f * ms, px + bw / 2f + 4f * ms, py - 19f * ms);
                using var bPillBg = new SKPaint { Color = new SKColor(248, 250, 252, 245), IsAntialias = true };
                using var bPillBorder = new SKPaint { Color = new SKColor(56, 189, 248, 220), Style = SKPaintStyle.Stroke, StrokeWidth = 1.4f * ms, IsAntialias = true };
                using var bPillTxt = new SKPaint { Color = new SKColor(15, 23, 42), IsAntialias = true };
                canvas.DrawRoundRect(bRect, 4f * ms, 4f * ms, bPillBg);
                canvas.DrawRoundRect(bRect, 4f * ms, 4f * ms, bPillBorder);
                canvas.DrawText(bText, px - bw / 2f, py - 22f * ms, bFont, bPillTxt);
            }

            bool isHighlighted = AppServices.SelectedPlayerSteamId == p.SteamId ||
                                 _followedPlayerSteamId == p.SteamId ||
                                 (_selectedEvent is not null && (_selectedEvent.ActorSteamId == p.SteamId || _selectedEvent.TargetSteamId == p.SteamId));
            canvas.DrawCircle(px, py, dotR, isHighlighted ? highlightStroke : whiteStroke);

            if (showNames)
            {
                float hpRatio = Math.Clamp(p.Health / 100f, 0f, 1f);
                float hpHalfW = 14f * ms;
                var hpBarBg = new SKRect(px - hpHalfW, py + 12f * ms, px + hpHalfW, py + 16f * ms);
                var hpBarFill = new SKRect(px - hpHalfW, py + 12f * ms, px - hpHalfW + (hpHalfW * 2f) * hpRatio, py + 16f * ms);
                var hpColor = hpRatio > 0.55f ? new SKColor(34, 197, 94) : hpRatio > 0.25f ? new SKColor(250, 204, 21) : new SKColor(239, 68, 68);
                using var hpBgPaint = new SKPaint { Color = new SKColor(15, 23, 42, 210) };
                using var hpFillPaint = new SKPaint { Color = hpColor };
                canvas.DrawRect(hpBarBg, hpBgPaint);
                canvas.DrawRect(hpBarFill, hpFillPaint);

                string labelName = isSpeaking ? $"🔊 {p.Name}" : p.Name;
                float nw = nameFont.MeasureText(labelName);
                var pill = new SKRect(px - nw / 2f - 4f * ms, py + 18f * ms, px + nw / 2f + 4f * ms, py + 33f * ms);
                canvas.DrawRoundRect(pill, 4f * ms, 4f * ms, nameBg);
                canvas.DrawText(labelName, px - nw / 2f, py + 30f * ms, nameFont, namePaint);
            }
        }

        // 6. Tactical Telestrator Drawings (locked to radar coordinates!)
        DrawTelestratorStrokes(canvas);

        canvas.Restore();

        // 7. Broadcast HUD Overlay + Live 5v5 Team Roster Strip + Live Chat Overlay
        DrawBroadcastHud(canvas, w, h, ctAlive, tAlive, bombActive, bombRemainingSec, players);
    }

    private void DrawTelestratorStrokes(SKCanvas canvas)
    {
        foreach (var s in _strokes)
        {
            if (s.Points.Count < 2) continue;
            using var paint = new SKPaint
            {
                Color = s.Color.WithAlpha(235),
                Style = SKPaintStyle.Stroke,
                StrokeWidth = s.Width,
                StrokeCap = SKStrokeCap.Round,
                StrokeJoin = SKStrokeJoin.Round,
                IsAntialias = true,
                PathEffect = s.IsDashed ? SKPathEffect.CreateDash(new[] { 12f, 8f }, 0) : null
            };

            switch (s.Tool)
            {
                case DrawTool.Brush:
                {
                    using var path = new SKPath();
                    path.MoveTo(s.Points[0]);
                    for (int i = 1; i < s.Points.Count; i++)
                        path.LineTo(s.Points[i]);
                    canvas.DrawPath(path, paint);
                    break;
                }
                case DrawTool.Line:
                {
                    canvas.DrawLine(s.Points[0], s.Points[^1], paint);
                    if (ReferenceEquals(s, _activeStroke))
                        DrawDistanceRulerLabel(canvas, s.Points[0], s.Points[^1]);
                    break;
                }
                case DrawTool.Arrow:
                {
                    var p0 = s.Points[0];
                    var p1 = s.Points[^1];
                    canvas.DrawLine(p0, p1, paint);

                    float ang = MathF.Atan2(p1.Y - p0.Y, p1.X - p0.X);
                    float headLen = Math.Max(14f, s.Width * 4f);
                    paint.PathEffect = null;
                    canvas.DrawLine(p1, new SKPoint(p1.X - MathF.Cos(ang - 0.5f) * headLen, p1.Y - MathF.Sin(ang - 0.5f) * headLen), paint);
                    canvas.DrawLine(p1, new SKPoint(p1.X - MathF.Cos(ang + 0.5f) * headLen, p1.Y - MathF.Sin(ang + 0.5f) * headLen), paint);
                    if (ReferenceEquals(s, _activeStroke))
                        DrawDistanceRulerLabel(canvas, p0, p1);
                    break;
                }
                case DrawTool.Circle:
                {
                    var p0 = s.Points[0];
                    var p1 = s.Points[^1];
                    float r = MathF.Sqrt((p1.X - p0.X) * (p1.X - p0.X) + (p1.Y - p0.Y) * (p1.Y - p0.Y));
                    using var fill = new SKPaint { Color = s.Color.WithAlpha(45), Style = SKPaintStyle.Fill, IsAntialias = true };
                    canvas.DrawCircle(p0, r, fill);
                    canvas.DrawCircle(p0, r, paint);
                    break;
                }
            }
        }
    }

    private void DrawDistanceRulerLabel(SKCanvas canvas, SKPoint p0, SKPoint p1)
    {
        float dx = p1.X - p0.X;
        float dy = p1.Y - p0.Y;
        float radarDist = MathF.Sqrt(dx * dx + dy * dy);
        if (radarDist < 12f) return;

        float csUnits = radarDist * Math.Max(1f, _currentMap.Scale);
        double knifeSec = csUnits / 250.0;
        string label = $"{csUnits:0}u • {knifeSec:0.0}s knife";

        float ms = MapRegistryService.GetMarkerScale(_currentMap);
        using var font = new SKFont(SKTypeface.FromFamilyName("Consolas", SKFontStyle.Bold), 13f * ms);
        float tw = font.MeasureText(label);
        float mx = (p0.X + p1.X) / 2f;
        float my = (p0.Y + p1.Y) / 2f - 10f * ms;

        var rect = new SKRect(mx - tw / 2f - 6f * ms, my - 13f * ms, mx + tw / 2f + 6f * ms, my + 4f * ms);
        using var bg = new SKPaint { Color = new SKColor(15, 23, 42, 230), IsAntialias = true };
        using var border = new SKPaint { Color = new SKColor(56, 189, 248, 210), Style = SKPaintStyle.Stroke, StrokeWidth = 1.4f * ms, IsAntialias = true };
        using var txt = new SKPaint { Color = SKColors.White, IsAntialias = true };
        canvas.DrawRoundRect(rect, 4f * ms, 4f * ms, bg);
        canvas.DrawRoundRect(rect, 4f * ms, 4f * ms, border);
        canvas.DrawText(label, mx - tw / 2f, my, font, txt);
    }

    private static double FindFirstMovementTick(ReplayRoundData round)
    {
        if (round.Frames.Count < 2) return round.StartTick;
        var startPos = round.Frames[0].Players.ToDictionary(p => p.SteamId, p => (p.PosX, p.PosY));
        for (int i = 1; i < round.Frames.Count; i++)
        {
            foreach (var p in round.Frames[i].Players)
            {
                if (startPos.TryGetValue(p.SteamId, out var sp))
                {
                    float dx = p.PosX - sp.PosX;
                    float dy = p.PosY - sp.PosY;
                    if (dx * dx + dy * dy > 35f * 35f)
                        return Math.Max(round.StartTick, round.Frames[i].Tick - 32);
                }
            }
        }
        return round.StartTick;
    }

    private void DrawMovementTrails(SKCanvas canvas)
    {
        if (_currentRoundData is null) return;
        double minTick = _currentTick - 140;

        var trailFrames = _currentRoundData.Frames
            .Where(f => f.Tick >= minTick && f.Tick <= _currentTick)
            .ToList();

        if (trailFrames.Count < 2) return;

        for (int i = 1; i < trailFrames.Count; i++)
        {
            var prev = trailFrames[i - 1];
            var curr = trailFrames[i];
            float ageRatio = (float)i / trailFrames.Count;
            byte alpha = (byte)(ageRatio * 95);

            var prevMap = prev.Players.ToDictionary(p => p.SteamId);
            foreach (var p in curr.Players)
            {
                if (!p.IsAlive || !prevMap.TryGetValue(p.SteamId, out var pp) || !pp.IsAlive)
                    continue;

                var (x1, y1) = _currentMap.WorldToRadar(pp.PosX, pp.PosY, 1024f);
                var (x2, y2) = _currentMap.WorldToRadar(p.PosX, p.PosY, 1024f);
                var col = p.Side == 3 ? new SKColor(56, 189, 248, alpha) : new SKColor(245, 158, 11, alpha);
                using var pTrail = new SKPaint { Color = col, StrokeWidth = 3f, StrokeCap = SKStrokeCap.Round, IsAntialias = true };
                canvas.DrawLine(x1, y1, x2, y2, pTrail);
            }
        }
    }

    private void DrawUtilities(SKCanvas canvas, out bool bombActive, out double bombRemainingSec)
    {
        bombActive = false;
        bombRemainingSec = 0;

        float unitToPx = 1f / Math.Max(_currentMap.Scale, 1f);

        foreach (var u in _roundUtilities)
        {
            if (_currentTick < u.StartTick || _currentTick > u.EndTick)
                continue;

            var (lx, ly) = _currentMap.WorldToRadar(u.LandX, u.LandY, 1024f);
            double elapsed = _currentTick - u.StartTick;
            double totalDur = Math.Max(1, u.EndTick - u.StartTick);
            float progress = (float)Math.Clamp(elapsed / totalDur, 0.0, 1.0);

            if (elapsed <= 45 && (u.ThrowX != u.LandX || u.ThrowY != u.LandY))
            {
                var (tx, ty) = _currentMap.WorldToRadar(u.ThrowX, u.ThrowY, 1024f);
                byte arcAlpha = (byte)((1f - elapsed / 45f) * 140);
                using var arcPaint = new SKPaint
                {
                    Color = new SKColor(226, 232, 240, arcAlpha),
                    StrokeWidth = 2f,
                    PathEffect = SKPathEffect.CreateDash(new[] { 8f, 6f }, 0),
                    IsAntialias = true
                };
                canvas.DrawLine(tx, ty, lx, ly, arcPaint);
            }

            switch (u.UtilityType)
            {
                case UtilityType.Smoke:
                {
                    float baseRadius = Math.Clamp(144f * unitToPx, 24f, 44f);
                    float expand = Math.Clamp((float)(elapsed / 24.0), 0.35f, 1.0f);
                    float fade = progress > 0.88f ? (1f - progress) / 0.12f : 1f;
                    float r = baseRadius * expand;

                    using var smokePaint = new SKPaint { IsAntialias = true };
                    smokePaint.Shader = SKShader.CreateRadialGradient(
                        new SKPoint(lx, ly),
                        r,
                        new[]
                        {
                            new SKColor(203, 213, 225, (byte)(185 * fade)),
                            new SKColor(148, 163, 184, (byte)(145 * fade)),
                            new SKColor(100, 116, 139, (byte)(20 * fade))
                        },
                        new[] { 0f, 0.65f, 1f },
                        SKShaderTileMode.Clamp);
                    canvas.DrawCircle(lx, ly, r, smokePaint);

                    using var timerArc = new SKPaint
                    {
                        Color = new SKColor(226, 232, 240, (byte)(190 * fade)),
                        Style = SKPaintStyle.Stroke,
                        StrokeWidth = 2.5f,
                        IsAntialias = true
                    };
                    var arcRect = new SKRect(lx - r, ly - r, lx + r, ly + r);
                    canvas.DrawArc(arcRect, -90f, 360f * (1f - progress), false, timerArc);
                    break;
                }
                case UtilityType.Molotov:
                {
                    float r = Math.Clamp(120f * unitToPx, 20f, 36f);
                    float flicker = 0.92f + 0.08f * MathF.Sin((float)_currentTick * 0.45f);
                    float fade = progress > 0.85f ? (1f - progress) / 0.15f : 1f;

                    using var firePaint = new SKPaint { IsAntialias = true };
                    firePaint.Shader = SKShader.CreateRadialGradient(
                        new SKPoint(lx, ly),
                        r * flicker,
                        new[]
                        {
                            new SKColor(254, 240, 138, (byte)(190 * fade)),
                            new SKColor(249, 115, 22, (byte)(165 * fade)),
                            new SKColor(220, 38, 38, (byte)(40 * fade))
                        },
                        new[] { 0f, 0.55f, 1f },
                        SKShaderTileMode.Clamp);
                    canvas.DrawCircle(lx, ly, r * flicker, firePaint);

                    using var rimPaint = new SKPaint
                    {
                        Color = new SKColor(251, 146, 60, (byte)(170 * fade)),
                        Style = SKPaintStyle.Stroke,
                        StrokeWidth = 2f,
                        IsAntialias = true
                    };
                    canvas.DrawCircle(lx, ly, r * flicker, rimPaint);
                    break;
                }
                case UtilityType.Flashbang:
                {
                    float r = 14f + progress * 34f;
                    byte alpha = (byte)((1f - progress) * 235);
                    using var flashFill = new SKPaint { Color = new SKColor(224, 242, 254, (byte)(alpha * 0.5f)), IsAntialias = true };
                    using var flashRing = new SKPaint { Color = new SKColor(255, 255, 255, alpha), Style = SKPaintStyle.Stroke, StrokeWidth = 3f, IsAntialias = true };
                    canvas.DrawCircle(lx, ly, r, flashFill);
                    canvas.DrawCircle(lx, ly, r, flashRing);
                    for (int a = 0; a < 8; a++)
                    {
                        float ang = a * (MathF.PI / 4f);
                        canvas.DrawLine(lx + MathF.Cos(ang) * (r * 0.4f), ly + MathF.Sin(ang) * (r * 0.4f), lx + MathF.Cos(ang) * (r * 1.25f), ly + MathF.Sin(ang) * (r * 1.25f), flashRing);
                    }
                    break;
                }
                case UtilityType.HeGrenade:
                {
                    float r = 12f + progress * 44f;
                    byte alpha = (byte)((1f - progress) * 240);
                    using var heFill = new SKPaint { Color = new SKColor(239, 68, 68, (byte)(alpha * 0.4f)), IsAntialias = true };
                    using var heRing = new SKPaint { Color = new SKColor(249, 115, 22, alpha), Style = SKPaintStyle.Stroke, StrokeWidth = 4f, IsAntialias = true };
                    canvas.DrawCircle(lx, ly, r, heFill);
                    canvas.DrawCircle(lx, ly, r, heRing);
                    break;
                }
                case UtilityType.Bomb:
                {
                    bombActive = true;
                    bombRemainingSec = Math.Max(0, (u.EndTick - _currentTick) / 64.0);
                    float pulse = 14f + 12f * (0.5f + 0.5f * MathF.Sin((float)_currentTick * 0.25f));

                    using var pulsePaint = new SKPaint { Color = new SKColor(239, 68, 68, 95), IsAntialias = true };
                    using var corePaint = new SKPaint { Color = new SKColor(239, 68, 68, 240), IsAntialias = true };
                    using var c4Font = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 12f);
                    using var c4Text = new SKPaint { Color = SKColors.White, IsAntialias = true };

                    canvas.DrawCircle(lx, ly, pulse, pulsePaint);
                    canvas.DrawCircle(lx, ly, 12f, corePaint);
                    float tw = c4Font.MeasureText("C4");
                    canvas.DrawText("C4", lx - tw / 2f, ly + 4f, c4Font, c4Text);
                    break;
                }
            }
        }
    }

    private void DrawBroadcastHud(SKCanvas canvas, int width, int height, int ctAlive, int tAlive, bool bombActive, double bombRemSec, List<ReplayPlayerState> players)
    {
        if (_currentRoundData is null) return;

        // Top-center broadcast scoreboard pill
        float pillW = bombActive ? 410f : 310f;
        float pillH = 38f;
        float left = (width - pillW) / 2f;
        float top = 12f;

        using var pillBg = new SKPaint { Color = new SKColor(15, 23, 42, 225), IsAntialias = true };
        using var pillBorder = new SKPaint { Color = new SKColor(51, 65, 85, 220), Style = SKPaintStyle.Stroke, StrokeWidth = 1.5f, IsAntialias = true };
        var pillRect = new SKRect(left, top, left + pillW, top + pillH);
        canvas.DrawRoundRect(pillRect, 8f, 8f, pillBg);
        canvas.DrawRoundRect(pillRect, 8f, 8f, pillBorder);

        using var hudFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 14f);
        using var ctPaint = new SKPaint { Color = new SKColor(56, 189, 248), IsAntialias = true };
        using var tPaint = new SKPaint { Color = new SKColor(245, 158, 11), IsAntialias = true };
        using var whitePaint = new SKPaint { Color = SKColors.White, IsAntialias = true };
        using var redPaint = new SKPaint { Color = new SKColor(248, 113, 113), IsAntialias = true };

        double hudSec = Math.Max(0, (_currentTick - _currentRoundData.StartTick) / 64.0);
        string ctStr = $"CT {ctAlive}";
        string midStr = $"R{_currentRoundData.Round} • {(int)(hudSec / 60)}:{hudSec % 60:00.0}";
        string tStr = $"{tAlive} T";

        canvas.DrawText(ctStr, left + 16f, top + 24f, hudFont, ctPaint);
        float midW = hudFont.MeasureText(midStr);
        float centerMid = bombActive ? left + 150f : left + pillW / 2f;
        canvas.DrawText(midStr, centerMid - midW / 2f, top + 24f, hudFont, whitePaint);

        if (bombActive)
        {
            string c4Str = $"C4 {bombRemSec:0.0}s";
            canvas.DrawText(c4Str, left + 235f, top + 24f, hudFont, redPaint);
        }

        float tW = hudFont.MeasureText(tStr);
        canvas.DrawText(tStr, left + pillW - tW - 16f, top + 24f, hudFont, tPaint);

        // Top-right Live Kill Feed
        var recentKills = _roundEvents
            .Where(ev => ev.EventType == MatchEventType.Kill && ev.Tick <= _currentTick && (_currentTick - ev.Tick) <= 320)
            .OrderByDescending(ev => ev.Tick)
            .Take(3)
            .ToList();

        if (recentKills.Count > 0)
        {
            using var kfFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 12f);
            float y = 14f;
            foreach (var k in recentKills)
            {
                double age = (_currentTick - k.Tick) / 320.0;
                byte alpha = (byte)((1.0 - age * 0.7) * 235);
                string line = $"{k.ActorName} [{WeaponMetadata.GetDisplayName(k.Weapon)}{(k.WasHeadshot ? " HS" : "")}] {k.TargetName}";
                float lw = kfFont.MeasureText(line);
                var kfRect = new SKRect(width - lw - 28f, y, width - 12f, y + 24f);

                using var kfBg = new SKPaint { Color = new SKColor(15, 23, 42, (byte)(alpha * 0.88f)), IsAntialias = true };
                using var kfBorder = new SKPaint { Color = new SKColor(239, 68, 68, (byte)(alpha * 0.75f)), Style = SKPaintStyle.Stroke, StrokeWidth = 1f, IsAntialias = true };
                using var kfText = new SKPaint { Color = new SKColor(248, 250, 252, alpha), IsAntialias = true };

                canvas.DrawRoundRect(kfRect, 5f, 5f, kfBg);
                canvas.DrawRoundRect(kfRect, 5f, 5f, kfBorder);
                canvas.DrawText(line, kfRect.Left + 8f, y + 16f, kfFont, kfText);
                y += 28f;
            }
        }

        // Bottom-center fading Live Chat Overlay (messages within last 6 seconds / 384 ticks)
        var recentChats = _roundChats
            .Where(c => c.Tick <= _currentTick && (_currentTick - c.Tick) <= 384)
            .OrderByDescending(c => c.Tick)
            .Take(3)
            .Reverse()
            .ToList();

        if (recentChats.Count > 0)
        {
            using var chatFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 12f);
            float cy = height - 18f - recentChats.Count * 24f;
            foreach (var c in recentChats)
            {
                double age = (_currentTick - c.Tick) / 384.0;
                byte alpha = (byte)((1.0 - age * 0.65) * 235);
                string line = $"{(c.IsTeamChat ? "[TEAM] " : "")}{c.SenderName}: {c.Message}";
                float lw = chatFont.MeasureText(line);
                float cx = (width - lw) / 2f;
                var cRect = new SKRect(cx - 10f, cy, cx + lw + 10f, cy + 21f);
                using var cBg = new SKPaint { Color = new SKColor(15, 23, 42, (byte)(alpha * 0.85f)), IsAntialias = true };
                using var cTxt = new SKPaint { Color = new SKColor(248, 250, 252, alpha), IsAntialias = true };
                canvas.DrawRoundRect(cRect, 5f, 5f, cBg);
                canvas.DrawText(line, cx, cy + 14.5f, chatFont, cTxt);
                cy += 24f;
            }
        }

        // Bottom Live 5v5 Team Roster Strip (CT left, T right) with Active Weapon, Utility & Voice Speaking Indicator
        var ctPlayers = players.Where(p => p.Side == 3).Take(5).ToList();
        var tPlayers = players.Where(p => p.Side == 2).Take(5).ToList();
        using var rFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 11.5f);
        using var wFont = new SKFont(SKTypeface.FromFamilyName("Consolas", SKFontStyle.Bold), 10.5f);
        using var uFont = new SKFont(SKTypeface.FromFamilyName("Segoe UI", SKFontStyle.Bold), 9.5f);

        void DrawTeamStrip(List<ReplayPlayerState> team, bool isLeft, SKColor accent)
        {
            float cardW = 228f;
            float cardH = 34f;
            float startY = height - 14f - team.Count * (cardH + 4f);
            float x = isLeft ? 12f : width - cardW - 12f;

            for (int i = 0; i < team.Count; i++)
            {
                var p = team[i];
                float y = startY + i * (cardH + 4f);
                bool isBlind = p.IsAlive && _roundBlinds.Any(b => b.VictimSteamId == p.SteamId && _currentTick >= b.StartTick && _currentTick <= b.EndTick);
                bool isTalking = _roundVoices.Any(v => v.SpeakerSteamId == p.SteamId && _currentTick >= v.StartTick && _currentTick <= v.EndTick);

                var rect = new SKRect(x, y, x + cardW, y + cardH);
                using var bg = new SKPaint { Color = isBlind ? new SKColor(248, 250, 252, 232) : new SKColor(15, 23, 42, p.IsAlive ? (byte)222 : (byte)115), IsAntialias = true };
                var borderColor = isTalking
                    ? new SKColor(34, 197, 94, 240)
                    : isBlind
                        ? new SKColor(56, 189, 248, 220)
                        : new SKColor(51, 65, 85, p.IsAlive ? (byte)170 : (byte)80);
                using var border = new SKPaint { Color = borderColor, Style = SKPaintStyle.Stroke, StrokeWidth = isTalking ? 2f : 1f, IsAntialias = true };
                canvas.DrawRoundRect(rect, 5f, 5f, bg);
                canvas.DrawRoundRect(rect, 5f, 5f, border);

                if (p.IsAlive && !isBlind)
                {
                    float hpW = cardW * Math.Clamp(p.Health / 100f, 0f, 1f);
                    var hpRect = new SKRect(x + 1f, y + cardH - 3f, x + hpW - 1f, y + cardH - 1f);
                    using var hpP = new SKPaint { Color = accent.WithAlpha(215) };
                    canvas.DrawRect(hpRect, hpP);
                }

                string rawName = p.Name.Length > 13 ? p.Name[..13] : p.Name;
                string label = isTalking ? $"🔊 {rawName}" : rawName;
                string rightText = !p.IsAlive ? "DEAD" : isBlind ? "☀ BLIND" : $"{p.Health} HP";
                using var txtPaint = new SKPaint
                {
                    Color = isBlind ? new SKColor(15, 23, 42) : p.IsAlive ? SKColors.White : new SKColor(148, 163, 184, 150),
                    IsAntialias = true
                };
                canvas.DrawText(label, x + 7f, y + 13.5f, rFont, txtPaint);
                float rw = rFont.MeasureText(rightText);
                canvas.DrawText(rightText, x + cardW - rw - 7f, y + 13.5f, rFont, txtPaint);

                if (p.IsAlive)
                {
                    string wTag = WeaponMetadata.GetShortTag(p.ActiveWeapon);
                    if (!string.IsNullOrEmpty(wTag))
                    {
                        using var wPaint = new SKPaint
                        {
                            Color = isBlind ? new SKColor(30, 41, 59) : new SKColor(203, 213, 225, 225),
                            IsAntialias = true
                        };
                        canvas.DrawText(wTag, x + 7f, y + 27f, wFont, wPaint);
                    }

                    var uFlags = (UtilityFlags)p.UtilityMask;
                    var badges = new List<(string Tag, SKColor Bg, SKColor Fg)>(7);
                    if (uFlags.HasFlag(UtilityFlags.HasC4)) badges.Add(("C4", new SKColor(220, 38, 38), SKColors.White));
                    if (uFlags.HasFlag(UtilityFlags.DefuseKit)) badges.Add(("K", new SKColor(14, 165, 233), SKColors.White));
                    if (uFlags.HasFlag(UtilityFlags.Smoke)) badges.Add(("S", new SKColor(148, 163, 184), new SKColor(15, 23, 42)));
                    if (uFlags.HasFlag(UtilityFlags.Flash)) badges.Add(("F", new SKColor(224, 242, 254), new SKColor(15, 23, 42)));
                    if (uFlags.HasFlag(UtilityFlags.Flash2)) badges.Add(("F", new SKColor(224, 242, 254), new SKColor(15, 23, 42)));
                    if (uFlags.HasFlag(UtilityFlags.Molotov)) badges.Add(("M", new SKColor(249, 115, 22), SKColors.White));
                    if (uFlags.HasFlag(UtilityFlags.HeGrenade)) badges.Add(("H", new SKColor(239, 68, 68), SKColors.White));

                    float bx = x + cardW - 6f;
                    for (int bIdx = badges.Count - 1; bIdx >= 0; bIdx--)
                    {
                        var (tag, bBg, bFg) = badges[bIdx];
                        float bw = Math.Max(14f, uFont.MeasureText(tag) + 6f);
                        bx -= bw;
                        var bRect = new SKRect(bx, y + 17f, bx + bw, y + 29f);
                        using var bpBg = new SKPaint { Color = bBg, IsAntialias = true };
                        using var bpFg = new SKPaint { Color = bFg, IsAntialias = true };
                        canvas.DrawRoundRect(bRect, 3f, 3f, bpBg);
                        float tw = uFont.MeasureText(tag);
                        canvas.DrawText(tag, bx + (bw - tw) / 2f, y + 26.5f, uFont, bpFg);
                        bx -= 3f;
                    }
                }
            }
        }

        if (ctPlayers.Count > 0) DrawTeamStrip(ctPlayers, true, new SKColor(56, 189, 248));
        if (tPlayers.Count > 0) DrawTeamStrip(tPlayers, false, new SKColor(245, 158, 11));
    }
}
