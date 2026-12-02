/**
 * scripts/e2e-c8-setup.ts — Fixtures des tests de bout en bout C8 (D-20)
 *
 * Crée UNIQUEMENT des comptes synthétiques préfixés (jamais le compte de
 * Miad) et les matchs de test :
 *   - matchs A à D : vides, pour les imports pilotés par navigateur
 *     (profil déclaré, profil proposé, terrain fermé, file d'attente) ;
 *   - match E : « ancien match C7 » — enregistrement prêt avec aperçu et
 *     calibration au contour (strategy 'polygon'), pour vérifier que
 *     l'ancien format s'affiche toujours sans erreur.
 *
 * Les identifiants sont écrits dans scripts/.e2e-c8.json (gitignoré) pour le
 * pilotage navigateur, puis tout est supprimé par e2e-c8-cleanup.ts.
 *
 * Exécution :  node scripts/e2e-c8-setup.ts
 * Prérequis :  VITE_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans .env,
 *              et le clip synthétique data/out/synth-c8/profil-a-fixe.mp4.
 */
import { createClient } from '@supabase/supabase-js'
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

function loadEnv(): Record<string, string> {
  const env: Record<string, string> = { ...process.env } as Record<string, string>
  if (existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  return env
}

const env = loadEnv()
const URL = env.VITE_SUPABASE_URL
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY
if (!URL || !SERVICE) {
  console.error('Il faut VITE_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans .env')
  process.exit(1)
}
if (!existsSync('data/out/synth-c8/profil-a-fixe.mp4')) {
  console.error('Clip synthétique absent : lance worker/scripts/make_synth_profiles.py')
  process.exit(1)
}

const db = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } })

const RUN = `e2e-c8-${randomUUID().slice(0, 8)}`
const PASSWORD = `Sunu-E2E-${randomUUID().slice(0, 8)}!`

function fail(step: string, error: { message: string } | null): void {
  if (error) {
    console.error(`ÉCHEC à l'étape « ${step} » : ${error.message}`)
    process.exit(1)
  }
}

const { data: owner, error: e1 } = await db.auth.admin.createUser({
  email: `${RUN}-owner@seed.sunu-match.test`,
  password: PASSWORD,
  email_confirm: true,
  user_metadata: { display_name: `[SEED] Propriétaire ${RUN}` },
})
fail('createUser owner', e1)

const matchIds: Record<string, string> = {}
for (const key of ['a', 'b', 'c', 'd', 'e']) {
  const { data: match, error } = await db.from('matches')
    .insert({ owner_id: owner.user.id, visibility: 'private', format: '8v8', status: 'ready' })
    .select('id').single()
  fail(`match ${key}`, error)
  matchIds[key] = match!.id
}

// Match E : un « ancien match C7 » complet — aperçu déposé, calibration au
// contour (strategy 'polygon', sans les colonnes C8 renseignées au-delà des
// défauts), exactement comme le cycle C7 l'écrivait.
const { data: recE, error: e5 } = await db.from('recordings')
  .insert({
    match_id: matchIds.e,
    source: 'phone_upload',
    position: 'sideline_center',
    device_label: '[SEED] navigateur E2E',
    started_at: new Date().toISOString(),
    status: 'ready',
    duration_ms: 12_000,
    proxy_uri: `proxies/${matchIds.e}/PLACEHOLDER/proxy.mp4`,
  })
  .select('id').single()
fail('recording E', e5)
const proxyPath = `${matchIds.e}/${recE!.id}/proxy.mp4`
const { error: e6 } = await db.from('recordings')
  .update({ proxy_uri: `proxies/${proxyPath}` }).eq('id', recE!.id)
fail('recording E proxy_uri', e6)
// Le proxy doit être lisible par le navigateur : les clips synthétiques
// sont en mpeg4, or le worker produit du H.264 (make_proxy, ingest.py).
// On transcode avec les mêmes réglages avant l'envoi.
const clipTranscoded = 'data/out/synth-c8/profil-a-fixe-h264.mp4'
execSync(
  `ffmpeg -hide_banner -loglevel error -y -i data/out/synth-c8/profil-a-fixe.mp4 ` +
  `-vf "scale=-2:720:flags=bicubic,fps=25" -c:v libx264 -preset veryfast -crf 26 ` +
  `-pix_fmt yuv420p -an -movflags +faststart ${clipTranscoded}`,
  { stdio: 'inherit' },
)
const clip = readFileSync(clipTranscoded)
const { error: e7 } = await db.storage.from('proxies')
  .upload(proxyPath, clip, { contentType: 'video/mp4', upsert: true })
fail('upload proxy E', e7)
const { error: e8 } = await db.from('pitch_calibrations')
  .insert({
    recording_id: recE!.id,
    polygon: [[0.05, 0.35], [0.95, 0.35], [0.95, 0.95], [0.05, 0.95]],
    reference_ms: 1200,
  })
fail('calibration E (polygon C7)', e8)

const out = {
  run: RUN,
  password: PASSWORD,
  owner_email: `${RUN}-owner@seed.sunu-match.test`,
  owner_id: owner.user.id,
  matches: matchIds,
  recording_e: recE!.id,
}
writeFileSync('scripts/.e2e-c8.json', JSON.stringify(out, null, 2))
console.log(`Fixtures E2E C8 créées (${RUN}) : 1 compte, matchs A–E, match E façon C7.`)
console.log('Identifiants dans scripts/.e2e-c8.json — nettoyage : node scripts/e2e-c8-cleanup.ts')
