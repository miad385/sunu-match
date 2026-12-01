/**
 * scripts/purge-seed.ts — Supprime TOUTES les données de démonstration.
 *
 * Cible uniquement ce qui est reconnaissable comme seed, et rien d'autre :
 *   - les comptes dont l'e-mail finit par @seed.sunu-match.test
 *   - les organisations dont le nom commence par « [SEED]  »
 *   - les équipes de ces organisations et les matchs de ces organisations
 *     ou possédés par ces comptes (cascades : compositions, événements, stats…)
 *
 * Exécution :  node scripts/purge-seed.ts
 * Termine en vérifiant qu'il ne reste aucune donnée seed (compteurs à 0).
 */
import { createClient } from '@supabase/supabase-js'
import { existsSync, readFileSync } from 'node:fs'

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

const SEED_DOMAIN = '@seed.sunu-match.test'
const SEED_PREFIX = '[SEED] %'

function fail(step: string, error: { message: string } | null): void {
  if (error) {
    console.error(`ÉCHEC à l'étape « ${step} » : ${error.message}`)
    process.exit(1)
  }
}

async function main(): Promise<void> {
  // --- 1. Identifier les comptes seed (pagination par précaution).
  const seedUserIds: string[] = []
  let page = 1
  for (;;) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
    fail('listUsers', error)
    for (const u of data?.users ?? []) {
      if (u.email?.endsWith(SEED_DOMAIN)) seedUserIds.push(u.id)
    }
    if (!data || data.users.length < 1000) break
    page++
  }

  // --- 2. Identifier les organisations seed.
  const { data: orgs, error: eOrgs } = await db.from('organizations').select('id').ilike('name', SEED_PREFIX)
  fail('organizations', eOrgs)
  const orgIds = (orgs ?? []).map((o) => o.id)

  console.log(`Données seed trouvées : ${seedUserIds.length} comptes, ${orgIds.length} organisations`)

  // --- 3. Supprimer dans l'ordre des dépendances.
  //    matches.owner_org_id et matches.owner_id ont « on delete set null » :
  //    il faut supprimer les matchs AVANT les organisations et les comptes.
  if (orgIds.length > 0) {
    fail('matches des organisations', (await db.from('matches').delete().in('owner_org_id', orgIds)).error)
  }
  if (seedUserIds.length > 0) {
    fail('matches des comptes', (await db.from('matches').delete().in('owner_id', seedUserIds)).error)
  }
  if (orgIds.length > 0) {
    fail('teams', (await db.from('teams').delete().in('org_id', orgIds)).error)
    fail('organizations', (await db.from('organizations').delete().in('id', orgIds)).error)
  }
  // Supprimer un compte auth cascade sur profiles → consents, crédits, abonnements.
  for (const uid of seedUserIds) {
    fail(`deleteUser ${uid}`, (await db.auth.admin.deleteUser(uid)).error)
  }

  // --- 4. Vérification : plus rien ne doit porter la marque du seed.
  const { data: restOrgs } = await db.from('organizations').select('id').ilike('name', SEED_PREFIX)
  let restUsers = 0
  page = 1
  for (;;) {
    const { data } = await db.auth.admin.listUsers({ page, perPage: 1000 })
    restUsers += (data?.users ?? []).filter((u) => u.email?.endsWith(SEED_DOMAIN)).length
    if (!data || data.users.length < 1000) break
    page++
  }

  console.log(`Après purge : organisations seed restantes = ${(restOrgs ?? []).length}, comptes seed restants = ${restUsers}`)
  if ((restOrgs ?? []).length > 0 || restUsers > 0) {
    console.error('PURGE INCOMPLÈTE')
    process.exit(1)
  }
  console.log('Purge complète ✓')
}

main().catch((e) => {
  console.error('Échec inattendu :', e)
  process.exit(1)
})
