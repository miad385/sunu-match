import type { PitchMarking } from './types'

export interface GeoCoord {
  lat: number
  lon: number
}

const EARTH_RADIUS_M = 6_371_000

/** Convertit (lat, lon) en coordonnées flottantes de tuile Web Mercator au niveau de zoom z. */
export function latLonToTileXY(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180
  const x = ((lon + 180) / 360) * n
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n
  return { x, y }
}

/** Convertit une coordonnée flottante de tuile Web Mercator en (lat, lon). */
export function tileXYToLatLon(x: number, y: number, zoom: number): GeoCoord {
  const n = 2 ** zoom
  const lon = (x / n) * 360 - 180
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)))
  return { lat: (latRad * 180) / Math.PI, lon }
}

/** URL de tuile satellite haute résolution Esri World Imagery (gratuite, sans clé). */
export function esriSatelliteTileUrl(zoom: number, tileX: number, tileY: number): string {
  const max = 2 ** zoom
  const wrappedX = ((tileX % max) + max) % max
  const clampedY = Math.max(0, Math.min(max - 1, tileY))
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${clampedY}/${wrappedX}`
}

/** Miniature satellite centrée sur les coordonnées GPS d'un complexe sportif. */
export function satelliteThumbUrl(lat: number | null | undefined, lon: number | null | undefined, zoom = 17): string | null {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null
  const { x, y } = latLonToTileXY(lat, lon, zoom)
  return esriSatelliteTileUrl(zoom, Math.floor(x), Math.floor(y))
}

/** Distance géodésique exacte (Haversine) en mètres entre deux points GPS. */
export function haversineMeters(a: GeoCoord, b: GeoCoord): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const sinLat = Math.sin(dLat / 2)
  const sinLon = Math.sin(dLon / 2)
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLon * sinLon
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * Calcule les dimensions réelles (longueur >= largeur en mètres), le centre GPS
 * et l'azimut à partir de 4 coins cliqués dans l'ordre du pourtour sur la vue satellite.
 */
export function measurePitchFromCorners(corners: GeoCoord[]): {
  length_m: number
  width_m: number
  center: GeoCoord
  bearing_deg: number
} | null {
  if (corners.length !== 4) return null
  const d01 = haversineMeters(corners[0], corners[1])
  const d12 = haversineMeters(corners[1], corners[2])
  const d23 = haversineMeters(corners[2], corners[3])
  const d30 = haversineMeters(corners[3], corners[0])
  const sideA = (d01 + d23) / 2
  const sideB = (d12 + d30) / 2
  const length_m = Number(Math.max(10, Math.min(130, Math.max(sideA, sideB))).toFixed(1))
  const width_m = Number(Math.max(5, Math.min(100, Math.min(sideA, sideB))).toFixed(1))
  const center: GeoCoord = {
    lat: Number((corners.reduce((s, c) => s + c.lat, 0) / 4).toFixed(7)),
    lon: Number((corners.reduce((s, c) => s + c.lon, 0) / 4).toFixed(7)),
  }
  const [pA, pB] = sideA >= sideB ? [corners[0], corners[1]] : [corners[1], corners[2]]
  const bearingRad = Math.atan2(
    (pB.lon - pA.lon) * Math.cos((center.lat * Math.PI) / 180),
    pB.lat - pA.lat,
  )
  const bearing_deg = Number((((bearingRad * 180) / Math.PI) + 360) % 360)
  return { length_m, width_m, center, bearing_deg: Number(bearing_deg.toFixed(1)) }
}

/**
 * Déduit automatiquement les dimensions (longueur >= largeur) et le type de marquage
 * d'une zone de terrain (`polygon_m`) par rapport au terrain parent.
 */
export function estimateZoneDimensions(
  polygon: number[][] | null | undefined,
  parentLengthM?: number | null,
  parentWidthM?: number | null,
): { length_m: number; width_m: number; marking: PitchMarking } | null {
  if (!Array.isArray(polygon) || polygon.length < 3) return null
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const pt of polygon) {
    if (!Array.isArray(pt) || pt.length < 2) continue
    const [x, y] = pt
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  const dx = maxX - minX
  const dy = maxY - minY
  if (!(dx > 2 && dy > 2)) return null
  const length_m = Number(Math.max(dx, dy).toFixed(1))
  const width_m = Number(Math.min(dx, dy).toFixed(1))
  const parentArea = parentLengthM && parentWidthM ? parentLengthM * parentWidthM : null
  const areaRatio = parentArea && parentArea > 0 ? (length_m * width_m) / parentArea : null
  let marking: PitchMarking = 'full'
  if (areaRatio !== null) {
    if (areaRatio <= 0.35) marking = 'small'
    else if (areaRatio <= 0.72) marking = 'half'
    else marking = 'full'
  } else if (length_m < 50) {
    marking = 'small'
  } else if (length_m < 80) {
    marking = 'half'
  }
  return { length_m, width_m, marking }
}
