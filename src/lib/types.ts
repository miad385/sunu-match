// Types de la base. À régénérer avec `supabase gen types typescript` dès que
// le projet distant existe ; écrits à la main en attendant pour ne pas bloquer.

export type MatchFormat =
  | '11v11' | '9v9' | '8v8' | '7v7' | '6v6' | '5v5' | '4v4' | '3v3' | '2v2' | '1v1' | 'other'
export type PitchMarking = 'full' | 'half' | 'small' | 'none'
export type Surface = 'grass' | 'artificial' | 'sand' | 'dirt' | 'concrete' | 'indoor' | 'other'
export type Visibility = 'private' | 'team' | 'org' | 'link' | 'public'
export type SrcQuality = 'auto' | 'assisted' | 'validated' | 'manual'
export type RecSource =
  | 'phone_app' | 'phone_upload' | 'action_cam' | 'panoramic' | 'veo' | 'drone' | 'rtmp' | 'screen_capture'
export type RecPosition =
  | 'sideline_center' | 'sideline_offset' | 'behind_goal' | 'corner' | 'elevated' | 'handheld' | 'unknown'
export type MatchStatus = 'draft' | 'recording' | 'uploaded' | 'processing' | 'ready' | 'failed' | 'archived'

export interface PitchProfile {
  id: string
  label: string | null
  length_m: number
  width_m: number
  marking: PitchMarking
  surface: Surface
  goal_w_m: number
  goal_h_m: number
  is_estimated: boolean
}

export interface Match {
  id: string
  competition_id: string | null
  venue_id: string | null
  pitch_profile_id: string | null
  sport: string
  format: MatchFormat
  pipeline_profile: string
  kickoff_at: string | null
  halves: number
  half_minutes: number
  status: MatchStatus
  score_a: number
  score_b: number
  score_source: SrcQuality
  visibility: Visibility
  join_code: string | null
  owner_id: string | null
  owner_org_id: string | null
  confidence: number | null
  created_at: string
}

export interface MatchTeam {
  id: string
  match_id: string
  side: 'A' | 'B'
  team_id: string | null
  label: string
  color: string | null
  score: number
}

export interface Lineup {
  id: string
  match_id: string
  match_team_id: string
  profile_id: string | null
  guest_name: string | null
  shirt_number: number | null
  role: 'player' | 'gk' | 'coach' | 'referee' | 'staff'
  minute_in: number
  minute_out: number | null
}

export interface Recording {
  id: string
  match_id: string
  source: RecSource
  position: RecPosition
  device_label: string | null
  width: number | null
  height: number | null
  fps: number | null
  started_at: string | null
  duration_ms: number | null
  offset_ms: number
  proxy_uri: string | null
  hls_uri: string | null
  status: 'pending' | 'uploading' | 'uploaded' | 'ingesting' | 'ready' | 'failed'
}

export interface MatchEvent {
  id: number
  match_id: string
  t_ms: number
  half: number
  type: string
  side: 'A' | 'B' | null
  lineup_id: string | null
  x_m: number | null
  y_m: number | null
  confidence: number | null
  source: SrcQuality
}

export interface PlayerMatchStats {
  match_id: string
  lineup_id: string
  minutes: number | null
  distance_m: number | null
  sprints: number | null
  top_speed_kmh: number | null
  touches: number | null
  passes: number | null
  passes_ok: number | null
  shots: number | null
  goals: number | null
  possession_s: number | null
  heatmap_uri: string | null
  rating: number | null
  confidence: number | null
}
