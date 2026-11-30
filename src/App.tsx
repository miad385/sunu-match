import { Suspense, lazy, useEffect } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useApp } from './store'
import { startQueueWatcher } from './lib/upload'
import Home from './routes/Home'
import Login from './routes/Login'
// Chargement à la demande : un visiteur qui arrive sur l'accueil en 3G ne doit
// pas télécharger l'écran de captation ni la page d'analyse.
const NewMatch = lazy(() => import('./routes/NewMatch'))
const Record = lazy(() => import('./routes/Record'))
const MatchPage = lazy(() => import('./routes/Match'))
const Join = lazy(() => import('./routes/Join'))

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
          <button onClick={() => void signOut()} className="text-sm text-white/60 hover:text-white">
            Déconnexion
          </button>
        ) : (
          loc.pathname !== '/login' && (
            <Link to="/login" className="text-sm text-pitch">
              Se connecter
            </Link>
          )
        )}
      </header>
      <main className="flex-1 px-4 py-5">{children}</main>
      <footer className="px-4 pb-6 pt-2 text-center text-[11px] text-white/35">
        Tous les prix sont indiqués hors taxes. Les statistiques sont produites automatiquement et
        affichent leur niveau de confiance.
      </footer>
    </div>
  )
}

function Protected({ children }: { children: React.ReactNode }) {
  const { session, loading } = useApp()
  if (loading) return <p className="text-white/50">Chargement…</p>
  if (!session) return <Navigate to="/login" replace />
  return <>{children}</>
}

export default function App() {
  const { init, wifiOnly } = useApp()
  useEffect(() => {
    void init()
  }, [init])
  useEffect(() => startQueueWatcher({ wifiOnly }), [wifiOnly])

  return (
    <Shell>
      <Suspense fallback={<p className="text-white/50">Chargement…</p>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/match/nouveau" element={<Protected><NewMatch /></Protected>} />
        <Route path="/match/:id" element={<MatchPage />} />
        <Route path="/match/:id/filmer" element={<Protected><Record /></Protected>} />
        <Route path="/rejoindre" element={<Join />} />
        <Route path="*" element={<p className="text-white/60">Page introuvable.</p>} />
      </Routes>
      </Suspense>
    </Shell>
  )
}
