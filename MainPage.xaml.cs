using System;
using System.Collections.Generic;
using cs2Analyzer.Models;
using cs2Analyzer.Services;
using cs2Analyzer.Views;
using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.Storage.Pickers;
using WinRT.Interop;

namespace cs2Analyzer
{
    public sealed partial class MainPage : Page
    {
        private bool _suppressPlayerCombo;
        private List<(ulong? SteamId, string Label)> _playerOptions = new();

        public MainPage()
        {
            InitializeComponent();
            Loaded += MainPage_Loaded;
            Unloaded += MainPage_Unloaded;
        }

        private void MainPage_Loaded(object sender, RoutedEventArgs e)
        {
            AppServices.Watcher.ProgressChanged += OnParseProgress;
            AppServices.DataChanged += OnDataChanged;
            AppServices.NavigateToMatchRequested += OnNavigateToMatchRequested;

            _suppressPlayerCombo = true;
            TimeframeCombo.ItemsSource = new[] { "All Matches", "Last 5 Games", "Last 10 Games", "Last 7 Days", "Last 30 Days" };
            TimeframeCombo.SelectedIndex = (int)AppServices.SelectedTimeframe;
            _suppressPlayerCombo = false;

            UpdateWatcherIndicator();
            RefreshPlayerDropdown();

            if (NavView.SelectedItem is null && NavView.MenuItems.Count > 0)
            {
                NavView.SelectedItem = NavView.MenuItems[0];
            }
        }

        private void MainPage_Unloaded(object sender, RoutedEventArgs e)
        {
            AppServices.Watcher.ProgressChanged -= OnParseProgress;
            AppServices.DataChanged -= OnDataChanged;
            AppServices.NavigateToMatchRequested -= OnNavigateToMatchRequested;
        }

        private void OnNavigateToMatchRequested(string pageTag, long matchId)
        {
            DispatcherQueue.TryEnqueue(() =>
            {
                foreach (var item in NavView.MenuItems)
                {
                    if (item is NavigationViewItem nvi && nvi.Tag as string == pageTag)
                    {
                        NavView.SelectedItem = nvi;
                        break;
                    }
                }
            });
        }

        private void TimeframeCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            if (_suppressPlayerCombo || TimeframeCombo.SelectedIndex < 0) return;
            AppServices.SetTimeframe((TimeframeFilter)TimeframeCombo.SelectedIndex);
        }

        private void OnDataChanged()
        {
            DispatcherQueue.TryEnqueue(RefreshPlayerDropdown);
        }

        private void RefreshPlayerDropdown()
        {
            _suppressPlayerCombo = true;
            var players = AppServices.Repository.GetKnownPlayers();
            _playerOptions = new List<(ulong? SteamId, string Label)>
            {
                (null, "All Players")
            };

            foreach (var p in players)
                _playerOptions.Add((p.SteamId, p.Name));

            GlobalPlayerCombo.ItemsSource = _playerOptions.ConvertAll(x => x.Label);

            int selectedIdx = 0;
            if (AppServices.SelectedPlayerSteamId.HasValue)
            {
                int found = _playerOptions.FindIndex(x => x.SteamId == AppServices.SelectedPlayerSteamId.Value);
                if (found >= 0) selectedIdx = found;
            }
            GlobalPlayerCombo.SelectedIndex = selectedIdx;
            _suppressPlayerCombo = false;
        }

        private void GlobalPlayerCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
        {
            if (_suppressPlayerCombo) return;
            int idx = GlobalPlayerCombo.SelectedIndex;
            if (idx < 0 || idx >= _playerOptions.Count) return;

            var choice = _playerOptions[idx];
            if (choice.SteamId != AppServices.SelectedPlayerSteamId)
            {
                AppServices.SetSelectedPlayer(choice.SteamId, choice.Label);
            }
        }

        private void UpdateWatcherIndicator()
        {
            int count = AppServices.Watcher.WatchedFolders.Count;
            WatcherDot.Fill = new SolidColorBrush(count > 0 ? ColorHelper.FromArgb(255, 34, 197, 94) : ColorHelper.FromArgb(255, 234, 179, 8));
            StatusText.Text = count > 0
                ? $"Watching {count} replay folder(s) for new .dem files"
                : "No replay folder configured — import a .dem or configure in Settings";
        }

        private void OnParseProgress(ParseProgressUpdate update)
        {
            DispatcherQueue.TryEnqueue(() =>
            {
                StatusText.Text = $"{update.FileName}: {update.Status}";
                ParseProgressBar.Visibility = update.IsBusy ? Visibility.Visible : Visibility.Collapsed;
                ParseProgressBar.Value = update.ProgressPercent;
            });
        }

        private void NavView_SelectionChanged(NavigationView sender, NavigationViewSelectionChangedEventArgs args)
        {
            if (args.SelectedItemContainer?.Tag is not string tag) return;

            Type pageType = tag switch
            {
                "overview" => typeof(OverviewPage),
                "players" => typeof(PlayersPage),
                "counterstrafe" => typeof(CounterStrafePage),
                "flick" => typeof(FlickAnalysisPage),
                "habitlab" => typeof(HabitLabPage),
                "radar" => typeof(RadarPage),
                "replay" => typeof(ReplayPage),
                "settings" => typeof(SettingsPage),
                _ => typeof(OverviewPage)
            };

            if (ContentFrame.CurrentSourcePageType != pageType)
                ContentFrame.Navigate(pageType);
        }

        private async void ImportDemo_Click(object sender, RoutedEventArgs e)
        {
            var picker = new FileOpenPicker();
            picker.FileTypeFilter.Add(".dem");

            if (App.MainAppWindow is not null)
            {
                var hwnd = WindowNative.GetWindowHandle(App.MainAppWindow);
                InitializeWithWindow.Initialize(picker, hwnd);
            }

            var files = await picker.PickMultipleFilesAsync();
            if (files is null || files.Count == 0) return;

            foreach (var file in files)
            {
                AppServices.Watcher.EnqueueDemoFile(file.Path);
            }
        }

        private void LoadSample_Click(object sender, RoutedEventArgs e)
        {
            AppServices.LoadSampleData();
            StatusText.Text = "Loaded 6 multi-player sample CS2 matches (5 players across Mirage, Inferno, Dust II, Ancient)";
        }
    }
}
