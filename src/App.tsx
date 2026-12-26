import { Suspense, lazy, useEffect, useLayoutEffect, useState } from 'react'
import { pageTitle, routeTitle } from './hooks/usePageTitle'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useSuperAdmin } from './hooks/useSuperAdmin'
import { useApp } from './store'
import InstallPwa from './components/InstallPwa'
import { NotificationBell } from './components/NotificationBell'
import Home from './routes/Home'
import Welcome from './routes/Welcome'
import { ErrorBoundary } from './components/ErrorBoundary'
import { supportUrl } from './lib/support'
import { isOnboarded } from './lib/onboarding'
import Login from './routes/Login'
// Chargement à la demande : un visiteur qui arrive sur l'accueil en 3G ne doit
// pas télécharger l'écran de captation ni la page d'analyse.
const PublicLanding = lazy(() => import('./landing/PublicLanding'))
const VenueMap = lazy(() => import('./routes/VenueMap'))
const NewMatch = lazy(() => import('./routes/NewMatch'))
const Record = lazy(() => import('./routes/Record'))
const MatchPage = lazy(() => import('./routes/Match'))
const MatchReport = lazy(() => import('./routes/MatchReport'))
const Join = lazy(() => import('./routes/Join'))
const Spaces = lazy(() => import('./routes/Spaces'))
const Profile = lazy(() => import('./routes/Profile'))
const Recruiters = lazy(() => import('./routes/Recruiters'))
const Invite = lazy(() => import('./routes/Invite'))
const AcceptInvite = lazy(() => import('./routes/AcceptInvite'))
// Lot 5A : console chargée à la demande, uniquement pour un compte super_admin
// confirmé en base. Les comptes standards ne téléchargent jamais ce code.
const AdminBanner = lazy(() => import('./components/AdminBanner'))
const Admin = lazy(() => import('./routes/Admin'))
// Lot 6C : coque par espace (barre latérale, barre du bas, sélecteur d'espace).
import AppShell from './components/shell/AppShell'
import { readLastWorkspace } from './lib/workspaces'
const WorkspaceHome = lazy(() => import('./routes/WorkspaceHome'))
const Requests = lazy(() => import('./routes/Requests'))
const Equipment = lazy(() => import('./routes/Equipment'))
const MyStats = lazy(() => import('./routes/MyStats'))
const Squad = lazy(() => import('./routes/Squad'))
const PublicCompetition = lazy(() => import('./routes/PublicCompetition'))
const ClubHome = lazy(() => import('./routes/ClubHome'))
const RefereeHistory = lazy(() => import('./routes/RefereeHistory'))
const FanHome = lazy(() => import('./routes/FanHome'))

function Shell({ children }: { children: React.ReactNode }) {
  const { session, signOut } = useApp()
  const loc = useLocation()
  const { isSuperAdmin: isSuper } = useSuperAdmin()
  const help = supportUrl(loc.pathname)

  const isNavActive = (to: string) =>
    to === '/' ? loc.pathname === '/' : loc.pathname === to || loc.pathname.startsWith(to + '/')

  const navClass = (to: string) =>
    `rounded-full px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors ${
      isNavActive(to)
        ? 'border border-pitch/45 bg-pitch/20 text-emerald-300'
        : 'text-ink/70 hover:bg-ink/5 hover:text-ink'
    }`

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col lg:max-w-6xl">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-line bg-night/95 px-4 py-3 backdrop-blur">
        <Link to="/" className="flex shrink-0 items-center gap-2 font-extrabold tracking-tight text-ink">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-pitch text-xs font-black text-white" aria-hidden>S</span>
          <span>SUNU&nbsp;MATCH</span>
        </Link>
        {session ? (
          <nav aria-label="Navigation principale" className="flex items-center gap-1 whitespace-nowrap">
            <Link to="/" className={`hidden sm:inline-flex ${navClass('/')}`}>Matchs</Link>
            <Link
              to="/match/nouveau"
              className="hidden sm:inline-flex items-center gap-1 rounded-full bg-pitch px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110"
            >
              <span>+ Nouveau</span>
            </Link>
            <Link to="/espaces" className={`hidden sm:inline-flex ${navClass('/espaces')}`}>Espaces</Link>
            <Link to="/recruteurs" className={`hidden lg:inline-flex ${navClass('/recruteurs')}`}>Recruteurs</Link>
            <Link to="/profil" className={`hidden sm:inline-flex ${navClass('/profil')}`}>Profil</Link>
            <Link to="/demo" className={`hidden md:inline-flex ${navClass('/demo')}`}>Démo IA</Link>
            <Link to="/inviter" className={`hidden lg:inline-flex ${navClass('/inviter')}`}>Inviter</Link>
            {isSuper && <Link to="/admin" className={`hidden sm:inline-flex ${navClass('/admin')}`}>Admin</Link>}
            <NotificationBell userId={session.user.id} />
            <button onClick={() => void signOut()} className="ml-0.5 rounded-full border border-ink/10 px-2.5 py-1.5 text-xs text-ink/65 hover:bg-ink/5 hover:text-ink">
              Déconnexion
            </button>
          </nav>
        ) : (
          loc.pathname !== '/login' && (
            <Link to="/login" className="text-sm text-pitch">
              Se connecter
            </Link>
          )
        )}
      </header>
      {isSuper && (
        <Suspense fallback={null}>
          <AdminBanner />
        </Suspense>
      )}
      {loc.pathname === '/' && <InstallPwa />}
      <main className="flex-1 px-4 py-5 pb-24 sm:pb-6"><ErrorBoundary key={loc.pathname}>{children}</ErrorBoundary></main>
      <footer className="px-4 pb-24 pt-2 text-center text-xs text-ink/60 sm:pb-6">
        Tous les prix sont indiqués hors taxes. Les statistiques sont produites automatiquement et
        affichent leur niveau de confiance.
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4">
          {help && <a href={help} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center underline underline-offset-4">Aide &amp; retour alpha</a>}
          <a href="/confidentialite" className="inline-flex min-h-[44px] items-center underline underline-offset-4">Confidentialité</a>
          <a href="/mentions-legales" className="inline-flex min-h-[44px] items-center underline underline-offset-4">Mentions légales</a>
        </div>
        <div className="mt-1">Version PWA {import.meta.env.VITE_SUNU_BUILD}</div>
      </footer>
      {session && (
        <nav
          aria-label="Navigation mobile"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-line bg-night/95 px-2 py-2 backdrop-blur sm:hidden"
        >
          <Link to="/" className={`flex flex-col items-center rounded-xl px-2.5 py-1 text-xs ${isNavActive('/') ? 'text-pitch font-semibold' : 'text-ink/65'}`}>
            <span>Matchs</span>
          </Link>
          <Link to="/espaces" className={`flex flex-col items-center rounded-xl px-2.5 py-1 text-xs ${isNavActive('/espaces') ? 'text-pitch font-semibold' : 'text-ink/65'}`}>
            <span>Espaces</span>
          </Link>
          <Link to="/match/nouveau" className="rounded-full bg-pitch px-3.5 py-1.5 text-xs font-bold text-white shadow">
            + Match
          </Link>
          <Link to="/demo" className={`flex flex-col items-center rounded-xl px-2.5 py-1 text-xs ${isNavActive('/demo') ? 'text-pitch font-semibold' : 'text-ink/65'}`}>
            <span>Démo IA</span>
          </Link>
          <Link to="/profil" className={`flex flex-col items-center rounded-xl px-2.5 py-1 text-xs ${isNavActive('/profil') ? 'text-pitch font-semibold' : 'text-ink/65'}`}>
            <span>Profil</span>
          </Link>
          {isSuper && (
            <Link to="/admin" className={`flex flex-col items-center rounded-xl px-2.5 py-1 text-xs ${isNavActive('/admin') ? 'text-pitch font-semibold' : 'text-ink/65'}`}>
              <span>Admin</span>
            </Link>
          )}
        </nav>
      )}
    </div>
  )
}

/** Page introuvable : un lien sûr pour repartir, jamais une impasse. */
function NotFound() {
  return (
    <div className="mx-auto max-w-md space-y-3 py-10 text-center">
      <h1 className="text-xl font-bold">Page introuvable</h1>
      <p className="text-ink/80">Ce lien n’existe pas ou a été déplacé. Si on t’a envoyé un code de match, saisis-le ici.</p>
      <div className="flex flex-col gap-2">
        <Link to="/" className="btn-primary min-h-[48px]">Retour à l’accueil</Link>
        <Link to="/rejoindre" className="btn-ghost min-h-[48px]">J’ai un code de match</Link>
      </div>
    </div>
  )
}

/** N'affiche la console qu'à un super admin confirmé ; les autres reviennent à l'accueil. */
function AdminGate({ children }: { children: React.ReactNode }) {
  const { isSuperAdmin, ready } = useSuperAdmin()
  if (isSuperAdmin) return <>{children}</>
  if (!ready) return <p className="text-ink/50">Vérification des droits…</p>
  return <Navigate to="/" replace />
}

function Protected({ children, offline = false }: { children: React.ReactNode; offline?: boolean }) {
  const { session, loading, offlineOwnerId } = useApp()
  const loc = useLocation()
  if (offline && !navigator.onLine && offlineOwnerId) return <>{children}</>
  if (loading) return <p className="text-ink/70">Chargement…</p>
  // Retour à la page demandée après connexion (audit alpha).
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  return <>{children}</>
}

/** Accueil connecté : la première fois, l'inscription guidée passe avant la liste des matchs. */
function HomeGate() {
  const { session } = useApp()
  if (session && !isOnboarded(session)) return <Navigate to="/bienvenue" replace />
  // Connecté : on ouvre le dernier espace utilisé (le sélecteur corrige s'il n'est plus permis).
  if (session) return <Navigate to={`/e/${readLastWorkspace() ?? 'general'}`} replace />
  return <Home />
}

export default function App() {
  const { init, session, offlineOwnerId } = useApp()
  const [online, setOnline] = useState(navigator.onLine)
  const { pathname } = useLocation()
  useEffect(() => {
    void init()
  }, [init])
  // Titre d'onglet par route ; en layout effect pour qu'une page puisse le préciser ensuite.
  useLayoutEffect(() => {
    const t = routeTitle(pathname, Boolean(session))
    if (t) document.title = pageTitle(t)
  }, [pathname, session])
  useEffect(() => {
    if (!session && !offlineOwnerId) return
    let cancelled = false
    let stop: (() => void) | undefined
    void import('./lib/upload').then((m) => {
      if (!cancelled) stop = m.startQueueWatcher()
    })
    return () => {
      cancelled = true
      stop?.()
    }
  }, [session, offlineOwnerId])
  useEffect(() => {
    const refresh = () => setOnline(navigator.onLine)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => { window.removeEventListener('online', refresh); window.removeEventListener('offline', refresh) }
  }, [])

  if (
    (!session && (online || !offlineOwnerId) && pathname === '/') ||
    pathname === '/tarifs' ||
    pathname === '/roadmap' ||
    pathname === '/mentions-legales' ||
    pathname === '/confidentialite' ||
    pathname === '/demo'
  ) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<p className="p-4 text-ink/60">Chargement…</p>}>
          <PublicLanding />
        </Suspense>
      </ErrorBoundary>
    )
  }

  // Connecté : coque par espace ; visiteur ou hors ligne sans session : coque simple.
  const Frame = session ? AppShellFrame : Shell
  return (
    <Frame>
      <Suspense fallback={<p className="text-ink/50">Chargement…</p>}>
      <Routes>
        <Route path="/" element={<HomeGate />} />
        <Route path="/bienvenue" element={<Protected><Welcome /></Protected>} />
        <Route path="/e/:space" element={<Protected><WorkspaceHome /></Protected>} />
        <Route path="/matchs" element={<Protected offline><Home /></Protected>} />
        <Route path="/demandes" element={<Protected><Requests /></Protected>} />
        <Route path="/materiel" element={<Equipment />} />
        <Route path="/mes-stats" element={<Protected><MyStats /></Protected>} />
        <Route path="/effectif" element={<Protected><Squad /></Protected>} />
        <Route path="/c/:slug" element={<PublicCompetition />} />
        <Route path="/club" element={<Protected><ClubHome /></Protected>} />
        <Route path="/arbitrage" element={<Protected><RefereeHistory /></Protected>} />
        <Route path="/suivi" element={<Protected><FanHome /></Protected>} />
        <Route path="/login" element={<Login />} />
        <Route path="/complexes/nouveau" element={<Protected><VenueMap /></Protected>} />
        <Route path="/match/nouveau" element={<Protected offline><NewMatch /></Protected>} />
        <Route path="/match/:id" element={<MatchPage />} />
        <Route path="/match/:id/rapport" element={<MatchReport />} />
        <Route path="/match/:id/filmer" element={<Protected offline><Record /></Protected>} />
        <Route path="/rejoindre" element={<Join />} />
        <Route path="/espaces" element={<Protected><Spaces /></Protected>} />
        <Route path="/groupe/:teamId" element={<Protected><Spaces /></Protected>} />
        <Route path="/equipe/:teamId" element={<Protected><Spaces /></Protected>} />
        <Route path="/recruteurs" element={<Protected><Recruiters /></Protected>} />
        <Route path="/profil" element={<Protected><Profile /></Protected>} />
        <Route path="/inviter" element={<Protected><Invite /></Protected>} />
        <Route path="/inviter/:token" element={<AcceptInvite />} />
        <Route
          path="/admin/:section?"
          element={<Protected><AdminGate><Admin /></AdminGate></Protected>}
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
    </Frame>
  )
}

/** Coque connectée + bannière super admin + limite d'erreur par page. */
function AppShellFrame({ children }: { children: React.ReactNode }) {
  const { isSuperAdmin } = useSuperAdmin()
  const loc = useLocation()
  return (
    <AppShell>
      {/* Dans la console, l'en-tête porte déjà le mode admin : pas de bannière en double. */}
      {isSuperAdmin && !loc.pathname.startsWith('/admin') && (
        <Suspense fallback={null}>
          <div className="mb-5"><AdminBanner /></div>
        </Suspense>
      )}
      <ErrorBoundary key={loc.pathname}>{children}</ErrorBoundary>
    </AppShell>
  )
}
