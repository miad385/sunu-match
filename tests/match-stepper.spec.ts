import { describe, expect, it } from 'vitest'
import { computeMatchProgress } from '../src/lib/matchProgress'
import type { AnalysisMeta } from '../src/lib/analysis'

function makeMeta(terrainOk: boolean, teamValidated = false): AnalysisMeta {
  return {
    schema: 1,
    meta: { width: 1280, height: 720, duration_ms: 60_000, fps_video: 25, fps_analysed: 5 },
    quality: {
      calibration_method: 'landmarks',
      calibrated_rate: terrainOk ? 0.85 : 0.0,
      track_median_frames: 12,
      ball_visible_rate: 0.6,
      ball_ground_rate: terrainOk ? 0.5 : 0.0,
      indicative: !terrainOk,
      confidence: terrainOk ? 0.8 : 0.3,
      notes: [],
    },
    teams: {},
    team_stats: {},
    players: [
      {
        track_id: 1,
        team: 'A',
        team_confidence: 0.9,
        team_source: teamValidated ? 'validated' : 'auto',
        seconds: 40,
        goals: 0,
        shots: 0,
        xg: 0,
        passes: 2,
        passes_failed: 0,
        distance_m: terrainOk ? 420 : null,
        top_speed_kmh: terrainOk ? 24.5 : null,
        sprints: 1,
        heatmap: null,
      },
    ],
    events: [],
    possession: [],
    template_local: [],
    timeline: { slice_ms: 60_000, first_ms: 0, hz: 5, files: [], keys: [] },
  }
}

describe('parcours guidé du match en 5 étapes', () => {
  it('oriente vers la captation quand aucune vidéo n’est reçue', () => {
    const res = computeMatchProgress({
      hasVideo: false,
      landmarksCount: 0,
      hasCalibration: false,
      analysisMeta: null,
      scoreKnown: false,
      canWrite: true,
    })
    expect(res.currentStepId).toBe('video')
    expect(res.steps[0].state).toBe('current')
    expect(res.blockerHint).toContain('Étape 1')
  })

  it('alerte sur le recalage manquant (< 60 %) même après analyse et propose 4 repères', () => {
    const res = computeMatchProgress({
      hasVideo: true,
      recordingStatus: 'ready',
      detectStatus: 'done',
      landmarksCount: 0,
      hasCalibration: false,
      analysisMeta: makeMeta(false),
      scoreKnown: false,
      canWrite: true,
    })
    expect(res.currentStepId).toBe('calibration')
    expect(res.steps[1].state).toBe('warning')
    expect(res.blockerHint).toContain('pose 4 repères')
  })

  it('passe à Équipes & Score une fois l’analyse recalée', () => {
    const res = computeMatchProgress({
      hasVideo: true,
      recordingStatus: 'ready',
      detectStatus: 'done',
      landmarksCount: 4,
      hasCalibration: true,
      analysisMeta: makeMeta(true, false),
      scoreKnown: false,
      canWrite: true,
    })
    expect(res.currentStepId).toBe('review')
    expect(res.steps[1].state).toBe('done')
    expect(res.steps[2].state).toBe('done')
    expect(res.steps[3].state).toBe('current')
  })

  it('débloque l’étape Partage une fois équipes et score validés', () => {
    const res = computeMatchProgress({
      hasVideo: true,
      recordingStatus: 'ready',
      detectStatus: 'done',
      landmarksCount: 4,
      hasCalibration: true,
      analysisMeta: makeMeta(true, true),
      scoreKnown: true,
      canWrite: true,
    })
    expect(res.currentStepId).toBe('share')
    expect(res.steps[3].state).toBe('done')
    expect(res.blockerHint).toBeNull()
  })
})
