import { describe, expect, it } from 'vitest'
import { captureGroup, missingViews, parseSlot, type CaptureRow } from '../supabase/functions/dispatch-runpod/views'

const row = (id: string, label: string | null, at: string, extra: Partial<CaptureRow> = {}): CaptureRow =>
  ({ id, device_label: label, started_at: at, raw_uri: `r2://matches/m/${id}/0000.mp4`, status: 'uploaded', ...extra })

describe('regroupement des téléphones', () => {
  it('lit la place et l’horloge partagée dans le libellé', () => {
    expect(parseSlot('trio:2:sync')).toEqual({ mode: 'trio', slot: 2, phones: 3, clock: true })
    expect(parseSlot('duo:1')).toEqual({ mode: 'duo', slot: 1, phones: 2, clock: false })
    for (const label of ['duo:3', 'trio:4', 'Pixel 8', '', null]) expect(parseSlot(label)).toBeNull()
  })

  it('associe la prise la plus proche dans le temps, dans l’ordre des places', () => {
    const rows = [
      row('g1', 'trio:1', '2026-12-26T16:00:00Z'), row('c1', 'trio:2', '2026-12-26T16:00:01Z'), row('d1', 'trio:3', '2026-12-26T16:00:02Z'),
      row('g2', 'trio:1', '2026-12-26T16:30:00Z'), row('c2', 'trio:2', '2026-12-26T16:30:01Z'), row('d2', 'trio:3', '2026-12-26T16:30:02Z'),
      row('x', 'duo:2', '2026-12-26T16:30:01Z'), row('y', null, '2026-12-26T16:30:01Z'),
    ]
    expect(captureGroup(rows, rows[4]).map((r) => r?.id)).toEqual(['g2', 'c2', 'd2'])
    expect(captureGroup(rows, rows[0]).map((r) => r?.id)).toEqual(['g1', 'c1', 'd1'])
    expect(captureGroup(rows, rows[7]).map((r) => r?.id)).toEqual(['y'])
  })

  it('nomme le téléphone dont la vidéo manque ou part encore', () => {
    const [g, c, d] = [row('g', 'trio:1', ''), row('c', 'trio:2', ''), row('d', 'trio:3', '')]
    expect(missingViews([g, c, d])).toBeNull()
    expect(missingViews([g, null, d])).toContain('téléphone du centre')
    expect(missingViews([g, c, { ...d, status: 'uploading' }])).toContain('téléphone de droite')
  })
})
