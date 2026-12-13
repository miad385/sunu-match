import { supabase } from './supabase'

interface RecordingMedia {
  matchId: string
  recordingId: string
  proxyUri?: string | null
  rawUri?: string | null
}

/** Signe le téléchargement au moment du clic, avec un nom de fichier côté stockage. */
export async function resolveRecordingDownloadUrl(opts: RecordingMedia): Promise<string | null> {
  if (opts.rawUri?.startsWith('r2://')) {
    const { data, error } = await supabase.functions.invoke('presign-r2-upload', {
      body: { action: 'download', matchId: opts.matchId, recordingId: opts.recordingId },
    })
    if (error) throw error
    return (data as { url?: string } | null)?.url ?? null
  }
  const path = `${opts.matchId}/${opts.recordingId}/proxy.mp4`
  if (opts.proxyUri !== `proxies/${path}`) return null
  const { data, error } = await supabase.storage.from('proxies').createSignedUrl(path, 3_600, {
    download: `sunu-match-${opts.matchId.slice(0, 8)}-video.mp4`,
  })
  if (error) throw error
  return data?.signedUrl ?? null
}

/** Indique si l'enregistrement possède une source vidéo lisible (proxy Supabase ou fichier R2). */
export function hasRecordingVideo(rec?: { proxy_uri?: string | null; raw_uri?: string | null } | null): boolean {
  if (!rec) return false
  return Boolean(rec.proxy_uri || rec.raw_uri?.startsWith('r2://'))
}

/** Résout une URL de lecture temporaire vers l'aperçu Supabase ou l'objet Cloudflare R2. */
export async function resolveRecordingVideoUrl(opts: RecordingMedia): Promise<string | null> {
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
