@echo off
title cs2Analyzer Web Studio
cd /d "%~dp0"
echo Starting cs2Analyzer Web Studio on http://localhost:5050 ...
start "" "http://localhost:5050"
dotnet run --project Server\cs2Analyzer.Server.csproj
pause
