const FREE_FILE_LIMIT = 50_000_000
const megabytes = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

/** Motif d’un refus définitif pour un fichier de cette taille. */
export function fileSizeError(bytes: number): string | undefined {
  if (bytes <= FREE_FILE_LIMIT) return undefined
  // Arrondir vers le haut permet aussi de distinguer un fichier juste au-dessus du plafond.
  const size = megabytes.format(Math.ceil(bytes / 10_000) / 100)
  return `Fichier de ${size} Mo : l’offre actuelle accepte 50 Mo par fichier.`
}
