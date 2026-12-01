import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

type Method = 'google' | 'email' | 'phone'

/**
 * Connexion (docs/10) : Google et lien magique e-mail au premier plan ;
 * le SMS reste disponible mais dépend du choix de fournisseur (point
 * d'arrêt du sprint 2 — voir docs/10-authentification.md §3).
 */
export default function Login() {
  const [method, setMethod] = useState<Method>('google')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('+221')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'input' | 'code' | 'sent'>('input')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nav = useNavigate()
  const [params] = useSearchParams()
  const next = params.get('next') ?? '/'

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
    else setStep('sent')
  }

  async function sendCode() {
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithOtp({ phone })
    setBusy(false)
    if (error) setError(error.message)
    else setStep('code')
  }

  async function verify() {
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.verifyOtp({ phone, token: code, type: 'sms' })
    setBusy(false)
    if (error) setError(error.message)
    else nav(next, { replace: true })
  }

  const tab = (m: Method, label: string) => (
    <button
      key={m}
      onClick={() => { setMethod(m); setStep('input'); setError(null) }}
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
        {tab('phone', 'Téléphone')}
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
          {step === 'sent' ? (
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

      {method === 'phone' && (
        <div className="card space-y-3">
          <p className="text-xs text-white/40">
            La connexion par SMS sera activée avec le fournisseur retenu (décision en cours) —
            Google et l'e-mail fonctionnent déjà.
          </p>
          {step === 'code' ? (
            <>
              <label className="label" htmlFor="code">Code reçu par SMS</label>
              <input
                id="code"
                className="input min-h-[44px] tracking-[0.3em]"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
              />
              <button className="btn-primary w-full" disabled={busy || code.length < 4} onClick={() => void verify()}>
                {busy ? 'Vérification…' : 'Valider'}
              </button>
              <button className="text-sm text-white/50 underline" onClick={() => setStep('input')}>
                Changer de numéro
              </button>
            </>
          ) : (
            <>
              <label className="label" htmlFor="phone">Numéro de téléphone</label>
              <input
                id="phone"
                className="input min-h-[44px]"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+221 77 000 00 00"
              />
              <button
                className="btn-primary w-full"
                disabled={busy || phone.length < 8}
                onClick={() => void sendCode()}
              >
                {busy ? 'Envoi…' : 'Recevoir le code'}
              </button>
            </>
          )}
        </div>
      )}

      {error && <p className="text-sm text-alert">{error}</p>}
    </div>
  )
}
