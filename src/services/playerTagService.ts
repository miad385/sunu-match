import { supabase } from '../lib/supabase'
import type { AnalysisEvent, PlayerStats } from '../lib/analysis'
import type { Lineup } from '../lib/types'

export type TeamFilterTab = 'all' | 'A' | 'B' | 'autres'

export interface TrackTagInfo {
  trackId: number
  side: 'A' | 'B' | null
  shirtNumber: number | null
  lineupId: string | null
  guestName: string | null
  claimed: boolean
}

export interface ClaimLineupResult {
  matchId: string
  lineupId: string
  guestName: string | null
  shirtNumber: number | null
  alreadyClaimed: boolean
}

type RpcCaller = (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>

function callRpc(): RpcCaller {
  return supabase.rpc as unknown as RpcCaller
}

/** Normalise l'appartenance d'une piste dans l'un des 3 groupes affichés. */
export function normalizeTrackTeam(team: string | null | undefined): 'A' | 'B' | 'autres' {
  if (team === 'A' || team === 'B') return team
  return 'autres'
}

/** Regroupe, compte et trie les joueurs suivis selon les corrections en cours. */
export function groupPlayersByTeam(
  players: PlayerStats[],
  overrides: Record<string, string>,
  filter: TeamFilterTab,
): { filtered: PlayerStats[]; counts: Record<TeamFilterTab, number> } {
  const counts: Record<TeamFilterTab, number> = {
    all: players.length,
    A: 0,
    B: 0,
    autres: 0,
  }
  const bucketed: PlayerStats[] = []

  for (const player of players) {
    const team = normalizeTrackTeam(overrides[String(player.track_id)] ?? player.team)
    counts[team] += 1
    if (filter === 'all' || filter === team) {
      bucketed.push(player)
    }
  }

  bucketed.sort((a, b) => b.seconds - a.seconds || a.track_id - b.track_id)
  return { filtered: bucketed, counts }
}

/** Construit le lien privé de réclamation de fiche joueur sans exposer de jeton secret. */
export function buildTeammateClaimUrl(origin: string, joinCode: string, lineupId: string): string {
  const base = origin.replace(/\/+$/, '')
  const code = encodeURIComponent(joinCode.trim().toUpperCase())
  const lineup = encodeURIComponent(lineupId.trim())
  return `${base}/rejoindre?code=${code}&lineup=${lineup}`
}

/** Construit l'URL WhatsApp pré-remplie pour inviter un coéquipier à réclamer ses stats. */
export function buildTeammateWhatsAppUrl(params: {
  origin: string
  joinCode: string
  lineupId: string
  playerName: string
  teamLabel: string
  shirtNumber?: number | null
}): string {
  const claimUrl = buildTeammateClaimUrl(params.origin, params.joinCode, params.lineupId)
  const shirt = params.shirtNumber ? ` (#${params.shirtNumber})` : ''
  const text = `Salut ${params.playerName.trim()}${shirt} ! Tu es identifié dans ${params.teamLabel} sur SUNU MATCH. Clique ici pour récupérer ta fiche et tes stats : ${claimUrl}`
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

/** Cherche le premier horodatage connu dans la frise des événements pour une piste donnée. */
export function findPlayerFirstTimestampMs(events: AnalysisEvent[], trackId: number): number | null {
  let best: number | null = null
  for (const ev of events) {
    if (ev.track_id !== trackId) continue
    if (best === null || ev.t_ms < best) best = ev.t_ms
  }
  return best
}

/** Charge les associations piste <-> place joueur (`player_identities` + `match_lineups`). */
export async function fetchTrackIdentities(
  matchId: string,
  lineupsHint?: Lineup[],
): Promise<Record<number, TrackTagInfo>> {
  const [{ data: idRows }, lineupsData] = await Promise.all([
    supabase
      .from('player_identities')
      .select('track_id, side, shirt_number, lineup_id')
      .eq('match_id', matchId),
    lineupsHint
      ? Promise.resolve(lineupsHint)
      : supabase
          .from('match_lineups')
          .select('id, guest_name, shirt_number, profile_id')
          .eq('match_id', matchId)
          .then((res) => (res.data ?? []) as Lineup[]),
  ])

  const lineupById = new Map<string, Lineup>()
  for (const row of lineupsData) lineupById.set(row.id, row)

  const out: Record<number, TrackTagInfo> = {}
  for (const row of idRows ?? []) {
    const lineup = row.lineup_id ? lineupById.get(row.lineup_id) : undefined
    out[row.track_id] = {
      trackId: row.track_id,
      side: row.side === 'A' || row.side === 'B' ? row.side : null,
      shirtNumber: lineup?.shirt_number ?? row.shirt_number ?? null,
      lineupId: row.lineup_id ?? null,
      guestName: lineup?.guest_name ?? null,
      claimed: Boolean(lineup?.profile_id),
    }
  }
  return out
}

/** Enregistre le prénom/nom et le dossard d'une piste via la RPC sécurisée `tag_player_track`. */
export async function saveTrackTag(params: {
  matchId: string
  trackId: number
  side: 'A' | 'B'
  guestName: string
  shirtNumber?: number | null
}): Promise<{ lineupId: string | null; error: string | null }> {
  const { data, error } = await callRpc()('tag_player_track', {
    p_match_id: params.matchId,
    p_track_id: params.trackId,
    p_side: params.side,
    p_guest_name: params.guestName.trim(),
    p_shirt_number: params.shirtNumber ?? null,
  })
  if (error) return { lineupId: null, error: error.message }
  return { lineupId: typeof data === 'string' ? data : null, error: null }
}

/** Réclame une place joueur non attribuée grâce au code du match et à l'identifiant de place. */
export async function claimLineupByCode(
  code: string,
  lineupId: string,
): Promise<{ data: ClaimLineupResult | null; error: string | null }> {
  const { data, error } = await callRpc()('claim_match_lineup', {
    p_code: code.trim().toUpperCase(),
    p_lineup_id: lineupId.trim(),
  })
  if (error || !data || typeof data !== 'object') {
    return { data: null, error: error?.message ?? 'Impossible de réclamer cette fiche joueur.' }
  }
  const raw = data as Record<string, unknown>
  return {
    data: {
      matchId: String(raw.match_id ?? ''),
      lineupId: String(raw.lineup_id ?? lineupId),
      guestName: typeof raw.guest_name === 'string' ? raw.guest_name : null,
      shirtNumber: typeof raw.shirt_number === 'number' ? raw.shirt_number : null,
      alreadyClaimed: Boolean(raw.already_claimed),
    },
    error: null,
  }
}
