import { useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'

function markerTime(seconds: number): string {
  const whole = Math.floor(seconds)
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

/** Affiche l’aperçu privé et les pics sonores pour un match lisible. */
export function ProxyMatchVideo({ matchId, recordingId, proxyUri, fallback }: {
  matchId: string
  recordingId: string
  proxyUri: string
  fallback: ReactNode
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [source, setSource] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [markers, setMarkers] = useState<number[]>([])

  useEffect(() => {
    let active = true
    const prefix = `${matchId}/${recordingId}`
    if (proxyUri !== `proxies/${prefix}/proxy.mp4`) {
      setUnavailable(true)
      return
    }
    const bucket = supabase.storage.from('proxies')
    void (async () => {
      const { data, error } = await bucket.createSignedUrl(`${prefix}/proxy.mp4`, 3_600)
      if (!active) return
      if (error || !data?.signedUrl) { setUnavailable(true); return }
      setSource(data.signedUrl)
      try {
        const { data: metadata } = await bucket.download(`${prefix}/highlights_candidates.json`)
        if (!metadata) return
        const parsed: { candidates?: { t_s?: unknown }[] } = JSON.parse(await metadata.text())
        if (!active || !Array.isArray(parsed?.candidates)) return
        const times = parsed.candidates.flatMap((peak) => (
          typeof peak?.t_s === 'number' && Number.isFinite(peak.t_s) && peak.t_s >= 0 ? [peak.t_s] : []
        ))
        setMarkers([...new Set(times)].sort((a, b) => a - b))
      } catch {
        // Un fichier de marqueurs absent n’empêche pas de revoir l’aperçu.
      }
    })()
    return () => { active = false }
  }, [matchId, recordingId, proxyUri])

  if (unavailable) return (
    <>
      <p className="text-sm text-white/60">L’aperçu est temporairement indisponible.</p>
      {fallback}
    </>
  )
  if (!source) return <p className="text-sm text-white/60">Chargement de l’aperçu…</p>

  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Aperçu du match</h2>
      <video
        ref={player}
        src={source}
        controls
        playsInline
        className="w-full rounded-2xl border border-line bg-black"
        onError={() => setUnavailable(true)}
      />
      {markers.length > 0 && (
        <>
          <p className="text-sm text-white/70">Pics sonores détectés</p>
          <div className="flex flex-wrap gap-2">
            {markers.map((time) => (
              <button
                key={time}
                type="button"
                className="btn-ghost min-h-[44px] px-3 text-sm tabular-nums"
                aria-label={`Aller au pic sonore à ${markerTime(time)}`}
                onClick={() => { if (player.current) player.current.currentTime = time }}
              >
                {markerTime(time)}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
