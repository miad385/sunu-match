import type { MatchMap } from '../components/VenueSelect'
import { presetFor } from './formats'
import type { CaptureProfile } from './pitchPolygon'
import { supabase } from './supabase'
import type { MatchFormat, PitchMarking, RecPosition, RecSource, Surface, Visibility } from './types'

export interface DraftPlayer {
  id: string
  profileId?: string | null
  name: string
  shirtNumber?: number | null
  position?: string | null
  status: 'starter' | 'sub'
}

export interface DraftTeam { label: string; color: string; roster: string; players?: DraftPlayer[] }
export interface FieldDraft {
  id: string
  pitchId: string
  ownerId: string
  format: MatchFormat
  length: number
  width: number
  marking: PitchMarking
  surface: Surface
  estimated: boolean
  map: MatchMap
  halves: number
  minutes: number
  kickoff: string
  /** Heure du check-in pré-match (format datetime-local, défaut -30 min). */
  checkin?: string
  step: number
  teams: [DraftTeam, DraftTeam]
  visibility: Visibility
  source: RecSource
  position: RecPosition
  camera: CaptureProfile
  /** Nombre de téléphones prévu pour la captation (1, 2 ou 3). */
  phones?: 1 | 2 | 3
  /** Match de groupe (équipes composées pour ce match) vs match d'équipe fixe. */
  matchMode?: 'group' | 'fixed'
  ownerOrgId?: string | null
  competitionId?: string | null
  homeTeamId?: string | null
  awayTeamId?: string | null
  /** Adversaire externe répertorié (hors plateforme) pour l'équipe B. */
  awayExternalOpponentId?: string | null
  saved: boolean
}

const prefix = 'sunu.field.'

/** Prépare un brouillon avec des identifiants stables pour la reprise. */
export function newDraft(ownerId: string): FieldDraft {
  const p = presetFor('11v11')
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
  const checkinDate = new Date(now.getTime() - 30 * 60_000)
  const checkinLocal = new Date(checkinDate.getTime() - checkinDate.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
  return {
    id: crypto.randomUUID(), pitchId: crypto.randomUUID(), ownerId, format: p.format,
    length: p.length_m, width: p.width_m, marking: p.marking, surface: 'grass', estimated: true,
    map: { venue_id: null, venue_pitch_id: null, camera_spot_id: null },
    halves: 2, minutes: p.halfMinutes, kickoff: local, checkin: checkinLocal, step: 0, visibility: 'private',
    teams: [{label: 'Équipe A', color: '#f2b01e', roster: '', players: []}, {label: 'Équipe B', color: '#3b82f6', roster: '', players: []}],
    source: 'phone_upload', position: 'unknown', camera: 'unknown', saved: false,
  }
}

/** Retrouve un brouillon du compte présent sur cet appareil. */
export function readDraft(id: string, ownerId: string): FieldDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(prefix + id) ?? 'null') as FieldDraft | null
    if (!draft || draft.id !== id) return null
    return !draft.ownerId || draft.ownerId === ownerId ? { ...draft, ownerId: ownerId || draft.ownerId } : null
  } catch { return null }
}

/** Liste les brouillons conservés sur le téléphone d’un compte. */
export function listDrafts(ownerId: string): FieldDraft[] {
  return Object.keys(localStorage).filter((key) => key.startsWith(prefix))
    .map((key) => readDraft(key.slice(prefix.length), ownerId)).filter((v): v is FieldDraft => v !== null)
    .sort((a, b) => b.kickoff.localeCompare(a.kickoff))
}

/** Sauvegarde la configuration avant de quitter la page. */
export function saveDraft(draft: FieldDraft) {
  localStorage.setItem(prefix + draft.id, JSON.stringify(draft))
}

/** Supprime un brouillon local de l’appareil. */
export function deleteDraft(id: string) {
  localStorage.removeItem(prefix + id)
}

/** Transforme un dossard suivi d’un nom en entrée de composition. */
export function parseRoster(text: string) {
  return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const match = /^#?(\d{1,2})\s+(.+)$/.exec(line)
    const shirt = match ? Number(match[1]) : null
    return { guest_name: (match?.[2] ?? line).slice(0, 100), shirt_number: shirt && shirt <= 99 ? shirt : null }
  })
}

/** Valide les champs dont dépendent la création du match et la calibration. */
export function draftError(draft: FieldDraft) {
  if (draft.teams.some((t) => !t.label.trim())) return 'Renseigne le nom des deux équipes.'
  if (draft.teams.some((t) => parseRoster(t.roster).length > 35)) return 'Limite de 35 joueurs par équipe.'
  if (!(draft.length >= 10 && draft.length <= 130 && draft.width >= 5 && draft.width <= 100)) {
    return 'Longueur de 10 à 130 m et largeur de 5 à 100 m.'
  }
  if (!Number.isInteger(draft.minutes) || draft.minutes < 1 || draft.minutes > 60) return 'Durée de 1 à 60 minutes par période.'
  if (!Number.isFinite(new Date(draft.kickoff).getTime())) return 'Choisis une date et une heure valides.'
  return null
}

const ignoreDuplicate = (err: { code?: string } | null) =>
  err && err.code !== '23505' ? err : null

/** Enregistre un match préparé hors ligne sans le dupliquer après une coupure. */
export async function syncDraft(draft: FieldDraft) {
  const error = draftError(draft)
  if (error) throw new Error(error)
  const { data: { session } } = await supabase.auth.getSession()
  const ownerId = session?.user.id ?? draft.ownerId
  if (!ownerId) throw new Error('Connexion requise pour enregistrer ce match en ligne.')
  const { error: pitchError } = await supabase.from('pitch_profiles').insert({
    id: draft.pitchId, label: `${draft.format} ${draft.length}×${draft.width} m`,
    length_m: draft.length, width_m: draft.width, marking: draft.marking, surface: draft.surface,
    is_estimated: draft.estimated || draft.marking === 'none', created_by: ownerId,
  })
  const realPitchErr = ignoreDuplicate(pitchError)
  if (realPitchErr) throw realPitchErr
  const matchInsert = {
    id: draft.id, format: draft.format, pitch_profile_id: draft.pitchId, ...draft.map,
    owner_org_id: draft.ownerOrgId ?? null,
    competition_id: draft.competitionId ?? null,
    kickoff_at: new Date(draft.kickoff).toISOString(),
    ...(draft.checkin && Number.isFinite(new Date(draft.checkin).getTime()) ? { checkin_at: new Date(draft.checkin).toISOString() } : {}),
    halves: draft.halves, half_minutes: draft.minutes,
    owner_id: ownerId, visibility: draft.visibility, status: 'draft',
  }
  const { error: matchError } = await supabase.from('matches').insert(matchInsert as never)
  const realMatchErr = ignoreDuplicate(matchError)
  if (realMatchErr) throw realMatchErr
  const { error: teamsError } = await supabase.from('match_teams').insert(
    draft.teams.map((team, index) => ({
      match_id: draft.id,
      side: index === 0 ? 'A' : 'B',
      team_id: index === 0 ? (draft.homeTeamId ?? null) : (draft.awayTeamId ?? null),
      external_opponent_id: index === 1 ? (draft.awayExternalOpponentId ?? null) : null,
      label: team.label.trim(),
      color: team.color,
    })),
  )
  const realTeamsErr = ignoreDuplicate(teamsError)
  if (realTeamsErr) throw realTeamsErr
  const { data: teams, error: readTeamsError } = await supabase.from('match_teams')
    .select('id,side').eq('match_id', draft.id).order('side')
  if (readTeamsError) throw readTeamsError
  if (teams?.length !== 2) throw new Error('Les équipes restent à synchroniser.')
  const lineups = teams.flatMap((team, index) => {
    const structured = draft.teams[index].players ?? []
    const parsed = structured.length > 0
      ? structured.map((p) => ({
          profile_id: p.profileId ?? null,
          guest_name: p.name.slice(0, 100),
          shirt_number: p.shirtNumber ?? null,
          role: p.position ?? null,
          lineup_status: p.status,
        }))
      : parseRoster(draft.teams[index].roster).map((p) => ({
          profile_id: null,
          guest_name: p.guest_name,
          shirt_number: p.shirt_number,
          role: null,
          lineup_status: 'starter' as const,
        }))
    return parsed.map((player, row) => ({
      // 16 bits suffisent ici et le préfixe UUID reste propre à ce match.
      id: draft.id.slice(0, -5) + (index * 256 + row + 1).toString(16).padStart(5, '0'),
      match_id: draft.id, match_team_id: team.id, ...player,
    }))
  })
  if (lineups.length) {
    const { error: lineupError } = await supabase.from('match_lineups').insert(lineups as never)
    const realLineupErr = ignoreDuplicate(lineupError)
    if (realLineupErr) throw realLineupErr
  }
}

/** Charge le brouillon lié au média et synchronise les métadonnées avant l’envoi. */
export async function syncQueuedMatch(matchId: string, account: string) {
  const draft = readDraft(matchId, account)
  if (draft?.saved) await syncDraft(draft)
}
