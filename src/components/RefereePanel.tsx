import { useState } from 'react'
import {
  buildRefereeInviteWhatsAppUrl,
  inviteMatchReferee,
  recordRefereeEvent,
  validateMatchAsReferee,
  type RefereeEventType,
} from '../services/profileService'

interface RefereePanelProps {
  matchId: string
  teamALabel: string
  teamBLabel: string
  scoreA: number
  scoreB: number
  scoreSource: string
  canWrite: boolean
  isReferee: boolean
  onUpdated: () => void
}

/**
 * Console Arbitre terrain : permet au responsable d'inviter un arbitre en 1 clic
 * via WhatsApp, et à l'arbitre désigné (ou responsable) de saisir les cartons,
 * fautes, buts et de valider officiellement le score final.
 */
export function RefereePanel(props: RefereePanelProps) {
  const [minute, setMinute] = useState('0')
  const [side, setSide] = useState<'A' | 'B'>('A')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [inviteToken, setInviteToken] = useState<string | null>(null)
  const [inviting, setInviting] = useState(false)

  if (!props.canWrite && !props.isReferee) return null

  const fireEvent = async (type: RefereeEventType, withSide: boolean) => {
    setBusy(true)
    setMsg(null)
    const min = Math.max(0, Number.parseInt(minute, 10) || 0)
    const { error } = await recordRefereeEvent({
      matchId: props.matchId,
      tMs: min * 60_000,
      type,
      side: withSide ? side : null,
      note,
    })
    setBusy(false)
    if (error) {
      setMsg({ ok: false, text: error })
      return
    }
    setNote('')
    setMsg({ ok: true, text: 'Fait d’arbitrage enregistré et publié sur le déroulé.' })
    props.onUpdated()
  }

  const validateOfficial = async () => {
    setBusy(true)
    setMsg(null)
    const { error } = await validateMatchAsReferee(props.matchId, props.scoreA, props.scoreB)
    setBusy(false)
    if (error) {
      setMsg({ ok: false, text: error })
      return
    }
    setMsg({ ok: true, text: `Score officiel ${props.scoreA} – ${props.scoreB} validé par l’arbitrage ✓` })
    props.onUpdated()
  }

  const createRefInvite = async () => {
    setInviting(true)
    setMsg(null)
    const { token, error } = await inviteMatchReferee(props.matchId)
    setInviting(false)
    if (error || !token) {
      setMsg({ ok: false, text: error ?? 'Impossible de créer le lien arbitre.' })
      return
    }
    setInviteToken(token)
  }

  const inviteUrl = inviteToken && typeof window !== 'undefined'
    ? `${window.location.origin}/inviter/${inviteToken}`
    : null
  const waHref = inviteToken && typeof window !== 'undefined'
    ? buildRefereeInviteWhatsAppUrl(window.location.origin, inviteToken, `${props.teamALabel} – ${props.teamBLabel}`)
    : null

  return (
    <section id="referee-console" className="card space-y-3 border-amber-400/35">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-amber-200">Console Arbitre & Feuille officielle</h2>
          <p className="text-xs text-white/60">
            {props.isReferee
              ? 'Tu es désigné arbitre sur ce match : consigne les cartons, buts et valide le résultat.'
              : 'Consigne les décisions arbitrales ou invite l’arbitre du match pour qu’il valide le score.'}
          </p>
        </div>
        {props.canWrite && (
          <button
            type="button"
            disabled={inviting}
            onClick={() => { void createRefInvite() }}
            className="btn-ghost min-h-[36px] border-amber-400/40 px-3 text-xs text-amber-200"
          >
            {inviting ? 'Création…' : '+ Inviter un arbitre'}
          </button>
        )}
      </div>

      {inviteUrl && waHref && (
        <div className="space-y-2 rounded-xl border border-amber-400/40 bg-night/80 p-3 text-xs">
          <div className="font-semibold text-amber-200">Lien d’arbitre prêt (usage unique · 72 h)</div>
          <div className="flex flex-wrap gap-2">
            <a href={waHref} target="_blank" rel="noreferrer" className="btn-primary min-h-[36px] flex-1 text-center">
              Envoyer à l’arbitre sur WhatsApp
            </a>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(inviteUrl)}
              className="btn-ghost min-h-[36px] px-3"
            >
              Copier le lien
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-[90px_1fr_1.4fr]">
        <label className="text-xs text-white/65">
          Minute
          <input
            type="number"
            min={0}
            max={130}
            inputMode="numeric"
            className="input mt-1 min-h-[40px] text-center font-bold"
            value={minute}
            onChange={(e) => setMinute(e.target.value)}
          />
        </label>
        <div className="text-xs text-white/65">
          Équipe concernée
          <div className="mt-1 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setSide('A')}
              className={`min-h-[40px] rounded-xl border px-2 text-xs font-semibold ${
                side === 'A' ? 'border-pitch bg-pitch/20 text-white' : 'border-line bg-night text-white/65'
              }`}
            >
              {props.teamALabel}
            </button>
            <button
              type="button"
              onClick={() => setSide('B')}
              className={`min-h-[40px] rounded-xl border px-2 text-xs font-semibold ${
                side === 'B' ? 'border-sky-400 bg-sky-400/20 text-white' : 'border-line bg-night text-white/65'
              }`}
            >
              {props.teamBLabel}
            </button>
          </div>
        </div>
        <label className="text-xs text-white/65">
          Précision (ex. dossard / joueur)
          <input
            type="text"
            maxLength={100}
            placeholder="Ex. #10 tacle en retard"
            className="input mt-1 min-h-[40px] text-xs"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <button type="button" disabled={busy} onClick={() => { void fireEvent('card_yellow', true) }}
          className="min-h-[40px] rounded-xl border border-yellow-400/50 bg-yellow-400/15 px-2.5 text-xs font-semibold text-yellow-200 hover:bg-yellow-400/25">
          🟨 Carton jaune
        </button>
        <button type="button" disabled={busy} onClick={() => { void fireEvent('card_red', true) }}
          className="min-h-[40px] rounded-xl border border-red-400/50 bg-red-500/15 px-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/25">
          🟥 Carton rouge
        </button>
        <button type="button" disabled={busy} onClick={() => { void fireEvent('goal', true) }}
          className="min-h-[40px] rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25">
          ⚽ But validé
        </button>
        <button type="button" disabled={busy} onClick={() => { void fireEvent('foul', true) }}
          className="btn-ghost min-h-[40px] text-xs">
          Faute sifflée
        </button>
        <button type="button" disabled={busy} onClick={() => { void fireEvent('penalty', true) }}
          className="btn-ghost min-h-[40px] text-xs">
          Penalty
        </button>
        <button type="button" disabled={busy} onClick={() => { void fireEvent('half_end', false) }}
          className="btn-ghost min-h-[40px] text-xs">
          Fin mi-temps / match
        </button>
      </div>

      <button
        type="button"
        disabled={busy || props.scoreSource === 'validated'}
        onClick={() => { void validateOfficial() }}
        className="btn-primary w-full"
      >
        {props.scoreSource === 'validated'
          ? `Feuille officielle validée (${props.scoreA} – ${props.scoreB}) ✓`
          : `Valider officiellement le score (${props.scoreA} – ${props.scoreB})`}
      </button>

      {msg && (
        <p role="status" className={`text-xs ${msg.ok ? 'text-emerald-300' : 'text-alert'}`}>
          {msg.text}
        </p>
      )}
    </section>
  )
}
