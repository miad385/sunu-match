/**
 * tests/rls.spec.ts — Étanchéité de la base (sprint 1b)
 *
 * Exigé par docs/CONTINUER-SUR-KIMI.md §4 : 25 tentatives d'accès interdites
 * doivent être refusées, les accès légitimes doivent passer.
 *
 * Trois rôles :
 *   - propriétaire du match (owner)
 *   - joueur aligné dans le match (player)
 *   - tiers sans aucun lien (outsider)
 * plus un quatrième compte : un mineur, pour le déclencheur de consentement.
 *
 * Prérequis : les migrations 0001 à 0005 appliquées, et dans .env :
 *   VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY
 *
 * La clé service_role ne sert QU'à préparer les données de test (fixtures) ;
 * tous les accès testés passent par des clients anonymes ou authentifiés,
 * donc soumis à la RLS.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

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

// Tests d'intégration : ignorés proprement en CI (pas de .env là-bas),
// exécutés en local contre la vraie base. La CI doit rester verte (AGENTS.md).
const envReady = Boolean(URL && ANON && SERVICE)
if (!envReady) {
  console.warn(
    'tests/rls.spec.ts ignorés : VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY ' +
      'ou SUPABASE_SERVICE_ROLE_KEY absents — normal en CI, à ne pas ignorer en local'
  )
}
const describeDb = envReady ? describe : describe.skip

// En CI les variables sont absentes : des valeurs de repli évitent que
// createClient lève une erreur à l'import (les tests sont de toute façon
// ignorés sans .env — voir describeDb).
const safeUrl = URL ?? 'https://ci-sans-env.invalid'
const safeAnon = ANON ?? 'cle-absente-en-ci'
const safeService = SERVICE ?? 'cle-absente-en-ci'

// Client d'administration : contourne la RLS. Uniquement pour les fixtures.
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
const RUN = `rls-access-${randomUUID()}`
const PASSWORD = 'Sunu-Test-' + RUN + '!'
const EMAILS = {
  owner: `${RUN}-owner@seed.sunu-match.test`,
  player: `${RUN}-player@seed.sunu-match.test`,
  outsider: `${RUN}-outsider@seed.sunu-match.test`,
  minor: `${RUN}-minor@seed.sunu-match.test`,
}

const MINOR_BIRTH_YEAR = new Date().getFullYear() - 15

let ownerC: SupabaseClient
let playerC: SupabaseClient
let outsiderC: SupabaseClient
const anonC = createClient(safeUrl, safeAnon, { auth: { persistSession: false, autoRefreshToken: false } })

const ids = {
  owner: '', player: '', outsider: '', minor: '',
  org: '', team: '',
  matchPrivate: '', matchMinor: '', matchLink: '',
  lineupPlayer: '', lineupMinor: '',
  recording: '',
  joinCodeLink: '',
}

async function createUser(email: string, displayName: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true, // pas d'envoi de mail en test
    user_metadata: { display_name: displayName },
  })
  if (error) throw new Error(`createUser ${email} : ${error.message}`)
  return data.user.id
}

beforeAll(async () => {
  if (!envReady) return
  // --- Quatre comptes : le déclencheur handle_new_user crée leurs profils,
  //     100 crédits de bienvenue et un abonnement 'free' à chacun.
  ids.owner = await createUser(EMAILS.owner, 'Proprio Test')
  ids.player = await createUser(EMAILS.player, 'Joueur Test')
  ids.outsider = await createUser(EMAILS.outsider, 'Tiers Test')
  ids.minor = await createUser(EMAILS.minor, 'Mineur Test')
  await admin.from('profiles').update({ birth_year: MINOR_BIRTH_YEAR }).eq('id', ids.minor)
  // 0039 : une année inconnue ne vaut plus majorité ; le propriétaire est déclaré adulte.
  await admin.from('profiles').update({ birth_year: new Date().getFullYear() - 30 }).eq('id', ids.owner)

  // --- Organisation et équipe du propriétaire ; le joueur y est membre (n°10).
  const { data: org } = await admin
    .from('organizations')
    .insert({ kind: 'club', name: `Club Test ${RUN}`, slug: `${RUN}-club`, owner_id: ids.owner })
    .select('id').single()
  ids.org = org!.id
  await admin.from('org_members').insert({ org_id: ids.org, profile_id: ids.owner, role: 'owner' })

  const { data: team } = await admin
    .from('teams')
    .insert({ org_id: ids.org, name: `Équipe Test ${RUN}`, kind: 'fixed', created_by: ids.owner })
    .select('id').single()
  ids.team = team!.id
  await admin.from('team_members').insert({ team_id: ids.team, profile_id: ids.player, shirt_number: 10 })

  // --- Trois matchs : privé (le match testé), avec mineur, partagé par lien.
  const { data: m1 } = await admin
    .from('matches')
    .insert({ owner_id: ids.owner, owner_org_id: ids.org, visibility: 'private', format: '11v11', status: 'ready' })
    .select('id').single()
  ids.matchPrivate = m1!.id

  const { data: m2 } = await admin
    .from('matches')
    .insert({ owner_id: ids.owner, visibility: 'link', format: '8v8' })
    .select('id, join_code').single()
  ids.matchMinor = m2!.id

  const { data: m3 } = await admin
    .from('matches')
    .insert({ owner_id: ids.owner, visibility: 'link', format: '5v5' })
    .select('id, join_code').single()
  ids.matchLink = m3!.id
  ids.joinCodeLink = m3!.join_code

  for (const mid of [ids.matchPrivate, ids.matchMinor, ids.matchLink]) {
    await admin.from('match_teams').insert([
      { match_id: mid, side: 'A', team_id: ids.team, label: 'Nous' },
      { match_id: mid, side: 'B', label: 'Adversaires' },
    ])
  }
  const { data: mtA } = await admin
    .from('match_teams').select('id').eq('match_id', ids.matchPrivate).eq('side', 'A').single()

  // Le joueur est aligné dans le match privé ; le mineur dans SON match.
  const { data: lp } = await admin
    .from('match_lineups')
    .insert({ match_id: ids.matchPrivate, match_team_id: mtA!.id, profile_id: ids.player, shirt_number: 10 })
    .select('id').single()
  ids.lineupPlayer = lp!.id

  const { data: mtA2 } = await admin
    .from('match_teams').select('id').eq('match_id', ids.matchMinor).eq('side', 'A').single()
  const { data: lm } = await admin
    .from('match_lineups')
    .insert({ match_id: ids.matchMinor, match_team_id: mtA2!.id, profile_id: ids.minor, shirt_number: 7 })
    .select('id').single()
  ids.lineupMinor = lm!.id

  // --- Données rattachées au match privé : tout ce qu'un tiers convoiterait.
  const { data: rec } = await admin
    .from('recordings')
    .insert({ match_id: ids.matchPrivate, source: 'phone_app', status: 'ready' })
    .select('id').single()
  ids.recording = rec!.id
  await admin.from('recording_segments').insert({ recording_id: ids.recording, idx: 0, uploaded: true })

  await admin.from('events').insert({ match_id: ids.matchPrivate, t_ms: 62000, type: 'goal', side: 'A', source: 'auto' })
  await admin.from('match_stats').insert({ match_id: ids.matchPrivate, possession_a: 55, possession_b: 45 })
  await admin.from('player_match_stats').insert({ match_id: ids.matchPrivate, lineup_id: ids.lineupPlayer, goals: 1 })
  await admin.from('clips').insert({ match_id: ids.matchPrivate, kind: 'goal', lineup_id: ids.lineupPlayer, uri: `clips/${RUN}/x.mp4`, status: 'ready' })
  await admin.from('possession_segments').insert({ match_id: ids.matchPrivate, start_ms: 0, end_ms: 30000, side: 'A' })
  await admin.from('jobs').insert({ match_id: ids.matchPrivate, type: 'ingest' })
  await admin.from('tracking_artifacts').insert({ match_id: ids.matchPrivate, kind: 'events_raw', uri: `datasets/${RUN}/x.parquet` })

  // --- Clé fournisseur du propriétaire : personne ne doit jamais la lire.
  await admin.from('provider_keys').insert({ owner_id: ids.owner, provider: 'openai', key_encrypted: Buffer.from('secret-de-test') })

  // --- Clients authentifiés (soumis à la RLS).
  ownerC = await clientAs(EMAILS.owner, PASSWORD)
  playerC = await clientAs(EMAILS.player, PASSWORD)
  outsiderC = await clientAs(EMAILS.outsider, PASSWORD)
}, 120_000)

afterAll(async () => {
  if (!envReady) return
  // Nettoyage dans l'ordre des dépendances.
  await admin.from('matches').delete().in('id', [ids.matchPrivate, ids.matchMinor, ids.matchLink])
  await admin.from('teams').delete().eq('id', ids.team)
  await admin.from('organizations').delete().eq('id', ids.org)
  for (const uid of [ids.owner, ids.player, ids.outsider, ids.minor]) {
    await admin.auth.admin.deleteUser(uid)
  }
}, 60_000)

// ---------------------------------------------------------------------------
// LES 25 ACCÈS INTERDITS — chacun doit être refusé.
// Pour les lectures, la RLS filtre silencieusement : « refusé » = 0 ligne.
// Pour les écritures sans politique, Postgres renvoie une erreur 42501.
// ---------------------------------------------------------------------------
const T = 30_000 // délai par test : réseau sénégalais tolérant

describeDb('C9 · carte et calibration', () => {
  test('le créateur écrit la carte, le tiers la lit sans la modifier et le polygone invalide est refusé', async () => {
    const venue = randomUUID()
    try {
      const created = await ownerC.from('venues').insert({ id: venue, name: RUN, created_by: ids.owner })
      expect(created.error).toBeNull()
      const field = await ownerC.from('venue_fields').insert({
        venue_id: venue, length_m: 90, width_m: 60, marking_template: 'full_11',
      }).select('id').single()
      expect(field.error).toBeNull()
      const id = field.data!.id
      const visible = await outsiderC.from('venue_fields').select('length_m').eq('id', id).single()
      expect(visible.data?.length_m).toBe(90)
      const edit = await outsiderC.from('venue_fields').update({ length_m: 91 }).eq('id', id).select('id')
      expect(edit.error).toBeNull()
      expect(edit.data).toEqual([])
      const pitch = { field_id: id, name: RUN, polygon_m: [[0,0],[30,0],[30,45],[0,45]], goals: [[15,0],[15,45]] }
      expect((await ownerC.from('venue_pitches').insert(pitch)).error).toBeNull()
      expect((await outsiderC.from('venue_pitches').insert(pitch)).error?.code).toBe('42501')
      expect((await ownerC.from('venue_pitches').insert({ ...pitch, polygon_m: [[0,0],[1,0],[0,1]] })).error?.code).toBe('23514')
    } finally {
      await admin.from('venues').delete().eq('id', venue)
    }
  }, T)

  test('publie deux terrains et un poste ensemble, puis les rattache au match', async () => {
    const id = randomUUID()
    const pitch = { name: 'Sud', polygon_m: [[0,0],[30,0],[30,50],[0,50]], goals: [[15,0],[15,50]] }
    const form = { v_id:id, v_name:RUN, v_lat:null, v_lon:null,
      field:{length_m:100,width_m:60,is_estimated:true,marking_template:'full_11'},
      pitches:[pitch,{ ...pitch, name:'Est', polygon_m:[[30,0],[60,0],[60,50],[30,50]], goals:[[45,0],[45,50]] }],
      spots:[{name:'Latéral',x_m:61,y_m:25,height_m:1.6}] }
    try {
      const invalid = await ownerC.rpc('save_venue_map', { ...form, pitches:[pitch,{...pitch,polygon_m:[]}] })
      expect(invalid.error?.code).toBe('23514')
      expect((await ownerC.from('venues').select('id').eq('id',id)).data).toEqual([])
      expect((await ownerC.rpc('save_venue_map',form)).error).toBeNull()
      const field = await ownerC.from('venue_fields').select('venue_pitches(id),venue_camera_spots(id)').eq('venue_id',id).single()
      expect(field.data?.venue_pitches).toHaveLength(2)
      expect(field.data?.venue_camera_spots).toHaveLength(1)
      const selected = {venue_pitch_id:field.data!.venue_pitches[0].id,camera_spot_id:field.data!.venue_camera_spots[0].id}
      const match = await ownerC.from('matches').update(selected).eq('id',ids.matchLink).select('venue_id,camera_spot_id').single()
      expect(match.data).toEqual({venue_id:id,camera_spot_id:selected.camera_spot_id})
    } finally {
      await admin.from('venues').delete().eq('id',id)
    }
  }, T)

  test('D-31 exige quatre couples sans trois alignés si le poste est inconnu', async () => {
    const landmarks = [[0,0],[1,0],[0,1],[1,1]].map(([x,y])=>({image:[x,y],ground:[60*x,90*y]}))
    const recording = await admin.from('recordings').insert({match_id:ids.matchPrivate,status:'ready'}).select('id').single()
    const put = (points:typeof landmarks) => ownerC.from('recording_calibrations').insert({
      recording_id:recording.data!.id,method:'landmarks',landmarks:points,
    })
    expect((await put(landmarks.slice(0,3))).error?.code).toBe('23514')
    expect((await put([...landmarks.slice(0,3),{image:[0.5,0],ground:[30,0]}])).error?.code).toBe('23514')
    // 5+ repères incluant un triplet aligné sur la médiane restent valides grâce à 0029
    expect((await put([...landmarks,{image:[0.5,0],ground:[30,0]}])).error).toBeNull()
  }, T)

  test('D-13 réserve sensors.json au responsable du match', async () => {
    const path = ids.matchPrivate+'/'+ids.recording+'/sensors.json'
    try {
      const upload = await ownerC.storage.from('segments').upload(path,'{"orientation":[]}',{contentType:'application/json'})
      expect(upload.error).toBeNull()
      expect((await ownerC.storage.from('segments').download(path)).error).toBeNull()
      expect((await playerC.storage.from('segments').download(path)).error).not.toBeNull()
      expect((await outsiderC.storage.from('segments').download(path)).error).not.toBeNull()
    } finally {
      await admin.storage.from('segments').remove([path])
    }
  }, T)

  test('le joueur aligné lit la calibration du responsable, seul le responsable peut écrire', async () => {
    const calibration = { recording_id: ids.recording, method: 'fallback', quality: {} }
    expect((await playerC.from('recording_calibrations').insert(calibration)).error?.code).toBe('42501')
    expect((await ownerC.from('recording_calibrations').insert(calibration)).error).toBeNull()
    const read = (client: SupabaseClient) => client.from('recording_calibrations').select('method').eq('recording_id', ids.recording)
    expect((await read(playerC)).data).toEqual([{ method: 'fallback' }])
    expect((await read(outsiderC)).data).toEqual([])
  }, T)
})

describeDb('C5 · mise en file', () => {
  test('refuse un doublon de job ingest actif, même avec deux demandes concurrentes', async () => {
    const { data: recording, error: recordingError } = await ownerC.from('recordings').insert({
      match_id: ids.matchPrivate, source: 'phone_app', status: 'uploaded',
    }).select('id').single()
    if (recordingError) throw new Error(recordingError.message)
    const { error: segmentError } = await ownerC.from('recording_segments').insert({
      recording_id: recording.id, idx: 0, uploaded: true,
      uri: `segments/${ids.matchPrivate}/${recording.id}/0000.mp4`,
    })
    if (segmentError) throw new Error(segmentError.message)
    const enqueue = () => ownerC.rpc('enqueue_job', {
      p_match_id: ids.matchPrivate, p_type: 'ingest', p_recording_id: recording.id,
    })
    const requests = await Promise.all([enqueue(), enqueue()])
    const result = requests.map(({ error }) => error ? error.code : 'accepté').sort()
    expect(result).toEqual(['23505', 'accepté'])
    const { data, error } = await ownerC.from('jobs').select('id')
      .eq('recording_id', recording.id).eq('type', 'ingest').in('status', ['queued', 'running'])
    expect(error).toBeNull()
    expect(data).toHaveLength(1)
  }, T)
})

describeDb('C5 · aperçu privé', () => {
  let path: string | undefined

  beforeAll(async () => {
  if (!envReady) return
    path = `${ids.matchPrivate}/${ids.recording}/${RUN}-proxy.mp4`
    const { error } = await admin.storage.from('proxies').upload(
      path, Buffer.from('Aperçu synthétique pour vérifier les droits', 'utf8'),
      { contentType: 'video/mp4' },
    )
    if (error) throw new Error(error.message)
  }, T)

  afterAll(async () => {
  if (!envReady) return
    if (!path) return
    const { error } = await admin.storage.from('proxies').remove([path])
    if (error) throw new Error(error.message)
  }, T)

  test('signe l’aperçu pour le propriétaire du match', async () => {
    const { data, error } = await ownerC.storage.from('proxies').createSignedUrl(path!, 3_600)
    expect(error).toBeNull()
    expect(Boolean(data?.signedUrl)).toBe(true)
  }, T)

  test('signe l’aperçu pour le joueur aligné', async () => {
    const { data, error } = await playerC.storage.from('proxies').createSignedUrl(path!, 3_600)
    expect(error).toBeNull()
    expect(Boolean(data?.signedUrl)).toBe(true)
  }, T)

  test('refuse de signer l’aperçu pour le compte sans lien', async () => {
    const { data, error } = await outsiderC.storage.from('proxies').createSignedUrl(path!, 3_600)
    expect(Boolean(error)).toBe(true)
    expect(Boolean(data?.signedUrl)).toBe(false)
  }, T)
})

describeDb('Accès interdits (25/25 refus attendus)', () => {
  test('01 · le tiers lit le match privé', async () => {
    const { data } = await outsiderC.from('matches').select('id').eq('id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('02 · le tiers lit les événements du match privé', async () => {
    const { data } = await outsiderC.from('events').select('id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('03 · le tiers lit les statistiques du match privé', async () => {
    const { data } = await outsiderC.from('match_stats').select('match_id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('04 · le tiers lit les statistiques joueurs du match privé', async () => {
    const { data } = await outsiderC.from('player_match_stats').select('match_id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('05 · le tiers lit les clips du match privé', async () => {
    const { data } = await outsiderC.from('clips').select('id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('06 · le tiers lit les enregistrements du match privé', async () => {
    const { data } = await outsiderC.from('recordings').select('id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('07 · le tiers lit les segments vidéo du match privé', async () => {
    const { data } = await outsiderC.from('recording_segments').select('id').eq('recording_id', ids.recording)
    expect(data).toEqual([])
  }, T)

  test('08 · le tiers lit les équipes du match privé', async () => {
    const { data } = await outsiderC.from('match_teams').select('id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('09 · le tiers lit la composition du match privé', async () => {
    const { data } = await outsiderC.from('match_lineups').select('id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('10 · le tiers lit les segments de possession', async () => {
    const { data } = await outsiderC.from('possession_segments').select('id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('11 · le tiers lit la file de travaux', async () => {
    const { data } = await outsiderC.from('jobs').select('id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  test('12 · le tiers lit les artefacts de tracking', async () => {
    const { data } = await outsiderC.from('tracking_artifacts').select('id').eq('match_id', ids.matchPrivate)
    expect(data).toEqual([])
  }, T)

  // ADR-001 : la visibilité 'link' ne passe PAS par une politique RLS.
  // Le match partagé par lien EXISTE, et pourtant cette requête doit renvoyer
  // 0 ligne : sinon n'importe qui énumérerait tous les matchs de la plateforme.
  test("13 · le tiers énumère les matchs partagés par lien (ADR-001)", async () => {
    const { data } = await outsiderC.from('matches').select('id').eq('visibility', 'link')
    expect(data).toEqual([])
  }, T)

  test('14 · le tiers lit les clés fournisseur du propriétaire', async () => {
    const { data } = await outsiderC.from('provider_keys').select('id')
    expect(data).toEqual([])
  }, T)

  // Volontaire : AUCUNE politique de lecture sur provider_keys, même pour le
  // propriétaire. Ses libellés passent par la vue my_provider_keys.
  test('15 · le propriétaire lit ses propres clés fournisseur (refusé aussi)', async () => {
    const { data } = await ownerC.from('provider_keys').select('id')
    expect(data).toEqual([])
  }, T)

  test("16 · le tiers lit le journal d'audit", async () => {
    const { data } = await outsiderC.from('audit_log').select('id')
    expect(data).toEqual([])
  }, T)

  test('17 · le tiers lit les consentements des autres', async () => {
    const { data } = await outsiderC.from('consents').select('id').eq('profile_id', ids.owner)
    expect(data).toEqual([])
  }, T)

  test('18 · le tiers lit le livre de crédits du propriétaire', async () => {
    const { data } = await outsiderC.from('credits_ledger').select('id').eq('owner_id', ids.owner)
    expect(data).toEqual([])
  }, T)

  test('19 · le tiers écrit un événement', async () => {
    const { error } = await outsiderC.from('events')
      .insert({ match_id: ids.matchPrivate, t_ms: 1000, type: 'goal', side: 'B' })
    expect(error).not.toBeNull()
  }, T)

  test("20 · le tiers écrit dans la file de travaux", async () => {
    const { error } = await outsiderC.from('jobs')
      .insert({ match_id: ids.matchPrivate, type: 'ingest' })
    expect(error).not.toBeNull()
  }, T)

  test('21 · le tiers écrit des statistiques joueur', async () => {
    const { error } = await outsiderC.from('player_match_stats')
      .insert({ match_id: ids.matchPrivate, lineup_id: ids.lineupPlayer, goals: 99 })
    expect(error).not.toBeNull()
  }, T)

  test('22 · le tiers écrit des statistiques de match', async () => {
    const { error } = await outsiderC.from('match_stats')
      .insert({ match_id: ids.matchMinor, possession_a: 1 })
    expect(error).not.toBeNull()
  }, T)

  test('23 · le tiers modifie le match privé', async () => {
    const { data, error } = await outsiderC.from('matches')
      .update({ score_a: 99 }).eq('id', ids.matchPrivate).select('id')
    // Deux refus possibles : erreur explicite, ou 0 ligne modifiée.
    expect(error !== null || (data ?? []).length === 0).toBe(true)
  }, T)

  test('24 · le tiers saisit un événement manuel via la RPC', async () => {
    const { error } = await outsiderC.rpc('add_manual_event', {
      p_match: ids.matchPrivate, p_t_ms: 5000, p_type: 'goal', p_side: 'B',
    })
    expect(error).not.toBeNull()
  }, T)

  test('25 · le tiers met un travail en file via la RPC', async () => {
    const { error } = await outsiderC.rpc('enqueue_job', {
      p_match_id: ids.matchPrivate, p_type: 'render',
    })
    expect(error).not.toBeNull()
  }, T)
})

// ---------------------------------------------------------------------------
// ACCÈS LÉGITIMES — un refus ici serait un bug de politique trop stricte.
// ---------------------------------------------------------------------------
describeDb('Accès autorisés (règle produit n°3 et partage par lien)', () => {
  test('le joueur aligné lit SES clips sur un match privé', async () => {
    const { data } = await playerC.from('clips').select('id')
      .eq('match_id', ids.matchPrivate).eq('lineup_id', ids.lineupPlayer)
    expect((data ?? []).length).toBe(1)
  }, T)

  test('le joueur aligné lit SES statistiques sur un match privé', async () => {
    const { data } = await playerC.from('player_match_stats').select('match_id')
      .eq('match_id', ids.matchPrivate).eq('lineup_id', ids.lineupPlayer)
    expect((data ?? []).length).toBe(1)
  }, T)

  test('le propriétaire lit son match privé', async () => {
    const { data } = await ownerC.from('matches').select('id').eq('id', ids.matchPrivate)
    expect((data ?? []).length).toBe(1)
  }, T)

  test('un anonyme ouvre un match par son code exact (match_by_code)', async () => {
    const { data, error } = await anonC.rpc('match_by_code', { p_code: ids.joinCodeLink })
    expect(error).toBeNull()
    expect((data ?? []).length).toBe(1)
    expect(data![0].id).toBe(ids.matchLink)
  }, T)

  test('un code faux ne renvoie rien', async () => {
    const { data } = await anonC.rpc('match_by_code', { p_code: 'CODE-FAUX' })
    expect((data ?? []).length).toBe(0)
  }, T)

  test('le propriétaire voit les LIBELLÉS de ses clés via la vue dédiée', async () => {
    const { data } = await ownerC.from('my_provider_keys').select('provider')
    expect((data ?? []).length).toBe(1)
  }, T)
})

// ---------------------------------------------------------------------------
// PROTECTION DES MINEURS — déclencheur trg_minor_consent (0002_rls.sql).
// ---------------------------------------------------------------------------
describeDb('Protection des mineurs', () => {
  test('un match alignant un mineur SANS consentement ne peut pas passer public', async () => {
    const { error } = await ownerC.from('matches')
      .update({ visibility: 'public' }).eq('id', ids.matchMinor).select('id')
    expect(error).not.toBeNull()
    expect(error!.message).toContain('Visibilité publique refusée')
  }, T)

  test('le même match passe public une fois le consentement accordé', async () => {
    await admin.from('consents').insert({
      profile_id: ids.minor, kind: 'minor_guardian', granted: true,
      guardian_name: 'Parent Test', guardian_contact: '+221770000000',
    })
    const { error } = await ownerC.from('matches')
      .update({ visibility: 'public' }).eq('id', ids.matchMinor).select('id')
    expect(error).toBeNull()
    // Retour à 'link' pour ne pas perturber les autres tests.
    await admin.from('matches').update({ visibility: 'link' }).eq('id', ids.matchMinor)
  }, T)
})

// ---------------------------------------------------------------------------
// DURCISSEMENT 0025 + EDGE FUNCTIONS (Sous-lot 1A).
// ---------------------------------------------------------------------------
describeDb('0025 · Durcissement sécurité Alpha (1A)', () => {
  const clipStoragePath = `${ids.matchPrivate || 'pending'}/${RUN}-clip.mp4`
  let realClipPath = ''
  let clipId = ''

  afterAll(async () => {
  if (!envReady) return
    if (clipId) await admin.from('clips').delete().eq('id', clipId)
    if (realClipPath) await admin.storage.from('clips').remove([realClipPath])
  }, T)

  test('anon ne peut pas appeler credits_balance ni disable_admin_mode', async () => {
    const cBal = await anonC.rpc('credits_balance', { p_owner: ids.owner })
    expect(cBal.error).not.toBeNull()
    const cDis = await anonC.rpc('disable_admin_mode')
    expect(cDis.error).not.toBeNull()
  }, T)

  test('un tiers authentifié ne lit pas credits_balance d’un autre compte, le propriétaire oui', async () => {
    const ko = await outsiderC.rpc('credits_balance', { p_owner: ids.owner })
    expect(ko.error).not.toBeNull()
    const ok = await ownerC.rpc('credits_balance', { p_owner: ids.owner })
    expect(ok.error).toBeNull()
  }, T)

  test('le propriétaire ne peut pas modifier directement score_a / score_source sur matches', async () => {
    const { error } = await ownerC
      .from('matches')
      .update({ score_a: 99, score_source: 'validated' })
      .eq('id', ids.matchPrivate)
      .select('id')
    expect(error).not.toBeNull()
  }, T)

  test('profiles_public masque les mineurs et les âges inconnus, expose les adultes aux comptes connectés, refuse anon', async () => {
    const { data: minorRows, error: mErr } = await outsiderC
      .from('profiles_public')
      .select('id')
      .eq('id', ids.minor)
    expect(mErr).toBeNull()
    expect(minorRows).toEqual([])

    const { data: ownerRows, error: oErr } = await outsiderC
      .from('profiles_public')
      .select('id')
      .eq('id', ids.owner)
    expect(oErr).toBeNull()
    expect((ownerRows ?? []).length).toBe(1)

    // 0039 (QA-06) : un profil sans année de naissance n'est pas exposé (mineur par défaut)…
    const { data: unknownRows, error: uErr } = await ownerC
      .from('profiles_public')
      .select('id')
      .eq('id', ids.outsider)
    expect(uErr).toBeNull()
    expect(unknownRows).toEqual([])

    // … et la vue n'est plus lisible sans compte.
    const anonC = createClient(safeUrl, safeAnon, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: anonRows, error: aErr } = await anonC.from('profiles_public').select('id').limit(1)
    expect(aErr).not.toBeNull()
  }, T)

  test('bucket clips privé : bloqué pour tiers, signé via signed-clip-url pour joueur aligné', async () => {
    void clipStoragePath
    realClipPath = `${ids.matchPrivate}/${ids.recording}/${RUN}-clip.mp4`
    const up = await admin.storage
      .from('clips')
      .upload(realClipPath, Buffer.from('clip-synthetique', 'utf8'), { contentType: 'video/mp4', upsert: true })
    expect(up.error).toBeNull()

    const ins = await admin
      .from('clips')
      .insert({
        match_id: ids.matchPrivate,
        lineup_id: ids.lineupPlayer,
        kind: 'goal',
        uri: `clips/${realClipPath}`,
        status: 'ready',
      })
      .select('id')
      .single()
    expect(ins.error).toBeNull()
    clipId = ins.data!.id

    const directDenied = await outsiderC.storage.from('clips').createSignedUrl(realClipPath, 300)
    expect(Boolean(directDenied.error)).toBe(true)

    const edgeDenied = await outsiderC.functions.invoke('signed-clip-url', { body: { clipId } })
    expect(edgeDenied.error).not.toBeNull()

    const edgeAllowed = await playerC.functions.invoke('signed-clip-url', { body: { clipId, expiresSec: 300 } })
    expect(edgeAllowed.error).toBeNull()
    expect(String((edgeAllowed.data as { url?: string } | null)?.url ?? '')).toContain('/storage/v1/object/sign/clips/')
  }, T)

  test('presign-r2-upload refuse un chemin hors {matchId}/{recordingId}/ et signe un chemin conforme', async () => {
    const evil = await ownerC.functions.invoke('presign-r2-upload', {
      body: {
        matchId: ids.matchPrivate,
        recordingId: ids.recording,
        path: `${ids.matchLink}/${ids.recording}/ecrasement.mp4`,
      },
    })
    expect(evil.error).not.toBeNull()

    const ok = await ownerC.functions.invoke('presign-r2-upload', {
      body: {
        matchId: ids.matchPrivate,
        recordingId: ids.recording,
        path: `${ids.matchPrivate}/${ids.recording}/0001.mp4`,
      },
    })
    expect(ok.error).toBeNull()
    expect((ok.data as { key?: string } | null)?.key).toBe(`matches/${ids.matchPrivate}/${ids.recording}/0001.mp4`)
  }, T)

  test('dispatch-runpod refuse un non-admin et une signature webhook forgée', async () => {
    const nonAdmin = await ownerC.functions.invoke('dispatch-runpod', {
      body: { action: 'dispatch', jobId: 1 },
    })
    expect(nonAdmin.error).not.toBeNull()

    const res = await fetch(`${safeUrl}/functions/v1/dispatch-runpod?action=webhook&jobId=1&sig=${'a'.repeat(64)}`, {
      method: 'POST',
    })
    expect([403, 503]).toContain(res.status)
  }, T)
})

describeDb('0026 · Tagging pistes & réclamation joueur (2B)', () => {
  test('seul le responsable tague une piste, anon refusé et place réclamée protégée', async () => {
    const deniedTag = await outsiderC.rpc('tag_player_track', {
      p_match_id: ids.matchLink,
      p_track_id: 777,
      p_side: 'A',
      p_guest_name: 'Intrus',
      p_shirt_number: 9,
    })
    expect(deniedTag.error).not.toBeNull()

    const tagged = await ownerC.rpc('tag_player_track', {
      p_match_id: ids.matchLink,
      p_track_id: 777,
      p_side: 'A',
      p_guest_name: 'Moussa',
      p_shirt_number: 10,
    })
    expect(tagged.error).toBeNull()
    const lineupId = tagged.data as string
    expect(typeof lineupId).toBe('string')

    const anonClaim = await anonC.rpc('claim_match_lineup', {
      p_code: ids.joinCodeLink,
      p_lineup_id: lineupId,
    })
    expect(anonClaim.error).not.toBeNull()

    const claimed = await playerC.rpc('claim_match_lineup', {
      p_code: ids.joinCodeLink,
      p_lineup_id: lineupId,
    })
    expect(claimed.error).toBeNull()
    expect((claimed.data as { match_id?: string; already_claimed?: boolean })?.match_id).toBe(ids.matchLink)
    expect((claimed.data as { already_claimed?: boolean })?.already_claimed).toBe(false)

    const hijack = await outsiderC.rpc('claim_match_lineup', {
      p_code: ids.joinCodeLink,
      p_lineup_id: lineupId,
    })
    expect(hijack.error).not.toBeNull()
  }, T)
})

describeDb('0027 · Profils & Arbitre (3A)', () => {
  test('seul le responsable ou arbitre assigné enregistre un carton et valide le score', async () => {
    const anonEvent = await anonC.rpc('record_referee_event', {
      p_match_id: ids.matchLink,
      p_t_ms: 120000,
      p_type: 'card_yellow',
      p_side: 'A',
      p_note: 'Test anon',
    })
    expect(anonEvent.error).not.toBeNull()

    const outsiderEvent = await outsiderC.rpc('record_referee_event', {
      p_match_id: ids.matchLink,
      p_t_ms: 120000,
      p_type: 'card_yellow',
      p_side: 'A',
      p_note: 'Test tiers',
    })
    expect(outsiderEvent.error).not.toBeNull()

    const outsiderValidate = await outsiderC.rpc('referee_validate_match', {
      p_match_id: ids.matchLink,
      p_score_a: 9,
      p_score_b: 9,
    })
    expect(outsiderValidate.error).not.toBeNull()

    // Le propriétaire peut créer une invitation d'arbitre (my_role_level('match', ...))
    const inv = await ownerC.rpc('create_invitation', {
      p_scope_type: 'match',
      p_scope_id: ids.matchLink,
      p_role: 'referee',
      p_max_uses: 1,
      p_ttl_hours: 24,
    })
    expect(inv.error).toBeNull()
    const invRow = Array.isArray(inv.data) ? inv.data[0] : inv.data
    const token = (invRow as { token?: string } | null)?.token
    expect(typeof token).toBe('string')

    const accepted = await playerC.rpc('accept_invitation', { p_token: token! })
    expect(accepted.error).toBeNull()

    const refCard = await playerC.rpc('record_referee_event', {
      p_match_id: ids.matchLink,
      p_t_ms: 600000,
      p_type: 'card_yellow',
      p_side: 'B',
      p_note: 'Antijeu',
    })
    expect(refCard.error).toBeNull()
    expect(typeof refCard.data).toBe('number')

    const refValidate = await playerC.rpc('referee_validate_match', {
      p_match_id: ids.matchLink,
      p_score_a: 2,
      p_score_b: 1,
    })
    expect(refValidate.error).toBeNull()
    expect(refValidate.data).toBe(true)
  }, T)
})

describeDb('0028 · Clubs, Stades & Recruteurs (3B)', () => {
  test('paramètres club réservés au staff org et annuaire recruteurs protégé contre les mineurs', async () => {
    const anonScout = await anonC.rpc('scout_players', { p_search: RUN })
    expect(anonScout.error).not.toBeNull()

    const outsiderClub = await outsiderC.rpc('update_org_club_settings', {
      p_org_id: ids.org,
      p_city: 'Intrusion',
      p_home_venue_id: null,
      p_home_pitch_id: null,
      p_primary_color: '#111111',
      p_secondary_color: '#ffffff',
    })
    expect(outsiderClub.error).not.toBeNull()

    const ownerClub = await ownerC.rpc('update_org_club_settings', {
      p_org_id: ids.org,
      p_city: 'Dakar',
      p_home_venue_id: null,
      p_home_pitch_id: null,
      p_primary_color: '#15803d',
      p_secondary_color: '#ffffff',
    })
    expect(ownerClub.error).toBeNull()
    expect(ownerClub.data).toBe(true)

    // Protection stricte des mineurs même si recruiter_opt_in était forcé en base.
    await admin.from('profiles').update({ recruiter_opt_in: true }).eq('id', ids.minor)
    await admin.from('profiles').update({ birth_year: 1998, recruiter_opt_in: false }).eq('id', ids.player)

    const hiddenRes = await outsiderC.rpc('scout_players', { p_search: null })
    expect(hiddenRes.error).toBeNull()
    const hiddenIds = ((hiddenRes.data as Array<{ profile_id: string }>) ?? []).map((r) => r.profile_id)
    expect(hiddenIds).not.toContain(ids.minor)
    expect(hiddenIds).not.toContain(ids.player)

    // Joueur adulte opt-in : apparaît dans scout_players
    await playerC.from('profiles').update({ recruiter_opt_in: true, city: 'Thiès' }).eq('id', ids.player)
    const visibleRes = await outsiderC.rpc('scout_players', { p_city: 'Thiès' })
    expect(visibleRes.error).toBeNull()
    const visibleIds = ((visibleRes.data as Array<{ profile_id: string }>) ?? []).map((r) => r.profile_id)
    expect(visibleIds).toContain(ids.player)
    expect(visibleIds).not.toContain(ids.minor)
  }, T)
})
