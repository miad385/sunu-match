/**
 * tests/rls-jobs-c6.spec.ts — File de jobs C6 (migration 0017)
 *
 * Couvre, contre la vraie base :
 *   - claim_next_job : le provider 'local-gpu' ne prend JAMAIS un job ingest,
 *     même quand c'est le seul en file ; le filtre p_types est respecté ;
 *   - expire_stale_jobs : un bail expiré passe le job ET l'enregistrement en
 *     'failed' (E-031) ; interdite aux utilisateurs authentifiés ;
 *   - renew_job_lease : prolonge le bail d'un job running ; interdite aux
 *     utilisateurs authentifiés ;
 *   - retry_analysis : accordée au propriétaire du match (can_write_match),
 *     refusée à un joueur sans droit ; exige le statut 'failed' ; remet
 *     l'enregistrement à 'uploaded' et un job ingest en file.
 *
 * Prérequis : migrations 0001 à 0017 appliquées, et dans .env :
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
    'tests/rls-jobs-c6.spec.ts ignorés : variables Supabase absentes — ' +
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

const RUN = `rls-jobs-c6-${randomUUID()}`
const PASSWORD = 'Sunu-Jobs-' + RUN + '!'
const T = 30_000

const EMAILS = {
  owner: `${RUN}-owner@seed.sunu-match.test`,
  player: `${RUN}-player@seed.sunu-match.test`,
}
const ids = { owner: '', player: '' }
const clients = {} as Record<'owner' | 'player', SupabaseClient>
const fx = { match: '', recording: '' }

/** Crée un enregistrement dans le statut voulu, avec un job ingest en file. */
async function makeRecording(status: string): Promise<string> {
  const { data, error } = await admin.from('recordings')
    .insert({ match_id: fx.match, status })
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
// claim_next_job : le provider 'local-gpu' ne touche jamais l'ingestion.
// ---------------------------------------------------------------------------
describeDb("C6 · claim_next_job : filtre de types et provider 'local-gpu'", () => {
  test("local-gpu prend le job 'detect', pas le job 'ingest' pourtant plus prioritaire", async () => {
    const recId = await makeRecording('uploaded')
    const ingestJob = await makeJob(recId, 'ingest', { priority: 9 })
    const detectJob = await makeJob(recId, 'detect', { priority: 1 })

    const { data, error } = await admin.rpc('claim_next_job', {
      p_provider: 'local-gpu', p_lease_seconds: 180, p_types: null,
    })
    expect(error).toBeNull()
    expect(data?.id).toBe(detectJob)
    expect(data?.type).toBe('detect')

    // Le job ingest est resté en file, intact.
    const { data: still } = await admin.from('jobs').select('status').eq('id', ingestJob).single()
    expect(still?.status).toBe('queued')
  }, T)

  test("local-gpu ne prend RIEN quand seul un job 'ingest' est en file", async () => {
    const recId = await makeRecording('uploaded')
    await makeJob(recId, 'ingest')
    const { data, error } = await admin.rpc('claim_next_job', {
      p_provider: 'local-gpu', p_lease_seconds: 180, p_types: null,
    })
    expect(error).toBeNull()
    // PostgREST renvoie un composite à champs null (pas null) quand la
    // fonction ne trouve aucun job : l'absence d'id prouve qu'aucun job
    // n'a été pris.
    expect(data?.id ?? null).toBeNull()
  }, T)

  test("le filtre p_types est respecté (provider 'modal', ['detect'] saute l'ingest)", async () => {
    const recId = await makeRecording('uploaded')
    await makeJob(recId, 'ingest', { priority: 9 })
    const detectJob = await makeJob(recId, 'detect', { priority: 1 })
    const { data, error } = await admin.rpc('claim_next_job', {
      p_provider: 'modal', p_lease_seconds: 180, p_types: ['detect'],
    })
    expect(error).toBeNull()
    expect(data?.id).toBe(detectJob)
  }, T)

  test("le provider 'local' garde la règle de 0016 (ingest seule)", async () => {
    const recId = await makeRecording('uploaded')
    // Un job detect seul : 'local' ne doit pas le prendre.
    await makeJob(recId, 'detect')
    const { data } = await admin.rpc('claim_next_job', {
      p_provider: 'local', p_lease_seconds: 180, p_types: null,
    })
    expect(data?.type ?? null).not.toBe('detect')
  }, T)
})

// ---------------------------------------------------------------------------
// E-031 : expiration des baux, renouvellement, relance par un responsable.
// ---------------------------------------------------------------------------
describeDb('C6 · E-031 : bail expiré, renouvellement, relance', () => {
  test("expire_stale_jobs : un job running au bail expiré passe en failed, l'enregistrement aussi", async () => {
    const recId = await makeRecording('ingesting')
    const jobId = await makeJob(recId, 'ingest', {
      status: 'running', attempts: 1,
      locked_until: new Date(Date.now() - 60_000).toISOString(),
      started_at: new Date(Date.now() - 300_000).toISOString(),
    })

    const { data: expired, error } = await admin.rpc('expire_stale_jobs')
    expect(error).toBeNull()
    expect(expired).toBeGreaterThanOrEqual(1)

    const { data: job } = await admin.from('jobs').select('status, error').eq('id', jobId).single()
    expect(job?.status).toBe('failed')
    expect(job?.error).toContain('interrompue')
    const { data: rec } = await admin.from('recordings').select('status').eq('id', recId).single()
    expect(rec?.status).toBe('failed')
  }, T)

  test('expire_stale_jobs épargne un job running au bail encore valide', async () => {
    const recId = await makeRecording('ingesting')
    const jobId = await makeJob(recId, 'ingest', {
      status: 'running', attempts: 1,
      locked_until: new Date(Date.now() + 600_000).toISOString(),
    })
    await admin.rpc('expire_stale_jobs')
    const { data: job } = await admin.from('jobs').select('status').eq('id', jobId).single()
    expect(job?.status).toBe('running')
  }, T)

  test('expire_stale_jobs et renew_job_lease sont interdites à un utilisateur authentifié', async () => {
    const recId = await makeRecording('ingesting')
    const jobId = await makeJob(recId, 'ingest', {
      status: 'running', attempts: 1,
      locked_until: new Date(Date.now() + 600_000).toISOString(),
    })
    const r1 = await clients.owner.rpc('expire_stale_jobs')
    expect(r1.error?.code).toBe('42501')
    const r2 = await clients.owner.rpc('renew_job_lease', { p_job_id: jobId, p_lease_seconds: 180 })
    expect(r2.error?.code).toBe('42501')
  }, T)

  test('renew_job_lease (worker) prolonge le bail d’un job running', async () => {
    const recId = await makeRecording('ingesting')
    const jobId = await makeJob(recId, 'ingest', {
      status: 'running', attempts: 1,
      locked_until: new Date(Date.now() + 10_000).toISOString(),
    })
    const { error } = await admin.rpc('renew_job_lease', { p_job_id: jobId, p_lease_seconds: 180 })
    expect(error).toBeNull()
    const { data: job } = await admin.from('jobs').select('locked_until').eq('id', jobId).single()
    const remaining = new Date(job!.locked_until).getTime() - Date.now()
    expect(remaining).toBeGreaterThan(150_000) // ~180 s, marge réseau
  }, T)

  test('retry_analysis : accordée au propriétaire, remet uploaded + un job ingest en file', async () => {
    const recId = await makeRecording('failed')
    const { data: jobId, error } = await clients.owner.rpc('retry_analysis', { p_recording_id: recId })
    expect(error).toBeNull()
    expect(typeof jobId).toBe('number')

    const { data: rec } = await admin.from('recordings').select('status').eq('id', recId).single()
    expect(rec?.status).toBe('uploaded')
    const { data: job } = await admin.from('jobs').select('type, status').eq('id', jobId).single()
    expect(job?.type).toBe('ingest')
    expect(job?.status).toBe('queued')
  }, T)

  test('retry_analysis : refusée à un joueur sans droit sur le match', async () => {
    const recId = await makeRecording('failed')
    const { error } = await clients.player.rpc('retry_analysis', { p_recording_id: recId })
    // PostgREST relaie le SQLSTATE : insufficient_privilege = 42501.
    expect(error?.code).toBe('42501')
    const { data: rec } = await admin.from('recordings').select('status').eq('id', recId).single()
    expect(rec?.status).toBe('failed') // inchangé
  }, T)

  test('retry_analysis : refusée si l’enregistrement n’est pas en échec', async () => {
    const recId = await makeRecording('ready')
    const { error } = await clients.owner.rpc('retry_analysis', { p_recording_id: recId })
    expect(error).not.toBeNull()
    const { data: rec } = await admin.from('recordings').select('status').eq('id', recId).single()
    expect(rec?.status).toBe('ready')
  }, T)
})
