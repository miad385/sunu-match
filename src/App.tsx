import { Suspense, lazy, useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { supabase } from './lib/supabase'
import { useApp } from './store'
import { startQueueWatcher } from './lib/upload'
import AdminBanner from './components/AdminBanner'
import InstallPwa from './components/InstallPwa'
import Home from './routes/Home'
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
const Invite = lazy(() => import('./routes/Invite'))
const AcceptInvite = lazy(() => import('./routes/AcceptInvite'))
const Admin = lazy(() => import('./routes/Admin'))

function Shell({ children }: { children: React.ReactNode }) {
  const { session, signOut } = useApp()
  const loc = useLocation()
  const [isSuper, setIsSuper] = useState(false)

  useEffect(() => {
    let active = true
    if (!session) { setIsSuper(false); return }
    void (async () => {
      const { data } = await supabase.from('platform_roles').select('role').eq('profile_id', session.user.id)
      if (active) setIsSuper((data ?? []).some((r) => (r as { role?: string }).role === 'super_admin'))
    })()
    return () => { active = false }
  }, [session])

  const navClass = (to: string) =>
    `rounded-full px-3 py-1.5 text-xs sm:text-sm font-medium transition-colors ${
      loc.pathname === to
        ? 'border border-pitch/45 bg-pitch/20 text-emerald-300'
        : 'text-white/70 hover:bg-white/5 hover:text-white'
    }`

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col lg:max-w-6xl">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-night/95 px-4 py-3 backdrop-blur">
        <Link to="/" className="flex items-center gap-2 font-extrabold tracking-tight text-white">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-pitch text-xs font-black text-white" aria-hidden>S</span>
          <span>SUNU&nbsp;MATCH</span>
        </Link>
        {session ? (
          <nav className="flex flex-wrap items-center gap-1.5">
            <Link to="/" className={navClass('/')}>Matchs</Link>
            <Link to="/espaces" className={navClass('/espaces')}>Espaces</Link>
            <Link to="/demo" className={navClass('/demo')}>Démo IA</Link>
            <Link to="/inviter" className={navClass('/inviter')}>Inviter</Link>
            {isSuper && <Link to="/admin" className={navClass('/admin')}>Admin</Link>}
            <button onClick={() => void signOut()} className="ml-1 rounded-full border border-white/10 px-3 py-1.5 text-xs sm:text-sm text-white/65 hover:bg-white/5 hover:text-white">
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
      <AdminBanner />
      {loc.pathname === '/' && <InstallPwa />}
      <main className="flex-1 px-4 py-5">{children}</main>
      <footer className="px-4 pb-6 pt-2 text-center text-[11px] text-white/35">
        Tous les prix sont indiqués hors taxes. Les statistiques sont produites automatiquement et
        affichent leur niveau de confiance.
        <div className="mt-1">Version PWA {import.meta.env.VITE_SUNU_BUILD}</div>
      </footer>
    </div>
  )
}

function Protected({ children, offline = false }: { children: React.ReactNode; offline?: boolean }) {
  const { session, loading, offlineOwnerId } = useApp()
  if (offline && !navigator.onLine && offlineOwnerId) return <>{children}</>
  if (loading) return <p className="text-white/50">Chargement…</p>
  if (!session) return <Navigate to="/login" replace />
  return <>{children}</>
}

export default function App() {
  const { init, session, offlineOwnerId } = useApp()
  const [online, setOnline] = useState(navigator.onLine)
  const { pathname } = useLocation()
  useEffect(() => {
    void init()
  }, [init])
  useEffect(() => startQueueWatcher(), [])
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
    pathname === '/demo'
  ) {
    return (
      <Suspense fallback={<p className="p-4 text-white/60">Chargement…</p>}>
        <PublicLanding />
      </Suspense>
    )
  }

  return (
    <Shell>
      <Suspense fallback={<p className="text-white/50">Chargement…</p>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/complexes/nouveau" element={<Protected><VenueMap /></Protected>} />
        <Route path="/match/nouveau" element={<Protected offline><NewMatch /></Protected>} />
        <Route path="/match/:id" element={<MatchPage />} />
        <Route path="/match/:id/rapport" element={<MatchReport />} />
        <Route path="/match/:id/filmer" element={<Protected offline><Record /></Protected>} />
        <Route path="/rejoindre" element={<Join />} />
        <Route path="/espaces" element={<Protected><Spaces /></Protected>} />
        <Route path="/inviter" element={<Protected><Invite /></Protected>} />
        <Route path="/inviter/:token" element={<AcceptInvite />} />
        <Route path="/admin" element={<Protected><Admin /></Protected>} />
        <Route path="*" element={<p className="text-white/60">Page introuvable.</p>} />
      </Routes>
      </Suspense>
    </Shell>
  )
}
