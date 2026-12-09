param(
    [Parameter(Mandatory = $true)]
    [string]$ExportDirectory
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$source = Join-Path (Resolve-Path -LiteralPath $ExportDirectory).Path 'public/media'
$destination = Join-Path $project 'src/landing/assets/media'
$clips = @(
    'hero.webm', 'hero.mp4',
    'demo-raw.mp4', 'demo-tracked.mp4', 'demo-follow.mp4',
    'real-raw.mp4', 'real-tracked.mp4',
    'feat-raw.mp4', 'feat-tracking.mp4', 'feat-wide.mp4'
)

# Copier uniquement les démonstrations présentes dans l'export vers le bundle Vite.
foreach ($clip in $clips) {
    $srcFile = Join-Path $source $clip
    if (Test-Path -LiteralPath $srcFile -PathType Leaf) {
        Copy-Item -LiteralPath $srcFile -Destination (Join-Path $destination $clip) -Force
    }
}
