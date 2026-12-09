import { describe, expect, it } from 'vitest'
import { runpodNeedsReload, runpodStatusLabel } from '../src/lib/runpodStatus'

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
