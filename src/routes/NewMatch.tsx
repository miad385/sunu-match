import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { VenueSelect, type MatchMap } from '../components/VenueSelect'
import { draftError, newDraft, readDraft, saveDraft, syncDraft, type FieldDraft, type DraftTeam } from '../lib/fieldDraft'
import { FORMAT_PRESETS, MARKINGS, SURFACES, presetFor } from '../lib/formats'
import { useApp } from '../store'
import { loadMatchPresets, normalizeHexColor, type MatchPresetsBundle } from '../services/clubScoutService'

const stages = ['Équipes & Matériel', 'Terrain', 'Finalisation'] as const

const HARDWARE_PRESETS: {
  id: string
  label: string
  detail: string
  source: FieldDraft['source']
  position: FieldDraft['position']
  camera: FieldDraft['camera']
}[] = [
  { id: 'phone', label: '1 Téléphone', detail: 'Caméra directe ou fichier (R2 5 Go)', source: 'phone_upload', position: 'elevated', camera: 'fixed_wide' },
  { id: 'pano', label: '2–3 Téléphones · Panoramique', detail: 'SUNU Sync / 180° · Follow-Cam 100 %', source: 'panoramic', position: 'sideline_center', camera: 'multi_cam' },
  { id: 'tactique', label: 'Caméra tactique / 180°', detail: 'Caméra grand angle ou double optique (5 Go)', source: 'veo', position: 'elevated', camera: 'fixed_wide' },
  { id: 'drone', label: 'Drone / Caméra PC', detail: 'Action cam, drone ou fichier exporté', source: 'drone', position: 'elevated', camera: 'fixed_wide' },
]

/** Guide la création terrain et garde le brouillon sur l’appareil à chaque étape. */
export default function NewMatch() {
  const owner = useApp((s) => s.session?.user.id ?? s.offlineOwnerId)
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [draft, setDraft] = useState(() => {
    const id = params.get('brouillon')
    return (id && readDraft(id, owner ?? '')) || newDraft(owner ?? '')
  })
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [presets, setPresets] = useState<MatchPresetsBundle>({ orgs: [], teams: [], competitions: [] })
  const step = draft.step
  const patch = (values: Partial<FieldDraft>) => setDraft((d) => ({ ...d, ...values }))
  const changeMap = useCallback((map: MatchMap) => setDraft((d) => ({ ...d, map })), [])
  const online = navigator.onLine

  useEffect(() => {
    if (!online) return
    let active = true
    void loadMatchPresets().then((res) => {
      if (active) setPresets(res)
    })
    return () => { active = false }
  }, [online])

  useEffect(() => {
    if (owner && !draft.ownerId) {
      setDraft((d) => (d.ownerId ? d : { ...d, ownerId: owner }))
    }
  }, [owner, draft.ownerId])

  useEffect(() => {
    if (!draft.ownerId || draft.saved) return
    try { saveDraft(draft) } catch { setMessage('Brouillon non enregistré. Vérifie le stockage du navigateur.') }
  }, [draft])

  useEffect(() => {
    if (params.get('brouillon') === draft.id) return
    const nextParams = new URLSearchParams(params)
    nextParams.set('brouillon', draft.id)
    setParams(nextParams, { replace: true })
  }, [draft.id, params, setParams])

  function updateTeam(index: number, values: Partial<DraftTeam>) {
    setDraft((d) => {
      const teams = [...d.teams] as FieldDraft['teams']
      teams[index] = { ...teams[index], ...values }
      return { ...d, teams }
    })
  }

  async function create() {
    const error = draftError(draft)
    if (error) { setMessage(error); return }
    setBusy(true)
    const ready = { ...draft, ownerId: draft.ownerId || owner || '', saved: true }
    try {
      saveDraft(ready)
    } catch {
      setMessage('Le stockage local est indisponible. Libère de l’espace pour sauvegarder ce match.')
      setBusy(false)
      return
    }
    if (online) {
      try {
        await syncDraft(ready)
      } catch (err) {
        setMessage((err as { message?: string }).message || 'Synchronisation du match impossible. Vérifie ta connexion et réessaie.')
        setBusy(false)
        return
      }
    }
    const demoParam = params.get('demo')
    const suffix = demoParam === '5m' || demoParam === '60s' ? '?demo=5m' : ''
    nav(`/match/${ready.id}/filmer${suffix}`)
  }
  const demoMode = params.get('demo') === '5m' || params.get('demo') === '60s'

  return (
    <div className="space-y-5">
      <PageHeader
        backTo="/"
        backLabel="Matchs"
        title="Nouveau match"
        subtitle={online ? 'Configuration rapide adaptée à ton matériel · sauvegarde Cloudflare R2 jusqu’à 5 Go.' : 'Hors ligne · le match est sauvegardé sur cet appareil.'}
        crumbs={[{ label: 'Matchs', to: '/' }, { label: 'Nouveau match' }]}
        actions={
          <Link to="/" className="btn-ghost px-3 py-1.5 text-xs">
            Garder en brouillon
          </Link>
        }
      />
      {demoMode && (
        <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          Mode démo rapide actif (extrait jusqu’à 5 min · Cloudflare R2 5 Go + analyse IA automatique).
        </p>
      )}
      <nav aria-label="Étapes de création" className="grid grid-cols-3 gap-2">
        {stages.map((name, i) => <button type="button" key={name} aria-current={i === step ? 'step' : undefined}
          onClick={() => { patch({step: i}); setMessage('') }}
          className={`rounded-xl border px-2 py-2.5 text-xs sm:text-sm transition ${i === step ? 'border-pitch bg-pitch/25 font-bold text-white' : 'border-line text-white/70 hover:border-white/30'}`}>{i + 1}. {name}</button>)}
      </nav>

      {step === 0 && <div className="space-y-4">
        <section className="card space-y-3" aria-label="Choix rapide du matériel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Comment vas-tu filmer ou importer ?</h2>
            <span className="rounded-full bg-pitch/15 px-2.5 py-0.5 text-[11px] font-medium text-pitch">R2 · jusqu’à 5 Go</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {HARDWARE_PRESETS.map((preset) => {
              const active = draft.source === preset.source && draft.camera === preset.camera
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => patch({ source: preset.source, position: preset.position, camera: preset.camera })}
                  className={`rounded-xl border p-3 text-left transition ${
                    active ? 'border-pitch bg-pitch/15 text-white' : 'border-line bg-night/50 text-white/75 hover:border-white/30'
                  }`}
                >
                  <div className="text-sm font-semibold">{preset.label}</div>
                  <div className="mt-0.5 text-xs text-white/55">{preset.detail}</div>
                </button>
              )
            })}
          </div>
        </section>

        <section className="card space-y-4" aria-labelledby="teams-title">
          <h2 className="font-semibold" id="teams-title">Équipes et composition</h2>
          {(presets.orgs.length > 0 || presets.teams.length > 0 || presets.competitions.length > 0) && (
            <div className="grid gap-2 rounded-xl border border-pitch/30 bg-night/70 p-3 sm:grid-cols-2">
              {presets.orgs.length > 0 && (
                <label className="label">
                  Club / Organisation organisatrice
                  <select
                    className="input mt-1"
                    value={draft.ownerOrgId ?? ''}
                    onChange={(e) => {
                      const orgId = e.target.value || null
                      const org = presets.orgs.find((o) => o.id === orgId)
                      setDraft((d) => {
                        const teams = [...d.teams] as FieldDraft['teams']
                        if (org) {
                          teams[0] = { ...teams[0], color: normalizeHexColor(org.primary_color, teams[0].color) }
                        }
                        return {
                          ...d,
                          ownerOrgId: orgId,
                          teams,
                          map: org?.home_venue_id && !d.map.venue_id
                            ? { venue_id: org.home_venue_id, venue_pitch_id: org.home_pitch_id ?? null, camera_spot_id: null }
                            : d.map,
                        }
                      })
                    }}
                  >
                    <option value="">Match personnel (sans club)</option>
                    {presets.orgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}{o.city ? ` (${o.city})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {presets.competitions.length > 0 && (
                <label className="label">
                  Compétition / Tournoi (facultatif)
                  <select
                    className="input mt-1"
                    value={draft.competitionId ?? ''}
                    onChange={(e) => patch({ competitionId: e.target.value || null })}
                  >
                    <option value="">Hors compétition (amical)</option>
                    {presets.competitions.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </label>
              )}
              {presets.teams.length > 0 && (
                <>
                  <label className="label">
                    Pré-remplir Équipe A (Domicile)
                    <select
                      className="input mt-1"
                      value={draft.homeTeamId ?? ''}
                      onChange={(e) => {
                        const tid = e.target.value || null
                        const t = presets.teams.find((x) => x.id === tid)
                        setDraft((d) => {
                          const teams = [...d.teams] as FieldDraft['teams']
                          if (t) {
                            teams[0] = {
                              ...teams[0],
                              label: t.name,
                              color: normalizeHexColor(t.colors?.primary, teams[0].color),
                            }
                          }
                          return { ...d, homeTeamId: tid, ownerOrgId: d.ownerOrgId ?? t?.org_id ?? null, teams }
                        })
                      }}
                    >
                      <option value="">Saisie libre</option>
                      {presets.teams.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="label">
                    Pré-remplir Équipe B (Extérieur)
                    <select
                      className="input mt-1"
                      value={draft.awayTeamId ?? ''}
                      onChange={(e) => {
                        const tid = e.target.value || null
                        const t = presets.teams.find((x) => x.id === tid)
                        setDraft((d) => {
                          const teams = [...d.teams] as FieldDraft['teams']
                          if (t) {
                            teams[1] = {
                              ...teams[1],
                              label: t.name,
                              color: normalizeHexColor(t.colors?.primary, teams[1].color),
                            }
                          }
                          return { ...d, awayTeamId: tid, teams }
                        })
                      }}
                    >
                      <option value="">Saisie libre</option>
                      {presets.teams.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>
          )}
          {draft.teams.map((team, i) => {
            const side = i === 0 ? 'A' : 'B'
            return <fieldset key={side} className="min-w-0 space-y-2">
              <legend className="label">Équipe {side}</legend>
              <div className="flex items-center gap-2">
                <input aria-label={`Nom équipe ${side}`} className="input min-w-0 flex-1" value={team.label}
                  maxLength={60} onChange={(e) => updateTeam(i, {label: e.target.value})} />
                <input aria-label={`Couleur du maillot ${side}`} type="color" className="h-12 w-14 rounded-lg bg-night"
                  value={team.color} onChange={(e) => updateTeam(i, {color: e.target.value})} />
              </div>
              <label className="label">Composition facultative de l’équipe {side}
                <textarea className="input mt-1" rows={2} value={team.roster}
                  placeholder={'7 Awa\n10 Moussa'} onChange={(e) => updateTeam(i, {roster: e.target.value})} />
              </label>
            </fieldset>
          })}
          <label className="label">Coup d’envoi
            <input className="input mt-1" type="datetime-local" value={draft.kickoff}
              onChange={(e) => patch({kickoff: e.target.value})} />
          </label>
        </section>
      </div>}

      {step === 1 && <div className="space-y-4">
        <section className="card grid grid-cols-2 gap-3" aria-labelledby="pitch-title">
          <h2 className="col-span-2 font-semibold" id="pitch-title">Format et terrain</h2>
          <label className="label col-span-2">Format
            <select className="input mt-1" value={draft.format} onChange={(e) => {
              const p = presetFor(e.target.value as FieldDraft['format'])
              patch({format: p.format, length: p.length_m, width: p.width_m, minutes: p.halfMinutes, marking: p.marking, estimated: true})
            }}>{FORMAT_PRESETS.map((p) => <option key={p.format} value={p.format}>{p.label}</option>)}</select>
          </label>
          <label className="label">Longueur (m)
            <input className="input mt-1" type="number" min="10" max="130" step="0.1" value={draft.length}
              onChange={(e) => patch({length: Number(e.target.value)})} />
          </label>
          <label className="label">Largeur (m)
            <input className="input mt-1" type="number" min="5" max="100" step="0.1" value={draft.width}
              onChange={(e) => patch({width: Number(e.target.value)})} />
          </label>
          <label className="col-span-2 flex items-center gap-2 text-sm text-white/75">
            <input type="checkbox" checked={draft.estimated} onChange={(e) => patch({estimated: e.target.checked})} /> Dimensions estimées
          </label>
          <label className="label">Surface
            <select className="input mt-1" value={draft.surface}
              onChange={(e) => patch({surface: e.target.value as FieldDraft['surface']})}>
              {SURFACES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <label className="label">Marquage
            <select className="input mt-1" value={draft.marking}
              onChange={(e) => patch({marking: e.target.value as FieldDraft['marking']})}>
              {MARKINGS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </label>
          <label className="label">Périodes
            <select className="input mt-1" value={draft.halves} onChange={(e) => patch({halves: Number(e.target.value)})}>
              {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <label className="label">Minutes par période
            <input className="input mt-1" type="number" min="1" max="60" value={draft.minutes}
              onChange={(e) => patch({minutes: Number(e.target.value)})} />
          </label>
        </section>
        {online && <VenueSelect value={draft.map} change={changeMap} userId={owner ?? undefined} initialVenue={params.get('complexe')} />}
      </div>}

      {step === 2 && <section className="card space-y-3" aria-labelledby="capture-title">
        <h2 id="capture-title" className="font-semibold">Préparer la captation</h2>
        <label className="label">Matériel
          <select className="input mt-1" value={draft.source} onChange={(e) => patch({source: e.target.value as FieldDraft['source']})}>
            <option value="phone_upload">Téléphone</option>
            <option value="action_cam">Caméra d’action</option>
            <option value="panoramic">Caméra tactique ou panoramique</option>
            <option value="veo">Caméra tactique 180° / grand angle</option>
            <option value="drone">Drone</option>
            <option value="screen_capture">Autre fichier vidéo</option>
          </select>
        </label>
        <label className="label">Position de la caméra
          <select className="input mt-1" value={draft.position} onChange={(e) => patch({position: e.target.value as FieldDraft['position']})}>
            <option value="unknown">À préciser</option>
            <option value="sideline_center">Milieu de la touche</option>
            <option value="sideline_offset">Le long de la touche</option>
            <option value="elevated">En hauteur</option>
            <option value="behind_goal">Derrière le but</option>
            <option value="corner">Au coin du terrain</option>
            <option value="handheld">À la main</option>
          </select>
        </label>
        <label className="label">Cadrage
          <select className="input mt-1" value={draft.camera} onChange={(e) => patch({camera: e.target.value as FieldDraft['camera']})}>
            <option value="unknown">À préciser après la vidéo</option>
            <option value="fixed_wide">Plan fixe large</option>
            <option value="handheld">Caméra mobile ou à la main</option>
            <option value="closed">Terrain fermé</option>
            <option value="multi_cam">Plusieurs caméras</option>
          </select>
        </label>
        <label className="label">Visibilité du match
          <select className="input mt-1" value={draft.visibility} onChange={(e) => patch({visibility: e.target.value as FieldDraft['visibility']})}>
            <option value="private">Privé</option><option value="link">Par lien</option><option value="public">Public</option>
          </select>
        </label>
        {draft.visibility !== 'private' && <p className="text-sm text-white/65">Vérifie les autorisations de captation et de partage avant de rendre le match accessible.</p>}
        <p className="text-sm text-white/65">{draft.teams[0].label} – {draft.teams[1].label} · {draft.format} · {draft.halves} × {draft.minutes} min.</p>
        <p className="text-sm text-white/65">Après création, tu pourras filmer ou importer. Les repères se placent sur un aperçu réel de la vidéo.</p>
      </section>}

      {message && <p className="text-sm text-alert" role="alert">{message}</p>}
      <div className="flex flex-wrap gap-2 pb-3">
        {step > 0 && <button className="btn-ghost flex-1" onClick={() => { patch({step: step - 1}); setMessage('') }}>Précédent</button>}
        {step < 2
          ? <button className="btn-primary flex-1" onClick={() => { patch({step: step + 1}); setMessage('') }}>Suivant</button>
          : <button className="btn-primary flex-1" disabled={busy} onClick={() => void create()}>Créer et préparer la vidéo</button>}
      </div>
      <Link to="/" className="btn-ghost w-full">Quitter et garder le brouillon</Link>
    </div>
  )
}
