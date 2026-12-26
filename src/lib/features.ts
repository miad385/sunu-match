/**
 * Registre centralisé des feature flags et de validation de navigation interne.
 *
 * En production (Netlify), `VITE_ENABLE_LOCAL_ADMIN` vaut `'false'` : les routes
 * d'administration, le lanceur Studio PC et la file RunPod manuelle sont totalement
 * écartés du bundle client par tree-shaking.
 */

export interface FeatureFlags {
  /** Console Super Admin et outils Studio/RunPod manuels (poste local uniquement). */
  localAdmin: boolean
  /** Parcours complet ligues / championnats / sponsors (post-Alpha). */
  tournamentsUi: boolean
  /** Portail recruteurs opt-in et demandes d'accès traçables (post-Alpha). */
  recruiting: boolean
  /** Espace léger supporters & réactions en direct (post-Alpha). */
  supportersLive: boolean
  /** Paiements Wave / Orange Money / Stripe (post-Alpha). */
  billingMomo: boolean
  /** Envoi Cloudflare R2 résilient en morceaux multipart. */
  r2Multipart: boolean
  /** Affichage de la Vue 2D et des cartes de chaleur (masqué en alpha, ROI conservée). */
  pitch2dHeatmap: boolean
}

/** Lecture pure des flags depuis un dictionnaire d'environnement (testable hors Vite). */
export function resolveFeatureFlags(env: Record<string, string | boolean | undefined>): FeatureFlags {
  return {
    localAdmin: env.VITE_ENABLE_LOCAL_ADMIN === 'true',
    tournamentsUi: env.VITE_ENABLE_TOURNAMENTS_UI === 'true',
    recruiting: env.VITE_ENABLE_RECRUITING === 'true',
    supportersLive: env.VITE_ENABLE_SUPPORTERS_LIVE === 'true',
    billingMomo: env.VITE_ENABLE_BILLING_MOMO === 'true',
    r2Multipart: env.VITE_ENABLE_R2_MULTIPART !== 'false',
    pitch2dHeatmap: env.VITE_ENABLE_2D_HEATMAP === 'true',
  }
}

export const ENABLE_LOCAL_ADMIN = import.meta.env.VITE_ENABLE_LOCAL_ADMIN === 'true'

export const FEATURES: FeatureFlags = resolveFeatureFlags(
  import.meta.env as Record<string, string | boolean | undefined>,
)

/**
 * Valide un paramètre de redirection interne (`?next=...`) pour bloquer toute
 * redirection ouverte (`https://...`, `//evil.com`, `\\`, `javascript:`).
 */
export function sanitizeNextPath(raw: string | null | undefined): string {
  const value = (raw ?? '').trim()
  if (!value.startsWith('/')) return '/'
  if (value.startsWith('//') || value.startsWith('/\\') || value.includes('\\')) return '/'
  if (/^\/[^a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]/.test(value)) return '/'
  return value
}
