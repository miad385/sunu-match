import { useEffect, useMemo, useState } from 'react'
import { Award, RotateCcw, Save, Sliders } from 'lucide-react'
import {
  computePlayerRating,
  DEFAULT_RATING_CONFIG,
  ratingBadgeTone,
  type RatingConfig,
  type RatingWeights,
} from '../../lib/playerRating'
import {
  listAdminMatchRatings,
  loadRatingConfig,
  saveRatingConfig,
  setAdminPlayerRating,
  type AdminMatchRatingRow,
} from '../../services/ratingService'

interface MatchOption {
  id: string
  teamA: string
  teamB: string
  score_a: number
  score_b: number
  kickoff_at: string | null
}

const WEIGHT_FIELDS: { key: keyof RatingWeights; label: string; min: number; max: number; step: number }[] = [
  { key: 'goal', label: 'But (+pts)', min: 0, max: 2.5, step: 0.05 },
  { key: 'assist', label: 'Passe décisive (+pts)', min: 0, max: 2.0, step: 0.05 },
  { key: 'shot_on', label: 'Tir cadré (+pts)', min: 0, max: 0.8, step: 0.05 },
  { key: 'key_pass', label: 'Passe clé (+pts)', min: 0, max: 0.8, step: 0.05 },
  { key: 'pass_accuracy_bonus', label: 'Poids précision passes', min: 0, max: 2.0, step: 0.05 },
  { key: 'duels_bonus', label: 'Poids duels gagnés', min: 0, max: 2.0, step: 0.05 },
  { key: 'tackle_interception', label: 'Tacle / interception (+pts)', min: 0, max: 0.8, step: 0.05 },
  { key: 'distance_bonus', label: 'Poids volume de course', min: 0, max: 1.5, step: 0.05 },
  { key: 'foul_penalty', label: 'Pénalité faute (−pts)', min: -1.0, max: 0, step: 0.05 },
  { key: 'min_minutes_full', label: 'Minutes min. note pleine', min: 5, max: 60, step: 5 },
]

/**
 * Console Super Admin de notation des joueurs (/10) :
 * 1) réglage du barème global (note de base & pondérations) avec aperçu en direct ;
 * 2) ajustement / validation manuelle des notes joueur par match (traçable en audit).
 */
export function AdminRatingsPanel({ matches }: { matches: MatchOption[] }) {
  const [config, setConfig] = useState<RatingConfig>(DEFAULT_RATING_CONFIG)
  const [savingCfg, setSavingCfg] = useState(false)
  const [cfgMsg, setCfgMsg] = useState<string | null>(null)

  const [selectedMatchId, setSelectedMatchId] = useState<string>(matches[0]?.id ?? '')
  const [rows, setRows] = useState<AdminMatchRatingRow[]>([])
  const [loadingRows, setLoadingRows] = useState(false)
  const [draftScores, setDraftScores] = useState<Record<string, string>>({})
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({})
  const [rowBusy, setRowBusy] = useState<string | null>(null)
  const [rowMsg, setRowMsg] = useState<string | null>(null)

  useEffect(() => {
    void loadRatingConfig().then(setConfig)
  }, [])

  useEffect(() => {
    if (!selectedMatchId && matches[0]?.id) setSelectedMatchId(matches[0].id)
  }, [matches, selectedMatchId])

  useEffect(() => {
    if (!selectedMatchId) { setRows([]); return }
    let active = true
    setLoadingRows(true)
    void listAdminMatchRatings(selectedMatchId).then((loaded) => {
      if (!active) return
      setRows(loaded)
      const scores: Record<string, string> = {}
      const notes: Record<string, string> = {}
      for (const r of loaded) {
        scores[r.lineup_id] = r.admin_rating != null ? String(r.admin_rating) : ''
        notes[r.lineup_id] = r.rating_note ?? ''
      }
      setDraftScores(scores)
      setDraftNotes(notes)
      setLoadingRows(false)
    })
    return () => { active = false }
  }, [selectedMatchId])

  const previewRating = useMemo(
    () =>
      computePlayerRating(
        { position: 'Milieu', minutes: 60, goals: 1, assists: 1, passes: 28, passes_ok: 23, duels: 8, duels_won: 5, tackles: 2, fouls: 1, distance_m: 6400 },
        config,
      ),
    [config],
  )

  async function handleSaveConfig() {
    setSavingCfg(true)
    setCfgMsg(null)
    const { error } = await saveRatingConfig(config)
    setSavingCfg(false)
    setCfgMsg(error ? `Erreur : ${error}` : 'Barème de notation mis à jour pour toute la plateforme.')
  }

  async function handleSaveRow(lineupId: string, reset = false) {
    if (!selectedMatchId) return
    setRowBusy(lineupId)
    setRowMsg(null)
    const raw = (draftScores[lineupId] ?? '').trim().replace(',', '.')
    const parsed = reset ? null : raw === '' ? null : Number(raw)
    if (!reset && (parsed == null || !Number.isFinite(parsed) || parsed < 0 || parsed > 10)) {
      setRowMsg('Saisis une note valide entre 0 et 10 (ex. 7.5).')
      setRowBusy(null)
      return
    }
    const { error } = await setAdminPlayerRating(selectedMatchId, lineupId, parsed, reset ? null : draftNotes[lineupId])
    setRowBusy(null)
    if (error) {
      setRowMsg(`Erreur : ${error}`)
      return
    }
    setRowMsg(reset ? 'Note réinitialisée sur le calcul automatique.' : 'Note joueur enregistrée (source : manuelle Super Admin).')
    const refreshed = await listAdminMatchRatings(selectedMatchId)
    setRows(refreshed)
  }

  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Sliders className="h-4 w-4 text-pitch" aria-hidden /> Barème global de notation (/10)
            </h2>
            <p className="text-xs text-ink/60">
              Ajuste la note de base et le poids de chaque statistique. Les profils joueurs et tableaux de bord appliquent immédiatement ce barème.
            </p>
          </div>
          <div className="rounded-xl border border-pitch/30 bg-pitch/10 px-3 py-1.5 text-xs">
            Simulation (1 B, 1 PD, 82 % passes) :{' '}
            <strong className="font-mono text-pitch">{previewRating.score.toFixed(1)}/10</strong>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="label">
            Note de départ (base)
            <input
              type="number"
              step="0.1"
              min={4}
              max={8}
              className="input mt-1 font-mono"
              value={config.base_score}
              onChange={(e) => setConfig((c) => ({ ...c, base_score: Number(e.target.value) || 6 }))}
            />
          </label>
          {WEIGHT_FIELDS.map((f) => (
            <label key={f.key} className="label">
              {f.label}
              <input
                type="number"
                step={f.step}
                min={f.min}
                max={f.max}
                className="input mt-1 font-mono"
                value={config.weights[f.key]}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    weights: { ...c.weights, [f.key]: Number(e.target.value) },
                  }))
                }
              />
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={savingCfg} onClick={() => void handleSaveConfig()} className="btn-primary text-sm">
            <Save className="h-4 w-4" aria-hidden /> {savingCfg ? 'Enregistrement…' : 'Enregistrer le barème'}
          </button>
          <button
            type="button"
            onClick={() => setConfig(DEFAULT_RATING_CONFIG)}
            className="btn-ghost text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Valeurs par défaut
          </button>
          {cfgMsg && <p role="status" className="text-xs text-ok">{cfgMsg}</p>}
        </div>
      </section>

      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Award className="h-4 w-4 text-pitch" aria-hidden /> Notes individuelles par match (surcharge Super Admin)
            </h2>
            <p className="text-xs text-ink/60">
              Corrige ou attribue manuellement la note d’un joueur sur un match ; chaque modification est tracée dans le journal d’audit.
            </p>
          </div>
          <select
            className="input max-w-xs text-xs"
            value={selectedMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            aria-label="Choisir un match à noter"
          >
            {matches.length === 0 && <option value="">Aucun match</option>}
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.teamA} {m.score_a}–{m.score_b} {m.teamB} ({m.kickoff_at ? new Date(m.kickoff_at).toLocaleDateString('fr-FR') : 'Date libre'})
              </option>
            ))}
          </select>
        </div>

        {rowMsg && <p role="status" className="text-xs text-ok">{rowMsg}</p>}

        {loadingRows ? (
          <div className="h-24 animate-pulse rounded-xl bg-ink/5" />
        ) : rows.length === 0 ? (
          <p className="text-xs text-ink/60">Aucun joueur inscrit dans la composition de ce match.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-line text-ink/55">
                <tr>
                  <th className="py-2 pr-2">Joueur</th>
                  <th className="py-2 pr-2">Stats clés</th>
                  <th className="py-2 pr-2">Auto</th>
                  <th className="py-2 pr-2">Note finale (/10)</th>
                  <th className="py-2 pr-2">Commentaire</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {rows.map((r) => {
                  const res = computePlayerRating(
                    { ...r, position: r.player_position },
                    config,
                  )
                  return (
                    <tr key={r.lineup_id}>
                      <td className="py-2.5 pr-2">
                        <p className="font-semibold text-ink">
                          {r.shirt_number ? `#${r.shirt_number} ` : ''}{r.display_name}
                        </p>
                        <p className="text-[11px] text-ink/55">
                          Éq. {r.side ?? '?'} · {r.player_position ?? 'Poste libre'}
                        </p>
                      </td>
                      <td className="py-2.5 pr-2 font-mono text-[11px] text-ink/75">
                        {r.goals ?? 0}B · {r.assists ?? 0}PD · {r.passes_ok ?? 0}/{r.passes ?? 0}P · {r.minutes ?? 0}′
                      </td>
                      <td className="py-2.5 pr-2">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 font-mono font-bold ${ratingBadgeTone(res.autoScore)}`}>
                          {res.autoScore.toFixed(1)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-2">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step={0.1}
                          placeholder={res.autoScore.toFixed(1)}
                          value={draftScores[r.lineup_id] ?? ''}
                          onChange={(e) => setDraftScores((prev) => ({ ...prev, [r.lineup_id]: e.target.value }))}
                          className="input w-20 py-1 text-center font-mono text-xs"
                        />
                      </td>
                      <td className="py-2.5 pr-2">
                        <input
                          type="text"
                          placeholder="Ex. Homme du match"
                          value={draftNotes[r.lineup_id] ?? ''}
                          onChange={(e) => setDraftNotes((prev) => ({ ...prev, [r.lineup_id]: e.target.value }))}
                          className="input w-40 py-1 text-xs"
                        />
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            disabled={rowBusy === r.lineup_id}
                            onClick={() => void handleSaveRow(r.lineup_id, false)}
                            className="btn-primary px-2.5 py-1 text-[11px]"
                          >
                            Valider
                          </button>
                          {r.admin_rating != null && (
                            <button
                              type="button"
                              disabled={rowBusy === r.lineup_id}
                              onClick={() => void handleSaveRow(r.lineup_id, true)}
                              className="btn-ghost px-2 py-1 text-[11px]"
                              title="Revenir à la note automatique"
                            >
                              Auto
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
