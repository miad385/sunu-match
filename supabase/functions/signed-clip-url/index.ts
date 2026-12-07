// Edge Function Deno (ADR-005) : signe une URL temporaire pour un clip du bucket privé `clips`
// uniquement après vérification des droits via RLS sur la table `clips` (match ou propre alignement).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, x-application-name, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Authentification requise' }, 401)

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: 'Configuration Supabase manquante' }, 503)

    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return json({ error: 'Session invalide' }, 401)

    const body = await req.json().catch(() => ({}))
    const clipId = String(body?.clipId ?? '')
    const rawTtl = Number(body?.expiresSec ?? 900)
    const expiresSec = Number.isFinite(rawTtl) ? Math.min(3600, Math.max(60, Math.round(rawTtl))) : 900

    if (!UUID_RE.test(clipId)) return json({ error: 'clipId invalide' }, 400)

    // Évalue la politique RLS `clips_select` avec le jeton de l'appelant.
    const { data: clip, error: clipErr } = await userClient
      .from('clips')
      .select('id, match_id, uri')
      .eq('id', clipId)
      .maybeSingle()
    if (clipErr || !clip?.uri) {
      return json({ error: 'Accès au clip refusé ou clip introuvable' }, 403)
    }

    const uri = String(clip.uri)
    if (uri.includes('..')) return json({ error: 'Chemin de clip invalide' }, 400)
    const objectPath = uri.startsWith('clips/') ? uri.slice('clips/'.length) : uri

    const serviceClient = createClient(supabaseUrl, serviceKey)
    const { data: signed, error: signErr } = await serviceClient.storage
      .from('clips')
      .createSignedUrl(objectPath, expiresSec)
    if (signErr || !signed?.signedUrl) {
      return json({ error: signErr?.message || 'Signature clip impossible' }, 500)
    }

    return json({ url: signed.signedUrl, expiresSec, clipId: clip.id })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
})
