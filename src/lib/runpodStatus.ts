// Statuts RunPod lisibles et règle de rechargement de la fiche du match.
/** Statut RunPod en mots simples (pas de jargon dans l'app). */
export function runpodStatusLabel(status?: string): string {
  switch (status) {
    case 'IN_QUEUE': return 'en file d’attente du GPU'
    case 'IN_PROGRESS': return 'analyse en cours sur le GPU'
    case 'COMPLETED': return 'terminée'
    case 'PREPARED': return 'vue du terrain prête'
    case 'PARTIAL': return 'pause d’un match long, reprise automatique'
    case 'STATUS_PENDING': return 'vérification de l’état et des sauvegardes'
    case 'EXPIRED': return 'tâche expirée'
    case 'FAILED': case 'TIMED_OUT': case 'CANCELLED': return 'interrompue'
    default: return status ? `statut ${status}` : 'en file'
  }
}

/** Statuts qui exigent de recharger la fiche (fin, échec, reprise d'un match long). */
export function runpodNeedsReload(status?: string, ok = true): boolean {
  return !ok || ['COMPLETED', 'PREPARED', 'FAILED', 'TIMED_OUT', 'CANCELLED', 'PARTIAL', 'EXPIRED'].includes(String(status))
}
