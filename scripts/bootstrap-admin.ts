/**
 * scripts/bootstrap-admin.ts — Amorçage du compte super administrateur.
 *
 * À exécuter UNE SEULE FOIS, après que Mohamed s'est connecté par Google
 * (son compte doit exister dans auth.users — le script refuse de créer le
 * compte lui-même : la première connexion doit rester un acte humain).
 *
 * Variables requises dans .env (jamais commitées) :
 *   VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   SUPER_ADMIN_EMAIL, SUPER_ADMIN_NAME, SUPER_ADMIN_PHONE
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
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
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
const EMAIL = env.SUPER_ADMIN_EMAIL
const NAME = env.SUPER_ADMIN_NAME ?? 'Super Admin'
const PHONE = env.SUPER_ADMIN_PHONE

if (!URL || !SERVICE || !EMAIL) {
  console.error('Variables manquantes : VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPER_ADMIN_EMAIL')
  process.exit(1)
}

const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } })

const DEMO = [
  { email: 'demo-coach@seed.sunu-match.test', name: '[SEED] Coach Démo' },
  { email: 'demo-player@seed.sunu-match.test', name: '[SEED] Joueur Démo' },
  { email: 'demo-referee@seed.sunu-match.test', name: '[SEED] Arbitre Démo' },
] as const

const ok = (msg: string) => console.log(`  ✓ ${msg}`)

/** Interrompt l'amorçage avant tout message de réussite pour l'étape en échec. */
function check(operation: string, error: { message: string } | null) {
  if (error) throw new Error(`${operation} : ${error.message}`)
}

// ---------------------------------------------------------------------------
// Exécution
// ---------------------------------------------------------------------------
async function main() {
  console.log('Bootstrap admin — SUNU MATCH')

  // --- 0. Le compte doit exister (connexion Google préalable).
  const uid = await findUserId(EMAIL!)
  if (!uid) {
    console.error('Compte introuvable pour SUPER_ADMIN_EMAIL.')
    console.error('Connecte-toi d\'abord par Google sur l\'application, puis relance ce script.')
    process.exit(1)
  }
  ok('compte existant trouvé')

  const { error: profileError } = await admin.from('profiles')
    .update({ display_name: NAME, phone: PHONE ?? null }).eq('id', uid).select('id').single()
  check('mise à jour du profil', profileError)

  // --- 1. super_admin.
  check('rôle plateforme', (await admin.from('platform_roles').upsert({
    profile_id: uid, role: 'super_admin',
  })).error)
  ok('rôle plateforme super_admin')

  // --- 2. Organisation « SN Boys » + club de test.
  const org = await upsertBySlug('organizations', 'sn-boys', {
    kind: 'organization', name: 'SN Boys', slug: 'sn-boys', city: 'Dakar', owner_id: uid,
  })
  check('membre SN Boys', (await admin.from('org_members').upsert({
    org_id: org, profile_id: uid, role: 'owner',
  })).error)
  ok('organisation SN Boys (owner)')

  const club = await upsertBySlug('organizations', 'sn-boys-club-test', {
    kind: 'club', name: 'SN Boys Club Test', slug: 'sn-boys-club-test', city: 'Dakar', owner_id: uid,
  })
  check('membre du club de test', (await admin.from('org_members').upsert({
    org_id: club, profile_id: uid, role: 'owner',
  })).error)
  ok('club de test rattaché')

  // --- 3. Coupe SN Boys 2026 + ligue de test.
  const cup = await upsertBySlug('competitions', 'coupe-sn-boys-2026', {
    org_id: org, name: 'Coupe SN Boys 2026', slug: 'coupe-sn-boys-2026',
    kind: 'cup', visibility: 'private', created_by: uid,
  })
  check('organisateur de la coupe', (await admin.from('competition_staff').upsert(
    { competition_id: cup, profile_id: uid, role: 'organizer' },
    { onConflict: 'competition_id,profile_id,role' })).error)
  ok('Coupe SN Boys 2026 (organizer)')

  await upsertBySlug('competitions', 'ligue-test-sn-boys', {
    org_id: club, name: 'Ligue Test SN Boys', slug: 'ligue-test-sn-boys',
    kind: 'league', visibility: 'private', created_by: uid,
  })
  ok('ligue de test disponible')

  // --- 4. Équipes : manager + captain de SN Boys, joueur dans 2 équipes.
  const teamA = await upsertTeam('SN Boys A', org, uid)
  check('membre de SN Boys A', (await admin.from('team_members').upsert({
    team_id: teamA, profile_id: uid, roles: ['manager', 'captain'], shirt_number: 10,
  })).error)
  ok('équipe SN Boys A : manager + captain')

  const teamB = await upsertTeam('SN Boys Loisir', org, uid)
  check('membre de SN Boys Loisir', (await admin.from('team_members').upsert({
    team_id: teamB, profile_id: uid, roles: [], shirt_number: 7,
  })).error)
  ok('équipe SN Boys Loisir : joueur simple (2e équipe)')

  // --- 5. camera_operator + scorer sur la coupe.
  check('staff de la coupe', (await admin.from('competition_staff').upsert([
    { competition_id: cup, profile_id: uid, role: 'camera_operator' },
    { competition_id: cup, profile_id: uid, role: 'scorer' },
  ], { onConflict: 'competition_id,profile_id,role' })).error)
  ok('camera_operator + scorer sur la coupe')

  // --- 6. Dotation de crédits (traçable).
  const { data: existing, error: creditsError } = await admin.from('credits_ledger')
    .select('id').eq('owner_id', uid).eq('reason', 'dotation_admin').limit(1)
  check('lecture des dotations', creditsError)
  if (!existing?.length) {
    check('dotation admin', (await admin.from('credits_ledger').insert({
      owner_id: uid, delta: 1000, reason: 'dotation_admin',
    })).error)
    ok('dotation de 1 000 crédits (dotation_admin)')
  } else {
    ok('dotation déjà présente, inchangée')
  }

  // --- 7. Trois comptes de démonstration [SEED].
  for (const d of DEMO) {
    if (await findUserId(d.email)) continue
    const { error } = await admin.auth.admin.createUser({
      email: d.email, password: `D!a1${randomBytes(24).toString('base64url')}`, email_confirm: true,
      user_metadata: { display_name: d.name },
    })
    check('création du compte de démonstration', error)
  }
  ok('3 comptes démo @seed.sunu-match.test (purgeables via scripts/purge-seed.ts)')

  // --- Équipe de la coupe : SN Boys A inscrite.
  check('inscription de SN Boys A à la coupe', (await admin.from('competition_teams').upsert(
    { competition_id: cup, team_id: teamA, status: 'confirmed' },
    { onConflict: 'competition_id,team_id' })).error)

  console.log('\nBootstrap terminé. Rôles du compte :')
  console.log('  super_admin · owner SN Boys · owner club test · organizer Coupe SN Boys 2026')
  console.log('  manager+captain SN Boys A · joueur SN Boys Loisir · camera_operator+scorer (coupe)')
}

/** Retrouve un utilisateur par e-mail (auth). */
async function findUserId(email: string): Promise<string | null> {
  let page = 1
  while (page > 0) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw new Error(`recherche du compte : ${error.message}`)
    const found = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())
    if (found) return found.id
    page = data.nextPage ?? 0
  }
  return null
}

/** Insère ou retrouve une ligne par son slug. */
async function upsertBySlug(table: 'organizations' | 'competitions', slug: string, row: Record<string, unknown>): Promise<string> {
  const { data: found, error: lookupError } = await admin.from(table).select('id').eq('slug', slug).maybeSingle()
  check(`recherche ${table} ${slug}`, lookupError)
  if (found) return found.id
  const { data, error } = await admin.from(table).insert(row).select('id').single()
  if (error) throw new Error(`${table} ${slug} : ${error.message}`)
  return data!.id
}

/** Insère ou retrouve une équipe par son nom dans l'organisation. */
async function upsertTeam(name: string, orgId: string, uid: string): Promise<string> {
  const { data: found, error: lookupError } = await admin.from('teams')
    .select('id').eq('org_id', orgId).eq('name', name).maybeSingle()
  check(`recherche teams ${name}`, lookupError)
  if (found) return found.id
  const { data, error } = await admin.from('teams')
    .insert({ org_id: orgId, name, kind: 'fixed', created_by: uid }).select('id').single()
  if (error) throw new Error(`teams ${name} : ${error.message}`)
  return data!.id
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1) })
