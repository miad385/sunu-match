/**
 * Matériel et placement (lot 7A) : calculateur de hauteur, recul et orientation selon le
 * terrain réel et le téléphone, schéma vu du dessus, matériel conseillé et check-list.
 * Calcul fait dans le navigateur (modèle sténopé, src/lib/placement.ts), sans réseau.
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Ruler, Smartphone, TriangleAlert, Video } from 'lucide-react'
import { usePageTitle } from '../hooks/usePageTitle'
import type { PhoneCount } from '../lib/captureSlots'
import {
  LENSES, PITCHES, VERDICT_LABEL, coverPlan, coverVerdict, minSetback, recommendHeight, verdict,
  type CoverPlan, type Pitch, type Placement,
} from '../lib/placement'

const HEIGHTS = [2.1, 2.6, 3, 4, 5, 6, 7, 8]

const VERDICT_TONE = {
  excellent: 'border-ok/30 bg-ok/10 text-ok',
  bon: 'border-ok/30 bg-ok/10 text-ok',
  limite: 'border-warn/30 bg-warn/10 text-warn',
  insuffisant: 'border-bad/30 bg-bad/10 text-bad',
} as const

function fmt(n: number, d = 1) {
  return n.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: 0 })
}

/** Schéma vu du dessus : terrain, mât à la médiane, cônes de vision des téléphones. */
function TopView({ pitch, pl, phones, hfov }: { pitch: Pitch; pl: Placement | null; phones: PhoneCount; hfov: number }) {
  const pad = 4
  const setback = pl?.setback ?? 0
  const W = pitch.length + pad * 2
  const H = pitch.width + setback + pad * 2
  const x0 = pad
  const y0 = pad
  const mastX = x0 + pitch.length / 2
  const mastY = y0 + pitch.width + setback
  const ray = (deg: number, len: number) => {
    const a = (deg * Math.PI) / 180
    return `${mastX + Math.sin(a) * len},${mastY - Math.cos(a) * len}`
  }
  const len = Math.hypot(pitch.length / 2, pitch.width + setback) * 1.05
  const half = hfov / 2
  const cones = pl ? (phones === 1 ? [0] : phones === 2 ? [pl.yaw, -pl.yaw] : [pl.yaw, 0, -pl.yaw]) : []
  const text = Math.min(2.6, pitch.length / 18)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Schéma vu du dessus : mât à ${fmt(setback)} m de la ligne de touche, à la ligne médiane`} className="h-auto w-full">
      <defs>
        <clipPath id="pitch-clip"><rect x={x0} y={y0} width={pitch.length} height={pitch.width} /></clipPath>
      </defs>
      <rect x={x0} y={y0} width={pitch.length} height={pitch.width} rx={0.6} className="fill-pitch/10" />
      <line x1={mastX} y1={y0} x2={mastX} y2={y0 + pitch.width} className="stroke-pitch" strokeWidth={0.3} />
      <circle cx={mastX} cy={y0 + pitch.width / 2} r={pitch.circle} className="fill-none stroke-pitch" strokeWidth={0.3} />
      <g clipPath="url(#pitch-clip)">
        {cones.map((yaw, i) => (
          <polygon key={i} points={`${mastX},${mastY} ${ray(yaw - half, len)} ${ray(yaw + half, len)}`}
            className={['fill-info/25', phones === 3 ? 'fill-pitch/25' : 'fill-teranga/25', 'fill-teranga/25'][i]} />
        ))}
      </g>
      <rect x={x0} y={y0} width={pitch.length} height={pitch.width} rx={0.6} className="fill-none stroke-pitch" strokeWidth={0.35} />
      {phones > 1 && (
        <g fontSize={text} className="fill-ink/70">
          <text x={x0 + 1} y={y0 + text * 1.4}>Gauche</text>
          {phones === 3 && <text x={mastX + 0.6} y={y0 + text * 1.4}>Centre</text>}
          <text x={x0 + pitch.length - 1} y={y0 + text * 1.4} textAnchor="end">Droite</text>
        </g>
      )}
      <line x1={mastX} y1={y0 + pitch.width} x2={mastX} y2={mastY} className="stroke-ink/40" strokeWidth={0.25} strokeDasharray="1 1" />
      <circle cx={mastX} cy={mastY} r={text * 0.45} className="fill-ink" />
      <text x={mastX + text * 0.8} y={mastY + text * 0.4} className="fill-ink/70" fontSize={text}>mât</text>
    </svg>
  )
}

export default function Equipment() {
  usePageTitle('Matériel et placement')
  const [pitchId, setPitchId] = useState('11s')
  const [custom, setCustom] = useState({ length: 90, width: 55 })
  const [lensId, setLensId] = useState('uw4k')
  const [phones, setPhones] = useState<PhoneCount>(2)
  const [fence, setFence] = useState(0) // recul imposé en mètres, 0 = libre
  const [height, setHeight] = useState<number | null>(null)

  const pitch: Pitch = pitchId === 'custom'
    ? { id: 'custom', label: 'Mon terrain', length: custom.length, width: custom.width, circle: custom.length >= 80 ? 9.15 : 6 }
    : PITCHES.find((p) => p.id === pitchId) ?? PITCHES[0]
  const lens = LENSES.find((l) => l.id === lensId) ?? LENSES[0]

  // Trois téléphones, ou un grillage derrière la touche : on calcule la part du terrain couverte.
  const imposed = phones === 3 || fence > 0
  const rec = useMemo(() => {
    if (!imposed) return recommendHeight(pitch, lens, phones as 1 | 2)
    for (const height of [3, 4, 5, 6]) {
      const placement = coverPlan(pitch, fence || 1, height, lens, phones)
      if (['excellent', 'bon'].includes(coverVerdict(placement))) return { height, placement: placement as Placement }
    }
    return null
  }, [pitch.length, pitch.width, lens.id, phones, fence, imposed])
  const h = height ?? rec?.height ?? (imposed ? 3 : 6)
  const pl = useMemo<Placement | null>(
    () => (imposed ? coverPlan(pitch, fence || 1, h, lens, phones) : minSetback(pitch, h, lens, phones as 1 | 2)),
    [pitch.length, pitch.width, lens.id, phones, fence, imposed, h],
  )
  const cover = imposed ? pl as CoverPlan | null : null
  const v = imposed ? coverVerdict(cover) : verdict(pl)

  return (
    <div className="space-y-8">
      <header className="sm-enter space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pitch">Filmer</p>
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Matériel et placement</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-ink/70">
          Indique ton terrain et ton téléphone : on calcule la hauteur, le recul et l’orientation qui couvrent tout le terrain avec la meilleure précision.
        </p>
      </header>

      <figure className="sm-enter overflow-hidden rounded-2xl border border-line bg-black">
        <video src="/media/mode-2-telephones.mp4" poster="/media/mode-2-telephones.jpg" controls playsInline preload="none" className="aspect-video w-full">
          Le mode 2 téléphones en 50 secondes.
        </video>
        <figcaption className="sr-only">Vidéo : le mode 2 téléphones en 50 secondes (mât, cadrage guidé, signal de synchro, résultat).</figcaption>
      </figure>

      <section className="sm-enter grid gap-5 lg:grid-cols-[minmax(0,360px)_1fr]" aria-label="Calculateur">
        <form className="card space-y-4" onSubmit={(e) => e.preventDefault()}>
          <div>
            <label htmlFor="pitch" className="label">Terrain</label>
            <select id="pitch" value={pitchId} onChange={(e) => { setPitchId(e.target.value); setHeight(null) }} className="input">
              {PITCHES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              <option value="custom">Mon terrain (dimensions mesurées)</option>
            </select>
          </div>
          {pitchId === 'custom' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="len" className="label">Longueur (m)</label>
                <input id="len" type="number" inputMode="decimal" min={20} max={120} value={custom.length}
                  onChange={(e) => setCustom((c) => ({ ...c, length: Math.min(120, Math.max(20, Number(e.target.value) || 20)) }))} className="input" />
              </div>
              <div>
                <label htmlFor="wid" className="label">Largeur (m)</label>
                <input id="wid" type="number" inputMode="decimal" min={15} max={90} value={custom.width}
                  onChange={(e) => setCustom((c) => ({ ...c, width: Math.min(90, Math.max(15, Number(e.target.value) || 15)) }))} className="input" />
              </div>
            </div>
          )}
          <div>
            <label htmlFor="lens" className="label">Objectif du téléphone</label>
            <select id="lens" value={lensId} onChange={(e) => { setLensId(e.target.value); setHeight(null) }} className="input">
              {LENSES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </div>
          <fieldset>
            <legend className="label">Nombre de téléphones</legend>
            <div className="grid grid-cols-3 gap-2" role="radiogroup">
              {([1, 2, 3] as const).map((n) => (
                <button key={n} type="button" role="radio" aria-checked={phones === n} onClick={() => { setPhones(n); setHeight(null) }}
                  className={`min-h-[48px] rounded-xl border text-sm font-medium transition ${phones === n ? 'border-pitch bg-pitch/10 text-ink' : 'border-line text-ink/70 hover:bg-ink/5'}`}>
                  {n} téléphone{n > 1 ? 's' : ''}
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="fence" className="label">Place derrière la ligne de touche</label>
            <select id="fence" value={fence} onChange={(e) => { setFence(Number(e.target.value)); setHeight(null) }} className="input">
              <option value={0}>Libre, je peux reculer</option>
              {[0.5, 1, 2, 3, 5].map((d) => <option key={d} value={d}>Grillage ou mur à {fmt(d)} m</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="h" className="label">Hauteur de l’objectif : <span className="font-semibold text-ink tabular-nums">{fmt(h)} m</span>
              {rec && height === null && <span className="ml-1 text-ok">(conseillée)</span>}
            </label>
            <input id="h" type="range" min={0} max={HEIGHTS.length - 1} step={1} value={Math.max(0, HEIGHTS.indexOf(h))}
              onChange={(e) => setHeight(HEIGHTS[Number(e.target.value)])} className="w-full accent-[rgb(11,122,59)]"
              aria-valuetext={`${fmt(h)} mètres`} />
            <div className="mt-1 flex justify-between text-[11px] text-ink/50 tabular-nums">{HEIGHTS.map((x) => <span key={x}>{fmt(x)}</span>)}</div>
          </div>
        </form>

        <div className="space-y-4">
          <div className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${VERDICT_TONE[v]}`} role="status">
            {v === 'insuffisant' || v === 'limite' ? <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />}
            <div className="text-sm">
              <p className="font-semibold">{cover && cover.share < 0.95 ? `${Math.round(cover.share * 100)} % du terrain filmé : ${phones < 3 ? 'ajoute un téléphone' : 'monte plus haut'} ou passe au grand angle` : VERDICT_LABEL[v]}</p>
              {!pl && !imposed && <p className="mt-0.5 text-ink/75">Ce téléphone ne peut pas cadrer tout le terrain depuis ce point, même avec 40 m de recul.</p>}
              {pl && rec && h < rec.height && <p className="mt-0.5 text-ink/75">À {fmt(rec.height)} m, la qualité devient « bonne ».</p>}
              {!rec && !imposed && <p className="mt-0.5 text-ink/75">Aucune hauteur jusqu’à 8 m ne suffit avec cet objectif{phones === 1 ? ' : passe à 2 téléphones' : ''}.</p>}
            </div>
          </div>

          {pl && (
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                cover
                  ? { k: 'Terrain filmé', v: `${Math.round(cover.share * 100)} %`, hint: `mât à ${fmt(pl.setback)} m de la touche` }
                  : { k: 'Recul minimal', v: `${fmt(pl.setback)} m`, hint: 'derrière la touche' },
                { k: 'Orientation', v: phones === 1 ? 'Face' : `${fmt(Math.abs(pl.yaw), 0)}°`, hint: phones === 1 ? 'au centre' : phones === 2 ? 'chacun vers sa moitié' : 'gauche et droite, le 3e en face' },
                { k: 'Inclinaison', v: `${fmt(pl.tilt, 0)}°`, hint: cover?.tiltCentre != null && cover.tiltCentre !== pl.tilt ? `vers le bas (centre : ${cover.tiltCentre}°)` : 'vers le bas' },
                { k: 'Précision au fond', v: `${fmt(pl.depthFarCorner, 2)} m`, hint: `ballon ≈ ${fmt(pl.ballFarCorner)} px` },
              ].map((x) => (
                <div key={x.k} className="card">
                  <dt className="text-xs text-ink/60">{x.k}</dt>
                  <dd className="mt-1 text-xl font-bold tabular-nums text-ink">{x.v}</dd>
                  <dd className="text-xs text-ink/55">{x.hint}</dd>
                </div>
              ))}
            </dl>
          )}

          <figure className="card">
            <TopView pitch={pitch} pl={pl} phones={phones} hfov={lens.hfov} />
            <figcaption className="mt-2 text-xs text-ink/60">
              Vue du dessus. Le mât se place à la ligne médiane{pl ? `, à ${fmt(pl.setback)} m de la touche` : ''}. Plus le recul est grand, plus il faut monter pour garder la précision.
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="sm-enter space-y-3">
        <h2 className="text-lg font-semibold text-ink">Matériel conseillé (2 ou 3 téléphones)</h2>
        <ul className="grid gap-3 sm:grid-cols-3">
          {[
            { icon: Ruler, t: 'Un mât ou pied lumière stable', d: 'Au moins 2,6 m, idéalement 4 à 6 m pour un grand terrain. Avec un grillage : pince solide en haut du grillage, objectifs devant une maille.' },
            { icon: Smartphone, t: 'Un support par téléphone', d: 'Barre courte ou bras rigides : objectifs collés les uns aux autres (moins de 12 cm), chacun vers sa partie du terrain.' },
            { icon: Video, t: 'Des pinces fermes', d: 'Un téléphone qui bouge pendant le match oblige à recaler l’image.' },
          ].map(({ icon: Icon, t, d }) => (
            <li key={t} className="card space-y-1.5">
              <Icon className="h-5 w-5 text-pitch" aria-hidden />
              <p className="font-medium text-ink">{t}</p>
              <p className="text-sm text-ink/65">{d}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="sm-enter space-y-3">
        <h2 className="text-lg font-semibold text-ink">Le jour du match</h2>
        <ol className="space-y-2">
          {[
            'Batterie au-delà de 80 %, notifications coupées, luminosité réduite, au moins 10 Go libres par téléphone.',
            'Objectif 0,5×, format paysage, 30 images/s, stabilisation désactivée.',
            'Cadre avec l’assistant de l’écran « Filmer » : niveau à plat, lignes visibles, bande de terrain commune entre voisins.',
            'Démarre tous les téléphones ensemble depuis celui de gauche. Sans réseau, démarre-les un par un puis touche « Signal de synchro ».',
            'Ne touche plus au mât pendant le match : si un téléphone bouge, l’analyse le détecte et recale l’image.',
          ].map((t, i) => (
            <li key={t} className="flex gap-3 text-sm text-ink/80">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-pitch/15 text-xs font-bold text-pitch">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
        <Link to="/match/nouveau" className="btn-primary min-h-[48px]"><Video className="h-4 w-4" aria-hidden /> Filmer un match</Link>
      </section>
    </div>
  )
}
