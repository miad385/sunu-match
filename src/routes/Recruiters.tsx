import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { PLAYER_POSITIONS } from '../services/profileService'
import { scoutFootLabel, searchScoutPlayers, type ScoutPlayerRow } from '../services/clubScoutService'
import { Heart, Send } from 'lucide-react'
import { useApp } from '../store'
import { listFavorites, requestContact, setFavorite } from '../services/ecosystemService'

/** Annuaire Recruteurs B2B : profils adultes opt-in et statistiques vérifiées (CDP / RGPD). */
export default function Recruiters() {
  const [search, setSearch] = useState('')
  const [position, setPosition] = useState('')
  const [foot, setFoot] = useState('')
  const [city, setCity] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [players, setPlayers] = useState<ScoutPlayerRow[]>([])
  const { session } = useApp()
  const me = session?.user.id
  const [favs, setFavs] = useState<Set<string>>(new Set())
  const [onlyFavs, setOnlyFavs] = useState(false)
  const [contactFor, setContactFor] = useState<string | null>(null)
  const [contactMsg, setContactMsg] = useState('')
  const [contactState, setContactState] = useState<Record<string, { ok: boolean; text: string }>>({})

  useEffect(() => { if (me) void listFavorites(me).then(setFavs) }, [me])

  async function toggleFav(id: string) {
    if (!me) return
    const on = !favs.has(id)
    setFavs((f) => { const n = new Set(f); if (on) n.add(id); else n.delete(id); return n })
    const err = await setFavorite(me, id, on)
    if (err) setFavs((f) => { const n = new Set(f); if (on) n.delete(id); else n.add(id); return n })
  }

  async function sendContact(id: string) {
    const err = await requestContact(id, contactMsg)
    setContactState((m) => ({ ...m, [id]: err ? { ok: false, text: err } : { ok: true, text: 'Demande envoyée : le joueur décide de partager son numéro ou non.' } }))
    if (!err) { setContactFor(null); setContactMsg('') }
  }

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

      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-warn">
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
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-bad">
          {error}
        </p>
      )}

      <label className="flex min-h-[44px] items-center gap-2 text-sm text-ink/80">
        <input type="checkbox" checked={onlyFavs} onChange={(e) => setOnlyFavs(e.target.checked)} className="h-5 w-5 accent-[rgb(11,122,59)]" />
        Seulement mes favoris ({favs.size})
      </label>

      {loading ? (
        <p className="text-sm text-ink/60">Recherche des profils ouverts aux recruteurs…</p>
      ) : players.length === 0 ? (
        <section className="card space-y-2 text-sm text-ink/70">
          <p>Aucun profil adulte ouvert aux recruteurs ne correspond à ces critères pour le moment.</p>
          <p className="text-xs text-ink/50">
            Astuce : chaque joueur peut activer « Ouvrir mes statistiques vérifiées aux recruteurs » depuis <Link to="/profil" className="text-pitch underline">/profil</Link>.
          </p>
        </section>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {players.filter((p) => !onlyFavs || favs.has(p.profile_id)).map((p) => (
            <article key={p.profile_id} className="card flex flex-col justify-between space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-bold text-ink">{p.display_name}</h2>
                    <p className="text-xs text-pitch">{p.position || 'Poste polyvalent'}</p>
                  </div>
                  <button type="button" onClick={() => void toggleFav(p.profile_id)} aria-pressed={favs.has(p.profile_id)}
                    aria-label={favs.has(p.profile_id) ? `Retirer ${p.display_name} des favoris` : `Ajouter ${p.display_name} aux favoris`}
                    className={`ml-auto inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${favs.has(p.profile_id) ? 'border-alert/40 bg-alert/10 text-alert' : 'border-line text-ink/55'}`}>
                    <Heart className="h-4 w-4" fill={favs.has(p.profile_id) ? 'currentColor' : 'none'} aria-hidden />
                  </button>
                  {p.preferred_shirt_number ? (
                    <span className="rounded-lg border border-pitch/40 bg-pitch/15 px-2 py-0.5 text-xs font-extrabold text-pitch">
                      #{p.preferred_shirt_number}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-ink/60">
                  {p.city || 'Sénégal / Afrique de l’Ouest'} · {scoutFootLabel(p.preferred_foot)}
                </p>
                {p.bio && <p className="text-xs text-ink/75 line-clamp-2">{p.bio}</p>}
              </div>

              <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-line bg-night/70 p-2 text-center">
                <div>
                  <div className="text-xs text-ink/60">Matchs</div>
                  <div className="text-sm font-bold">{p.matches_played}</div>
                </div>
                <div>
                  <div className="text-xs text-ink/60">Buts</div>
                  <div className="text-sm font-bold">{p.total_goals}</div>
                </div>
                <div>
                  <div className="text-xs text-ink/60">Passes</div>
                  <div className="text-sm font-bold">{p.total_passes}</div>
                </div>
                <div>
                  <div className="text-xs text-ink/60">Confiance</div>
                  <div className="text-sm font-bold">
                    {p.matches_played > 0 ? `${Math.round(p.avg_confidence * 100)} %` : '—'}
                  </div>
                </div>
              </div>
              {contactFor === p.profile_id ? (
                <div className="space-y-2">
                  <label htmlFor={`msg-${p.profile_id}`} className="text-xs text-ink/65">Ton message (club, poste recherché, essai…)</label>
                  <textarea id={`msg-${p.profile_id}`} value={contactMsg} onChange={(e) => setContactMsg(e.target.value)} rows={3} maxLength={600} className="input text-sm" />
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void sendContact(p.profile_id)} className="btn-primary min-h-[44px] flex-1 py-2 text-sm"><Send className="h-4 w-4" aria-hidden /> Envoyer</button>
                    <button type="button" onClick={() => setContactFor(null)} className="btn-ghost min-h-[44px] py-2 text-sm">Annuler</button>
                  </div>
                </div>
              ) : contactState[p.profile_id]?.ok ? null : (
                <button type="button" onClick={() => { setContactFor(p.profile_id); setContactMsg('') }} className="btn-ghost min-h-[44px] w-full py-2 text-sm">Demander un contact</button>
              )}
              {contactState[p.profile_id] && (
                <p role="status" className={`text-xs ${contactState[p.profile_id].ok ? 'text-ok' : 'text-bad'}`}>{contactState[p.profile_id].text}</p>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
