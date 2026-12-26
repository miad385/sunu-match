export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      admin_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          kind: string
          profile_id: string
          revoked_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          kind: string
          profile_id: string
          revoked_at?: string | null
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          profile_id?: string
          revoked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_sessions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_sessions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      analysis_team_overrides: {
        Row: {
          recording_id: string
          set_at: string
          set_by: string | null
          team: string
          track_id: number
        }
        ComputedFields: never
        Insert: {
          recording_id: string
          set_at?: string
          set_by?: string | null
          team: string
          track_id: number
        }
        Update: {
          recording_id?: string
          set_at?: string
          set_by?: string | null
          team?: string
          track_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "analysis_team_overrides_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analysis_team_overrides_set_by_fkey"
            columns: ["set_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analysis_team_overrides_set_by_fkey"
            columns: ["set_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          entity: string | null
          entity_id: string | null
          id: number
          meta: Json | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          entity?: string | null
          entity_id?: string | null
          id?: number
          meta?: Json | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          entity?: string | null
          entity_id?: string | null
          id?: number
          meta?: Json | null
        }
        Relationships: []
      }
      blur_requests: {
        Row: {
          created_at: string
          id: string
          lineup_id: string | null
          match_id: string
          profile_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          lineup_id?: string | null
          match_id: string
          profile_id?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          lineup_id?: string | null
          match_id?: string
          profile_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "blur_requests_lineup_id_fkey"
            columns: ["lineup_id"]
            isOneToOne: false
            referencedRelation: "match_lineups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blur_requests_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blur_requests_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blur_requests_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      calibrations: {
        Row: {
          confidence: number | null
          created_at: string
          frame_idx: number
          homography: number[]
          id: string
          keypoints: Json | null
          method: Database["public"]["Enums"]["src_quality_t"]
          recording_id: string
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          created_at?: string
          frame_idx: number
          homography: number[]
          id?: string
          keypoints?: Json | null
          method?: Database["public"]["Enums"]["src_quality_t"]
          recording_id: string
        }
        Update: {
          confidence?: number | null
          created_at?: string
          frame_idx?: number
          homography?: number[]
          id?: string
          keypoints?: Json | null
          method?: Database["public"]["Enums"]["src_quality_t"]
          recording_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calibrations_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      clips: {
        Row: {
          aspect: string
          created_at: string
          duration_ms: number | null
          end_ms: number | null
          id: string
          kind: string
          lineup_id: string | null
          match_id: string
          start_ms: number | null
          status: string
          template: string | null
          thumb_uri: string | null
          uri: string | null
          views: number
        }
        ComputedFields: never
        Insert: {
          aspect?: string
          created_at?: string
          duration_ms?: number | null
          end_ms?: number | null
          id?: string
          kind: string
          lineup_id?: string | null
          match_id: string
          start_ms?: number | null
          status?: string
          template?: string | null
          thumb_uri?: string | null
          uri?: string | null
          views?: number
        }
        Update: {
          aspect?: string
          created_at?: string
          duration_ms?: number | null
          end_ms?: number | null
          id?: string
          kind?: string
          lineup_id?: string | null
          match_id?: string
          start_ms?: number | null
          status?: string
          template?: string | null
          thumb_uri?: string | null
          uri?: string | null
          views?: number
        }
        Relationships: [
          {
            foreignKeyName: "clips_lineup_id_fkey"
            columns: ["lineup_id"]
            isOneToOne: false
            referencedRelation: "match_lineups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clips_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      competition_groups: {
        Row: {
          created_at: string
          id: string
          idx: number
          name: string
          phase_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          idx?: number
          name: string
          phase_id: string
        }
        Update: {
          created_at?: string
          id?: string
          idx?: number
          name?: string
          phase_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_groups_phase_id_fkey"
            columns: ["phase_id"]
            isOneToOne: false
            referencedRelation: "competition_phases"
            referencedColumns: ["id"]
          },
        ]
      }
      competition_phases: {
        Row: {
          competition_id: string
          created_at: string
          id: string
          idx: number
          kind: string
          name: string
        }
        ComputedFields: never
        Insert: {
          competition_id: string
          created_at?: string
          id?: string
          idx?: number
          kind?: string
          name: string
        }
        Update: {
          competition_id?: string
          created_at?: string
          id?: string
          idx?: number
          kind?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_phases_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
        ]
      }
      competition_staff: {
        Row: {
          competition_id: string
          created_at: string
          profile_id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          competition_id: string
          created_at?: string
          profile_id: string
          role: string
        }
        Update: {
          competition_id?: string
          created_at?: string
          profile_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_staff_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_staff_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_staff_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      competition_teams: {
        Row: {
          competition_id: string
          created_at: string
          group_id: string | null
          status: string
          team_id: string
        }
        ComputedFields: never
        Insert: {
          competition_id: string
          created_at?: string
          group_id?: string | null
          status?: string
          team_id: string
        }
        Update: {
          competition_id?: string
          created_at?: string
          group_id?: string | null
          status?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "competition_teams_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_teams_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "competition_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competition_teams_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      competitions: {
        Row: {
          branding: NonNullable<Json>
          created_at: string
          created_by: string | null
          deleted_at: string | null
          ends_on: string | null
          format: string | null
          id: string
          kind: string
          name: string
          org_id: string | null
          season: string | null
          settings: NonNullable<Json>
          slug: string | null
          sport: Database["public"]["Enums"]["sport_t"]
          starts_on: string | null
          visibility: Database["public"]["Enums"]["visibility_t"]
        }
        ComputedFields: never
        Insert: {
          branding?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          ends_on?: string | null
          format?: string | null
          id?: string
          kind?: string
          name: string
          org_id?: string | null
          season?: string | null
          settings?: NonNullable<Json>
          slug?: string | null
          sport?: Database["public"]["Enums"]["sport_t"]
          starts_on?: string | null
          visibility?: Database["public"]["Enums"]["visibility_t"]
        }
        Update: {
          branding?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          ends_on?: string | null
          format?: string | null
          id?: string
          kind?: string
          name?: string
          org_id?: string | null
          season?: string | null
          settings?: NonNullable<Json>
          slug?: string | null
          sport?: Database["public"]["Enums"]["sport_t"]
          starts_on?: string | null
          visibility?: Database["public"]["Enums"]["visibility_t"]
        }
        Relationships: [
          {
            foreignKeyName: "competitions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      consents: {
        Row: {
          evidence_uri: string | null
          granted: boolean
          granted_at: string
          guardian_contact: string | null
          guardian_name: string | null
          id: string
          kind: Database["public"]["Enums"]["consent_kind_t"]
          profile_id: string
          revoked_at: string | null
        }
        ComputedFields: never
        Insert: {
          evidence_uri?: string | null
          granted: boolean
          granted_at?: string
          guardian_contact?: string | null
          guardian_name?: string | null
          id?: string
          kind: Database["public"]["Enums"]["consent_kind_t"]
          profile_id: string
          revoked_at?: string | null
        }
        Update: {
          evidence_uri?: string | null
          granted?: boolean
          granted_at?: string
          guardian_contact?: string | null
          guardian_name?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["consent_kind_t"]
          profile_id?: string
          revoked_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consents_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consents_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      credits_ledger: {
        Row: {
          created_at: string
          delta: number
          id: number
          owner_id: string | null
          owner_org_id: string | null
          reason: string
          ref_match: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delta: number
          id?: number
          owner_id?: string | null
          owner_org_id?: string | null
          reason: string
          ref_match?: string | null
        }
        Update: {
          created_at?: string
          delta?: number
          id?: number
          owner_id?: string | null
          owner_org_id?: string | null
          reason?: string
          ref_match?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "credits_ledger_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credits_ledger_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credits_ledger_owner_org_id_fkey"
            columns: ["owner_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credits_ledger_ref_match_fkey"
            columns: ["ref_match"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_roles: {
        Row: {
          base_role: string | null
          created_at: string
          created_by: string | null
          description: string
          is_system: boolean
          label: string
          permissions: string[]
          scope: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          base_role?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          is_system?: boolean
          label: string
          permissions?: string[]
          scope: string
          slug: string
        }
        Update: {
          base_role?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          is_system?: boolean
          label?: string
          permissions?: string[]
          scope?: string
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_roles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_roles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          confidence: number | null
          end_x_m: number | null
          end_y_m: number | null
          half: number
          id: number
          lineup_id: string | null
          match_id: string
          meta: NonNullable<Json>
          outcome: string | null
          side: string | null
          source: Database["public"]["Enums"]["src_quality_t"]
          t_ms: number
          track_id: number | null
          type: Database["public"]["Enums"]["event_t"]
          validated_by: string | null
          x_m: number | null
          xg: number | null
          y_m: number | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          end_x_m?: number | null
          end_y_m?: number | null
          half?: number
          id?: number
          lineup_id?: string | null
          match_id: string
          meta?: NonNullable<Json>
          outcome?: string | null
          side?: string | null
          source?: Database["public"]["Enums"]["src_quality_t"]
          t_ms: number
          track_id?: number | null
          type: Database["public"]["Enums"]["event_t"]
          validated_by?: string | null
          x_m?: number | null
          xg?: number | null
          y_m?: number | null
        }
        Update: {
          confidence?: number | null
          end_x_m?: number | null
          end_y_m?: number | null
          half?: number
          id?: number
          lineup_id?: string | null
          match_id?: string
          meta?: NonNullable<Json>
          outcome?: string | null
          side?: string | null
          source?: Database["public"]["Enums"]["src_quality_t"]
          t_ms?: number
          track_id?: number | null
          type?: Database["public"]["Enums"]["event_t"]
          validated_by?: string | null
          x_m?: number | null
          xg?: number | null
          y_m?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "events_lineup_id_fkey"
            columns: ["lineup_id"]
            isOneToOne: false
            referencedRelation: "match_lineups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_validated_by_fkey"
            columns: ["validated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_validated_by_fkey"
            columns: ["validated_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          invited_email: string | null
          max_uses: number
          revoked_at: string | null
          role: string
          scope_id: string
          scope_type: string
          token_hash: string
          used_count: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at: string
          id?: string
          invited_email?: string | null
          max_uses?: number
          revoked_at?: string | null
          role: string
          scope_id: string
          scope_type: string
          token_hash: string
          used_count?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          invited_email?: string | null
          max_uses?: number
          revoked_at?: string | null
          role?: string
          scope_id?: string
          scope_type?: string
          token_hash?: string
          used_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "invitations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          attempts: number
          cost_cents: number
          error: string | null
          finished_at: string | null
          gpu_seconds: number
          id: number
          locked_until: string | null
          match_id: string | null
          max_attempts: number
          payload: NonNullable<Json>
          priority: number
          provider: string | null
          queued_at: string
          recording_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["job_status_t"]
          type: Database["public"]["Enums"]["job_type_t"]
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          cost_cents?: number
          error?: string | null
          finished_at?: string | null
          gpu_seconds?: number
          id?: number
          locked_until?: string | null
          match_id?: string | null
          max_attempts?: number
          payload?: NonNullable<Json>
          priority?: number
          provider?: string | null
          queued_at?: string
          recording_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["job_status_t"]
          type: Database["public"]["Enums"]["job_type_t"]
        }
        Update: {
          attempts?: number
          cost_cents?: number
          error?: string | null
          finished_at?: string | null
          gpu_seconds?: number
          id?: number
          locked_until?: string | null
          match_id?: string | null
          max_attempts?: number
          payload?: NonNullable<Json>
          priority?: number
          provider?: string | null
          queued_at?: string
          recording_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["job_status_t"]
          type?: Database["public"]["Enums"]["job_type_t"]
        }
        Relationships: [
          {
            foreignKeyName: "jobs_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      live_sessions: {
        Row: {
          cf_live_input_id: string | null
          ended_at: string | null
          hls_url: string | null
          id: string
          match_id: string
          minutes_delivered: number
          peak_viewers: number
          started_at: string | null
          status: string
          whep_url: string | null
        }
        ComputedFields: never
        Insert: {
          cf_live_input_id?: string | null
          ended_at?: string | null
          hls_url?: string | null
          id?: string
          match_id: string
          minutes_delivered?: number
          peak_viewers?: number
          started_at?: string | null
          status?: string
          whep_url?: string | null
        }
        Update: {
          cf_live_input_id?: string | null
          ended_at?: string | null
          hls_url?: string | null
          id?: string
          match_id?: string
          minutes_delivered?: number
          peak_viewers?: number
          started_at?: string | null
          status?: string
          whep_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "live_sessions_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      match_lineups: {
        Row: {
          guest_name: string | null
          id: string
          is_captain: boolean
          match_id: string
          match_team_id: string
          minute_in: number
          minute_out: number | null
          profile_id: string | null
          role: string
          shirt_number: number | null
        }
        ComputedFields: never
        Insert: {
          guest_name?: string | null
          id?: string
          is_captain?: boolean
          match_id: string
          match_team_id: string
          minute_in?: number
          minute_out?: number | null
          profile_id?: string | null
          role?: string
          shirt_number?: number | null
        }
        Update: {
          guest_name?: string | null
          id?: string
          is_captain?: boolean
          match_id?: string
          match_team_id?: string
          minute_in?: number
          minute_out?: number | null
          profile_id?: string | null
          role?: string
          shirt_number?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "match_lineups_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_lineups_match_team_id_fkey"
            columns: ["match_team_id"]
            isOneToOne: false
            referencedRelation: "match_teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_lineups_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_lineups_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      match_score_confirmations: {
        Row: {
          created_at: string
          id: string
          match_id: string
          profile_id: string
          score_a: number
          score_b: number
          side: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          match_id: string
          profile_id: string
          score_a: number
          score_b: number
          side: string
        }
        Update: {
          created_at?: string
          id?: string
          match_id?: string
          profile_id?: string
          score_a?: number
          score_b?: number
          side?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_score_confirmations_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_score_confirmations_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_score_confirmations_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      match_staff: {
        Row: {
          created_at: string
          match_id: string
          profile_id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          match_id: string
          profile_id: string
          role: string
        }
        Update: {
          created_at?: string
          match_id?: string
          profile_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_staff_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_staff_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_staff_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      match_stats: {
        Row: {
          computed_at: string
          confidence: number | null
          formation_a: string | null
          formation_b: string | null
          intensity_uri: string | null
          match_id: string
          pass_acc_a: number | null
          pass_acc_b: number | null
          pass_network_uri: string | null
          passes_a: number | null
          passes_b: number | null
          possession_a: number | null
          possession_b: number | null
          shotmap_uri: string | null
          shots_a: number | null
          shots_b: number | null
          xg_a: number | null
          xg_b: number | null
        }
        ComputedFields: never
        Insert: {
          computed_at?: string
          confidence?: number | null
          formation_a?: string | null
          formation_b?: string | null
          intensity_uri?: string | null
          match_id: string
          pass_acc_a?: number | null
          pass_acc_b?: number | null
          pass_network_uri?: string | null
          passes_a?: number | null
          passes_b?: number | null
          possession_a?: number | null
          possession_b?: number | null
          shotmap_uri?: string | null
          shots_a?: number | null
          shots_b?: number | null
          xg_a?: number | null
          xg_b?: number | null
        }
        Update: {
          computed_at?: string
          confidence?: number | null
          formation_a?: string | null
          formation_b?: string | null
          intensity_uri?: string | null
          match_id?: string
          pass_acc_a?: number | null
          pass_acc_b?: number | null
          pass_network_uri?: string | null
          passes_a?: number | null
          passes_b?: number | null
          possession_a?: number | null
          possession_b?: number | null
          shotmap_uri?: string | null
          shots_a?: number | null
          shots_b?: number | null
          xg_a?: number | null
          xg_b?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "match_stats_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: true
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      match_teams: {
        Row: {
          color: string | null
          external_opponent_id: string | null
          id: string
          label: string
          match_id: string
          score: number
          side: string
          team_id: string | null
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          external_opponent_id?: string | null
          id?: string
          label: string
          match_id: string
          score?: number
          side: string
          team_id?: string | null
        }
        Update: {
          color?: string | null
          external_opponent_id?: string | null
          id?: string
          label?: string
          match_id?: string
          score?: number
          side?: string
          team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "match_teams_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_teams_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      matches: {
        Row: {
          camera_spot_id: string | null
          competition_id: string | null
          confidence: number | null
          created_at: string
          deleted_at: string | null
          format: Database["public"]["Enums"]["match_format_t"]
          half_minutes: number
          halves: number
          id: string
          join_code: string | null
          kickoff_at: string | null
          owner_id: string | null
          owner_org_id: string | null
          pipeline_profile: string
          pitch_profile_id: string | null
          score_a: number
          score_b: number
          score_set_by: string | null
          score_source: Database["public"]["Enums"]["src_quality_t"]
          sport: Database["public"]["Enums"]["sport_t"]
          status: string
          venue_id: string | null
          venue_pitch_id: string | null
          visibility: Database["public"]["Enums"]["visibility_t"]
        }
        ComputedFields: never
        Insert: {
          camera_spot_id?: string | null
          competition_id?: string | null
          confidence?: number | null
          created_at?: string
          deleted_at?: string | null
          format?: Database["public"]["Enums"]["match_format_t"]
          half_minutes?: number
          halves?: number
          id?: string
          join_code?: string | null
          kickoff_at?: string | null
          owner_id?: string | null
          owner_org_id?: string | null
          pipeline_profile?: string
          pitch_profile_id?: string | null
          score_a?: number
          score_b?: number
          score_set_by?: string | null
          score_source?: Database["public"]["Enums"]["src_quality_t"]
          sport?: Database["public"]["Enums"]["sport_t"]
          status?: string
          venue_id?: string | null
          venue_pitch_id?: string | null
          visibility?: Database["public"]["Enums"]["visibility_t"]
        }
        Update: {
          camera_spot_id?: string | null
          competition_id?: string | null
          confidence?: number | null
          created_at?: string
          deleted_at?: string | null
          format?: Database["public"]["Enums"]["match_format_t"]
          half_minutes?: number
          halves?: number
          id?: string
          join_code?: string | null
          kickoff_at?: string | null
          owner_id?: string | null
          owner_org_id?: string | null
          pipeline_profile?: string
          pitch_profile_id?: string | null
          score_a?: number
          score_b?: number
          score_set_by?: string | null
          score_source?: Database["public"]["Enums"]["src_quality_t"]
          sport?: Database["public"]["Enums"]["sport_t"]
          status?: string
          venue_id?: string | null
          venue_pitch_id?: string | null
          visibility?: Database["public"]["Enums"]["visibility_t"]
        }
        Relationships: [
          {
            foreignKeyName: "matches_camera_spot_id_fkey"
            columns: ["camera_spot_id"]
            isOneToOne: false
            referencedRelation: "venue_camera_spots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_owner_org_id_fkey"
            columns: ["owner_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_pitch_profile_id_fkey"
            columns: ["pitch_profile_id"]
            isOneToOne: false
            referencedRelation: "pitch_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_score_set_by_fkey"
            columns: ["score_set_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_score_set_by_fkey"
            columns: ["score_set_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_venue_pitch_id_fkey"
            columns: ["venue_pitch_id"]
            isOneToOne: false
            referencedRelation: "venue_pitches"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          job_id: number | null
          kind: string
          match_id: string | null
          profile_id: string
          read_at: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          job_id?: number | null
          kind?: string
          match_id?: string | null
          profile_id: string
          read_at?: string | null
          title: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          job_id?: number | null
          kind?: string
          match_id?: string | null
          profile_id?: string
          read_at?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      org_members: {
        Row: {
          created_at: string
          org_id: string
          profile_id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          org_id: string
          profile_id: string
          role?: string
        }
        Update: {
          created_at?: string
          org_id?: string
          profile_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_members_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_members_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "org_members_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          city: string | null
          country: string | null
          created_at: string
          deleted_at: string | null
          id: string
          kind: Database["public"]["Enums"]["org_kind_t"]
          logo_url: string | null
          name: string
          owner_id: string | null
          slug: string
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          country?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["org_kind_t"]
          logo_url?: string | null
          name: string
          owner_id?: string | null
          slug: string
        }
        Update: {
          city?: string | null
          country?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["org_kind_t"]
          logo_url?: string | null
          name?: string
          owner_id?: string | null
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      pitch_calibrations: {
        Row: {
          created_at: string
          created_by: string | null
          far_line: Json | null
          match_side: string
          polygon: Json | null
          proposed_by: string
          recording_id: string
          reference_ms: number
          side_lines: Json | null
          snap: boolean
          strategy: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          far_line?: Json | null
          match_side?: string
          polygon?: Json | null
          proposed_by?: string
          recording_id: string
          reference_ms: number
          side_lines?: Json | null
          snap?: boolean
          strategy?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          far_line?: Json | null
          match_side?: string
          polygon?: Json | null
          proposed_by?: string
          recording_id?: string
          reference_ms?: number
          side_lines?: Json | null
          snap?: boolean
          strategy?: string
        }
        Relationships: [
          {
            foreignKeyName: "pitch_calibrations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pitch_calibrations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pitch_calibrations_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: true
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      pitch_profiles: {
        Row: {
          created_at: string
          created_by: string | null
          goal_h_m: number
          goal_w_m: number
          id: string
          is_estimated: boolean
          label: string | null
          length_m: number
          marking: Database["public"]["Enums"]["pitch_marking_t"]
          surface: string
          width_m: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          goal_h_m?: number
          goal_w_m?: number
          id?: string
          is_estimated?: boolean
          label?: string | null
          length_m?: number
          marking?: Database["public"]["Enums"]["pitch_marking_t"]
          surface?: string
          width_m?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          goal_h_m?: number
          goal_w_m?: number
          id?: string
          is_estimated?: boolean
          label?: string | null
          length_m?: number
          marking?: Database["public"]["Enums"]["pitch_marking_t"]
          surface?: string
          width_m?: number
        }
        Relationships: [
          {
            foreignKeyName: "pitch_profiles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pitch_profiles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_roles: {
        Row: {
          created_at: string
          profile_id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          profile_id: string
          role: string
        }
        Update: {
          created_at?: string
          profile_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_roles_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_roles_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      player_identities: {
        Row: {
          confidence: number | null
          id: string
          lineup_id: string | null
          match_id: string
          method: Database["public"]["Enums"]["src_quality_t"]
          shirt_number: number | null
          side: string | null
          track_id: number
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          id?: string
          lineup_id?: string | null
          match_id: string
          method?: Database["public"]["Enums"]["src_quality_t"]
          shirt_number?: number | null
          side?: string | null
          track_id: number
        }
        Update: {
          confidence?: number | null
          id?: string
          lineup_id?: string | null
          match_id?: string
          method?: Database["public"]["Enums"]["src_quality_t"]
          shirt_number?: number | null
          side?: string | null
          track_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "player_identities_lineup_id_fkey"
            columns: ["lineup_id"]
            isOneToOne: false
            referencedRelation: "match_lineups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_identities_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      player_match_stats: {
        Row: {
          assists: number | null
          avg_x_m: number | null
          avg_y_m: number | null
          confidence: number | null
          distance_m: number | null
          duels: number | null
          duels_won: number | null
          fouls: number | null
          goals: number | null
          heatmap_uri: string | null
          interceptions: number | null
          key_passes: number | null
          lineup_id: string
          match_id: string
          minutes: number | null
          passes: number | null
          passes_ok: number | null
          possession_s: number | null
          rating: number | null
          shots: number | null
          shots_on: number | null
          sprints: number | null
          tackles: number | null
          top_speed_kmh: number | null
          touches: number | null
        }
        ComputedFields: never
        Insert: {
          assists?: number | null
          avg_x_m?: number | null
          avg_y_m?: number | null
          confidence?: number | null
          distance_m?: number | null
          duels?: number | null
          duels_won?: number | null
          fouls?: number | null
          goals?: number | null
          heatmap_uri?: string | null
          interceptions?: number | null
          key_passes?: number | null
          lineup_id: string
          match_id: string
          minutes?: number | null
          passes?: number | null
          passes_ok?: number | null
          possession_s?: number | null
          rating?: number | null
          shots?: number | null
          shots_on?: number | null
          sprints?: number | null
          tackles?: number | null
          top_speed_kmh?: number | null
          touches?: number | null
        }
        Update: {
          assists?: number | null
          avg_x_m?: number | null
          avg_y_m?: number | null
          confidence?: number | null
          distance_m?: number | null
          duels?: number | null
          duels_won?: number | null
          fouls?: number | null
          goals?: number | null
          heatmap_uri?: string | null
          interceptions?: number | null
          key_passes?: number | null
          lineup_id?: string
          match_id?: string
          minutes?: number | null
          passes?: number | null
          passes_ok?: number | null
          possession_s?: number | null
          rating?: number | null
          shots?: number | null
          shots_on?: number | null
          sprints?: number | null
          tackles?: number | null
          top_speed_kmh?: number | null
          touches?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "player_match_stats_lineup_id_fkey"
            columns: ["lineup_id"]
            isOneToOne: false
            referencedRelation: "match_lineups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_match_stats_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      possession_segments: {
        Row: {
          confidence: number | null
          end_ms: number
          id: number
          lineup_id: string | null
          match_id: string
          side: string | null
          start_ms: number
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          end_ms: number
          id?: number
          lineup_id?: string | null
          match_id: string
          side?: string | null
          start_ms: number
        }
        Update: {
          confidence?: number | null
          end_ms?: number
          id?: number
          lineup_id?: string | null
          match_id?: string
          side?: string | null
          start_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "possession_segments_lineup_id_fkey"
            columns: ["lineup_id"]
            isOneToOne: false
            referencedRelation: "match_lineups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "possession_segments_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_guardians: {
        Row: {
          created_at: string
          guardian_id: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          guardian_id: string
          profile_id: string
        }
        Update: {
          created_at?: string
          guardian_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_guardians_guardian_id_fkey"
            columns: ["guardian_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_guardians_guardian_id_fkey"
            columns: ["guardian_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_guardians_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_guardians_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          birth_year: number | null
          country: string | null
          created_at: string
          display_name: string
          handle: string | null
          id: string
          phone: string | null
          position: string | null
          preferred_foot: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          birth_year?: number | null
          country?: string | null
          created_at?: string
          display_name: string
          handle?: string | null
          id: string
          phone?: string | null
          position?: string | null
          preferred_foot?: string | null
        }
        Update: {
          avatar_url?: string | null
          birth_year?: number | null
          country?: string | null
          created_at?: string
          display_name?: string
          handle?: string | null
          id?: string
          phone?: string | null
          position?: string | null
          preferred_foot?: string | null
        }
        Relationships: []
      }
      provider_keys: {
        Row: {
          created_at: string
          id: string
          is_default: boolean
          key_encrypted: string
          label: string | null
          owner_id: string | null
          owner_org_id: string | null
          provider: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_default?: boolean
          key_encrypted: string
          label?: string | null
          owner_id?: string | null
          owner_org_id?: string | null
          provider: string
        }
        Update: {
          created_at?: string
          id?: string
          is_default?: boolean
          key_encrypted?: string
          label?: string | null
          owner_id?: string | null
          owner_org_id?: string | null
          provider?: string
        }
        Relationships: [
          {
            foreignKeyName: "provider_keys_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_keys_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "provider_keys_owner_org_id_fkey"
            columns: ["owner_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      recording_calibrations: {
        Row: {
          created_by: string | null
          landmarks: NonNullable<Json>
          method: string
          quality: NonNullable<Json>
          recording_id: string
          reference_ms: number
        }
        ComputedFields: never
        Insert: {
          created_by?: string | null
          landmarks?: NonNullable<Json>
          method: string
          quality?: NonNullable<Json>
          recording_id: string
          reference_ms?: number
        }
        Update: {
          created_by?: string | null
          landmarks?: NonNullable<Json>
          method?: string
          quality?: NonNullable<Json>
          recording_id?: string
          reference_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "recording_calibrations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recording_calibrations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recording_calibrations_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: true
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      recording_segments: {
        Row: {
          bytes: number | null
          checksum: string | null
          duration_ms: number | null
          id: string
          idx: number
          recording_id: string
          started_at: string | null
          uploaded: boolean
          uri: string | null
        }
        ComputedFields: never
        Insert: {
          bytes?: number | null
          checksum?: string | null
          duration_ms?: number | null
          id?: string
          idx: number
          recording_id: string
          started_at?: string | null
          uploaded?: boolean
          uri?: string | null
        }
        Update: {
          bytes?: number | null
          checksum?: string | null
          duration_ms?: number | null
          id?: string
          idx?: number
          recording_id?: string
          started_at?: string | null
          uploaded?: boolean
          uri?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recording_segments_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      recordings: {
        Row: {
          bytes: number | null
          capture_profile: string | null
          created_at: string
          device_label: string | null
          duration_ms: number | null
          fps: number | null
          height: number | null
          hls_uri: string | null
          id: string
          master_uri: string | null
          match_id: string
          offset_ms: number
          position: Database["public"]["Enums"]["rec_position_t"]
          proxy_uri: string | null
          raw_uri: string | null
          source: Database["public"]["Enums"]["rec_source_t"]
          started_at: string | null
          status: string
          width: number | null
        }
        ComputedFields: never
        Insert: {
          bytes?: number | null
          capture_profile?: string | null
          created_at?: string
          device_label?: string | null
          duration_ms?: number | null
          fps?: number | null
          height?: number | null
          hls_uri?: string | null
          id?: string
          master_uri?: string | null
          match_id: string
          offset_ms?: number
          position?: Database["public"]["Enums"]["rec_position_t"]
          proxy_uri?: string | null
          raw_uri?: string | null
          source?: Database["public"]["Enums"]["rec_source_t"]
          started_at?: string | null
          status?: string
          width?: number | null
        }
        Update: {
          bytes?: number | null
          capture_profile?: string | null
          created_at?: string
          device_label?: string | null
          duration_ms?: number | null
          fps?: number | null
          height?: number | null
          hls_uri?: string | null
          id?: string
          master_uri?: string | null
          match_id?: string
          offset_ms?: number
          position?: Database["public"]["Enums"]["rec_position_t"]
          proxy_uri?: string | null
          raw_uri?: string | null
          source?: Database["public"]["Enums"]["rec_source_t"]
          started_at?: string | null
          status?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "recordings_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      role_assignments: {
        Row: {
          assigned_by: string | null
          created_at: string
          id: string
          profile_id: string
          role_slug: string
          scope: string
          scope_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          created_at?: string
          id?: string
          profile_id: string
          role_slug: string
          scope: string
          scope_id?: string | null
        }
        Update: {
          assigned_by?: string | null
          created_at?: string
          id?: string
          profile_id?: string
          role_slug?: string
          scope?: string
          scope_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "role_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_assignments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_assignments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_assignments_role_slug_fkey"
            columns: ["role_slug"]
            isOneToOne: false
            referencedRelation: "custom_roles"
            referencedColumns: ["slug"]
          },
        ]
      }
      runpod_dispatch: {
        Row: {
          job_id: number
          recording_id: string
          remote_id: string | null
          requested_at: string
          requested_by: string | null
        }
        ComputedFields: never
        Insert: {
          job_id: number
          recording_id: string
          remote_id?: string | null
          requested_at?: string
          requested_by?: string | null
        }
        Update: {
          job_id?: number
          recording_id?: string
          remote_id?: string | null
          requested_at?: string
          requested_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "runpod_dispatch_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "runpod_dispatch_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: true
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "runpod_dispatch_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "runpod_dispatch_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          id: string
          owner_id: string | null
          owner_org_id: string | null
          plan: string
          provider: string | null
          provider_ref: string | null
          renews_at: string | null
          seats: number
          status: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          owner_id?: string | null
          owner_org_id?: string | null
          plan?: string
          provider?: string | null
          provider_ref?: string | null
          renews_at?: string | null
          seats?: number
          status?: string
        }
        Update: {
          id?: string
          owner_id?: string | null
          owner_org_id?: string | null
          plan?: string
          provider?: string | null
          provider_ref?: string | null
          renews_at?: string | null
          seats?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_owner_org_id_fkey"
            columns: ["owner_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      team_members: {
        Row: {
          position: string | null
          profile_id: string
          roles: string[]
          shirt_number: number | null
          status: string
          team_id: string
        }
        ComputedFields: never
        Insert: {
          position?: string | null
          profile_id: string
          roles?: string[]
          shirt_number?: number | null
          status?: string
          team_id: string
        }
        Update: {
          position?: string | null
          profile_id?: string
          roles?: string[]
          shirt_number?: number | null
          status?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_members_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_members_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          colors: NonNullable<Json>
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          kind: Database["public"]["Enums"]["team_kind_t"]
          logo_url: string | null
          name: string
          org_id: string | null
          visibility: string
        }
        ComputedFields: never
        Insert: {
          colors?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["team_kind_t"]
          logo_url?: string | null
          name: string
          org_id?: string | null
          visibility?: string
        }
        Update: {
          colors?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["team_kind_t"]
          logo_url?: string | null
          name?: string
          org_id?: string | null
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teams_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teams_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      tracking_artifacts: {
        Row: {
          bytes: number | null
          created_at: string
          id: string
          kind: string
          match_id: string
          recording_id: string | null
          rows: number | null
          uri: string
        }
        ComputedFields: never
        Insert: {
          bytes?: number | null
          created_at?: string
          id?: string
          kind: string
          match_id: string
          recording_id?: string | null
          rows?: number | null
          uri: string
        }
        Update: {
          bytes?: number | null
          created_at?: string
          id?: string
          kind?: string
          match_id?: string
          recording_id?: string | null
          rows?: number | null
          uri?: string
        }
        Relationships: [
          {
            foreignKeyName: "tracking_artifacts_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tracking_artifacts_recording_id_fkey"
            columns: ["recording_id"]
            isOneToOne: false
            referencedRelation: "recordings"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_camera_spots: {
        Row: {
          field_id: string
          height_m: number
          id: string
          name: string
          x_m: number
          y_m: number
        }
        ComputedFields: never
        Insert: {
          field_id: string
          height_m?: number
          id?: string
          name: string
          x_m: number
          y_m: number
        }
        Update: {
          field_id?: string
          height_m?: number
          id?: string
          name?: string
          x_m?: number
          y_m?: number
        }
        Relationships: [
          {
            foreignKeyName: "venue_camera_spots_field_id_fkey"
            columns: ["field_id"]
            isOneToOne: false
            referencedRelation: "venue_fields"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_fields: {
        Row: {
          custom_lines: Json | null
          id: string
          is_estimated: boolean
          length_m: number
          marking_template: string
          venue_id: string
          width_m: number
        }
        ComputedFields: never
        Insert: {
          custom_lines?: Json | null
          id?: string
          is_estimated?: boolean
          length_m: number
          marking_template: string
          venue_id: string
          width_m: number
        }
        Update: {
          custom_lines?: Json | null
          id?: string
          is_estimated?: boolean
          length_m?: number
          marking_template?: string
          venue_id?: string
          width_m?: number
        }
        Relationships: [
          {
            foreignKeyName: "venue_fields_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_pitches: {
        Row: {
          custom_lines: Json | null
          field_id: string
          goals: NonNullable<Json>
          id: string
          name: string
          polygon_m: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          custom_lines?: Json | null
          field_id: string
          goals?: NonNullable<Json>
          id?: string
          name: string
          polygon_m: NonNullable<Json>
        }
        Update: {
          custom_lines?: Json | null
          field_id?: string
          goals?: NonNullable<Json>
          id?: string
          name?: string
          polygon_m?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "venue_pitches_field_id_fkey"
            columns: ["field_id"]
            isOneToOne: false
            referencedRelation: "venue_fields"
            referencedColumns: ["id"]
          },
        ]
      }
      venues: {
        Row: {
          city: string | null
          created_at: string
          created_by: string | null
          default_pitch_profile: string | null
          id: string
          lat: number | null
          lon: number | null
          name: string
          verified: boolean
        }
        ComputedFields: never
        Insert: {
          city?: string | null
          created_at?: string
          created_by?: string | null
          default_pitch_profile?: string | null
          id?: string
          lat?: number | null
          lon?: number | null
          name: string
          verified?: boolean
        }
        Update: {
          city?: string | null
          created_at?: string
          created_by?: string | null
          default_pitch_profile?: string | null
          id?: string
          lat?: number | null
          lon?: number | null
          name?: string
          verified?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "venues_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venues_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venues_default_pitch_profile_fkey"
            columns: ["default_pitch_profile"]
            isOneToOne: false
            referencedRelation: "pitch_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      my_provider_keys: {
        Row: {
          created_at: string | null
          id: string | null
          is_default: boolean | null
          label: string | null
          provider: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string | null
          is_default?: boolean | null
          label?: string | null
          provider?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string | null
          is_default?: boolean | null
          label?: string | null
          provider?: string | null
        }
        Relationships: []
      }
      profiles_public: {
        Row: {
          avatar_url: string | null
          display_name: string | null
          handle: string | null
          id: string | null
          position: string | null
          preferred_foot: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          display_name?: string | null
          handle?: string | null
          id?: string | null
          position?: string | null
          preferred_foot?: string | null
        }
        Update: {
          avatar_url?: string | null
          display_name?: string | null
          handle?: string | null
          id?: string | null
          position?: string | null
          preferred_foot?: string | null
        }
        Relationships: []
      }
      standings: {
        Row: {
          competition_id: string | null
          drawn: number | null
          goal_diff: number | null
          goals_against: number | null
          goals_for: number | null
          lost: number | null
          played: number | null
          points: number | null
          team_id: string | null
          team_label: string | null
          won: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "match_teams_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_competition_id_fkey"
            columns: ["competition_id"]
            isOneToOne: false
            referencedRelation: "competitions"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      accept_invitation: { Args: { p_token: string }; Returns: Json }
      add_manual_event: {
        Args: {
          p_half?: number
          p_lineup?: string
          p_match: string
          p_side?: string
          p_t_ms: number
          p_type: Database["public"]["Enums"]["event_t"]
        }
        Returns: number
      }
      admin_assign_role: {
        Args: {
          p_profile_id: string
          p_role: string
          p_scope: string
          p_scope_id: string
        }
        Returns: undefined
      }
      admin_mode_active: { Args: Record<PropertyKey, never>; Returns: boolean }
      admin_revoke_role: {
        Args: {
          p_profile_id: string
          p_role: string
          p_scope: string
          p_scope_id: string
        }
        Returns: undefined
      }
      can_edit_venue: { Args: { v: string }; Returns: boolean }
      can_read_competition: { Args: { p_comp: string }; Returns: boolean }
      can_read_match: { Args: { p_match: string }; Returns: boolean }
      can_write_match: { Args: { p_match: string }; Returns: boolean }
      claim_next_job: {
        Args: {
          p_lease_seconds?: number
          p_provider?: string
          p_types?: Database["public"]["Enums"]["job_type_t"][]
        }
        Returns: {
          attempts: number
          cost_cents: number
          error: string | null
          finished_at: string | null
          gpu_seconds: number
          id: number
          locked_until: string | null
          match_id: string | null
          max_attempts: number
          payload: NonNullable<Json>
          priority: number
          provider: string | null
          queued_at: string
          recording_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["job_status_t"]
          type: Database["public"]["Enums"]["job_type_t"]
        }
        SetofOptions: {
          from: "*"
          to: "jobs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      complete_job: {
        Args: {
          p_cost_cents?: number
          p_gpu_seconds?: number
          p_job_id: number
        }
        Returns: undefined
      }
      create_invitation: {
        Args: {
          p_invited_email?: string
          p_max_uses?: number
          p_role: string
          p_scope_id: string
          p_scope_type: string
          p_ttl_hours?: number
        }
        Returns: {
          id: string
          token: string
        }[]
      }
      create_space: {
        Args: {
          p_city?: string
          p_format?: string
          p_kind: string
          p_name: string
          p_org_id?: string
          p_subkind?: string
        }
        Returns: string
      }
      credits_balance: {
        Args: { p_org?: string; p_owner?: string }
        Returns: number
      }
      debit_credits: {
        Args: {
          p_match: string
          p_minutes: number
          p_org: string
          p_owner: string
        }
        Returns: boolean
      }
      delete_my_match: { Args: { p_match_id: string }; Returns: undefined }
      disable_admin_mode: { Args: Record<PropertyKey, never>; Returns: boolean }
      enable_admin_mode: { Args: { p_kind?: string }; Returns: string }
      enqueue_job: {
        Args: {
          p_match_id: string
          p_payload?: Json
          p_priority?: number
          p_recording_id?: string
          p_type: Database["public"]["Enums"]["job_type_t"]
        }
        Returns: number
      }
      expire_stale_jobs: { Args: Record<PropertyKey, never>; Returns: number }
      fail_job: {
        Args: {
          p_cost_cents?: number
          p_error: string
          p_gpu_seconds?: number
          p_job_id: number
        }
        Returns: undefined
      }
      has_role: {
        Args: { p_roles: string[]; p_scope_id: string; p_scope_type: string }
        Returns: boolean
      }
      is_minor: { Args: { p_birth_year: number }; Returns: boolean }
      is_my_lineup: { Args: { p_lineup: string }; Returns: boolean }
      is_org_admin: { Args: { p_org: string }; Returns: boolean }
      is_org_member: { Args: { p_org: string }; Returns: boolean }
      is_super_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_team_member: { Args: { p_team: string }; Returns: boolean }
      is_valid_pitch_line: { Args: { p: Json }; Returns: boolean }
      is_valid_pitch_polygon: { Args: { p: Json }; Returns: boolean }
      is_valid_pitch_side_lines: { Args: { p: Json }; Returns: boolean }
      map_point_valid: { Args: { p: Json }; Returns: boolean }
      mark_notifications_read: {
        Args: { p_ids?: string[] }
        Returns: undefined
      }
      match_by_code: {
        Args: { p_code: string }
        Returns: {
          camera_spot_id: string | null
          competition_id: string | null
          confidence: number | null
          created_at: string
          deleted_at: string | null
          format: Database["public"]["Enums"]["match_format_t"]
          half_minutes: number
          halves: number
          id: string
          join_code: string | null
          kickoff_at: string | null
          owner_id: string | null
          owner_org_id: string | null
          pipeline_profile: string
          pitch_profile_id: string | null
          score_a: number
          score_b: number
          score_set_by: string | null
          score_source: Database["public"]["Enums"]["src_quality_t"]
          sport: Database["public"]["Enums"]["sport_t"]
          status: string
          venue_id: string | null
          venue_pitch_id: string | null
          visibility: Database["public"]["Enums"]["visibility_t"]
        }[]
        SetofOptions: {
          from: "*"
          to: "matches"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      moderate_unpublish_competition: {
        Args: { p_comp: string }
        Returns: boolean
      }
      moderate_unpublish_match: { Args: { p_match: string }; Returns: boolean }
      my_role_level: {
        Args: { p_scope_id: string; p_scope_type: string }
        Returns: number
      }
      propose_score: {
        Args: { p_match: string; p_score_a: number; p_score_b: number }
        Returns: string
      }
      queue_runpod_analysis: {
        Args: { p_recording_id: string }
        Returns: number
      }
      renew_job_lease: {
        Args: { p_job_id: number; p_lease_seconds?: number }
        Returns: undefined
      }
      retry_analysis: { Args: { p_recording_id: string }; Returns: number }
      revoke_invitation: { Args: { p_invitation: string }; Returns: boolean }
      role_level: {
        Args: { p_role: string; p_scope_type: string }
        Returns: number
      }
      safe_uuid: { Args: { p_text: string }; Returns: string }
      save_venue_map: {
        Args: {
          field: Json
          pitches: Json
          spots: Json
          v_id: string
          v_lat: number
          v_lon: number
          v_name: string
        }
        Returns: string
      }
      set_team_overrides: {
        Args: { p_overrides: Json; p_recording_id: string }
        Returns: number
      }
      soft_delete_competition: { Args: { p_comp: string }; Returns: boolean }
      soft_delete_match: { Args: { p_match: string }; Returns: string }
      soft_delete_organization: { Args: { p_org: string }; Returns: boolean }
      soft_delete_team: { Args: { p_team: string }; Returns: boolean }
      support_mode_active: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      undo_last_manual_event: { Args: { p_match: string }; Returns: boolean }
      validate_score: {
        Args: { p_match: string; p_score_a: number; p_score_b: number }
        Returns: boolean
      }
    }
    Enums: {
      consent_kind_t:
        | "image_rights"
        | "minor_guardian"
        | "appearance_embedding"
        | "marketing"
      event_t:
        | "goal"
        | "shot"
        | "shot_on_target"
        | "save"
        | "pass"
        | "pass_failed"
        | "cross"
        | "header"
        | "drive"
        | "tackle"
        | "interception"
        | "block"
        | "foul"
        | "card_yellow"
        | "card_red"
        | "throw_in"
        | "corner"
        | "offside_hint"
        | "free_kick"
        | "penalty"
        | "out"
        | "kickoff"
        | "half_start"
        | "half_end"
        | "sub"
      job_status_t: "queued" | "running" | "done" | "failed" | "cancelled"
      job_type_t:
        | "ingest"
        | "calibrate"
        | "detect"
        | "track"
        | "identify"
        | "events"
        | "stats"
        | "render"
        | "live"
        | "export"
        | "purge"
      match_format_t:
        | "11v11"
        | "10v10"
        | "9v9"
        | "8v8"
        | "7v7"
        | "6v6"
        | "5v5"
        | "4v4"
        | "3v3"
        | "2v2"
        | "1v1"
        | "other"
      org_kind_t:
        | "club"
        | "organization"
        | "school"
        | "academy"
        | "federation"
        | "other"
      pitch_marking_t: "full" | "half" | "small" | "none"
      rec_position_t:
        | "sideline_center"
        | "sideline_offset"
        | "behind_goal"
        | "corner"
        | "elevated"
        | "handheld"
        | "unknown"
      rec_source_t:
        | "phone_app"
        | "phone_upload"
        | "action_cam"
        | "panoramic"
        | "veo"
        | "drone"
        | "rtmp"
        | "screen_capture"
      sport_t:
        | "football"
        | "futsal"
        | "basket"
        | "handball"
        | "rugby"
        | "efootball"
        | "other"
      src_quality_t: "auto" | "assisted" | "validated" | "manual"
      team_kind_t: "fixed" | "adhoc"
      visibility_t: "private" | "team" | "org" | "link" | "public"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      consent_kind_t: [
        "image_rights",
        "minor_guardian",
        "appearance_embedding",
        "marketing",
      ],
      event_t: [
        "goal",
        "shot",
        "shot_on_target",
        "save",
        "pass",
        "pass_failed",
        "cross",
        "header",
        "drive",
        "tackle",
        "interception",
        "block",
        "foul",
        "card_yellow",
        "card_red",
        "throw_in",
        "corner",
        "offside_hint",
        "free_kick",
        "penalty",
        "out",
        "kickoff",
        "half_start",
        "half_end",
        "sub",
      ],
      job_status_t: ["queued", "running", "done", "failed", "cancelled"],
      job_type_t: [
        "ingest",
        "calibrate",
        "detect",
        "track",
        "identify",
        "events",
        "stats",
        "render",
        "live",
        "export",
        "purge",
      ],
      match_format_t: [
        "11v11",
        "10v10",
        "9v9",
        "8v8",
        "7v7",
        "6v6",
        "5v5",
        "4v4",
        "3v3",
        "2v2",
        "1v1",
        "other",
      ],
      org_kind_t: [
        "club",
        "organization",
        "school",
        "academy",
        "federation",
        "other",
      ],
      pitch_marking_t: ["full", "half", "small", "none"],
      rec_position_t: [
        "sideline_center",
        "sideline_offset",
        "behind_goal",
        "corner",
        "elevated",
        "handheld",
        "unknown",
      ],
      rec_source_t: [
        "phone_app",
        "phone_upload",
        "action_cam",
        "panoramic",
        "veo",
        "drone",
        "rtmp",
        "screen_capture",
      ],
      sport_t: [
        "football",
        "futsal",
        "basket",
        "handball",
        "rugby",
        "efootball",
        "other",
      ],
      src_quality_t: ["auto", "assisted", "validated", "manual"],
      team_kind_t: ["fixed", "adhoc"],
      visibility_t: ["private", "team", "org", "link", "public"],
    },
  },
} as const
