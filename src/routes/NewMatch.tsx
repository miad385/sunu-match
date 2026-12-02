import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { VenueSelect, emptyMap } from '../components/VenueSelect'
import { supabase } from '../lib/supabase'
import { useApp } from '../store'
import { FORMAT_PRESETS, MARKINGS, SURFACES, expectedConfidence, presetFor } from '../lib/formats'
import type { MatchFormat, PitchMarking, Surface, Visibility } from '../lib/types'

/** Objectif de conception : un match créé en moins de 60 secondes, au bord du terrain, au pouce. */
export default function NewMatch() {
  const { session } = useApp()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [map, setMap] = useState(emptyMap)
  const [format, setFormat] = useState<MatchFormat>('11v11')
  const preset = useMemo(() => presetFor(format), [format])
  const [lengthM, setLengthM] = useState(preset.length_m)
  const [widthM, setWidthM] = useState(preset.width_m)
  const [marking, setMarking] = useState<PitchMarking>(preset.marking)
  const [surface, setSurface] = useState<Surface>('grass')
  const [halfMinutes, setHalfMinutes] = useState(preset.halfMinutes)
  const [labelA, setLabelA] = useState('Équipe A')
  const [labelB, setLabelB] = useState('Équipe B')
  const [colorA, setColorA] = useState('#f2b01e')
  const [colorB, setColorB] = useState('#3b82f6')
  const [visibility, setVisibility] = useState<Visibility>('link')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<{ id: string; code: string; qr: string } | null>(null)

  function applyFormat(f: MatchFormat) {
    const p = presetFor(f)
    setFormat(f)
    setLengthM(p.length_m)
    setWidthM(p.width_m)
    setMarking(p.marking)
    setHalfMinutes(p.halfMinutes)
  }

  const confidence = expectedConfidence(marking, 1, false)

  async function create() {
    if (!session) return
    setBusy(true)
    setError(null)
    try {
      const { data: pitch, error: ePitch } = await supabase
        .from('pitch_profiles')
        .insert({
          label: `${format} ${lengthM}×${widthM} m`,
          length_m: lengthM,
          width_m: widthM,
          marking,
          surface,
          is_estimated: marking === 'none',
          created_by: session.user.id,
        })
        .select('id')
        .single()
      if (ePitch) throw ePitch

      // La politique de lecture s'appuie sur le match en base. La relire dans
      // une requête distincte rend la création possible hors mode admin.
      const matchId = crypto.randomUUID()
      const { error: eMatch } = await supabase
        .from('matches')
        .insert({
          id: matchId,
          format,
          pitch_profile_id: pitch!.id,
          ...map,
          kickoff_at: new Date().toISOString(),
          half_minutes: halfMinutes,
          visibility,
          owner_id: session.user.id,
          status: 'draft',
        })
      if (eMatch) throw eMatch
      const { data: match, error: eReadMatch } = await supabase
        .from('matches').select('join_code').eq('id', matchId).single()
      if (eReadMatch) throw eReadMatch

      const { error: eTeams } = await supabase.from('match_teams').insert([
        { match_id: matchId, side: 'A', label: labelA, color: colorA },
        { match_id: matchId, side: 'B', label: labelB, color: colorB },
      ])
      if (eTeams) throw eTeams

      const code = (match as { join_code: string }).join_code
      const { default: QRCode } = await import('qrcode')
      const qr = await QRCode.toDataURL(`${window.location.origin}/rejoindre?code=${code}`, {
        margin: 1,
        width: 320,
        color: { dark: '#0a0f0d', light: '#ffffff' },
      })
      setCreated({ id: matchId, code, qr })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (created) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Match créé</h1>
        <div className="card space-y-3 text-center">
          <p className="text-sm text-white/60">
            Fais scanner ce code aux joueurs : ils se rattachent au match et récupéreront leurs clips.
          </p>
          <img src={created.qr} alt="QR code du match" className="mx-auto w-48 rounded-xl bg-white p-2" />
          <div className="text-2xl font-bold tracking-[0.2em]">{created.code}</div>
        </div>
        <button className="btn-primary w-full" onClick={() => nav(`/match/${created.id}/filmer`)}>
          Filmer maintenant
        </button>
        <button className="btn-ghost w-full" onClick={() => nav(`/match/${created.id}`)}>
          Voir la page du match
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Nouveau match</h1>
      <VenueSelect value={map} change={setMap} userId={session?.user.id} initialVenue={params.get("complexe")}/>

      <section className="space-y-2">
        <span className="label">Format</span>
        <div className="grid grid-cols-3 gap-2">
          {FORMAT_PRESETS.map((p) => (
            <button
              key={p.format}
              onClick={() => applyFormat(p.format)}
              className={`rounded-xl border px-2 py-3 text-sm font-semibold ${
                format === p.format ? 'border-pitch bg-pitch/20 text-white' : 'border-line bg-card text-white/70'
              }`}
            >
              {p.format}
            </button>
          ))}
        </div>
      </section>

      <section className="card space-y-3">
        <span className="label">Terrain</span>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="len">Longueur (m)</label>
            <input id="len" className="input" type="number" inputMode="numeric" value={lengthM}
              onChange={(e) => setLengthM(Number(e.target.value))} />
          </div>
          <div>
            <label className="label" htmlFor="wid">Largeur (m)</label>
            <input id="wid" className="input" type="number" inputMode="numeric" value={widthM}
              onChange={(e) => setWidthM(Number(e.target.value))} />
          </div>
        </div>
        <p className="text-[11px] text-white/45">
          Ces dimensions servent d'échelle réelle à l'analyse : des distances et des vitesses justes
          en dépendent. Si tu ne sais pas, laisse la valeur proposée, on corrigera.
        </p>
        <div>
          <span className="label">Marquage</span>
          <div className="grid grid-cols-2 gap-2">
            {MARKINGS.map((m) => (
              <button key={m.value} onClick={() => setMarking(m.value)}
                className={`rounded-xl border px-3 py-2 text-left text-sm ${
                  marking === m.value ? 'border-pitch bg-pitch/20' : 'border-line bg-night'
                }`}>
                <div className="font-semibold">{m.label}</div>
                <div className="text-[11px] text-white/50">{m.hint}</div>
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="surf">Surface</label>
          <select id="surf" className="input" value={surface} onChange={(e) => setSurface(e.target.value as Surface)}>
            {SURFACES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="half">Durée d'une mi-temps (min)</label>
          <input id="half" className="input" type="number" inputMode="numeric" value={halfMinutes}
            onChange={(e) => setHalfMinutes(Number(e.target.value))} />
        </div>
      </section>

      <section className="card space-y-3">
        <span className="label">Équipes</span>
        {([['A', labelA, setLabelA, colorA, setColorA], ['B', labelB, setLabelB, colorB, setColorB]] as const).map(
          ([side, label, setLabel, color, setColor]) => (
            <div key={side} className="flex items-center gap-2">
              <input
                className="input flex-1"
                value={label}
                onChange={(e) => (setLabel as (v: string) => void)(e.target.value)}
                aria-label={`Nom de l'équipe ${side}`}
              />
              <input
                type="color"
                className="h-12 w-12 rounded-xl border border-line bg-night"
                value={color}
                onChange={(e) => (setColor as (v: string) => void)(e.target.value)}
                aria-label={`Couleur de l'équipe ${side}`}
              />
            </div>
          ),
        )}
        <p className="text-[11px] text-white/45">
          Les couleurs servent à l'IA pour séparer les deux équipes. Choisis au plus près des maillots réels.
        </p>
      </section>

      <section className="card space-y-2">
        <span className="label">Qui peut voir ce match</span>
        {(
          [
            ['link', 'Par lien', 'Seules les personnes qui ont le code y accèdent'],
            ['public', 'Public', 'Visible de tous — interdit si un mineur sans autorisation est aligné'],
            ['private', 'Privé', 'Toi et les joueurs alignés seulement'],
          ] as const
        ).map(([v, label, hint]) => (
          <button key={v} onClick={() => setVisibility(v)}
            className={`w-full rounded-xl border px-3 py-2 text-left text-sm ${
              visibility === v ? 'border-pitch bg-pitch/20' : 'border-line bg-night'
            }`}>
            <div className="font-semibold">{label}</div>
            <div className="text-[11px] text-white/50">{hint}</div>
          </button>
        ))}
      </section>

      <div className="card text-sm text-white/70">
        Fiabilité attendue de l'analyse avec un téléphone : <strong>{Math.round(confidence * 100)} %</strong>.
        Place le téléphone en hauteur et au milieu de la touche pour gagner environ 6 points.
      </div>

      {error && <p className="text-sm text-alert">{error}</p>}
      <button className="btn-primary w-full" disabled={busy} onClick={() => void create()}>
        {busy ? 'Création…' : 'Créer le match'}
      </button>
    </div>
  )
}
