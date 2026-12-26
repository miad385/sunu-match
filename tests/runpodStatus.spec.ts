import { describe, expect, it } from 'vitest'
import { runpodNeedsReload, runpodStatusLabel } from '../src/lib/runpodStatus'
import { inspectRunpodRecovery, RUN_TTL_MS, webResultMemberLimit } from '../supabase/functions/dispatch-runpod/recovery'

describe('statuts RunPod lisibles (#634)', () => {
  it('traduit les statuts techniques en mots simples', () => {
    expect(runpodStatusLabel('IN_PROGRESS')).toBe('analyse en cours sur le GPU')
    expect(runpodStatusLabel('TIMED_OUT')).toBe('interrompue')
    expect(runpodStatusLabel(undefined)).toBe('en file')
  })
  it('recharge la fiche à la fin, en cas d’échec ou de reprise d’un match long', () => {
    for (const s of ['COMPLETED', 'FAILED', 'TIMED_OUT', 'CANCELLED', 'PARTIAL']) expect(runpodNeedsReload(s)).toBe(true)
    expect(runpodNeedsReload('IN_PROGRESS')).toBe(false)
    expect(runpodNeedsReload('IN_PROGRESS', false)).toBe(true)
  })
})

describe('reprise après disparition du job RunPod', () => {
  const startedAt = '2026-12-09T18:45:00Z'
  const started = Date.parse(startedAt)
  const opts = { jobId: 634, attempt: 1, lockedUntil: null, startedAt, now: started + RUN_TTL_MS + 1 }
  const prefix = 'netlify/jobs/634/'

  it('publie seulement si la tentative actuelle a ses deux résultats complets', async () => {
    const previous = [`${prefix}0/summary.json`, `${prefix}0/web-results.zip`]
    const current = [`${prefix}1/summary.json`, `${prefix}1/web-results.zip`]
    expect(await inspectRunpodRecovery({...opts, exists: async key => previous.includes(key)})).toBe('missing')
    expect(await inspectRunpodRecovery({...opts, exists: async key => current.includes(key)})).toBe('publish')
  })

  it('attend avant de libérer une tentative dont le délai court encore', async () => {
    expect(await inspectRunpodRecovery({...opts, now: started + 1000, exists: async () => false})).toBe('pending')
  })

  it('préserve la reprise et propage les refus R2 sans les prendre pour une absence', async () => {
    expect(await inspectRunpodRecovery({...opts, exists: async key => key === `${prefix}checkpoint.json.gz`})).toBe('checkpoint')
    await expect(inspectRunpodRecovery({...opts, exists: async () => { throw new Error('R2 403') }})).rejects.toThrow('R2 403')
  })

  it('garde une limite distincte pour le rapport et n’accepte aucun chemin annexe', () => {
    expect(webResultMemberLimit('meta.json')).toBe(2_000_000)
    expect(webResultMemberLimit('timeline-099.json')).toBe(400_000)
    expect(webResultMemberLimit('../meta.json')).toBe(0)
  })
})
