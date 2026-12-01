/**
 * scripts/seed.ts — Données de démonstration (sprint 1b)
 *
 * Peuple la base avec un terrain de jeu réaliste :
 *   2 organisations, 4 équipes, 30 joueurs (25 comptes + 5 invités),
 *   dont 3 mineurs, et 3 matchs de formats différents (11v11, 8v8, 5v5).
 *
 * Prérequis : migrations 0001 à 0005 appliquées, et dans .env :
 *   VITE_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY (clé serveur, JAMAIS commitée).
 *
 * Exécution :  node scripts/seed.ts     (Node >= 22.6 exécute le TS directement)
 *
 * Le script est rejouable : les comptes déjà créés sont réutilisés, et les
 * entités portant le préfixe de démonstration sont supprimées puis recréées.
 */
import { createClient } from '@supabase/supabase-js'
import { existsSync, readFileSync } from 'node:fs'

// ---------- Configuration (.env à la racine, sans dépendance dotenv) ----------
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

// Client service_role : contourne la RLS. Usage local uniquement.
const db = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } })

const PASSWORD = 'Sunu-Demo-2026!'
const TAG = '[SEED]' // préfixe de toutes les entités créées ici : reconnaissables et purgeables
const YEAR = new Date().getFullYear()

function fail(step: string, error: { message: string } | null): void {
  if (error) {
    console.error(`ÉCHEC à l'étape « ${step} » : ${error.message}`)
    process.exit(1)
  }
}

// ---------- 25 comptes joueurs (idempotent : réutilisés s'ils existent) ----------
async function ensureUsers(): Promise<string[]> {
  const { data: list, error: listErr } = await db.auth.admin.listUsers({ perPage: 1000 })
  fail('listUsers', listErr)
  const existing = new Map((list?.users ?? []).map((u) => [u.email, u.id]))

  const ids: string[] = []
  for (let i = 1; i <= 25; i++) {
    const email = `seed-joueur-${String(i).padStart(2, '0')}@seed.sunu-match.test`
    const found = existing.get(email)
    if (found) {
      ids.push(found)
      continue
    }
    const { data, error } = await db.auth.admin.createUser({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: `${TAG} Joueur ${i}` },
    })
    if (error) throw new Error(`createUser ${email} : ${error.message}`)
    ids.push(data.user.id)
  }
  return ids
}

// ---------- Programme principal ----------
async function main(): Promise<void> {
  console.log('1/5 · comptes joueurs…')
  const players = await ensureUsers()

  // Trois mineurs parmi les 25 : les 3 derniers (U17).
  const minors = players.slice(22)
  for (const uid of minors) {
    fail('birth_year mineur', (await db.from('profiles').update({ birth_year: YEAR - 16 }).eq('id', uid)).error)
  }

  console.log('2/5 · nettoyage des anciennes données de démonstration…')
  const { data: oldOrgs } = await db.from('organizations').select('id').ilike('name', `${TAG} %`)
  const oldOrgIds = (oldOrgs ?? []).map((o) => o.id)
  if (oldOrgIds.length > 0) {
    await db.from('matches').delete().in('owner_org_id', oldOrgIds)
  }
  // Les matchs sans organisation (ex. 5v5) appartiennent directement à un compte seed.
  await db.from('matches').delete().in('owner_id', players)
  if (oldOrgIds.length > 0) {
    await db.from('teams').delete().in('org_id', oldOrgIds)
    await db.from('organizations').delete().in('id', oldOrgIds)
  }

  console.log('3/5 · organisations et équipes…')
  const { data: orgA, error: eOrgA } = await db.from('organizations')
    .insert({ kind: 'club', name: `${TAG} ASC Dakar Étoile`, slug: `demo-asc-dakar-etoile`, city: 'Dakar', owner_id: players[0] })
    .select('id').single()
  fail('organisation A', eOrgA)
  const { data: orgB, error: eOrgB } = await db.from('organizations')
    .insert({ kind: 'academy', name: `${TAG} Académie Sunu Foot`, slug: `demo-academie-sunu-foot`, city: 'Thiès', owner_id: players[1] })
    .select('id').single()
  fail('organisation B', eOrgB)

  for (const [org, owner] of [[orgA!.id, players[0]], [orgB!.id, players[1]]] as const) {
    fail('org_members', (await db.from('org_members').insert({ org_id: org, profile_id: owner, role: 'owner' })).error)
  }

  const teamDefs = [
    { org: orgA!.id, name: `${TAG} Seniors A`, players: players.slice(0, 11) },
    { org: orgA!.id, name: `${TAG} Seniors B`, players: players.slice(11, 19) },
    { org: orgB!.id, name: `${TAG} U17`, players: players.slice(19, 25) }, // contient les 3 mineurs
    { org: orgB!.id, name: `${TAG} Loisirs`, players: players.slice(4, 9) },
  ]
  const teamIds: string[] = []
  for (const t of teamDefs) {
    const { data: team, error } = await db.from('teams')
      .insert({ org_id: t.org, name: t.name, kind: 'fixed', created_by: players[0] })
      .select('id').single()
    fail(`équipe ${t.name}`, error)
    teamIds.push(team!.id)
    const members = t.players.map((pid, i) => ({ team_id: team!.id, profile_id: pid, shirt_number: i + 1 }))
    fail(`membres ${t.name}`, (await db.from('team_members').insert(members)).error)
  }

  // Consentement parental pour 2 des 3 mineurs : le 3e sert à tester le refus.
  console.log('4/5 · consentements et matchs…')
  for (const uid of minors.slice(0, 2)) {
    fail('consentement mineur', (await db.from('consents').upsert({
      profile_id: uid, kind: 'minor_guardian', granted: true,
      guardian_name: `${TAG} Représentant`, guardian_contact: '+221770000000',
    }, { onConflict: 'profile_id,kind' })).error)
  }

  // Trois matchs de formats différents. Principe produit n°3 : la composition
  // est saisie PAR MATCH, pas déduite de l'effectif du club. Les 5 invités
  // (guest_name, sans compte) complètent les petits formats.
  const GUESTS = [`${TAG} Invité Moussa`, `${TAG} Invité Pape`, `${TAG} Invité Awa`, `${TAG} Invité Ibra`, `${TAG} Invité Fatou`]
  const matchDefs = [
    { format: '11v11', status: 'ready', org: orgA!.id, a: teamIds[0], b: teamIds[1], aPlayers: players.slice(0, 11), bPlayers: players.slice(11, 19), scoreA: 3, scoreB: 2 },
    { format: '8v8', status: 'uploaded', org: orgB!.id, a: teamIds[2], b: null, aPlayers: players.slice(19, 25), bPlayers: players.slice(0, 6), scoreA: 1, scoreB: 1 },
    { format: '5v5', status: 'recording', org: null, a: null, b: null, aPlayers: players.slice(4, 7), bPlayers: players.slice(7, 10), scoreA: 0, scoreB: 0 },
  ]

  let guestIdx = 0
  for (const m of matchDefs) {
    const { data: match, error } = await db.from('matches').insert({
      owner_id: players[0], owner_org_id: m.org, format: m.format, status: m.status,
      visibility: m.format === '5v5' ? 'link' : 'team',
      score_a: m.scoreA, score_b: m.scoreB, score_source: 'manual',
      kickoff_at: new Date(Date.now() - 7 * 86_400_000).toISOString(),
    }).select('id').single()
    fail(`match ${m.format}`, error)
    const mid = match!.id

    const { data: sides, error: eSides } = await db.from('match_teams').insert([
      { match_id: mid, side: 'A', team_id: m.a, label: 'Équipe A', score: m.scoreA },
      { match_id: mid, side: 'B', team_id: m.b, label: 'Équipe B', score: m.scoreB },
    ]).select('id, side')
    fail(`match_teams ${m.format}`, eSides)
    const sideA = (sides ?? []).find((s) => s.side === 'A')!.id
    const sideB = (sides ?? []).find((s) => s.side === 'B')!.id

    const lineup: Record<string, unknown>[] = []
    m.aPlayers.forEach((pid, i) =>
      lineup.push({ match_id: mid, match_team_id: sideA, profile_id: pid, shirt_number: i + 1, role: i === 0 ? 'gk' : 'player' }))
    m.bPlayers.forEach((pid, i) =>
      lineup.push({ match_id: mid, match_team_id: sideB, profile_id: pid, shirt_number: i + 1, role: i === 0 ? 'gk' : 'player' }))

    // Compléter à l'effectif du format avec des invités.
    const size = parseInt(m.format.split('v')[0], 10)
    for (const [side, count] of [[sideA, m.aPlayers.length], [sideB, m.bPlayers.length]] as const) {
      for (let i = count; i < size && guestIdx < GUESTS.length; i++, guestIdx++) {
        // role explicite : PostgREST aligne les lignes d'un insert groupé sur
        // l'union des clés — une clé absente devient null, pas la valeur par défaut.
        lineup.push({ match_id: mid, match_team_id: side, guest_name: GUESTS[guestIdx], shirt_number: i + 1, role: 'player' })
      }
    }
    fail(`composition ${m.format}`, (await db.from('match_lineups').insert(lineup)).error)
  }

  console.log('5/5 · terminé.')
  console.log('')
  console.log('Données de démonstration en place :')
  console.log('  2 organisations, 4 équipes, 25 comptes + 5 invités (30 joueurs), 3 mineurs')
  console.log('  3 matchs : 11v11 (prêt), 8v8 (vidéo reçue), 5v5 (en cours, partagé par lien)')
  console.log(`  Connexion de test : seed-joueur-01@seed.sunu-match.test / ${PASSWORD}`)
}

main().catch((e) => {
  console.error('Échec inattendu :', e)
  process.exit(1)
})
