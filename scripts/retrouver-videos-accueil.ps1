# Retrouve les vidéos de démonstration de l'accueil sur ce PC et les remet dans
# src/landing/assets/media, pour que le prochain déploiement Netlify les inclue.
# Les .mp4 sont exclus de Git : sans cette étape, l'accueil n'affiche que des images.
#
# Usage (depuis le dossier du projet) :
#   powershell -ExecutionPolicy Bypass -File scripts/retrouver-videos-accueil.ps1
# Option : -Dossiers "D:\exports","C:\dev" pour chercher ailleurs.
param(
    [string[]]$Dossiers = @("$HOME", 'C:\dev', "$HOME\Downloads", "$HOME\Videos", "$HOME\Documents")
)

$ErrorActionPreference = 'Continue'
$projet = Split-Path -Parent $PSScriptRoot
$cible = Join-Path $projet 'src/landing/assets/media'
$clips = @('demo-raw.mp4', 'demo-tracked.mp4', 'demo-follow.mp4', 'feat-raw.mp4', 'feat-tracking.mp4', 'feat-wide.mp4')

Write-Host "Recherche des vidéos de démonstration..." -ForegroundColor Cyan
$trouves = @{}
foreach ($dossier in $Dossiers) {
    if (-not (Test-Path -LiteralPath $dossier)) { continue }
    foreach ($clip in $clips) {
        if ($trouves.ContainsKey($clip)) { continue }
        $f = Get-ChildItem -LiteralPath $dossier -Recurse -Filter $clip -File -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -notlike "$cible*" -and $_.FullName -notmatch '\\node_modules\\' } |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($f) { $trouves[$clip] = $f.FullName }
    }
}

New-Item -ItemType Directory -Force -Path $cible | Out-Null
foreach ($clip in $clips) {
    $deja = Join-Path $cible $clip
    if (Test-Path -LiteralPath $deja) {
        Write-Host "  OK      $clip (déjà en place)" -ForegroundColor Green
    } elseif ($trouves.ContainsKey($clip)) {
        Copy-Item -LiteralPath $trouves[$clip] -Destination $deja -Force
        Write-Host "  COPIÉ   $clip  <-  $($trouves[$clip])" -ForegroundColor Green
    } else {
        Write-Host "  ABSENT  $clip" -ForegroundColor Yellow
    }
}
Write-Host ""
Write-Host "Ensuite : npx -y netlify-cli@latest deploy --alias terrain-alpha --site 978f1b0b-bc1f-4712-ab14-c4ea756904e8" -ForegroundColor Cyan
Write-Host "Une vidéo absente : téléverse-la dans le bucket public 'landing-media' (tableau de bord Supabase > Storage) ; l'accueil la lira de là." -ForegroundColor Cyan
