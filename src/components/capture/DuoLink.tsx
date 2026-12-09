/**
 * Appairage des deux téléphones (lot 7B) : canal temps réel par match (diffusion Supabase,
 * rien n'est stocké). Chaque téléphone annonce sa moitié, envoie une miniature 160 × 90 de
 * son aperçu toutes les 3 s ; le téléphone gauche estime la zone commune et conseille.
 * Le téléphone 1 peut démarrer et arrêter les deux enregistrements.
 * Sans réseau au stade, le mode 2 téléphones fonctionne quand même (calage après coup).
 */
import { useEffect, useRef, useState } from 'react'
import { Link2, Link2Off, Play, Square } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { estimateOverlap, overlapAdvice, toGray, type OverlapEstimate } from '../../lib/duoOverlap'

type Slot = 'duo:1' | 'duo:2'
type Msg =
  | { type: 'hello'; slot: Slot; device: string }
  | { type: 'thumb'; slot: Slot; w: number; h: number; jpeg: string }
  | { type: 'command'; action: 'start' | 'stop'; from: Slot }

const TW = 160
const TH = 90

/** Miniature JPEG et niveaux de gris de l'image vidéo courante. */
function grab(video: HTMLVideoElement): { jpeg: string; gray: ReturnType<typeof toGray> } | null {
  if (!video.videoWidth) return null
  const c = document.createElement('canvas')
  c.width = TW
  c.height = TH
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(video, 0, 0, TW, TH)
  const img = ctx.getImageData(0, 0, TW, TH)
  return { jpeg: c.toDataURL('image/jpeg', 0.6), gray: toGray(img.data, TW, TH) }
}

async function grayOf(jpeg: string): Promise<ReturnType<typeof toGray> | null> {
  const img = new Image()
  img.src = jpeg
  await img.decode().catch(() => undefined)
  const c = document.createElement('canvas')
  c.width = TW
  c.height = TH
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx || !img.naturalWidth) return null
  ctx.drawImage(img, 0, 0, TW, TH)
  return toGray(ctx.getImageData(0, 0, TW, TH).data, TW, TH)
}

const ADVICE = {
  ok: { tone: 'text-ok', text: (e: OverlapEstimate) => `Zone commune ${Math.round(e.overlap * 100)} % ✓` },
  more: { tone: 'text-warn', text: (e: OverlapEstimate) => `Zone commune ${Math.round(e.overlap * 100)} % : tournez les téléphones l’un vers l’autre (vers la ligne médiane).` },
  less: { tone: 'text-warn', text: (e: OverlapEstimate) => `Zone commune ${Math.round(e.overlap * 100)} % : écartez-les un peu, chacun vers son but.` },
  unknown: { tone: 'text-ink/65', text: () => 'Zone commune non mesurée : le rond central doit apparaître sur les deux écrans.' },
} as const

export function DuoLink({ matchId, slot, videoRef, active, recording, onRemote }: {
  matchId: string
  slot: Slot
  videoRef: React.RefObject<HTMLVideoElement>
  /** Aperçu ou enregistrement en cours : on envoie des miniatures. */
  active: boolean
  recording: boolean
  onRemote: (action: 'start' | 'stop') => void
}) {
  const [peer, setPeer] = useState<{ slot: Slot; device: string; seen: number } | null>(null)
  const [peerThumb, setPeerThumb] = useState<string | null>(null)
  const [estimate, setEstimate] = useState<OverlapEstimate | null>(null)
  const [now, setNow] = useState(Date.now())
  const chan = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const mine = useRef<ReturnType<typeof toGray> | null>(null)
  const onRemoteRef = useRef(onRemote)
  onRemoteRef.current = onRemote

  useEffect(() => {
    const device = /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Navigateur'
    const ch = supabase.channel(`duo:${matchId}`, { config: { broadcast: { self: false } } })
    ch.on('broadcast', { event: 'duo' }, ({ payload }) => {
      const m = payload as Msg
      if (m.type === 'hello' && m.slot !== slot) setPeer({ slot: m.slot, device: m.device, seen: Date.now() })
      if (m.type === 'thumb' && m.slot !== slot) {
        setPeer((p) => ({ slot: m.slot, device: p?.device ?? '', seen: Date.now() }))
        setPeerThumb(m.jpeg)
        // Le téléphone gauche (duo:1) calcule ; l'autre l'affiche aussi pour lui.
        void grayOf(m.jpeg).then((g) => {
          if (!g || !mine.current) return
          const [l, r] = slot === 'duo:1' ? [mine.current, g] : [g, mine.current]
          setEstimate(estimateOverlap(l, r))
        })
      }
      if (m.type === 'command' && m.from !== slot) onRemoteRef.current(m.action)
    })
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') void ch.send({ type: 'broadcast', event: 'duo', payload: { type: 'hello', slot, device } satisfies Msg })
    })
    chan.current = ch
    const hello = window.setInterval(() => {
      void ch.send({ type: 'broadcast', event: 'duo', payload: { type: 'hello', slot, device } satisfies Msg })
      setNow(Date.now())
    }, 5000)
    return () => {
      window.clearInterval(hello)
      void supabase.removeChannel(ch)
      chan.current = null
    }
  }, [matchId, slot])

  // Miniatures toutes les 3 s pendant l'aperçu ou l'enregistrement.
  useEffect(() => {
    if (!active) return
    const tick = () => {
      const v = videoRef.current
      const shot = v ? grab(v) : null
      if (!shot) return
      mine.current = shot.gray
      void chan.current?.send({ type: 'broadcast', event: 'duo', payload: { type: 'thumb', slot, w: TW, h: TH, jpeg: shot.jpeg } satisfies Msg })
    }
    tick()
    const t = window.setInterval(tick, 3000)
    return () => window.clearInterval(t)
  }, [active, slot, videoRef])

  const online = peer !== null && now - peer.seen < 15000
  const advice = overlapAdvice(estimate)

  function command(action: 'start' | 'stop') {
    void chan.current?.send({ type: 'broadcast', event: 'duo', payload: { type: 'command', action, from: slot } satisfies Msg })
    onRemote(action)
  }

  return (
    <div className="space-y-3 rounded-xl border border-line bg-night/60 p-3" aria-live="polite">
      <div className="flex items-center gap-2">
        {online ? <Link2 className="h-4 w-4 text-ok" aria-hidden /> : <Link2Off className="h-4 w-4 text-ink/50" aria-hidden />}
        <p className="text-sm font-semibold text-ink">
          {online ? `Téléphone ${peer!.slot === 'duo:1' ? '1 (gauche)' : '2 (droite)'} connecté${peer!.device ? ` · ${peer!.device}` : ''}` : 'En attente de l’autre téléphone…'}
        </p>
      </div>
      {!online && (
        <p className="text-xs text-ink/65">
          Sur l’autre téléphone : ouvre ce match (code du match plus bas), « Filmer en direct », choisis {slot === 'duo:1' ? '« Moitié droite »' : '« Moitié gauche »'}. Sans réseau au stade, filme quand même : le calage se fait après l’envoi.
        </p>
      )}
      {online && peerThumb && (
        <div className="grid grid-cols-2 gap-2">
          <figure className="space-y-1">
            <div className="aspect-video overflow-hidden rounded-lg bg-black">
              {slot === 'duo:1' ? <span className="flex h-full items-center justify-center text-xs text-white/70">Ce téléphone</span> : <img src={peerThumb} alt="Aperçu du téléphone gauche" className="h-full w-full object-cover" />}
            </div>
            <figcaption className="text-[11px] text-ink/55">Gauche</figcaption>
          </figure>
          <figure className="space-y-1">
            <div className="aspect-video overflow-hidden rounded-lg bg-black">
              {slot === 'duo:2' ? <span className="flex h-full items-center justify-center text-xs text-white/70">Ce téléphone</span> : <img src={peerThumb} alt="Aperçu du téléphone droit" className="h-full w-full object-cover" />}
            </div>
            <figcaption className="text-[11px] text-ink/55">Droite</figcaption>
          </figure>
        </div>
      )}
      {online && (
        <p className={`text-sm font-medium ${ADVICE[advice].tone}`}>
          {estimate ? ADVICE[advice].text(estimate) : ADVICE.unknown.text()}
          {estimate && advice !== 'unknown' && Math.abs(estimate.dy) >= 5 && (
            <span className="block text-xs font-normal text-warn">Les deux téléphones n’ont pas la même inclinaison : règle-les avec le niveau à bulle.</span>
          )}
        </p>
      )}
      {online && slot === 'duo:1' && (
        recording ? (
          <button type="button" onClick={() => command('stop')} className="btn-danger min-h-[48px] w-full text-sm">
            <Square className="h-4 w-4" aria-hidden /> Arrêter les deux
          </button>
        ) : (
          <button type="button" onClick={() => command('start')} className="btn-primary min-h-[48px] w-full text-sm">
            <Play className="h-4 w-4" aria-hidden /> Démarrer les deux
          </button>
        )
      )}
    </div>
  )
}
