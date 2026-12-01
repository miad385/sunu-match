import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'

/** Acceptation d'une invitation : /inviter/<jeton>. Le jeton n'est jamais
 *  stocké en clair côté serveur — seul son haché y vit (0009). */
export default function AcceptInvite() {
  const { token } = useParams<{ token: string }>()
  const { session, loading } = useApp()
  const [state, setState] = useState<'pending' | 'ok' | 'error'>('pending')
  const [message, setMessage] = useState('')
  const [granted, setGranted] = useState<{ scope_type: string; role: string } | null>(null)

  useEffect(() => {
    if (loading) return
    if (!session || !token) return
    void (async () => {
      const { data, error } = await supabase.rpc('accept_invitation', { p_token: token })
      if (error) {
        setState('error')
        setMessage(error.message)
      } else {
        setState('ok')
        setGranted(data as { scope_type: string; role: string })
      }
    })()
  }, [session, loading, token])

  if (loading) return <p className="text-white/50">Chargement…</p>

  if (!session) {
    return (
      <div className="card space-y-3">
        <h1 className="text-xl font-bold">Tu as été invité·e</h1>
        <p className="text-sm text-white/60">
          Connecte-toi d'abord : l'invitation sera acceptée juste après.
        </p>
        <Link to={`/login?next=/inviter/${token}`} className="btn-primary w-full">
          Se connecter
        </Link>
      </div>
    )
  }

  if (state === 'pending') return <p className="text-white/50">Vérification de l'invitation…</p>

  if (state === 'error') {
    return (
      <div className="card space-y-3">
        <h1 className="text-xl font-bold">Invitation invalide</h1>
        <p className="text-sm text-alert">{message}</p>
        <Link to="/" className="btn-ghost w-full">Retour à l'accueil</Link>
      </div>
    )
  }

  return (
    <div className="card space-y-3">
      <h1 className="text-xl font-bold text-pitch">Bienvenue !</h1>
      <p className="text-sm text-white/70">
        Tu as rejoint l'espace <strong>{granted?.scope_type}</strong> avec le rôle{' '}
        <strong>{granted?.role}</strong>.
      </p>
      <Link to="/espaces" className="btn-primary w-full">Voir mes espaces</Link>
    </div>
  )
}
