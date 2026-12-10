type CheckObject = (key: string) => Promise<boolean>

export const RUN_TTL_MS = 6 * 3600_000

/** Le rapport complet d’un match long peut dépasser la taille d’une tranche vidéo. */
export function webResultMemberLimit(name: string): number {
  if (name === 'meta.json') return 2_000_000
  return /^timeline-[0-9]{3}\.json$/.test(name) ? 400_000 : 0
}

/** Réconcilie un statut périmé avec les seules preuves persistantes de cette tentative. */
export async function inspectRunpodRecovery(opts: {
  jobId: number
  attempt: number
  lockedUntil: string | null
  startedAt: string | null
  now: number
  exists: CheckObject
}): Promise<'publish' | 'pending' | 'checkpoint' | 'missing'> {
  const prefix = `netlify/jobs/${opts.jobId}/${opts.attempt}/`
  const [summary, report] = await Promise.all([
    opts.exists(`${prefix}summary.json`),
    opts.exists(`${prefix}web-results.zip`),
  ])
  if (summary && report) return 'publish'

  const lease = opts.lockedUntil ? Date.parse(opts.lockedUntil) : NaN
  const started = opts.startedAt ? Date.parse(opts.startedAt) : NaN
  // Un 404 transitoire ne doit pas libérer la tâche et permettre un doublon facturé.
  const expires = Number.isFinite(lease) ? lease : started + RUN_TTL_MS
  if (!Number.isFinite(expires) || opts.now < expires) return 'pending'
  return await opts.exists(`netlify/jobs/${opts.jobId}/checkpoint.json.gz`) ? 'checkpoint' : 'missing'
}
