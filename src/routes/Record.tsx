import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import { SegmentedRecorder, detectPlatform, type RecorderState } from '../lib/capture'
import { enqueueSegment, listQueue, processQueue, type QueueItem } from '../lib/upload'

const CHECKLIST = [
  'Téléphone branché ou batterie au-dessus de 80 %',
  'Posé en hauteur, au milieu de la touche si possible',
  'Mode avion si tu veux envoyer la vidéo plus tard en Wi-Fi',
  'Objectif propre, écran vers toi, caméra vers le terrain',
]

export default function Record() {
  const { id: matchId } = useParams<{ id: string }>()
  const { session, wifiOnly, setWifiOnly } = useApp()
  const platform = useRef(detectPlatform()).current
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const recorderRef = useRef<SegmentedRecorder | null>(null)
  const [recordingId, setRecordingId] = useState<string | null>(null)
  const [state, setState] = useState<RecorderState>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [half, setHalf] = useState(1)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [score, setScore] = useState<{ a: number; b: number }>({ a: 0, b: 0 })

  const refreshQueue = useCallback(async () => {
    if (!recordingId) return
    setQueue(await listQueue(recordingId))
  }, [recordingId])

  useEffect(() => {
    const t = window.setInterval(() => {
      if (state === 'recording' || state === 'rotating') setElapsed((e) => e + 1)
      void refreshQueue()
    }, 1000)
    return () => clearInterval(t)
  }, [state, refreshQueue])

  async function createRecording(source: 'phone_app' | 'phone_upload') {
    const { data, error } = await supabase
      .from('recordings')
      .insert({
        match_id: matchId,
        source,
        position: 'sideline_center',
        device_label: navigator.userAgent.slice(0, 120),
        started_at: new Date().toISOString(),
        status: 'uploading',
      })
      .select('id')
      .single()
    if (error) throw error
    await supabase.from('matches').update({ status: 'recording' }).eq('id', matchId!)
    return data!.id as string
  }

  async function start() {
    setError(null)
    try {
      const rid = await createRecording('phone_app')
      setRecordingId(rid)
      const rec = new SegmentedRecorder({
        segmentMs: 5 * 60 * 1000,
        onStateChange: setState,
        onError: (e) => setError(e.message),
        onSegment: async (seg) => {
          // 1. on inscrit le segment en base, 2. on le stocke localement,
          // 3. la file l'envoie dès que le réseau le permet.
          await supabase.from('recording_segments').insert({
            recording_id: rid,
            idx: seg.idx,
            started_at: new Date(seg.startedAt).toISOString(),
            duration_ms: seg.durationMs,
            bytes: seg.blob.size,
            uploaded: false,
          })
          const ext = seg.mimeType.includes('mp4') ? 'mp4' : 'webm'
          await enqueueSegment({
            id: `${rid}-${seg.idx}`,
            matchId: matchId!,
            recordingId: rid,
            idx: seg.idx,
            bucket: 'segments',
            path: `${matchId}/${rid}/${String(seg.idx).padStart(4, '0')}.${ext}`,
            mimeType: seg.mimeType,
            bytes: seg.blob.size,
            startedAt: seg.startedAt,
            durationMs: seg.durationMs,
            blob: seg.blob,
          })
          void processQueue({ wifiOnly })
          void refreshQueue()
        },
      })
      recorderRef.current = rec
      const stream = await rec.start()
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => undefined)
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function stop() {
    await recorderRef.current?.stop()
    recorderRef.current = null
    if (recordingId) {
      await supabase
        .from('recordings')
        .update({ status: 'uploaded', duration_ms: elapsed * 1000 })
        .eq('id', recordingId)
      await supabase.from('matches').update({ status: 'uploaded' }).eq('id', matchId!)
    }
    void processQueue({ wifiOnly })
  }

  async function goal(side: 'A' | 'B') {
    const { error } = await supabase.rpc('add_manual_event', {
      p_match: matchId,
      p_t_ms: elapsed * 1000,
      p_type: 'goal',
      p_side: side,
      p_half: half,
    })
    if (error) setError(error.message)
    else setScore((s) => (side === 'A' ? { ...s, a: s.a + 1 } : { ...s, b: s.b + 1 }))
  }

  async function undo() {
    const { error } = await supabase.rpc('undo_last_manual_event', { p_match: matchId })
    if (error) setError(error.message)
  }

  /** Voie iOS : l'application Caméra du système, puis import du fichier. */
  async function onNativeFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !session) return
    setError(null)
    try {
      const rid = await createRecording('phone_upload')
      setRecordingId(rid)
      await supabase.from('recording_segments').insert({
        recording_id: rid, idx: 0, duration_ms: null, bytes: file.size, uploaded: false,
      })
      await enqueueSegment({
        id: `${rid}-0`,
        matchId: matchId!,
        recordingId: rid,
        idx: 0,
        bucket: 'segments',
        path: `${matchId}/${rid}/0000.${file.name.split('.').pop() ?? 'mp4'}`,
        mimeType: file.type || 'video/mp4',
        bytes: file.size,
        startedAt: Date.now(),
        durationMs: 0,
        blob: file,
      })
      await supabase.from('matches').update({ status: 'uploaded' }).eq('id', matchId!)
      void processQueue({ wifiOnly })
      void refreshQueue()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  const mmss = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`
  const pending = queue.filter((q) => q.status !== 'done').length
  const uploading = queue.find((q) => q.status === 'uploading')

  return (
    <div className="space-y-4">
      <div className="card text-sm">
        <p className="font-semibold">{platform.recommendedMode === 'native' ? 'Mode caméra du téléphone' : 'Mode enregistrement intégré'}</p>
        <p className="mt-1 text-white/60">{platform.reason}</p>
      </div>

      {state === 'idle' && (
        <div className="card space-y-2">
          <p className="font-semibold">Avant le coup d'envoi</p>
          <ul className="space-y-1 text-sm text-white/70">
            {CHECKLIST.map((c) => <li key={c}>• {c}</li>)}
          </ul>
          <label className="mt-2 flex items-center gap-2 text-sm text-white/70">
            <input type="checkbox" checked={wifiOnly} onChange={(e) => setWifiOnly(e.target.checked)} />
            Envoyer la vidéo seulement en Wi-Fi
          </label>
        </div>
      )}

      {platform.recommendedMode === 'segmented' ? (
        <>
          <div className="overflow-hidden rounded-2xl border border-line bg-black">
            <video ref={videoRef} muted playsInline className="block aspect-video w-full object-cover" />
          </div>
          <div className="flex items-center justify-between">
            <div className="text-3xl font-bold tabular-nums">{mmss}</div>
            <div className="text-sm text-white/60">
              {half === 1 ? '1re' : '2e'} mi-temps ·{' '}
              <button className="underline" onClick={() => setHalf((h) => (h === 1 ? 2 : 1))}>changer</button>
            </div>
          </div>
          {state === 'idle' ? (
            <button className="btn-primary w-full text-lg" onClick={() => void start()}>Démarrer l'enregistrement</button>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-ghost" onClick={() => void goal('A')}>But A ({score.a})</button>
                <button className="btn-ghost" onClick={() => void goal('B')}>But B ({score.b})</button>
              </div>
              <button className="btn-ghost w-full" onClick={() => void undo()}>Annuler la dernière saisie</button>
              <button className="btn-danger w-full" onClick={() => void stop()}>Arrêter</button>
            </div>
          )}
        </>
      ) : (
        <div className="card space-y-3">
          <p className="text-sm text-white/70">
            Filme le match avec l'application Caméra, puis importe le fichier ici. L'envoi reprend tout
            seul s'il est interrompu.
          </p>
          <input
            type="file"
            accept="video/*"
            capture="environment"
            onChange={(e) => void onNativeFile(e)}
            className="input"
          />
        </div>
      )}

      {(pending > 0 || uploading) && (
        <div className="card space-y-1 text-sm">
          <p className="font-semibold">Envoi de la vidéo</p>
          <p className="text-white/60">
            {pending} segment{pending > 1 ? 's' : ''} en attente
            {uploading ? ' · envoi en cours' : wifiOnly ? ' · en attente de Wi-Fi' : ''}
          </p>
          <p className="text-[11px] text-white/45">
            Rien n'est supprimé de ton téléphone avant confirmation du serveur. Tu peux fermer
            l'application : l'envoi reprendra.
          </p>
        </div>
      )}

      {error && <p className="text-sm text-alert">{error}</p>}
    </div>
  )
}
