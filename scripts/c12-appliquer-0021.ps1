# C12 (D-38) — Appliquer la migration 0021 et prouver les droits contre la vraie base.
# À lancer par Miad sur son PC, UNE fois. Il ne touche pas au dossier de GPT
# (C:\dev\sunu-match) : il crée un 2e dossier, C:\dev\sunu-match-web.
# S'arrête à la première erreur. Ne montre jamais le contenu de .env.
#   powershell -ExecutionPolicy Bypass -File scripts\c12-appliquer-0021.ps1

$ErrorActionPreference = 'Stop'
function Etape($texte) { Write-Host "`n=== $texte ===" -ForegroundColor Cyan }
function Echec($texte) { Write-Host "`nARRÊT : $texte" -ForegroundColor Red; exit 1 }

$principal = 'C:\dev\sunu-match'
$web = 'C:\dev\sunu-match-web'

Etape '1/7 Dossier de la piste en ligne'
Set-Location $principal
git fetch origin
if (-not (Test-Path $web)) {
  git worktree add $web -B c12-web origin/c12-web
  if ($LASTEXITCODE -ne 0) { Echec 'création du dossier C:\dev\sunu-match-web impossible' }
}
Set-Location $web
git pull --ff-only origin c12-web
if (-not (Test-Path 'supabase\migrations\0021_analysis_results.sql')) { Echec 'migration 0021 absente : mauvaise branche ?' }

Etape '2/7 Configuration locale (copie, jamais affichée)'
if (-not (Test-Path '.env')) { Copy-Item "$principal\.env" '.env' }
if ((Test-Path "$principal\supabase\.temp") -and -not (Test-Path 'supabase\.temp')) {
  Copy-Item -Recurse "$principal\supabase\.temp" 'supabase\.temp'
}
if ((Test-Path "$principal\.netlify") -and -not (Test-Path '.netlify')) {
  Copy-Item -Recurse "$principal\.netlify" '.netlify'
}

Etape '3/7 Dépendances'
npm ci
if ($LASTEXITCODE -ne 0) { Echec 'npm ci a échoué' }

Etape '4/7 Application de 0021 sur la base (ajouts seulement)'
Write-Host 'Conseil : arrête le worker GPU (fenêtre du worker) pendant les tests.' -ForegroundColor Yellow
npx supabase db push
if ($LASTEXITCODE -ne 0) { Echec 'supabase db push a échoué (lien du projet ou mot de passe de la base ?)' }

Etape '5/7 Tests de droits contre la vraie base (comptes synthétiques, supprimés à la fin)'
npx vitest run tests/rls-analysis-c12.spec.ts tests/rls.spec.ts tests/rls-pitch-c7.spec.ts tests/rls-jobs-c6.spec.ts
if ($LASTEXITCODE -ne 0) { Echec 'des tests de droits ont échoué : copie la sortie et envoie-la à Claude' }

Etape '6/7 Verrouillage de 0021 (M1 = 21) et envoi sur GitHub'
node scripts/relais-check.mjs --update-lock
git add docs/relais/migrations.lock.json
git -c user.name='Miad (relais)' commit -m 'relais: 0021 appliquée et verrouillée (M1 = 21)'
git push origin c12-web
Etape '7/7 Préview Netlify (JAMAIS la production)'
npm run build
if ($LASTEXITCODE -ne 0) { Echec 'build en échec' }
$sha = (git rev-parse --short=7 HEAD).Trim()
npx netlify deploy --dir dist --alias "c12-$sha"
if ($LASTEXITCODE -ne 0) { Echec 'déploiement de préview en échec' }
Write-Host "Préview : https://c12-$sha--sunu-match.netlify.app" -ForegroundColor Green

Write-Host "`nTERMINÉ : 0021 appliquée, droits prouvés, verrou poussé. Envoie cette fenêtre à Claude." -ForegroundColor Green
