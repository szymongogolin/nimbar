# Builds dist\nimbar Setup <version>.exe. makensis cannot open paths over 260 chars, so the build runs
# through a short junction in %TEMP%; --preserve-symlinks keeps Node from resolving it back to the long path.
# No EnableCompressionInSingleFile: compressed assemblies are unpacked into private RAM (helper 39 MB vs 14 MB);
# uncompressed ones are mapped straight from the exe. ReadyToRun measured worse (28 MB).
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
dotnet publish helper -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=none -o bin/helper-dist
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$j = Join-Path $env:TEMP 'nimbar-build'
if (Test-Path $j) { (Get-Item $j).Delete() }
New-Item -ItemType Junction -Path $j -Target $root | Out-Null
try {
  Set-Location $j
  node --preserve-symlinks --preserve-symlinks-main node_modules\electron-builder\cli.js --win nsis
  $code = $LASTEXITCODE
} finally {
  Set-Location $root
  (Get-Item $j).Delete() # removes only the junction, not the project
}
exit $code
