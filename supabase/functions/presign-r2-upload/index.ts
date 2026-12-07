// Edge Function Deno : génère une URL PUT présignée Cloudflare R2 (jusqu'à 5 Go par fichier)
// pour les matchs enregistrés ou importés lorsque VITE_R2_UPLOAD_ENABLED=true.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, x-application-name, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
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
  accountId: string; accessKey: string; secretKey: string; bucket: string; key: string; expiresSec?: number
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
    'X-Amz-Expires': String(opts.expiresSec ?? 900),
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response(JSON.stringify({ error: 'Authentification requise' }), { status: 401, headers: CORS })
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return new Response(JSON.stringify({ error: 'Session invalide' }), { status: 401, headers: CORS })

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
      return new Response(JSON.stringify({ error: 'R2 non configuré côté serveur' }), { status: 503, headers: CORS })
    }

    if (body?.action === 'get') {
      const matchId = String(body?.matchId ?? '')
      const rawUri = String(body?.rawUri ?? '')
      if (!matchId || !rawUri.startsWith(`r2://matches/${matchId}/`) || rawUri.includes('..')) {
        return new Response(JSON.stringify({ error: 'Paramètres de lecture invalides' }), { status: 400, headers: CORS })
      }
      const { data: canRead, error: crErr } = await userClient.rpc('can_read_match', { p_match: matchId })
      if (crErr || !canRead) {
        return new Response(JSON.stringify({ error: crErr?.message || 'Accès match refusé' }), {
          status: 403, headers: { ...CORS, 'Content-Type': 'application/json' },
        })
      }
      const key = rawUri.slice(5)
      const url = await presignR2({ method: 'GET', accountId, accessKey, secretKey, bucket, key, expiresSec: 3600 })
      return new Response(JSON.stringify({ url, key, bucket }), {
        headers: { ...CORS, 'Content-Type': 'application/json' },
      })
    }

    const { matchId, recordingId, path } = body
    if (!matchId || !recordingId || !path || String(path).includes('..')) {
      return new Response(JSON.stringify({ error: 'Paramètres invalides' }), { status: 400, headers: CORS })
    }
    const { data: canWrite, error: cwErr } = await userClient.rpc('can_write_match', { p_match: matchId })
    if (cwErr || !canWrite) {
      return new Response(JSON.stringify({ error: cwErr?.message || 'Accès match refusé' }), { status: 403, headers: { ...CORS, 'Content-Type': 'application/json' } })
    }

    const key = `matches/${path}`
    const url = await presignR2({ method: 'PUT', accountId, accessKey, secretKey, bucket, key })
    return new Response(JSON.stringify({ url, key, bucket }), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), { status: 500, headers: CORS })
  }
})
