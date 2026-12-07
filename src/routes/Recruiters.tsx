import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { PLAYER_POSITIONS } from '../services/profileService'
import { scoutFootLabel, searchScoutPlayers, type ScoutPlayerRow } from '../services/clubScoutService'

/** Annuaire Recruteurs B2B : profils adultes opt-in et statistiques vérifiées (CDP / RGPD). */
export default function Recruiters() {
  const [search, setSearch] = useState('')
  const [position, setPosition] = useState('')
  const [foot, setFoot] = useState('')
  const [city, setCity] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [players, setPlayers] = useState<ScoutPlayerRow[]>([])

  const loadPlayers = useCallback(async () => {
    setLoading(true)
    const res = await searchScoutPlayers({ search, position, foot, city })
    setPlayers(res.players)
    setError(res.error)
    setLoading(false)
  }, [search, position, foot, city])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPlayers()
    }, 180)
    return () => window.clearTimeout(timer)
  }, [loadPlayers])

  return (
    <div className="space-y-5">
      <PageHeader
        backTo="/espaces"
        backLabel="Espaces"
        title="Annuaire Recruteurs & Talents"
        subtitle="Joueurs majeurs ayant choisi librement de rendre leurs statistiques IA visibles aux clubs et recruteurs."
        crumbs={[{ label: 'Espaces', to: '/espaces' }, { label: 'Recruteurs' }]}
        actions={
          <Link to="/profil" className="btn-ghost px-3 py-1.5 text-xs">
            Gérer mon opt-in profil
          </Link>
        }
      />

      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
        Protection stricte (CDP Sénégal / RGPD) : aucun mineur n’apparaît dans cet annuaire, et aucune coordonnée privée (email ou téléphone) n’est exposée sans accord.
      </div>

      <section className="card grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Filtres de recherche recruteur">
        <label className="label">
          Nom, ville ou profil
          <input
            className="input mt-1"
            placeholder="Ex. Moussa, Dakar…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label className="label">
          Poste
          <select className="input mt-1" value={position} onChange={(e) => setPosition(e.target.value)}>
            <option value="">Tous les postes</option>
            {PLAYER_POSITIONS.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="label">
          Pied fort
          <select className="input mt-1" value={foot} onChange={(e) => setFoot(e.target.value)}>
            <option value="">Tous</option>
            <option value="right">Droitier</option>
            <option value="left">Gaucher</option>
            <option value="both">Ambidextre</option>
          </select>
        </label>
        <label className="label">
          Ville / Zone
          <input
            className="input mt-1"
            placeholder="Ex. Thiès, Rufisque"
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
        </label>
      </section>

      {error && (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-white/60">Recherche des profils ouverts aux recruteurs…</p>
      ) : players.length === 0 ? (
        <section className="card space-y-2 text-sm text-white/70">
          <p>Aucun profil adulte ouvert aux recruteurs ne correspond à ces critères pour le moment.</p>
          <p className="text-xs text-white/50">
            Astuce : chaque joueur peut activer « Ouvrir mes statistiques vérifiées aux recruteurs » depuis <Link to="/profil" className="text-pitch underline">/profil</Link>.
          </p>
        </section>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {players.map((p) => (
            <article key={p.profile_id} className="card flex flex-col justify-between space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-white">{p.display_name}</h2>
                    <p className="text-xs text-pitch">{p.position || 'Poste polyvalent'}</p>
                  </div>
                  {p.preferred_shirt_number ? (
                    <span className="rounded-lg border border-pitch/40 bg-pitch/15 px-2 py-0.5 text-xs font-extrabold text-pitch">
                      #{p.preferred_shirt_number}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-white/60">
                  {p.city || 'Sénégal / Afrique de l’Ouest'} · {scoutFootLabel(p.preferred_foot)}
                </p>
                {p.bio && <p className="text-xs text-white/75 line-clamp-2">{p.bio}</p>}
              </div>

              <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-line bg-night/70 p-2 text-center">
                <div>
                  <div className="text-[10px] text-white/45">Matchs</div>
                  <div className="text-sm font-bold">{p.matches_played}</div>
                </div>
                <div>
                  <div className="text-[10px] text-white/45">Buts</div>
                  <div className="text-sm font-bold">{p.total_goals}</div>
                </div>
                <div>
                  <div className="text-[10px] text-white/45">Passes</div>
                  <div className="text-sm font-bold">{p.total_passes}</div>
                </div>
                <div>
                  <div className="text-[10px] text-white/45">Confiance</div>
                  <div className="text-sm font-bold">
                    {p.matches_played > 0 ? `${Math.round(p.avg_confidence * 100)} %` : '—'}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
