/**
 * tests/rls-capture-c8.spec.ts — Migration 0019 (D-25 + D-23)
 *
 * Couvre, contre la vraie base :
 *   - recordings.capture_profile : seules les 5 valeurs du profil passent,
 *     la colonne reste facultative (NULL) ;
 *   - pitch_calibrations : stratégies 'polygon' (héritée C7), 'far_line' et
 *     'none', avec validation des formes selon la stratégie ;
 *   - une far_line d'un seul point est refusée, même en service_role ;
 *   - les contours C7 ('polygon') restent insérables et lisibles tels quels ;
 *   - un joueur sans droit ne peut pas écrire la calibration (rappel RLS) ;
 *   - les limites latérales : 0 à 2 lignes, chacune avec un côté valide.
 *
 * Prérequis : migrations 0001 à 0019 appliquées, et dans .env :
 *   VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY
 * La clé service_role ne sert QU'aux fixtures ; les accès testés passent par
 * des clients soumis à la RLS.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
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
const ANON = env.VITE_SUPABASE_PUBLISHABLE_KEY
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY

const envReady = Boolean(URL && ANON && SERVICE)
if (!envReady) {
  console.warn(
    'tests/rls-capture-c8.spec.ts ignorés : variables Supabase absentes — ' +
      'normal en CI, à ne pas ignorer en local'
  )
}
const describeDb = envReady ? describe : describe.skip

const safeUrl = URL ?? 'https://ci-sans-env.invalid'
const safeAnon = ANON ?? 'cle-absente-en-ci'
const safeService = SERVICE ?? 'cle-absente-en-ci'

/** Client d'administration : contourne la RLS. Fixtures uniquement. */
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

const RUN = `rls-capture-c8-${randomUUID()}`
const PASSWORD = 'Sunu-Capture-' + RUN + '!'
const T = 30_000

const EMAILS = {
  owner: `${RUN}-owner@seed.sunu-match.test`,
  player: `${RUN}-player@seed.sunu-match.test`,
}
const ids = { owner: '', player: '' }
const clients = {} as Record<'owner' | 'player', SupabaseClient>
const fx = { match: '' }

const VALID_POLYGON = [[0.1, 0.2], [0.9, 0.2], [0.9, 0.8], [0.1, 0.8]]
const VALID_FAR_LINE = [[0.05, 0.35], [0.5, 0.3], [0.95, 0.35]]
const VALID_SIDE_LINES = [
  { points: [[0.05, 0.35], [0.02, 0.9]], side: 'right' },
  { points: [[0.95, 0.35], [0.98, 0.9]], side: 'left' },
]

/** Crée un enregistrement prêt. */
async function makeRecording(): Promise<string> {
  const { data, error } = await admin.from('recordings')
    .insert({ match_id: fx.match, status: 'ready', proxy_uri: 'proxies/x/y/proxy.mp4' })
    .select('id').single()
  if (error) throw new Error(`Fixture recording : ${error.message}`)
  return data!.id
}

beforeAll(async () => {
  if (!envReady) return
  for (const k of ['owner', 'player'] as const) {
    const { data, error } = await admin.auth.admin.createUser({
      email: EMAILS[k], password: PASSWORD, email_confirm: true,
      user_metadata: { display_name: `Test ${k} ${RUN}` },
    })
    if (error) throw new Error(`createUser ${k} : ${error.message}`)
    ids[k] = data.user.id
    clients[k] = await clientAs(EMAILS[k], PASSWORD)
  }
  const { data: m, error: mErr } = await admin.from('matches')
    .insert({ owner_id: ids.owner, visibility: 'private', format: '8v8', status: 'ready' })
    .select('id').single()
  if (mErr) throw new Error(`Fixture match : ${mErr.message}`)
  fx.match = m!.id
}, 120_000)

afterAll(async () => {
  if (!envReady) return
  await admin.from('jobs').delete().eq('match_id', fx.match)
  await admin.from('recordings').delete().eq('match_id', fx.match)
  await admin.from('matches').delete().eq('id', fx.match)
  await admin.auth.admin.deleteUser(ids.owner)
  await admin.auth.admin.deleteUser(ids.player)
}, 120_000)

// ---------------------------------------------------------------------------
// D-25 : capture_profile — la réponse « Comment as-tu filmé ? »
// ---------------------------------------------------------------------------
describeDb('C8 · recordings.capture_profile : 5 valeurs, facultatif', () => {
  test('les 5 valeurs du profil sont acceptées', async () => {
    const recId = await makeRecording()
    for (const profile of ['fixed_wide', 'handheld', 'closed', 'multi_cam', 'unknown']) {
      const { error } = await clients.owner.from('recordings')
        .update({ capture_profile: profile }).eq('id', recId)
      expect(error, `profil ${profile}`).toBeNull()
    }
  }, T)

  test('une valeur hors liste est refusée, NULL reste possible', async () => {
    const recId = await makeRecording()
    const { error: bad } = await admin.from('recordings')
      .update({ capture_profile: 'drone_gps' }).eq('id', recId)
    expect(bad).not.toBeNull()
    // Facultatif : la colonne accepte NULL (question « en un geste », jamais bloquante).
    const { data, error } = await admin.from('recordings')
      .update({ capture_profile: null }).eq('id', recId).select('capture_profile').single()
    expect(error).toBeNull()
    expect(data?.capture_profile).toBeNull()
  }, T)
})

// ---------------------------------------------------------------------------
// D-23/D-25 : stratégies de délimitation et validation des formes.
// ---------------------------------------------------------------------------
describeDb('C8 · pitch_calibrations : stratégies et formes', () => {
  test("héritage C7 : un contour seul reste insérable, stratégie 'polygon' par défaut, lisible", async () => {
    const recId = await makeRecording()
    const ins = await clients.owner.from('pitch_calibrations')
      .insert({ recording_id: recId, polygon: VALID_POLYGON, reference_ms: 5000 })
    expect(ins.error).toBeNull()

    const { data, error } = await clients.owner.from('pitch_calibrations')
      .select('polygon, strategy, match_side, snap, proposed_by')
      .eq('recording_id', recId).single()
    expect(error).toBeNull()
    expect(data?.polygon).toEqual(VALID_POLYGON)
    expect(data?.strategy).toBe('polygon') // valeur héritée
    expect(data?.match_side).toBe('below')
    expect(data?.snap).toBe(true)
    expect(data?.proposed_by).toBe('user')
  }, T)

  test("stratégie 'far_line' : ligne de fond + limites latérales acceptées", async () => {
    const recId = await makeRecording()
    const ins = await clients.owner.from('pitch_calibrations').insert({
      recording_id: recId,
      strategy: 'far_line',
      far_line: VALID_FAR_LINE,
      match_side: 'below',
      side_lines: VALID_SIDE_LINES,
      snap: true,
      proposed_by: 'auto',
      reference_ms: 12_000,
    })
    expect(ins.error).toBeNull()

    const { data } = await admin.from('pitch_calibrations')
      .select('far_line, side_lines, proposed_by').eq('recording_id', recId).single()
    expect(data?.far_line).toEqual(VALID_FAR_LINE)
    expect(data?.side_lines).toEqual(VALID_SIDE_LINES)
    expect(data?.proposed_by).toBe('auto')
  }, T)

  test("stratégie 'none' : aucune géométrie requise, et géométrie refusée", async () => {
    const recOk = await makeRecording()
    const ins = await clients.owner.from('pitch_calibrations')
      .insert({ recording_id: recOk, strategy: 'none', reference_ms: 0 })
    expect(ins.error).toBeNull()

    const recKo = await makeRecording()
    const { error } = await admin.from('pitch_calibrations')
      .insert({ recording_id: recKo, strategy: 'none', polygon: VALID_POLYGON, reference_ms: 0 })
    expect(error).not.toBeNull()
  }, T)

  test("une far_line d'un seul point est refusée (même en service_role)", async () => {
    const recId = await makeRecording()
    const { error } = await admin.from('pitch_calibrations').insert({
      recording_id: recId, strategy: 'far_line',
      far_line: [[0.5, 0.4]], reference_ms: 0,
    })
    expect(error).not.toBeNull()
  }, T)

  test("stratégie 'far_line' sans far_line est refusée ; 3 limites latérales refusées", async () => {
    const recA = await makeRecording()
    const { error: noLine } = await admin.from('pitch_calibrations')
      .insert({ recording_id: recA, strategy: 'far_line', reference_ms: 0 })
    expect(noLine).not.toBeNull()

    const recB = await makeRecording()
    const { error: threeSides } = await admin.from('pitch_calibrations').insert({
      recording_id: recB, strategy: 'far_line', far_line: VALID_FAR_LINE,
      side_lines: [...VALID_SIDE_LINES, { points: [[0.5, 0.3], [0.5, 0.9]], side: 'left' }],
      reference_ms: 0,
    })
    expect(threeSides).not.toBeNull()
  }, T)

  test('un joueur sans droit ne peut pas écrire la calibration (Rappel RLS)', async () => {
    const recId = await makeRecording()
    const { error } = await clients.player.from('pitch_calibrations').insert({
      recording_id: recId, strategy: 'far_line', far_line: VALID_FAR_LINE, reference_ms: 0,
    })
    expect(error).not.toBeNull()
    const { error: noneErr } = await clients.player.from('pitch_calibrations')
      .insert({ recording_id: recId, strategy: 'none', reference_ms: 0 })
    expect(noneErr).not.toBeNull()
  }, T)
})
