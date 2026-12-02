import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { parseMeta, parseSlice, sliceFile, sliceIndexFor, type AnalysisMeta, type TimelineRow } from './analysis'

export type AnalysisState = 'loading' | 'absent' | 'ready'

/**
 * Charge meta.json puis les tranches de frise À LA DEMANDE, autour de la
 * position de lecture (jamais toute la frise : règle des 400 Ko du sprint 5).
 * `version` change quand une détection ou un recalcul se termine.
 */
export function useAnalysis(matchId: string, recordingId: string, version: unknown) {
  const [state, setState] = useState<AnalysisState>('loading')
  const [meta, setMeta] = useState<AnalysisMeta | null>(null)
  const [, setTick] = useState(0)
  const slices = useRef(new Map<number, TimelineRow[]>())
  const pending = useRef(new Set<number>())
  const prefix = `${matchId}/${recordingId}/analyse`

  useEffect(() => {
    let active = true
    slices.current = new Map()
    pending.current = new Set()
    void (async () => {
      try {
        const { data, error } = await supabase.storage.from('proxies').download(`${prefix}/meta.json`)
        if (!active) return
        if (error || !data) { setState('absent'); return }
        const parsed = parseMeta(JSON.parse(await data.text()))
        if (!active) return
        setMeta(parsed)
        setState(parsed ? 'ready' : 'absent')
      } catch {
        if (active) setState('absent')
      }
    })()
    return () => { active = false }
  }, [prefix, version])

  const loadSlice = useCallback(async (index: number) => {
    if (!meta || slices.current.has(index) || pending.current.has(index)) return
    if (!meta.timeline.files.includes(sliceFile(index))) return
    pending.current.add(index)
    try {
      const { data } = await supabase.storage.from('proxies').download(`${prefix}/${sliceFile(index)}`)
      slices.current.set(index, data ? parseSlice(JSON.parse(await data.text())) : [])
    } catch {
      slices.current.set(index, [])
    } finally {
      pending.current.delete(index)
      setTick((n) => n + 1)
    }
  }, [meta, prefix])

  /** Les images de la tranche qui contient tMs (charge aussi la suivante). */
  const rowsAt = useCallback((tMs: number): TimelineRow[] => {
    if (!meta) return []
    const index = sliceIndexFor(tMs, meta.timeline.slice_ms)
    void loadSlice(index)
    void loadSlice(index + 1)
    return slices.current.get(index) ?? []
  }, [meta, loadSlice])

  return { state, meta, rowsAt }
}
