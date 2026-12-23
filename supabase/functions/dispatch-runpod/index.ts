// Edge Function Deno : soumet et suit une tâche d'analyse vidéo sur RunPod Serverless
// sans jamais exposer RUNPOD_API_KEY, RUNPOD_WEBHOOK_SECRET ou les clés R2 côté navigateur.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { unzipSync } from 'https://esm.sh/fflate@0.8.2'
import { inspectRunpodRecovery, RUN_TTL_MS, webResultMemberLimit } from './recovery.ts'
import { captureGroup, missingViews, parseSlot, type CaptureRow } from './views.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, x-application-name, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

function clean(s?: string): string {
  return (s ?? '').trim().replace(/^["']+|["']+$/g, '').trim()
}

function encodeRfc3986(v: string): string {
  return encodeURIComponent(v).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
}

async function hmac(key: Uint8Array, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)))
}

async function sha256Hex(msg: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(msg))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function presignR2(opts: {
  method: 'GET' | 'PUT'
  accountId: string
  accessKey: string
  secretKey: string
  bucket: string
  key: string
  expiresSec?: number
}): Promise<string> {
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const host = `${opts.accountId}.r2.cloudflarestorage.com`
  const encodedPath = `/${opts.bucket}/${opts.key.split('/').map(encodeRfc3986).join('/')}`
  const scope = `${dateStamp}/auto/s3/aws4_request`
  const params: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${opts.accessKey}/${scope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(opts.expiresSec ?? 18000)],
    ['X-Amz-SignedHeaders', 'host'],
  ]
  const qs = params
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&')
  const canonical = `${opts.method}\n${encodedPath}\n${qs}\nhost:${host}\n\nhost\nUNSIGNED-PAYLOAD`
  const toSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256Hex(canonical)}`
  let k = await hmac(new TextEncoder().encode(`AWS4${opts.secretKey}`), dateStamp)
  k = await hmac(k, 'auto')
  k = await hmac(k, 's3')
  k = await hmac(k, 'aws4_request')
  const sig = toHex(await hmac(k, toSign))
  return `https://${host}${encodedPath}?${qs}&X-Amz-Signature=${sig}`
}

function getR2Config() {
  const hostEnv = clean(Deno.env.get('SUNU_R2_HOST'))
  const accountId = clean(
    Deno.env.get('SUNU_R2_ACCOUNT_ID') ??
      Deno.env.get('R2_ACCOUNT_ID') ??
      (hostEnv.includes('.r2.') ? hostEnv.split('.r2.')[0] : ''),
  )
  const accessKey = clean(Deno.env.get('SUNU_R2_ACCESS_KEY_ID') ?? Deno.env.get('R2_ACCESS_KEY_ID'))
  const secretKey = clean(Deno.env.get('SUNU_R2_SECRET_ACCESS_KEY') ?? Deno.env.get('R2_SECRET_ACCESS_KEY'))
  const inputBucket = clean(Deno.env.get('SUNU_R2_INPUT_BUCKET')) || 'sunu-match-netlify-input'
  const outputBucket = clean(Deno.env.get('SUNU_R2_OUTPUT_BUCKET')) || inputBucket
  return { accountId, accessKey, secretKey, inputBucket, outputBucket }
}

const MAX_WEB_BYTES = 400_000
/** Budget de détection d'une tâche RunPod (s) ; au-delà, pause et reprise automatique. */
const RUN_BUDGET_S = 12_600
/** Durée de validité des URL d'envoi : couvre une tâche entière (5 h) avec marge. */
const URL_TTL_S = 21_600
/** Reprises automatiques au plus par analyse (garde-fou de dépense). */
const MAX_CONTINUATIONS = 4
const MAX_ZIP_BYTES = 8_000_000

async function r2OutputExists(r2: ReturnType<typeof getR2Config>, key: string): Promise<boolean> {
  const url = await presignR2({ method: 'GET', ...r2, bucket: r2.outputBucket, key, expiresSec: 300 })
  const probe = await fetch(url, { headers: { Range: 'bytes=0-0' } })
  await probe.body?.cancel()
  if (probe.status === 404) return false
  if (!probe.ok) throw new Error(`Lecture de l’état de sauvegarde sur R2 impossible (${probe.status})`)
  return true
}

async function publishRunpodOutput(opts: {
  // deno-lint-ignore no-explicit-any
  serviceClient: any
  r2: ReturnType<typeof getR2Config>
  matchId: string
  recordingId: string
  attemptPrefix: string
}) {
  const prefix = `${opts.matchId}/${opts.recordingId}`
  const summaryUrl = await presignR2({
    method: 'GET',
    accountId: opts.r2.accountId,
    accessKey: opts.r2.accessKey,
    secretKey: opts.r2.secretKey,
    bucket: opts.r2.outputBucket,
    key: `${opts.attemptPrefix}summary.json`,
    expiresSec: 900,
  })
  const zipUrl = await presignR2({
    method: 'GET',
    accountId: opts.r2.accountId,
    accessKey: opts.r2.accessKey,
    secretKey: opts.r2.secretKey,
    bucket: opts.r2.outputBucket,
    key: `${opts.attemptPrefix}web-results.zip`,
    expiresSec: 900,
  })

  const [sumRes, zipRes] = await Promise.all([fetch(summaryUrl), fetch(zipUrl)])
  if (!sumRes.ok) throw new Error(`summary.json indisponible sur R2 (${sumRes.status})`)
  if (!zipRes.ok) throw new Error(`web-results.zip indisponible sur R2 (${zipRes.status})`)

  const summaryBytes = new Uint8Array(await sumRes.arrayBuffer())
  if (summaryBytes.byteLength > MAX_WEB_BYTES) throw new Error('summary.json dépasse 400 Ko')
  const zipBytes = new Uint8Array(await zipRes.arrayBuffer())
  if (zipBytes.byteLength > MAX_ZIP_BYTES) throw new Error('Archive web-results.zip trop volumineuse')
  const entries = new Set<string>()
  let totalBytes = 0
  const unpacked = unzipSync(zipBytes, { filter: entry => {
    const limit = webResultMemberLimit(entry.name)
    if (!limit || entries.has(entry.name) || entries.size >= 301) {
      throw new Error('Structure de l’archive du rapport invalide.')
    }
    if (entry.originalSize > limit) {
      throw new Error(`${entry.name} dépasse la limite de publication (${entry.originalSize} octets).`)
    }
    totalBytes += entry.originalSize
    if (totalBytes > 64_000_000) throw new Error('Rapport décompressé trop volumineux.')
    entries.add(entry.name)
    return true
  } })
  const names = Object.keys(unpacked)
  if (!unpacked['meta.json']) throw new Error('Le rapport ne contient pas meta.json.')
  const manifest = JSON.parse(new TextDecoder().decode(unpacked['meta.json']))
  if (!Array.isArray(manifest.timeline?.files) ||
      manifest.timeline.files.some((name: string) => !/^timeline-[0-9]{3}\.json$/.test(name) || !unpacked[name])) {
    throw new Error('Frise incomplète dans le rapport sauvegardé sur R2')
  }

  // Publie la frise par petits lots, puis meta.json en dernier.
  const timelines = names.filter((n) => n !== 'meta.json').sort()
  const uploadTimeline = async (name: string) => {
    const { error } = await opts.serviceClient.storage
      .from('proxies')
      .upload(`${prefix}/analyse/${name}`, unpacked[name], { contentType: 'application/json', upsert: true })
    if (error) throw new Error(`Publication ${name} impossible: ${error.message}`)
  }
  for (let i = 0; i < timelines.length; i += 8) {
    await Promise.all(timelines.slice(i, i + 8).map(uploadTimeline))
  }
  await uploadTimeline('meta.json')
  const { error: sumErr } = await opts.serviceClient.storage
    .from('proxies')
    .upload(`${prefix}/summary.json`, summaryBytes, { contentType: 'application/json', upsert: true })
  if (sumErr) throw new Error(`Publication summary.json impossible: ${sumErr.message}`)
}

/** Nom du fichier complet que le worker dépose pour cette capture, ou null si elle l'est déjà. */
function joinedName(label: string, raw: string): 'panorama.mp4' | 'match.mp4' | null {
  if (raw.endsWith('/panorama.mp4') || raw.endsWith('/match.mp4')) return null
  if (parseSlot(label)) return 'panorama.mp4'
  return /\/0000\.[a-z0-9]+$/i.test(raw) ? 'match.mp4' : null
}

/**
 * Vidéo réunie par le worker (plusieurs téléphones, ou segments d'un seul) : elle devient la
 * vidéo du match. La première vidéo d'origine reste dans master_uri. Renvoie vrai si adoptée.
 */
async function adoptJoinedVideo(
  // deno-lint-ignore no-explicit-any
  serviceClient: any,
  r2: ReturnType<typeof getR2Config>,
  matchId: string,
  recordingId: string,
): Promise<boolean> {
  const { data: rec } = await serviceClient.from('recordings')
    .select('raw_uri, master_uri, device_label').eq('id', recordingId).maybeSingle()
  const raw = String(rec?.raw_uri ?? '')
  const name = joinedName(String(rec?.device_label ?? ''), raw)
  if (!name) return raw.endsWith('/panorama.mp4')
  const key = `matches/${matchId}/${recordingId}/${name}`
  const head = await presignR2({
    method: 'GET', accountId: r2.accountId, accessKey: r2.accessKey, secretKey: r2.secretKey,
    bucket: r2.inputBucket, key, expiresSec: 300,
  })
  const probe = await fetch(head, { headers: { Range: 'bytes=0-0' } })
  await probe.body?.cancel()
  if (!probe.ok) return false
  const { error } = await serviceClient.from('recordings').update({
    raw_uri: `r2://${key}`,
    master_uri: rec?.master_uri ?? raw,
    ...(name === 'panorama.mp4' ? { capture_profile: 'multi_cam' } : {}),
  }).eq('id', recordingId)
  if (error) throw new Error(error.message)
  return true
}

/** Message affiché quand la vue du terrain est prête et attend les repères. */
const PREPARED = 'Vue du terrain prête : place les repères, puis lance l’analyse.'

async function signWebhook(secret: string, jobId: number): Promise<string> {
  return toHex(await hmac(new TextEncoder().encode(secret), `runpod-webhook:${jobId}`))
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * QA-09 : temps GPU facturé (s) et coût estimé en centimes de dollar, d'après `executionTime`
 * (ms) renvoyé par RunPod. Tarif par défaut : 0,000208 $/s (GPU 24 Go RunPod, 0,75 $/h constaté le 09/12/2026),
 * à ajuster avec SUNU_GPU_USD_PER_SECOND. Rien n'est écrit si RunPod ne donne pas la durée.
 */
export function gpuUsage(executionMs: unknown, usdPerSecond?: string | null): { gpu_seconds?: number; cost_cents?: number } {
  const ms = Number(executionMs)
  if (!Number.isFinite(ms) || ms <= 0) return {}
  const rate = Number(usdPerSecond)
  const perSecond = Number.isFinite(rate) && rate > 0 ? rate : 0.000208
  const seconds = Math.round(ms / 10) / 100
  return { gpu_seconds: seconds, cost_cents: Math.round(seconds * perSecond * 100 * 10000) / 10000 }
}

/** Liste d'e-mails autorisés pendant l'alpha (minuscules) ; vide = tout compte connecté. */
export function parseAllowlist(raw: string | undefined | null): Set<string> {
  return new Set((raw ?? '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))
}

/**
 * Vérifie liste blanche et quota quotidien avant d'engager du GPU payant.
 * Renvoie un message à afficher si l'analyse est refusée, sinon null.
 * Le quota compte les tâches de détection créées sur 24 h pour les matchs du compte ;
 * relancer la même tâche ne consomme rien de plus.
 */
async function alphaGate(
  admin: ReturnType<typeof createClient>,
  userId: string,
  email: string,
  jobId: number,
): Promise<string | null> {
  // Liste gérée par le super admin dans la console (table alpha_access, migration 0033),
  // complétée par le secret SUNU_ALPHA_ALLOWLIST. Vide des deux côtés = ouvert.
  const allow = parseAllowlist(Deno.env.get('SUNU_ALPHA_ALLOWLIST'))
  const { data: listed, error: listErr } = await admin.rpc('alpha_access_allowed', { p_user: userId })
  // En cas d'erreur de lecture de la liste, on n'empêche pas l'analyse (dégradation gracieuse).
  const okByTable = listErr ? true : Boolean(listed)
  const okByEnv = allow.size > 0 && allow.has(email.toLowerCase())
  if (!okByTable && !okByEnv) {
    return 'Alpha privée : ton compte n’est pas encore activé pour l’analyse IA. Demande l’accès à l’équipe SUNU MATCH.'
  }
  const limit = Math.max(0, Number(Deno.env.get('SUNU_DAILY_GPU_ANALYSES') ?? 3) || 3)
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const { data: mine } = await admin.from('matches').select('id').eq('owner_id', userId)
    .gte('created_at', new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString()).limit(500)
  const ids = ((mine ?? []) as Array<{ id: string }>).map((m) => m.id)
  if (!ids.length) return null
  const { data: recent } = await admin.from('jobs').select('id').eq('type', 'detect')
    .in('match_id', ids).gte('queued_at', since).limit(limit + 10)
  const recentIds = ((recent ?? []) as Array<{ id: number }>).map((j) => j.id)
  const others = recentIds.filter((id) => id !== jobId).length
  if (others >= limit) {
    return `Limite alpha atteinte : ${limit} analyses IA par 24 h. Réessaie demain ou demande une hausse à l’équipe SUNU MATCH.`
  }
  return null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: 'Configuration Supabase manquante' }, 503)

    const webhookSecret = clean(Deno.env.get('RUNPOD_WEBHOOK_SECRET'))
    const url = new URL(req.url)
    const isWebhook = url.searchParams.get('action') === 'webhook'
    let action: 'dispatch' | 'poll' = 'dispatch'
    let jobId = 0
    let requestedSampleFps: 5 | 10 = 5
    let bodyPayload: Record<string, unknown> = {}
    let webhookEvent: Record<string, unknown> | null = null

    if (isWebhook) {
      if (!webhookSecret) {
        return json(
          { error: 'Secret RUNPOD_WEBHOOK_SECRET manquant dans Supabase Secrets.', needsSecrets: true },
          503,
        )
      }
      jobId = Number(url.searchParams.get('jobId'))
      const sig = clean(url.searchParams.get('sig') ?? '')
      if (!Number.isFinite(jobId) || jobId <= 0) return json({ error: 'jobId webhook invalide' }, 400)
      const expected = await signWebhook(webhookSecret, jobId)
      if (!safeEqualHex(sig, expected)) return json({ error: 'Signature webhook invalide' }, 403)
      action = 'poll'
      webhookEvent = await req.json().catch(() => null)
    } else {
      const authHeader = req.headers.get('Authorization')
      if (!authHeader) return json({ error: 'Authentification requise' }, 401)

      const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } })
      const { data: { user } } = await userClient.auth.getUser()
      if (!user) return json({ error: 'Session invalide' }, 401)

      if (!webhookSecret) {
        return json(
          {
            error: 'Secret RUNPOD_WEBHOOK_SECRET manquant dans Supabase Secrets (ne jamais réutiliser service_role).',
            needsSecrets: true,
          },
          503,
        )
      }

      bodyPayload = (await req.json().catch(() => ({}))) as Record<string, unknown>
      action = bodyPayload?.action === 'poll' ? 'poll' : 'dispatch'
      jobId = Number(bodyPayload?.jobId)
      if (!Number.isFinite(jobId) || jobId <= 0) return json({ error: 'jobId invalide' }, 400)
      requestedSampleFps = bodyPayload?.sampleFps === 10 ? 10 : 5

      // Lot 5A : RunPod est le moteur par défaut. Tout responsable du match
      // (can_write_match) ou le super admin peut lancer ; la lecture du statut
      // suit can_read_match. Les tiers restent refusés (403).
      const lookup = createClient(supabaseUrl, serviceKey)
      const { data: jobRow } = await lookup.from('jobs').select('match_id, type').eq('id', jobId).maybeSingle()
      const jobMatchId = (jobRow as { match_id?: string } | null)?.match_id
      if (!jobMatchId) return json({ error: `Tâche #${jobId} introuvable` }, 404)
      if (action === 'dispatch' && (jobRow as { type?: string }).type !== 'detect') {
        return json({ error: 'Seules les détections partent sur RunPod.' }, 400)
      }
      const permission = action === 'dispatch' ? 'can_launch_cloud_analysis' : 'can_read_match'
      const [{ data: allowed }, { data: isSuper }] = await Promise.all([
        userClient.rpc(permission, { p_match: jobMatchId }),
        userClient.rpc('is_super_admin'),
      ])
      if (!allowed && !isSuper) {
        return json({ error: 'Seuls les responsables du match peuvent lancer ou suivre ce calcul.' }, 403)
      }

      // Alpha privée : garde-fou de dépense GPU (hors super admin).
      // SUNU_ALPHA_ALLOWLIST = e-mails autorisés séparés par des virgules (vide = ouvert) ;
      // SUNU_DAILY_GPU_ANALYSES = analyses lancées par compte sur 24 h glissantes (3 par défaut).
      if (action === 'dispatch' && !isSuper) {
        const gate = await alphaGate(lookup, user.id, user.email ?? '', jobId)
        if (gate) return json({ error: gate, alphaGate: true }, 403)
      }
    }

    const apiKey = clean(Deno.env.get('RUNPOD_API_KEY'))
    const endpointId = clean(Deno.env.get('RUNPOD_ENDPOINT_ID') ?? Deno.env.get('SUNU_RUNPOD_ENDPOINT'))
    if (!apiKey || !endpointId) {
      return json(
        {
          error:
            'RunPod non configuré sur Supabase : ajoute RUNPOD_API_KEY et RUNPOD_ENDPOINT_ID dans les secrets Edge Functions.',
          needsSecrets: true,
        },
        503,
      )
    }

    const r2 = getR2Config()
    if (!r2.accountId || !r2.accessKey || !r2.secretKey) {
      return json({ error: 'Clés R2 manquantes dans les secrets Edge Functions Supabase.', needsSecrets: true }, 503)
    }

    const serviceClient = createClient(supabaseUrl, serviceKey)

    /**
     * Soumet (ou poursuit) une analyse sur RunPod. `continuation` > 0 : reprise automatique
     * d'un match long après une pause au budget de temps (point de reprise sur R2).
     */
    const startRun = async (
      jobId: number,
      requestedSampleFps: 5 | 10,
      tilesRequireRoi: boolean,
      resume: boolean,
      continuation: number,
      requireCheckpoint = false,
    ): Promise<Response> => {
      const { data: claims, error: claimErr } = await serviceClient.rpc('claim_runpod_dispatch', { p_job_id: jobId })
      if (claimErr) return json({ error: claimErr.message }, claimErr.code === 'P0002' ? 404 : 500)
      const claim = (Array.isArray(claims) ? claims[0] : claims) as {
        outcome?: string
        attempt?: number
        remote_id?: string | null
        job_status?: string
        match_id?: string
        recording_id?: string
      } | null
      if (!claim) return json({ error: `Tâche #${jobId} introuvable` }, 404)

      if (claim.outcome === 'already_dispatched') {
        return json({
          ok: true,
          jobId,
          remoteId: claim.remote_id,
          runpodStatus: 'IN_QUEUE',
          jobStatus: claim.job_status,
          alreadyDispatched: true,
        })
      }
      if (claim.outcome === 'in_progress') {
        return json({ error: 'Soumission RunPod déjà en cours pour cette tâche.', inProgress: true }, 409)
      }

      const attempt = Number(claim.attempt || 0)
      const attemptPrefix = `netlify/jobs/${jobId}/${attempt}/`
      const matchId = String(claim.match_id ?? '')
      const recordingId = String(claim.recording_id ?? '')

      const releaseLock = async () => {
        await serviceClient.from('runpod_dispatch').update({ dispatch_started_at: null }).eq('job_id', jobId)
      }

      const { data: rec, error: recErr } = await serviceClient
        .from('recordings')
        .select('id, match_id, status, proxy_uri, raw_uri, capture_profile, device_label, started_at, created_at')
        .eq('id', recordingId)
        .maybeSingle()
      if (recErr || !rec) {
        await releaseLock()
        return json({ error: recErr?.message || 'Enregistrement introuvable' }, 404)
      }

      let sourceUrl = ''
      const rawUri = String(rec.raw_uri ?? '')
      if (rawUri.startsWith('r2://')) {
        sourceUrl = await presignR2({
          method: 'GET',
          accountId: r2.accountId,
          accessKey: r2.accessKey,
          secretKey: r2.secretKey,
          bucket: r2.inputBucket,
          key: rawUri.slice(5),
        })
      } else if (rec.proxy_uri && String(rec.proxy_uri).startsWith('proxies/')) {
        const keyInBucket = String(rec.proxy_uri).slice('proxies/'.length)
        const { data: signed, error: signErr } = await serviceClient.storage
          .from('proxies')
          .createSignedUrl(keyInBucket, 18000)
        if (signErr || !signed?.signedUrl) {
          await releaseLock()
          return json({ error: signErr?.message || 'Aperçu privé indisponible pour RunPod' }, 400)
        }
        sourceUrl = signed.signedUrl
      } else {
        await releaseLock()
        return json({ error: 'Aucune vidéo R2 ou proxy disponible pour cette tâche.' }, 400)
      }

      // Plusieurs téléphones, ou un téléphone filmé en segments : le worker reçoit toutes les
      // vidéos avec leur heure. À plusieurs téléphones, cette tâche ne fait que préparer la vue
      // du terrain ; les repères se placent dessus, puis l'analyse part dans un second temps.
      let views: Array<{ clock: boolean; segments: Array<Record<string, unknown>> }> = []
      let joinedKey: string | null = null
      const label = String(rec.device_label ?? '')
      const joined = rawUri.startsWith('r2://') ? joinedName(label, rawUri) : null
      const prepare = joined === 'panorama.mp4'
      if (joined) {
        let group: (CaptureRow | null)[] = [rec as CaptureRow]
        if (prepare) {
          const { data: rows, error: rowsErr } = await serviceClient.from('recordings')
            .select('id, raw_uri, device_label, status, started_at, created_at')
            .eq('match_id', matchId).neq('status', 'failed')
          if (rowsErr) { await releaseLock(); return json({ error: rowsErr.message }, 500) }
          group = captureGroup((rows ?? []) as CaptureRow[], rec as CaptureRow)
          const missing = missingViews(group)
          if (missing) { await releaseLock(); return json({ error: missing }, 409) }
        }
        const { data: parts, error: partsErr } = await serviceClient.from('recording_segments')
          .select('recording_id, idx, uri, started_at, duration_ms')
          .in('recording_id', group.map((r) => r!.id)).eq('uploaded', true).like('uri', 'r2/%')
          .order('idx', { ascending: true }).limit(2000)
        if (partsErr) { await releaseLock(); return json({ error: partsErr.message }, 500) }
        const sign = (key: string) => presignR2({
          method: 'GET', accountId: r2.accountId, accessKey: r2.accessKey, secretKey: r2.secretKey,
          bucket: r2.inputBucket, key, expiresSec: URL_TTL_S,
        })
        views = await Promise.all(group.map(async (view) => {
          const own = ((parts ?? []) as Array<{ recording_id: string; uri: string; started_at: string | null; duration_ms: number | null }>)
            .filter((p) => p.recording_id === view!.id)
          const files = own.length
            ? own.map((p) => ({ key: p.uri.slice(3), start: p.started_at ? Date.parse(p.started_at) : null, duration: p.duration_ms }))
            : [{ key: String(view!.raw_uri).slice(5), start: null, duration: null }]
          return {
            clock: parseSlot(view!.device_label)?.clock ?? false,
            segments: await Promise.all(files.map(async (f) => ({ url: await sign(f.key), start_ms: f.start, duration_ms: f.duration }))),
          }
        }))
        if (!prepare && views[0].segments.length < 2) views = []
        else joinedKey = `matches/${matchId}/${recordingId}/${joined}`
      }

      const [{ data: match }, { data: cal }, { data: recCal }] = await Promise.all([
        serviceClient
          .from('matches')
          .select('format, venue_pitch_id, camera_spot_id, pitch_profiles(length_m, width_m, marking)')
          .eq('id', matchId)
          .maybeSingle(),
        serviceClient
          .from('pitch_calibrations')
          .select('strategy, polygon, reference_ms')
          .eq('recording_id', recordingId)
          .maybeSingle(),
        serviceClient
          .from('recording_calibrations')
          .select('landmarks, reference_ms')
          .eq('recording_id', recordingId)
          .maybeSingle(),
      ])

      // Repères posés avant la réunion des téléphones : ils visent l'image d'un seul téléphone,
      // on les reconnaît à l'empreinte notée au moment où la vue du terrain a été adoptée.
      const { data: before } = await serviceClient.from('jobs').select('payload').eq('id', jobId).maybeSingle()
      const kept = (before?.payload ?? {}) as { stale?: string[]; view?: unknown }
      const stale = (kept.stale ?? []).map(String)
      const usable = async (value: unknown) => !prepare && !stale.includes(await sha256Hex(JSON.stringify(value ?? null)))
      const landmarks = Array.isArray(recCal?.landmarks) && await usable(recCal.landmarks) ? recCal.landmarks : []
      let venueMap: Record<string, unknown> | null = null
      const venuePitchId = (match as { venue_pitch_id?: string | null } | null)?.venue_pitch_id
      if (venuePitchId) {
        const { data: vp } = await serviceClient
          .from('venue_pitches')
          .select('field_id, polygon_m')
          .eq('id', venuePitchId)
          .maybeSingle()
        const fieldId = (vp as { field_id?: string } | null)?.field_id
        if (vp && fieldId) {
          const { data: vf } = await serviceClient
            .from('venue_fields')
            .select('length_m, width_m, marking_template, custom_lines')
            .eq('id', fieldId)
            .maybeSingle()
          if (vf) {
            venueMap = {
              length_m: Number((vf as { length_m: number }).length_m),
              width_m: Number((vf as { width_m: number }).width_m),
              marking_template: (vf as { marking_template?: string }).marking_template ?? 'full_11',
              custom_lines: (vf as { custom_lines?: unknown }).custom_lines ?? [],
              pitch_polygon_m: (vp as { polygon_m?: unknown }).polygon_m ?? [],
            }
          }
        }
      } else if (landmarks.length >= 4 && match?.pitch_profiles) {
        const pp = match.pitch_profiles as { length_m?: number; width_m?: number; marking?: string }
        const lm = Number(pp.length_m || 105)
        const wm = Number(pp.width_m || 68)
        venueMap = {
          length_m: lm,
          width_m: wm,
          marking_template: pp.marking === 'half' ? 'half_pitch' : pp.marking === 'none' ? 'none' : 'full_11',
          pitch_polygon_m: [[0, 0], [wm, 0], [wm, lm], [0, lm]],
        }
      }

      const fixed = rec.capture_profile === 'fixed_wide' || Boolean(parseSlot(label))
      const polygon = cal?.strategy === 'polygon' && await usable(cal.polygon) ? cal.polygon : null
      const highPrecision = requestedSampleFps === 10
      const options = {
        precision: 'fp16',
        sample_fps: requestedSampleFps,
        web_results: true,
        camera: fixed ? 'fixed' : 'moving',
        polygon,
        venue_map: venueMap,
        landmarks: landmarks.length ? landmarks : null,
        roi: true,
        tiles: true,
        tiles_require_roi: tilesRequireRoi,
        tile_every: highPrecision ? 2 : 3,
        batch_size: highPrecision ? 8 : 4,
        reference_ms: recCal?.reference_ms ?? cal?.reference_ms ?? 0,
        // Matchs longs : détection bornée à 3 h 30 par tâche, point de reprise toutes les 10 min.
        time_budget_s: RUN_BUDGET_S,
        checkpoint_every_s: 600,
        resume,
        resume_required: requireCheckpoint,
        pitch: match?.pitch_profiles ?? {},
        match_format: match?.format ?? '11v11',
      }

      const outArtifacts = ['summary.json', 'tracks.parquet', 'detections.parquet', 'web-results.zip'] as const
      const putUrls: Record<string, string> = {}
      for (const name of outArtifacts) {
        putUrls[name] = await presignR2({
          method: 'PUT',
          accountId: r2.accountId,
          accessKey: r2.accessKey,
          secretKey: r2.secretKey,
          bucket: r2.outputBucket,
          key: attemptPrefix + name,
          expiresSec: URL_TTL_S, // l'envoi final arrive jusqu'à 5 h après le départ
        })
      }
      // Point de reprise : même clé pour toutes les tentatives de cette tâche.
      const checkpointKey = `netlify/jobs/${jobId}/checkpoint.json.gz`
      putUrls['checkpoint.json.gz'] = await presignR2({
        method: 'PUT', accountId: r2.accountId, accessKey: r2.accessKey, secretKey: r2.secretKey,
        bucket: r2.outputBucket, key: checkpointKey, expiresSec: URL_TTL_S,
      })
      const checkpointUrl = await presignR2({
        method: 'GET', accountId: r2.accountId, accessKey: r2.accessKey, secretKey: r2.secretKey,
        bucket: r2.outputBucket, key: checkpointKey, expiresSec: URL_TTL_S,
      })

      if (joinedKey && joined) {
        // La vidéo réunie rejoint les vidéos du match (lisible via presign-r2-upload « get »).
        putUrls[joined] = await presignR2({
          method: 'PUT', accountId: r2.accountId, accessKey: r2.accessKey, secretKey: r2.secretKey,
          bucket: r2.inputBucket, key: joinedKey, expiresSec: URL_TTL_S,
        })
      }

      const webhookSig = await signWebhook(webhookSecret, jobId)
      const webhookUrl = `${supabaseUrl}/functions/v1/dispatch-runpod?action=webhook&jobId=${jobId}&sig=${webhookSig}`

      const rpRes = await fetch(`https://api.runpod.ai/v2/${endpointId}/run`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          input: {
            version: 1, options, put_urls: putUrls, checkpoint_url: checkpointUrl,
            ...(views.length ? { views } : { source_url: sourceUrl }),
          },
          webhook: webhookUrl,
          // 5 h au plus par tâche (détection bornée à 3 h 30 + suivi, statistiques, envois).
          policy: { executionTimeout: 18_000_000, ttl: RUN_TTL_MS },
        }),
      })
      const rpRaw = await rpRes.text()
      let rpJson: { id?: string; status?: string; error?: string } = {}
      try {
        rpJson = JSON.parse(rpRaw)
      } catch {
        rpJson = { error: rpRaw }
      }
      if (!rpRes.ok || !rpJson.id) {
        await releaseLock()
        await serviceClient
          .from('jobs')
          .update({ error: `RunPod HTTP ${rpRes.status}: ${rpJson.error ?? rpRaw.slice(0, 180)}` })
          .eq('id', jobId)
        return json({ error: `Refus RunPod (${rpRes.status}) : ${rpJson.error ?? rpRaw.slice(0, 180)}` }, 502)
      }

      await serviceClient
        .from('runpod_dispatch')
        .update({ remote_id: rpJson.id, dispatch_started_at: null })
        .eq('job_id', jobId)
      await serviceClient
        .from('jobs')
        .update({
          status: 'running',
          provider: 'runpod',
          attempts: attempt,
          error: null,
          started_at: new Date().toISOString(),
          finished_at: null,
          locked_until: new Date(Date.now() + RUN_TTL_MS).toISOString(),
          payload: { sample_fps: requestedSampleFps, tiles_require_roi: tilesRequireRoi, continuation, prepare,
                     ...(stale.length ? { stale } : {}), ...(kept.view ? { view: kept.view } : {}) },
        })
        .eq('id', jobId)

      return json({
        ok: true,
        jobId,
        remoteId: rpJson.id,
        runpodStatus: rpJson.status ?? 'IN_QUEUE',
        jobStatus: 'running',
      })
    }

    if (action === 'dispatch') {
      const { data: prev } = await serviceClient.from('jobs').select('status,payload').eq('id', jobId).maybeSingle()
      const recovery = prev?.payload?.runpod_recovery
      if (recovery === 'missing') {
        return json({ error: 'Aucun point de reprise disponible. Une nouvelle analyse doit être demandée explicitement.' }, 409)
      }
      const requireCheckpoint = recovery === 'checkpoint'
      if (requireCheckpoint && !await r2OutputExists(r2, `netlify/jobs/${jobId}/checkpoint.json.gz`)) {
        return json({ error: 'Le point de reprise n’est plus disponible sur R2.' }, 409)
      }
      // Relance après un échec : on repart du point de reprise s'il existe ; après une
      // analyse terminée (moteur amélioré, autres réglages), on repart de zéro.
      const resume = (prev as { status?: string } | null)?.status !== 'done'
      const tiles = typeof bodyPayload?.tilesRequireRoi === 'boolean' ? bodyPayload.tilesRequireRoi : true
      const sampleFps = requireCheckpoint ? (prev?.payload?.sample_fps === 10 ? 10 : 5) : requestedSampleFps
      return await startRun(jobId, sampleFps, requireCheckpoint ? prev?.payload?.tiles_require_roi !== false : tiles,
                            resume, 0, requireCheckpoint)
    }

    // action === 'poll'
    const { data: job, error: jobErr } = await serviceClient
      .from('jobs')
      .select('id, match_id, recording_id, attempts, status, provider, started_at, locked_until, gpu_seconds, cost_cents, payload')
      .eq('id', jobId)
      .maybeSingle()
    if (jobErr || !job) return json({ error: jobErr?.message || `Tâche #${jobId} introuvable` }, 404)
    // Coût cumulé de la tâche : une analyse longue enchaîne plusieurs passages RunPod.
    const addUsage = (executionMs: unknown) => {
      const u = gpuUsage(executionMs, Deno.env.get('SUNU_GPU_USD_PER_SECOND'))
      if (u.gpu_seconds === undefined) return {}
      return {
        gpu_seconds: Math.round((Number(job.gpu_seconds || 0) + u.gpu_seconds) * 100) / 100,
        cost_cents: Math.round((Number(job.cost_cents || 0) + (u.cost_cents ?? 0)) * 10000) / 10000,
      }
    }

    const { data: disp } = await serviceClient
      .from('runpod_dispatch')
      .select('job_id, recording_id, remote_id')
      .eq('job_id', jobId)
      .maybeSingle()

    const remoteId = disp?.remote_id
    if (job.status === 'done') {
      return json({ ok: true, jobId: job.id, remoteId, runpodStatus: 'COMPLETED', jobStatus: 'done' })
    }
    if (!remoteId) {
      return json({
        ok: false,
        jobId: job.id,
        remoteId: null,
        runpodStatus: 'NOT_DISPATCHED',
        jobStatus: job.status,
        error: 'Cette tâche est en file locale sans identifiant RunPod distant.',
      })
    }

    const attemptPrefix = `netlify/jobs/${job.id}/${Number(job.attempts || 0)}/`
    const publish = async (executionTime?: number) => {
      const lock = new Date().toISOString()
      const stale = new Date(Date.now() - 5 * 60_000).toISOString()
      const { data: reservation, error: reserveError } = await serviceClient.from('runpod_dispatch')
        .update({ dispatch_started_at: lock }).eq('job_id', job.id).eq('remote_id', remoteId)
        .or(`dispatch_started_at.is.null,dispatch_started_at.lt.${stale}`).select('job_id').maybeSingle()
      if (reserveError) throw new Error(reserveError.message)
      if (!reservation) return json({ ok: true, jobId, remoteId, runpodStatus: 'STATUS_PENDING', jobStatus: 'running' })
      try {
        const { data: current, error: currentError } = await serviceClient.from('jobs')
          .select('status,attempts').eq('id', job.id).single()
        if (currentError) throw new Error(currentError.message)
        if (current.attempts !== job.attempts || !['running', 'done'].includes(current.status)) {
          return json({ ok: false, jobId, runpodStatus: 'STATUS_PENDING', error: 'La tentative a changé pendant la publication.' })
        }
        if (current.status === 'running') {
          await publishRunpodOutput({ serviceClient, r2, matchId: job.match_id, recordingId: job.recording_id, attemptPrefix })
          await adoptJoinedVideo(serviceClient, r2, job.match_id, job.recording_id)
          const { error: recordingError } = await serviceClient.from('recordings').update({ status: 'ready' })
            .eq('id', job.recording_id)
          if (recordingError) throw new Error(recordingError.message)
          const { data: latest, error: latestError } = await serviceClient.from('recordings').select('id')
            .eq('match_id', job.match_id).order('created_at', { ascending: false }).limit(1).maybeSingle()
          if (latestError) throw new Error(latestError.message)
          const { data: own } = await serviceClient.from('recordings').select('device_label')
            .eq('id', job.recording_id).maybeSingle()
          // À plusieurs téléphones, la vue du terrain n'est pas forcément la vidéo la plus récente.
          if (latest?.id === job.recording_id || parseSlot(own?.device_label)) {
            const { error: matchError } = await serviceClient.from('matches').update({ status: 'ready' })
              .eq('id', job.match_id).in('status', ['uploaded', 'processing'])
            if (matchError) throw new Error(matchError.message)
          }
          const { error: finishError } = await serviceClient.from('jobs')
            .update({ status: 'done', error: null, finished_at: new Date().toISOString(), locked_until: null,
                      ...addUsage(executionTime) })
            .eq('id', job.id).eq('attempts', job.attempts).eq('status', 'running')
          if (finishError) throw new Error(finishError.message)
        }
        return json({ ok: true, jobId: job.id, remoteId, runpodStatus: 'COMPLETED', jobStatus: 'done' })
      } finally {
        await serviceClient.from('runpod_dispatch').update({ dispatch_started_at: null })
          .eq('job_id', job.id).eq('remote_id', remoteId).eq('dispatch_started_at', lock)
      }
    }

    /** La vue du terrain est sur R2 : elle devient la vidéo du match et attend ses repères. */
    const finishPrepare = async (executionTime?: number, view?: unknown) => {
      if (!await adoptJoinedVideo(serviceClient, r2, job.match_id, job.recording_id)) return null
      const [{ data: marks }, { data: outline }] = await Promise.all([
        serviceClient.from('recording_calibrations').select('landmarks').eq('recording_id', job.recording_id).maybeSingle(),
        serviceClient.from('pitch_calibrations').select('polygon').eq('recording_id', job.recording_id).maybeSingle(),
      ])
      const stale = await Promise.all([marks?.landmarks, outline?.polygon].filter(Boolean).map((v) => sha256Hex(JSON.stringify(v))))
      const payload = { ...(job.payload ?? {}), prepare: false, ...(stale.length ? { stale } : {}), ...(view ? { view } : {}) }
      const { error } = await serviceClient.from('jobs')
        .update({ status: 'cancelled', error: PREPARED, finished_at: new Date().toISOString(), locked_until: null,
                  payload, ...addUsage(executionTime) })
        .eq('id', job.id).eq('attempts', job.attempts).eq('status', 'running')
      if (error) throw new Error(error.message)
      return json({ ok: true, jobId: job.id, remoteId, runpodStatus: 'PREPARED', jobStatus: 'cancelled', prepared: true })
    }

    // Le webhook est signé et n’est utilisable que pour la tentative distante actuelle.
    const callback = webhookEvent?.id === remoteId &&
      ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(String(webhookEvent?.status))
      ? webhookEvent : null
    const stRes = callback ? null : await fetch(`https://api.runpod.ai/v2/${endpointId}/status/${remoteId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    if (stRes?.status === 404 && job.status === 'running' && job.provider === 'runpod') {
      if (job.payload?.prepare) {
        const finished = await finishPrepare()
        if (finished) return finished
        if (Date.now() < Date.parse(job.locked_until ?? job.started_at ?? '')) {
          return json({ ok: true, jobId, remoteId, runpodStatus: 'STATUS_PENDING', jobStatus: 'running' })
        }
        const error = 'La préparation de la vue s’est arrêtée. Les vidéos sont conservées : relance-la.'
        await serviceClient.from('jobs')
          .update({ status: 'failed', error, finished_at: new Date().toISOString(), locked_until: null })
          .eq('id', jobId).eq('attempts', job.attempts).eq('status', 'running')
        return json({ ok: false, jobId, remoteId, runpodStatus: 'EXPIRED', jobStatus: 'failed', error })
      }
      const recovery = await inspectRunpodRecovery({jobId, attempt: Number(job.attempts || 0),
        startedAt: job.started_at, lockedUntil: job.locked_until, now: Date.now(),
        exists: (key) => r2OutputExists(r2, key)})
      if (recovery === 'publish') return await publish()
      if (recovery === 'pending') {
        return json({ok: true, jobId, remoteId, runpodStatus: 'STATUS_PENDING', jobStatus: 'running'})
      }
      const error = recovery === 'checkpoint'
        ? 'RunPod a retiré la tâche. Le point de reprise est sur R2. Relance possible avec les mêmes réglages.'
        : 'RunPod a retiré la tâche. Aucun rapport complet ni point de reprise disponible sur R2.'
      const { error: saveError } = await serviceClient.from('jobs')
        .update({status: 'failed', error, finished_at: new Date().toISOString(), locked_until: null,
                 payload: {...job.payload, runpod_recovery: recovery}})
        .eq('id', jobId).eq('attempts', job.attempts).eq('status', 'running')
      if (saveError) throw new Error(saveError.message)
      return json({ok: false, jobId, remoteId, runpodStatus: 'EXPIRED', jobStatus: 'failed', error})
    }
    const stJson = (callback ?? await stRes?.json().catch(() => ({})) ?? {}) as {
      status?: string
      error?: string
      /** Durée d'exécution facturée par RunPod (ms) et attente en file (ms). */
      executionTime?: number
      delayTime?: number
      output?: {
        partial?: boolean
        prepared?: boolean
        /** Rapport de réunion des téléphones : courbure de la vue, calage, mouvements. */
        stitch?: unknown
        error?: string
        progress?: { ratio?: number; last_frame?: number; total_frames?: number }
      }
    }
    if ((stRes && !stRes.ok) || !stJson.status) {
      return json({ error: `Statut RunPod indisponible (${stRes?.status ?? 'aucun statut'})`, remoteId }, 502)
    }

    if (stJson.status === 'COMPLETED' && stJson.output?.error && job.status !== 'done') {
      // Le worker a refusé proprement (source trop lourde, URL invalide…) : échec lisible.
      const errMsg = `Analyse refusée par le worker : ${String(stJson.output.error).slice(0, 220)}`
      await serviceClient.from('jobs')
        .update({ status: 'failed', error: errMsg, finished_at: new Date().toISOString(), ...addUsage(stJson.executionTime) })
        .eq('id', job.id).eq('status', 'running')
      return json({ ok: false, jobId: job.id, remoteId, runpodStatus: 'COMPLETED', jobStatus: 'failed', error: errMsg })
    }

    if (stJson.status === 'COMPLETED' && stJson.output?.prepared) {
      if (job.status !== 'running') return json({ ok: true, jobId: job.id, remoteId, runpodStatus: 'PREPARED', jobStatus: job.status })
      const finished = await finishPrepare(stJson.executionTime, stJson.output.stitch)
      if (finished) return finished
      throw new Error('La vue du terrain préparée est introuvable sur R2.')
    }

    if (stJson.status === 'COMPLETED' && stJson.output?.partial) {
      // Segments d'un seul téléphone déjà réunis : la suite repart de la vidéo complète.
      await adoptJoinedVideo(serviceClient, r2, job.match_id, job.recording_id)
      // Match long : le worker a fait une pause au budget de temps et déposé son point
      // de reprise sur R2. On relance aussitôt la suite, sans repartir de zéro.
      const payload = (job.payload ?? {}) as { sample_fps?: number; tiles_require_roi?: boolean; continuation?: number }
      const continuation = Number(payload.continuation || 0) + 1
      const usage = addUsage(stJson.executionTime)
      const maxCents = Number(Deno.env.get('SUNU_MAX_JOB_COST_CENTS') ?? 1500) || 1500
      const ratio = Math.round(Number(stJson.output.progress?.ratio ?? 0) * 100)
      const overBudget = Number(usage.cost_cents ?? job.cost_cents ?? 0) >= maxCents
      if (continuation > MAX_CONTINUATIONS || overBudget) {
        const errMsg = overBudget
          ? `Plafond de coût atteint (${(maxCents / 100).toFixed(2)} $ HT) à ${ratio} % : relance manuelle possible, elle reprendra au même endroit.`
          : `Trop de reprises automatiques (${MAX_CONTINUATIONS}) à ${ratio} % : relance manuelle possible, elle reprendra au même endroit.`
        await serviceClient.from('jobs')
          .update({ status: 'failed', error: errMsg, finished_at: new Date().toISOString(), ...usage })
          .eq('id', job.id).eq('status', 'running')
        return json({ ok: false, jobId: job.id, remoteId, runpodStatus: 'PARTIAL', jobStatus: 'failed', error: errMsg })
      }
      // Une seule reprise même si le webhook et le navigateur interrogent en même temps.
      const { data: won } = await serviceClient.from('jobs')
        .update({ status: 'failed', error: `Reprise automatique ${continuation} à ${ratio} %`,
                  payload: {...job.payload, runpod_recovery: 'checkpoint'}, ...usage })
        .eq('id', job.id).eq('status', 'running').select('id')
      if (!won || !won.length) {
        return json({ ok: true, jobId: job.id, remoteId, runpodStatus: 'PARTIAL', jobStatus: job.status })
      }
      const sampleFps: 5 | 10 = payload.sample_fps === 10 ? 10 : 5
      const next = await startRun(job.id, sampleFps, payload.tiles_require_roi !== false, true, continuation, true)
      if (!next.ok) {
        await serviceClient.from('jobs')
          .update({ error: `Reprise automatique impossible à ${ratio} % : relance manuelle.` })
          .eq('id', job.id).eq('status', 'failed')
      }
      return json({ ok: next.ok, jobId: job.id, remoteId, runpodStatus: 'PARTIAL', jobStatus: next.ok ? 'running' : 'failed',
                    progress: ratio, continuation })
    }

    if (stJson.status === 'COMPLETED') {
      return await publish(stJson.executionTime)
    }

    if (stJson.status === 'FAILED' || stJson.status === 'CANCELLED' || stJson.status === 'TIMED_OUT') {
      const errMsg = `${stJson.error || `RunPod : ${stJson.status}`} — relance : l’analyse reprend au dernier point enregistré.`
      if (job.status !== 'failed') {
        await serviceClient
          .from('jobs')
          .update({
            status: 'failed', error: errMsg, finished_at: new Date().toISOString(),
            ...addUsage(stJson.executionTime),
          })
          .eq('id', job.id)
      }
      return json({ ok: false, jobId: job.id, remoteId, runpodStatus: stJson.status, jobStatus: 'failed', error: errMsg })
    }

    return json({ ok: true, jobId: job.id, remoteId, runpodStatus: stJson.status, jobStatus: job.status })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur de publication RunPod.'
    return json({ error: message.replace(/https?:\/\/\S+/g, '[lien masqué]') }, 500)
  }
})
