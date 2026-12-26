import { InviteForm } from './ecosystem/InviteForm'
import { CompetitionShare } from './ecosystem/CompetitionShare'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { spaceLabel } from '../lib/roles'
import { useApp } from '../store'
import {
  REGISTRATION_LABEL,
  canManageCompetition,
  createAndRegisterTeam,
  expectedFixtureCount,
  cupState,
  generateFixtures,
  nextCupRound,
  setCupQualifier,
  type CupState,
  groupByRound,
  listFixtures,
  listMyTeams,
  registerTeam,
  resetFixtures,
  setRegistrationStatus,
  type FixtureRow,
  type RegistrationStatus,
} from '../services/competitionService'

/**
 * Lot 5B — Espace compétition (ligue, coupe, tournoi, navétanes, série amicale) :
 * inscriptions d'équipes, validation par l'organisateur, génération du calendrier
 * par journée, classement calculé sur les scores validés.
 */

interface CompetitionRow {
  id: string
  name: string
  kind: string
  format: string | null
  season: string | null
}

interface RegistrationRow {
  team_id: string
  status: RegistrationStatus
  name: string
}

interface StandingRow {
  team_id: string
  team_label: string
  played: number
  won: number
  drawn: number
  lost: number
  goals_for: number
  goals_against: number
  goal_diff: number
  points: number
}

const KIND_LABEL: Record<string, string> = {
  league: 'Ligue', cup: 'Coupe', tournament: 'Tournoi', navetanes: 'Navétanes', friendly_series: 'Série amicale',
}

const MATCH_STATUS: Record<string, string> = {
  draft: 'À jouer', recording: 'Captation', uploaded: 'Vidéo reçue', processing: 'Analyse',
  ready: 'Joué', failed: 'Échec', archived: 'Archivé', cancelled: 'Annulé',
}

function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function CompetitionSpace({ id }: { id: string }) {
  const profileId = useApp((s) => s.session?.user.id ?? null)
  const [comp, setComp] = useState<CompetitionRow | null>(null)
  const [regs, setRegs] = useState<RegistrationRow[]>([])
  const [fixtures, setFixtures] = useState<FixtureRow[]>([])
  const [standings, setStandings] = useState<StandingRow[]>([])
  const [canManage, setCanManage] = useState(false)
  const [myTeams, setMyTeams] = useState<{ id: string; name: string }[]>([])
  const [pickTeam, setPickTeam] = useState('')
  const [newTeam, setNewTeam] = useState('')
  const [doubleRound, setDoubleRound] = useState(false)
  const [firstKickoff, setFirstKickoff] = useState('')
  const [daysBetween, setDaysBetween] = useState(7)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [cup, setCup] = useState<CupState | null>(null)
  const [nextKickoff, setNextKickoff] = useState('')

  const reload = useCallback(async () => {
    const [{ data: c }, { data: ct }, fx, { data: st }, manage] = await Promise.all([
      supabase.from('competitions').select('id, name, kind, format, season').eq('id', id).maybeSingle(),
      supabase.from('competition_teams').select('team_id, status, created_at').eq('competition_id', id).order('created_at'),
      listFixtures(id),
      supabase.from('standings').select('*').eq('competition_id', id),
      canManageCompetition(id),
    ])
    setComp((c as CompetitionRow | null) ?? null)
    const teamIds = ((ct ?? []) as { team_id: string }[]).map((r) => r.team_id)
    const names = new Map<string, string>()
    if (teamIds.length) {
      const { data: tr } = await supabase.from('teams').select('id, name').in('id', teamIds)
      for (const t of (tr ?? []) as { id: string; name: string }[]) names.set(t.id, t.name)
    }
    setRegs(((ct ?? []) as { team_id: string; status: RegistrationStatus }[]).map((r) => ({
      team_id: r.team_id, status: r.status, name: names.get(r.team_id) ?? `${r.team_id.slice(0, 8)}…`,
    })))
    setFixtures(fx)
    setStandings(((st ?? []) as StandingRow[]).sort((a, b) => b.points - a.points || b.goal_diff - a.goal_diff || b.goals_for - a.goals_for))
    setCanManage(manage)
    setCup((c as CompetitionRow | null)?.kind === 'cup' && fx.length > 0 ? await cupState(id) : null)
  }, [id])

  useEffect(() => { void reload() }, [reload])
  useEffect(() => {
    if (!profileId) return
    void listMyTeams(profileId).then(setMyTeams)
  }, [profileId])

  const activeTeams = regs.filter((r) => r.status === 'registered' || r.status === 'confirmed').length
  const expected = expectedFixtureCount(comp?.kind ?? 'league', activeTeams, doubleRound)
  const rounds = useMemo(() => groupByRound(fixtures), [fixtures])
  const registeredIds = new Set(regs.map((r) => r.team_id))
  const pickable = myTeams.filter((t) => !registeredIds.has(t.id))

  async function run(action: () => Promise<string | null>, okText: string) {
    setBusy(true)
    setMsg(null)
    const err = await action()
    setMsg(err ? { ok: false, text: err } : { ok: true, text: okText })
    setBusy(false)
    if (!err) await reload()
  }

  return (
    <>
      <Card title={comp ? `Compétition — ${comp.name}` : 'Compétition'}>
        <p className="text-sm text-ink/60">
          {comp
            ? `${spaceLabel('competition')} · ${KIND_LABEL[comp.kind] ?? comp.kind}${comp.format ? ` · ${comp.format}` : ''}${comp.season ? ` · saison ${comp.season}` : ''} · ${activeTeams} équipe(s) engagée(s) · ${fixtures.length} match(s)`
            : 'Chargement…'}
        </p>
        {msg && <p role="status" className={`text-sm ${msg.ok ? 'text-ok' : 'text-warn'}`}>{msg.text}</p>}
      </Card>

      {canManage && comp && <CompetitionShare id={id} name={comp.name} />}
      <InviteForm kind="competition_referee" targetId={id} title="Inviter un arbitre" />
      <Card title={`Équipes inscrites (${regs.length})`}>
        {regs.length === 0 ? (
          <p className="text-sm text-ink/50">Aucune équipe inscrite pour l’instant.</p>
        ) : (
          <ul className="divide-y divide-line/60 text-sm">
            {regs.map((r) => (
              <li key={r.team_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-medium">{r.name}</span>
                <span className="flex items-center gap-2 text-xs">
                  <span className={r.status === 'confirmed' ? 'text-ok' : r.status === 'registered' ? 'text-warn' : 'text-ink/60'}>
                    {REGISTRATION_LABEL[r.status]}
                  </span>
                  {canManage && r.status === 'registered' && (
                    <button type="button" className="btn-primary px-2 py-0.5 text-xs" disabled={busy}
                      onClick={() => void run(() => setRegistrationStatus(id, r.team_id, 'confirmed'), `${r.name} confirmée.`)}>
                      Confirmer
                    </button>
                  )}
                  {canManage && (r.status === 'registered' || r.status === 'confirmed') && fixtures.length === 0 && (
                    <button type="button" className="btn-ghost px-2 py-0.5 text-xs" disabled={busy}
                      onClick={() => void run(() => setRegistrationStatus(id, r.team_id, 'withdrawn'), `${r.name} retirée.`)}>
                      Retirer
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}

        {fixtures.length === 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <form className="space-y-2" onSubmit={(e) => {
              e.preventDefault()
              if (!pickTeam) return
              void run(() => registerTeam(id, pickTeam), 'Équipe inscrite.').then(() => setPickTeam(''))
            }}>
              <label className="block text-xs text-ink/60" htmlFor="comp-pick-team">Inscrire une de mes équipes</label>
              <div className="flex gap-2">
                <select id="comp-pick-team" className="input flex-1 text-sm" value={pickTeam} onChange={(e) => setPickTeam(e.target.value)}>
                  <option value="">{pickable.length ? 'Choisir une équipe…' : 'Aucune équipe disponible'}</option>
                  {pickable.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <button type="submit" className="btn-primary text-xs" disabled={busy || !pickTeam}>Inscrire</button>
              </div>
            </form>
            <form className="space-y-2" onSubmit={(e) => {
              e.preventDefault()
              if (newTeam.trim().length < 2) return
              void run(() => createAndRegisterTeam(id, newTeam), `${newTeam.trim()} créée et inscrite.`).then(() => {
                setNewTeam('')
                if (profileId) void listMyTeams(profileId).then(setMyTeams)
              })
            }}>
              <label className="block text-xs text-ink/60" htmlFor="comp-new-team">Créer une équipe et l’inscrire</label>
              <div className="flex gap-2">
                <input id="comp-new-team" className="input flex-1 text-sm" placeholder="Ex. ASC Jaraaf de Pikine" value={newTeam}
                  onChange={(e) => setNewTeam(e.target.value)} />
                <button type="submit" className="btn-ghost text-xs" disabled={busy || newTeam.trim().length < 2}>Créer</button>
              </div>
            </form>
          </div>
        )}
      </Card>

      {canManage && (
        <Card title="Calendrier automatique">
          {fixtures.length === 0 ? (
            <form className="space-y-3 text-sm" onSubmit={(e) => {
              e.preventDefault()
              void run(async () => {
                const res = await generateFixtures({
                  compId: id,
                  doubleRound,
                  firstKickoff: firstKickoff ? new Date(firstKickoff).toISOString() : null,
                  daysBetween,
                })
                return res.error
              }, 'Calendrier généré.')
            }}>
              <p className="text-ink/60">
                {comp?.kind === 'cup'
                  ? 'Coupe : premier tour à élimination directe, tirage au sort. Une équipe sans adversaire est exemptée.'
                  : 'Chaque équipe rencontre toutes les autres, une journée par semaine par défaut. Avec un nombre impair, une équipe est exemptée à chaque journée.'}
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {comp?.kind !== 'cup' && (
                  <label className="flex items-center gap-2 text-xs text-ink/70">
                    <input type="checkbox" checked={doubleRound} onChange={(e) => setDoubleRound(e.target.checked)} />
                    Aller-retour
                  </label>
                )}
                <label className="block text-xs text-ink/60">
                  Premier match (facultatif)
                  <input type="datetime-local" className="input mt-1 w-full text-sm" value={firstKickoff}
                    onChange={(e) => setFirstKickoff(e.target.value)} />
                </label>
                {comp?.kind !== 'cup' && (
                  <label className="block text-xs text-ink/60">
                    Jours entre deux journées
                    <input type="number" min={0} max={60} className="input mt-1 w-full text-sm" value={daysBetween}
                      onChange={(e) => setDaysBetween(Math.max(0, Math.min(60, Number(e.target.value) || 0)))} />
                  </label>
                )}
              </div>
              <button type="submit" className="btn-primary text-xs" disabled={busy || activeTeams < 2}>
                {activeTeams < 2 ? 'Il faut au moins 2 équipes' : `Générer ${expected} match(s)`}
              </button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink/60">
              <span>{fixtures.length} match(s) au calendrier.</span>
              <button type="button" className="btn-ghost text-xs" disabled={busy}
                onClick={() => void run(async () => (await resetFixtures(id)).error, 'Calendrier effacé : tu peux le régénérer.')}>
                Effacer le calendrier (tant qu’aucun match n’a commencé)
              </button>
            </div>
          )}
        </Card>
      )}

      {comp?.kind === 'cup' && cup && cup.round > 0 && (
        <Card title={cup.champion ? 'Vainqueur de la coupe' : `Coupe · tour ${cup.round}`}>
          {cup.champion ? (
            <p className="text-lg font-bold text-pitch">
              🏆 {regs.find((r) => r.team_id === cup.champion)?.name ?? 'Équipe vainqueure'}
            </p>
          ) : cup.pending > 0 ? (
            <p className="text-sm text-ink/60">
              {cup.pending} match(s) du tour {cup.round} à terminer (score validé) avant le tirage du tour suivant.
            </p>
          ) : cup.ties.length > 0 ? (
            <div className="space-y-2 text-sm">
              <p className="text-ink/60">Match(s) nul(s) : désigne le qualifié (tirs au but).</p>
              {fixtures.filter((f) => cup.ties.includes(f.id)).map((f) => (
                <div key={f.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-3 py-2">
                  <span className="mr-auto font-medium">{f.home} {f.score_a} – {f.score_b} {f.away}</span>
                  {canManage && f.home_id && f.away_id ? (
                    <>
                      <button type="button" className="btn-ghost text-xs" disabled={busy}
                        onClick={() => void run(() => setCupQualifier(f.id, f.home_id!), `${f.home} qualifié.`)}>
                        {f.home} qualifié
                      </button>
                      <button type="button" className="btn-ghost text-xs" disabled={busy}
                        onClick={() => void run(() => setCupQualifier(f.id, f.away_id!), `${f.away} qualifié.`)}>
                        {f.away} qualifié
                      </button>
                    </>
                  ) : <span className="text-xs text-ink/60">En attente de l’organisateur</span>}
                </div>
              ))}
            </div>
          ) : canManage ? (
            <form className="flex flex-wrap items-end gap-2 text-sm"
              onSubmit={(e) => {
                e.preventDefault()
                void run(async () => (await nextCupRound(id, nextKickoff ? new Date(nextKickoff).toISOString() : null)).error,
                  `Tour ${cup.round + 1} tiré au sort.`)
              }}>
              <span className="mr-auto text-ink/60">
                {cup.alive.length} équipe(s) qualifiée(s){cup.alive.length % 2 === 1 ? ' · une sera exemptée' : ''}.
              </span>
              <label className="flex flex-col text-xs text-ink/50">
                Date des matchs (facultatif)
                <input type="datetime-local" className="input mt-1" value={nextKickoff} onChange={(e) => setNextKickoff(e.target.value)} />
              </label>
              <button type="submit" className="btn-primary text-xs" disabled={busy || cup.alive.length < 2}>
                Tirer le tour {cup.round + 1}
              </button>
            </form>
          ) : (
            <p className="text-sm text-ink/60">Tour {cup.round} terminé : l’organisateur va tirer le tour suivant.</p>
          )}
        </Card>
      )}

      <Card title="Classement">
        {standings.length === 0 ? (
          <p className="text-sm text-ink/50">Pas encore de match comptabilisé. Le classement se remplit dès qu’un score est validé.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <thead className="text-left text-xs text-ink/60">
                <tr>
                  <th className="py-1">#</th><th>Équipe</th><th>J</th><th>G</th><th>N</th><th>P</th>
                  <th>BP</th><th>BC</th><th>Diff</th><th>Pts</th>
                </tr>
              </thead>
              <tbody>
                {standings.map((s, idx) => (
                  <tr key={s.team_id} className="border-t border-line/50">
                    <td className="py-1.5 text-ink/50">{idx + 1}</td>
                    <td>{regs.find((r) => r.team_id === s.team_id)?.name ?? s.team_label}</td>
                    <td>{s.played}</td><td>{s.won}</td><td>{s.drawn}</td><td>{s.lost}</td>
                    <td>{s.goals_for}</td><td>{s.goals_against}</td><td>{s.goal_diff}</td>
                    <td className="font-bold">{s.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Calendrier">
        {fixtures.length === 0 ? (
          <p className="text-sm text-ink/50">Aucun match au calendrier.</p>
        ) : (
          <div className="space-y-4">
            {rounds.map(([round, rows]) => (
              <div key={String(round)} className="space-y-1">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ink/50">
                  {round === null ? 'À programmer' : comp?.kind === 'cup' ? `Tour ${round}` : `Journée ${round}`}
                </h3>
                <ul className="space-y-1 text-sm">
                  {rows.map((m) => (
                    <li key={m.id}>
                      <Link to={`/match/${m.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line px-3 py-2 hover:border-pitch/50">
                        <span className="font-medium">
                          {m.home} <span className="tabular-nums text-ink/70">{m.status === 'draft' ? 'vs' : `${m.score_a} – ${m.score_b}`}</span> {m.away}
                        </span>
                        <span className="text-xs text-ink/50">
                          {m.kickoff_at ? new Date(m.kickoff_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Date à fixer'}
                          {' · '}{MATCH_STATUS[m.status] ?? m.status}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  )
}
