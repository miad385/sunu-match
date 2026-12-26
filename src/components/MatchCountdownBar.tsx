import { useEffect, useState } from 'react'
import { Bell, CalendarClock, MapPin, Pencil, X } from 'lucide-react'
import { FORMAT_PRESETS } from '../lib/formats'
import type { MatchFormat } from '../lib/types'
import {
  computeCountdown,
  defaultCheckinFromKickoff,
  googleMapsDirectionsUrl,
  updateMatchDetails,
} from '../services/matchScheduleService'

interface VenueInfo {
  id: string
  name: string
  lat: number | null
  lon: number | null
  maps_url: string | null
}

interface Props {
  matchId: string
  status: string
  format: MatchFormat
  halves: number
  halfMinutes: number
  kickoffAt: string | null
  checkinAt: string | null
  teamALabel: string
  teamBLabel: string
  teamAColor?: string | null
  teamBColor?: string | null
  venue?: VenueInfo | null
  pitchName?: string | null
  canEdit: boolean
  onUpdated: () => void
}

function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return ''
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function fmtShortDate(iso: string | null): string {
  if (!iso) return 'À définir'
  return new Date(iso).toLocaleString('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  })
}

/**
 * Bandeau compte à rebours pré-match (Check-in + Coup d'envoi), itinéraire Google Maps
 * et panneau de modification libre avant le début de la captation (avec alertes auto).
 */
export function MatchCountdownBar({
  matchId,
  status,
  format,
  halves,
  halfMinutes,
  kickoffAt,
  checkinAt,
  teamALabel,
  teamBLabel,
  teamAColor,
  teamBColor,
  venue,
  pitchName,
  canEdit,
  onUpdated,
}: Props) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const [kickoffDraft, setKickoffDraft] = useState(() => toLocalInput(kickoffAt))
  const [checkinDraft, setCheckinDraft] = useState(() => toLocalInput(checkinAt) || defaultCheckinFromKickoff(toLocalInput(kickoffAt), 30))
  const [formatDraft, setFormatDraft] = useState<MatchFormat>(format)
  const [halvesDraft, setHalvesDraft] = useState(halves)
  const [minutesDraft, setMinutesDraft] = useState(halfMinutes)
  const [labelA, setLabelA] = useState(teamALabel)
  const [labelB, setLabelB] = useState(teamBLabel)
  const [colorA, setColorA] = useState(teamAColor || '#16a34a')
  const [colorB, setColorB] = useState(teamBColor || '#3b82f6')
  const [note, setNote] = useState('')

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(t)
  }, [])

  const effectiveCheckinIso = checkinAt || (kickoffAt ? new Date(new Date(kickoffAt).getTime() - 30 * 60_000).toISOString() : null)
  const cdCheckin = computeCountdown(effectiveCheckinIso, nowMs)
  const cdKickoff = computeCountdown(kickoffAt, nowMs)
  const mapsHref = googleMapsDirectionsUrl(venue?.lat, venue?.lon, venue?.maps_url, venue?.name)

  // Masquer si le match est déjà terminé/analysé et passé depuis longtemps, sauf si lien lieu utile.
  if (status !== 'draft' && (!cdKickoff || cdKickoff.phase === 'passed') && !mapsHref) return null

  async function onSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setMsg(null)
    const { error } = await updateMatchDetails({
      matchId,
      kickoffAt: kickoffDraft ? new Date(kickoffDraft).toISOString() : null,
      checkinAt: checkinDraft ? new Date(checkinDraft).toISOString() : null,
      format: formatDraft,
      halves: halvesDraft,
      halfMinutes: minutesDraft,
      teamALabel: labelA,
      teamBLabel: labelB,
      teamAColor: colorA,
      teamBColor: colorB,
      notifyNote: note,
    })
    setSaving(false)
    if (error) {
      setMsg({ ok: false, text: error })
    } else {
      setMsg({ ok: true, text: 'Match mis à jour et notification envoyée à tous les participants.' })
      setEditing(false)
      setNote('')
      onUpdated()
    }
  }

  return (
    <section className="card space-y-3 border-pitch/35">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
            <CalendarClock className="h-4 w-4 text-pitch" aria-hidden />
            Coup d’envoi : {fmtShortDate(kickoffAt)}
          </span>
          {cdKickoff && cdKickoff.phase !== 'passed' && (
            <span className={`rounded-full px-2.5 py-0.5 font-bold ${cdKickoff.phase === 'now' || cdKickoff.phase === 'soon' ? 'bg-amber-400/20 text-warn' : 'bg-pitch/15 text-ok'}`}>
              {cdKickoff.label}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {mapsHref && (
            <a href={mapsHref} target="_blank" rel="noreferrer" className="btn-ghost px-2.5 py-1 text-xs">
              <MapPin className="h-3.5 w-3.5 text-pitch" aria-hidden />
              {venue?.name ? `Itinéraire · ${venue.name}` : 'Itinéraire Maps'}
            </a>
          )}
          {canEdit && status === 'draft' && (
            <button type="button" onClick={() => setEditing((v) => !v)} className="btn-ghost px-2.5 py-1 text-xs">
              {editing ? <><X className="h-3.5 w-3.5" aria-hidden /> Fermer</> : <><Pencil className="h-3.5 w-3.5" aria-hidden /> Modifier le match</>}
            </button>
          )}
        </div>
      </div>

      {/* Rappel Check-in visuel & terrain */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/70 bg-night/50 px-3 py-2 text-xs">
        <span className="flex items-center gap-1.5 text-ink/85">
          <Bell className="h-3.5 w-3.5 text-teranga" aria-hidden />
          Check-in tenues & ballons : <b>{fmtShortDate(effectiveCheckinIso)}</b>
          {cdCheckin && cdCheckin.phase !== 'passed' && (
            <span className="ml-1 rounded-full bg-teranga/15 px-2 py-0.5 font-semibold text-warn">{cdCheckin.label}</span>
          )}
        </span>
        {pitchName && <span className="text-ink/60">Zone : <b className="text-ink">{pitchName}</b></span>}
      </div>

      {msg && (
        <p role="status" className={`text-xs ${msg.ok ? 'text-ok' : 'text-bad'}`}>{msg.text}</p>
      )}

      {editing && canEdit && status === 'draft' && (
        <form onSubmit={(e) => void onSave(e)} className="space-y-3 border-t border-line pt-3">
          <p className="text-xs text-ink/65">
            Tant que la captation n’a pas commencé, tu peux tout ajuster. Tous les joueurs convoqués et membres seront notifiés automatiquement.
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="label text-xs">Coup d’envoi
              <input className="input mt-1 text-sm" type="datetime-local" value={kickoffDraft} onChange={(e) => {
                setKickoffDraft(e.target.value)
                if (!checkinDraft) setCheckinDraft(defaultCheckinFromKickoff(e.target.value, 30))
              }} />
            </label>
            <label className="label text-xs">Heure de check-in
              <input className="input mt-1 text-sm" type="datetime-local" value={checkinDraft} onChange={(e) => setCheckinDraft(e.target.value)} />
            </label>
            <label className="label text-xs">Format
              <select className="input mt-1 text-sm" value={formatDraft} onChange={(e) => setFormatDraft(e.target.value as MatchFormat)}>
                {FORMAT_PRESETS.map((p) => <option key={p.format} value={p.format}>{p.label}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="label text-xs">Périodes
                <input className="input mt-1 text-sm" type="number" min={1} max={4} value={halvesDraft} onChange={(e) => setHalvesDraft(Number(e.target.value))} />
              </label>
              <label className="label text-xs">Min / période
                <input className="input mt-1 text-sm" type="number" min={1} max={60} value={minutesDraft} onChange={(e) => setMinutesDraft(Number(e.target.value))} />
              </label>
            </div>
            <div className="flex items-end gap-2">
              <label className="label flex-1 text-xs">Équipe A
                <input className="input mt-1 text-sm" value={labelA} onChange={(e) => setLabelA(e.target.value)} />
              </label>
              <input aria-label="Couleur A" type="color" className="h-11 w-12 rounded-lg bg-night" value={colorA} onChange={(e) => setColorA(e.target.value)} />
            </div>
            <div className="flex items-end gap-2">
              <label className="label flex-1 text-xs">Équipe B
                <input className="input mt-1 text-sm" value={labelB} onChange={(e) => setLabelB(e.target.value)} />
              </label>
              <input aria-label="Couleur B" type="color" className="h-11 w-12 rounded-lg bg-night" value={colorB} onChange={(e) => setColorB(e.target.value)} />
            </div>
          </div>
          <label className="label text-xs">Message d’alerte aux joueurs (optionnel)
            <input className="input mt-1 text-sm" placeholder="Ex. Rendez-vous finalement sur Terrain Vert Sud à 16h30" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="submit" disabled={saving} className="btn-primary w-full text-sm">
            {saving ? 'Enregistrement & envoi des alertes…' : 'Enregistrer et prévenir les participants'}
          </button>
        </form>
      )}
    </section>
  )
}
