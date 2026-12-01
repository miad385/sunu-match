/**
 * scripts/e2e-c7-setup.ts — Fixtures des tests de bout en bout C7 (D-20)
 *
 * Crée UNIQUEMENT des comptes synthétiques préfixés (jamais le compte de
 * Miad) et deux matchs de test :
 *   - match A : pour l'import vidéo, la délimitation et les coupures worker ;
 *   - match B : vide, pour le test « Score non mesuré ».
 *
 * Les identifiants sont écrits dans scripts/.e2e-c7.json (gitignoré) pour le
 * pilotage navigateur, puis tout est supprimé par e2e-c7-cleanup.ts.
 *
 * Exécution :  node scripts/e2e-c7-setup.ts
 * Prérequis :  VITE_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans .env
 */
import { createClient } from '@supabase/supabase-js'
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

const db = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } })

const RUN = `e2e-c7-${randomUUID().slice(0, 8)}`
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
const { data: player, error: e2 } = await db.auth.admin.createUser({
  email: `${RUN}-player@seed.sunu-match.test`,
  password: PASSWORD,
  email_confirm: true,
  user_metadata: { display_name: `[SEED] Joueur ${RUN}` },
})
fail('createUser player', e2)

const { data: matchA, error: e3 } = await db.from('matches')
  .insert({ owner_id: owner.user.id, visibility: 'private', format: '8v8', status: 'ready' })
  .select('id').single()
fail('match A', e3)
const { data: matchB, error: e4 } = await db.from('matches')
  .insert({ owner_id: owner.user.id, visibility: 'private', format: '8v8', status: 'ready' })
  .select('id').single()
fail('match B', e4)

const out = {
  run: RUN,
  password: PASSWORD,
  owner_email: `${RUN}-owner@seed.sunu-match.test`,
  player_email: `${RUN}-player@seed.sunu-match.test`,
  owner_id: owner.user.id,
  player_id: player.user.id,
  match_a: matchA!.id,
  match_b: matchB!.id,
}
writeFileSync('scripts/.e2e-c7.json', JSON.stringify(out, null, 2))
console.log(`Fixtures E2E C7 créées (${RUN}) : 2 comptes, matchs A et B.`)
console.log('Identifiants dans scripts/.e2e-c7.json — nettoyage : node scripts/e2e-c7-cleanup.ts')
