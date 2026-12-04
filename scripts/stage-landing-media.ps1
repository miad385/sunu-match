param(
    [Parameter(Mandatory = $true)]
    [string]$ExportDirectory
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$source = Join-Path (Resolve-Path -LiteralPath $ExportDirectory).Path 'public/media'
$destination = Join-Path $project 'public/media'
$clips = @(
    'hero.webm', 'hero.mp4',
    'real-raw.mp4', 'real-tracked.mp4',
    'feat-raw.mp4', 'feat-tracking.mp4', 'feat-wide.mp4'
)

# Copier uniquement les démonstrations déjà présentes sur l’accueil public.
foreach ($clip in $clips) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $clip) -PathType Leaf)) {
        throw "Clip de démonstration absent de l'export : $clip"
    }
}
foreach ($clip in $clips) {
    Copy-Item -LiteralPath (Join-Path $source $clip) -Destination (Join-Path $destination $clip)
}
