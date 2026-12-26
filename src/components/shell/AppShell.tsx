/**
 * Coque de l'application connectée (lot 6C) : barre latérale à partir de 1024 px,
 * barre du bas sur téléphone (4 rubriques + « Plus »), sélecteur d'espace par rôle.
 * Chaque espace n'affiche que ses rubriques ; le choix est mémorisé et porté par l'URL /e/<espace>.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  Building2, ChevronsUpDown, ClipboardList, Flag, Heart, Home, Inbox, LogOut, Menu, Plus, Search,
  Share2, Shield, Trophy, User, Users, Video, X, type LucideIcon, CalendarDays, Ruler, Cpu, UserCog, BarChart3,
} from 'lucide-react'
import { useApp } from '../../store'
import { useSuperAdmin } from '../../hooks/useSuperAdmin'
import { personasOf } from '../../lib/onboarding'
import {
  WORKSPACES, activeNavTo, availableWorkspaces, bottomNav, pickWorkspace, rememberWorkspace,
  type NavIcon, type WorkspaceId,
} from '../../lib/workspaces'
import { fetchInbox, inboxBadge } from '../../services/ecosystemService'
import { myTeams, scopeLabels, type ManagedTeam } from '../../services/dashboardService'
import { NotificationBell } from '../NotificationBell'
import { ThemeSwitch } from '../ui/ThemeSwitch'
import { PersonaIcon } from '../ui/PersonaIcon'
import type { Persona } from '../../lib/onboarding'

const ICONS: Record<NavIcon, LucideIcon> = {
  home: Home, matches: CalendarDays, plus: Plus, users: Users, inbox: Inbox, search: Search, trophy: Trophy,
  flag: Flag, video: Video, building: Building2, heart: Heart, user: User, shield: Shield, share: Share2,
  clipboard: ClipboardList, ruler: Ruler, cpu: Cpu, usercog: UserCog, chart: BarChart3,
}

/** Espace courant : lu dans l'URL /e/<espace>, sinon le dernier utilisé. */
export function useWorkspace() {
  const { session } = useApp()
  const { isSuperAdmin } = useSuperAdmin()
  const { pathname } = useLocation()
  const available = useMemo(() => availableWorkspaces(personasOf(session), isSuperAdmin), [session, isSuperAdmin])
  const fromUrl = /^\/e\/([a-z_]+)/.exec(pathname)?.[1] ?? (pathname.startsWith('/admin') ? 'admin' : null)
  const current = pickWorkspace(available, fromUrl, pathname)
  useEffect(() => { rememberWorkspace(current) }, [current])
  return { current, available }
}

function WorkspaceGlyph({ id, className }: { id: WorkspaceId; className?: string }) {
  if (id === 'admin') return <Shield className={className} aria-hidden />
  if (id === 'general') return <Home className={className} aria-hidden />
  return <PersonaIcon persona={id as Persona} className={className} />
}

/** Pastille du nombre de demandes à traiter, rafraîchie au focus et toutes les 60 s. */
function useInboxBadge(enabled: boolean): number {
  const [count, setCount] = useState(0)
  const { pathname } = useLocation()
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const load = () => void fetchInbox().then((i) => { if (alive) setCount(inboxBadge(i)) })
    load()
    window.addEventListener('focus', load)
    const t = window.setInterval(load, 60_000)
    return () => { alive = false; window.removeEventListener('focus', load); window.clearInterval(t) }
  }, [enabled, pathname])
  return count
}

function Badge({ n }: { n: number }) {
  if (!n) return null
  return (
    <span className="ml-auto inline-flex min-w-[20px] items-center justify-center rounded-full bg-alert px-1.5 text-[11px] font-bold leading-5 text-white">
      {n > 9 ? '9+' : n}
      <span className="sr-only"> en attente</span>
    </span>
  )
}

/** Sélecteur d'espace : liste déroulante accessible au clavier (Échap ferme). */
function WorkspaceSwitcher({ current, available, compact = false, scopes = {} }: { current: WorkspaceId; available: WorkspaceId[]; compact?: boolean; scopes?: Partial<Record<string, string>> }) {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onClick = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onClick) }
  }, [open])
  const ws = WORKSPACES[current]
  const single = available.length < 2
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={single}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex w-full min-h-[44px] items-center gap-2.5 rounded-xl border border-line bg-card px-3 py-2 text-left transition hover:border-ink/20 disabled:cursor-default ${compact ? 'max-w-[220px]' : ''}`}
      >
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-pitch/15 text-pitch">
          <WorkspaceGlyph id={current} className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-ink">{ws.label}</span>
          {!compact && <span className="block truncate text-xs text-ink/60">{scopes[current] ?? ws.hint}</span>}
        </span>
        {!single && <ChevronsUpDown className="h-4 w-4 shrink-0 text-ink/50" aria-hidden />}
      </button>
      {open && (
        <ul role="listbox" aria-label="Changer d’espace" className="sm-enter absolute left-0 right-0 z-50 mt-1.5 min-w-[240px] overflow-hidden rounded-xl border border-line bg-card p-1 shadow-xl">
          {available.map((id) => (
            <li key={id} role="option" aria-selected={id === current}>
              <button
                type="button"
                onClick={() => { setOpen(false); rememberWorkspace(id); navigate(id === 'admin' ? '/admin' : `/e/${id}`) }}
                className={`flex w-full min-h-[44px] items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition ${id === current ? 'bg-pitch/10 text-ink' : 'text-ink/80 hover:bg-ink/5'}`}
              >
                <WorkspaceGlyph id={id} className="h-4 w-4 text-pitch" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{WORKSPACES[id].label}</span>
                  <span className="block truncate text-xs text-ink/55">{scopes[id] ?? WORKSPACES[id].hint}</span>
                </span>
              </button>
            </li>
          ))}
          <li className="mt-1 border-t border-line pt-1">
            <Link to="/bienvenue" onClick={() => setOpen(false)} className="flex min-h-[40px] items-center gap-2 rounded-lg px-2.5 text-xs text-ink/65 hover:bg-ink/5">
              <Plus className="h-3.5 w-3.5" aria-hidden /> Ajouter un rôle
            </Link>
          </li>
        </ul>
      )}
    </div>
  )
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { session, signOut } = useApp()
  const { pathname, search } = useLocation()
  const { current, available } = useWorkspace()
  const ws = WORKSPACES[current]
  const active = activeNavTo(ws.nav, pathname, search)
  const badge = useInboxBadge(Boolean(session))
  const [moreOpen, setMoreOpen] = useState(false)
  const [scopes, setScopes] = useState<Partial<Record<string, string>>>({})
  const [quickTeams, setQuickTeams] = useState<ManagedTeam[]>([])
  const uidForScopes = session?.user.id
  useEffect(() => {
    if (!uidForScopes) return
    void scopeLabels(uidForScopes).then(setScopes).catch(() => undefined)
    void myTeams(uidForScopes).then(setQuickTeams).catch(() => undefined)
  }, [uidForScopes, pathname])
  const mainRef = useRef<HTMLElement>(null)
  const { main, more } = bottomNav(ws.nav)

  // Au changement de page : fermer « Plus » et placer le focus sur le contenu (lecteurs d'écran).
  useEffect(() => {
    setMoreOpen(false)
    mainRef.current?.focus({ preventScroll: true })
  }, [pathname, search])

  if (!session) return null
  const userId = session.user.id
  const isActive = (to: string) => active === to

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_1fr]">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">
        Aller au contenu
      </a>

      {/* Barre latérale PC-First (≥1024 px) */}
      <aside aria-label="Navigation de l’espace" className="sticky top-0 hidden h-dvh flex-col gap-3 border-r border-line bg-card/60 px-3 py-4 lg:flex">
        <Link to={`/e/${current === 'admin' ? 'general' : current}`} className="flex items-center gap-2 px-2 font-extrabold tracking-tight text-ink">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-pitch text-xs font-black text-white" aria-hidden>S</span>
          SUNU&nbsp;MATCH
        </Link>
        <Link
          to="/match/nouveau"
          className="btn-primary min-h-[44px] w-full justify-center gap-2 text-sm shadow-sm"
        >
          <Plus className="h-4 w-4" aria-hidden /> Nouveau match
        </Link>
        <WorkspaceSwitcher current={current} available={available} scopes={scopes} />
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto pr-0.5">
          {ws.nav.map((item) => {
            const Icon = ICONS[item.icon]
            const on = isActive(item.to)
            return (
              <Link
                key={item.to + item.label}
                to={item.to}
                aria-current={on ? 'page' : undefined}
                className={`group flex min-h-[42px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${on ? 'bg-pitch/15 text-ink' : 'text-ink/70 hover:bg-ink/5 hover:text-ink'}`}
              >
                <Icon className={`h-[18px] w-[18px] shrink-0 ${on ? 'text-pitch' : 'text-ink/50 group-hover:text-ink/80'}`} aria-hidden />
                <span className="truncate">{item.label}</span>
                {item.inbox && <Badge n={badge} />}
              </Link>
            )
          })}

          {/* Accès direct 1 clic aux groupes & équipes (ex. SN Boys) + Terrains */}
          <div className="mt-3 space-y-1 border-t border-line/70 pt-3">
            <div className="flex items-center justify-between px-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink/50">Mes groupes & équipes</span>
              <Link to="/espaces?creer=1" className="text-xs font-semibold text-pitch hover:underline" title="Créer un groupe ou une équipe">+ Créer</Link>
            </div>
            {quickTeams.length > 0 ? (
              quickTeams.map((t) => {
                const target = `/groupe/${t.id}`
                const on = pathname === target || pathname === `/equipe/${t.id}`
                return (
                  <Link
                    key={t.id}
                    to={target}
                    aria-current={on ? 'page' : undefined}
                    className={`flex min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-sm transition ${on ? 'bg-pitch/15 font-semibold text-ink' : 'text-ink/75 hover:bg-ink/5 hover:text-ink'}`}
                  >
                    {t.logo_url ? (
                      <img src={t.logo_url} alt="" className="h-5 w-5 shrink-0 rounded-md object-cover" />
                    ) : (
                      <Users className={`h-4 w-4 shrink-0 ${on ? 'text-pitch' : 'text-ink/50'}`} aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate">{t.name}</span>
                    <span className="shrink-0 rounded-full bg-ink/10 px-1.5 py-0.5 text-[10px] text-ink/60">
                      {t.kind === 'adhoc' ? 'Groupe' : 'Équipe'}
                    </span>
                  </Link>
                )
              })
            ) : (
              <Link to="/espaces?creer=1" className="flex min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-xs text-ink/60 hover:bg-ink/5 hover:text-ink">
                <Plus className="h-4 w-4 text-pitch" aria-hidden /> Créer mon premier groupe
              </Link>
            )}
            <Link
              to="/complexes/nouveau"
              aria-current={pathname === '/complexes/nouveau' ? 'page' : undefined}
              className={`flex min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-sm transition ${pathname === '/complexes/nouveau' ? 'bg-pitch/15 font-semibold text-ink' : 'text-ink/70 hover:bg-ink/5 hover:text-ink'}`}
            >
              <Ruler className="h-4 w-4 shrink-0 text-ink/50" aria-hidden />
              <span className="truncate">Terrains & complexes</span>
            </Link>
          </div>
        </nav>
        <div className="space-y-2 border-t border-line pt-3">
          <ThemeSwitch block />
          <button onClick={() => void signOut()} className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-3 text-xs text-ink/60 hover:bg-ink/5 hover:text-ink">
            <LogOut className="h-4 w-4" aria-hidden /> Déconnexion
          </button>
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        {/* En-tête Mobile-First : sélecteur compact, accès rapide + Match et cloche */}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-night/90 px-4 py-2.5 backdrop-blur lg:justify-end lg:px-8">
          <div className="min-w-0 flex-1 lg:hidden">
            <WorkspaceSwitcher current={current} available={available} compact scopes={scopes} />
          </div>
          <Link to="/match/nouveau" className="btn-primary min-h-[38px] px-3 py-1.5 text-xs lg:hidden">
            <Plus className="h-3.5 w-3.5" aria-hidden /> Match
          </Link>
          <NotificationBell userId={userId} />
        </header>

        <main id="contenu" ref={mainRef} tabIndex={-1} className="mx-auto w-full max-w-3xl flex-1 px-4 py-5 pb-28 outline-none lg:max-w-5xl lg:px-8 lg:pb-10">
          {children}
        </main>

        {/* Barre du bas (téléphone) : 4 rubriques + « Plus » */}
        <nav aria-label="Navigation mobile" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-night/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          <ul className="mx-auto flex max-w-lg items-stretch justify-around px-1">
            {main.map((item) => {
              const Icon = ICONS[item.icon]
              const on = isActive(item.to)
              return (
                <li key={item.to + item.label} className="flex-1">
                  <Link
                    to={item.to}
                    aria-current={on ? 'page' : undefined}
                    className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${on ? 'text-pitch' : 'text-ink/60'}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden />
                    <span className="max-w-[76px] truncate">{item.short ?? item.label}</span>
                    {item.inbox && badge > 0 && (
                      <span className="absolute right-[22%] top-1.5 h-2 w-2 rounded-full bg-alert" aria-label={`${badge} en attente`} />
                    )}
                  </Link>
                </li>
              )
            })}
            <li className="flex-1">
              <button
                type="button"
                onClick={() => setMoreOpen(true)}
                aria-expanded={moreOpen}
                className="flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-ink/60"
              >
                <span className="relative">
                  <Menu className="h-5 w-5" aria-hidden />
                  {badge > 0 && more.some((m) => m.inbox) && <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-alert" aria-label={`${badge} en attente`} />}
                </span>
                Plus
              </button>
            </li>
          </ul>
        </nav>

        {/* Feuille « Plus » : rubriques restantes, thème, déconnexion */}
        {moreOpen && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Plus d’options">
            <button type="button" aria-label="Fermer" className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={() => setMoreOpen(false)} />
            <div className="sm-sheet absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl border-t border-line bg-card px-4 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-3">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-semibold text-ink">{ws.label}</span>
                <button type="button" onClick={() => setMoreOpen(false)} className="inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-ink/5" aria-label="Fermer">
                  <X className="h-5 w-5" aria-hidden />
                </button>
              </div>
              {/* Accès direct 1 clic aux groupes & équipes sur mobile (ex. SN Boys) */}
              <div className="mb-3 space-y-1 border-b border-line pb-3">
                <div className="flex items-center justify-between px-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink/55">Mes groupes & équipes</span>
                  <Link to="/espaces?creer=1" className="text-xs font-semibold text-pitch">+ Créer</Link>
                </div>
                {quickTeams.map((t) => (
                  <Link key={t.id} to={`/groupe/${t.id}`} className="flex min-h-[46px] items-center gap-3 rounded-xl px-3 text-sm font-medium text-ink hover:bg-ink/5">
                    {t.logo_url ? (
                      <img src={t.logo_url} alt="" className="h-6 w-6 rounded-md object-cover" />
                    ) : (
                      <Users className="h-5 w-5 text-pitch" aria-hidden />
                    )}
                    <span className="flex-1 truncate">{t.name}</span>
                    <span className="rounded-full bg-ink/10 px-2 py-0.5 text-[11px] text-ink/60">
                      {t.kind === 'adhoc' ? 'Groupe' : 'Équipe'}
                    </span>
                  </Link>
                ))}
                {quickTeams.length === 0 && (
                  <Link to="/espaces?creer=1" className="flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm text-ink/70 hover:bg-ink/5">
                    <Plus className="h-5 w-5 text-pitch" aria-hidden /> Créer mon premier groupe
                  </Link>
                )}
              </div>
              <ul className="space-y-0.5">
                {more.map((item) => {
                  const Icon = ICONS[item.icon]
                  return (
                    <li key={item.to + item.label}>
                      <Link to={item.to} className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-sm text-ink hover:bg-ink/5">
                        <Icon className="h-5 w-5 text-ink/55" aria-hidden /> {item.label}
                        {item.inbox && <Badge n={badge} />}
                      </Link>
                    </li>
                  )
                })}
                <li>
                  <Link to="/complexes/nouveau" className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-sm text-ink hover:bg-ink/5">
                    <Ruler className="h-5 w-5 text-ink/55" aria-hidden /> Terrains & complexes
                  </Link>
                </li>
                <li>
                  <Link to="/materiel" className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 text-sm text-ink hover:bg-ink/5">
                    <Video className="h-5 w-5 text-ink/55" aria-hidden /> Guide 2–3 téléphones
                  </Link>
                </li>
              </ul>
              <div className="mt-4 space-y-3 border-t border-line pt-4">
                <ThemeSwitch block />
                <button onClick={() => void signOut()} className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-sm text-bad hover:bg-bad/10">
                  <LogOut className="h-4 w-4" aria-hidden /> Déconnexion
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
