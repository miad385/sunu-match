import { describe, expect, it } from 'vitest'
import {
  buildPartRanges,
  computeRetryDelayMs,
  R2_MULTIPART_MIN_BYTES,
  R2_PART_SIZE,
} from '../src/lib/upload'

describe('R2 S3 Multipart 4G', () => {
  it('utilise des tranches de 8 Mo au-delà de 16 Mo', () => {
    expect(R2_PART_SIZE).toBe(8 * 1024 * 1024)
    expect(R2_MULTIPART_MIN_BYTES).toBe(16 * 1024 * 1024)
  })

  it('découpe exactement la taille en morceaux 1-indexés avec dernier morceau ajusté', () => {
    const total = 20 * 1024 * 1024 + 512
    const parts = buildPartRanges(total)
    expect(parts).toEqual([
      { partNumber: 1, start: 0, end: 8 * 1024 * 1024 },
      { partNumber: 2, start: 8 * 1024 * 1024, end: 16 * 1024 * 1024 },
      { partNumber: 3, start: 16 * 1024 * 1024, end: total },
    ])
    expect(buildPartRanges(0)).toEqual([])
  })

  it('applique un backoff exponentiel borné à 5 min', () => {
    expect(computeRetryDelayMs(0)).toBe(5_000)
    expect(computeRetryDelayMs(1)).toBe(10_000)
    expect(computeRetryDelayMs(3)).toBe(40_000)
    expect(computeRetryDelayMs(10)).toBe(300_000)
  })
})
