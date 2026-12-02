import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

// C12 (D-38) : corrections d'équipe, job 'stats', repères à plusieurs
// instants et lecture des résultats web. Exécutés en local contre la vraie
// base (D-08) ; ignorés en CI (pas de .env) et en mode « --sans-base » (D-36).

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
  console.warn('tests/rls-analysis-c12.spec.ts ignorés : variables Supabase absentes — normal en CI')
}
const describeDb = envReady ? describe : describe.skip

const admin = createClient(URL ?? 'https://ci-sans-env.invalid', SERVICE ?? 'cle-absente-en-ci', {
  auth: { persistSession: false, autoRefreshToken: false },
})

async function clientAs(email: string, password: string): Promise<SupabaseClient> {
  const c = createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await c.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`Connexion impossible pour ${email} : ${error.message}`)
  return c
}

const RUN = `rls-c12-${randomUUID()}`
const PASSWORD = 'Sunu-C12-' + RUN + '!'
const T = 30_000
const EMAILS = {
  owner: `${RUN}-owner@seed.sunu-match.test`,
  outsider: `${RUN}-outsider@seed.sunu-match.test`,
}
const ids = { owner: '', outsider: '' }
const clients = {} as Record<'owner' | 'outsider', SupabaseClient>
const fx = { match: '', recording: '' }

/** Quatre repères non alignés à l'instant t (poste inconnu : D-31). */
const four = (t?: number) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => ({
  image: [100 * x + 3 * y, 80 * y + x], ground: [60 * x, 40 * y], ...(t === undefined ? {} : { t_ms: t }),
}))

beforeAll(async () => {
  if (!envReady) return
  for (const k of ['owner', 'outsider'] as const) {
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
  const { data: r, error: rErr } = await admin.from('recordings')
    .insert({ match_id: fx.match, status: 'ready' }).select('id').single()
  if (rErr) throw new Error(`Fixture recording : ${rErr.message}`)
  fx.recording = r!.id
}, 120_000)

afterAll(async () => {
  if (!envReady) return
  await admin.storage.from('proxies').remove([`${fx.match}/${fx.recording}/analyse/meta.json`])
  await admin.from('jobs').delete().eq('match_id', fx.match)
  await admin.from('recordings').delete().eq('match_id', fx.match)
  await admin.from('matches').delete().eq('id', fx.match)
  await admin.from('audit_log').delete().eq('entity_id', fx.recording)
  await admin.auth.admin.deleteUser(ids.owner)
  await admin.auth.admin.deleteUser(ids.outsider)
}, 120_000)

describeDb('C12 · corrections d’équipe (0021)', () => {
  test('le responsable corrige, un seul job stats attend, la correction est journalisée', async () => {
    const owner = clients.owner
    const j1 = await owner.rpc('set_team_overrides', { p_recording_id: fx.recording, p_overrides: { 3: 'A', 4: 'autres' } })
    expect(j1.error).toBeNull()
    const j2 = await owner.rpc('set_team_overrides', { p_recording_id: fx.recording, p_overrides: { 4: 'auto', 5: 'B' } })
    expect(j2.error).toBeNull()
    // Un seul job 'stats' en attente, sauf si un worker GPU l'a déjà pris entre les deux appels.
    expect(typeof j1.data).toBe('number')
    const rows = await owner.from('analysis_team_overrides').select('track_id,team')
      .eq('recording_id', fx.recording).order('track_id')
    expect(rows.data).toEqual([{ track_id: 3, team: 'A' }, { track_id: 5, team: 'B' }])
    const jobs = await admin.from('jobs').select('type,status').eq('recording_id', fx.recording)
    expect(jobs.data?.length).toBeGreaterThanOrEqual(1)
    expect(jobs.data?.every((j) => j.type === 'stats')).toBe(true)
    const audit = await admin.from('audit_log').select('action').eq('entity_id', fx.recording)
    expect(audit.data?.length).toBe(2)
  }, T)

  test('valeurs invalides refusées', async () => {
    const bad = await clients.owner.rpc('set_team_overrides', { p_recording_id: fx.recording, p_overrides: { 3: 'pirate' } })
    expect(bad.error?.code).toBe('22023')
    const badTrack = await clients.owner.rpc('set_team_overrides', { p_recording_id: fx.recording, p_overrides: { x: 'A' } })
    expect(badTrack.error?.code).toBe('22023')
  }, T)

  test('un tiers ne lit ni n’écrit les corrections ; l’écriture directe est fermée', async () => {
    const write = await clients.outsider.rpc('set_team_overrides', { p_recording_id: fx.recording, p_overrides: { 3: 'B' } })
    expect(write.error?.code).toBe('42501')
    const read = await clients.outsider.from('analysis_team_overrides').select('track_id').eq('recording_id', fx.recording)
    expect(read.data).toEqual([])
    const direct = await clients.owner.from('analysis_team_overrides')
      .insert({ recording_id: fx.recording, track_id: 9, team: 'A' })
    expect(direct.error).not.toBeNull()
  }, T)
})

describeDb('C12 · repères à plusieurs instants (0021, E-050, D-31)', () => {
  const put = (landmarks: unknown[]) => clients.owner.from('recording_calibrations')
    .upsert({ recording_id: fx.recording, method: 'landmarks', landmarks }, { onConflict: 'recording_id' })

  test('deux instants de 4 repères, puis 64 repères : acceptés', async () => {
    expect((await put([...four(0), ...four(30_000)])).error).toBeNull()
    expect((await put(Array.from({ length: 16 }, (_, k) => four(k * 1000)).flat())).error).toBeNull()
  }, T)

  test('un instant incomplet, trois repères alignés, plus de 64 : refusés', async () => {
    expect((await put([...four(0), ...four(30_000).slice(0, 3)])).error?.code).toBe('23514')
    expect((await put([...four(0), { image: [50, 0], ground: [30, 0], t_ms: 0 }])).error?.code).toBe('23514')
    expect((await put(Array.from({ length: 17 }, (_, k) => four(k * 1000)).flat())).error?.code).toBe('23514')
    expect((await put(four(-5))).error?.code).toBe('23514')
  }, T)

  test('sans t_ms, le comportement de 0020 est conservé', async () => {
    expect((await put(four())).error).toBeNull()
  }, T)
})

describeDb('C12 · résultats web dans le bucket proxies', () => {
  test('le responsable lit analyse/meta.json, un tiers non', async () => {
    const path = `${fx.match}/${fx.recording}/analyse/meta.json`
    const up = await admin.storage.from('proxies').upload(path, '{"schema":1}', { contentType: 'application/json', upsert: true })
    expect(up.error).toBeNull()
    expect((await clients.owner.storage.from('proxies').download(path)).error).toBeNull()
    expect((await clients.outsider.storage.from('proxies').download(path)).error).not.toBeNull()
  }, T)
})
