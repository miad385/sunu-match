import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { claimLineupByCode, type ClaimLineupResult } from '../services/playerTagService'
import { useApp } from '../store'

/**
 * Rattachement par code. La lecture passe par la fonction match_by_code() et non
 * par une politique RLS : une politique « visible par lien » laisserait fuiter
 * la liste de tous les matchs partagés par lien de la plateforme.
 * Lorsqu'un lien WhatsApp inclut `?code=...&lineup=...`, le joueur connecté
 * peut aussi réclamer sa place dans la composition du match via claim_match_lineup().
 */
export default function Join() {
  const [searchParams] = useSearchParams()
  const initialCode = (searchParams.get('code') ?? '').trim().toUpperCase()
  const lineupParam = (searchParams.get('lineup') ?? '').trim()

  const { session, loading } = useApp()
  const [code, setCode] = useState(initialCode)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [claimed, setClaimed] = useState<ClaimLineupResult | null>(null)
  const nav = useNavigate()

  useEffect(() => {
    if (!initialCode || !lineupParam || loading || !session) return
    let active = true
    setBusy(true)
    setError(null)
    void claimLineupByCode(initialCode, lineupParam).then(({ data, error: claimErr }) => {
      if (!active) return
      setBusy(false)
      if (claimErr || !data) {
        setError(claimErr || 'Impossible de réclamer cette fiche joueur.')
      } else {
        setClaimed(data)
      }
    })
    return () => { active = false }
  }, [initialCode, lineupParam, loading, session])

  async function go() {
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('match_by_code', { p_code: code.trim().toUpperCase() })
    setBusy(false)
    const match = Array.isArray(data) ? data[0] : data
    if (error || !match) setError('Aucun match ne correspond à ce code.')
    else nav(`/match/${match.id}`)
  }

  if (lineupParam && initialCode) {
    if (loading) return <p className="text-white/50">Chargement…</p>

    if (!session) {
      const nextUrl = `/rejoindre?code=${encodeURIComponent(initialCode)}&lineup=${encodeURIComponent(lineupParam)}`
      return (
        <div className="card space-y-4">
          <h1 className="text-xl font-bold">Tu as été identifié sur ce match</h1>
          <p className="text-sm text-white/70">
            Connecte-toi ou crée ton compte SUNU MATCH pour récupérer ta fiche joueur, tes statistiques et les temps forts vidéo.
          </p>
          <Link to={`/login?next=${encodeURIComponent(nextUrl)}`} className="btn-primary w-full text-center">
            Se connecter pour voir mes stats
          </Link>
        </div>
      )
    }

    return (
      <div className="card space-y-4">
        <h1 className="text-xl font-bold">
          {claimed ? 'Fiche joueur associée !' : busy ? 'Association en cours…' : 'Récupération de ta fiche'}
        </h1>
        {claimed && (
          <>
            <p className="text-sm text-emerald-300">
              {claimed.alreadyClaimed
                ? `Ta place${claimed.guestName ? ` (${claimed.guestName})` : ''} est déjà liée à ton compte.`
                : `Bienvenue${claimed.guestName ? ` ${claimed.guestName}` : ''} ! Ce match est maintenant ajouté à ton espace.`}
            </p>
            <button type="button" onClick={() => nav(`/match/${claimed.matchId}`)} className="btn-primary w-full">
              Ouvrir la fiche du match
            </button>
          </>
        )}
        {error && (
          <>
            <p className="text-sm text-alert">{error}</p>
            <button type="button" onClick={() => { void go() }} className="btn-ghost w-full">
              Ouvrir simplement le match avec le code {initialCode}
            </button>
          </>
        )}
      </div>
    )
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
