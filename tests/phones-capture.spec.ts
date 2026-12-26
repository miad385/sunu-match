import { describe, expect, it } from 'vitest'
import { rearCameras } from '../src/lib/cameraLens'
import { needsView, pickRecording, slotLabel, slotName } from '../src/lib/captureSlots'
import { bestClock, clockReady, clockSample, startDelay } from '../src/lib/phoneClock'
import { fitCalibrationModel, parsePanoModel, projectCalibration, type Pt } from '../src/lib/landmarks'
import { computeMatchProgress } from '../src/lib/matchProgress'

describe('heure commune des téléphones', () => {
  it('mesure l’écart malgré la latence et garde l’échange le plus rapide', () => {
    // Le téléphone 1 avance de 2 500 ms ; aller 40 ms, retour 60 ms.
    const fast = clockSample(10_000, 10_000 + 40 + 2500, 10_100)
    const slow = clockSample(20_000, 20_000 + 700 + 2500, 20_800)
    expect(Math.abs(fast.offset - 2500)).toBeLessThanOrEqual(10)
    expect(bestClock([slow, fast, slow])).toBe(fast)
    expect(clockReady(slow)).toBe(false)
    expect(bestClock([])).toBeNull()
  })

  it('programme le même instant de départ sur des horloges décalées', () => {
    const at = 1_000_000 // heure du téléphone 1
    const clock = { offset: 2500, rtt: 80 }
    expect(startDelay(at, clock, at - 2500 - 3000)).toBe(3000)
    expect(startDelay(at, clock, at)).toBe(0) // ordre arrivé trop tard : départ immédiat
    expect(startDelay(at, null, 0)).toBe(0)
  })
})

describe('places et choix de la vidéo du match', () => {
  const rec = (id: string, label: string | null, at: string, raw = '0000.mp4') =>
    ({ id, device_label: label, created_at: at, started_at: at, raw_uri: `r2://matches/m/${id}/${raw}`, status: 'uploaded' })

  it('nomme et marque chaque place', () => {
    expect(slotLabel(1, 1, true)).toBeUndefined()
    expect(slotLabel(3, 2, true)).toBe('trio:2:sync')
    expect([1, 2, 3].map((n) => slotName(3, n))).toEqual(['Gauche', 'Centre', 'Droite'])
  })

  it('désigne toujours la même vidéo, puis la vue du terrain', () => {
    const [g, c, d] = [rec('g', 'trio:1:sync', '2026-12-26T16:00:00Z'), rec('c', 'trio:2:sync', '2026-12-26T16:00:01Z'), rec('d', 'trio:3', '2026-12-26T16:00:02Z')]
    expect(pickRecording([d, c, g])?.id).toBe('g')
    expect(needsView(g)).toBe(true)
    const ready = { ...c, raw_uri: 'r2://matches/m/c/panorama.mp4' }
    expect(pickRecording([d, ready, g])?.id).toBe('c')
    expect(needsView(ready)).toBe(false)
    expect(pickRecording([rec('seul', null, '2026-12-27T16:00:00Z'), g])?.id).toBe('seul')
  })

  it('met le grand angle en tête et écarte la caméra avant', () => {
    const devices = ['Front Camera', 'Back Camera', 'Back Ultra Wide Camera'].map((label, i) => ({ kind: 'videoinput' as const, deviceId: `d${i}`, label }))
    expect(rearCameras(devices).map((c) => c.label)).toEqual(['Back Ultra Wide Camera', 'Back Camera'])
    expect(rearCameras(devices)[0].wide).toBe(true)
  })
})

describe('repères sur une vue à 180°', () => {
  it('retrouve le terrain, coins proches du mât compris', () => {
    const [w, h, focal, cy] = [3000, 1200, 850, -60]
    // Terrain 20 × 40, mât au milieu de la touche x = 0, 1 m dehors, 3 m de haut.
    const see = ([x, y]: Pt): Pt => {
      const [right, ahead] = [y - 20, x + 1]
      return [w / 2 + focal * Math.atan2(right, ahead), cy + (focal * 3) / Math.hypot(right, ahead)]
    }
    const ground: Pt[] = [[0, 0], [20, 0], [20, 40], [0, 40]]
    const pano = parsePanoModel({ focal_ratio: focal / w, cy_ratio: cy / h })
    const model = fitCalibrationModel(ground, ground.map(see), w, h, 'auto', pano)
    expect(model?.kind).toBe('panoramic')
    expect(model!.errorPx).toBeLessThan(0.5)
    for (const p of [[10, 20], [2, 3], [18, 33], [-0.5, 1]] as Pt[]) {
      const q = projectCalibration(model!, p)!
      expect(Math.hypot(q[0] - see(p)[0], q[1] - see(p)[1])).toBeLessThan(1)
    }
    expect(parsePanoModel({ focal_ratio: 0.3 })).toBeNull()
  })
})

describe('parcours du match à plusieurs téléphones', () => {
  const base = { hasVideo: true, recordingStatus: 'uploaded', landmarksCount: 0, hasCalibration: false, analysisMeta: null, scoreKnown: false, canWrite: true }
  it('demande la vue du terrain avant les repères', () => {
    const before = computeMatchProgress({ ...base, needsView: true })
    expect(before.currentStepId).toBe('analysis')
    expect(before.steps[1].state).toBe('pending')
    expect(before.blockerHint).toContain('Préparer la vue du terrain')
    expect(computeMatchProgress({ ...base, needsView: true, viewsMissing: 'Il manque X' }).blockerHint).toBe('Il manque X')
    const after = computeMatchProgress({ ...base, detectStatus: 'cancelled' })
    expect(after.currentStepId).toBe('calibration')
  })
})
