import { useCallback, useEffect, useState } from 'react'
import { Camera, Check, CircleDot, Share2, Trash2, UserPlus, Users } from 'lucide-react'
import {
  PLAYER_POSITIONS,
  checkinSummary,
  convokeMatchPlayer,
  deleteMatchCheckin,
  lineupStatusLabel,
  loadMatchPrep,
  removeLineupPlayer,
  saveMatchCheckin,
  updateLineupSlot,
  type ConvokedLineupRow,
  type LineupStatus,
  type MatchCheckinRow,
} from '../services/checkinService'

interface Props {
  matchId: string
  teamAId?: string
  teamBId?: string
  teamALabel: string
  teamBLabel: string
  teamAColor?: string | null
  teamBColor?: string | null
  joinCode?: string | null
  currentUserId?: string | null
  canWrite: boolean
}

/**
 * Panneau de préparation d'avant-match :
 * 1) Convocations titulaires / remplaçants & lien de partage (composition modifiable avant/après).
 * 2) Check-in visuel pré-match (photo tenue/dossard par le joueur ou le caméraman + photo des ballons),
 *    strictement sans reconnaissance faciale, stockage privé lié au match.
 */
export function MatchPrepCheckinPanel({
  matchId,
  teamAId,
  teamBId,
  teamALabel,
  teamBLabel,
  teamAColor,
  teamBColor,
  joinCode,
  currentUserId,
  canWrite,
}: Props) {
  const [tab, setTab] = useState<'convocations' | 'checkin'>('convocations')
  const [lineups, setLineups] = useState<ConvokedLineupRow[]>([])
  const [checkins, setCheckins] = useState<MatchCheckinRow[]>([])
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)

  // Formulaire convocation rapide
  const [playerName, setPlayerName] = useState('')
  const [playerSide, setPlayerSide] = useState<'A' | 'B'>('A')
  const [playerNum, setPlayerNum] = useState('')
  const [playerStatus, setPlayerStatus] = useState<LineupStatus>('starter')
  const [playerRole, setPlayerRole] = useState('')
  const [busyConvoke, setBusyConvoke] = useState(false)

  // Formulaire check-in tenue / ballon
  const [kitSide, setKitSide] = useState<'A' | 'B'>('A')
  const [kitLabel, setKitLabel] = useState('')
  const [kitNum, setKitNum] = useState('')
  const [kitColor, setKitColor] = useState(teamAColor || '#16a34a')
  const [kitLineupId, setKitLineupId] = useState<string | null>(null)
  const [ballLabel, setBallLabel] = useState('Ballon principal du match')
  const [busyUpload, setBusyUpload] = useState(false)

  const reload = useCallback(async () => {
    setLoading(true)
    const res = await loadMatchPrep(matchId, teamAId, teamBId)
    setLineups(res.lineups)
    setCheckins(res.checkins)
    setLoading(false)
  }, [matchId, teamAId, teamBId])

  useEffect(() => {
    void reload()
  }, [reload])

  const summary = checkinSummary(checkins)
  const matchShareUrl = joinCode
    ? `${window.location.origin}/rejoindre?code=${encodeURIComponent(joinCode)}`
    : `${window.location.origin}/match/${matchId}`
  const waShare = `https://wa.me/?text=${encodeURIComponent(
    `Tu es convoqué pour le match ${teamALabel} – ${teamBLabel} sur SUNU MATCH ! Ouvre ce lien pour rejoindre et faire ton check-in tenue avant le coup d’envoi : ${matchShareUrl}`,
  )}`

  async function onConvoke(e: React.FormEvent) {
    e.preventDefault()
    if (!playerName.trim() || busyConvoke) return
    const num = playerNum.trim() ? Number(playerNum) : null
    if (num !== null && (!Number.isInteger(num) || num < 1 || num > 99)) {
      setMsg({ ok: false, text: 'Numéro de maillot invalide (1 à 99).' })
      return
    }
    setBusyConvoke(true)
    setMsg(null)
    const { error } = await convokeMatchPlayer({
      matchId,
      side: playerSide,
      name: playerName,
      shirtNumber: num,
      status: playerStatus,
      role: playerRole || null,
    })
    setBusyConvoke(false)
    if (error) setMsg({ ok: false, text: error })
    else {
      setPlayerName('')
      setPlayerNum('')
      setPlayerRole('')
      setMsg({ ok: true, text: 'Joueur ajouté à la convocation.' })
      await reload()
    }
  }

  async function onToggleStarter(row: ConvokedLineupRow) {
    const next: LineupStatus = row.lineup_status === 'sub' ? 'starter' : 'sub'
    const { error } = await updateLineupSlot(row.id, { lineup_status: next })
    if (error) setMsg({ ok: false, text: error })
    else await reload()
  }

  async function onSwapSide(row: ConvokedLineupRow) {
    const nextTeamId = row.side === 'A' ? teamBId : teamAId
    if (!nextTeamId) return
    const { error } = await updateLineupSlot(row.id, { match_team_id: nextTeamId })
    if (error) setMsg({ ok: false, text: error })
    else await reload()
  }

  async function onKitPhotoPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !currentUserId) return
    const label = kitLabel.trim() || `Joueur ${kitSide}${kitNum ? ` #${kitNum}` : ''}`
    const num = kitNum.trim() ? Number(kitNum) : null
    setBusyUpload(true)
    setMsg(null)
    const { error } = await saveMatchCheckin({
      matchId,
      kind: 'player_kit',
      side: kitSide,
      label,
      shirtNumber: num && num >= 1 && num <= 99 ? num : null,
      jerseyColor: kitColor,
      lineupId: kitLineupId,
      profileId: canWrite ? null : currentUserId,
      capturedBy: currentUserId,
      file,
    })
    setBusyUpload(false)
    if (error) setMsg({ ok: false, text: error })
    else {
      setKitLabel('')
      setKitNum('')
      setKitLineupId(null)
      setMsg({ ok: true, text: 'Check-in tenue enregistré (stockage privé du match).' })
      await reload()
    }
  }

  async function onBallPhotoPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !currentUserId) return
    setBusyUpload(true)
    setMsg(null)
    const { error } = await saveMatchCheckin({
      matchId,
      kind: 'ball',
      label: ballLabel.trim() || 'Ballon du match',
      capturedBy: currentUserId,
      file,
    })
    setBusyUpload(false)
    if (error) setMsg({ ok: false, text: error })
    else {
      setBallLabel('Ballon de réserve')
      setMsg({ ok: true, text: 'Photo du ballon enregistrée pour le suivi IA.' })
      await reload()
    }
  }

  const kitCheckins = checkins.filter((c) => c.kind === 'player_kit')
  const ballCheckins = checkins.filter((c) => c.kind === 'ball')

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-ink">Préparation : Convocations & Check-in visuel</h2>
          <p className="text-xs text-ink/60">
            {lineups.length} convoqué(s) · Check-in tenues : {summary.playersA} {teamALabel} / {summary.playersB} {teamBLabel} · {summary.balls} ballon(s)
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className="btn-ghost px-2.5 py-1.5 text-xs"
            onClick={() => {
              void navigator.clipboard?.writeText(matchShareUrl)
              setCopiedLink(true)
              window.setTimeout(() => setCopiedLink(false), 2000)
            }}
          >
            {copiedLink ? <><Check className="h-3.5 w-3.5" aria-hidden /> Lien copié</> : <><Share2 className="h-3.5 w-3.5" aria-hidden /> Lien d’invitation</>}
          </button>
          <a href={waShare} target="_blank" rel="noreferrer" className="btn-ghost px-2.5 py-1.5 text-xs">
            Convoquer WhatsApp
          </a>
        </div>
      </div>

      <div role="tablist" aria-label="Préparation du match" className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-night p-1 text-xs">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'convocations'}
          onClick={() => setTab('convocations')}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg font-semibold ${tab === 'convocations' ? 'bg-pitch text-white' : 'text-ink/70'}`}
        >
          <Users className="h-4 w-4" aria-hidden /> Convocations ({lineups.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'checkin'}
          onClick={() => setTab('checkin')}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg font-semibold ${tab === 'checkin' ? 'bg-pitch text-white' : 'text-ink/70'}`}
        >
          <Camera className="h-4 w-4" aria-hidden /> Check-in Tenues & Ballons ({checkins.length})
        </button>
      </div>

      {msg && (
        <p role="status" className={`rounded-xl border px-3 py-2 text-xs ${msg.ok ? 'border-emerald-500/40 bg-emerald-500/10 text-ok' : 'border-red-500/40 bg-red-500/10 text-bad'}`}>
          {msg.text}
        </p>
      )}

      {loading ? (
        <p className="text-xs text-ink/55">Chargement de la préparation…</p>
      ) : tab === 'convocations' ? (
        <div className="space-y-3">
          {canWrite && (
            <form onSubmit={(e) => void onConvoke(e)} className="grid gap-2 rounded-xl border border-line/70 bg-night/50 p-3 sm:grid-cols-2">
              <label className="label">Nom / prénom du joueur
                <input className="input mt-1 text-sm" required placeholder="Ex. Moussa Diop" value={playerName} onChange={(e) => setPlayerName(e.target.value)} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="label">Équipe
                  <select className="input mt-1 text-sm" value={playerSide} onChange={(e) => setPlayerSide(e.target.value as 'A' | 'B')}>
                    <option value="A">{teamALabel}</option>
                    <option value="B">{teamBLabel}</option>
                  </select>
                </label>
                <label className="label">Statut
                  <select className="input mt-1 text-sm" value={playerStatus} onChange={(e) => setPlayerStatus(e.target.value as LineupStatus)}>
                    <option value="starter">Titulaire</option>
                    <option value="sub">Remplaçant</option>
                    <option value="invited">Invité</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-[1fr_6rem] gap-2">
                <label className="label">Poste (optionnel)
                  <select className="input mt-1 text-sm" value={playerRole} onChange={(e) => setPlayerRole(e.target.value)}>
                    <option value="">Poste</option>
                    {PLAYER_POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <label className="label">N°
                  <input className="input mt-1 text-sm" type="number" min={1} max={99} placeholder="10" value={playerNum} onChange={(e) => setPlayerNum(e.target.value)} />
                </label>
              </div>
              <div className="flex items-end">
                <button type="submit" disabled={busyConvoke} className="btn-primary min-h-[44px] w-full text-xs">
                  <UserPlus className="h-4 w-4" aria-hidden /> {busyConvoke ? 'Ajout…' : 'Convoquer'}
                </button>
              </div>
            </form>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {(['A', 'B'] as const).map((side) => {
              const sideLabel = side === 'A' ? teamALabel : teamBLabel
              const sideRows = lineups.filter((l) => l.side === side)
              return (
                <div key={side} className="space-y-2 rounded-xl border border-line/60 bg-night/40 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink/70">
                    {sideLabel} ({sideRows.length})
                  </p>
                  {sideRows.length === 0 ? (
                    <p className="text-xs text-ink/50">Aucun joueur convoqué pour l’instant.</p>
                  ) : (
                    <ul className="space-y-1.5 text-xs">
                      {sideRows.map((row) => (
                        <li key={row.id} className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-line/50 px-2.5 py-1.5">
                          <div>
                            <span className="font-semibold text-ink">
                              {row.shirt_number ? `#${row.shirt_number} ` : ''}{row.guest_name || 'Joueur'}
                            </span>
                            <span className="ml-1.5 rounded-full bg-ink/10 px-1.5 py-0.5 text-[11px] text-ink/75">
                              {lineupStatusLabel(row.lineup_status)}
                            </span>
                            {row.role && <span className="ml-1 text-ink/55">· {row.role}</span>}
                          </div>
                          <div className="flex items-center gap-1">
                            {currentUserId && (
                              <button
                                type="button"
                                className="btn-ghost px-2 py-1 text-[11px]"
                                onClick={() => {
                                  setKitSide(side)
                                  setKitLabel(row.guest_name || `Joueur #${row.shirt_number ?? ''}`)
                                  setKitNum(row.shirt_number ? String(row.shirt_number) : '')
                                  setKitColor((side === 'A' ? teamAColor : teamBColor) || '#16a34a')
                                  setKitLineupId(row.id)
                                  setTab('checkin')
                                }}
                              >
                                📸 Tenue
                              </button>
                            )}
                            {canWrite && (
                              <>
                                <button type="button" className="btn-ghost px-1.5 py-1 text-[11px]" onClick={() => void onToggleStarter(row)}>
                                  {row.lineup_status === 'sub' ? 'Tit.' : 'Remp.'}
                                </button>
                                <button type="button" className="btn-ghost px-1.5 py-1 text-[11px]" onClick={() => void onSwapSide(row)}>
                                  → {side === 'A' ? 'B' : 'A'}
                                </button>
                                <button type="button" aria-label="Retirer" className="btn-ghost px-1.5 py-1 text-alert" onClick={() => void removeLineupPlayer(row.id).then(() => reload())}>
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="rounded-xl border border-pitch/35 bg-pitch/10 px-3 py-2 text-xs text-ink/85">
            <b>Check-in visuel sans reconnaissance faciale</b> : chaque joueur (ou le caméraman avant le coup d’envoi) prend en photo la <b>tenue complète</b> (maillot, short, chaussettes, chaussures, dossard) ainsi que le ou les <b>ballons</b> du match. Les photos restent privées dans ce match.
          </p>

          {currentUserId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-line/70 bg-night/50 p-3">
                <p className="text-xs font-semibold text-ink">1. Photo tenue joueur (soi-même ou caméraman)</p>
                <div className="grid grid-cols-[1fr_5rem] gap-2">
                  <input className="input text-xs" placeholder="Prénom / Nom (ex. Moussa)" value={kitLabel} onChange={(e) => setKitLabel(e.target.value)} />
                  <input className="input text-xs" type="number" min={1} max={99} placeholder="N°" value={kitNum} onChange={(e) => setKitNum(e.target.value)} />
                </div>
                <div className="flex items-center gap-2">
                  <select className="input flex-1 text-xs" value={kitSide} onChange={(e) => setKitSide(e.target.value as 'A' | 'B')}>
                    <option value="A">{teamALabel}</option>
                    <option value="B">{teamBLabel}</option>
                  </select>
                  <input aria-label="Couleur du maillot" type="color" className="h-10 w-12 rounded-lg bg-night" value={kitColor} onChange={(e) => setKitColor(e.target.value)} />
                </div>
                <label className="btn-primary flex min-h-[44px] cursor-pointer items-center justify-center gap-2 text-xs">
                  <Camera className="h-4 w-4" aria-hidden />
                  {busyUpload ? 'Enregistrement…' : 'Prendre / choisir photo tenue'}
                  <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busyUpload} onChange={(e) => void onKitPhotoPick(e)} />
                </label>
              </div>

              <div className="space-y-2 rounded-xl border border-line/70 bg-night/50 p-3">
                <p className="text-xs font-semibold text-ink">2. Photo du ou des ballons du match</p>
                <input className="input text-xs" placeholder="Ex. Ballon blanc/noir principal" value={ballLabel} onChange={(e) => setBallLabel(e.target.value)} />
                <p className="text-[11px] text-ink/60">
                  Photographier chaque ballon utilisé aide à distinguer le vrai ballon du match de ceux des terrains voisins.
                </p>
                <label className="btn-ghost flex min-h-[44px] cursor-pointer items-center justify-center gap-2 border-pitch/40 text-xs">
                  <CircleDot className="h-4 w-4 text-pitch" aria-hidden />
                  {busyUpload ? 'Enregistrement…' : 'Photographier un ballon'}
                  <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busyUpload} onChange={(e) => void onBallPhotoPick(e)} />
                </label>
              </div>
            </div>
          )}

          {ballCheckins.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/60">Ballons photographiés ({ballCheckins.length})</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ballCheckins.map((b) => (
                  <div key={b.id} className="overflow-hidden rounded-xl border border-line bg-night/60">
                    {b.photo_url && <img src={b.photo_url} alt={b.label} className="aspect-video w-full object-cover" />}
                    <div className="flex items-center justify-between gap-1 p-2 text-xs">
                      <span className="truncate font-medium">{b.label}</span>
                      {(canWrite || b.captured_by === currentUserId) && (
                        <button type="button" aria-label="Supprimer" className="text-alert" onClick={() => void deleteMatchCheckin(b.id, b.photo_path).then(() => reload())}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {kitCheckins.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink/60">Tenues joueurs enregistrées ({kitCheckins.length})</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {kitCheckins.map((k) => (
                  <div key={k.id} className="overflow-hidden rounded-xl border border-line bg-night/60">
                    {k.photo_url && <img src={k.photo_url} alt={k.label} className="aspect-square w-full object-cover" />}
                    <div className="flex items-center justify-between gap-1 p-2 text-xs">
                      <span className="truncate">
                        {k.jersey_color && <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full" style={{ background: k.jersey_color }} />}
                        {k.shirt_number ? `#${k.shirt_number} ` : ''}{k.label}
                      </span>
                      {(canWrite || k.captured_by === currentUserId || k.profile_id === currentUserId) && (
                        <button type="button" aria-label="Supprimer" className="text-alert" onClick={() => void deleteMatchCheckin(k.id, k.photo_path).then(() => reload())}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
