/**
 * Diffusion d'une compétition (organisateur) : rendre la page publique et partager son lien
 * (WhatsApp, copie). La page publique /c/<slug> ne montre ni joueurs ni arbitres : classement,
 * résultats et prochains matchs publics seulement.
 */
import { useEffect, useState } from 'react'
import { Check, Copy, Globe, Lock, Share2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export function CompetitionShare({ id, name }: { id: string; name: string }) {
  const [state, setState] = useState<{ visibility: string; slug: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void supabase.from('competitions').select('visibility, slug').eq('id', id).maybeSingle()
      .then(({ data }) => setState((data as { visibility: string; slug: string | null } | null) ?? null))
  }, [id])

  if (!state) return null
  const isPublic = state.visibility === 'public'
  const url = `${window.location.origin}/c/${state.slug ?? id}`

  async function setPublic(on: boolean) {
    setBusy(true)
    setErr(null)
    const { error } = await supabase.from('competitions').update({ visibility: on ? 'public' : 'private' }).eq('id', id)
    setBusy(false)
    if (error) setErr('Modification refusée : seuls les organisateurs peuvent changer la visibilité.')
    else setState((s) => (s ? { ...s, visibility: on ? 'public' : 'private' } : s))
  }

  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 2000) } catch { /* refusé */ }
  }

  return (
    <section className="card space-y-3" aria-label="Diffusion">
      <div className="flex items-center gap-2">
        {isPublic ? <Globe className="h-5 w-5 text-pitch" aria-hidden /> : <Lock className="h-5 w-5 text-ink/55" aria-hidden />}
        <h3 className="font-semibold text-ink">Page publique de la compétition</h3>
      </div>
      {isPublic ? (
        <>
          <p className="text-sm text-ink/70">Classement, résultats et prochains matchs, sans compte. Aucun nom de joueur ni d’arbitre.</p>
          <div className="flex items-center gap-2 rounded-xl border border-line bg-night px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-sm text-ink/80">{url}</span>
            <button type="button" onClick={() => void copy()} className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-ink/5" aria-label="Copier le lien">
              {copied ? <Check className="h-4 w-4 text-ok" aria-hidden /> : <Copy className="h-4 w-4 text-ink/60" aria-hidden />}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(`${name} : classement et résultats sur SUNU MATCH ${url}`)}`} target="_blank" rel="noreferrer" className="btn-primary min-h-[44px] px-4 text-sm">
              <Share2 className="h-4 w-4" aria-hidden /> Partager sur WhatsApp
            </a>
            <a href={url} target="_blank" rel="noreferrer" className="btn-ghost min-h-[44px] px-4 text-sm">Voir la page</a>
            <button type="button" disabled={busy} onClick={() => void setPublic(false)} className="min-h-[44px] rounded-xl px-3 text-sm text-ink/60 hover:bg-ink/5">Rendre privée</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-ink/70">La compétition est privée. Rends-la publique pour partager un lien de classement et de résultats.</p>
          <button type="button" disabled={busy} onClick={() => void setPublic(true)} className="btn-ghost min-h-[44px] px-4 text-sm">
            <Globe className="h-4 w-4" aria-hidden /> Rendre publique
          </button>
        </>
      )}
      {err && <p className="text-sm text-bad">{err}</p>}
    </section>
  )
}
