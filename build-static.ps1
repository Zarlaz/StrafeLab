# Builds the 100% stateless static bundle (Web/dist) with the .NET 10 WASM .dem parser
$ErrorActionPreference = "Stop"

Write-Host "1/3 Publishing .NET 10 WebAssembly demo parser..." -ForegroundColor Cyan
dotnet publish WasmParser\cs2Analyzer.Wasm.csproj -c Release -o wasm-out
New-Item -ItemType Directory -Force -Path Web\public\wasm | Out-Null
if (Test-Path Web\public\wasm\_framework) { Remove-Item -Recurse -Force Web\public\wasm\_framework }
Copy-Item -Recurse -Force wasm-out\wwwroot\_framework Web\public\wasm\_framework

Write-Host "2/3 Syncing CS2 radar PNGs..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path Web\public\maps | Out-Null
Copy-Item -Force Assets\Maps\*.png Web\public\maps\

Write-Host "3/3 Building Vite static production bundle..." -ForegroundColor Cyan
Push-Location Web
npm run build
Pop-Location

Write-Host "Done! Static site is ready in Web\dist (preview with: cd Web && npm run preview)" -ForegroundColor Green
