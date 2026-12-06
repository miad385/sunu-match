import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Fichier JS sans dépendance, servi tel quel par le studio local (C10) : chargé
// ici comme un script classique (le dépôt est en modules ES).
const src = readFileSync(new URL('../worker/src/eav/studio/static/studio-common.js', import.meta.url), 'utf8')
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- module JS non typé
const mod: { exports: Record<string, any> } = { exports: {} }
new Function('module', src)(mod)
const C = mod.exports

const data = {
  meta: { length_m: 52.75, width_m: 33.75 },
  timeline: [{ t_ms: 0 }, { t_ms: 100 }, { t_ms: 200 }, { t_ms: 10000 }],
  events: [
    { t_ms: 1000, type: 'pass', side: 'A' },
    { t_ms: 2000, type: 'pass_failed', side: 'B' },
    { t_ms: 3000, type: 'shot', side: 'A', xg: 0.12 },
    { t_ms: 3100, type: 'goal', side: 'A' },
    { t_ms: 5000, type: 'pic_sonore', side: null },
    { t_ms: 9000, type: 'shot', side: 'B', xg: 0.3 },
  ],
  possession: [
    { start_ms: 0, end_ms: 3000, side: 'A' },
    { start_ms: 3000, end_ms: 4000, side: 'B' },
  ],
}

describe('studio-common (lecteur local C10)', () => {
  it('cumule les événements jusqu’à l’instant lu', () => {
    const s = C.statsAt(data, 3500)
    expect(s.A).toMatchObject({ passes: 1, shots: 1, goals: 1, xg: 0.12 })
    expect(s.B).toMatchObject({ passes_failed: 1, shots: 0 })
    expect(C.statsAt(data, 9500).B.shots).toBe(1)
  })

  it('donne la possession quand assez de temps est attribué', () => {
    const s = C.statsAt(data, 4000)
    expect(s.possession.A).toBe(75)
    expect(s.possession.B).toBe(25)
  })

  it('dit « non mesurable » quand la possession est trop peu attribuée', () => {
    const s = C.statsAt(data, 20000) // 4 s attribuées sur 20 s
    expect(s.possession.A).toBeNull()
    expect(C.fmtValue(s.possession.A, '%')).toBe('non mesurable')
  })

  it('retrouve l’image analysée à un instant donné', () => {
    expect(C.frameAt(data.timeline, 150)).toBe(1)
    expect(C.frameAt(data.timeline, 99999)).toBe(3)
    expect(C.frameAt([{ t_ms: 50 }], 10)).toBe(-1)
    expect(C.fmtTime(65_400)).toBe('01:05')
  })

  it('calcule la couverture terrain/ballon et formate les très faibles taux', () => {
    const poor = C.coverage({
      quality: { calibrated_rate: 0.0003 },
      timeline: [
        { calibrated: true, ball: [1, 2, 3, 4], ball_m: [10, 10] },
        ...Array.from({ length: 9 }, () => ({ calibrated: false, ball: [1, 2, 3, 4], ball_m: null })),
      ],
    })
    expect(poor.terrain).toBeCloseTo(0.1)
    expect(poor.ball).toBeCloseTo(1.0)
    expect(poor.ballGround).toBeCloseTo(0.1)
    expect(poor.groundMetrics).toBe(false)
    expect(poor.ballMetrics).toBe(false)

    const good = C.coverage({
      timeline: Array.from({ length: 10 }, () => ({ calibrated: true, ball: [1, 2, 3, 4], ball_m: [10, 10] })),
    })
    expect(good.groundMetrics).toBe(true)
    expect(good.ballMetrics).toBe(true)

    expect(C.fmtPercent(0.0003)).toBe('moins de 0,1 %')
    expect(C.fmtPercent(0)).toMatch(/0\s*%/)
  })

  it('dessine une heatmap thermique douce sans erreur sur grille normalisée', () => {
    let gradients = 0
    let fills = 0
    const fakeCtx = {
      createRadialGradient: () => {
        gradients += 1
        return { addColorStop: () => undefined }
      },
      beginPath: () => undefined,
      arc: () => undefined,
      fill: () => { fills += 1 },
      set fillStyle(_v: unknown) {},
    }
    C.drawHeat(fakeCtx, [[0, 0.5], [0.9, 0]], 200, 120, '#22c55e')
    expect(gradients).toBe(2)
    expect(fills).toBe(2)
    C.drawHeat(fakeCtx, [[0.8, 0], [0, 0.4]], 200, 120, '#3b82f6', true)
    expect(gradients).toBe(4)
  })
})
