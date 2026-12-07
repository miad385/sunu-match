import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { sanitizeNextPath } from '../lib/features'
import { supabase } from '../lib/supabase'

type Method = 'google' | 'email'

/**
 * Connexion par Google ou par lien magique e-mail (décision D-02).
 */
export default function Login() {
  const [method, setMethod] = useState<Method>('google')
  const [email, setEmail] = useState('')
  const [linkSent, setLinkSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [params] = useSearchParams()
  const next = sanitizeNextPath(params.get('next'))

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

  const tab = (m: Method, label: string) => (
    <button
      key={m}
      onClick={() => { setMethod(m); setLinkSent(false); setError(null) }}
      className={`min-h-[44px] flex-1 rounded-lg text-sm font-semibold ${
        method === m ? 'bg-pitch text-night' : 'bg-card text-white/60'
      }`}
    >
      {label}
    </button>
  )

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Connexion</h1>

      <div className="flex gap-2">
        {tab('google', 'Google')}
        {tab('email', 'E-mail')}
      </div>

      {method === 'google' && (
        <div className="card space-y-3">
          <p className="text-sm text-white/60">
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
            <p className="text-sm text-white/70">
              Lien envoyé à <strong>{email}</strong>. Ouvre-le sur ce téléphone : tu seras
              connecté·e directement.
            </p>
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

      {error && <p className="text-sm text-alert">{error}</p>}
    </div>
  )
}
