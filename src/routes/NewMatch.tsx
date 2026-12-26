import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { VenueSelect, type MatchMap, type SelectedPitchMeta } from '../components/VenueSelect'
import { draftError, newDraft, readDraft, saveDraft, syncDraft, type DraftPlayer, type FieldDraft, type DraftTeam } from '../lib/fieldDraft'
import { FORMAT_PRESETS, MARKINGS, SURFACES } from '../lib/formats'
import { useApp } from '../store'
import { loadMatchPresets, normalizeHexColor, type MatchPresetsBundle } from '../services/clubScoutService'
import { createExternalOpponent } from '../services/groupTeamService'
import { defaultCheckinFromKickoff, loadTeamRosterForMatch, type TeamRosterMember } from '../services/matchScheduleService'

const stages = ['Équipes & Horaires', 'Terrain & Format', 'Captation'] as const

const HARDWARE_PRESETS: {
  id: string
  label: string
  detail: string
  source: FieldDraft['source']
  position: FieldDraft['position']
  camera: FieldDraft['camera']
  phones: 1 | 2 | 3
}[] = [
  { id: 'duo', label: '2 Téléphones (SUNU Sync)', detail: 'Appairage avant départ · grand angle / recul 8–10 m', source: 'panoramic', position: 'sideline_center', camera: 'multi_cam', phones: 2 },
  { id: 'trio', label: '3 Téléphones (SUNU Sync · 180°)', detail: 'Couverture ~100 % même à 2 m (idéal objectif 1×)', source: 'panoramic', position: 'sideline_center', camera: 'multi_cam', phones: 3 },
  { id: 'phone', label: '1 Téléphone', detail: 'Caméra directe ou fichier (R2 5 Go)', source: 'phone_upload', position: 'elevated', camera: 'fixed_wide', phones: 1 },
  { id: 'drone', label: 'Caméra tactique / Drone / Fichier', detail: 'Caméra 180°, action cam, drone ou fichier exporté', source: 'drone', position: 'elevated', camera: 'fixed_wide', phones: 1 },
]

/** Guide la création terrain et garde le brouillon sur l’appareil à chaque étape. */
export default function NewMatch() {
  const owner = useApp((s) => s.session?.user.id ?? s.offlineOwnerId)
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [draft, setDraft] = useState(() => {
    const id = params.get('brouillon')
    return (id && readDraft(id, owner ?? '')) || newDraft(owner ?? '')
  })
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [presets, setPresets] = useState<MatchPresetsBundle>({ orgs: [], teams: [], competitions: [], external_opponents: [] })
  const [quickOppName, setQuickOppName] = useState('')
  const [quickOppBusy, setQuickOppBusy] = useState(false)
  const [rosterMembers, setRosterMembers] = useState<TeamRosterMember[]>([])
  const [guestNameA, setGuestNameA] = useState('')
  const [guestNumA, setGuestNumA] = useState('')
  const [guestNameB, setGuestNameB] = useState('')
  const [guestNumB, setGuestNumB] = useState('')
  const step = draft.step
  const patch = (values: Partial<FieldDraft>) => setDraft((d) => ({ ...d, ...values }))
  const changeMap = useCallback((map: MatchMap) => setDraft((d) => ({ ...d, map })), [])
  const applyPitchMeta = useCallback((meta: SelectedPitchMeta) => {
    setDraft((d) => ({ ...d, length: meta.length_m, width: meta.width_m, marking: meta.marking }))
  }, [])
  const online = navigator.onLine

  useEffect(() => {
    if (!online) return
    let active = true
    void loadMatchPresets().then((res) => {
      if (active) setPresets(res)
    })
    return () => { active = false }
  }, [online])

  useEffect(() => {
    if (!online || !draft.homeTeamId) {
      setRosterMembers([])
      return
    }
    let active = true
    void loadTeamRosterForMatch(draft.homeTeamId).then((rows) => {
      if (active) setRosterMembers(rows)
    })
    return () => { active = false }
  }, [online, draft.homeTeamId])

  useEffect(() => {
    if (owner && !draft.ownerId) {
      setDraft((d) => (d.ownerId ? d : { ...d, ownerId: owner }))
    }
  }, [owner, draft.ownerId])

  useEffect(() => {
    if (!draft.ownerId || draft.saved) return
    try { saveDraft(draft) } catch { setMessage('Brouillon non enregistré. Vérifie le stockage du navigateur.') }
  }, [draft])

  useEffect(() => {
    if (params.get('brouillon') === draft.id) return
    const nextParams = new URLSearchParams(params)
    nextParams.set('brouillon', draft.id)
    setParams(nextParams, { replace: true })
  }, [draft.id, params, setParams])

  function assignMemberToSide(member: TeamRosterMember, sideIndex: 0 | 1, status: 'starter' | 'sub') {
    setDraft((d) => {
      const nextTeams = d.teams.map((t, idx) => {
        const cleaned = (t.players ?? []).filter((p) => p.profileId !== member.profile_id)
        if (idx !== sideIndex) return { ...t, players: cleaned }
        const added: DraftPlayer = {
          id: `m-${member.profile_id}`,
          profileId: member.profile_id,
          name: member.display_name,
          shirtNumber: member.shirt_number,
          position: member.position,
          status,
        }
        return { ...t, players: [...cleaned, added] }
      }) as FieldDraft['teams']
      return { ...d, teams: nextTeams }
    })
  }

  function removeDraftPlayer(sideIndex: 0 | 1, playerId: string) {
    setDraft((d) => {
      const nextTeams = d.teams.map((t, idx) =>
        idx === sideIndex ? { ...t, players: (t.players ?? []).filter((p) => p.id !== playerId) } : t,
      ) as FieldDraft['teams']
      return { ...d, teams: nextTeams }
    })
  }

  function toggleDraftPlayerStatus(sideIndex: 0 | 1, playerId: string) {
    setDraft((d) => {
      const nextTeams = d.teams.map((t, idx) =>
        idx === sideIndex
          ? {
              ...t,
              players: (t.players ?? []).map((p) =>
                p.id === playerId ? { ...p, status: p.status === 'sub' ? 'starter' : 'sub' } : p,
              ),
            }
          : t,
      ) as FieldDraft['teams']
      return { ...d, teams: nextTeams }
    })
  }

  function addGuestPlayer(sideIndex: 0 | 1) {
    const rawName = (sideIndex === 0 ? guestNameA : guestNameB).trim()
    const rawNum = (sideIndex === 0 ? guestNumA : guestNumB).trim()
    if (!rawName) return
    const num = rawNum ? Number(rawNum) : null
    const player: DraftPlayer = {
      id: `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      profileId: null,
      name: rawName,
      shirtNumber: num && Number.isInteger(num) && num >= 1 && num <= 99 ? num : null,
      status: 'starter',
    }
    setDraft((d) => {
      const nextTeams = d.teams.map((t, idx) =>
        idx === sideIndex ? { ...t, players: [...(t.players ?? []), player] } : t,
      ) as FieldDraft['teams']
      return { ...d, teams: nextTeams }
    })
    if (sideIndex === 0) { setGuestNameA(''); setGuestNumA('') }
    else { setGuestNameB(''); setGuestNumB('') }
  }

  function updateTeam(index: number, values: Partial<DraftTeam>) {
    setDraft((d) => {
      const teams = [...d.teams] as FieldDraft['teams']
      teams[index] = { ...teams[index], ...values }
      return { ...d, teams }
    })
  }

  async function create(destination: 'hub' | 'camera' = 'hub') {
    const error = draftError(draft)
    if (error) { setMessage(error); return }
    setBusy(true)
    const ready = { ...draft, ownerId: draft.ownerId || owner || '', saved: true }
    try {
      saveDraft(ready)
    } catch {
      setMessage('Le stockage local est indisponible. Libère de l’espace pour sauvegarder ce match.')
      setBusy(false)
      return
    }
    if (online) {
      try {
        await syncDraft(ready)
      } catch (err) {
        setMessage((err as { message?: string }).message || 'Synchronisation du match impossible. Vérifie ta connexion et réessaie.')
        setBusy(false)
        return
      }
    }
    const demoParam = params.get('demo')
    const query = new URLSearchParams()
    if (demoParam === '5m' || demoParam === '60s') query.set('demo', '5m')
    const wantedPhones = ready.phones ?? (ready.camera === 'multi_cam' || ready.source === 'panoramic' ? 2 : 1)
    if (wantedPhones > 1) query.set('phones', String(wantedPhones))
    const suffix = query.toString() ? `?${query.toString()}` : ''
    if (!online || destination === 'camera' || demoParam === '5m' || demoParam === '60s') {
      nav(`/match/${ready.id}/filmer${suffix}`)
    } else {
      // Ne démarre jamais la captation automatiquement : ouvre d’abord la fiche de préparation.
      nav(`/match/${ready.id}`)
    }
  }
  const demoMode = params.get('demo') === '5m' || params.get('demo') === '60s'

  return (
    <div className="space-y-5">
      <PageHeader
        backTo="/"
        backLabel="Matchs"
        title="Nouveau match"
        subtitle={online ? 'Configuration rapide adaptée à ton matériel · sauvegarde Cloudflare R2 jusqu’à 5 Go.' : 'Hors ligne · le match est sauvegardé sur cet appareil.'}
        crumbs={[{ label: 'Matchs', to: '/' }, { label: 'Nouveau match' }]}
        actions={
          <Link to="/" className="btn-ghost px-3 py-1.5 text-xs">
            Garder en brouillon
          </Link>
        }
      />
      {demoMode && (
        <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-ok">
          Mode démo rapide actif (extrait jusqu’à 5 min · Cloudflare R2 5 Go + analyse IA automatique).
        </p>
      )}
      <nav aria-label="Étapes de création" className="grid grid-cols-3 gap-2">
        {stages.map((name, i) => <button type="button" key={name} aria-current={i === step ? 'step' : undefined}
          onClick={() => { patch({step: i}); setMessage('') }}
          className={`rounded-xl border px-2 py-2.5 text-xs sm:text-sm transition ${i === step ? 'border-pitch bg-pitch/25 font-bold text-ink' : 'border-line text-ink/70 hover:border-ink/30'}`}>{i + 1}. {name}</button>)}
      </nav>

      {step === 0 && <div className="space-y-4">
        <section className="card space-y-4" aria-labelledby="teams-title">
          <h2 className="font-semibold" id="teams-title">Équipes et composition</h2>
          {(presets.orgs.length > 0 || presets.teams.length > 0 || presets.competitions.length > 0) && (
            <div className="grid gap-2 rounded-xl border border-pitch/30 bg-night/70 p-3 sm:grid-cols-2">
              {presets.orgs.length > 0 && (
                <label className="label">
                  Club / Organisation organisatrice
                  <select
                    className="input mt-1"
                    value={draft.ownerOrgId ?? ''}
                    onChange={(e) => {
                      const orgId = e.target.value || null
                      const org = presets.orgs.find((o) => o.id === orgId)
                      setDraft((d) => {
                        const teams = [...d.teams] as FieldDraft['teams']
                        if (org) {
                          teams[0] = { ...teams[0], color: normalizeHexColor(org.primary_color, teams[0].color) }
                        }
                        return {
                          ...d,
                          ownerOrgId: orgId,
                          teams,
                          map: org?.home_venue_id && !d.map.venue_id
                            ? { venue_id: org.home_venue_id, venue_pitch_id: org.home_pitch_id ?? null, camera_spot_id: null }
                            : d.map,
                        }
                      })
                    }}
                  >
                    <option value="">Match personnel (sans club)</option>
                    {presets.orgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}{o.city ? ` (${o.city})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {presets.competitions.length > 0 && (
                <label className="label">
                  Compétition / Tournoi (facultatif)
                  <select
                    className="input mt-1"
                    value={draft.competitionId ?? ''}
                    onChange={(e) => patch({ competitionId: e.target.value || null })}
                  >
                    <option value="">Hors compétition (amical)</option>
                    {presets.competitions.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </label>
              )}
              {presets.teams.length > 0 && (
                <>
                  <div className="col-span-full flex flex-wrap gap-2">
                    {([
                      ['group', 'Match de groupe (équipes composées pour ce match)'],
                      ['fixed', 'Match d’équipe fixe (vs adversaire)'],
                    ] as const).map(([modeId, label]) => {
                      const active = (draft.matchMode ?? 'group') === modeId
                      return (
                        <button
                          key={modeId}
                          type="button"
                          onClick={() => patch({ matchMode: modeId, awayExternalOpponentId: modeId === 'group' ? null : draft.awayExternalOpponentId })}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${active ? 'border-pitch bg-pitch/20 text-ink' : 'border-line text-ink/65'}`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                  <label className="label">
                    {(draft.matchMode ?? 'group') === 'group' ? 'Groupe organisateur' : 'Mon équipe (Domicile · Équipe A)'}
                    <select
                      className="input mt-1"
                      value={draft.homeTeamId ?? ''}
                      onChange={(e) => {
                        const tid = e.target.value || null
                        const t = presets.teams.find((x) => x.id === tid)
                        setDraft((d) => {
                          const teams = [...d.teams] as FieldDraft['teams']
                          const nextMode = t?.kind === 'adhoc' ? 'group' : t?.kind === 'fixed' ? 'fixed' : (d.matchMode ?? 'group')
                          if (t) {
                            if (nextMode === 'group') {
                              teams[0] = { ...teams[0], label: `${t.name} A`, color: normalizeHexColor(t.colors?.primary, teams[0].color) }
                              teams[1] = { ...teams[1], label: `${t.name} B` }
                            } else {
                              teams[0] = { ...teams[0], label: t.name, color: normalizeHexColor(t.colors?.primary, teams[0].color) }
                            }
                          }
                          return {
                            ...d,
                            matchMode: nextMode,
                            homeTeamId: tid,
                            awayTeamId: nextMode === 'group' ? null : d.awayTeamId,
                            awayExternalOpponentId: nextMode === 'group' ? null : d.awayExternalOpponentId,
                            ownerOrgId: d.ownerOrgId ?? t?.org_id ?? null,
                            teams,
                          }
                        })
                      }}
                    >
                      <option value="">Saisie libre</option>
                      {presets.teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.kind === 'adhoc' ? 'Groupe' : 'Équipe fixe'})
                        </option>
                      ))}
                    </select>
                  </label>
                  {(draft.matchMode ?? 'group') === 'fixed' && (
                    <label className="label">
                      Adversaire (Équipe B · inscrit ou externe)
                      <select
                        className="input mt-1"
                        value={draft.awayExternalOpponentId ? `ext:${draft.awayExternalOpponentId}` : draft.awayTeamId ? `team:${draft.awayTeamId}` : ''}
                        onChange={(e) => {
                          const v = e.target.value
                          if (v.startsWith('ext:')) {
                            const oid = v.slice(4)
                            const opp = presets.external_opponents.find((x) => x.id === oid)
                            setDraft((d) => {
                              const teams = [...d.teams] as FieldDraft['teams']
                              if (opp) {
                                teams[1] = { ...teams[1], label: opp.name, color: normalizeHexColor(opp.primary_color, teams[1].color) }
                              }
                              return { ...d, awayTeamId: opp?.linked_team_id ?? null, awayExternalOpponentId: oid, teams }
                            })
                          } else if (v.startsWith('team:')) {
                            const tid = v.slice(5)
                            const t = presets.teams.find((x) => x.id === tid)
                            setDraft((d) => {
                              const teams = [...d.teams] as FieldDraft['teams']
                              if (t) {
                                teams[1] = { ...teams[1], label: t.name, color: normalizeHexColor(t.colors?.primary, teams[1].color) }
                              }
                              return { ...d, awayTeamId: tid, awayExternalOpponentId: null, teams }
                            })
                          } else {
                            setDraft((d) => ({ ...d, awayTeamId: null, awayExternalOpponentId: null }))
                          }
                        }}
                      >
                        <option value="">Saisie libre</option>
                        {presets.external_opponents
                          .filter((eo) => !draft.homeTeamId || eo.owner_team_id === draft.homeTeamId)
                          .map((eo) => (
                            <option key={eo.id} value={`ext:${eo.id}`}>
                              {eo.name} (Adversaire externe)
                            </option>
                          ))}
                        {presets.teams
                          .filter((t) => t.id !== draft.homeTeamId)
                          .map((t) => (
                            <option key={t.id} value={`team:${t.id}`}>
                              {t.name} (Sur SUNU MATCH)
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  {(draft.matchMode ?? 'group') === 'fixed' && draft.homeTeamId && owner && (
                    <div className="col-span-full flex flex-wrap items-center gap-2 pt-1">
                      <input
                        className="input min-w-0 flex-1 text-xs"
                        placeholder="Nommer et sauvegarder un nouvel adversaire externe…"
                        value={quickOppName}
                        onChange={(e) => setQuickOppName(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-ghost px-3 py-2 text-xs"
                        disabled={quickOppBusy || quickOppName.trim().length < 2}
                        onClick={() => void (async () => {
                          setQuickOppBusy(true)
                          const res = await createExternalOpponent({
                            ownerTeamId: draft.homeTeamId!,
                            name: quickOppName,
                            primaryColor: draft.teams[1].color,
                            createdBy: owner,
                          })
                          setQuickOppBusy(false)
                          if (res.opponent) {
                            const created = res.opponent
                            setPresets((p) => ({ ...p, external_opponents: [...p.external_opponents, created] }))
                            setDraft((d) => {
                              const teams = [...d.teams] as FieldDraft['teams']
                              teams[1] = { ...teams[1], label: created.name, color: created.primary_color }
                              return { ...d, awayTeamId: null, awayExternalOpponentId: created.id, teams }
                            })
                            setQuickOppName('')
                          } else if (res.error) {
                            setMessage(res.error)
                          }
                        })()}
                      >
                        {quickOppBusy ? 'Ajout…' : '+ Répertorier adversaire'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          {/* Sélecteur interactif des membres du groupe / équipe (comptes existants) */}
          {rosterMembers.length > 0 && (
            <div className="space-y-2 rounded-xl border border-pitch/35 bg-night/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink">
                  Membres avec compte ({rosterMembers.length}) — clique pour répartir A / B / Remplaçant
                </p>
                <span className="text-[11px] text-ink/55">Modifiable jusqu’au début de l’enregistrement</span>
              </div>
              <ul className="space-y-1.5">
                {rosterMembers.map((m) => {
                  const inA = (draft.teams[0].players ?? []).find((p) => p.profileId === m.profile_id)
                  const inB = (draft.teams[1].players ?? []).find((p) => p.profileId === m.profile_id)
                  return (
                    <li key={m.profile_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/60 bg-card/60 px-2.5 py-1.5 text-xs">
                      <span className="font-medium text-ink">
                        {m.shirt_number ? `#${m.shirt_number} ` : ''}{m.display_name}
                        {m.position && <span className="ml-1.5 text-ink/55">· {m.position}</span>}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => assignMemberToSide(m, 0, 'starter')}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${inA?.status === 'starter' ? 'border-pitch bg-pitch text-white' : 'border-line text-ink/75'}`}
                        >
                          Tit. A
                        </button>
                        <button
                          type="button"
                          onClick={() => assignMemberToSide(m, 0, 'sub')}
                          className={`rounded-lg border px-2 py-1 text-[11px] ${inA?.status === 'sub' ? 'border-pitch bg-pitch/25 text-ink font-semibold' : 'border-line text-ink/65'}`}
                        >
                          Remp. A
                        </button>
                        <button
                          type="button"
                          onClick={() => assignMemberToSide(m, 1, 'starter')}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${inB?.status === 'starter' ? 'border-sky-400 bg-sky-500 text-white' : 'border-line text-ink/75'}`}
                        >
                          Tit. B
                        </button>
                        <button
                          type="button"
                          onClick={() => assignMemberToSide(m, 1, 'sub')}
                          className={`rounded-lg border px-2 py-1 text-[11px] ${inB?.status === 'sub' ? 'border-sky-400 bg-sky-500/25 text-ink font-semibold' : 'border-line text-ink/65'}`}
                        >
                          Remp. B
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {draft.teams.map((team, i) => {
            const side = i === 0 ? 'A' : 'B'
            const sideIdx = i as 0 | 1
            const selectedPlayers = team.players ?? []
            const gName = sideIdx === 0 ? guestNameA : guestNameB
            const gNum = sideIdx === 0 ? guestNumA : guestNumB
            return <fieldset key={side} className="min-w-0 space-y-2 rounded-xl border border-line/70 bg-night/40 p-3">
              <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-ink/70">Équipe {side}</legend>
              <div className="flex items-center gap-2">
                <input aria-label={`Nom équipe ${side}`} className="input min-w-0 flex-1" value={team.label}
                  maxLength={60} onChange={(e) => updateTeam(i, {label: e.target.value})} />
                <input aria-label={`Couleur du maillot ${side}`} type="color" className="h-12 w-14 rounded-lg bg-night"
                  value={team.color} onChange={(e) => updateTeam(i, {color: e.target.value})} />
              </div>
              {selectedPlayers.length > 0 && (
                <ul className="flex flex-wrap gap-1.5 pt-1">
                  {selectedPlayers.map((p) => (
                    <li key={p.id} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-xs">
                      <span className="font-medium text-ink">
                        {p.shirtNumber ? `#${p.shirtNumber} ` : ''}{p.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleDraftPlayerStatus(sideIdx, p.id)}
                        className="rounded bg-ink/10 px-1.5 py-0.5 text-[10px] font-semibold text-ink/75"
                      >
                        {p.status === 'sub' ? 'Remp.' : 'Tit.'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Retirer ${p.name}`}
                        onClick={() => removeDraftPlayer(sideIdx, p.id)}
                        className="text-alert hover:underline"
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <input
                  className="input min-w-0 flex-1 text-xs"
                  placeholder={`Ajouter un joueur invité (Équipe ${side})…`}
                  value={gName}
                  onChange={(e) => sideIdx === 0 ? setGuestNameA(e.target.value) : setGuestNameB(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addGuestPlayer(sideIdx) } }}
                />
                <input
                  className="input w-16 text-xs"
                  type="number"
                  min={1}
                  max={99}
                  placeholder="N°"
                  value={gNum}
                  onChange={(e) => sideIdx === 0 ? setGuestNumA(e.target.value) : setGuestNumB(e.target.value)}
                />
                <button type="button" onClick={() => addGuestPlayer(sideIdx)} className="btn-ghost px-3 py-2 text-xs">
                  + Ajouter
                </button>
              </div>
            </fieldset>
          })}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="label">Coup d’envoi
              <input
                className="input mt-1"
                type="datetime-local"
                value={draft.kickoff}
                onChange={(e) => {
                  const nextKickoff = e.target.value
                  patch({ kickoff: nextKickoff, checkin: defaultCheckinFromKickoff(nextKickoff, 30) })
                }}
              />
            </label>
            <div className="space-y-1">
              <label className="label">Heure du check-in (tenues & ballons)
                <input
                  className="input mt-1"
                  type="datetime-local"
                  value={draft.checkin ?? defaultCheckinFromKickoff(draft.kickoff, 30)}
                  onChange={(e) => patch({ checkin: e.target.value })}
                />
              </label>
              <div className="flex flex-wrap gap-1">
                {([15, 30, 45, 60] as const).map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => patch({ checkin: defaultCheckinFromKickoff(draft.kickoff, min) })}
                    className="rounded-lg border border-line px-2 py-0.5 text-[11px] text-ink/70 hover:border-pitch"
                  >
                    −{min} min
                  </button>
                ))}
              </div>
            </div>
          </div>
          <p className="text-xs text-ink/60">
            Tu pourras aussi envoyer le lien d’invitation après création et modifier les équipes, l’heure ou le terrain tant que l’enregistrement n’a pas commencé.
          </p>
        </section>
      </div>}

      {step === 1 && <div className="space-y-4">
        {online && (
          <VenueSelect
            value={draft.map}
            change={changeMap}
            onPitchMeta={applyPitchMeta}
            userId={owner ?? undefined}
            initialVenue={params.get('complexe')}
          />
        )}

        <section className="card space-y-4" aria-labelledby="pitch-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold" id="pitch-title">Format et durée du match</h2>
            {draft.map.venue_id && (
              <span className="rounded-full bg-pitch/15 px-2.5 py-0.5 text-xs font-medium text-pitch">
                Dimensions du terrain appliquées : {draft.length} × {draft.width} m
              </span>
            )}
          </div>

          <div>
            <p className="label mb-1.5">Format de jeu</p>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
              {FORMAT_PRESETS.map((p) => {
                const active = draft.format === p.format
                return (
                  <button
                    key={p.format}
                    type="button"
                    onClick={() => {
                      if (draft.map.venue_id) {
                        // Conserve les dimensions exactes du terrain déjà sélectionné
                        patch({ format: p.format, minutes: p.halfMinutes })
                      } else {
                        patch({ format: p.format, length: p.length_m, width: p.width_m, minutes: p.halfMinutes, marking: p.marking, estimated: true })
                      }
                    }}
                    className={`rounded-xl border px-2 py-2 text-xs font-semibold transition ${
                      active ? 'border-pitch bg-pitch text-white' : 'border-line bg-night/50 text-ink/80 hover:border-pitch/50'
                    }`}
                  >
                    {p.format.replace('v', 'c')}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="label">Périodes
              <select className="input mt-1" value={draft.halves} onChange={(e) => patch({ halves: Number(e.target.value) })}>
                {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
              </select>
            </label>
            <label className="label">Minutes par période
              <input className="input mt-1" type="number" min="1" max="60" value={draft.minutes}
                onChange={(e) => patch({ minutes: Number(e.target.value) })} />
            </label>
          </div>

          {draft.map.venue_id ? (
            <details className="rounded-xl border border-line bg-night/40 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-ink/75">
                Ajuster manuellement les dimensions, la surface ou le marquage ({draft.length} × {draft.width} m)
              </summary>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="label">Longueur (m)
                  <input className="input mt-1" type="number" min="10" max="130" step="0.1" value={draft.length}
                    onChange={(e) => patch({ length: Number(e.target.value), estimated: false })} />
                </label>
                <label className="label">Largeur (m)
                  <input className="input mt-1" type="number" min="5" max="100" step="0.1" value={draft.width}
                    onChange={(e) => patch({ width: Number(e.target.value), estimated: false })} />
                </label>
                <label className="label">Surface
                  <select className="input mt-1" value={draft.surface}
                    onChange={(e) => patch({ surface: e.target.value as FieldDraft['surface'] })}>
                    {SURFACES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </label>
                <label className="label">Marquage
                  <select className="input mt-1" value={draft.marking}
                    onChange={(e) => patch({ marking: e.target.value as FieldDraft['marking'] })}>
                    {MARKINGS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </label>
              </div>
            </details>
          ) : (
            <div className="grid grid-cols-2 gap-3 border-t border-line/60 pt-3">
              <label className="label">Longueur (m)
                <input className="input mt-1" type="number" min="10" max="130" step="0.1" value={draft.length}
                  onChange={(e) => patch({ length: Number(e.target.value) })} />
              </label>
              <label className="label">Largeur (m)
                <input className="input mt-1" type="number" min="5" max="100" step="0.1" value={draft.width}
                  onChange={(e) => patch({ width: Number(e.target.value) })} />
              </label>
              <label className="col-span-2 flex items-center gap-2 text-xs text-ink/75">
                <input type="checkbox" checked={draft.estimated} onChange={(e) => patch({ estimated: e.target.checked })} /> Dimensions estimées
              </label>
              <label className="label">Surface
                <select className="input mt-1" value={draft.surface}
                  onChange={(e) => patch({ surface: e.target.value as FieldDraft['surface'] })}>
                  {SURFACES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
              <label className="label">Marquage
                <select className="input mt-1" value={draft.marking}
                  onChange={(e) => patch({ marking: e.target.value as FieldDraft['marking'] })}>
                  {MARKINGS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </label>
            </div>
          )}
        </section>
      </div>}

      {step === 2 && <section className="card space-y-4" aria-labelledby="capture-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="capture-title" className="font-semibold">Comment vas-tu filmer ou importer ?</h2>
          <span className="rounded-full bg-pitch/15 px-2.5 py-0.5 text-xs font-medium text-pitch">R2 · jusqu’à 5 Go</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {HARDWARE_PRESETS.map((preset) => {
            const currentPhones = draft.phones ?? (draft.camera === 'multi_cam' || draft.source === 'panoramic' ? 2 : 1)
            const active = draft.source === preset.source && draft.camera === preset.camera && currentPhones === preset.phones
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => patch({ source: preset.source, position: preset.position, camera: preset.camera, phones: preset.phones })}
                className={`rounded-xl border p-3 text-left transition ${
                  active ? 'border-pitch bg-pitch/15 text-ink ring-1 ring-pitch' : 'border-line bg-night/50 text-ink/75 hover:border-ink/30'
                }`}
              >
                <div className="text-sm font-semibold">{preset.label}</div>
                <div className="mt-0.5 text-xs text-ink/55">{preset.detail}</div>
              </button>
            )
          })}
        </div>

        <div>
          <p className="label mb-1.5">Visibilité du match</p>
          <div className="grid grid-cols-3 gap-2">
            {([
              ['private', 'Privé'],
              ['link', 'Par lien'],
              ['public', 'Public'],
            ] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => patch({ visibility: v })}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  draft.visibility === v ? 'border-pitch bg-pitch text-white' : 'border-line bg-night/50 text-ink/75'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {draft.visibility !== 'private' && (
            <p className="mt-1.5 text-xs text-ink/65">Vérifie les autorisations de captation et de partage avant de rendre le match accessible.</p>
          )}
        </div>

        <details className="rounded-xl border border-line bg-night/40 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-ink/70">
            Réglages caméra avancés (facultatif)
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="label">Position de la caméra
              <select className="input mt-1" value={draft.position} onChange={(e) => patch({ position: e.target.value as FieldDraft['position'] })}>
                <option value="unknown">À préciser</option>
                <option value="sideline_center">Milieu de la touche</option>
                <option value="sideline_offset">Le long de la touche</option>
                <option value="elevated">En hauteur</option>
                <option value="behind_goal">Derrière le but</option>
                <option value="corner">Au coin du terrain</option>
                <option value="handheld">À la main</option>
              </select>
            </label>
            <label className="label">Cadrage
              <select className="input mt-1" value={draft.camera} onChange={(e) => patch({ camera: e.target.value as FieldDraft['camera'] })}>
                <option value="unknown">À préciser après la vidéo</option>
                <option value="fixed_wide">Plan fixe large</option>
                <option value="handheld">Caméra mobile ou à la main</option>
                <option value="closed">Terrain fermé</option>
                <option value="multi_cam">Plusieurs caméras</option>
              </select>
            </label>
          </div>
        </details>

        <div className="rounded-xl border border-pitch/30 bg-pitch/5 p-3 text-xs text-ink/80 space-y-1">
          <p className="font-semibold text-ink">
            Récapitulatif : {draft.teams[0].label} – {draft.teams[1].label}
          </p>
          <p>
            {draft.format.replace('v', 'c')} · {draft.halves} × {draft.minutes} min · {draft.length} × {draft.width} m
            {draft.map.venue_id ? ' (terrain cartographié)' : ''}
          </p>
        </div>
      </section>}

      {message && <p className="text-sm text-alert" role="alert">{message}</p>}
      <div className="flex flex-wrap gap-2 pb-3">
        {step > 0 && <button className="btn-ghost flex-1" onClick={() => { patch({step: step - 1}); setMessage('') }}>Précédent</button>}
        {step < 2
          ? <button className="btn-primary flex-1" onClick={() => { patch({step: step + 1}); setMessage('') }}>Suivant</button>
          : <>
              <button className="btn-primary flex-1" disabled={busy} onClick={() => void create('hub')}>
                {online ? 'Créer le match (fiche & préparation)' : 'Créer et préparer la vidéo'}
              </button>
              {online && (
                <button className="btn-ghost flex-1" disabled={busy} onClick={() => void create('camera')}>
                  Créer et ouvrir la caméra
                </button>
              )}
            </>}
      </div>
      <Link to="/" className="btn-ghost w-full">Quitter et garder le brouillon</Link>
    </div>
  )
}
