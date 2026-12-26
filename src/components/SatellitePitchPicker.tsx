import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  Check,
  Crosshair,
  Hand,
  LocateFixed,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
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
const MAX_NATIVE_ZOOM = 19
const MAX_ZOOM = 20
const MIN_ZOOM = 13

/**
 * Carte satellite HD zoomable (Esri World Imagery) utilisable sur place (GPS)
 * ou à distance (recherche / glisser-zoomer / plein écran mobile & PC)
 * pour placer et ajuster précisément les 4 coins d'un terrain.
 */
export function SatellitePitchPicker({ initialCenter, corners, onCornersChange, onCenterChange }: Props) {
  const [center, setCenter] = useState<GeoCoord>(initialCenter ?? { lat: 14.713307, lon: -17.462186 })
  const [zoom, setZoom] = useState(18)
  const [tool, setTool] = useState<'place' | 'pan'>('place')
  const [fullscreen, setFullscreen] = useState(false)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [status, setStatus] = useState('Ouvre en plein écran sur mobile, zoome puis touche les 4 coins du terrain (glisse un coin jaune pour l’ajuster).')
  const [viewSize, setViewSize] = useState({ w: 640, h: 380 })
  const containerRef = useRef<HTMLDivElement>(null)

  // Gestion unifiée des pointeurs (déplacement, drag d'un coin, tap pour placer, pinch-to-zoom)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null)
  const gestureRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startCenterTile: { x: number; y: number }
    dragCornerIdx: number | null
    moved: boolean
  } | null>(null)

  // Adapte la résolution interne du canevas à la taille réelle du conteneur (plein écran inclus)
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const sync = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 40 && rect.height > 40) {
        setViewSize({ w: Math.round(rect.width), h: Math.round(rect.height) })
      }
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const obs = new ResizeObserver(sync)
    obs.observe(el)
    return () => obs.disconnect()
  }, [fullscreen])

  // Bloque le scroll de la page arrière lorsque la carte est en plein écran
  useEffect(() => {
    if (!fullscreen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [fullscreen])

  // Au zoom 20, on sur-échantillonne proprement les tuiles natives zoom 19 (×2) pour garder une netteté sans carré gris
  const nativeZoom = Math.min(MAX_NATIVE_ZOOM, Math.floor(zoom))
  const scaleFactor = 2 ** (zoom - nativeZoom)
  const effTilePx = TILE_SIZE * scaleFactor

  const centerTile = latLonToTileXY(center.lat, center.lon, nativeZoom)
  const centerPxX = centerTile.x * effTilePx
  const centerPxY = centerTile.y * effTilePx

  const minTileX = Math.floor((centerPxX - viewSize.w / 2) / effTilePx)
  const maxTileX = Math.floor((centerPxX + viewSize.w / 2) / effTilePx)
  const minTileY = Math.floor((centerPxY - viewSize.h / 2) / effTilePx)
  const maxTileY = Math.floor((centerPxY + viewSize.h / 2) / effTilePx)

  const tiles: { x: number; y: number; left: number; top: number; url: string }[] = []
  for (let tx = minTileX; tx <= maxTileX; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      tiles.push({
        x: tx,
        y: ty,
        left: tx * effTilePx - centerPxX + viewSize.w / 2,
        top: ty * effTilePx - centerPxY + viewSize.h / 2,
        url: esriSatelliteTileUrl(nativeZoom, tx, ty),
      })
    }
  }

  function geoToViewPx(c: GeoCoord): { x: number; y: number } {
    const t = latLonToTileXY(c.lat, c.lon, nativeZoom)
    return {
      x: t.x * effTilePx - centerPxX + viewSize.w / 2,
      y: t.y * effTilePx - centerPxY + viewSize.h / 2,
    }
  }

  function clientToLocal(clientX: number, clientY: number): { vx: number; vy: number } | null {
    const el = containerRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    return {
      vx: ((clientX - rect.left) / rect.width) * viewSize.w,
      vy: ((clientY - rect.top) / rect.height) * viewSize.h,
    }
  }

  function clientToGeo(clientX: number, clientY: number): GeoCoord | null {
    const pt = clientToLocal(clientX, clientY)
    if (!pt) return null
    const worldTileX = (centerPxX + (pt.vx - viewSize.w / 2)) / effTilePx
    const worldTileY = (centerPxY + (pt.vy - viewSize.h / 2)) / effTilePx
    return tileXYToLatLon(worldTileX, worldTileY, nativeZoom)
  }

  const cornerPts = corners.map(geoToViewPx)
  const measuredNow = measurePitchFromCorners(corners)

  function updateCorners(next: GeoCoord[]) {
    const measured = measurePitchFromCorners(next)
    onCornersChange(next, measured)
    if (measured) {
      setStatus(`Terrain mesuré : ${measured.length_m} × ${measured.width_m} m (orientation ${measured.bearing_deg}°). Glisse un coin jaune pour affiner.`)
    } else if (next.length > 0) {
      setStatus(`Coin ${next.length}/4 placé. Touche le coin suivant autour du terrain.`)
    } else {
      setStatus('Coins effacés. Touche les 4 coins du terrain dans l’ordre.')
    }
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId)
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

    // Pinch-to-zoom à 2 doigts sur mobile
    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values())
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
      pinchRef.current = { dist: Math.max(1, dist), startZoom: zoom }
      gestureRef.current = null
      return
    }

    // Détecte si l'utilisateur saisit directement une poignée de coin existante (#1..#4)
    const local = clientToLocal(e.clientX, e.clientY)
    let dragCornerIdx: number | null = null
    if (local && tool === 'place') {
      let bestD = 26
      cornerPts.forEach((p, idx) => {
        const d = Math.hypot(p.x - local.vx, p.y - local.vy)
        if (d < bestD) {
          bestD = d
          dragCornerIdx = idx
        }
      })
    }

    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startCenterTile: centerTile,
      dragCornerIdx,
      moved: false,
    }
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values())
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
      const ratio = dist / pinchRef.current.dist
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(pinchRef.current.startZoom + Math.log2(ratio))))
      if (nextZoom !== zoom) setZoom(nextZoom)
      return
    }

    const g = gestureRef.current
    if (!g || g.pointerId !== e.pointerId) return
    const distPx = Math.hypot(e.clientX - g.startX, e.clientY - g.startY)
    if (distPx > 7) g.moved = true

    // Ajustement précis d'un coin saisi
    if (g.dragCornerIdx !== null) {
      const geo = clientToGeo(e.clientX, e.clientY)
      if (!geo) return
      const next = corners.map((c, idx) => (idx === g.dragCornerIdx ? geo : c))
      updateCorners(next)
      return
    }

    // Glisser déplace toujours la carte (en mode Déplacer ou dès qu'on glisse > 7 px en mode Placer)
    if (tool === 'pan' || g.moved) {
      const el = containerRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const dx = ((e.clientX - g.startX) / rect.width) * viewSize.w
      const dy = ((e.clientY - g.startY) / rect.height) * viewSize.h
      const next = tileXYToLatLon(g.startCenterTile.x - dx / effTilePx, g.startCenterTile.y - dy / effTilePx, nativeZoom)
      setCenter(next)
      onCenterChange?.(next)
    }
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    pointersRef.current.delete(e.pointerId)
    if (pointersRef.current.size < 2) pinchRef.current = null

    const g = gestureRef.current
    gestureRef.current = null
    if (!g || g.pointerId !== e.pointerId) return

    // Tap propre (< 7 px de déplacement) en mode Placer sans poignée saisie → ajoute le coin
    if (tool === 'place' && g.dragCornerIdx === null && !g.moved) {
      const geo = clientToGeo(e.clientX, e.clientY)
      if (!geo) return
      const next = corners.length >= 4 ? [geo] : [...corners, geo]
      updateCorners(next)
    }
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

  const wrapperClass = fullscreen
    ? 'fixed inset-0 z-50 flex h-[100dvh] flex-col gap-2 bg-night p-2 sm:p-4'
    : 'space-y-3 rounded-2xl border border-pitch/35 bg-card p-3'

  return (
    <div className={wrapperClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            Vue satellite · {corners.length}/4 coins
            {measuredNow ? <span className="ml-2 font-mono text-xs text-pitch">{measuredNow.length_m} × {measuredNow.width_m} m</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setTool('place')}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${tool === 'place' ? 'border-pitch bg-pitch text-white' : 'border-line text-ink/75'}`}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden /> Placer
          </button>
          <button
            type="button"
            onClick={() => setTool('pan')}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${tool === 'pan' ? 'border-pitch bg-pitch text-white' : 'border-line text-ink/75'}`}
          >
            <Hand className="h-3.5 w-3.5" aria-hidden /> Déplacer
          </button>
          <button type="button" aria-label="Zoomer" onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))} className="btn-ghost min-h-[36px] px-2">
            <ZoomIn className="h-4 w-4" aria-hidden />
          </button>
          <button type="button" aria-label="Dézoomer" onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))} className="btn-ghost min-h-[36px] px-2">
            <ZoomOut className="h-4 w-4" aria-hidden />
          </button>
          {corners.length > 0 && (
            <button
              type="button"
              aria-label="Annuler le dernier coin"
              onClick={() => updateCorners(corners.slice(0, -1))}
              className="btn-ghost min-h-[36px] px-2 text-xs"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          {corners.length > 0 && (
            <button type="button" onClick={() => updateCorners([])} className="btn-ghost min-h-[36px] px-2 text-xs text-alert">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${
              fullscreen ? 'border-pitch bg-pitch text-white' : 'border-pitch/50 bg-pitch/15 text-pitch'
            }`}
          >
            {fullscreen ? (
              <>
                {corners.length === 4 ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Minimize2 className="h-3.5 w-3.5" aria-hidden />}
                {corners.length === 4 ? 'Valider' : 'Réduire'}
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" aria-hidden /> Plein écran
              </>
            )}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <div className="flex min-w-0 flex-1 gap-1.5">
          <input
            className="input min-w-0 flex-1 text-xs"
            placeholder="Rechercher un stade ou quartier (ex. Dakar Sacré-Cœur)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void searchPlace() } }}
          />
          <button type="button" disabled={searching} onClick={() => void searchPlace()} className="btn-ghost px-3 text-xs" aria-label="Rechercher">
            <Search className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
        <button type="button" onClick={() => void centerOnGps()} className="btn-ghost px-3 text-xs">
          <LocateFixed className="h-3.5 w-3.5 text-pitch" aria-hidden /> GPS
        </button>
      </div>

      <div
        ref={containerRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={fullscreen ? { touchAction: 'none' } : { minHeight: '300px', height: '52vh', maxHeight: '460px', touchAction: 'none' }}
        className={`relative w-full overflow-hidden rounded-xl border border-line bg-black select-none ${
          fullscreen ? 'min-h-0 flex-1' : ''
        } ${tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
      >
        <svg viewBox={`0 0 ${viewSize.w} ${viewSize.h}`} className="h-full w-full">
          {tiles.map((t) => (
            <image
              key={`${nativeZoom}-${t.x}-${t.y}`}
              href={t.url}
              x={t.left}
              y={t.top}
              width={effTilePx}
              height={effTilePx}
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
              <circle cx={p.x} cy={p.y} r="13" fill="#facc15" stroke="#0b1f16" strokeWidth="2.5" />
              <text x={p.x} y={p.y + 4} fontSize="12" fontWeight="bold" textAnchor="middle" fill="#0b1f16">
                {i + 1}
              </text>
            </g>
          ))}
        </svg>
        <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2">
          <span className="rounded-lg bg-black/70 px-2 py-1 text-[11px] text-white/90">
            Glisse pour déplacer · Touche pour poser · Tire un coin jaune pour ajuster
          </span>
          <span className="shrink-0 rounded-lg bg-black/70 px-2 py-1 text-[11px] font-mono text-white/90">
            Zoom {zoom}
          </span>
        </div>
      </div>

      <p role="status" className="text-xs text-ink/75">{status}</p>
    </div>
  )
}
