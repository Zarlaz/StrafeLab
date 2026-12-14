# Launches cs2Analyzer Cross-Platform Web Studio at http://localhost:5050
Write-Host "Starting cs2Analyzer Web Studio on http://localhost:5050 ..." -ForegroundColor Cyan
Start-Process "http://localhost:5050"
dotnet run --project Server\cs2Analyzer.Server.csproj
