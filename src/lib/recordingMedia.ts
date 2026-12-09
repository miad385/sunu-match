import { supabase } from './supabase'

/** Indique si l'enregistrement possède une source vidéo lisible (proxy Supabase ou fichier R2). */
export function hasRecordingVideo(rec?: { proxy_uri?: string | null; raw_uri?: string | null } | null): boolean {
  if (!rec) return false
  return Boolean(rec.proxy_uri || rec.raw_uri?.startsWith('r2://'))
}

/** Résout une URL de lecture temporaire vers l'aperçu Supabase ou l'objet Cloudflare R2. */
export async function resolveRecordingVideoUrl(opts: {
  matchId: string
  recordingId: string
  proxyUri?: string | null
  rawUri?: string | null
}): Promise<string | null> {
  const prefix = `${opts.matchId}/${opts.recordingId}`
  if (opts.proxyUri === `proxies/${prefix}/proxy.mp4`) {
    const { data, error } = await supabase.storage.from('proxies').createSignedUrl(`${prefix}/proxy.mp4`, 3_600)
    if (!error && data?.signedUrl) return data.signedUrl
  }
  if (opts.rawUri?.startsWith('r2://')) {
    const { data, error } = await supabase.functions.invoke('presign-r2-upload', {
      body: { action: 'get', matchId: opts.matchId, rawUri: opts.rawUri },
    })
    const url = (data as { url?: string } | null)?.url
    if (!error && url) return url
  }
  return null
}
