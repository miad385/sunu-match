/**
 * Heure commune à plusieurs téléphones (alpha : 2 ou 3 téléphones filmés dans l'application).
 * Le téléphone 1 donne l'heure ; les autres mesurent leur écart par aller-retour, comme NTP.
 * On garde l'échange le plus rapide : c'est celui où l'incertitude est la plus faible.
 */

export interface ClockSample {
  /** À ajouter à l'heure de ce téléphone pour obtenir celle du téléphone 1 (ms). */
  offset: number
  /** Durée de l'aller-retour (ms) ; l'erreur possible est de la moitié. */
  rtt: number
}

/** Écart mesuré par un aller-retour : envoi `sent`, heure du téléphone 1 `remote`, retour `received`. */
export function clockSample(sent: number, remote: number, received: number): ClockSample {
  return { offset: remote - (sent + received) / 2, rtt: Math.max(0, received - sent) }
}

/** Meilleur échange parmi les plus récents ; null tant que rien n'a été mesuré. */
export function bestClock(samples: ClockSample[], keep = 24): ClockSample | null {
  return samples.slice(-keep).reduce<ClockSample | null>((best, s) => (!best || s.rtt < best.rtt ? s : best), null)
}

/** Au-delà de 600 ms d'aller-retour, l'heure commune n'apporte rien : le son fera le calage. */
export function clockReady(clock: ClockSample | null): clock is ClockSample {
  return clock !== null && clock.rtt <= 600
}

/** Attente avant un départ programmé à l'heure du téléphone 1 ; jamais négative, 10 s au plus. */
export function startDelay(at: number, clock: ClockSample | null, now = Date.now()): number {
  if (!clockReady(clock)) return 0
  return Math.min(10_000, Math.max(0, at - (now + clock.offset)))
}
