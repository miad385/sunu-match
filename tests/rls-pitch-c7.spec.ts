/**
 * tests/rls-pitch-c7.spec.ts — Migration 0018 (E-034 + D-21)
 *
 * Couvre, contre la vraie base :
 *   - E-034 : expire_stale_jobs ne passe l'enregistrement en 'failed' QUE pour
 *     un job 'ingest' ; un 'detect' expiré laisse l'enregistrement à 'ready' ;
 *   - retry_analysis relance le TYPE qui a échoué : un detect en échec n'est
 *     relancé qu'en detect, et seulement si proxy_uri existe ; l'ingestion en
 *     échec garde le comportement C6 (job ingest + retour à 'uploaded') ;
 *   - pitch_calibrations : lecture réservée à l'équipe du match
 *     (can_read_match), écriture aux responsables (can_write_match) ;
 *   - le polygone exige au moins 4 points, normalisés dans [0, 1].
 *
 * Prérequis : migrations 0001 à 0018 appliquées, et dans .env :
 *   VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY
 * La clé service_role ne sert QU'aux fixtures et à simuler le worker ; les
 * accès testés passent par des clients soumis à la RLS.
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
    'tests/rls-pitch-c7.spec.ts ignorés : variables Supabase absentes — ' +
      'normal en CI, à ne pas ignorer en local'
  )
}
const describeDb = envReady ? describe : describe.skip

const safeUrl = URL ?? 'https://ci-sans-env.invalid'
const safeAnon = ANON ?? 'cle-absente-en-ci'
const safeService = SERVICE ?? 'cle-absente-en-ci'

/** Client d'administration : contourne la RLS. Fixtures + simulation du worker. */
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

const RUN = `rls-pitch-c7-${randomUUID()}`
const PASSWORD = 'Sunu-Pitch-' + RUN + '!'
const T = 30_000

const EMAILS = {
  owner: `${RUN}-owner@seed.sunu-match.test`,
  player: `${RUN}-player@seed.sunu-match.test`,
}
const ids = { owner: '', player: '' }
const clients = {} as Record<'owner' | 'player', SupabaseClient>
const fx = { match: '' }

/** Polygone valide : 4 coins, normalisés dans [0, 1]. */
const VALID_POLYGON = [[0.1, 0.2], [0.9, 0.2], [0.9, 0.8], [0.1, 0.8]]

/** Crée un enregistrement dans le statut voulu. */
async function makeRecording(status: string, proxyUri: string | null = null): Promise<string> {
  const { data, error } = await admin.from('recordings')
    .insert({ match_id: fx.match, status, proxy_uri: proxyUri })
    .select('id').single()
  if (error) throw new Error(`Fixture recording (${status}) : ${error.message}`)
  return data!.id
}

/** Crée un job dans l'état voulu. Renvoie son id. */
async function makeJob(
  recordingId: string,
  type: 'ingest' | 'detect',
  overrides: Record<string, unknown> = {}
): Promise<number> {
  const { data, error } = await admin.from('jobs')
    .insert({ match_id: fx.match, recording_id: recordingId, type, ...overrides })
    .select('id').single()
  if (error) throw new Error(`Fixture job (${type}) : ${error.message}`)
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
// E-034 : un detect interrompu préserve l'aperçu ; la relance refait le type
// qui a échoué, pas toute la chaîne.
// ---------------------------------------------------------------------------
describeDb('C7 · E-034 : expiration et relance par type de job', () => {
  test("un job 'detect' expiré passe en failed MAIS l'enregistrement reste 'ready'", async () => {
    const recId = await makeRecording('ready', 'proxies/x/y/proxy.mp4')
    const jobId = await makeJob(recId, 'detect', {
      status: 'running', attempts: 1,
      locked_until: new Date(Date.now() - 60_000).toISOString(),
      started_at: new Date(Date.now() - 300_000).toISOString(),
    })

    await admin.rpc('expire_stale_jobs')

    const { data: job } = await admin.from('jobs').select('status, error').eq('id', jobId).single()
    expect(job?.status).toBe('failed')
    expect(job?.error).toContain('interrompue')
    const { data: rec } = await admin.from('recordings').select('status').eq('id', recId).single()
    expect(rec?.status).toBe('ready') // l'aperçu est préservé
  }, T)

  test("un job 'ingest' expiré fait toujours passer l'enregistrement en failed", async () => {
    const recId = await makeRecording('ingesting')
    await makeJob(recId, 'ingest', {
      status: 'running', attempts: 1,
      locked_until: new Date(Date.now() - 60_000).toISOString(),
    })
    await admin.rpc('expire_stale_jobs')
    const { data: rec } = await admin.from('recordings').select('status').eq('id', recId).single()
    expect(rec?.status).toBe('failed')
  }, T)

  test("retry_analysis sur un detect en échec : nouveau job 'detect', enregistrement inchangé", async () => {
    const recId = await makeRecording('ready', 'proxies/x/y/proxy.mp4')
    await makeJob(recId, 'detect', { status: 'failed', attempts: 1, error: 'interrompue' })

    const { data: jobId, error } = await clients.owner.rpc('retry_analysis', { p_recording_id: recId })
    expect(error).toBeNull()
    expect(typeof jobId).toBe('number')

    const { data: job } = await admin.from('jobs').select('type, status').eq('id', jobId).single()
    expect(job?.type).toBe('detect') // la détection seule est relancée
    expect(job?.status).toBe('queued')
    const { data: rec } = await admin.from('recordings').select('status').eq('id', recId).single()
    expect(rec?.status).toBe('ready') // pas de retour à 'uploaded' : l'ingestion n'est pas refaite
  }, T)

  test('retry_analysis refuse de relancer un detect sans aperçu (proxy_uri absent)', async () => {
    const recId = await makeRecording('ready') // pas de proxy
    await makeJob(recId, 'detect', { status: 'failed', attempts: 1 })
    const { error } = await clients.owner.rpc('retry_analysis', { p_recording_id: recId })
    expect(error).not.toBeNull()
    // Aucun job detect supplémentaire n'a été créé.
    const { data: jobs } = await admin.from('jobs').select('status')
      .eq('recording_id', recId).eq('type', 'detect')
    expect(jobs?.every((j) => j.status === 'failed')).toBe(true)
  }, T)

  test("retry_analysis sur une ingestion en échec : comportement C6 conservé (job 'ingest')", async () => {
    const recId = await makeRecording('failed')
    const { data: jobId, error } = await clients.owner.rpc('retry_analysis', { p_recording_id: recId })
    expect(error).toBeNull()
    const { data: job } = await admin.from('jobs').select('type').eq('id', jobId).single()
    expect(job?.type).toBe('ingest')
    const { data: rec } = await admin.from('recordings').select('status').eq('id', recId).single()
    expect(rec?.status).toBe('uploaded')
  }, T)

  test("retry_analysis refuse un detect déjà en file (pas de doublon)", async () => {
    const recId = await makeRecording('ready', 'proxies/x/y/proxy.mp4')
    await makeJob(recId, 'detect', { status: 'failed', attempts: 1 })
    await makeJob(recId, 'detect', { status: 'queued' })
    const { error } = await clients.owner.rpc('retry_analysis', { p_recording_id: recId })
    expect(error).not.toBeNull()
  }, T)
})

// ---------------------------------------------------------------------------
// D-21 : délimitation du terrain — droits et validité du polygone.
// ---------------------------------------------------------------------------
describeDb('C7 · pitch_calibrations : droits et validité', () => {
  test('un responsable écrit une calibration valide, et la relit', async () => {
    const recId = await makeRecording('ready', 'proxies/x/y/proxy.mp4')
    const ins = await clients.owner.from('pitch_calibrations')
      .insert({ recording_id: recId, polygon: VALID_POLYGON, reference_ms: 5000 })
      .select('recording_id, reference_ms').single()
    expect(ins.error).toBeNull()
    expect(ins.data?.recording_id).toBe(recId)

    const { data, error } = await clients.owner.from('pitch_calibrations')
      .select('polygon').eq('recording_id', recId).single()
    expect(error).toBeNull()
    expect(data?.polygon).toEqual(VALID_POLYGON)
  }, T)

  test('un joueur sans droit ne peut NI écrire NI lire la calibration', async () => {
    const recId = await makeRecording('ready', 'proxies/x/y/proxy.mp4')
    const ins = await clients.player.from('pitch_calibrations')
      .insert({ recording_id: recId, polygon: VALID_POLYGON, reference_ms: 0 })
    expect(ins.error).not.toBeNull()

    // Écriture légitime par le responsable, puis lecture tentée par le joueur.
    await admin.from('pitch_calibrations')
      .insert({ recording_id: recId, polygon: VALID_POLYGON, reference_ms: 0, created_by: ids.owner })
    const { data, error } = await clients.player.from('pitch_calibrations')
      .select('polygon').eq('recording_id', recId)
    expect(error).toBeNull() // la RLS masque silencieusement
    expect(data).toEqual([])
  }, T)

  test('un polygone de moins de 4 points est refusé (même en service_role)', async () => {
    const recId = await makeRecording('ready')
    const { error } = await admin.from('pitch_calibrations')
      .insert({ recording_id: recId, polygon: [[0, 0], [1, 0], [1, 1]], reference_ms: 0 })
    expect(error).not.toBeNull()
  }, T)

  test('une coordonnée hors de [0, 1] est refusée', async () => {
    const recId = await makeRecording('ready')
    const { error } = await admin.from('pitch_calibrations')
      .insert({ recording_id: recId, polygon: [[0, 0], [1.2, 0], [1, 1], [0, 1]], reference_ms: 0 })
    expect(error).not.toBeNull()
  }, T)

  test('une seule calibration par enregistrement (unique)', async () => {
    const recId = await makeRecording('ready')
    await admin.from('pitch_calibrations')
      .insert({ recording_id: recId, polygon: VALID_POLYGON, reference_ms: 0 })
    const { error } = await admin.from('pitch_calibrations')
      .insert({ recording_id: recId, polygon: VALID_POLYGON, reference_ms: 100 })
    expect(error).not.toBeNull()
  }, T)
})
