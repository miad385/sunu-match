import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { LocateFixed, MapPin, Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { locateVenue, nearestVenue } from '../lib/venueMap'
import { estimateZoneDimensions, satelliteThumbUrl } from '../lib/satelliteGeo'
import type { PitchMarking } from '../lib/types'

type Choice = { id: string; name: string }
type PitchChoice = Choice & { polygon_m?: number[][] | null }
type Field = { id: string; length_m?: number | null; width_m?: number | null; venue_pitches: PitchChoice[]; venue_camera_spots: Choice[] }
type Venue = Choice & {
  city?: string | null
  lat: number | null
  lon: number | null
  panorama_photo_url?: string | null
  venue_fields: Field[]
}
export type MatchMap = { venue_id: string | null; venue_pitch_id: string | null; camera_spot_id: string | null }
export const emptyMap: MatchMap = { venue_id: null, venue_pitch_id: null, camera_spot_id: null }

export interface SelectedPitchMeta {
  length_m: number
  width_m: number
  marking: PitchMarking
}

/**
 * Sélecteur visuel de complexe & zone de terrain (cartes avec aperçu satellite / photo
 * plutôt qu'une liste déroulante brute) + synchronisation automatique des dimensions.
 */
export function VenueSelect({
  value,
  change,
  userId,
  initialVenue,
  onPitchMeta,
}: {
  value: MatchMap
  change: (v: MatchMap) => void
  userId?: string
  initialVenue: string | null
  onPitchMeta?: (meta: SelectedPitchMeta) => void
}) {
  const [venues, setVenues] = useState<Venue[]>([])
  const [notice, setNotice] = useState('')
  const [last, setLast] = useState<Record<string, string>>({})

  useEffect(() => {
    let current = true
    async function load() {
      const sb = supabase as unknown as { from: (t: string) => ReturnType<typeof supabase.from> }
      const { data, error } = await sb
        .from('venues')
        .select('id,name,city,lat,lon,panorama_photo_url,venue_fields(id,length_m,width_m,venue_pitches(id,name,polygon_m),venue_camera_spots(id,name))')
        .order('name')
      if (!current) return
      if (error) { setNotice(error.message); return }
      const all = ((data ?? []) as unknown as Venue[]).filter((v) => v.venue_fields.some((f) => f.venue_pitches.length))
      setVenues(all)
      const previous: Record<string, string> = {}
      if (userId) {
        const history = await supabase.from('matches').select('venue_id,camera_spot_id').eq('owner_id', userId)
          .not('camera_spot_id', 'is', null).order('created_at', { ascending: false })
        for (const row of history.data ?? []) previous[row.venue_id] ??= row.camera_spot_id
      }
      if (!current) return
      setLast(previous)
      const chosen = all.find((v) => v.id === initialVenue)
      if (chosen) {
        const nextMap = selectVenue(chosen, previous)
        change(nextMap)
        emitMeta(chosen, nextMap.venue_pitch_id, onPitchMeta)
      }
    }
    void load()
    return () => { current = false }
  }, [userId, initialVenue, change, onPitchMeta])

  const venue = venues.find((v) => v.id === value.venue_id)
  const field = venue?.venue_fields.find((f) => f.venue_pitches.some((p) => p.id === value.venue_pitch_id))

  function pickVenue(chosen: Venue | undefined, pitchId?: string) {
    const next = selectVenue(chosen, last, pitchId)
    change(next)
    if (chosen) emitMeta(chosen, next.venue_pitch_id, onPitchMeta)
  }

  async function nearby() {
    try {
      const nearest = nearestVenue(await locateVenue(), venues)
      if (nearest) {
        pickVenue(nearest)
        setNotice(`Complexe détecté à moins de 300 m : ${nearest.name}.`)
      } else {
        setNotice('Aucun complexe cartographié à moins de 300 m. Ajoute-le avec la vue satellite !')
      }
    } catch {
      setNotice('GPS indisponible. Sélectionne un complexe ci-dessous ou ajoute-le sur la carte satellite.')
    }
  }

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-ink">Complexe & zone de terrain</h3>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => void nearby()}>
            <LocateFixed className="h-3.5 w-3.5 text-pitch" aria-hidden /> Près de moi (GPS)
          </button>
          <Link className="btn-primary px-2.5 py-1.5 text-xs" to="/complexes/nouveau">
            <Plus className="h-3.5 w-3.5" aria-hidden /> Ajouter sur carte satellite
          </Link>
        </div>
      </div>

      {notice && <p role="status" className="text-xs text-ok">{notice}</p>}

      {/* Cartes visuelles des complexes enregistrés (photo panoramique ou vue satellite) */}
      <div className="grid gap-2.5 sm:grid-cols-2">
        {venues.map((v) => {
          const active = v.id === value.venue_id
          const thumb = v.panorama_photo_url || satelliteThumbUrl(v.lat, v.lon, 17)
          const zoneCount = v.venue_fields.reduce((acc, f) => acc + f.venue_pitches.length, 0)
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => pickVenue(v)}
              className={`group overflow-hidden rounded-2xl border text-left transition ${
                active ? 'border-pitch bg-pitch/15 ring-1 ring-pitch' : 'border-line bg-night/50 hover:border-pitch/50'
              }`}
            >
              <div className="relative h-24 w-full overflow-hidden bg-night">
                {thumb ? (
                  <img src={thumb} alt={`Vue de ${v.name}`} className="h-full w-full object-cover transition group-hover:scale-105" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-ink/50">
                    <MapPin className="mr-1 h-4 w-4 text-pitch" aria-hidden /> Aperçu indisponible
                  </div>
                )}
                {active && (
                  <span className="absolute right-2 top-2 rounded-full bg-pitch px-2 py-0.5 text-[10px] font-bold text-white">
                    Sélectionné ✓
                  </span>
                )}
              </div>
              <div className="p-2.5">
                <p className="truncate text-sm font-semibold text-ink">{v.name}</p>
                <p className="text-xs text-ink/60">
                  {v.city || 'Terrain géolocalisé'} · {zoneCount} zone{zoneCount > 1 ? 's' : ''}
                </p>
              </div>
            </button>
          )
        })}

        <button
          type="button"
          onClick={() => change(emptyMap)}
          className={`flex min-h-[120px] flex-col items-center justify-center rounded-2xl border border-dashed p-3 text-center text-xs transition ${
            !value.venue_id ? 'border-pitch bg-pitch/10 text-ink' : 'border-line text-ink/65 hover:border-ink/30'
          }`}
        >
          <span className="font-semibold">Sans complexe cartographié</span>
          <span className="mt-0.5 text-[11px] opacity-75">Utiliser uniquement les dimensions saisies au-dessus</span>
        </button>
      </div>

      {/* Choix visuel de la zone (Complet / Demi-terrain / Quart) avec synchro auto des dimensions */}
      {venue && (
        <div className="space-y-2 border-t border-line/60 pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink/65">
            Zone jouée sur {venue.name}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {venue.venue_fields.flatMap((f) =>
              f.venue_pitches.map((p) => {
                const active = p.id === value.venue_pitch_id
                const dims = estimateZoneDimensions(p.polygon_m, f.length_m, f.width_m)
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => pickVenue(venue, p.id)}
                    className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-left text-xs transition ${
                      active ? 'border-pitch bg-pitch text-white font-semibold' : 'border-line bg-night/60 text-ink/80 hover:border-pitch/50'
                    }`}
                  >
                    <span>{p.name}</span>
                    {dims && (
                      <span className={`ml-1.5 text-[10px] ${active ? 'text-white/85' : 'text-ink/55'}`}>
                        ({dims.length_m}×{dims.width_m} m)
                      </span>
                    )}
                  </button>
                )
              }),
            )}
          </div>

          {field && field.venue_camera_spots.length > 0 && (
            <label className="label pt-1 text-xs">Poste de caméra
              <select className="input mt-1 text-sm" value={value.camera_spot_id ?? ''} onChange={(e) => change({ ...value, camera_spot_id: e.target.value || null })}>
                <option value="">Poste inconnu</option>
                {field.venue_camera_spots.map((s) => <option value={s.id} key={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
    </section>
  )
}

function emitMeta(venue: Venue, pitchId: string | null, cb?: (meta: SelectedPitchMeta) => void) {
  if (!cb || !pitchId) return
  for (const f of venue.venue_fields) {
    const p = f.venue_pitches.find((x) => x.id === pitchId)
    if (p) {
      const dims = estimateZoneDimensions(p.polygon_m, f.length_m, f.width_m)
      if (dims) cb(dims)
      return
    }
  }
}

function selectVenue(venue: Venue | undefined, last: Record<string, string>, pitch?: string): MatchMap {
  if (!venue) return emptyMap
  const fields = venue.venue_fields.filter((f) => f.venue_pitches.length)
  const field = (pitch
    ? fields.find((f) => f.venue_pitches.some((p) => p.id === pitch))
    : fields.find((f) => f.venue_camera_spots.some((s) => s.id === last[venue.id]))) ?? fields[0]
  return {
    venue_id: venue.id,
    venue_pitch_id: pitch ?? field.venue_pitches[0].id,
    camera_spot_id: field.venue_camera_spots.find((s) => s.id === last[venue.id])?.id ?? null,
  }
}
