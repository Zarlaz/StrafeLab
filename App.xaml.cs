using System;
using cs2Analyzer.Services;
using Microsoft.UI.Xaml;

namespace cs2Analyzer
{
    public partial class App : Application
    {
        public static Window? MainAppWindow { get; private set; }

        public App()
        {
            InitializeComponent();
        }

        protected override void OnLaunched(LaunchActivatedEventArgs args)
        {
            AppServices.Initialize();
            MainAppWindow = new MainWindow();
            MainAppWindow.Activate();
        }
    }
}
