import { supabase } from './supabase'

const STORAGE_URL = `${(import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? ''}/storage/v1/object`
const PUBLISHABLE_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? ''

/**
 * Télécharge un objet privé du Storage SANS passer par le cache HTTP du navigateur.
 *
 * Les résultats d'analyse (meta.json, frises, summary.json) sont réécrits au même
 * chemin à chaque relance ; Supabase les sert avec `Cache-Control: max-age=3600`.
 * Avec `storage.download()`, le navigateur ressortait donc l'ancienne analyse
 * pendant une heure (ex. « recalé 0 % » alors que la nouvelle analyse était à 100 %).
 * Les droits restent ceux de la RLS Storage : même jeton que le client Supabase.
 */
export async function downloadFresh(bucket: string, path: string): Promise<Blob | null> {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const encoded = path.split('/').map(encodeURIComponent).join('/')
    const res = await fetch(`${STORAGE_URL}/${bucket}/${encoded}`, {
      cache: 'no-store',
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: `Bearer ${session?.access_token ?? PUBLISHABLE_KEY}`,
      },
    })
    if (!res.ok) return null
    return await res.blob()
  } catch {
    return null
  }
}

/** Variante JSON : renvoie null si l'objet est absent ou illisible. */
export async function downloadFreshJson<T = unknown>(bucket: string, path: string): Promise<T | null> {
  const blob = await downloadFresh(bucket, path)
  if (!blob) return null
  try {
    return JSON.parse(await blob.text()) as T
  } catch {
    return null
  }
}
