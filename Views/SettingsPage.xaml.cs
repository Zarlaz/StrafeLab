using System;
using System.Collections.ObjectModel;
using System.Linq;
using cs2Analyzer.Models;
using cs2Analyzer.Services;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.Storage.Pickers;
using WinRT.Interop;

namespace cs2Analyzer.Views;

public sealed partial class SettingsPage : Page
{
    private readonly ObservableCollection<string> _folders = new();

    public SettingsPage()
    {
        InitializeComponent();
        FoldersListView.ItemsSource = _folders;
        Loaded += SettingsPage_Loaded;
        Unloaded += SettingsPage_Unloaded;
    }

    private void SettingsPage_Loaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged += OnDataChanged;
        RefreshAll();
    }

    private void SettingsPage_Unloaded(object sender, RoutedEventArgs e)
    {
        AppServices.DataChanged -= OnDataChanged;
    }

    private void OnDataChanged()
    {
        DispatcherQueue.TryEnqueue(RefreshAll);
    }

    private void RefreshAll()
    {
        SteamIdBox.Text = AppServices.Repository.GetSetting("TargetSteamId") ?? string.Empty;
        RadarFolderBox.Text = AppServices.GetCustomRadarFolder() ?? string.Empty;
        DbPathText.Text = $"Database: {AppServices.Database.DatabasePath}";

        _folders.Clear();
        foreach (var f in AppServices.GetSavedWatchFolders())
            _folders.Add(f);

        var players = AppServices.Repository.GetKnownPlayers();
        KnownPlayersCombo.ItemsSource = players.Select(p => $"{p.Name} ({p.SteamId}) — {p.Kills}K/{p.Deaths}D").ToList();
        KnownPlayersCombo.Tag = players;

        var matches = AppServices.Repository.GetMatches(100);
        MatchesListView.Items.Clear();
        foreach (var m in matches)
        {
            var row = new Grid { Padding = new Thickness(4, 6, 4, 6) };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var info = new StackPanel { Spacing = 2 };
            info.Children.Add(new TextBlock
            {
                Text = m.DropdownLabel,
                FontWeight = Microsoft.UI.Text.FontWeights.SemiBold
            });
            info.Children.Add(new TextBlock
            {
                Text = $"{m.FileName} • {m.TotalRounds} rounds • {m.TargetPlayerName}",
                FontSize = 12,
                Opacity = 0.7
            });

            var btns = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6, VerticalAlignment = VerticalAlignment.Center };
            var noteBtn = new Button { Content = string.IsNullOrWhiteSpace(m.CustomNote) ? "Add Note" : "Edit Note", Tag = m };
            noteBtn.Click += EditNote_Click;
            var delBtn = new Button { Content = "Delete", Tag = m.Id };
            delBtn.Click += DeleteMatch_Click;
            btns.Children.Add(noteBtn);
            btns.Children.Add(delBtn);
            Grid.SetColumn(btns, 1);

            row.Children.Add(info);
            row.Children.Add(btns);
            MatchesListView.Items.Add(row);
        }
    }

    private void SaveSteamId_Click(object sender, RoutedEventArgs e)
    {
        AppServices.Repository.SetSetting("TargetSteamId", SteamIdBox.Text.Trim());
    }

    private void KnownPlayersCombo_SelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (KnownPlayersCombo.SelectedIndex < 0) return;
        if (KnownPlayersCombo.Tag is System.Collections.Generic.List<ParsedPlayerInfo> players &&
            KnownPlayersCombo.SelectedIndex < players.Count)
        {
            var selected = players[KnownPlayersCombo.SelectedIndex];
            SteamIdBox.Text = selected.SteamId.ToString();
            AppServices.Repository.SetSetting("TargetSteamId", selected.SteamId.ToString());
        }
    }

    private async void AddFolder_Click(object sender, RoutedEventArgs e)
    {
        var picker = new FolderPicker();
        picker.FileTypeFilter.Add("*");
        if (App.MainAppWindow is not null)
        {
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(App.MainAppWindow));
        }

        var folder = await picker.PickSingleFolderAsync();
        if (folder is null) return;

        if (!_folders.Contains(folder.Path, StringComparer.OrdinalIgnoreCase))
        {
            _folders.Add(folder.Path);
            AppServices.SaveWatchFolders(_folders);
        }
    }

    private void RemoveFolder_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button btn && btn.Tag is string path)
        {
            _folders.Remove(path);
            AppServices.SaveWatchFolders(_folders);
        }
    }

    private void ScanFolders_Click(object sender, RoutedEventArgs e)
    {
        AppServices.Watcher.ConfigureFolders(_folders, scanExisting: true);
    }

    private async void BrowseRadarFolder_Click(object sender, RoutedEventArgs e)
    {
        var picker = new FolderPicker();
        picker.FileTypeFilter.Add("*");
        if (App.MainAppWindow is not null)
        {
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(App.MainAppWindow));
        }

        var folder = await picker.PickSingleFolderAsync();
        if (folder is null) return;

        RadarFolderBox.Text = folder.Path;
        AppServices.SetCustomRadarFolder(folder.Path);
        AppServices.NotifyDataChanged();
    }

    private async void EditNote_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not Button btn || btn.Tag is not MatchRecord match) return;

        var box = new TextBox
        {
            Text = match.CustomNote,
            PlaceholderText = "e.g. 5-stack comeback, Faceit promo, tilted game..."
        };

        var dialog = new ContentDialog
        {
            Title = $"Match Note — {match.MapDisplayName} ({match.PlayedAtLocalText})",
            PrimaryButtonText = "Save",
            CloseButtonText = "Cancel",
            DefaultButton = ContentDialogButton.Primary,
            XamlRoot = XamlRoot,
            Content = box
        };

        if (await dialog.ShowAsync() == ContentDialogResult.Primary)
        {
            AppServices.Repository.UpdateMatchNote(match.Id, box.Text);
            AppServices.NotifyDataChanged();
        }
    }

    private void DeleteMatch_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button btn && btn.Tag is long id)
        {
            AppServices.Repository.DeleteMatch(id);
            AppServices.NotifyDataChanged();
        }
    }

    private void ReparseDemos_Click(object sender, RoutedEventArgs e)
    {
        var matches = AppServices.Repository.GetMatches(200);
        foreach (var m in matches)
        {
            if (!m.IsSynthetic && System.IO.File.Exists(m.FilePath))
                AppServices.Watcher.EnqueueDemoFile(m.FilePath, forceReparse: true);
        }
    }

    private void RemoveSampleData_Click(object sender, RoutedEventArgs e)
    {
        AppServices.Repository.DeleteSyntheticMatches();
        AppServices.NotifyDataChanged();
    }

    private void ClearDatabase_Click(object sender, RoutedEventArgs e)
    {
        AppServices.Repository.ClearAllData();
        AppServices.NotifyDataChanged();
    }
}
