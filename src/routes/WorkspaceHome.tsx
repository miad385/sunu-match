/**
 * Tableau de bord moderne par rôle (/e/<espace>).
 * Rassemble compte à rebours du prochain match, KPIs, graphiques d'activité ou de notes,
 * actions rapides contextuelles, groupes/équipes et matchs à venir / joués.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import {
  ArrowRight, Award, BarChart3, CalendarDays, Check, Clock, Copy, Flag, Heart, Inbox,
  Loader2, MapPin, Plus, Search, Share2, Smartphone, Trophy, UserCircle2, Users, Video, X, Zap,
} from 'lucide-react'
import { useApp } from '../store'
import { usePageTitle } from '../hooks/usePageTitle'
import { WORKSPACES, isWorkspaceId, type WorkspaceId } from '../lib/workspaces'
import { useWorkspace } from '../components/shell/AppShell'
import { fetchDesignations, fetchInbox, inboxBadge, respondDesignation, type Designation } from '../services/ecosystemService'
import {
  MATCH_STATUS, canManageTeam, followedTeams, matchesWithoutReferee, myCompetitions, myTeams, nextMatch, pickNextAction,
  recentMatches, splitUpcomingAndPlayed, teamInviteText, convocationText,
  type CompetitionCard, type ManagedTeam, type MatchCard, type NextAction,
} from '../services/dashboardService'
import { computeCountdown } from '../services/matchScheduleService'
import { loadMyPlayerMatchHistory, type RatedPlayerMatch } from '../services/ratingService'
import { ratingBadgeTone } from '../lib/playerRating'
import { KpiCard, MatchGoalsBarChart, RatingTrendChart } from '../components/charts/DashboardCharts'

interface Hero { title: string; text: string; cta: { label: string; to: string; icon: typeof Plus } }

const HERO: Record<WorkspaceId, Hero> = {
  general: { title: 'Ton prochain match', text: 'Filme ou importe la vidéo : stats collectives, individuelles, xG et notes arrivent après le coup de sifflet.', cta: { label: 'Nouveau match', to: '/match/nouveau', icon: Plus } },
  player: { title: 'Ta saison, match après match', text: 'Suis tes notes /10, tes stats, ton profil joueur et le compte à rebours de ton prochain match.', cta: { label: 'Mon profil & notes', to: '/profil', icon: UserCircle2 } },
  fan: { title: 'Ne rate plus un match', text: 'Suis l’équipe de ton enfant ou de ton quartier et reçois chaque résultat et résumé.', cta: { label: 'Suivre une équipe', to: '/demandes?onglet=rejoindre', icon: Heart } },
  coach: { title: 'Prépare la séance avec des faits', text: 'Chaque match filmé devient des stats collectives, individuelles, xG et notes joueurs pour guider le groupe.', cta: { label: 'Analyser un match', to: '/match/nouveau', icon: Plus } },
  team_manager: { title: 'Ton équipe, bien organisée', text: 'Partage le code d’équipe, programme les matchs avec check-in et compte à rebours, désigne qui filme.', cta: { label: 'Programmer un match', to: '/match/nouveau', icon: CalendarDays } },
  club: { title: 'Toutes les équipes du club', text: 'Seniors, U17, féminines : un seul espace pour suivre matchs, effectifs et analyses.', cta: { label: 'Gérer les équipes', to: '/espaces', icon: Users } },
  organizer: { title: 'Ta compétition en ordre de marche', text: 'Inscriptions, calendrier, arbitres et résultats validés au même endroit.', cta: { label: 'Ouvrir mes compétitions', to: '/espaces', icon: Trophy } },
  referee: { title: 'Tes désignations', text: 'Accepte tes matchs, puis valide score et cartons depuis la console arbitre.', cta: { label: 'Rejoindre une organisation', to: '/demandes?onglet=rejoindre', icon: Flag } },
  camera: { title: 'Prêt à filmer', text: '2 ou 3 téléphones synchronisés couvrent tout le terrain ; envoi automatique dès le retour en Wi-Fi.', cta: { label: 'Filmer ou importer', to: '/match/nouveau', icon: Video } },
  recruiter: { title: 'Des joueurs à découvrir', text: 'Uniquement des joueurs majeurs qui ont accepté d’être visibles, avec stats et notes vérifiées.', cta: { label: 'Rechercher des joueurs', to: '/recruteurs', icon: Search } },
  admin: { title: 'Console', text: '', cta: { label: 'Ouvrir la console', to: '/admin', icon: ArrowRight } },
}

function when(iso: string | null): string {
  if (!iso) return 'Date à fixer'
  return new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function shortDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="sm-enter space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function MatchList({ matches, nowMs }: { matches: MatchCard[] | null; nowMs: number }) {
  if (matches === null) return <div className="h-24 animate-pulse rounded-2xl bg-ink/5" aria-hidden />
  if (!matches.length) {
    return <p className="card text-sm text-ink/65">Aucun match dans cette vue pour le moment.</p>
  }
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
      {matches.map((m) => {
        const st = MATCH_STATUS[m.status] ?? { label: m.status, tone: 'bg-ink/10 text-ink/60' }
        const cd = m.status === 'draft' && m.kickoff_at ? computeCountdown(m.kickoff_at, nowMs) : null
        return (
          <li key={m.id}>
            <Link to={`/match/${m.id}`} className="flex min-h-[60px] items-center gap-3 px-4 py-3 transition hover:bg-ink/5">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink">
                  {m.home} <span className="tabular-nums text-ink/60">{m.score_a}–{m.score_b}</span> {m.away}
                </p>
                <p className="text-xs text-ink/55">{when(m.kickoff_at ?? m.created_at)}</p>
              </div>
              {cd && cd.phase !== 'passed' ? (
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${cd.phase === 'soon' || cd.phase === 'now' ? 'bg-amber-500/20 text-warn' : 'bg-pitch/15 text-pitch'}`}>
                  {cd.label}
                </span>
              ) : (
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${st.tone}`}>{st.label}</span>
              )}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

/** Équipe ou groupe géré : entièrement cliquable vers /groupe/:id + code d'adhésion à partager. */
function TeamCodeCard({ team }: { team: ManagedTeam }) {
  const [copied, setCopied] = useState(false)
  const text = teamInviteText(team.name, team.join_code, window.location.origin)
  async function copy() {
    try { await navigator.clipboard.writeText(team.join_code); setCopied(true); window.setTimeout(() => setCopied(false), 2000) } catch { /* presse-papiers refusé */ }
  }
  const dest = `/groupe/${team.id}`
  return (
    <li className="card space-y-3 transition hover:border-pitch/50">
      <Link to={dest} className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {team.logo_url ? (
            <img src={team.logo_url} alt={`Logo ${team.name}`} className="h-10 w-10 shrink-0 rounded-xl border border-line object-cover" />
          ) : (
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-pitch/15 text-sm font-bold text-pitch">
              {team.name.slice(0, 2).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{team.name}</p>
            <p className="text-xs text-ink/55">
              {team.kind === 'adhoc' ? 'Groupe' : 'Équipe fixe'} · {team.members} membre{team.members > 1 ? 's' : ''}
            </p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-pitch/15 px-2.5 py-1.5 text-xs font-semibold text-pitch">
          Ouvrir <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </span>
      </Link>
      {canManageTeam(team) && (
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-line bg-night px-3 py-2">
          <span className="text-xs text-ink/55">Code</span>
          <span className="flex-1 font-mono text-lg font-bold tracking-[0.25em] text-ink">{team.join_code}</span>
          <button onClick={() => void copy()} className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-ink/5" aria-label="Copier le code">
            {copied ? <Check className="h-4 w-4 text-ok" aria-hidden /> : <Copy className="h-4 w-4 text-ink/60" aria-hidden />}
          </button>
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-ink/5" aria-label="Partager le code sur WhatsApp">
            <Share2 className="h-4 w-4 text-ink/60" aria-hidden />
          </a>
        </div>
      )}
    </li>
  )
}

function Designations() {
  const [items, setItems] = useState<Designation[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const load = () => void fetchDesignations().then(setItems)
  useEffect(load, [])
  async function answer(id: string, ok: boolean) {
    setBusy(id)
    await respondDesignation(id, ok)
    setBusy(null)
    load()
  }
  if (items === null) return <div className="h-20 animate-pulse rounded-2xl bg-ink/5" aria-hidden />
  if (!items.length) return <p className="card text-sm text-ink/65">Aucune désignation. Les organisateurs de tes compétitions te proposeront des matchs ici.</p>
  return (
    <ul className="space-y-2">
      {items.map((d) => (
        <li key={d.match_id} className="card flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-ink">{d.home ?? 'Équipe A'} – {d.away ?? 'Équipe B'}</p>
            <p className="text-xs text-ink/55">{[when(d.kickoff_at), d.competition].filter(Boolean).join(' · ')}</p>
          </div>
          {d.status === 'proposed' ? (
            <div className="flex gap-2">
              <button disabled={busy !== null} onClick={() => void answer(d.match_id, true)} className="btn-primary min-h-[40px] px-3 py-1.5 text-sm">
                {busy === d.match_id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />} Accepter
              </button>
              <button disabled={busy !== null} onClick={() => void answer(d.match_id, false)} className="btn-ghost min-h-[40px] px-3 py-1.5 text-sm" aria-label="Refuser la désignation">
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ) : d.status === 'accepted' ? (
            <Link to={`/match/${d.match_id}`} className="btn-ghost min-h-[40px] px-3 py-1.5 text-sm">Console arbitre</Link>
          ) : (
            <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-xs text-ink/60">Refusée</span>
          )}
        </li>
      ))}
    </ul>
  )
}

function CameraTips() {
  const tips = [
    { icon: Smartphone, title: 'Téléphone fixe, en hauteur', text: 'Sur un trépied ou un mât, à la ligne médiane. Plus haut = plus précis.' },
    { icon: Video, title: 'Mode paysage & écran actif', text: 'Garde l’app ouverte au premier plan, luminosité lisible, 30 images/s suffisent.' },
    { icon: Users, title: '2 ou 3 téléphones synchronisés', text: 'Chaque téléphone couvre sa zone : SUNU MATCH les réunit automatiquement.' },
  ]
  return (
    <ul className="grid gap-2 sm:grid-cols-3">
      {tips.map(({ icon: Icon, title, text }) => (
        <li key={title} className="card space-y-1.5">
          <Icon className="h-5 w-5 text-pitch" aria-hidden />
          <p className="text-sm font-semibold text-ink">{title}</p>
          <p className="text-xs leading-relaxed text-ink/65">{text}</p>
        </li>
      ))}
    </ul>
  )
}

export default function WorkspaceHome() {
  const { space } = useParams()
  const { session } = useApp()
  const { current, available } = useWorkspace()
  const id: WorkspaceId = current
  const ws = WORKSPACES[id]
  usePageTitle(ws.label)

  const [matches, setMatches] = useState<MatchCard[] | null>(null)
  const [matchFilter, setMatchFilter] = useState<'all' | 'upcoming' | 'played'>('all')
  const [teams, setTeams] = useState<ManagedTeam[] | null>(null)
  const [follows, setFollows] = useState<{ id: string; name: string }[] | null>(null)
  const [comps, setComps] = useState<CompetitionCard[] | null>(null)
  const [pending, setPending] = useState(0)
  const [todo, setTodo] = useState<NextAction | null | undefined>(undefined)
  const [upcoming, setUpcoming] = useState<MatchCard | null>(null)
  const [playerHistory, setPlayerHistory] = useState<RatedPlayerMatch[]>([])
  const [nowMs, setNowMs] = useState(() => Date.now())
  const uid = session?.user.id

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(t)
  }, [])

  useEffect(() => {
    if (!uid) return
    void recentMatches(14).then(setMatches)
    void (async () => {
      const [inbox, next, desig, myComps] = await Promise.all([
        fetchInbox(),
        id === 'recruiter' ? Promise.resolve(null) : nextMatch(),
        id === 'referee' ? fetchDesignations() : Promise.resolve([]),
        id === 'organizer' ? myCompetitions(uid) : Promise.resolve([]),
      ])
      setPending(inboxBadge(inbox))
      setUpcoming(next)
      const noRef = id === 'organizer' ? await matchesWithoutReferee(myComps.map((c) => c.id)) : []
      setTodo(pickNextAction(id, { invitations: inbox.invitations, toReview: inbox.to_review.length, designations: desig, next, noReferee: noRef }, when))
    })()
    if (['coach', 'team_manager', 'club', 'player', 'general', 'camera'].includes(id)) void myTeams(uid).then(setTeams)
    if (id === 'fan') void followedTeams(uid).then(setFollows)
    if (id === 'organizer') void myCompetitions(uid).then(setComps)
    if (id === 'player' || id === 'general') {
      void loadMyPlayerMatchHistory(uid).then((res) => setPlayerHistory(res.history))
    }
  }, [uid, id])

  const { upcoming: upcomingList, played: playedList } = useMemo(
    () => splitUpcomingAndPlayed(matches ?? [], nowMs),
    [matches, nowMs],
  )

  const filteredMatches = useMemo(() => {
    if (matches === null) return null
    if (matchFilter === 'upcoming') return upcomingList
    if (matchFilter === 'played') return playedList
    return matches.slice(0, 8)
  }, [matches, matchFilter, upcomingList, playedList])

  const playerAvgRating = useMemo(() => {
    if (!playerHistory.length) return null
    const sum = playerHistory.reduce((acc, r) => acc + r.computed.score, 0)
    return Math.round((sum / playerHistory.length) * 10) / 10
  }, [playerHistory])

  const analyzedCount = useMemo(
    () => (matches ?? []).filter((m) => m.status === 'ready').length,
    [matches],
  )

  const nextKickoffCountdown = useMemo(
    () => (upcoming?.kickoff_at ? computeCountdown(upcoming.kickoff_at, nowMs) : null),
    [upcoming, nowMs],
  )
  const nextCheckinCountdown = useMemo(
    () => (upcoming?.checkin_at ? computeCountdown(upcoming.checkin_at, nowMs) : null),
    [upcoming, nowMs],
  )

  if (space && (!isWorkspaceId(space) || !available.includes(space))) return <Navigate to={`/e/${current}`} replace />
  if (id === 'admin') return <Navigate to="/admin" replace />

  const hero = HERO[id]
  const HeroIcon = hero.cta.icon
  const firstName = (session?.user.user_metadata?.display_name as string | undefined)?.split(' ')[0]

  const quickActions: { label: string; to: string; icon: typeof Plus }[] = [
    { label: 'Nouveau match', to: '/match/nouveau', icon: Plus },
    { label: 'Mon profil & notes', to: '/profil', icon: UserCircle2 },
    { label: 'Mes stats', to: '/mes-stats', icon: BarChart3 },
    { label: 'Terrains satellite', to: '/complexes/nouveau', icon: MapPin },
    { label: 'Créer groupe / équipe', to: '/espaces?creer=1', icon: Users },
  ]

  return (
    <div className="space-y-6">
      {todo && (
        <Link to={todo.to} className="sm-enter group flex min-h-[72px] items-center gap-4 rounded-2xl border border-pitch/40 bg-pitch/10 px-4 py-3 transition hover:bg-pitch/15">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-pitch text-white"><Zap className="h-5 w-5" aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-pitch">À faire maintenant</span>
            <span className="block font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{todo.title}</span>
            {todo.detail && <span className="block truncate text-sm text-ink/65">{todo.detail}</span>}
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 text-ink/50 transition group-hover:translate-x-0.5" aria-hidden />
        </Link>
      )}

      {/* En-tête rôle + actions rapides */}
      <section className="sm-enter relative overflow-hidden rounded-3xl border border-line bg-card p-5 sm:p-6">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-pitch/15 blur-3xl" />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pitch">{ws.label}</p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              {firstName ? `${firstName}, ` : ''}{hero.title.charAt(0).toLowerCase() + hero.title.slice(1)}
            </h1>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink/70">{hero.text}</p>
          </div>
          <Link to={hero.cta.to} className="btn-primary min-h-[44px] shrink-0">
            <HeroIcon className="h-4 w-4" aria-hidden /> {hero.cta.label}
          </Link>
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-line/60 pt-3">
          {quickActions.map(({ label, to, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-night/50 px-3 py-1.5 text-xs font-medium text-ink/80 transition hover:border-pitch/50 hover:text-ink"
            >
              <Icon className="h-3.5 w-3.5 text-pitch" aria-hidden /> {label}
            </Link>
          ))}
        </div>
      </section>

      {pending > 0 && todo?.kind !== 'invitation' && todo?.kind !== 'review' && (
        <Link to="/demandes" className="sm-enter flex min-h-[56px] items-center gap-3 rounded-2xl border border-alert/30 bg-alert/10 px-4 py-3 transition hover:bg-alert/15">
          <Inbox className="h-5 w-5 text-alert" aria-hidden />
          <span className="flex-1 text-sm font-medium text-ink">{pending} demande{pending > 1 ? 's' : ''} ou invitation{pending > 1 ? 's' : ''} en attente</span>
          <ArrowRight className="h-4 w-4 text-ink/60" aria-hidden />
        </Link>
      )}

      {/* Carte Prochain match avec compte à rebours temps réel */}
      {upcoming && id !== 'recruiter' && (
        <section className="sm-enter rounded-2xl border border-pitch/40 bg-gradient-to-br from-pitch/15 via-card to-card p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-pitch px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                  <Clock className="h-3 w-3" aria-hidden /> Prochain match
                </span>
                {nextKickoffCountdown && (
                  <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-warn">
                    Coup d’envoi : {nextKickoffCountdown.label}
                  </span>
                )}
                {nextCheckinCountdown && nextCheckinCountdown.phase !== 'passed' && (
                  <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-xs font-medium text-ink/80">
                    Check-in : {nextCheckinCountdown.label}
                  </span>
                )}
              </div>
              <p className="text-lg font-bold text-ink">{upcoming.home} – {upcoming.away}</p>
              <p className="text-xs text-ink/65">{when(upcoming.kickoff_at)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to={`/match/${upcoming.id}`} className="btn-primary min-h-[40px] px-4 text-xs">
                Fiche & check-in
              </Link>
              <Link to={`/match/${upcoming.id}/filmer`} className="btn-ghost min-h-[40px] px-3 text-xs">
                <Video className="h-3.5 w-3.5" aria-hidden /> Filmer
              </Link>
              {(id === 'team_manager' || id === 'coach' || id === 'general') && (
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(convocationText(upcoming, window.location.origin, upcoming.id))}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-ghost min-h-[40px] px-3 text-xs"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden /> Convoquer
                </a>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Bandeau KPIs chiffrés */}
      {id !== 'recruiter' && (
        <div className="sm-enter grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard
            label="Matchs à venir"
            value={upcomingList.length}
            hint={upcoming ? shortDate(upcoming.kickoff_at) : 'Aucun programmé'}
            icon={<CalendarDays className="h-4 w-4" aria-hidden />}
          />
          <KpiCard
            label="Matchs joués"
            value={playedList.length}
            hint={`${analyzedCount} analysé${analyzedCount > 1 ? 's' : ''} IA`}
            icon={<BarChart3 className="h-4 w-4" aria-hidden />}
          />
          {id === 'player' ? (
            <KpiCard
              label="Note moyenne"
              value={playerAvgRating != null ? `${playerAvgRating.toFixed(1)}/10` : '—'}
              hint={playerHistory.length ? `Sur ${playerHistory.length} match${playerHistory.length > 1 ? 's' : ''}` : 'Aucun match noté'}
              accent={playerAvgRating != null && playerAvgRating >= 7 ? 'text-pitch' : 'text-ink'}
              icon={<Award className="h-4 w-4" aria-hidden />}
            />
          ) : (
            <KpiCard
              label="Groupes & équipes"
              value={teams?.length ?? 0}
              hint={teams?.[0]?.name ?? 'Aucun espace'}
              icon={<Users className="h-4 w-4" aria-hidden />}
            />
          )}
          <KpiCard
            label={id === 'player' ? 'Buts + Passes déc.' : 'Taux analysés IA'}
            value={
              id === 'player'
                ? playerHistory.reduce((s, r) => s + (r.goals ?? 0) + (r.assists ?? 0), 0)
                : playedList.length > 0
                  ? `${Math.round((analyzedCount / Math.max(1, playedList.length)) * 100)} %`
                  : '—'
            }
            hint={id === 'player' ? 'Saison en cours' : 'Rapports complets prêts'}
            icon={<Trophy className="h-4 w-4" aria-hidden />}
          />
        </div>
      )}

      {/* Graphiques analytiques par rôle */}
      {id !== 'recruiter' && (
        <div className="sm-enter grid gap-4 lg:grid-cols-2">
          {id === 'player' || playerHistory.length > 0 ? (
            <RatingTrendChart
              title="Ma progression — Notes /10"
              points={playerHistory.map((h) => ({
                label: shortDate(h.kickoff_at ?? h.created_at),
                score: h.computed.score,
                manual: h.computed.source === 'manual',
              }))}
            />
          ) : null}
          <MatchGoalsBarChart
            title="Derniers matchs joués (buts Éq. A vs Éq. B)"
            matches={playedList.slice(0, 7).map((m) => ({
              label: shortDate(m.kickoff_at ?? m.created_at),
              scoreA: m.score_a ?? 0,
              scoreB: m.score_b ?? 0,
              analyzed: m.status === 'ready',
            }))}
          />
          {id === 'player' && playerHistory.length > 0 && (
            <div className="card space-y-2 p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-ink">Mes dernières notes</p>
                <Link to="/profil" className="text-xs font-semibold text-pitch">Profil complet →</Link>
              </div>
              <ul className="divide-y divide-line/60 text-xs">
                {playerHistory.slice(0, 4).map((h) => (
                  <li key={h.lineup_id} className="flex items-center justify-between gap-2 py-2">
                    <Link to={`/match/${h.match_id}`} className="min-w-0 flex-1 truncate font-medium text-ink hover:text-pitch">
                      {h.home} {h.score_a}–{h.score_b} {h.away}
                    </Link>
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 font-mono font-bold ${ratingBadgeTone(h.computed.score)}`}>
                      {h.computed.score.toFixed(1)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {id === 'referee' && <Section title="Matchs à arbitrer"><Designations /></Section>}
      {id === 'camera' && <Section title="Avant de filmer"><CameraTips /></Section>}

      {id === 'organizer' && (
        <Section title="Mes compétitions" action={<Link to="/espaces" className="text-sm text-pitch">Tout voir</Link>}>
          {comps === null ? <div className="h-20 animate-pulse rounded-2xl bg-ink/5" aria-hidden /> : comps.length === 0 ? (
            <p className="card text-sm text-ink/65">Crée ta première compétition depuis « Compétitions » : tournoi, navétane ou ligue.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {comps.map((c) => (
                <li key={c.id}><Link to="/espaces" className="card flex items-center gap-3 transition hover:border-ink/20">
                  <Trophy className="h-5 w-5 text-teranga" aria-hidden />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium text-ink">{c.name}</span><span className="text-xs text-ink/55">{c.season ?? 'Saison en cours'}</span></span>
                  <ArrowRight className="h-4 w-4 text-ink/40" aria-hidden />
                </Link></li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {['coach', 'team_manager', 'club', 'player', 'general', 'camera'].includes(id) && (
        <Section title={id === 'player' ? 'Mon groupe / équipe' : 'Mes groupes & équipes'} action={<Link to="/espaces?creer=1" className="text-sm font-semibold text-pitch">+ Créer</Link>}>
          {teams === null ? <div className="h-20 animate-pulse rounded-2xl bg-ink/5" aria-hidden /> : teams.length === 0 ? (
            <div className="card flex flex-wrap items-center gap-3">
              <p className="flex-1 text-sm text-ink/65">{id === 'player' ? 'Tu n’as pas encore rejoint de groupe ou d’équipe.' : 'Crée ton groupe ou ton équipe pour obtenir son code à partager.'}</p>
              <Link to={id === 'player' ? '/demandes?onglet=rejoindre' : '/espaces?creer=1'} className="btn-ghost min-h-[44px] px-4 text-sm">
                {id === 'player' ? 'Rejoindre' : 'Créer un groupe / équipe'}
              </Link>
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">{teams.map((t) => <TeamCodeCard key={t.id} team={t} />)}</ul>
          )}
        </Section>
      )}

      {id === 'fan' && (
        <Section title="Équipes suivies" action={<Link to="/demandes?onglet=rejoindre" className="text-sm text-pitch">Ajouter</Link>}>
          {follows === null ? <div className="h-14 animate-pulse rounded-2xl bg-ink/5" aria-hidden /> : follows.length === 0 ? (
            <p className="card text-sm text-ink/65">Cherche l’équipe par son nom ou sa ville, puis touche le cœur.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {follows.map((t) => <li key={t.id} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-sm text-ink"><Heart className="h-3.5 w-3.5 text-alert" fill="currentColor" aria-hidden />{t.name}</li>)}
            </ul>
          )}
        </Section>
      )}

      {id !== 'recruiter' && (
        <Section
          title="Matchs"
          action={
            <div className="flex items-center gap-1.5">
              {([
                ['all', 'Tous'],
                ['upcoming', `À venir (${upcomingList.length})`],
                ['played', `Joués (${playedList.length})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMatchFilter(key)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    matchFilter === key ? 'bg-pitch text-white' : 'bg-ink/5 text-ink/70 hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
              <Link to="/matchs" className="ml-1 text-xs font-semibold text-pitch">Voir tout</Link>
            </div>
          }
        >
          <MatchList matches={filteredMatches} nowMs={nowMs} />
        </Section>
      )}

      {id === 'recruiter' && (
        <Section title="Comment ça marche">
          <ul className="grid gap-2 sm:grid-cols-3">
            {['Filtre par poste, âge et ville.', 'Regarde les clips, stats et notes /10 validés.', 'Contacte via le joueur ou son club.'].map((t, i) => (
              <li key={t} className="card text-sm text-ink/75"><span className="mb-1 block text-xs font-bold text-pitch">0{i + 1}</span>{t}</li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}
