// Edge Function Deno : génère des URLs présignées Cloudflare R2 (PUT simple, GET lecture,
// et S3 Multipart init/part/complete/abort) verrouillées strictement sur {matchId}/{recordingId}/.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, x-application-name, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const MAX_R2_BYTES = 5_000_000_000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SAFE_PATH_RE = /^[a-zA-Z0-9._/-]+$/
const SAFE_UPLOAD_ID_RE = /^[a-zA-Z0-9._~+/-]{8,512}$/

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

function encodeRfc3986(v: string): string {
  return encodeURIComponent(v).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
}

function canonicalQueryFromRecord(params: Record<string, string>): string {
  return Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&')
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

async function signingKey(secretKey: string, dateStamp: string): Promise<Uint8Array> {
  let k = await hmac(new TextEncoder().encode(`AWS4${secretKey}`), dateStamp)
  k = await hmac(k, 'auto')
  k = await hmac(k, 's3')
  return hmac(k, 'aws4_request')
}

async function presignR2(opts: {
  method: 'GET' | 'HEAD' | 'PUT'
  accountId: string
  accessKey: string
  secretKey: string
  bucket: string
  key: string
  expiresSec?: number
  query?: Record<string, string>
}): Promise<string> {
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const host = `${opts.accountId}.r2.cloudflarestorage.com`
  const encodedPath = `/${opts.bucket}/${opts.key.split('/').map(encodeRfc3986).join('/')}`
  const scope = `${dateStamp}/auto/s3/aws4_request`
  const qs = canonicalQueryFromRecord({
    ...(opts.query ?? {}),
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${opts.accessKey}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(opts.expiresSec ?? 900),
    'X-Amz-SignedHeaders': 'host',
  })
  const canonical = `${opts.method}\n${encodedPath}\n${qs}\nhost:${host}\n\nhost\nUNSIGNED-PAYLOAD`
  const toSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256Hex(canonical)}`
  const sig = toHex(await hmac(await signingKey(opts.secretKey, dateStamp), toSign))
  return `https://${host}${encodedPath}?${qs}&X-Amz-Signature=${sig}`
}

async function signedR2Request(opts: {
  method: 'POST' | 'DELETE'
  accountId: string
  accessKey: string
  secretKey: string
  bucket: string
  key: string
  query: Record<string, string>
  body?: string
  contentType?: string
}): Promise<Response> {
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const host = `${opts.accountId}.r2.cloudflarestorage.com`
  const encodedPath = `/${opts.bucket}/${opts.key.split('/').map(encodeRfc3986).join('/')}`
  const scope = `${dateStamp}/auto/s3/aws4_request`
  const payload = opts.body ?? ''
  const payloadHash = await sha256Hex(payload)
  const headersRecord: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }
  if (opts.contentType) headersRecord['content-type'] = opts.contentType

  const sortedHeaders = Object.entries(headersRecord).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const canonicalHeaders = sortedHeaders.map(([k, v]) => `${k}:${v}\n`).join('')
  const signedHeaders = sortedHeaders.map(([k]) => k).join(';')
  const qs = canonicalQueryFromRecord(opts.query)
  const canonical = `${opts.method}\n${encodedPath}\n${qs}\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`
  const toSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256Hex(canonical)}`
  const sig = toHex(await hmac(await signingKey(opts.secretKey, dateStamp), toSign))

  const reqHeaders: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${opts.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
  }
  if (opts.contentType) reqHeaders['Content-Type'] = opts.contentType

  return fetch(`https://${host}${encodedPath}?${qs}`, {
    method: opts.method,
    headers: reqHeaders,
    body: opts.method === 'POST' ? payload : undefined,
  })
}

function validateScopedWritePath(matchId: string, recordingId: string, path: string): string | null {
  if (!UUID_RE.test(matchId) || !UUID_RE.test(recordingId)) return 'Identifiant match ou capture invalide'
  if (!path || path.includes('..') || !SAFE_PATH_RE.test(path)) return 'Chemin objet invalide'
  const expectedPrefix = `${matchId}/${recordingId}/`
  if (!path.startsWith(expectedPrefix) || path.length <= expectedPrefix.length) {
    return 'Le chemin doit être strictement préfixé par {matchId}/{recordingId}/'
  }
  return null
}

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c] ?? c))
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Authentification requise' }, 401)
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return json({ error: 'Session invalide' }, 401)

    const body = await req.json()
    const clean = (s?: string) => (s ?? '').trim().replace(/^["']+|["']+$/g, '').trim()
    const hostEnv = clean(Deno.env.get('SUNU_R2_HOST'))
    const accountId = clean(
      Deno.env.get('SUNU_R2_ACCOUNT_ID') ??
      Deno.env.get('R2_ACCOUNT_ID') ??
      (hostEnv.includes('.r2.') ? hostEnv.split('.r2.')[0] : ''),
    )
    const accessKey = clean(Deno.env.get('SUNU_R2_ACCESS_KEY_ID') ?? Deno.env.get('R2_ACCESS_KEY_ID'))
    const secretKey = clean(Deno.env.get('SUNU_R2_SECRET_ACCESS_KEY') ?? Deno.env.get('R2_SECRET_ACCESS_KEY'))
    const bucket = clean(Deno.env.get('SUNU_R2_INPUT_BUCKET')) || 'sunu-match-netlify-input'
    if (!accountId || !accessKey || !secretKey) {
      return json({ error: 'R2 non configuré côté serveur' }, 503)
    }

    if (body?.action === 'download') {
      const matchId = String(body.matchId ?? '')
      const recordingId = String(body.recordingId ?? '')
      if (!UUID_RE.test(matchId) || !UUID_RE.test(recordingId)) {
        return json({ error: 'Identifiant match ou capture invalide' }, 400)
      }
      const { data: canRead, error: readError } = await userClient.rpc('can_read_match', { p_match: matchId })
      if (readError || !canRead) return json({ error: 'Accès match refusé' }, 403)
      const { data: recording, error: recordingError } = await userClient.from('recordings')
        .select('raw_uri').eq('id', recordingId).eq('match_id', matchId).maybeSingle()
      if (recordingError) return json({ error: 'Capture inaccessible' }, 403)
      const rawUri = recording?.raw_uri
      if (typeof rawUri !== 'string' || !rawUri.startsWith('r2://matches/')) {
        return json({ error: 'Vidéo source indisponible' }, 404)
      }
      const path = rawUri.slice('r2://matches/'.length)
      if (validateScopedWritePath(matchId, recordingId, path)) {
        return json({ error: 'Chemin vidéo invalide' }, 400)
      }
      const originalKey = 'matches/' + path
      const audioKey = `matches/${matchId}/${recordingId}/normal-avec-son.mp4`
      const credentials = { accountId, accessKey, secretKey, bucket }
      let hasAudioCopy = false
      try {
        const probe = await presignR2({ ...credentials, method: 'HEAD', key: audioKey, expiresSec: 60 })
        const response = await fetch(probe, { method: 'HEAD', signal: AbortSignal.timeout(2500) })
        hasAudioCopy = response.ok && Number(response.headers.get('content-length')) > 0
      } catch {
        // Le fichier d’origine reste téléchargeable si le contrôle du proxy échoue.
      }
      const key = hasAudioCopy ? audioKey : originalKey
      const ext = path.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase() ?? 'mp4'
      const filename = `sunu-match-${matchId.slice(0, 8)}${hasAudioCopy ? '-avec-son.mp4' : `.${ext}`}`
      const url = await presignR2({
        ...credentials, method: 'GET', key, expiresSec: 3600,
        query: { 'response-content-disposition': `attachment; filename="${filename}"` },
      })
      return new Response(JSON.stringify({ url }), {
        headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    }

    if (body?.action === 'get') {
      const matchId = String(body?.matchId ?? '')
      const rawUri = String(body?.rawUri ?? '')
      if (!UUID_RE.test(matchId) || !rawUri.startsWith(`r2://matches/${matchId}/`) || rawUri.includes('..')) {
        return json({ error: 'Paramètres de lecture invalides' }, 400)
      }
      const { data: canRead, error: crErr } = await userClient.rpc('can_read_match', { p_match: matchId })
      if (crErr || !canRead) return json({ error: crErr?.message || 'Accès match refusé' }, 403)
      const key = rawUri.slice(5)
      const url = await presignR2({ method: 'GET', accountId, accessKey, secretKey, bucket, key, expiresSec: 3600 })
      return json({ url, key, bucket })
    }

    const matchId = String(body?.matchId ?? '')
    const recordingId = String(body?.recordingId ?? '')
    const path = String(body?.path ?? '')
    const pathErr = validateScopedWritePath(matchId, recordingId, path)
    if (pathErr) return json({ error: pathErr }, 400)

    if (body?.bytes !== undefined) {
      const bytes = Number(body.bytes)
      if (!Number.isFinite(bytes) || bytes <= 0 || bytes > MAX_R2_BYTES) {
        return json({ error: 'Taille de fichier hors limites R2 (5 Go max)' }, 400)
      }
    }

    const { data: canWrite, error: cwErr } = await userClient.rpc('can_write_match', { p_match: matchId })
    if (cwErr || !canWrite) return json({ error: cwErr?.message || 'Accès match refusé' }, 403)

    const key = `matches/${path}`
    const action = String(body?.action ?? 'put')

    if (action === 'multipart-init') {
      const contentType = String(body?.contentType ?? 'video/mp4').split(';')[0].trim() || 'video/mp4'
      if (!/^(video\/|application\/octet-stream)/.test(contentType)) {
        return json({ error: 'Type MIME vidéo non autorisé' }, 400)
      }
      const res = await signedR2Request({
        method: 'POST',
        accountId,
        accessKey,
        secretKey,
        bucket,
        key,
        query: { uploads: '' },
        contentType,
      })
      const xml = await res.text()
      if (!res.ok) return json({ error: `Init multipart R2 refusée (${res.status})` }, 502)
      const match = xml.match(/<UploadId>([^<]+)<\/UploadId>/)
      if (!match?.[1]) return json({ error: 'UploadId R2 introuvable' }, 502)
      return json({ uploadId: match[1], key, bucket })
    }

    if (action === 'multipart-part') {
      const uploadId = String(body?.uploadId ?? '')
      const partNumber = Number(body?.partNumber)
      if (!SAFE_UPLOAD_ID_RE.test(uploadId) || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
        return json({ error: 'Paramètres de morceau multipart invalides' }, 400)
      }
      const url = await presignR2({
        method: 'PUT',
        accountId,
        accessKey,
        secretKey,
        bucket,
        key,
        query: { partNumber: String(partNumber), uploadId },
      })
      return json({ url, key, bucket, partNumber })
    }

    if (action === 'multipart-complete') {
      const uploadId = String(body?.uploadId ?? '')
      const partsRaw = Array.isArray(body?.parts) ? body.parts : []
      if (!SAFE_UPLOAD_ID_RE.test(uploadId) || partsRaw.length === 0 || partsRaw.length > 10_000) {
        return json({ error: 'Liste de morceaux multipart invalide' }, 400)
      }
      const parts = partsRaw
        .map((p: { partNumber?: unknown; etag?: unknown }) => ({
          partNumber: Number(p?.partNumber),
          etag: String(p?.etag ?? '').replace(/["\s]/g, ''),
        }))
        .filter((p) => Number.isInteger(p.partNumber) && p.partNumber >= 1 && /^[a-f0-9-]{8,128}$/i.test(p.etag))
        .sort((a, b) => a.partNumber - b.partNumber)
      if (parts.length !== partsRaw.length) return json({ error: 'ETag ou numéro de morceau invalide' }, 400)

      const xmlBody = `<CompleteMultipartUpload>${parts
        .map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>"${escapeXml(p.etag)}"</ETag></Part>`)
        .join('')}</CompleteMultipartUpload>`
      const res = await signedR2Request({
        method: 'POST',
        accountId,
        accessKey,
        secretKey,
        bucket,
        key,
        query: { uploadId },
        body: xmlBody,
        contentType: 'application/xml',
      })
      if (!res.ok) return json({ error: `Clôture multipart R2 refusée (${res.status})` }, 502)
      return json({ ok: true, key, bucket })
    }

    if (action === 'multipart-abort') {
      const uploadId = String(body?.uploadId ?? '')
      if (!SAFE_UPLOAD_ID_RE.test(uploadId)) return json({ error: 'uploadId invalide' }, 400)
      const res = await signedR2Request({
        method: 'DELETE',
        accountId,
        accessKey,
        secretKey,
        bucket,
        key,
        query: { uploadId },
      })
      if (!res.ok && res.status !== 404) return json({ error: `Annulation multipart refusée (${res.status})` }, 502)
      return json({ ok: true, key, bucket })
    }

    if (action !== 'put') return json({ error: `Action R2 inconnue: ${action}` }, 400)

    const url = await presignR2({ method: 'PUT', accountId, accessKey, secretKey, bucket, key })
    return json({ url, key, bucket })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
})
