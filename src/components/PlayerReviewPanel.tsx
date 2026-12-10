import { useEffect, useMemo, useState } from 'react'
import { fmtTime, teamColor, type AnalysisEvent, type PlayerStats } from '../lib/analysis'
import {
  buildTeammateClaimUrl,
  buildTeammateWhatsAppUrl,
  fetchTrackIdentities,
  groupPlayersByTeam,
  normalizeTrackTeam,
  saveTrackTag,
  type TeamFilterTab,
  type TrackTagInfo,
} from '../services/playerTagService'

interface PlayerReviewPanelProps {
  matchId: string
  players: PlayerStats[]
  events: AnalysisEvent[]
  teamLabelA: string
  teamLabelB: string
  joinCode?: string | null
  canWrite: boolean
  changes: Record<string, string>
  onChangesChange: (next: Record<string, string>) => void
  savingTeams: boolean
  teamMsg: string | null
  onSaveTeams: () => void
  activeTrackId: number | null
  onSeekTrack: (trackId: number) => void
}

const TEAM_OPTIONS: Array<{ value: 'A' | 'B' | 'autres'; label: string }> = [
  { value: 'A', label: 'A' },
  { value: 'B', label: 'B' },
  { value: 'autres', label: 'Arbitre' },
]

/**
 * Panneau de revue visuelle par piste (#ID) : filtrage par équipe, centrage
 * instantané de la vidéo sur le joueur, correction d'équipe 1-clic et tagging
 * dossard/prénom avec lien de réclamation WhatsApp sans reconnaissance faciale.
 */
export function PlayerReviewPanel(props: PlayerReviewPanelProps) {
  const [filter, setFilter] = useState<TeamFilterTab>('all')
  const [tags, setTags] = useState<Record<number, TrackTagInfo>>({})
  const [editingTrack, setEditingTrack] = useState<number | null>(null)
  const [draftName, setDraftName] = useState('')
  const [draftShirt, setDraftShirt] = useState('')
  const [savingTag, setSavingTag] = useState(false)
  const [tagStatus, setTagStatus] = useState<string | null>(null)
  const [copiedTrack, setCopiedTrack] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    void fetchTrackIdentities(props.matchId)
      .then((loaded) => {
        if (active) setTags(loaded)
      })
      .catch(() => undefined)
    return () => { active = false }
  }, [props.matchId])

  const { filtered, counts } = useMemo(
    () => groupPlayersByTeam(props.players, props.changes, filter),
    [props.players, props.changes, filter],
  )

  const eventsCountByTrack = useMemo(() => {
    const map = new Map<number, number>()
    for (const ev of props.events) {
      if (ev.track_id !== null) map.set(ev.track_id, (map.get(ev.track_id) ?? 0) + 1)
    }
    return map
  }, [props.events])

  const openEditor = (p: PlayerStats) => {
    const existing = tags[p.track_id]
    setEditingTrack(p.track_id)
    setDraftName(existing?.guestName ?? '')
    setDraftShirt(existing?.shirtNumber ? String(existing.shirtNumber) : '')
    setTagStatus(null)
  }

  const submitTag = async (p: PlayerStats, side: 'A' | 'B') => {
    const cleanName = draftName.trim()
    if (!cleanName) {
      setTagStatus('Indique un prénom ou un surnom.')
      return
    }
    const parsedShirt = draftShirt.trim() ? Number.parseInt(draftShirt.trim(), 10) : null
    if (parsedShirt !== null && (!Number.isFinite(parsedShirt) || parsedShirt < 1 || parsedShirt > 99)) {
      setTagStatus('Numéro de dossard entre 1 et 99.')
      return
    }

    setSavingTag(true)
    setTagStatus(null)
    const { lineupId, error } = await saveTrackTag({
      matchId: props.matchId,
      trackId: p.track_id,
      side,
      guestName: cleanName,
      shirtNumber: parsedShirt,
    })
    setSavingTag(false)

    if (error || !lineupId) {
      setTagStatus(error || 'Enregistrement impossible.')
      return
    }

    setTags((prev) => ({
      ...prev,
      [p.track_id]: {
        trackId: p.track_id,
        side,
        shirtNumber: parsedShirt,
        lineupId,
        guestName: cleanName,
        claimed: prev[p.track_id]?.claimed ?? false,
      },
    }))
    setEditingTrack(null)
    setTagStatus(`#${p.track_id} enregistré comme ${cleanName}.`)
  }

  const copyInviteLink = async (trackId: number, lineupId: string) => {
    if (!props.joinCode) return
    const url = buildTeammateClaimUrl(window.location.origin, props.joinCode, lineupId)
    try {
      await navigator.clipboard.writeText(url)
      setCopiedTrack(trackId)
      window.setTimeout(() => setCopiedTrack((curr) => (curr === trackId ? null : curr)), 2500)
    } catch {
      setTagStatus('Copie refusée par le navigateur.')
    }
  }

  const pendingChangesCount = Object.keys(props.changes).length
  const tabs: Array<{ id: TeamFilterTab; label: string }> = [
    { id: 'all', label: `Toutes (${counts.all})` },
    { id: 'A', label: `${props.teamLabelA} (${counts.A})` },
    { id: 'B', label: `${props.teamLabelB} (${counts.B})` },
    { id: 'autres', label: `Arbitres / Autres (${counts.autres})` },
  ]

  return (
    <div id="teams-review" className="card space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">Équipes & joueurs détectés</h3>
          <p className="text-xs text-ink/55">
            Clique sur <b>Voir</b> pour repérer un joueur dans la vidéo, corrige son équipe ou tague son nom pour l’inviter sur WhatsApp.
          </p>
        </div>
        {props.canWrite && pendingChangesCount > 0 && (
          <button
            type="button"
            disabled={props.savingTeams}
            onClick={props.onSaveTeams}
            className="btn-primary px-3 py-1.5 text-xs"
          >
            {props.savingTeams ? 'Recalcul…' : `Valider ${pendingChangesCount} correction${pendingChangesCount > 1 ? 's' : ''}`}
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrer les joueurs par équipe">
        {tabs.map((tab) => {
          const active = filter === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.id)}
              className={`min-h-[44px] rounded-lg border px-2.5 text-xs font-medium transition ${
                active ? 'border-pitch bg-pitch/20 text-ink' : 'border-line bg-night/50 text-ink/65 hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {props.teamMsg && <p role="status" className="text-xs text-ok">{props.teamMsg}</p>}
      {tagStatus && <p role="status" className="text-xs text-warn">{tagStatus}</p>}

      {filtered.length === 0 ? (
        <p className="text-xs text-ink/50">Aucune piste dans ce filtre.</p>
      ) : (
        <div className="grid max-h-[420px] gap-2.5 overflow-auto pr-0.5 sm:grid-cols-2">
          {filtered.map((p) => {
            const currentTeam = normalizeTrackTeam(props.changes[p.track_id] ?? p.team)
            const tag = tags[p.track_id]
            const isHighlighted = props.activeTrackId === p.track_id
            const evCount = eventsCountByTrack.get(p.track_id) ?? 0
            const waHref =
              tag?.lineupId && tag.guestName && props.joinCode && typeof window !== 'undefined'
                ? buildTeammateWhatsAppUrl({
                    origin: window.location.origin,
                    joinCode: props.joinCode,
                    lineupId: tag.lineupId,
                    playerName: tag.guestName,
                    teamLabel: currentTeam === 'B' ? props.teamLabelB : props.teamLabelA,
                    shirtNumber: tag.shirtNumber,
                  })
                : null

            return (
              <div
                key={p.track_id}
                className={`space-y-2 rounded-xl border p-2.5 transition ${
                  isHighlighted
                    ? 'border-amber-400 bg-amber-400/10'
                    : 'border-line bg-night/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ background: teamColor(currentTeam) }}
                    />
                    <span className="font-mono text-sm font-bold text-ink">#{p.track_id}</span>
                    {p.role === 'goalkeeper' && (
                      <span className="rounded bg-sky-400/20 px-1.5 py-0.5 text-xs font-semibold text-info">
                        Gardien (GB)
                      </span>
                    )}
                    {p.role === 'assistant_referee' && (
                      <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-xs font-semibold text-warn">
                        Arbitre touche (ADT)
                      </span>
                    )}
                    {currentTeam === 'autres' && (p.role === 'referee' || !p.role) && (
                      <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-xs font-semibold text-warn">
                        Arbitre (ARB)
                      </span>
                    )}
                    {currentTeam === 'autres' && p.role === 'unknown' && (
                      <span className="rounded bg-ink/10 px-1.5 py-0.5 text-xs text-ink/70">Rôle à confirmer</span>
                    )}
                    {tag?.guestName && (
                      <span className="truncate text-xs font-semibold text-pitch">
                        {tag.guestName}{tag.shirtNumber ? ` #${tag.shirtNumber}` : ''}
                      </span>
                    )}
                    {p.team_source === 'validated' && <span className="text-xs text-pitch" title="Équipe validée">✓</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => props.onSeekTrack(p.track_id)}
                    className="min-h-[44px] shrink-0 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink hover:border-pitch"
                  >
                    Voir ▶
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink/55">
                  <span className="tabular-nums">
                    Temps {fmtTime(p.seconds * 1000)} · {Math.round(p.team_confidence * 100)} %
                    {evCount > 0 ? ` · ${evCount} action${evCount > 1 ? 's' : ''}` : ''}
                  </span>
                  {tag?.claimed && <span className="text-ok">Compte lié ✓</span>}
                </div>

                {props.canWrite && (
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex gap-1" role="group" aria-label={`Équipe de la piste ${p.track_id}`}>
                      {TEAM_OPTIONS.map((opt) => {
                        const selected = currentTeam === opt.value
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              props.onChangesChange({
                                ...props.changes,
                                [p.track_id]: opt.value,
                              })
                            }
                            className={`min-h-[44px] rounded-md border px-2 text-xs font-semibold transition ${
                              selected
                                ? 'border-pitch bg-pitch/25 text-ink'
                                : 'border-line bg-surface text-ink/60 hover:text-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>

                    {(currentTeam === 'A' || currentTeam === 'B') && (
                      <button
                        type="button"
                        onClick={() => (editingTrack === p.track_id ? setEditingTrack(null) : openEditor(p))}
                        className="min-h-[44px] rounded-md border border-line px-2 text-xs text-ink/80 hover:border-ink/40"
                      >
                        {tag?.guestName ? 'Modifier nom' : '+ Tagger joueur'}
                      </button>
                    )}
                  </div>
                )}

                {props.canWrite && editingTrack === p.track_id && (currentTeam === 'A' || currentTeam === 'B') && (
                  <div className="space-y-1.5 rounded-lg border border-line/80 bg-surface p-2">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        maxLength={60}
                        placeholder="Prénom ou surnom"
                        aria-label={`Nom du joueur piste ${p.track_id}`}
                        className="input min-h-[44px] min-w-0 flex-1 px-2 py-1 text-xs"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                      />
                      <input
                        type="number"
                        min={1}
                        max={99}
                        inputMode="numeric"
                        placeholder="N°"
                        aria-label={`Dossard piste ${p.track_id}`}
                        className="input min-h-[44px] w-16 px-2 py-1 text-center text-xs"
                        value={draftShirt}
                        onChange={(e) => setDraftShirt(e.target.value)}
                      />
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={savingTag}
                        onClick={() => { void submitTag(p, currentTeam) }}
                        className="btn-primary min-h-[44px] flex-1 py-1 text-xs"
                      >
                        {savingTag ? 'Enregistrement…' : 'Enregistrer'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingTrack(null)}
                        className="btn-ghost min-h-[44px] px-2.5 py-1 text-xs"
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                )}

                {waHref && tag?.lineupId && (
                  <div className="flex gap-1.5 pt-0.5">
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-primary min-h-[44px] flex-1 py-1 text-center text-xs"
                    >
                      Inviter {tag.guestName} sur WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => { void copyInviteLink(p.track_id, tag.lineupId!) }}
                      className="btn-ghost min-h-[44px] px-2.5 py-1 text-xs"
                    >
                      {copiedTrack === p.track_id ? 'Copié ✓' : 'Lien'}
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {props.canWrite && (
        <button
          type="button"
          className="btn-primary w-full"
          disabled={props.savingTeams || pendingChangesCount === 0}
          onClick={props.onSaveTeams}
        >
          {props.savingTeams ? 'Recalcul des statistiques…' : 'Enregistrer les corrections d’équipe'}
        </button>
      )}
    </div>
  )
}
