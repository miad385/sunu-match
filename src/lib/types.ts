// Types de la base. Source de vérité : src/lib/db.types.ts, régénéré avec
// `supabase gen types typescript --linked` après chaque migration.
// Ce fichier ne fait que donner des noms courts aux lignes et énumérations
// réelles du schéma — ne plus rien écrire à la main ici.

import type { Database } from './db.types'

type Tables = Database['public']['Tables']
type Enums = Database['public']['Enums']

// ---------- Énumérations ----------
export type MatchFormat = Enums['match_format_t']
export type PitchMarking = Enums['pitch_marking_t']
export type Visibility = Enums['visibility_t']
export type SrcQuality = Enums['src_quality_t']
export type RecSource = Enums['rec_source_t']
export type RecPosition = Enums['rec_position_t']

// ---------- Unions portées par des contraintes CHECK (pas des enums SQL) ----------
export type Surface = Tables['pitch_profiles']['Row']['surface']
export type MatchStatus = Tables['matches']['Row']['status']

// ---------- Lignes ----------
export type PitchProfile = Tables['pitch_profiles']['Row']
export type Match = Tables['matches']['Row']
// char(1) en base, restreint par contrainte CHECK à 'A' | 'B' :
// le type généré dit string, on resserre à la valeur réelle.
type Side = 'A' | 'B'
export type MatchTeam = Omit<Tables['match_teams']['Row'], 'side'> & { side: Side }
export type Lineup = Tables['match_lineups']['Row']
export type Recording = Tables['recordings']['Row']
export type MatchEvent = Tables['events']['Row']
export type PlayerMatchStats = Tables['player_match_stats']['Row']
