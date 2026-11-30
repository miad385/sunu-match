import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

/** Connexion par numéro de téléphone : c'est l'identifiant universel ici, bien plus que l'e-mail. */
export default function Login() {
  const [phone, setPhone] = useState('+221')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'phone' | 'code'>('phone')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nav = useNavigate()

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
    else nav('/', { replace: true })
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Connexion</h1>
      <p className="text-sm text-white/60">
        Ton numéro de téléphone sert d'identifiant. Nous ne le montrons jamais aux autres joueurs.
      </p>
      {step === 'phone' ? (
        <div className="card space-y-3">
          <label className="label" htmlFor="phone">Numéro de téléphone</label>
          <input
            id="phone"
            className="input"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+221 77 000 00 00"
          />
          <button className="btn-primary w-full" disabled={busy || phone.length < 8} onClick={() => void sendCode()}>
            {busy ? 'Envoi…' : 'Recevoir le code'}
          </button>
        </div>
      ) : (
        <div className="card space-y-3">
          <label className="label" htmlFor="code">Code reçu par SMS</label>
          <input
            id="code"
            className="input tracking-[0.3em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            placeholder="000000"
          />
          <button className="btn-primary w-full" disabled={busy || code.length < 4} onClick={() => void verify()}>
            {busy ? 'Vérification…' : 'Valider'}
          </button>
          <button className="text-sm text-white/50 underline" onClick={() => setStep('phone')}>
            Changer de numéro
          </button>
        </div>
      )}
      {error && <p className="text-sm text-alert">{error}</p>}
    </div>
  )
}
