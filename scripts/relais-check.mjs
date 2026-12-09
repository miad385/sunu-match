#!/usr/bin/env node
/**
 * AUTOCONTRÔLE DU RELAIS — SUNU MATCH
 *
 * À lancer par tout constructeur (Kimi, GPT…) AVANT de rendre la main, et par
 * Claude au moment du contrôle. Il transforme les règles du relais en preuves.
 *
 *   node scripts/relais-check.mjs            contrôles rapides (≈ 5 s)
 *   node scripts/relais-check.mjs --full     + lint, build, tests JS, tests worker
 *   node scripts/relais-check.mjs --full --sans-base  exclut les tests RLS distants
 *   node scripts/relais-check.mjs --update-lock
 *        verrouille les NOUVELLES migrations et enregistre les nouveaux plafonds
 *        de tests. Ne modifie JAMAIS l'empreinte d'une migration déjà verrouillée.
 *
 * Niveaux : BLOQUANT (on ne rend pas la main) · MAJEUR (on rend la main, signalé
 * en tête du rapport) · MINEUR · OK.
 * Code de sortie : 2 si BLOQUANT, 1 si MAJEUR, 0 sinon.
 * Aucune dépendance : Node 18+ uniquement, fonctionne sous Windows, macOS, Linux.
 */
import { execSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const ARGS = new Set(process.argv.slice(2))
const FULL = ARGS.has('--full')
const WITHOUT_DATABASE = ARGS.has('--sans-base')
const UPDATE_LOCK = ARGS.has('--update-lock')
const LOCK_PATH = join(ROOT, 'docs', 'relais', 'migrations.lock.json')
const results = []

function add(code, level, title, detail = '') {
  results.push({ code, level, title, detail })
}

function sh(cmd, opts = {}) {
  try {
    return execSync(cmd, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', ...opts }).trim()
  } catch (e) {
    if (opts.allowFail) return null
    throw e
  }
}

/** Empreinte insensible aux fins de ligne : sous Windows, Git peut convertir LF en CRLF. */
function sha256(path) {
  const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
  return createHash('sha256').update(text).digest('hex')
}

function walk(dir, exts, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', '.git', '__pycache__', '.pytest_cache', 'data', '.venv'].includes(name)) continue
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p, exts, out)
    else if (exts.some((e) => name.endsWith(e))) out.push(p)
  }
  return out
}

function countTests(file) {
  const src = readFileSync(file, 'utf8')
  if (file.endsWith('.py')) return (src.match(/^\s*def test_/gm) || []).length
  return (src.match(/^\s*(it|test)(\.each\([^)]*\))?\(/gm) || []).length
}

// ───────────────────────── G — Git : le travail est-il visible ? ─────────────────────────
const branch = sh('git rev-parse --abbrev-ref HEAD', { allowFail: true }) || '?'
const head = sh('git rev-parse --short HEAD', { allowFail: true }) || '?'
add('G0', 'OK', `Branche ${branch} @ ${head}`)

const dirty = sh('git status --porcelain', { allowFail: true }) || ''
const dirtyLines = dirty.split('\n').filter(Boolean)
if (dirtyLines.length) {
  add('G1', 'MAJEUR', 'Modifications non commitées',
    `${dirtyLines.length} fichier(s) : ${dirtyLines.slice(0, 6).map((l) => l.replace(/^\s*\S+\s+/, '')).join(', ')}${dirtyLines.length > 6 ? '…' : ''}`)
} else add('G1', 'OK', 'Arbre de travail propre')

sh('git fetch --quiet origin', { allowFail: true, timeout: 30000 })
const upstream = sh('git rev-parse --abbrev-ref --symbolic-full-name @{u}', { allowFail: true })
if (!upstream) {
  add('G2', 'MAJEUR', 'Branche sans amont sur GitHub', 'Non poussé = invisible pour le relais : git push -u origin ' + branch)
} else {
  const ahead = Number(sh(`git rev-list --count ${upstream}..HEAD`, { allowFail: true }) || 0)
  const behind = Number(sh(`git rev-list --count HEAD..${upstream}`, { allowFail: true }) || 0)
  if (ahead > 0) add('G2', 'MAJEUR', `${ahead} commit(s) non poussé(s)`, 'Non poussé = n\'existe pas pour Claude ni pour le constructeur suivant.')
  else add('G2', 'OK', `Synchronisé avec ${upstream}`)
  if (behind > 0) add('G3', 'MAJEUR', `${behind} commit(s) distant(s) non récupéré(s)`, 'Quelqu\'un a poussé entre-temps : git pull --rebase avant tout travail.')
}

if (/onedrive/i.test(ROOT)) {
  add('G4', 'MAJEUR', 'Dépôt situé dans un dossier OneDrive', 'Risque de corruption Git et synchronisation de données privées. Voir ECARTS E-003.')
}

// ───────────────────────── M — Migrations : l'historique appliqué est intouchable ─────────────────────────
const migDir = join(ROOT, 'supabase', 'migrations')
const migFiles = existsSync(migDir) ? readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort() : []
let lock = { migrations: {}, tests: {} }
if (existsSync(LOCK_PATH)) lock = JSON.parse(readFileSync(LOCK_PATH, 'utf8'))
lock.migrations ??= {}
lock.tests ??= {}

const changed = []
const missing = []
const unlocked = []
for (const [name, hash] of Object.entries(lock.migrations)) {
  const p = join(migDir, name)
  if (!existsSync(p)) missing.push(name)
  else if (sha256(p) !== hash) changed.push(name)
}
for (const f of migFiles) if (!lock.migrations[f]) unlocked.push(f)

if (changed.length) add('M1', 'BLOQUANT', 'Migration verrouillée MODIFIÉE', `${changed.join(', ')} — une migration appliquée ne se modifie jamais : annule la modification et écris une nouvelle migration.`)
else add('M1', 'OK', `${Object.keys(lock.migrations).length} migration(s) verrouillée(s) intacte(s)`)
if (missing.length) add('M2', 'BLOQUANT', 'Migration verrouillée SUPPRIMÉE', missing.join(', '))

const prefixes = migFiles.map((f) => f.split('_')[0])
const dupes = prefixes.filter((p, i) => prefixes.indexOf(p) !== i)
if (dupes.length) add('M3', 'MAJEUR', 'Numéros de migration en double', [...new Set(dupes)].join(', '))
const nums = prefixes.map(Number).filter((n) => !Number.isNaN(n))
const gaps = nums.filter((n, i) => i > 0 && n !== nums[i - 1] + 1)
if (gaps.length) add('M3', 'MINEUR', 'Numérotation des migrations non continue', `rupture avant ${gaps.join(', ')}`)

if (unlocked.length) {
  if (UPDATE_LOCK) {
    for (const f of unlocked) lock.migrations[f] = sha256(join(migDir, f))
    add('M4', 'OK', `Nouvelles migrations verrouillées : ${unlocked.join(', ')}`)
  } else {
    add('M4', 'MINEUR', 'Nouvelles migrations non verrouillées',
      `${unlocked.join(', ')} — une fois APPLIQUÉES en base, lance --update-lock.`)
  }
}

// ───────────────────────── S — Sécurité, confidentialité, licences ─────────────────────────
const tracked = (sh('git ls-files', { allowFail: true }) || '').split('\n').filter(Boolean)
const envTracked = tracked.filter((f) => /(^|\/)\.env(\.local)?$/.test(f))
if (envTracked.length) add('S1', 'BLOQUANT', 'Fichier .env suivi par Git', envTracked.join(', '))
else add('S1', 'OK', '.env hors de Git')

// Exceptions explicites (aucune personne réelle) : animation générée depuis docs/video/,
// versionnée par exception dans .gitignore (passation du 09/12/2026, lot 7D).
const MEDIA_EXCEPTIONS = new Set(['public/media/mode-2-telephones.mp4'])
const mediaTracked = tracked.filter((f) => !MEDIA_EXCEPTIONS.has(f) && (/\.(mp4|mov|mkv|avi|m4v)$/i.test(f) || f.startsWith('data/')))
if (mediaTracked.length) add('S2', 'BLOQUANT', 'Vidéo ou données brutes suivies par Git', `${mediaTracked.slice(0, 5).join(', ')} — images de personnes réelles : retire-les de l'index.`)
else add('S2', 'OK', 'Aucune vidéo ni donnée brute dans Git')

const secretHits = []
const textFiles = tracked.filter((f) => /\.(ts|tsx|js|mjs|py|sql|md|json|toml|yml|yaml|sh)$/.test(f) && existsSync(join(ROOT, f)))
for (const f of textFiles) {
  if (f.endsWith('db.types.ts') || f.endsWith('package-lock.json') || f.endsWith('migrations.lock.json')) continue
  const src = readFileSync(join(ROOT, f), 'utf8')
  if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(src)) secretHits.push(`${f} (clé secrète Supabase)`)
  if (/SERVICE_ROLE_KEY\s*=\s*['"]?eyJ[A-Za-z0-9_-]{20,}/.test(src)) secretHits.push(`${f} (service_role)`)
  if (f.startsWith('src/') && /service_role|SERVICE_ROLE/.test(src)) secretHits.push(`${f} (service_role référencé côté client)`)
}
if (secretHits.length) add('S3', 'BLOQUANT', 'Secret ou clé serveur exposé', secretHits.slice(0, 5).join(' · '))
else add('S3', 'OK', 'Aucun secret détecté dans les fichiers suivis')

const agpl = []
for (const f of walk(join(ROOT, 'worker'), ['.py', '.toml'])) {
  const src = readFileSync(f, 'utf8')
  const code = f.endsWith('.py') ? src.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n') : src
  if (/^\s*(import|from)\s+ultralytics/m.test(code) || (f.endsWith('.toml') && /["']ultralytics/i.test(code))) {
    agpl.push(relative(ROOT, f))
  }
}
if (agpl.length) add('S4', 'BLOQUANT', 'Ultralytics (AGPL-3.0) dans le worker', agpl.join(', '))
else add('S4', 'OK', 'Aucune dépendance AGPL dans le worker')

const ttc = []
for (const f of walk(join(ROOT, 'src'), ['.ts', '.tsx'])) {
  if (/\bTTC\b|toutes taxes/i.test(readFileSync(f, 'utf8'))) ttc.push(relative(ROOT, f))
}
if (ttc.length) add('S5', 'MAJEUR', 'Prix TTC dans l\'interface (règle : tout en HT)', ttc.join(', '))

// ───────────────────────── T — Tests : jamais affaiblis ─────────────────────────
const testFiles = [
  ...walk(join(ROOT, 'tests'), ['.spec.ts', '.test.ts']),
  ...walk(join(ROOT, 'worker', 'tests'), ['.py']).filter((f) => /test_.*\.py$/.test(f)),
]
const weakened = []
const skipped = []
for (const f of testFiles) {
  const rel = relative(ROOT, f).replace(/\\/g, '/')
  const n = countTests(f)
  const floor = lock.tests[rel]
  if (floor !== undefined && n < floor) weakened.push(`${rel} : ${n} < ${floor}`)
  if (UPDATE_LOCK && (floor === undefined || n > floor)) lock.tests[rel] = n
  const src = readFileSync(f, 'utf8')
  if (/\.(skip|only)\(|@pytest\.mark\.skip\b(?!if)/.test(src)) skipped.push(rel)
}
for (const rel of Object.keys(lock.tests)) {
  if (!existsSync(join(ROOT, rel))) weakened.push(`${rel} : fichier supprimé`)
}
if (weakened.length) add('T1', 'BLOQUANT', 'Tests retirés ou supprimés', `${weakened.join(' · ')} — on ne retire jamais un test pour faire passer une suite. Accord de Claude requis, consigné dans ECARTS.`)
else add('T1', 'OK', `Plancher de tests respecté (${Object.values(lock.tests).reduce((a, b) => a + b, 0)} tests verrouillés)`)
if (skipped.length) add('T2', 'MAJEUR', '.skip / .only / skip inconditionnel présents', skipped.join(', '))

// ───────────────────────── D — Documents du relais ─────────────────────────
const passation = join(ROOT, 'docs', 'relais', 'PASSATION.md')
if (!existsSync(passation)) {
  add('D1', 'BLOQUANT', 'docs/relais/PASSATION.md absent')
} else {
  const lastFiles = sh('git log -1 --name-only --format=', { allowFail: true }) || ''
  if (!lastFiles.split('\n').includes('docs/relais/PASSATION.md')) {
    add('D1', 'MAJEUR', 'La passation n\'est pas le dernier commit', 'Mets à jour PASSATION.md, JOURNAL.md, ECARTS.md puis commit « relais: passation cycle N ».')
  } else add('D1', 'OK', 'Passation à jour dans le dernier commit')
}

// ───────────────────────── X — Exécution complète (--full) ─────────────────────────
function run(code, title, cmd, cwd = ROOT, env = {}) {
  const t0 = Date.now()
  const r = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 15 * 60 * 1000 })
  const out = `${r.stdout || ''}\n${r.stderr || ''}`
  const secs = ((Date.now() - t0) / 1000).toFixed(0)
  if (r.status === 0) {
    const m = out.match(/Tests\s+(\d+ passed[^\n]*)/) || out.match(/(\d+ passed[^\n]*)/)
    add(code, 'OK', `${title} (${secs} s)`, m ? m[1].trim() : '')
    // Un « vert » obtenu en ignorant des tests ne prouve rien : ffmpeg absent du PATH,
    // .env manquant… Le relais l'a déjà vécu (15 tests worker et 33 tests RLS ignorés).
    const sk = out.match(/(\d+)\s+skipped/)
    if (sk && Number(sk[1]) > 0) {
      add(`${code}s`, 'MAJEUR', `${title} : ${sk[1]} test(s) IGNORÉ(S)`,
        'Vert trompeur. Causes connues : ffmpeg absent du PATH (worker), .env absent (RLS).')
    }
  } else {
    const tail = out.trim().split('\n').slice(-6).join(' ⏎ ')
    add(code, 'BLOQUANT', `${title} ÉCHOUE (${secs} s)`, tail.slice(0, 600))
  }
}

if (FULL) {
  run('X1', 'Lint', 'npm run lint')
  run('X2', 'Build', 'npm run build')
  if (WITHOUT_DATABASE) run('X3', 'Tests JS (mode CI local, sans base)', 'npm run test:local')
  else run('X3', 'Tests JS (dont RLS contre la base réelle)', 'npm test')
  const py = process.platform === 'win32' ? 'python' : 'python3'
  run('X4', 'Tests worker', `${py} -m pytest -q`, join(ROOT, 'worker'), {
    PYTHONPATH: ['src', '.'].join(process.platform === 'win32' ? ';' : ':'),
  })
}

if (UPDATE_LOCK) {
  lock.updated_at = new Date().toISOString()
  writeFileSync(LOCK_PATH, JSON.stringify(lock, null, 2) + '\n', 'utf8')
}

// ───────────────────────── Rapport ─────────────────────────
const order = { BLOQUANT: 0, MAJEUR: 1, MINEUR: 2, OK: 3 }
results.sort((a, b) => order[a.level] - order[b.level] || a.code.localeCompare(b.code))
const worst = results.some((r) => r.level === 'BLOQUANT') ? 'ROUGE' : results.some((r) => r.level === 'MAJEUR') ? 'ORANGE' : 'VERT'
const icon = { BLOQUANT: '🔴', MAJEUR: '🟠', MINEUR: '🟡', OK: '🟢' }

console.log(`\n### AUTOCONTRÔLE RELAIS — ${worst} — ${branch} @ ${head}${FULL ? ' — complet' : ' — rapide'}`)
console.log(`_${new Date().toISOString()}_\n`)
console.log('| Code | Niveau | Contrôle | Détail |')
console.log('|------|--------|----------|--------|')
for (const r of results) {
  console.log(`| ${r.code} | ${icon[r.level]} ${r.level} | ${r.title} | ${(r.detail || '').replace(/\|/g, '/')} |`)
}
if (worst === 'ROUGE') console.log('\n**Verdict : NE PAS rendre la main.** Corrige les lignes 🔴, ou consigne-les dans ECARTS.md si elles sortent de ton périmètre.')
else if (worst === 'ORANGE') console.log('\n**Verdict : main rendable**, les lignes 🟠 en tête du rapport à Claude.')
else console.log('\n**Verdict : main rendable.**')

process.exit(worst === 'ROUGE' ? 2 : worst === 'ORANGE' ? 1 : 0)
