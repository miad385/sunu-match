/**
 * Inscription guidée (premiers clients Alpha) : rôles cumulables, offre recommandée,
 * premières actions. Les rôles sont des « casquettes » gratuites qui personnalisent
 * l'app ; ils ne donnent aucun droit (les droits restent dans les tables de rôles par
 * portée) et ne se facturent pas : l'offre suit l'espace (équipe, club, ligue) et le
 * volume de matchs analysés (coût GPU), pas le nombre de casquettes.
 *
 * Stockage : métadonnées de l'utilisateur (auth.user_metadata.personas / onboarded_at),
 * sans migration ; « arbitre » est aussi recopié dans profiles.is_referee (console arbitre).
 */
import type { Session } from '@supabase/supabase-js'
import type { PlanId } from '../landing/pricing'

export type Persona =
  | 'player' | 'coach' | 'team_manager' | 'club' | 'organizer'
  | 'referee' | 'camera' | 'fan' | 'recruiter'

export interface PersonaInfo {
  id: Persona
  label: string
  hint: string
  icon: string
}

/** Rôles proposés, dans l'ordre d'affichage. */
export const PERSONAS: PersonaInfo[] = [
  { id: 'player', label: 'Joueur ou joueuse', hint: 'Ta vidéo, tes stats, ton profil.', icon: '⚽' },
  { id: 'coach', label: 'Coach', hint: 'Analyse les matchs et tes joueurs.', icon: '📋' },
  { id: 'team_manager', label: 'Responsable d’équipe', hint: 'Organise ton équipe et ses matchs.', icon: '👥' },
  { id: 'club', label: 'Dirigeant de club', hint: 'Plusieurs équipes, un seul espace.', icon: '🏟️' },
  { id: 'organizer', label: 'Organisateur', hint: 'Tournois, navétanes, ligues.', icon: '🏆' },
  { id: 'referee', label: 'Arbitre', hint: 'Fautes, cartons et score validé.', icon: '🟨' },
  { id: 'camera', label: 'Filmeur', hint: 'Tu filmes les matchs d’une équipe.', icon: '🎥' },
  { id: 'fan', label: 'Parent ou supporter', hint: 'Suis les matchs de tes proches.', icon: '📣' },
  { id: 'recruiter', label: 'Recruteur', hint: 'Découvre des joueurs, avec leur accord.', icon: '🔎' },
]

const ALL = new Set<Persona>(PERSONAS.map((p) => p.id))

/** Garde seulement les rôles connus, sans doublon, dans l'ordre d'affichage. */
export function cleanPersonas(raw: unknown): Persona[] {
  const list = Array.isArray(raw) ? raw.filter((x): x is Persona => typeof x === 'string' && ALL.has(x as Persona)) : []
  return PERSONAS.map((p) => p.id).filter((id) => list.includes(id))
}

/** Rôles enregistrés de l'utilisateur connecté. */
export function personasOf(session: Session | null): Persona[] {
  return cleanPersonas(session?.user.user_metadata?.personas)
}

/** true si l'inscription guidée est terminée (ou passée). */
export function isOnboarded(session: Session | null): boolean {
  return Boolean(session?.user.user_metadata?.onboarded_at)
}

/**
 * Offre recommandée : celle de l'espace le plus large parmi les rôles choisis.
 * Ligue > Club > Équipe > Pass Match > Découverte.
 */
export function recommendPlan(personas: Persona[]): { plan: PlanId; why: string } {
  const has = (p: Persona) => personas.includes(p)
  if (has('organizer')) return { plan: 'ligue', why: 'Pour organiser un tournoi ou une ligue avec plusieurs équipes.' }
  if (has('club')) return { plan: 'club', why: 'Pour suivre toutes les équipes de ton club au même endroit.' }
  if (has('coach') || has('team_manager')) return { plan: 'equipe', why: 'Pour analyser chaque semaine les matchs de ton équipe.' }
  if (has('player') || has('fan')) return { plan: 'pass', why: 'Pour analyser un match quand tu veux, sans abonnement.' }
  return { plan: 'decouverte', why: 'Pour découvrir SUNU MATCH gratuitement.' }
}

export interface NextAction {
  label: string
  to: string
  primary?: boolean
}

/** Premières actions proposées à la fin de l'inscription, selon les rôles. */
export function nextActions(personas: Persona[]): NextAction[] {
  const has = (p: Persona) => personas.includes(p)
  const out: NextAction[] = []
  if (has('organizer')) out.push({ label: 'Ouvrir ma compétition', to: '/espaces' })
  if (has('coach') || has('team_manager') || has('club') || has('camera') || has('player')) {
    out.push({ label: 'Analyser mon premier match', to: '/match/nouveau' })
  }
  if (has('referee')) out.push({ label: 'Voir mes matchs à arbitrer', to: '/profil' })
  if (has('recruiter')) out.push({ label: 'Ouvrir l’annuaire recruteurs', to: '/recruteurs' })
  out.push({ label: 'Rejoindre un match avec un code', to: '/rejoindre' })
  const seen = new Set<string>()
  const unique = out.filter((a) => (seen.has(a.to) ? false : (seen.add(a.to), true)))
  if (unique.length) unique[0] = { ...unique[0], primary: true }
  return unique.slice(0, 3)
}

/** Champs demandés à l'étape « Ton profil », selon les rôles. */
export function profileSections(personas: Persona[]): Array<'player' | 'referee' | 'team' | 'competition'> {
  const out: Array<'player' | 'referee' | 'team' | 'competition'> = []
  if (personas.includes('player')) out.push('player')
  if (personas.includes('referee')) out.push('referee')
  if (personas.includes('coach') || personas.includes('team_manager') || personas.includes('club')) out.push('team')
  if (personas.includes('organizer')) out.push('competition')
  return out
}
