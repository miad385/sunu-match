import { useRef, useState, type PointerEvent } from 'react'
import { Crosshair, Hand, LocateFixed, RotateCcw, Search, ZoomIn, ZoomOut } from 'lucide-react'
import {
  esriSatelliteTileUrl,
  latLonToTileXY,
  measurePitchFromCorners,
  tileXYToLatLon,
  type GeoCoord,
} from '../lib/satelliteGeo'
import { locateVenue } from '../lib/venueMap'

interface Props {
  initialCenter?: GeoCoord
  corners: GeoCoord[]
  onCornersChange: (corners: GeoCoord[], measured: ReturnType<typeof measurePitchFromCorners>) => void
  onCenterChange?: (center: GeoCoord) => void
}

const TILE_SIZE = 256
const VIEW_W = 640
const VIEW_H = 380

/**
 * Carte satellite HD zoomable (Esri World Imagery) utilisable sur place (GPS)
 * ou à distance (recherche lieu / glisser-zoomer) pour cliquer les 4 coins exacts d'un terrain.
 */
export function SatellitePitchPicker({ initialCenter, corners, onCornersChange, onCenterChange }: Props) {
  // Centre par défaut : Dakar (DSC / Sacré-Cœur)
  const [center, setCenter] = useState<GeoCoord>(initialCenter ?? { lat: 14.713307, lon: -17.462186 })
  const [zoom, setZoom] = useState(18)
  const [tool, setTool] = useState<'place' | 'pan'>('place')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [status, setStatus] = useState('Zoome sur le terrain puis clique ses 4 coins dans l’ordre (pour calculer longueur × largeur exactes).')
  const containerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startX: number; startY: number; startCenterTile: { x: number; y: number } } | null>(null)

  const centerTile = latLonToTileXY(center.lat, center.lon, zoom)
  const centerPxX = centerTile.x * TILE_SIZE
  const centerPxY = centerTile.y * TILE_SIZE

  const minTileX = Math.floor((centerPxX - VIEW_W / 2) / TILE_SIZE)
  const maxTileX = Math.floor((centerPxX + VIEW_W / 2) / TILE_SIZE)
  const minTileY = Math.floor((centerPxY - VIEW_H / 2) / TILE_SIZE)
  const maxTileY = Math.floor((centerPxY + VIEW_H / 2) / TILE_SIZE)

  const tiles: { x: number; y: number; left: number; top: number; url: string }[] = []
  for (let tx = minTileX; tx <= maxTileX; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      tiles.push({
        x: tx,
        y: ty,
        left: tx * TILE_SIZE - centerPxX + VIEW_W / 2,
        top: ty * TILE_SIZE - centerPxY + VIEW_H / 2,
        url: esriSatelliteTileUrl(zoom, tx, ty),
      })
    }
  }

  function geoToViewPx(c: GeoCoord): { x: number; y: number } {
    const t = latLonToTileXY(c.lat, c.lon, zoom)
    return {
      x: t.x * TILE_SIZE - centerPxX + VIEW_W / 2,
      y: t.y * TILE_SIZE - centerPxY + VIEW_H / 2,
    }
  }

  function clientToGeo(clientX: number, clientY: number): GeoCoord | null {
    const el = containerRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    const vx = ((clientX - rect.left) / rect.width) * VIEW_W
    const vy = ((clientY - rect.top) / rect.height) * VIEW_H
    const worldTileX = (centerPxX + (vx - VIEW_W / 2)) / TILE_SIZE
    const worldTileY = (centerPxY + (vy - VIEW_H / 2)) / TILE_SIZE
    return tileXYToLatLon(worldTileX, worldTileY, zoom)
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (tool === 'pan') {
      dragRef.current = { startX: e.clientX, startY: e.clientY, startCenterTile: centerTile }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    const geo = clientToGeo(e.clientX, e.clientY)
    if (!geo) return
    const next = corners.length >= 4 ? [geo] : [...corners, geo]
    const measured = measurePitchFromCorners(next)
    onCornersChange(next, measured)
    if (measured) {
      setStatus(`Terrain mesuré automatiquement : ${measured.length_m} × ${measured.width_m} m (orientation ${measured.bearing_deg}°).`)
    } else {
      setStatus(`Coin ${next.length}/4 placé. Clique le coin suivant autour du terrain.`)
    }
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    const el = containerRef.current
    if (!d || !el) return
    const rect = el.getBoundingClientRect()
    const dx = ((e.clientX - d.startX) / rect.width) * VIEW_W
    const dy = ((e.clientY - d.startY) / rect.height) * VIEW_H
    const next = tileXYToLatLon(d.startCenterTile.x - dx / TILE_SIZE, d.startCenterTile.y - dy / TILE_SIZE, zoom)
    setCenter(next)
    onCenterChange?.(next)
  }

  function onPointerUp() {
    dragRef.current = null
  }

  async function searchPlace() {
    if (!query.trim()) return
    setSearching(true)
    setStatus('Recherche sur la carte satellite…')
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query.trim())}`
      const res = await fetch(url, { headers: { Accept: 'application/json' } })
      const data = (await res.json()) as { lat?: string; lon?: string; display_name?: string }[]
      if (data?.[0]?.lat && data[0].lon) {
        const next = { lat: Number(data[0].lat), lon: Number(data[0].lon) }
        setCenter(next)
        setZoom(18)
        onCenterChange?.(next)
        setStatus(`Centré sur : ${data[0].display_name?.split(',').slice(0, 2).join(', ') ?? query}`)
      } else {
        setStatus('Lieu introuvable. Essaie avec le nom du quartier ou de la ville (ex. Dakar Sacré-Cœur).')
      }
    } catch {
      setStatus('Recherche indisponible hors ligne. Utilise le GPS ou déplace la carte.')
    } finally {
      setSearching(false)
    }
  }

  async function centerOnGps() {
    setStatus('Localisation GPS en cours…')
    try {
      const pos = await locateVenue()
      setCenter(pos)
      setZoom(18)
      onCenterChange?.(pos)
      setStatus(`Centré sur ta position GPS (${pos.lat.toFixed(5)}, ${pos.lon.toFixed(5)}).`)
    } catch {
      setStatus('GPS indisponible. Utilise la recherche par lieu ou un lien Google Maps.')
    }
  }

  const cornerPts = corners.map(geoToViewPx)

  return (
    <div className="space-y-3 rounded-2xl border border-pitch/35 bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">Vue satellite interactive (sur place ou à distance)</p>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setTool('place')}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${tool === 'place' ? 'border-pitch bg-pitch text-white' : 'border-line text-ink/75'}`}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden /> Placer 4 coins
          </button>
          <button
            type="button"
            onClick={() => setTool('pan')}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${tool === 'pan' ? 'border-pitch bg-pitch text-white' : 'border-line text-ink/75'}`}
          >
            <Hand className="h-3.5 w-3.5" aria-hidden /> Déplacer
          </button>
          <button type="button" aria-label="Zoomer" onClick={() => setZoom((z) => Math.min(19, z + 1))} className="btn-ghost min-h-[36px] px-2">
            <ZoomIn className="h-4 w-4" aria-hidden />
          </button>
          <button type="button" aria-label="Dézoomer" onClick={() => setZoom((z) => Math.max(13, z - 1))} className="btn-ghost min-h-[36px] px-2">
            <ZoomOut className="h-4 w-4" aria-hidden />
          </button>
          {corners.length > 0 && (
            <button type="button" onClick={() => onCornersChange([], null)} className="btn-ghost min-h-[36px] px-2 text-xs text-alert">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Effacer
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="flex min-w-0 flex-1 gap-1.5">
          <input
            className="input min-w-0 flex-1 text-xs"
            placeholder="Rechercher un complexe ou quartier (ex. Dakar Sacré-Cœur)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void searchPlace() } }}
          />
          <button type="button" disabled={searching} onClick={() => void searchPlace()} className="btn-ghost px-3 text-xs">
            <Search className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
        <button type="button" onClick={() => void centerOnGps()} className="btn-ghost px-3 text-xs">
          <LocateFixed className="h-3.5 w-3.5 text-pitch" aria-hidden /> Ma position GPS
        </button>
      </div>

      <div
        ref={containerRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}`, touchAction: 'none' }}
        className={`relative w-full overflow-hidden rounded-xl border border-line bg-black select-none ${tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
      >
        {/* Tuiles satellite Esri */}
        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="h-full w-full">
          {tiles.map((t) => (
            <image
              key={`${zoom}-${t.x}-${t.y}`}
              href={t.url}
              x={t.left}
              y={t.top}
              width={TILE_SIZE}
              height={TILE_SIZE}
              preserveAspectRatio="none"
            />
          ))}
          {cornerPts.length >= 2 && (
            <polygon
              points={cornerPts.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="#22c55e38"
              stroke="#4ade80"
              strokeWidth="2.5"
            />
          )}
          {cornerPts.map((p, i) => (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r="10" fill="#facc15" stroke="#0b1f16" strokeWidth="2" />
              <text x={p.x} y={p.y + 4} fontSize="11" fontWeight="bold" textAnchor="middle" fill="#0b1f16">
                {i + 1}
              </text>
            </g>
          ))}
        </svg>
        <span className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/80">
          Zoom {zoom} · Satellite Esri
        </span>
      </div>

      <p role="status" className="text-xs text-ink/75">{status}</p>
    </div>
  )
}
