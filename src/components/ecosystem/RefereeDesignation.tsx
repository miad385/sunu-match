/**
 * Désignation d'arbitre depuis la fiche match (organisateur ou responsable du match).
 * Cherche dans le vivier d'arbitres (majeurs, profil arbitre actif) puis propose le match ;
 * l'arbitre accepte ou refuse depuis son espace.
 */
import { useEffect, useState } from 'react'
import { Flag, Loader2, Search } from 'lucide-react'
import { designateReferee, searchReferees, type DirectoryReferee } from '../../services/ecosystemService'

export function RefereeDesignation({ matchId }: { matchId: string }) {
  const [query, setQuery] = useState('')
  const [list, setList] = useState<DirectoryReferee[] | null>(null)
  const [denied, setDenied] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    const t = window.setTimeout(() => {
      void searchReferees(query).then((rows) => setList(rows)).catch(() => setDenied(true))
    }, 300)
    return () => window.clearTimeout(t)
  }, [query])

  // Le vivier n'est ouvert qu'aux organisateurs : réponse vide = rien à afficher.
  if (denied || (list !== null && list.length === 0 && !query)) return null

  async function pick(r: DirectoryReferee) {
    setBusy(r.id)
    setErr(null)
    const e = await designateReferee(matchId, r.id)
    setBusy(null)
    if (e) setErr(e)
    else setDone(r.name ?? 'L’arbitre')
  }

  return (
    <section className="card space-y-3" aria-labelledby={`desig-${matchId}`}>
      <div className="flex items-center gap-2">
        <Flag className="h-5 w-5 text-pitch" aria-hidden />
        <h2 id={`desig-${matchId}`} className="font-semibold text-ink">Désigner l’arbitre</h2>
      </div>
      {done ? (
        <p role="status" className="text-sm text-ok">{done} a reçu la désignation et doit l’accepter.</p>
      ) : (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/45" aria-hidden />
            <label htmlFor={`ref-q-${matchId}`} className="sr-only">Nom ou ville de l’arbitre</label>
            <input id={`ref-q-${matchId}`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nom ou ville" className="input pl-10" />
          </div>
          {list === null ? <p className="text-sm text-ink/55">Recherche…</p> : list.length === 0 ? (
            <p className="text-sm text-ink/60">Aucun arbitre trouvé.</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
              {list.slice(0, 8).map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{r.name ?? 'Arbitre'}</span>
                    <span className="text-xs text-ink/55">{[r.level, r.city].filter(Boolean).join(' · ') || 'Niveau non renseigné'}</span>
                  </span>
                  <button disabled={busy !== null} onClick={() => void pick(r)} className="btn-ghost min-h-[40px] px-3 py-1.5 text-sm">
                    {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : 'Désigner'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {err && <p className="text-sm text-bad">{err}</p>}
        </>
      )}
    </section>
  )
}
