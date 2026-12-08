/**
 * Origine des temps de la vidéo (Lot 5D).
 *
 * Certaines vidéos (caméras panoramiques, fichiers recoupés) commencent à un
 * horodatage interne non nul, par exemple 1,0 s : le navigateur affiche alors
 * la première image à « 1,0 s », alors que le moteur d'analyse compte à partir
 * de 0. Sans correction, boîtes, 2D et statistiques ont ~1 s d'avance.
 *
 * On mesure une fois, au chargement, l'instant média de la première image
 * (requestVideoFrameCallback après un positionnement à 0) et on le retranche
 * partout : temps d'analyse = temps vidéo − origine + réglage fin.
 */

type FrameVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number
  cancelVideoFrameCallback?: (id: number) => void
}

/** Au-delà, on considère la mesure comme suspecte (vidéo positionnée ailleurs). */
export const MAX_MEDIA_ORIGIN_MS = 10_000

/** Arrondit et borne l'origine mesurée ; sous 20 ms on garde 0 (bruit d'une image). */
export function normalizeMediaOrigin(ms: number): number {
  if (!Number.isFinite(ms) || ms < 20 || ms > MAX_MEDIA_ORIGIN_MS) return 0
  return Math.round(ms)
}

/** Temps d'analyse (ms) correspondant à un temps vidéo (ms). */
export function toAnalysisMs(videoMs: number, originMs: number, fineOffsetMs: number): number {
  return Math.max(0, videoMs - originMs + fineOffsetMs)
}

/** Temps vidéo (s) à viser pour afficher l'instant d'analyse tMs. */
export function toVideoSeconds(analysisMs: number, originMs: number, fineOffsetMs: number): number {
  return Math.max(0, (analysisMs + originMs - fineOffsetMs) / 1000)
}

/**
 * Mesure l'instant média de la première image. Ne touche à la vidéo que si
 * elle est encore au début et en pause (chargement initial). Renvoie null
 * quand la mesure est impossible (navigateur sans requestVideoFrameCallback).
 */
export function probeMediaOrigin(video: HTMLVideoElement, timeoutMs = 3000): Promise<number | null> {
  const v = video as unknown as FrameVideo
  if (typeof v.requestVideoFrameCallback !== 'function') return Promise.resolve(null)
  if (!v.paused || v.currentTime > 0.05) return Promise.resolve(null)
  return new Promise((resolve) => {
    let done = false
    let id = 0
    const finish = (value: number | null) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      if (id && typeof v.cancelVideoFrameCallback === 'function') v.cancelVideoFrameCallback(id)
      resolve(value)
    }
    const timer = window.setTimeout(() => finish(null), timeoutMs)
    id = v.requestVideoFrameCallback!((_now, meta) => finish(normalizeMediaOrigin(meta.mediaTime * 1000)))
    // Un positionnement à 0 force la présentation de la première image.
    v.currentTime = 0
  })
}
