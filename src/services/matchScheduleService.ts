import { supabase } from '../lib/supabase'
import type { MatchFormat } from '../lib/types'

export interface TeamRosterMember {
  profile_id: string
  display_name: string
  shirt_number: number | null
  position: string | null
  roles: string[]
}

export interface CountdownState {
  label: string
  phase: 'upcoming' | 'soon' | 'now' | 'passed'
  minutesLeft: number
}

function callRpc(fn: string, args: Record<string, unknown> = {}) {
  return (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>).call(
    supabase,
    fn,
    args,
  )
}

/** Charge les comptes membres actifs d'un groupe ou d'une équipe pour composer un match. */
export async function loadTeamRosterForMatch(teamId: string): Promise<TeamRosterMember[]> {
  const { data, error } = await callRpc('list_team_roster_for_match', { p_team: teamId })
  if (error || !Array.isArray(data)) return []
  return data as TeamRosterMember[]
}

/** Met à jour un match en brouillon (avant le début de la captation) et notifie tous les participants. */
export async function updateMatchDetails(params: {
  matchId: string
  kickoffAt?: string | null
  checkinAt?: string | null
  format?: MatchFormat | null
  halves?: number | null
  halfMinutes?: number | null
  venueId?: string | null
  venuePitchId?: string | null
  teamALabel?: string | null
  teamBLabel?: string | null
  teamAColor?: string | null
  teamBColor?: string | null
  notifyNote?: string | null
}): Promise<{ error: string | null }> {
  const { error } = await callRpc('update_match_details', {
    p_match: params.matchId,
    p_kickoff_at: params.kickoffAt ?? null,
    p_checkin_at: params.checkinAt ?? null,
    p_format: params.format ?? null,
    p_halves: params.halves ?? null,
    p_half_minutes: params.halfMinutes ?? null,
    p_venue_id: params.venueId ?? null,
    p_venue_pitch_id: params.venuePitchId ?? null,
    p_team_a_label: params.teamALabel ?? null,
    p_team_b_label: params.teamBLabel ?? null,
    p_team_a_color: params.teamAColor ?? null,
    p_team_b_color: params.teamBColor ?? null,
    p_notify_note: params.notifyNote ?? null,
  })
  return { error: error ? error.message : null }
}

/** Calcule une date/heure locale de check-in décalée de N minutes avant le coup d'envoi. */
export function defaultCheckinFromKickoff(kickoffLocal: string, offsetMinutes = 30): string {
  const ms = new Date(kickoffLocal).getTime()
  if (!Number.isFinite(ms)) return ''
  const target = new Date(ms - offsetMinutes * 60_000)
  return new Date(target.getTime() - target.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

/** Calcule un compte à rebours humain lisible avant le check-in ou le coup d'envoi. */
export function computeCountdown(targetIso: string | null | undefined, nowMs = Date.now()): CountdownState | null {
  if (!targetIso) return null
  const targetMs = new Date(targetIso).getTime()
  if (!Number.isFinite(targetMs)) return null
  const diffMin = Math.round((targetMs - nowMs) / 60_000)
  if (diffMin <= -15) return { label: 'Passé', phase: 'passed', minutesLeft: diffMin }
  if (diffMin <= 0) return { label: 'Maintenant !', phase: 'now', minutesLeft: diffMin }
  if (diffMin < 60) {
    return {
      label: `Dans ${diffMin} min`,
      phase: diffMin <= 30 ? 'soon' : 'upcoming',
      minutesLeft: diffMin,
    }
  }
  const hours = Math.floor(diffMin / 60)
  const mins = diffMin % 60
  if (hours < 24) {
    return {
      label: mins > 0 ? `Dans ${hours} h ${String(mins).padStart(2, '0')}` : `Dans ${hours} h`,
      phase: hours <= 2 ? 'soon' : 'upcoming',
      minutesLeft: diffMin,
    }
  }
  const days = Math.floor(hours / 24)
  const remH = hours % 24
  return {
    label: remH > 0 ? `Dans ${days} j ${remH} h` : `Dans ${days} j`,
    phase: 'upcoming',
    minutesLeft: diffMin,
  }
}

/** Construit un lien itinéraire Google Maps fiable pour guider les joueurs vers le terrain. */
export function googleMapsDirectionsUrl(
  lat: number | null | undefined,
  lon: number | null | undefined,
  mapsUrl?: string | null,
  venueName?: string | null,
): string | null {
  if (mapsUrl && mapsUrl.trim().startsWith('http')) return mapsUrl.trim()
  if (typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`
  }
  if (venueName && venueName.trim()) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venueName.trim())}`
  }
  return null
}
