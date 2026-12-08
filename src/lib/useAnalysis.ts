import { useCallback, useEffect, useRef, useState } from 'react'
import { downloadFresh } from './freshStorage'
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
  const [tick, setTick] = useState(0)
  const slices = useRef(new Map<number, TimelineRow[]>())
  const pending = useRef(new Set<number>())
  const prefix = `${matchId}/${recordingId}/analyse`

  useEffect(() => {
    let active = true
    slices.current = new Map()
    pending.current = new Set()
    void (async () => {
      try {
        const data = await downloadFresh('proxies', `${prefix}/meta.json`)
        if (!active) return
        if (!data) { setState('absent'); return }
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
      const data = await downloadFresh('proxies', `${prefix}/${sliceFile(index)}`)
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

  /**
   * Charge toute la frise, une tranche après l'autre (fiabilisation 2D et
   * statistiques dérivées). Réservé aux matchs courts ou à la demande : la
   * règle des pages légères reste la norme.
   */
  const loadAll = useCallback(async () => {
    if (!meta) return
    for (let i = 0; i < meta.timeline.files.length; i++) {
      if (!slices.current.has(i)) await loadSlice(i)
    }
  }, [meta, loadSlice])

  /** Toutes les images déjà chargées, dans l'ordre (nouvelle valeur à chaque tranche reçue). */
  const loadedRows = useCallback((): TimelineRow[] => {
    const keys = [...slices.current.keys()].sort((a, b) => a - b)
    return keys.flatMap((k) => slices.current.get(k) ?? [])
  }, [])

  const loadedCount = slices.current.size
  return { state, meta, rowsAt, loadAll, loadedRows, loadedCount, rowsTick: tick }
}
