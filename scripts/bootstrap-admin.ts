/**
 * scripts/bootstrap-admin.ts — Amorçage du compte super administrateur.
 *
 * À exécuter UNE SEULE FOIS, après que Mohamed s'est connecté par Google
 * (son compte doit exister dans auth.users — le script refuse de créer le
 * compte lui-même : la première connexion doit rester un acte humain).
 *
 * Variables requises dans .env (jamais commitées) :
 *   VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   SUPER_ADMIN_EMAIL   — ex. momojuve@gmail.com
 *   SUPER_ADMIN_NAME    — ex. "Mohamed Ibn Abdallah Diouf"
 *   SUPER_ADMIN_PHONE   — ex. +221779865067
 *
 * Actions (idempotentes : relancer le script ne duplique rien) :
 *   1. rôle plateforme super_admin ;
 *   2. organisation « SN Boys » (kind organization) dont il est owner,
 *      plus un club de test rattaché ;
 *   3. compétition « Coupe SN Boys 2026 » (organizer) + une ligue de test ;
 *   4. équipe SN Boys : manager + captain ; joueur dans 2 équipes ;
 *   5. camera_operator + scorer sur la coupe ;
 *   6. dotation de crédits (raison « dotation_admin ») ;
 *   7. trois comptes de démonstration @seed.sunu-match.test (coach, joueur,
 *      arbitre) — couverts par scripts/purge-seed.ts.
 *
 * Exécution : node scripts/bootstrap-admin.ts
 */
import { createClient } from '@supabase/supabase-js'
import { existsSync, readFileSync } from 'node:fs'

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
function loadEnv(): Record<string, string> {
  const env: Record<string, string> = { ...process.env } as Record<string, string>
  if (existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  return env
}

const env = loadEnv()
const URL = env.VITE_SUPABASE_URL
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY
const EMAIL = env.SUPER_ADMIN_EMAIL
const NAME = env.SUPER_ADMIN_NAME ?? 'Super Admin'
const PHONE = env.SUPER_ADMIN_PHONE

if (!URL || !SERVICE || !EMAIL) {
  console.error('Variables manquantes : VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPER_ADMIN_EMAIL')
  process.exit(1)
}

const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } })

const DEMO_PASSWORD = 'Sunu-Demo-2026!'
const DEMO = [
  { email: 'demo-coach@seed.sunu-match.test', name: '[SEED] Coach Démo', role: 'coach' },
  { email: 'demo-player@seed.sunu-match.test', name: '[SEED] Joueur Démo', role: 'player' },
  { email: 'demo-referee@seed.sunu-match.test', name: '[SEED] Arbitre Démo', role: 'referee' },
] as const

const ok = (msg: string) => console.log(`  ✓ ${msg}`)

// ---------------------------------------------------------------------------
// Exécution
// ---------------------------------------------------------------------------
async function main() {
  console.log('Bootstrap admin — SUNU MATCH')

  // --- 0. Le compte doit exister (connexion Google préalable).
  const uid = await findUserId(EMAIL!)
  if (!uid) {
    console.error(`Compte introuvable pour ${EMAIL}.`)
    console.error('Connecte-toi d\'abord par Google sur l\'application, puis relance ce script.')
    process.exit(1)
  }
  ok(`compte trouvé : ${uid}`)

  await admin.from('profiles').update({ display_name: NAME, phone: PHONE ?? null }).eq('id', uid)

  // --- 1. super_admin.
  await admin.from('platform_roles').upsert({ profile_id: uid, role: 'super_admin' })
  ok('rôle plateforme super_admin')

  // --- 2. Organisation « SN Boys » + club de test.
  const org = await upsertBySlug('organizations', 'sn-boys', {
    kind: 'organization', name: 'SN Boys', slug: 'sn-boys', city: 'Dakar', owner_id: uid,
  })
  await admin.from('org_members').upsert({ org_id: org, profile_id: uid, role: 'owner' })
  ok('organisation SN Boys (owner)')

  const club = await upsertBySlug('organizations', 'sn-boys-club-test', {
    kind: 'club', name: 'SN Boys Club Test', slug: 'sn-boys-club-test', city: 'Dakar', owner_id: uid,
  })
  await admin.from('org_members').upsert({ org_id: club, profile_id: uid, role: 'owner' })
  ok('club de test rattaché')

  // --- 3. Coupe SN Boys 2026 + ligue de test.
  const cup = await upsertBySlug('competitions', 'coupe-sn-boys-2026', {
    org_id: org, name: 'Coupe SN Boys 2026', slug: 'coupe-sn-boys-2026',
    kind: 'cup', visibility: 'private', created_by: uid,
  })
  await admin.from('competition_staff').upsert(
    { competition_id: cup, profile_id: uid, role: 'organizer' },
    { onConflict: 'competition_id,profile_id,role' })
  ok('Coupe SN Boys 2026 (organizer)')

  const league = await upsertBySlug('competitions', 'ligue-test-sn-boys', {
    org_id: club, name: 'Ligue Test SN Boys', slug: 'ligue-test-sn-boys',
    kind: 'league', visibility: 'private', created_by: uid,
  })
  ok('ligue de test créée')

  // --- 4. Équipes : manager + captain de SN Boys, joueur dans 2 équipes.
  const teamA = await upsertTeam('SN Boys A', org, uid)
  await admin.from('team_members').upsert({
    team_id: teamA, profile_id: uid, roles: ['manager', 'captain'], shirt_number: 10,
  })
  ok('équipe SN Boys A : manager + captain')

  const teamB = await upsertTeam('SN Boys Loisir', org, uid)
  await admin.from('team_members').upsert({ team_id: teamB, profile_id: uid, roles: [], shirt_number: 7 })
  ok('équipe SN Boys Loisir : joueur simple (2e équipe)')

  // --- 5. camera_operator + scorer sur la coupe.
  await admin.from('competition_staff').upsert([
    { competition_id: cup, profile_id: uid, role: 'camera_operator' },
    { competition_id: cup, profile_id: uid, role: 'scorer' },
  ], { onConflict: 'competition_id,profile_id,role' })
  ok('camera_operator + scorer sur la coupe')

  // --- 6. Dotation de crédits (traçable).
  const { data: existing } = await admin.from('credits_ledger')
    .select('id').eq('owner_id', uid).eq('reason', 'dotation_admin').limit(1)
  if (!existing?.length) {
    await admin.from('credits_ledger').insert({ owner_id: uid, delta: 1000, reason: 'dotation_admin' })
    ok('dotation de 1 000 crédits (dotation_admin)')
  } else {
    ok('dotation déjà présente, inchangée')
  }

  // --- 7. Trois comptes de démonstration [SEED].
  for (const d of DEMO) {
    const { error } = await admin.auth.admin.createUser({
      email: d.email, password: DEMO_PASSWORD, email_confirm: true,
      user_metadata: { display_name: d.name },
    })
    if (error && !error.message.includes('already been registered')) throw error
  }
  ok('3 comptes démo @seed.sunu-match.test (purgeables via scripts/purge-seed.ts)')

  // --- Équipe de la coupe : SN Boys A inscrite.
  await admin.from('competition_teams').upsert(
    { competition_id: cup, team_id: teamA, status: 'confirmed' },
    { onConflict: 'competition_id,team_id' })

  console.log('\nBootstrap terminé. Rôles du compte :')
  console.log('  super_admin · owner SN Boys · owner club test · organizer Coupe SN Boys 2026')
  console.log('  manager+captain SN Boys A · joueur SN Boys Loisir · camera_operator+scorer (coupe)')
}

/** Retrouve un utilisateur par e-mail (auth). */
async function findUserId(email: string): Promise<string | null> {
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  return data?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id ?? null
}

/** Insère ou retrouve une ligne par son slug. */
async function upsertBySlug(table: 'organizations' | 'competitions', slug: string, row: Record<string, unknown>): Promise<string> {
  const { data: found } = await admin.from(table).select('id').eq('slug', slug).maybeSingle()
  if (found) return found.id
  const { data, error } = await admin.from(table).insert(row).select('id').single()
  if (error) throw new Error(`${table} ${slug} : ${error.message}`)
  return data!.id
}

/** Insère ou retrouve une équipe par son nom dans l'organisation. */
async function upsertTeam(name: string, orgId: string, uid: string): Promise<string> {
  const { data: found } = await admin.from('teams')
    .select('id').eq('org_id', orgId).eq('name', name).maybeSingle()
  if (found) return found.id
  const { data, error } = await admin.from('teams')
    .insert({ org_id: orgId, name, kind: 'fixed', created_by: uid }).select('id').single()
  if (error) throw new Error(`teams ${name} : ${error.message}`)
  return data!.id
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1) })
