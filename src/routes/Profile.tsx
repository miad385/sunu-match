import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Award } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { useApp } from '../store'
import { PERSONAS, personasOf } from '../lib/onboarding'
import { ThemeSwitch } from '../components/ui/ThemeSwitch'
import { computePlayerRadarAxes, ratingBadgeTone } from '../lib/playerRating'
import { loadMyPlayerMatchHistory, type RatedPlayerMatch } from '../services/ratingService'
import { PerformanceRadar, RatingTrendChart } from '../components/charts/DashboardCharts'
import {
  fetchMyProfile,
  isMinorBirthYear,
  PLAYER_POSITIONS,
  REFEREE_LEVEL_OPTIONS,
  refereeLevelLabel,
  saveMyProfile,
  type MyProfile,
  type PreferredFoot,
  type RefereeLevel,
} from '../services/profileService'

const FOOT_LABELS: Record<PreferredFoot, string> = {
  right: 'Droitier',
  left: 'Gaucher',
  both: 'Ambidextre',
}

/**
 * Page Mon Profil (`/profil`) : permet de créer et modifier son profil sportif
 * Joueur (poste, pied fort, n° favori, visibilité recruteur opt-in protégée
 * pour les mineurs) et d'activer son profil Arbitre officiel.
 */
export default function Profile() {
  const { session } = useApp()
  const myPersonas = personasOf(session)
  const [profile, setProfile] = useState<MyProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // QA-11 : une fois enregistrée, l'année de naissance est figée (migration 0040).
  const [savedBirthYear, setSavedBirthYear] = useState<number | null>(null)
  const [matchHistory, setMatchHistory] = useState<RatedPlayerMatch[]>([])

  useEffect(() => {
    if (!session) return
    let active = true
    setLoading(true)
    void Promise.all([
      fetchMyProfile(session.user.id),
      loadMyPlayerMatchHistory(session.user.id),
    ]).then(([loaded, rated]) => {
      if (!active) return
      setSavedBirthYear(loaded?.birth_year ?? null)
      setMatchHistory(rated.history)
      setProfile(
        loaded ?? {
          id: session.user.id,
          display_name: session.user.email?.split('@')[0] ?? 'Joueur',
          handle: null,
          city: null,
          country: 'SN',
          birth_year: null,
          position: null,
          preferred_foot: null,
          preferred_shirt_number: null,
          bio: null,
          recruiter_opt_in: false,
          is_referee: false,
          referee_level: null,
        },
      )
      setLoading(false)
    })
    return () => { active = false }
  }, [session])

  const playerSummary = useMemo(() => {
    const count = matchHistory.length
    const avg = count > 0 ? Math.round((matchHistory.reduce((s, m) => s + m.computed.score, 0) / count) * 10) / 10 : null
    const goals = matchHistory.reduce((s, m) => s + (m.goals ?? 0), 0)
    const assists = matchHistory.reduce((s, m) => s + (m.assists ?? 0), 0)
    const minutes = Math.round(matchHistory.reduce((s, m) => s + (m.minutes ?? 0), 0))
    return { count, avg, goals, assists, minutes, radar: computePlayerRadarAxes(matchHistory) }
  }, [matchHistory])

  if (!session) return <p className="text-ink/50">Connecte-toi pour gérer ton profil.</p>
  if (loading || !profile) return <p className="text-ink/50">Chargement du profil…</p>

  const isMinor = isMinorBirthYear(profile.birth_year)
  const patch = (next: Partial<MyProfile>) => setProfile((curr) => (curr ? { ...curr, ...next } : curr))

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setStatusMsg(null)
    const { error } = await saveMyProfile(profile)
    setSaving(false)
    if (error) {
      setStatusMsg({ ok: false, text: error })
      return
    }
    if (profile.birth_year !== null) setSavedBirthYear(profile.birth_year)
    setStatusMsg({ ok: true, text: 'Profil sportif mis à jour.' })
  }

  return (
    <div className="space-y-5">
      <PageHeader
        backTo="/espaces"
        backLabel="Espaces"
        title="Profil Joueur & Arbitre"
        subtitle="Complète ta fiche sportive pour réclamer tes stats de match ou arbitrer des rencontres."
        crumbs={[{ label: 'Espaces', to: '/espaces' }, { label: 'Mon profil' }]}
        actions={
          <Link to="/espaces" className="btn-ghost px-3 py-1.5 text-xs">
            Mes matchs & stats
          </Link>
        }
      />

      {/* Carte Sportive Joueur : Note moyenne /10, graphiques & derniers matchs notés */}
      <section className="space-y-4">
        <div className="card flex flex-wrap items-center justify-between gap-4 border-pitch/35 bg-gradient-to-br from-pitch/10 via-card to-card p-5">
          <div className="flex items-center gap-3">
            <span className={`inline-flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl border font-mono ${ratingBadgeTone(playerSummary.avg)}`}>
              <span className="text-lg font-extrabold leading-none">{playerSummary.avg != null ? playerSummary.avg.toFixed(1) : '—'}</span>
              <span className="text-[10px] opacity-75">/10</span>
            </span>
            <div className="min-w-0">
              <h2 className="flex items-center gap-1.5 text-lg font-bold text-ink">
                <Award className="h-4 w-4 text-pitch" aria-hidden />
                {profile.display_name}
                {profile.preferred_shirt_number ? <span className="font-mono text-sm text-pitch">#{profile.preferred_shirt_number}</span> : null}
              </h2>
              <p className="text-xs text-ink/65">
                {[profile.position || 'Poste à compléter', profile.preferred_foot ? FOOT_LABELS[profile.preferred_foot] : null, profile.city].filter(Boolean).join(' · ')}
              </p>
            </div>
          </div>
          <dl className="grid grid-cols-4 gap-3 text-center">
            <div><dt className="text-[11px] text-ink/55">Matchs</dt><dd className="text-base font-bold tabular-nums text-ink">{playerSummary.count}</dd></div>
            <div><dt className="text-[11px] text-ink/55">Buts</dt><dd className="text-base font-bold tabular-nums text-pitch">{playerSummary.goals}</dd></div>
            <div><dt className="text-[11px] text-ink/55">Passes D.</dt><dd className="text-base font-bold tabular-nums text-ink">{playerSummary.assists}</dd></div>
            <div><dt className="text-[11px] text-ink/55">Minutes</dt><dd className="text-base font-bold tabular-nums text-ink">{playerSummary.minutes}</dd></div>
          </dl>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <RatingTrendChart
            title="Notes de match (/10)"
            points={matchHistory.map((h) => ({
              label: new Date(h.kickoff_at ?? h.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }),
              score: h.computed.score,
              manual: h.computed.source === 'manual',
            }))}
          />
          <PerformanceRadar axes={playerSummary.radar} title="Radar joueur (5 axes)" />
        </div>

        {matchHistory.length > 0 && (
          <div className="card space-y-2 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">Historique de mes matchs notés</h3>
              <Link to="/mes-stats" className="text-xs font-semibold text-pitch">Toutes mes stats →</Link>
            </div>
            <ul className="divide-y divide-line/60">
              {matchHistory.slice(0, 6).map((m) => (
                <li key={m.lineup_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <Link to={`/match/${m.match_id}`} className="font-semibold text-ink hover:text-pitch">
                      {m.home} {m.score_a}–{m.score_b} {m.away}
                    </Link>
                    <p className="text-[11px] text-ink/55">
                      {new Date(m.kickoff_at ?? m.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
                      {' · '}{m.goals ?? 0} but · {m.assists ?? 0} pd · {m.minutes ?? 0}′
                      {m.computed.note ? ` · « ${m.computed.note} »` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-ink/5 px-2 py-0.5 text-[10px] text-ink/60">
                      {m.computed.source === 'manual' ? 'Validé admin' : 'Auto'}
                    </span>
                    <span className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold ${ratingBadgeTone(m.computed.score)}`}>
                      {m.computed.score.toFixed(1)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Apparence : clair, sombre ou automatique (lot 6A) */}
      <section className="card flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">Apparence</h2>
          <p className="text-sm text-ink/70">Automatique suit le réglage de ton téléphone.</p>
        </div>
        <ThemeSwitch />
      </section>

      {/* Rôles choisis à l'inscription (gratuits, cumulables) */}
      <section className="card flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">Mes rôles</h2>
          <p className="text-sm text-ink/70">
            {myPersonas.length
              ? PERSONAS.filter((p) => myPersonas.includes(p.id)).map((p) => p.label).join(' · ')
              : 'Aucun rôle choisi pour l’instant.'}
          </p>
        </div>
        <Link to="/bienvenue?modifier=1" className="btn-ghost min-h-[44px] px-3 text-sm">Modifier mes rôles</Link>
      </section>

      {/* Aperçu de la carte sportive */}
      <section className="card border-pitch/40 bg-gradient-to-br from-emerald-950/70 to-night space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs uppercase tracking-wide text-pitch">Carte SUNU MATCH</div>
            <h2 className="text-xl font-extrabold text-ink">
              {profile.display_name || 'Joueur'}{' '}
              {profile.preferred_shirt_number ? (
                <span className="text-pitch">#{profile.preferred_shirt_number}</span>
              ) : null}
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-full border border-pitch/40 bg-pitch/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-200">
              {profile.position || 'Joueur polyvalent'}
            </span>
            {profile.is_referee && (
              <span className="rounded-full border border-amber-400/50 bg-amber-400/15 px-2.5 py-0.5 text-xs font-semibold text-warn">
                {refereeLevelLabel(profile.referee_level)}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-ink/65">
          {profile.city && <span>📍 {profile.city}</span>}
          {profile.preferred_foot && <span>⚽ Pied : {FOOT_LABELS[profile.preferred_foot]}</span>}
          <span>
            {isMinor
              ? '🔒 Mineur protégé (invisible aux recruteurs)'
              : profile.recruiter_opt_in
                ? '👁️ Visible sur demande des recruteurs'
                : '🔒 Profil fermé aux recruteurs (par défaut)'}
          </span>
        </div>
      </section>

      <form onSubmit={(e) => { void onSubmit(e) }} className="space-y-4">
        {/* Identité & Profil Joueur */}
        <section className="card space-y-3">
          <h2 className="font-semibold">Identité & Profil Joueur</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="label">Nom ou surnom affiché
              <input
                className="input mt-1"
                required
                minLength={2}
                maxLength={60}
                value={profile.display_name}
                onChange={(e) => patch({ display_name: e.target.value })}
              />
            </label>
            <label className="label">Pseudo (@handle)
              <input
                className="input mt-1"
                maxLength={32}
                placeholder="ex. moussa10"
                value={profile.handle ?? ''}
                onChange={(e) => patch({ handle: e.target.value })}
              />
            </label>
            <label className="label">Ville / Terrain habituel
              <input
                className="input mt-1"
                maxLength={60}
                placeholder="Ex. Dakar, Pikine, Thiès"
                value={profile.city ?? ''}
                onChange={(e) => patch({ city: e.target.value })}
              />
            </label>
            <label className="label">Année de naissance {savedBirthYear ? '' : '(optionnel)'}
              <input
                type="number"
                min={1930}
                max={new Date().getFullYear()}
                className="input mt-1"
                placeholder="Ex. 2002"
                value={profile.birth_year ?? ''}
                readOnly={savedBirthYear !== null}
                aria-describedby="birth-year-help"
                onChange={(e) => {
                  const val = e.target.value ? Number.parseInt(e.target.value, 10) : null
                  patch({ birth_year: Number.isFinite(val) ? val : null })
                }}
              />
              <span id="birth-year-help" className="mt-1 block text-xs font-normal text-ink/65">
                {savedBirthYear !== null
                  ? 'Enregistrée : elle ne se modifie plus. Une erreur ? Demande à ton tuteur ou à l’équipe SUNU MATCH.'
                  : 'Vérifie-la bien : une fois enregistrée, tu ne pourras plus la changer toi-même.'}
              </span>
            </label>
            <label className="label">Poste principal
              <select
                className="input mt-1"
                value={profile.position ?? ''}
                onChange={(e) => patch({ position: e.target.value || null })}
              >
                <option value="">Choisir un poste…</option>
                {PLAYER_POSITIONS.map((pos) => (
                  <option key={pos} value={pos}>{pos}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="label">Pied fort
                <select
                  className="input mt-1"
                  value={profile.preferred_foot ?? ''}
                  onChange={(e) => patch({ preferred_foot: (e.target.value as PreferredFoot) || null })}
                >
                  <option value="">—</option>
                  <option value="right">Droitier</option>
                  <option value="left">Gaucher</option>
                  <option value="both">Les deux</option>
                </select>
              </label>
              <label className="label">N° favori
                <input
                  type="number"
                  min={1}
                  max={99}
                  inputMode="numeric"
                  className="input mt-1 text-center"
                  placeholder="10"
                  value={profile.preferred_shirt_number ?? ''}
                  onChange={(e) => {
                    const num = e.target.value ? Number.parseInt(e.target.value, 10) : null
                    patch({ preferred_shirt_number: num && num >= 1 && num <= 99 ? num : null })
                  }}
                />
              </label>
            </div>
          </div>

          <label className="label">Présentation / Parcours sportif
            <textarea
              className="input mt-1"
              rows={2}
              maxLength={280}
              placeholder="Ex. Milieu relayeur Navétanes Dakar, rapide en transition…"
              value={profile.bio ?? ''}
              onChange={(e) => patch({ bio: e.target.value })}
            />
          </label>

          <div className="rounded-xl border border-line bg-night/60 p-3">
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                disabled={isMinor}
                checked={isMinor ? false : profile.recruiter_opt_in}
                onChange={(e) => patch({ recruiter_opt_in: e.target.checked })}
              />
              <span>
                <span className="font-semibold text-ink">Ouvrir mes statistiques vérifiées aux recruteurs (Opt-in)</span>
                <span className="mt-0.5 block text-xs text-ink/60">
                  {isMinor
                    ? 'Désactivé automatiquement pour les joueurs mineurs (protection CDP Sénégal / RGPD).'
                    : 'Par défaut, ton profil est strictement fermé. Active cette option si tu acceptes de recevoir des demandes traçables de clubs ou recruteurs.'}
                </span>
              </span>
            </label>
          </div>
        </section>

        {/* Profil Arbitre */}
        <section className="card space-y-3 border-amber-400/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Rôle Arbitre officiel</h2>
              <p className="text-xs text-ink/60">
                Active ce rôle pour être invité sur des matchs, consigner les cartons/fautes et valider le score officiel.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-night px-3 py-1.5 text-xs font-semibold">
              <input
                type="checkbox"
                checked={profile.is_referee}
                onChange={(e) => patch({ is_referee: e.target.checked })}
              />
              <span>Je suis arbitre</span>
            </label>
          </div>

          {profile.is_referee && (
            <label className="label">Niveau d’arbitrage
              <select
                className="input mt-1"
                value={profile.referee_level ?? 'amateur'}
                onChange={(e) => patch({ referee_level: e.target.value as RefereeLevel })}
              >
                {REFEREE_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
          )}
        </section>

        <button type="submit" disabled={saving} className="btn-primary w-full">
          {saving ? 'Enregistrement…' : 'Enregistrer mon profil'}
        </button>

        {statusMsg && (
          <p role="status" className={`text-sm ${statusMsg.ok ? 'text-ok' : 'text-alert'}`}>
            {statusMsg.text}
          </p>
        )}
      </form>
    </div>
  )
}
