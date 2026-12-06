const FREE_FILE_LIMIT = 50_000_000
export const R2_FILE_LIMIT = 5_000_000_000
const megabytes = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

/** Vrai lorsque l’envoi direct vers Cloudflare R2 (sans limite 50 Mo) est activé. */
export function r2UploadEnabled(): boolean {
  return import.meta.env.VITE_R2_UPLOAD_ENABLED === 'true'
}

/** Motif d’un refus définitif pour un fichier sur l’offre Supabase 50 Mo. */
export function fileSizeError(bytes: number): string | undefined {
  if (bytes <= FREE_FILE_LIMIT) return undefined
  // Arrondir vers le haut permet aussi de distinguer un fichier juste au-dessus du plafond.
  const size = megabytes.format(Math.ceil(bytes / 10_000) / 100)
  return `Fichier de ${size} Mo : l’offre actuelle accepte 50 Mo par fichier.`
}

/** Vérifie la taille selon la destination active (Cloudflare R2 5 Go ou repli Supabase 50 Mo). */
export function uploadSizeError(bytes: number, forceR2 = r2UploadEnabled()): string | undefined {
  if (!forceR2) return fileSizeError(bytes)
  if (bytes <= R2_FILE_LIMIT) return undefined
  const gb = megabytes.format(bytes / 1_000_000_000)
  return `Fichier de ${gb} Go : la limite d’un fichier R2 est de 5 Go.`
}
