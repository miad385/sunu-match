/**
 * scripts/e2e-c8-cleanup.ts — Supprime TOUTES les fixtures créées par
 * e2e-c8-setup.ts (compte synthétique préfixé, matchs, enregistrements,
 * jobs, calibrations, artefacts et objets storage liés). Ne touche à
 * aucune donnée réelle.
 *
 * Exécution :  node scripts/e2e-c8-cleanup.ts
 */
import { createClient } from '@supabase/supabase-js'
import { existsSync, readFileSync, rmSync } from 'node:fs'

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
if (!existsSync('scripts/.e2e-c8.json')) {
  console.error('scripts/.e2e-c8.json absent : rien à nettoyer.')
  process.exit(1)
}
const fx = JSON.parse(readFileSync('scripts/.e2e-c8.json', 'utf8'))
if (!String(fx.run).startsWith('e2e-c8-') || !String(fx.owner_email).endsWith('@seed.sunu-match.test')) {
  console.error('Fixtures non reconnaissables : arrêt par sécurité.')
  process.exit(1)
}

const db = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } })

for (const match of Object.values(fx.matches) as string[]) {
  const { data: recs } = await db.from('recordings').select('id').eq('match_id', match)
  for (const rec of recs ?? []) {
    await db.from('pitch_calibrations').delete().eq('recording_id', rec.id)
    // Objets storage de l'enregistrement (segments, aperçu, images…).
    for (const bucket of ['proxies', 'segments']) {
      const { data: objs } = await db.storage.from(bucket).list(`${match}/${rec.id}`)
      if (objs?.length) {
        await db.storage.from(bucket).remove(objs.map((o) => `${match}/${rec.id}/${o.name}`))
      }
    }
  }
  await db.from('tracking_artifacts').delete().eq('match_id', match)
  await db.from('jobs').delete().eq('match_id', match)
  await db.from('recordings').delete().eq('match_id', match)
  await db.from('matches').delete().eq('id', match)
}
await db.auth.admin.deleteUser(fx.owner_id)
rmSync('scripts/.e2e-c8.json')
console.log(`Fixtures ${fx.run} supprimées : compte, matchs, enregistrements, jobs, objets.`)
