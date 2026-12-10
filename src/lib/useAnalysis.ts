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
  const pending = useRef(new Map<number, Promise<void>>())
  const failures = useRef(new Set<number>())
  const prefix = `${matchId}/${recordingId}/analyse`

  useEffect(() => {
    let active = true
    slices.current = new Map()
    pending.current = new Map()
    failures.current = new Set()
    setMeta(null)
    setState('loading')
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

  const loadSlice = useCallback((index: number): Promise<void> | undefined => {
    const cache = slices.current
    const requests = pending.current
    const failed = failures.current
    if (!meta || cache.has(index) || failed.has(index) || !meta.timeline.files.includes(sliceFile(index))) return
    const prior = requests.get(index)
    if (prior) return prior
    const request = (async () => {
      try {
        const data = await downloadFresh('proxies', `${prefix}/${sliceFile(index)}`)
        const rows = data ? parseSlice(JSON.parse(await data.text())) : []
        if (rows.length) cache.set(index, rows)
        else failed.add(index)
      } catch {
        failed.add(index)
      } finally {
        requests.delete(index)
        if (cache === slices.current) setTick((n) => n + 1)
      }
    })()
    requests.set(index, request)
    return request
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
  const loadAll = useCallback(async (retry = false) => {
    if (!meta) return
    const cache = slices.current
    const failed = failures.current
    for (const file of meta.timeline.files) {
      if (cache !== slices.current) break
      const match = /^timeline-(\d+)\.json$/.exec(file)
      if (!match) continue
      const index = Number(match[1])
      if (retry) failed.delete(index)
      await loadSlice(index)
    }
  }, [meta, loadSlice])

  /** Toutes les images déjà chargées, dans l'ordre (nouvelle valeur à chaque tranche reçue). */
  const loadedRows = useCallback((): TimelineRow[] => {
    const keys = [...slices.current.keys()].sort((a, b) => a - b)
    return keys.flatMap((k) => slices.current.get(k) ?? [])
  }, [])

  const loadedCount = slices.current.size
  return { state, meta, rowsAt, loadAll, loadedRows, loadedCount, failedCount: failures.current.size, rowsTick: tick }
}
