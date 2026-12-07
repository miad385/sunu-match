// Edge Function Deno : soumet et suit une tâche d'analyse vidéo sur RunPod Serverless
// sans jamais exposer RUNPOD_API_KEY ou les clés R2 côté navigateur.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { unzipSync } from 'https://esm.sh/fflate@0.8.2'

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
  const encodedPath = `/${opts.bucket}/${opts.key.split('/').map(encodeURIComponent).join('/')}`
  const scope = `${dateStamp}/auto/s3/aws4_request`
  const qs = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${opts.accessKey}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(opts.expiresSec ?? 18000),
    'X-Amz-SignedHeaders': 'host',
  })
  const canonical = `${opts.method}\n${encodedPath}\n${qs.toString()}\nhost:${host}\n\nhost\nUNSIGNED-PAYLOAD`
  const toSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256Hex(canonical)}`
  let k = await hmac(new TextEncoder().encode(`AWS4${opts.secretKey}`), dateStamp)
  k = await hmac(k, 'auto')
  k = await hmac(k, 's3')
  k = await hmac(k, 'aws4_request')
  const sig = toHex(await hmac(k, toSign))
  return `https://${host}${encodedPath}?${qs.toString()}&X-Amz-Signature=${sig}`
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
  const zipBytes = new Uint8Array(await zipRes.arrayBuffer())
  const unpacked = unzipSync(zipBytes)
  const names = Object.keys(unpacked)
  if (
    !names.includes('meta.json') ||
    names.length > 301 ||
    names.some((name) => !/^(meta\.json|timeline-[0-9]{3}\.json)$/.test(name) || unpacked[name].byteLength > MAX_WEB_BYTES)
  ) {
    throw new Error('Archive web-results.zip invalide')
  }

  // Publie la frise d'abord, puis meta.json en dernier pour garantir la cohérence lecteur.
  const timelines = names.filter((n) => n !== 'meta.json').sort()
  for (const name of [...timelines, 'meta.json']) {
    const { error } = await opts.serviceClient.storage
      .from('proxies')
      .upload(`${prefix}/analyse/${name}`, unpacked[name], { contentType: 'application/json', upsert: true })
    if (error) throw new Error(`Publication ${name} impossible: ${error.message}`)
  }
  const { error: sumErr } = await opts.serviceClient.storage
    .from('proxies')
    .upload(`${prefix}/summary.json`, summaryBytes, { contentType: 'application/json', upsert: true })
  if (sumErr) throw new Error(`Publication summary.json impossible: ${sumErr.message}`)
}

async function signWebhook(secret: string, jobId: number): Promise<string> {
  return toHex(await hmac(new TextEncoder().encode(secret), `runpod-webhook:${jobId}`))
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: 'Configuration Supabase manquante' }, 503)

    const url = new URL(req.url)
    const isWebhook = url.searchParams.get('action') === 'webhook'
    let action: 'dispatch' | 'poll' = 'dispatch'
    let jobId = 0
    let requestedSampleFps: 5 | 10 = 10

    if (isWebhook) {
      jobId = Number(url.searchParams.get('jobId'))
      const sig = clean(url.searchParams.get('sig') ?? '')
      if (!Number.isFinite(jobId) || jobId <= 0) return json({ error: 'jobId webhook invalide' }, 400)
      const expected = await signWebhook(serviceKey, jobId)
      if (!safeEqualHex(sig, expected)) return json({ error: 'Signature webhook invalide' }, 403)
      action = 'poll'
    } else {
      const authHeader = req.headers.get('Authorization')
      if (!authHeader) return json({ error: 'Authentification requise' }, 401)

      const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } })
      const { data: { user } } = await userClient.auth.getUser()
      if (!user) return json({ error: 'Session invalide' }, 401)

      const [{ data: isSuper }, { data: adminOn }] = await Promise.all([
        userClient.rpc('is_super_admin'),
        userClient.rpc('admin_mode_active'),
      ])
      if (!isSuper || !adminOn) {
        return json({ error: 'Mode super-administrateur requis pour RunPod' }, 403)
      }

      const body = await req.json().catch(() => ({}))
      action = body?.action === 'poll' ? 'poll' : 'dispatch'
      jobId = Number(body?.jobId)
      if (!Number.isFinite(jobId) || jobId <= 0) return json({ error: 'jobId invalide' }, 400)
      requestedSampleFps = body?.sampleFps === 5 ? 5 : 10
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
    const { data: job, error: jobErr } = await serviceClient
      .from('jobs')
      .select('id, match_id, recording_id, attempts, status, provider')
      .eq('id', jobId)
      .maybeSingle()
    if (jobErr || !job) return json({ error: jobErr?.message || `Tâche #${jobId} introuvable` }, 404)

    const { data: disp } = await serviceClient
      .from('runpod_dispatch')
      .select('job_id, recording_id, remote_id')
      .eq('job_id', jobId)
      .maybeSingle()

    let attempt = Number(job.attempts || 0)
    let attemptPrefix = `netlify/jobs/${job.id}/${attempt}/`

    if (action === 'dispatch') {
      const canRerun = job.status === 'done' || job.status === 'failed'
      if (disp?.remote_id && !canRerun) {
        return json({
          ok: true,
          jobId: job.id,
          remoteId: disp.remote_id,
          runpodStatus: 'IN_QUEUE',
          jobStatus: job.status,
          alreadyDispatched: true,
        })
      }
      if (canRerun) {
        attempt += 1
        attemptPrefix = `netlify/jobs/${job.id}/${attempt}/`
      }

      const { data: rec, error: recErr } = await serviceClient
        .from('recordings')
        .select('id, match_id, status, proxy_uri, raw_uri, capture_profile')
        .eq('id', job.recording_id)
        .maybeSingle()
      if (recErr || !rec) return json({ error: recErr?.message || 'Enregistrement introuvable' }, 404)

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
          return json({ error: signErr?.message || 'Aperçu privé indisponible pour RunPod' }, 400)
        }
        sourceUrl = signed.signedUrl
      } else {
        return json({ error: 'Aucune vidéo R2 ou proxy disponible pour cette tâche.' }, 400)
      }

      const [{ data: match }, { data: cal }, { data: recCal }] = await Promise.all([
        serviceClient
          .from('matches')
          .select('format, venue_pitch_id, camera_spot_id, pitch_profiles(length_m, width_m, marking)')
          .eq('id', job.match_id)
          .maybeSingle(),
        serviceClient
          .from('pitch_calibrations')
          .select('strategy, polygon, reference_ms')
          .eq('recording_id', job.recording_id)
          .maybeSingle(),
        serviceClient
          .from('recording_calibrations')
          .select('landmarks, reference_ms')
          .eq('recording_id', job.recording_id)
          .maybeSingle(),
      ])

      const landmarks = Array.isArray(recCal?.landmarks) ? recCal.landmarks : []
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

      const fixed = rec.capture_profile === 'fixed_wide'
      const polygon = cal?.strategy === 'polygon' ? cal.polygon : null
      const sampleFps = typeof requestedSampleFps === 'number' ? requestedSampleFps : 10
      const options = {
        precision: 'fp16',
        sample_fps: sampleFps,
        web_results: true,
        camera: fixed ? 'fixed' : 'moving',
        polygon,
        venue_map: venueMap,
        landmarks: landmarks.length ? landmarks : null,
        roi: true,
        tiles: true,
        tiles_require_roi: false,
        tile_every: 2,
        batch_size: 8,
        reference_ms: recCal?.reference_ms ?? cal?.reference_ms ?? 0,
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
        })
      }

      const webhookSig = await signWebhook(serviceKey, job.id)
      const webhookUrl = `${supabaseUrl}/functions/v1/dispatch-runpod?action=webhook&jobId=${job.id}&sig=${webhookSig}`

      const rpRes = await fetch(`https://api.runpod.ai/v2/${endpointId}/run`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          input: { version: 1, source_url: sourceUrl, options, put_urls: putUrls },
          webhook: webhookUrl,
          policy: { executionTimeout: 14_400_000, ttl: 18_000_000 },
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
        await serviceClient
          .from('jobs')
          .update({ error: `RunPod HTTP ${rpRes.status}: ${rpJson.error ?? rpRaw.slice(0, 180)}` })
          .eq('id', job.id)
        return json(
          { error: `Refus RunPod (${rpRes.status}) : ${rpJson.error ?? rpRaw.slice(0, 180)}` },
          502,
        )
      }

      await serviceClient.from('runpod_dispatch').update({ remote_id: rpJson.id }).eq('job_id', job.id)
      await serviceClient
        .from('jobs')
        .update({
          status: 'running',
          provider: 'runpod',
          attempts: attempt,
          error: null,
          started_at: new Date().toISOString(),
          finished_at: null,
          locked_until: new Date(Date.now() + 4 * 3600_000).toISOString(),
        })
        .eq('id', job.id)

      return json({
        ok: true,
        jobId: job.id,
        remoteId: rpJson.id,
        runpodStatus: rpJson.status ?? 'IN_QUEUE',
        jobStatus: 'running',
      })
    }

    // action === 'poll'
    const remoteId = disp?.remote_id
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

    const stRes = await fetch(`https://api.runpod.ai/v2/${endpointId}/status/${remoteId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    const stJson = (await stRes.json().catch(() => ({}))) as { status?: string; error?: string }
    if (!stRes.ok || !stJson.status) {
      return json({ error: `Statut RunPod indisponible (${stRes.status})`, remoteId }, 502)
    }

    if (stJson.status === 'COMPLETED') {
      if (job.status !== 'done') {
        await publishRunpodOutput({
          serviceClient,
          r2,
          matchId: job.match_id,
          recordingId: job.recording_id,
          attemptPrefix,
        })
        await serviceClient.from('recordings').update({ status: 'ready' }).eq('id', job.recording_id)
        await serviceClient
          .from('jobs')
          .update({ status: 'done', error: null, finished_at: new Date().toISOString() })
          .eq('id', job.id)
      }
      return json({ ok: true, jobId: job.id, remoteId, runpodStatus: 'COMPLETED', jobStatus: 'done' })
    }

    if (stJson.status === 'FAILED' || stJson.status === 'CANCELLED' || stJson.status === 'TIMED_OUT') {
      const errMsg = stJson.error || `RunPod : ${stJson.status}`
      if (job.status !== 'failed') {
        await serviceClient
          .from('jobs')
          .update({ status: 'failed', error: errMsg, finished_at: new Date().toISOString() })
          .eq('id', job.id)
      }
      return json({ ok: false, jobId: job.id, remoteId, runpodStatus: stJson.status, jobStatus: 'failed', error: errMsg })
    }

    return json({ ok: true, jobId: job.id, remoteId, runpodStatus: stJson.status, jobStatus: job.status })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
})
