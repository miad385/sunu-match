import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const RESERVED = 'La vidéo brute est réservée aux responsables du match. Elle sera visible après l’analyse.'
const UNAVAILABLE = 'La vidéo est temporairement indisponible.'
const STORAGE_PREFIX = 'segments/'

interface Segment {
  idx: number
  path: string
}

/** Charge uniquement les segments reçus, et signe un segment à la fois. */
export function RawMatchVideo({ matchId, recordingId, profileId, receivedHint }: {
  matchId: string
  recordingId: string
  profileId?: string
  receivedHint?: string
}) {
  const [access, setAccess] = useState<'loading' | 'granted' | 'denied' | 'unavailable'>('loading')
  const [segments, setSegments] = useState<Segment[]>([])
  const [currentIndex, setCurrentIndex] = useState<number | null>(null)
  const [source, setSource] = useState<{ path: string; url: string } | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    let timer: number | undefined
    let refreshing = false
    setAccess('loading')
    setSegments([])
    setCurrentIndex(null)
    async function refreshSegments() {
      if (refreshing) return
      refreshing = true
      try {
        const { data, error } = await supabase.from('recording_segments').select('idx, uri')
          .eq('recording_id', recordingId).eq('uploaded', true).order('idx')
        if (!active) return
        if (error) {
          setAccess((previous) => previous === 'granted' ? previous : 'unavailable')
          return
        }
        const recordingPrefix = `${STORAGE_PREFIX}${matchId}/${recordingId}/`
        setAccess('granted')
        setSegments((data ?? []).flatMap(({ idx, uri }) => (
          uri?.startsWith(recordingPrefix) && uri.length > recordingPrefix.length
            ? [{ idx, path: uri.slice(STORAGE_PREFIX.length) }]
            : []
        )))
      } finally {
        refreshing = false
      }
    }
    async function start() {
      if (!profileId) { setAccess('denied'); return }
      const { data, error } = await supabase.rpc('can_write_match', { p_match: matchId })
      if (!active) return
      if (error) { setAccess('unavailable'); return }
      if (data !== true) { setAccess('denied'); return }
      await refreshSegments()
      if (active) timer = window.setInterval(() => { void refreshSegments() }, 5_000)
    }
    void start()
    return () => { active = false; window.clearInterval(timer) }
  }, [matchId, recordingId, profileId])

  const current = segments.find((segment) => segment.idx === currentIndex) ?? segments[0]
  const path = access === 'granted' ? current?.path : undefined
  useEffect(() => {
    let active = true
    setSource(null)
    setUnavailable(false)
    if (path) {
      void (async () => {
        const { data, error } = await supabase.storage.from('segments').createSignedUrl(path, 3_600)
        if (!active) return
        if (error || !data?.signedUrl) { setUnavailable(true); return }
        setSource({ path, url: data.signedUrl })
      })()
    }
    return () => { active = false }
  }, [path, retry])

  if (access === 'loading') return <p className="text-sm text-white/60">Vérification de l’accès à la vidéo…</p>
  if (access === 'denied') return <p className="text-sm text-white/60">{RESERVED}</p>
  if (access === 'unavailable') return <p className="text-sm text-white/60">{UNAVAILABLE}</p>
  if (!current) return <p className="text-sm text-white/60">Les segments apparaîtront ici après leur envoi.</p>

  const next = segments.find((segment) => segment.idx > current.idx)

  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Lecture brute — avant analyse</h2>
      {receivedHint && <p className="text-sm text-white/70">{receivedHint}</p>}
      {source && source.path === path && !unavailable && (
        <video
          key={source.path}
          src={source.url}
          controls
          playsInline
          autoPlay={currentIndex !== null}
          className="w-full rounded-2xl border border-line bg-black"
          onEnded={() => { if (next) setCurrentIndex(next.idx) }}
          onError={() => setUnavailable(true)}
        />
      )}
      {unavailable ? (
        <div className="flex items-center gap-3 text-sm">
          <p role="status">{UNAVAILABLE}</p>
          <button type="button" className="underline" onClick={() => setRetry((attempt) => attempt + 1)}>Réessayer</button>
        </div>
      ) : !source && <p className="text-sm text-white/60">Chargement du segment…</p>}
      <p className="text-xs text-white/60">Segment {segments.indexOf(current) + 1} sur {segments.length} reçu(s)</p>
    </section>
  )
}
