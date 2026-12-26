/**
 * Utilitaires purs de zoom, déplacement (pan) et glisser-déposer des repères
 * pour la délimitation et le calibrage du terrain (Studio + Web).
 */

export interface ViewState {
  zoom: number
  panX: number
  panY: number
}

export interface ViewportSize {
  width: number
  height: number
}

export const MIN_ZOOM = 1
export const MAX_ZOOM = 6

/** Borne le facteur de zoom entre `min` et `max`. */
export function clampZoom(zoom: number, min = MIN_ZOOM, max = MAX_ZOOM): number {
  if (!Number.isFinite(zoom)) return min
  return Math.min(max, Math.max(min, Math.round(zoom * 100) / 100))
}

/** Borne le décalage (pan) afin que l'image reste toujours dans le cadre visible. */
export function clampPan(
  panX: number,
  panY: number,
  viewW: number,
  viewH: number,
  zoom: number,
): { panX: number; panY: number } {
  if (zoom <= 1 || viewW <= 0 || viewH <= 0) return { panX: 0, panY: 0 }
  const minX = viewW * (1 - zoom)
  const minY = viewH * (1 - zoom)
  return {
    panX: Math.min(0, Math.max(minX, panX)),
    panY: Math.min(0, Math.max(minY, panY)),
  }
}

/** Calcule le nouveau `ViewState` après un zoom centré sur `(anchorX, anchorY)` dans le conteneur. */
export function zoomAroundAnchor(
  current: ViewState,
  nextZoom: number,
  anchorX: number,
  anchorY: number,
  viewport: ViewportSize,
): ViewState {
  const z = clampZoom(nextZoom)
  if (z === 1 || viewport.width <= 0 || viewport.height <= 0) {
    return { zoom: 1, panX: 0, panY: 0 }
  }
  const worldX = (anchorX - current.panX) / current.zoom
  const worldY = (anchorY - current.panY) / current.zoom
  const rawPanX = anchorX - worldX * z
  const rawPanY = anchorY - worldY * z
  const clamped = clampPan(rawPanX, rawPanY, viewport.width, viewport.height, z)
  return { zoom: z, panX: clamped.panX, panY: clamped.panY }
}

/** Convertit une coordonnée client (écran) en coordonnée normalisée `[0, 1]` tenant compte du zoom/pan. */
export function clientToNormalizedWithView(
  clientX: number,
  clientY: number,
  viewportRect: { left: number; top: number; width: number; height: number },
  view: ViewState,
): [number, number] {
  const localX = clientX - viewportRect.left
  const localY = clientY - viewportRect.top
  const worldX = (localX - view.panX) / Math.max(1e-6, view.zoom)
  const worldY = (localY - view.panY) / Math.max(1e-6, view.zoom)
  const nx = Math.max(0, Math.min(1, worldX / Math.max(1, viewportRect.width)))
  const ny = Math.max(0, Math.min(1, worldY / Math.max(1, viewportRect.height)))
  return [Math.round(nx * 1000) / 1000, Math.round(ny * 1000) / 1000]
}

/** Recherche l'indice du point le plus proche d'un clic dans un rayon maximal (en unités arbitraires). */
export function findNearestHandle(
  points: ReadonlyArray<readonly [number, number]>,
  target: readonly [number, number],
  maxDist: number,
): number {
  let bestIdx = -1
  let bestDist = maxDist
  for (let i = 0; i < points.length; i += 1) {
    const dx = points[i][0] - target[0]
    const dy = points[i][1] - target[1]
    const d = Math.hypot(dx, dy)
    if (d <= bestDist) {
      bestDist = d
      bestIdx = i
    }
  }
  return bestIdx
}
