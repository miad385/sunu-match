import { describe, expect, it } from 'vitest'
import {
  clampPan,
  clampZoom,
  clientToNormalizedWithView,
  findNearestHandle,
  zoomAroundAnchor,
} from '../src/lib/calibrationView'
import { buildStudioProtocolUrl } from '../src/lib/studioLauncher'
import { hasRecordingVideo } from '../src/lib/recordingMedia'

describe('calibrationView', () => {
  it('borne le zoom et le déplacement dans les limites visibles', () => {
    expect(clampZoom(0.2)).toBe(1)
    expect(clampZoom(9)).toBe(6)
    expect(clampZoom(2.5)).toBe(2.5)
    expect(clampPan(-50, 30, 800, 450, 1)).toEqual({ panX: 0, panY: 0 })
    expect(clampPan(25, -2000, 800, 450, 2)).toEqual({ panX: 0, panY: -450 })
  })

  it('conserve le point fixe sous le curseur lors du zoom', () => {
    const start = { zoom: 1, panX: 0, panY: 0 }
    const next = zoomAroundAnchor(start, 2, 200, 100, { width: 800, height: 450 })
    expect(next.zoom).toBe(2)
    expect(next.panX).toBe(-200)
    expect(next.panY).toBe(-100)
  })

  it('convertit les coordonnées écran zoomées en coordonnées normalisées et trouve la poignée proche', () => {
    const pt = clientToNormalizedWithView(200, 100, { left: 0, top: 0, width: 800, height: 450 }, { zoom: 2, panX: -200, panY: -100 })
    expect(pt).toEqual([0.25, 0.222])
    expect(findNearestHandle([[0.25, 0.22], [0.8, 0.8]], pt, 0.02)).toBe(0)
    expect(findNearestHandle([[0.25, 0.22], [0.8, 0.8]], [0.5, 0.5], 0.02)).toBe(-1)
  })
})

describe('studioLauncher', () => {
  it('construit un lien sunu-studio:// valide', () => {
    expect(buildStudioProtocolUrl()).toBe('sunu-studio://open')
    expect(buildStudioProtocolUrl('abc-123')).toBe('sunu-studio://open?match=abc-123')
  })

  it('reconnaît une source vidéo R2 ou Supabase lisible', () => {
    expect(hasRecordingVideo({ raw_uri: 'r2://matches/m/r/0000.mp4', proxy_uri: null })).toBe(true)
    expect(hasRecordingVideo({ raw_uri: null, proxy_uri: 'proxies/m/r/proxy.mp4' })).toBe(true)
    expect(hasRecordingVideo({ raw_uri: null, proxy_uri: null })).toBe(false)
  })
})
