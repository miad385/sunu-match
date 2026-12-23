/**
 * Liaison de 2 ou 3 téléphones posés sur le même mât : canal temps réel par match (diffusion
 * Supabase, rien n'est stocké). Chaque téléphone annonce sa place, partage une miniature de son
 * aperçu et règle son heure sur celle du téléphone 1, qui lance et arrête tout le monde.
 * Sans réseau au stade, chacun peut filmer seul : le calage se fait après l'envoi.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Circle, Clock, Link2, Link2Off, Play, Square } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { estimateOverlap, overlapAdvice, toGray, type OverlapEstimate } from '../../lib/duoOverlap'
import { bestClock, clockReady, clockSample, type ClockSample } from '../../lib/phoneClock'
import { slotName, slotsOf, type PhoneCount } from '../../lib/captureSlots'

type Msg =
  | { type: 'hello'; slot: number; phones: PhoneCount; device: string; synced: boolean; ready: boolean; recording: boolean }
  | { type: 'thumb'; slot: number; jpeg: string }
  | { type: 'ping'; slot: number; sent: number }
  | { type: 'pong'; to: number; sent: number; remote: number }
  | { type: 'command'; action: 'start' | 'stop'; at: number }

interface Peer { device: string; synced: boolean; ready: boolean; recording: boolean; seen: number; clash: boolean }

const TW = 160
const TH = 90
/** Délai entre l'ordre de départ et le départ : le temps d'ouvrir la caméra partout. */
export const START_LEAD_MS = 4000

type Gray = ReturnType<typeof toGray>

function canvasGray(source: CanvasImageSource): { jpeg: string; gray: Gray } | null {
  const c = document.createElement('canvas')
  c.width = TW
  c.height = TH
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(source, 0, 0, TW, TH)
  return { jpeg: c.toDataURL('image/jpeg', 0.6), gray: toGray(ctx.getImageData(0, 0, TW, TH).data, TW, TH) }
}

async function grayOf(jpeg: string): Promise<Gray | null> {
  const img = new Image()
  img.src = jpeg
  await img.decode().catch(() => undefined)
  return img.naturalWidth ? canvasGray(img)?.gray ?? null : null
}

/** Conseil de cadrage avec un voisin, en mots simples. */
function advise(e: OverlapEstimate | null, phones: PhoneCount): { tone: string; text: string } {
  const advice = overlapAdvice(e, phones === 3 ? 0.62 : 0.35)
  const pct = e ? Math.round(e.overlap * 100) : 0
  if (!e || advice === 'unknown') return { tone: 'text-ink/65', text: 'zone commune non mesurée' }
  if (advice === 'more') return { tone: 'text-warn', text: `zone commune ${pct} % : rapproche les deux vues` }
  if (advice === 'less') return { tone: 'text-warn', text: `zone commune ${pct} % : écarte un peu les deux vues` }
  return { tone: 'text-ok', text: `zone commune ${pct} % ✓${Math.abs(e.dy) >= 5 ? ', mais inclinaisons différentes' : ''}` }
}

export function PhoneLink({ matchId, phones, slot, videoRef, active, recording, onStart, onStop, onClock }: {
  matchId: string
  phones: Exclude<PhoneCount, 1>
  slot: number
  videoRef: React.RefObject<HTMLVideoElement>
  /** Aperçu ou enregistrement en cours : on envoie des miniatures. */
  active: boolean
  recording: boolean
  /** Départ programmé à `at`, exprimé à l'heure du téléphone 1. */
  onStart: (at: number) => void
  onStop: () => void
  onClock: (clock: ClockSample | null) => void
}) {
  const [peers, setPeers] = useState<Record<number, Peer>>({})
  const [thumbs, setThumbs] = useState<Record<number, string>>({})
  const [estimates, setEstimates] = useState<Record<number, OverlapEstimate>>({})
  const [clock, setClock] = useState<ClockSample | null>(slot === 1 ? { offset: 0, rtt: 0 } : null)
  const [now, setNow] = useState(Date.now())
  const [linked, setLinked] = useState(false)
  const chan = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const mine = useRef<Gray | null>(null)
  const samples = useRef<ClockSample[]>([])
  const live = useRef({ onStart, onStop, onClock, active, recording, clock })
  live.current = { onStart, onStop, onClock, active, recording, clock }

  const joined = useRef(false)
  const send = (payload: Msg) => { if (joined.current) void chan.current?.send({ type: 'broadcast', event: 'capture', payload }) }

  useEffect(() => {
    const device = /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Navigateur'
    setPeers({}); setThumbs({}); setEstimates({})
    samples.current = []
    const first: ClockSample | null = slot === 1 ? { offset: 0, rtt: 0 } : null
    setClock(first)
    live.current.onClock(first)
    const ch = supabase.channel(`capture:${matchId}`, { config: { broadcast: { self: false } } })
    chan.current = ch

    const hello = () => send({
      type: 'hello', slot, phones, device, synced: clockReady(live.current.clock),
      ready: live.current.active, recording: live.current.recording,
    })
    const ping = () => { if (slot !== 1) send({ type: 'ping', slot, sent: Date.now() }) }

    ch.on('broadcast', { event: 'capture' }, ({ payload }) => {
      const received = Date.now()
      const m = payload as Msg
      if (m.type === 'ping' && slot === 1) send({ type: 'pong', to: m.slot, sent: m.sent, remote: received })
      if (m.type === 'pong' && m.to === slot && slot !== 1) {
        samples.current = [...samples.current, clockSample(m.sent, m.remote, received)].slice(-24)
        const best = bestClock(samples.current)
        setClock(best)
        live.current.onClock(clockReady(best) ? best : null)
      }
      if (m.type === 'hello') {
        setPeers((p) => ({ ...p, [m.slot]: { ...m, seen: received, clash: m.slot === slot || m.phones !== phones } }))
      }
      if (m.type === 'thumb' && m.slot !== slot) {
        setThumbs((t) => ({ ...t, [m.slot]: m.jpeg }))
        if (Math.abs(m.slot - slot) === 1) {
          void grayOf(m.jpeg).then((g) => {
            if (!g || !mine.current) return
            const [l, r] = m.slot > slot ? [mine.current, g] : [g, mine.current]
            setEstimates((e) => ({ ...e, [m.slot]: estimateOverlap(l, r, phones === 3 ? 0.7 : 0.45) }))
          })
        }
      }
      if (m.type === 'command' && slot !== 1) {
        if (m.action === 'start' && !live.current.recording) live.current.onStart(m.at)
        if (m.action === 'stop' && live.current.recording) live.current.onStop()
      }
    })
    ch.subscribe((status) => {
      joined.current = status === 'SUBSCRIBED'
      setLinked(joined.current)
      if (status !== 'SUBSCRIBED') return
      hello()
      // Rafale au départ pour trouver vite un aller-retour court, puis entretien léger.
      for (let i = 0; i < 8; i++) window.setTimeout(ping, i * 350)
    })
    const beat = window.setInterval(() => { hello(); ping(); setNow(Date.now()) }, 4000)
    return () => {
      window.clearInterval(beat)
      joined.current = false
      void supabase.removeChannel(ch)
      chan.current = null
    }
  }, [matchId, slot, phones])

  // L'état (prêt, enregistre) part tout de suite, sans attendre le prochain battement.
  useEffect(() => {
    const device = /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Navigateur'
    send({ type: 'hello', slot, phones, device, synced: clockReady(clock), ready: active, recording })
  }, [active, recording, slot, phones, clock])

  // Miniatures pendant le cadrage ; plus rares une fois le match lancé (batterie, données).
  useEffect(() => {
    if (!active) return
    const tick = () => {
      const v = videoRef.current
      const shot = v?.videoWidth ? canvasGray(v) : null
      if (!shot) return
      mine.current = shot.gray
      send({ type: 'thumb', slot, jpeg: shot.jpeg })
    }
    const first = window.setTimeout(tick, 600)
    const t = window.setInterval(tick, recording ? 20_000 : 3000)
    return () => { window.clearTimeout(first); window.clearInterval(t) }
  }, [active, recording, slot, videoRef])

  const others = useMemo(() => slotsOf(phones).filter((s) => s !== slot), [phones, slot])
  const isOn = (s: number) => Boolean(peers[s]) && now - peers[s].seen < 13_000
  const clash = Object.values(peers).some((p) => p.clash && now - p.seen < 13_000)
  const connected = others.filter(isOn)
  const waiting = others.filter((s) => !isOn(s) || !peers[s].ready)

  function command(action: 'start' | 'stop') {
    const at = Date.now() + START_LEAD_MS
    send({ type: 'command', action, at })
    // Second envoi : un message perdu ne doit pas laisser un téléphone à l'arrêt.
    window.setTimeout(() => send({ type: 'command', action, at }), 700)
    if (action === 'start') onStart(at)
    else onStop()
  }

  return (
    <div className="space-y-3 rounded-xl border border-line bg-night/60 p-3" aria-live="polite">
      <div className="flex items-center gap-2">
        {connected.length ? <Link2 className="h-4 w-4 text-ok" aria-hidden /> : <Link2Off className="h-4 w-4 text-ink/50" aria-hidden />}
        <p className="text-sm font-semibold text-ink">
          {connected.length + 1} téléphone{connected.length ? 's' : ''} sur {phones} connecté{connected.length ? 's' : ''}
        </p>
      </div>

      <ul className={`grid gap-2 ${phones === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {slotsOf(phones).map((s) => {
          const me = s === slot
          const p = peers[s]
          const on = me || isOn(s)
          const rec = me ? recording : on && p.recording
          const synced = me ? clockReady(clock) : on && p.synced
          return (
            <li key={s} className="space-y-1">
              <div className={`relative flex aspect-video items-center justify-center overflow-hidden rounded-lg border bg-black text-center text-xs text-white/75 ${rec ? 'border-alert' : on ? 'border-ok/60' : 'border-line'}`}>
                {me ? 'Ce téléphone' : on && thumbs[s] ? <img src={thumbs[s]} alt={`Aperçu du téléphone ${slotName(phones, s).toLowerCase()}`} className="h-full w-full object-cover" /> : on ? 'Aperçu éteint' : 'Absent'}
              </div>
              <p className="flex items-center justify-between gap-1 text-xs text-ink/75">
                <span className="font-medium">{slotName(phones, s)}</span>
                <span className="flex items-center gap-1">
                  {rec && <Circle className="h-3 w-3 fill-current text-alert" aria-label="enregistre" />}
                  {synced && <Clock className="h-3 w-3 text-ok" aria-label="heure réglée" />}
                </span>
              </p>
            </li>
          )
        })}
      </ul>

      {clash && <p role="alert" className="text-sm font-medium text-warn">Deux téléphones ont la même place, ou pas le même nombre de téléphones choisi : vérifie le réglage sur chacun.</p>}
      {others.filter((s) => Math.abs(s - slot) === 1 && isOn(s) && active).map((s) => {
        const a = advise(estimates[s] ?? null, phones)
        return <p key={s} className={`text-sm font-medium ${a.tone}`}>Avec {slotName(phones, s).toLowerCase()} : {a.text}</p>
      })}
      {!linked || connected.length < others.length ? (
        <p className="text-xs text-ink/65">
          Sur chaque autre téléphone : ouvre ce match, « Filmer en direct », choisis {phones} téléphones puis sa place. Sans réseau, démarre chaque téléphone à la main et touche « Signal de synchro » : le calage se fait après l’envoi.
        </p>
      ) : null}

      {slot === 1 ? (
        recording ? (
          <button type="button" onClick={() => command('stop')} className="btn-danger min-h-[48px] w-full text-sm">
            <Square className="h-4 w-4" aria-hidden /> Terminer sur tous les téléphones
          </button>
        ) : (
          <>
            <button type="button" onClick={() => command('start')} disabled={!connected.length} className="btn-primary min-h-[48px] w-full text-sm">
              <Play className="h-4 w-4" aria-hidden /> Démarrer {connected.length === others.length ? `les ${phones}` : `${connected.length + 1} téléphones`} ensemble
            </button>
            {connected.length > 0 && waiting.length > 0 && (
              <p className="text-xs text-warn">Pas encore prêt : {waiting.map((s) => slotName(phones, s).toLowerCase()).join(', ')}. Ouvre le cadrage sur chaque téléphone avant de démarrer.</p>
            )}
          </>
        )
      ) : (
        <p className="text-xs text-ink/65">Le téléphone de gauche démarre et arrête tout le monde.</p>
      )}
    </div>
  )
}
