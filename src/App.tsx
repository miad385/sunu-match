import { Suspense, lazy, useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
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
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-night/90 px-4 py-3 backdrop-blur">
        <Link to="/" className="flex items-center gap-2 font-extrabold tracking-tight">
          <span className="inline-block h-6 w-6 rounded bg-pitch" aria-hidden />
          SUNU&nbsp;MATCH
        </Link>
        {session ? (
          <nav className="flex items-center gap-4 text-sm">
            <Link to="/espaces" className="text-white/60 hover:text-white">Espaces</Link>
            <Link to="/inviter" className="text-white/60 hover:text-white">Inviter</Link>
            <button onClick={() => void signOut()} className="text-white/60 hover:text-white">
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

  if ((!session && (online || !offlineOwnerId) && pathname === '/') || pathname === '/tarifs' || pathname === '/roadmap') {
    return (
      <Suspense fallback={<p className="p-4 text-white/60">Chargement…</p>}>
        <PublicLanding />
        <p className="bg-night p-3 text-center text-xs text-white/60">Version PWA {import.meta.env.VITE_SUNU_BUILD}</p>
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
