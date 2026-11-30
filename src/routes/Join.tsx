import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

/**
 * Rattachement par code. La lecture passe par la fonction match_by_code() et non
 * par une politique RLS : une politique « visible par lien » laisserait fuiter
 * la liste de tous les matchs partagés par lien de la plateforme.
 */
export default function Join() {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()

  async function go() {
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('match_by_code', { p_code: code.trim().toUpperCase() })
    setBusy(false)
    const match = Array.isArray(data) ? data[0] : data
    if (error || !match) setError('Aucun match ne correspond à ce code.')
    else nav(`/match/${match.id}`)
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Rejoindre un match</h1>
      <p className="text-sm text-white/60">Saisis le code affiché par l'organisateur, ou scanne son QR code.</p>
      <div className="card space-y-3">
        <input
          className="input text-center text-xl tracking-[0.3em]"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ABCD1234"
          maxLength={8}
        />
        <button className="btn-primary w-full" disabled={busy || code.length < 4} onClick={() => void go()}>
          {busy ? 'Recherche…' : 'Ouvrir le match'}
        </button>
      </div>
      {error && <p className="text-sm text-alert">{error}</p>}
    </div>
  )
}
