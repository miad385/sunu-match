/**
 * Signal de synchro (lot 7B) : trois bips aigus et trois flashs blancs, émis par un téléphone
 * pendant que les deux filment. L'analyse s'en sert pour caler les deux vidéos au centième près,
 * même quand le bruit ambiant ne suffit pas.
 */
import { useRef, useState } from 'react'
import { Radio } from 'lucide-react'

const BEEPS = 3
const BEEP_MS = 180
const GAP_MS = 320

export function SyncSignal() {
  const [flash, setFlash] = useState(false)
  const [busy, setBusy] = useState(false)
  const ctxRef = useRef<AudioContext | null>(null)

  async function emit() {
    if (busy) return
    setBusy(true)
    try {
      const Ctx = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      const ctx = ctxRef.current ?? (Ctx ? new Ctx() : null)
      ctxRef.current = ctx
      await ctx?.resume()
      for (let i = 0; i < BEEPS; i++) {
        if (ctx) {
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.frequency.value = 2000
          gain.gain.setValueAtTime(0.9, ctx.currentTime)
          gain.gain.setValueAtTime(0, ctx.currentTime + BEEP_MS / 1000)
          osc.connect(gain).connect(ctx.destination)
          osc.start()
          osc.stop(ctx.currentTime + BEEP_MS / 1000 + 0.02)
        }
        setFlash(true)
        await new Promise((r) => setTimeout(r, BEEP_MS))
        setFlash(false)
        await new Promise((r) => setTimeout(r, GAP_MS))
      }
      navigator.vibrate?.(60)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" onClick={() => void emit()} disabled={busy} className="btn-ghost min-h-[48px] w-full text-sm">
        <Radio className="h-4 w-4" aria-hidden /> {busy ? 'Signal en cours…' : 'Signal de synchro'}
      </button>
      <p className="text-xs text-ink/60">Tous les téléphones filment déjà ? Touche ce bouton sur l’un d’eux, volume au maximum : le son aide à caler les vidéos.</p>
      {flash && <div aria-hidden className="fixed inset-0 z-[200] bg-white" />}
    </>
  )
}
