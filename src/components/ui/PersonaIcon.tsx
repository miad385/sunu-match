import { Building2, ClipboardList, Flag, Heart, Search, Shirt, Trophy, Users, Video, type LucideIcon } from 'lucide-react'
import type { Persona } from '../../lib/onboarding'

/** Icône Lucide de chaque rôle (une seule famille d'icônes dans toute l'app). */
export const PERSONA_ICONS: Record<Persona, LucideIcon> = {
  player: Shirt,
  coach: ClipboardList,
  team_manager: Users,
  club: Building2,
  organizer: Trophy,
  referee: Flag,
  camera: Video,
  fan: Heart,
  recruiter: Search,
}

/** Icône décorative d'un rôle, masquée aux lecteurs d'écran (le libellé est à côté). */
export function PersonaIcon({ persona, className = 'h-5 w-5' }: { persona: Persona; className?: string }) {
  const Icon = PERSONA_ICONS[persona]
  return <Icon aria-hidden="true" className={className} strokeWidth={1.75} />
}
