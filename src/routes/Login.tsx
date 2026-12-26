import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { sanitizeNextPath } from '../lib/features'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'

const BENEFITS = [
  { title: 'Vidéo et stats de ton match', text: 'Score, tirs, passes, xG et temps forts, sans matériel spécial.' },
  { title: 'Gratuit pour commencer', text: '2 matchs analysés par mois, sans carte bancaire.' },
  { title: 'Tes données restent à toi', text: 'Rien n’est publié sans ta validation. Aucune reconnaissance faciale.' },
]

type Method = 'google' | 'email'

/**
 * Connexion par Google ou par lien magique e-mail (décision D-02).
 */
export default function Login() {
  const [method, setMethod] = useState<Method>('google')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [linkSent, setLinkSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [params] = useSearchParams()
  const next = sanitizeNextPath(params.get('next'))
  const session = useApp((state) => state.session)
  const navigate = useNavigate()
  // Déjà connecté : on file directement vers la page demandée (audit UX).
  useEffect(() => {
    if (session) navigate(next, { replace: true })
  }, [session, next, navigate])
  const forMatch = next.startsWith('/match/')

  async function signInGoogle() {
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${next}` },
    })
    setBusy(false)
    if (error) setError(error.message)
  }

  async function sendMagicLink() {
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}${next}` },
    })
    setBusy(false)
    if (error) setError(error.message)
    else setLinkSent(true)
  }

  /** Permet de valider le code reçu par e-mail (pratique sur un téléphone caméra sans Gmail). */
  async function verifyCode() {
    const clean = otp.trim()
    if (!clean) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: clean,
      type: 'email',
    })
    setBusy(false)
    if (error) setError(error.message)
  }

  // Onglet choisi : fond clair + soulignement vert ; le vert plein reste au bouton d'action.
  const tab = (m: Method, label: string) => (
    <button
      key={m}
      type="button"
      role="tab"
      aria-selected={method === m}
      onClick={() => { setMethod(m); setLinkSent(false); setError(null) }}
      className={`min-h-[44px] flex-1 rounded-lg border-b-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pitch ${
        method === m ? 'border-pitch bg-ink/10 text-ink' : 'border-transparent text-ink/70 hover:text-ink'
      }`}
    >
      {label}
    </button>
  )

  return (
    <div className="grid gap-8 py-4 lg:grid-cols-2 lg:items-center lg:py-12">
    <aside className="order-2 space-y-4 lg:order-1">
      <p className="text-sm font-semibold uppercase tracking-wide text-ok">SUNU MATCH</p>
      <p className="hidden text-3xl font-extrabold leading-tight lg:block">Ton match. Tes stats. Ta légende.</p>
      <ul className="space-y-3">
        {BENEFITS.map((b) => (
          <li key={b.title} className="flex gap-3">
            <span aria-hidden="true" className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pitch/20 text-sm text-pitch">✓</span>
            <span>
              <span className="block font-semibold text-ink">{b.title}</span>
              <span className="block text-sm text-ink/70">{b.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </aside>
    <div className="order-1 space-y-4 lg:order-2">
      <h1 className="text-2xl font-bold">Connexion</h1>
      {forMatch && <p className="text-ink/80">Connecte-toi pour voir ce match : tu y reviendras automatiquement.</p>}

      <div role="tablist" aria-label="Mode de connexion" className="flex gap-2 rounded-xl border border-line bg-night p-1">
        {tab('google', 'Google')}
        {tab('email', 'E-mail')}
      </div>

      {method === 'google' && (
        <div className="card space-y-3">
          <p className="text-sm text-ink/70">
            Un seul bouton, aucun mot de passe à retenir. Ton nom et ta photo Google
            sont repris dans ton profil joueur.
          </p>
          <button className="btn-primary w-full" disabled={busy} onClick={() => void signInGoogle()}>
            {busy ? 'Redirection…' : 'Continuer avec Google'}
          </button>
        </div>
      )}

      {method === 'email' && (
        <div className="card space-y-3">
          {linkSent ? (
            <div className="space-y-3">
              <p className="text-sm text-ink/70">
                Lien et code envoyés à <strong>{email}</strong>. Ouvre le lien sur ce téléphone,
                ou saisis le code reçu ci-dessous (pratique sur un téléphone caméra).
              </p>
              <label className="label" htmlFor="otp-code">Code à 6 chiffres (si affiché dans l’e-mail)</label>
              <input
                id="otp-code"
                className="input min-h-[44px] tracking-widest"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                placeholder="123456"
              />
              <button
                type="button"
                className="btn-primary w-full"
                disabled={busy || otp.trim().length < 6}
                onClick={() => void verifyCode()}
              >
                {busy ? 'Vérification…' : 'Valider le code'}
              </button>
              <button
                type="button"
                className="btn-ghost w-full text-xs"
                onClick={() => { setLinkSent(false); setOtp(''); setError(null) }}
              >
                Renvoyer ou changer d’adresse
              </button>
            </div>
          ) : (
            <>
              <label className="label" htmlFor="email">Adresse e-mail</label>
              <input
                id="email"
                className="input min-h-[44px]"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="toi@exemple.com"
              />
              <button
                className="btn-primary w-full"
                disabled={busy || !email.includes('@')}
                onClick={() => void sendMagicLink()}
              >
                {busy ? 'Envoi…' : 'Recevoir le lien magique'}
              </button>
            </>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-alert">{error}</p>}
    </div>
    </div>
  )
}
