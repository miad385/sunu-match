/**
 * tests/rls-roles.spec.ts — Rôles, escalade, mode admin (sprint 2, phase B)
 *
 * Couvre le mandat et les décisions validées A–G de
 * docs/12-roles-et-permissions.md :
 *   - super admin hors mode = tiers ; mode admin actif ; mode expiré ;
 *     activation journalisée dans audit_log ;
 *   - invitation expirée / révoquée / épuisée refusées ; acceptation
 *     légitime ; coach → owner refusé ; media de compétition → scorer refusé ;
 *   - manager lisant une équipe privée concurrente refusé ;
 *   - A : 2e capitaine refusé, union manager ∩ captain ;
 *   - B : capitaine propose 'assisted', validation de sa propre saisie
 *     refusée, amical validé à deux capitaines, scorer → referee ;
 *   - D : owner d'org hérite organizer, compétition sans org créable ;
 *   - E : soft delete (équipe → deleted_at, match de compétition →
 *     'cancelled' restant au calendrier, hors classement) ;
 *   - F : joueur lisant les stats d'un coéquipier non mineur ;
 *   - G : représentant légal lisant et révoquant le consentement.
 *
 * Les 33 assertions du sprint 1b dans tests/rls.spec.ts restent applicables
 * avec les migrations 0007+.
 *
 * Prérequis : migrations 0001 à 0010 appliquées, et dans .env :
 *   VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY
 * La clé service_role ne sert QU'aux fixtures ; tous les accès testés passent
 * par des clients soumis à la RLS.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { Upload } from 'tus-js-client'

// ---------------------------------------------------------------------------
// Configuration : lit .env à la racine du projet (pas de dépendance dotenv).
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
const ANON = env.VITE_SUPABASE_PUBLISHABLE_KEY
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY

const envReady = Boolean(URL && ANON && SERVICE)
if (!envReady) {
  console.warn(
    'tests/rls-roles.spec.ts ignorés : variables Supabase absentes — ' +
      'normal en CI, à ne pas ignorer en local'
  )
}
const describeDb = envReady ? describe : describe.skip

const safeUrl = URL ?? 'https://ci-sans-env.invalid'
const safeAnon = ANON ?? 'cle-absente-en-ci'
const safeService = SERVICE ?? 'cle-absente-en-ci'

/** Client d'administration : contourne la RLS. Uniquement pour les fixtures. */
const admin = createClient(safeUrl, safeService, {
  auth: { persistSession: false, autoRefreshToken: false },
})

/** Client soumis à la RLS, connecté comme l'utilisateur donné. */
async function clientAs(email: string, password: string): Promise<SupabaseClient> {
  const c = createClient(safeUrl, safeAnon, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await c.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`Connexion impossible pour ${email} : ${error.message}`)
  return c
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
// Préfixe propre à cette suite et identifiant unique par exécution.
const RUN = `rls-roles-${randomUUID()}`
const PASSWORD = 'Sunu-Roles-' + RUN + '!'
const T = 30_000 // délai par test : réseau sénégalais tolérant

const ROLES = [
  'owner', 'coach', 'invitee', 'capA', 'mateA', 'capB',
  'scorer', 'referee', 'commissioner', 'media', 'organizer',
  'superadmin', 'guardian', 'minor', 'orgadmin',
] as const
type RoleKey = (typeof ROLES)[number]

const EMAILS = Object.fromEntries(
  ROLES.map((r) => [r, `${RUN}-${r}@seed.sunu-match.test`])
) as Record<RoleKey, string>

const ids = {} as Record<RoleKey, string>
const clients = {} as Record<RoleKey, SupabaseClient>

const fx = {
  org: '', teamA: '', teamB: '', teamTemp: '',
  compOrgLess: '', compOrg: '',
  matchComp: '', matchFriendly: '', matchStanding: '',
  lineupMateA: '',
}

async function createUser(email: string, displayName: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { display_name: displayName },
  })
  if (error) throw new Error(`createUser ${email} : ${error.message}`)
  return data.user.id
}

beforeAll(async () => {
  if (!envReady) return
  // --- Comptes de test (le déclencheur handle_new_user crée les profils).
  for (const r of ROLES) ids[r] = await createUser(EMAILS[r], `Test ${r} ${RUN}`)
  await admin.from('profiles').update({ birth_year: new Date().getFullYear() - 15 }).eq('id', ids.minor)

  // --- Organisation : owner + coach (rôle élargi testé plus bas).
  const { data: org } = await admin.from('organizations')
    .insert({ kind: 'club', name: `Org Roles ${RUN}`, slug: `${RUN}-org`, owner_id: ids.owner })
    .select('id').single()
  fx.org = org!.id
  await admin.from('org_members').insert([
    { org_id: fx.org, profile_id: ids.owner, role: 'owner' },
    { org_id: fx.org, profile_id: ids.coach, role: 'coach' },
  ])

  // --- Équipe A publique : capA est manager ET capitaine, mateA joueur simple.
  const { data: teamA } = await admin.from('teams')
    .insert({ org_id: fx.org, name: `Équipe A ${RUN}`, kind: 'fixed', created_by: ids.owner })
    .select('id').single()
  fx.teamA = teamA!.id
  await admin.from('team_members').insert([
    { team_id: fx.teamA, profile_id: ids.capA, roles: ['manager', 'captain'] },
    { team_id: fx.teamA, profile_id: ids.mateA, roles: [] },
  ])

  // --- Équipe PRIVÉE : capB capitaine. Concurrente de A dans la compétition.
  const { data: teamB } = await admin.from('teams')
    .insert({ org_id: fx.org, name: `Équipe B ${RUN}`, kind: 'fixed',
              created_by: ids.owner, visibility: 'private' })
    .select('id').single()
  fx.teamB = teamB!.id
  await admin.from('team_members').insert({ team_id: fx.teamB, profile_id: ids.capB, roles: ['captain'] })

  // --- Clients authentifiés (soumis à la RLS) : nécessaires dès la fixture
  //     de la compétition sans organisation (créée par le client organizer).
  for (const r of ROLES) clients[r] = await clientAs(EMAILS[r], PASSWORD)

  // --- Compétition SANS organisation, créée par le client organizer
  //     (décision D : le déclencheur le fait organizer). Vérifiée en test D2.
  const { data: comp1, error: comp1Err } = await clients.organizer.from('competitions')
    .insert({ name: `Navétanes ${RUN}`, slug: `${RUN}-navetanes`, kind: 'navetanes', visibility: 'private' })
    .select('id').single()
  if (comp1Err) throw new Error(`Création compétition sans org : ${comp1Err.message}`)
  fx.compOrgLess = comp1!.id
  await admin.from('competition_staff').insert([
    { competition_id: fx.compOrgLess, profile_id: ids.scorer, role: 'scorer' },
    { competition_id: fx.compOrgLess, profile_id: ids.referee, role: 'referee' },
    { competition_id: fx.compOrgLess, profile_id: ids.commissioner, role: 'commissioner' },
    { competition_id: fx.compOrgLess, profile_id: ids.media, role: 'media' },
  ])
  await admin.from('competition_teams').insert([
    { competition_id: fx.compOrgLess, team_id: fx.teamA },
    { competition_id: fx.compOrgLess, team_id: fx.teamB },
  ])

  // --- Compétition rattachée à l'organisation (héritage owner → organizer).
  const { data: comp2 } = await admin.from('competitions')
    .insert({ org_id: fx.org, name: `Coupe ${RUN}`, slug: `${RUN}-coupe`, kind: 'cup', visibility: 'private' })
    .select('id').single()
  fx.compOrg = comp2!.id

  // --- Match de compétition (scorer saisit, referee valide).
  const { data: m1 } = await admin.from('matches')
    .insert({ competition_id: fx.compOrgLess, owner_id: ids.organizer,
              visibility: 'private', format: '11v11', status: 'ready' })
    .select('id').single()
  fx.matchComp = m1!.id
  await admin.from('match_teams').insert([
    { match_id: fx.matchComp, side: 'A', team_id: fx.teamA, label: 'A' },
    { match_id: fx.matchComp, side: 'B', team_id: fx.teamB, label: 'B' },
  ])

  // --- Match amical privé : capitaines des deux côtés, mateA coéquipier.
  const { data: m2 } = await admin.from('matches')
    .insert({ owner_id: ids.owner, owner_org_id: fx.org,
              visibility: 'private', format: '8v8', status: 'ready' })
    .select('id').single()
  fx.matchFriendly = m2!.id
  const { data: m2teams } = await admin.from('match_teams').insert([
    { match_id: fx.matchFriendly, side: 'A', team_id: fx.teamA, label: 'A' },
    { match_id: fx.matchFriendly, side: 'B', team_id: fx.teamB, label: 'B' },
  ]).select('id, side')
  const m2A = m2teams!.find((t) => t.side === 'A')!.id
  const m2B = m2teams!.find((t) => t.side === 'B')!.id
  await admin.from('match_lineups').insert([
    { match_id: fx.matchFriendly, match_team_id: m2A, profile_id: ids.capA },
    { match_id: fx.matchFriendly, match_team_id: m2B, profile_id: ids.capB },
  ])
  const { data: lm } = await admin.from('match_lineups')
    .insert({ match_id: fx.matchFriendly, match_team_id: m2A, profile_id: ids.mateA })
    .select('id').single()
  fx.lineupMateA = lm!.id
  await admin.from('player_match_stats')
    .insert({ match_id: fx.matchFriendly, lineup_id: fx.lineupMateA, goals: 2 })

  // --- Match de compétition pour le classement (décision E).
  const { data: m3 } = await admin.from('matches')
    .insert({ competition_id: fx.compOrg, owner_id: ids.owner, owner_org_id: fx.org,
              visibility: 'private', format: '11v11', status: 'ready' })
    .select('id').single()
  fx.matchStanding = m3!.id
  await admin.from('match_teams').insert([
    { match_id: fx.matchStanding, side: 'A', team_id: fx.teamA, label: 'A', score: 2 },
    { match_id: fx.matchStanding, side: 'B', team_id: fx.teamB, label: 'B', score: 1 },
  ])

  // --- Super admin plateforme (jamais par l'interface : fixture service_role).
  await admin.from('platform_roles').insert({ profile_id: ids.superadmin, role: 'super_admin' })

  // --- Représentant légal d'un mineur + consentement accordé (décision G).
  await admin.from('profile_guardians')
    .insert({ profile_id: ids.minor, guardian_id: ids.guardian })
  await admin.from('consents').insert({
    profile_id: ids.minor, kind: 'minor_guardian', granted: true,
    guardian_name: 'Tuteur Test', guardian_contact: '+221770000000',
  })
}, 180_000)

afterAll(async () => {
  if (!envReady) return
  // Nettoyage dans l'ordre des dépendances.
  await admin.from('invitations').delete().in('created_by', [ids.owner, ids.organizer])
  await admin.from('admin_sessions').delete().eq('profile_id', ids.superadmin)
  await admin.from('platform_roles').delete().eq('profile_id', ids.superadmin)
  await admin.from('profile_guardians').delete().eq('guardian_id', ids.guardian)
  await admin.from('consents').delete().eq('profile_id', ids.minor)
  await admin.from('matches').delete().in('id', [fx.matchComp, fx.matchFriendly, fx.matchStanding])
  await admin.from('competitions').delete().in('id', [fx.compOrgLess, fx.compOrg])
  await admin.from('teams').delete().in('id', [fx.teamA, fx.teamB, fx.teamTemp].filter(Boolean))
  await admin.from('organizations').delete().eq('id', fx.org)
  for (const r of ROLES) await admin.auth.admin.deleteUser(ids[r])
}, 120_000)

// ---------------------------------------------------------------------------
// MODE ADMIN — hors mode, le super admin est un tiers.
// ---------------------------------------------------------------------------
describeDb('Mode admin (sessions de 2 h, journalisées)', () => {
  test('le super admin HORS mode admin est un tiers (match privé invisible)', async () => {
    const { data } = await clients.superadmin.from('matches').select('id').eq('id', fx.matchFriendly)
    expect(data).toEqual([])
  }, T)

  test('le super admin EN mode admin lit le match privé', async () => {
    const { error: enErr } = await clients.superadmin.rpc('enable_admin_mode', { p_kind: 'admin' })
    expect(enErr).toBeNull()
    const { data } = await clients.superadmin.from('matches').select('id').eq('id', fx.matchFriendly)
    expect((data ?? []).length).toBe(1)
    await clients.superadmin.rpc('disable_admin_mode')
  }, T)

  test("l'activation du mode admin est écrite dans audit_log", async () => {
    const { data } = await admin.from('audit_log').select('id')
      .eq('actor', ids.superadmin).eq('action', 'admin_mode.enable')
    expect((data ?? []).length).toBeGreaterThanOrEqual(1)
  }, T)

  test('une session expirée ne vaut plus rien', async () => {
    const { data: session } = await clients.superadmin.rpc('enable_admin_mode', { p_kind: 'admin' })
    expect(typeof session).toBe('string')
    await admin.from('admin_sessions')
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', session)
    const { data } = await clients.superadmin.from('matches').select('id').eq('id', fx.matchFriendly)
    expect(data).toEqual([])
  }, T)
})

// ---------------------------------------------------------------------------
// INVITATIONS — jetons hachés, deux contrôles cumulatifs (décision C).
// ---------------------------------------------------------------------------
describeDb('Invitations (contrôle 1 : capacité · contrôle 2 : niveau)', () => {
  test("un coach ne peut pas inviter un owner (contrôle 1)", async () => {
    const { error } = await clients.coach.rpc('create_invitation', {
      p_scope_type: 'org', p_scope_id: fx.org, p_role: 'owner',
    })
    expect(error).not.toBeNull()
  }, T)

  test("un media de compétition ne peut pas inviter un scorer (contrôle 1)", async () => {
    const { error } = await clients.media.rpc('create_invitation', {
      p_scope_type: 'competition', p_scope_id: fx.compOrgLess, p_role: 'scorer',
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('contrôle 1')
  }, T)

  test('une invitation expirée est refusée', async () => {
    const { data: rows, error } = await clients.organizer.rpc('create_invitation', {
      p_scope_type: 'competition', p_scope_id: fx.compOrgLess, p_role: 'scorer',
    })
    expect(error).toBeNull()
    const inv = rows![0]
    await admin.from('invitations')
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', inv.id)
    const { error: accErr } = await clients.invitee.rpc('accept_invitation', { p_token: inv.token })
    expect(accErr).not.toBeNull()
    expect(accErr!.message).toContain('expirée')
  }, T)

  test('une invitation révoquée est refusée', async () => {
    const { data: rows } = await clients.organizer.rpc('create_invitation', {
      p_scope_type: 'competition', p_scope_id: fx.compOrgLess, p_role: 'scorer',
    })
    const inv = rows![0]
    const { error: revErr } = await clients.organizer.rpc('revoke_invitation', { p_invitation: inv.id })
    expect(revErr).toBeNull()
    const { error: accErr } = await clients.invitee.rpc('accept_invitation', { p_token: inv.token })
    expect(accErr).not.toBeNull()
    expect(accErr!.message).toContain('révoquée')
  }, T)

  test('une invitation épuisée est refusée ; la première acceptation donne le rôle', async () => {
    const { data: rows } = await clients.owner.rpc('create_invitation', {
      p_scope_type: 'org', p_scope_id: fx.org, p_role: 'member', p_max_uses: 1,
    })
    const inv = rows![0]
    const { error: ok } = await clients.invitee.rpc('accept_invitation', { p_token: inv.token })
    expect(ok).toBeNull()
    const { data: membership } = await clients.invitee.from('org_members')
      .select('role').eq('org_id', fx.org).eq('profile_id', ids.invitee)
    expect(membership?.[0]?.role).toBe('member')

    const { error: ko } = await clients.mateA.rpc('accept_invitation', { p_token: inv.token })
    expect(ko).not.toBeNull()
    expect(ko!.message).toContain('épuisée')
  }, T)
})

// ---------------------------------------------------------------------------
// Équipes privées — un concurrent ne lit pas l'effectif adverse.
// ---------------------------------------------------------------------------
describeDb('Équipes privées', () => {
  test("le manager d'une équipe ne lit pas l'équipe privée concurrente", async () => {
    const { data } = await clients.capA.from('teams').select('id').eq('id', fx.teamB)
    expect(data).toEqual([])
  }, T)
})

// ---------------------------------------------------------------------------
// Décision A — rôles text[], droits = UNION, un seul capitaine.
// ---------------------------------------------------------------------------
describeDb('A · rôles d’équipe en text[], union des droits', () => {
  test('un deuxième capitaine dans la même équipe est refusé', async () => {
    const { error } = await clients.owner.from('team_members')
      .update({ roles: ['captain'] })
      .eq('team_id', fx.teamA).eq('profile_id', ids.mateA)
    expect(error).not.toBeNull()
  }, T)

  test('un membre manager + captain cumule les deux rôles (union)', async () => {
    const { data: isManager } = await clients.capA.rpc('has_role', {
      p_scope_type: 'team', p_scope_id: fx.teamA, p_roles: ['manager'],
    })
    const { data: isCaptain } = await clients.capA.rpc('has_role', {
      p_scope_type: 'team', p_scope_id: fx.teamA, p_roles: ['captain'],
    })
    expect(isManager).toBe(true)
    expect(isCaptain).toBe(true)
  }, T)
})

// ---------------------------------------------------------------------------
// Décision B — hiérarchie du score et confirmations.
// ---------------------------------------------------------------------------
describeDb('B · score : validated > manual > assisted > auto', () => {
  test("le capitaine propose un score de qualité 'assisted'", async () => {
    const { data, error } = await clients.capA.rpc('propose_score', {
      p_match: fx.matchFriendly, p_score_a: 3, p_score_b: 1,
    })
    expect(error).toBeNull()
    expect(data).toBe('assisted')
    const { data: m } = await admin.from('matches')
      .select('score_source, score_set_by').eq('id', fx.matchFriendly).single()
    expect(m!.score_source).toBe('assisted')
    expect(m!.score_set_by).toBe(ids.capA)
  }, T)

  test('on ne valide jamais sa propre saisie', async () => {
    const { data: proposed } = await clients.owner.rpc('propose_score', {
      p_match: fx.matchFriendly, p_score_a: 4, p_score_b: 2,
    })
    expect(proposed).toBe('manual') // owner a les droits d'écriture
    const { error } = await clients.owner.rpc('validate_score', {
      p_match: fx.matchFriendly, p_score_a: 4, p_score_b: 2,
    })
    expect(error).not.toBeNull()
    expect(error!.message).toContain('propre saisie')
  }, T)

  test("un amical est 'validated' quand un capitaine de CHAQUE côté confirme", async () => {
    await clients.capA.rpc('propose_score', { p_match: fx.matchFriendly, p_score_a: 2, p_score_b: 0 })
    const { data, error } = await clients.capB.rpc('propose_score', {
      p_match: fx.matchFriendly, p_score_a: 2, p_score_b: 0,
    })
    expect(error).toBeNull()
    expect(data).toBe('validated')
    const { data: m } = await admin.from('matches')
      .select('score_source, score_a, score_b').eq('id', fx.matchFriendly).single()
    expect(m!.score_source).toBe('validated')
    expect(m!.score_a).toBe(2)
    expect(m!.score_b).toBe(0)
  }, T)

  test('le scorer de la compétition saisit, le referee valide', async () => {
    const { data: proposed, error: pErr } = await clients.scorer.rpc('propose_score', {
      p_match: fx.matchComp, p_score_a: 1, p_score_b: 0,
    })
    expect(pErr).toBeNull()
    expect(proposed).toBe('manual')
    const { data: validated, error: vErr } = await clients.referee.rpc('validate_score', {
      p_match: fx.matchComp, p_score_a: 1, p_score_b: 0,
    })
    expect(vErr).toBeNull()
    expect(validated).toBe(true)
    const { data: m } = await admin.from('matches')
      .select('score_source').eq('id', fx.matchComp).single()
    expect(m!.score_source).toBe('validated')
  }, T)
})

// ---------------------------------------------------------------------------
// Décision D — héritage organisation → compétition, compétition sans org.
// ---------------------------------------------------------------------------
describeDb('D · héritage et compétitions sans organisation', () => {
  test("l'owner de l'organisation hérite des droits organizer sur ses compétitions", async () => {
    const { data } = await clients.owner.rpc('has_role', {
      p_scope_type: 'competition', p_scope_id: fx.compOrg, p_roles: ['organizer'],
    })
    expect(data).toBe(true)
  }, T)

  test('une compétition sans organisation est créable et son créateur est organizer', async () => {
    const { data } = await clients.organizer.from('competitions').select('id').eq('id', fx.compOrgLess)
    expect((data ?? []).length).toBe(1)
    const { data: isOrganizer } = await clients.organizer.rpc('has_role', {
      p_scope_type: 'competition', p_scope_id: fx.compOrgLess, p_roles: ['organizer'],
    })
    expect(isOrganizer).toBe(true)
  }, T)
})

// ---------------------------------------------------------------------------
// Décision E — suppression logique.
// ---------------------------------------------------------------------------
describeDb('E · suppression logique', () => {
  test("supprimer une équipe renseigne deleted_at et la masque", async () => {
    const { data: t } = await clients.owner.from('teams')
      .insert({ org_id: fx.org, name: `Éphémère ${RUN}`, kind: 'adhoc', created_by: ids.owner })
      .select('id').single()
    fx.teamTemp = t!.id
    const { error } = await clients.owner.rpc('soft_delete_team', { p_team: fx.teamTemp })
    expect(error).toBeNull()
    const { data } = await clients.owner.from('teams').select('id').eq('id', fx.teamTemp)
    expect(data).toEqual([])
  }, T)

  test("un match de compétition supprimé passe à 'cancelled' et reste au calendrier", async () => {
    const { data, error } = await clients.owner.rpc('soft_delete_match', { p_match: fx.matchStanding })
    expect(error).toBeNull()
    expect(data).toBe('cancelled')
    const { data: m } = await clients.owner.from('matches')
      .select('status').eq('id', fx.matchStanding).single()
    expect(m!.status).toBe('cancelled')
  }, T)

  test('un match annulé sort du classement', async () => {
    // Le match matchStanding (2-1 pour A) vient d'être annulé au test
    // précédent : le classement de la compétition doit être vide.
    const { data, error } = await clients.owner.from('standings')
      .select('*').eq('competition_id', fx.compOrg)
    expect(error).toBeNull()
    expect(data).toEqual([])
  }, T)
})

// ---------------------------------------------------------------------------
// Décision F — stats de l'équipe lisibles par le joueur membre.
// ---------------------------------------------------------------------------
describeDb('F · stats des coéquipiers', () => {
  test("le joueur lit les stats d'un coéquipier non mineur", async () => {
    const { data, error } = await clients.capA.from('player_match_stats')
      .select('match_id').eq('match_id', fx.matchFriendly).eq('lineup_id', fx.lineupMateA)
    expect(error).toBeNull()
    expect((data ?? []).length).toBe(1)
  }, T)
})

// ---------------------------------------------------------------------------
// Décision G — représentant légal.
// ---------------------------------------------------------------------------
describeDb('G · représentant légal du mineur', () => {
  test("le représentant lit le consentement de l'enfant", async () => {
    const { data, error } = await clients.guardian.from('consents')
      .select('id').eq('profile_id', ids.minor)
    expect(error).toBeNull()
    expect((data ?? []).length).toBe(1)
  }, T)

  test("le représentant révoque le consentement de l'enfant", async () => {
    const { error } = await clients.guardian.from('consents')
      .update({ granted: false, revoked_at: new Date().toISOString() })
      .eq('profile_id', ids.minor).eq('kind', 'minor_guardian')
    expect(error).toBeNull()
    const { data } = await admin.from('consents')
      .select('revoked_at').eq('profile_id', ids.minor).eq('kind', 'minor_guardian').single()
    expect(data!.revoked_at).not.toBeNull()
  }, T)
})

describeDb('D-13 · signature des segments privés', () => {
  let matchId: string | undefined
  let path: string | undefined

  beforeAll(async () => {
  if (!envReady) return
    const { error: membershipError } = await admin.from('org_members').insert({
      org_id: fx.org, profile_id: ids.orgadmin, role: 'admin',
    })
    if (membershipError) throw membershipError
    const { data: match, error: matchError } = await admin.from('matches').insert({
      owner_id: ids.owner, owner_org_id: fx.org, competition_id: fx.compOrgLess,
      visibility: 'private', format: '11v11',
    }).select('id').single()
    if (matchError) throw matchError
    matchId = match.id

    const { data: team, error: teamError } = await admin.from('match_teams').insert({
      match_id: matchId, team_id: fx.teamA, side: 'A', label: 'Équipe de test',
    }).select('id').single()
    if (teamError) throw teamError
    const { error: lineupError } = await admin.from('match_lineups').insert({
      match_id: matchId, match_team_id: team.id, profile_id: ids.capA,
    })
    if (lineupError) throw lineupError

    const { data: recording, error: recordingError } = await clients.owner.from('recordings').insert({
      match_id: matchId, source: 'phone_app', status: 'uploading',
    }).select('id').single()
    if (recordingError) throw recordingError
    path = `${matchId}/${recording.id}/${RUN}.mp4`

    const { data } = await clients.owner.auth.getSession()
    const token = data.session?.access_token
    if (!token) throw new Error('Session du propriétaire synthétique absente')
    const payload = Buffer.from('Segment synthétique, sans image ni piste audio', 'utf8')
    await new Promise<void>((resolve, reject) => {
      const upload = new Upload(payload, {
        endpoint: `${safeUrl}/storage/v1/upload/resumable`,
        headers: { authorization: `Bearer ${token}` },
        metadata: { bucketName: 'segments', objectName: path!, contentType: 'video/mp4' },
        uploadDataDuringCreation: true,
        chunkSize: 6 * 1024 * 1024,
        onSuccess: resolve,
        onError: reject,
      })
      upload.start()
    })
    const { error: segmentError } = await clients.owner.from('recording_segments').upsert({
      recording_id: recording.id, idx: 0, uploaded: true, uri: `segments/${path}`, bytes: payload.length,
    }, { onConflict: 'recording_id,idx' }).select('id').single()
    if (segmentError) throw segmentError
  }, T)

  afterAll(async () => {
  if (!envReady) return
    if (path) {
      const { error } = await admin.storage.from('segments').remove([path])
      if (error) throw error
    }
    if (matchId) {
      const { error } = await admin.from('matches').delete().eq('id', matchId)
      if (error) throw error
    }
  }, T)

  test.each([
    ['owner', 'propriétaire du match'],
    ['orgadmin', 'admin de l’organisation propriétaire'],
    ['organizer', 'organizer de la compétition du match'],
  ] as const)('autorise %s (%s)', async (role) => {
    const access = await clients[role].rpc('can_write_match', { p_match: matchId! })
    expect(access.error).toBeNull()
    expect(access.data).toBe(true)
    const result = await clients[role].storage.from('segments').createSignedUrl(path!, 3_600)
    expect(result.error).toBeNull()
    expect(Boolean(result.data?.signedUrl)).toBe(true)
  }, T)

  test.each([
    ['capA', 'joueur aligné'],
    ['mateA', 'membre simple de l’équipe, non aligné'],
    ['guardian', 'compte sans lien avec ce match'],
  ] as const)('refuse %s (%s)', async (role) => {
    const access = await clients[role].rpc('can_write_match', { p_match: matchId! })
    expect(access.error).toBeNull()
    expect(access.data).toBe(false)
    const result = await clients[role].storage.from('segments').createSignedUrl(path!, 3_600)
    expect(Boolean(result.error)).toBe(true)
    expect(Boolean(result.data?.signedUrl)).toBe(false)
  }, T)
})

describeDb('0025 · Fermeture usurpation tuteur légal', () => {
  test("un tiers authentifié ne peut plus s'auto-déclarer tuteur d'un mineur", async () => {
    const { error } = await clients.coach
      .from('profile_guardians')
      .insert({ profile_id: ids.minor, guardian_id: ids.coach })
    expect(error).not.toBeNull()
    expect(error!.code).toBe('42501')

    const { data: leakedProfile } = await clients.coach
      .from('profiles')
      .select('id, phone')
      .eq('id', ids.minor)
    expect(leakedProfile).toEqual([])
  }, T)

  test('le lien tuteur passe par invitation signée créée par le titulaire du profil', async () => {
    const bad = await clients.invitee.rpc('accept_guardian_invitation', { p_token: 'jeton-invalide' })
    expect(bad.error).not.toBeNull()

    const { data: invRows, error: invErr } = await clients.minor.rpc('create_guardian_invitation', { p_ttl_hours: 24 })
    expect(invErr).toBeNull()
    const token = (invRows as Array<{ token: string }>)?.[0]?.token
    expect(typeof token).toBe('string')

    const { data: acceptedProfileId, error: accErr } = await clients.invitee.rpc('accept_guardian_invitation', {
      p_token: token,
    })
    expect(accErr).toBeNull()
    expect(acceptedProfileId).toBe(ids.minor)

    await admin.from('profile_guardians').delete().eq('profile_id', ids.minor).eq('guardian_id', ids.invitee)
    await admin.from('guardian_invitations').delete().eq('profile_id', ids.minor)
  }, T)
})
