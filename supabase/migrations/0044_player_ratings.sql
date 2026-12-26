-- 0044_player_ratings.sql
-- Système de notation fiable des joueurs (/10) pondéré par poste + barème configurable
-- et surcharge manuelle traçable par le Super Admin.

CREATE TABLE IF NOT EXISTS public.rating_config (
  id text PRIMARY KEY DEFAULT 'default',
  base_score numeric(4,2) NOT NULL DEFAULT 6.00 CHECK (base_score BETWEEN 4.00 AND 8.00),
  min_score numeric(4,2) NOT NULL DEFAULT 1.00 CHECK (min_score BETWEEN 0.00 AND 5.00),
  max_score numeric(4,2) NOT NULL DEFAULT 10.00 CHECK (max_score BETWEEN 5.00 AND 10.00),
  weights jsonb NOT NULL DEFAULT '{
    "goal": 1.00,
    "assist": 0.70,
    "shot_on": 0.20,
    "key_pass": 0.25,
    "pass_accuracy_bonus": 0.70,
    "duels_bonus": 0.50,
    "tackle_interception": 0.20,
    "distance_bonus": 0.40,
    "foul_penalty": -0.15,
    "min_minutes_full": 20
  }'::jsonb,
  position_multipliers jsonb NOT NULL DEFAULT '{
    "GK":  {"goal": 1.40, "assist": 1.10, "tackle": 1.30, "duel": 1.20, "pass": 1.00},
    "DEF": {"goal": 1.25, "assist": 1.10, "tackle": 1.35, "duel": 1.25, "pass": 1.05},
    "MID": {"goal": 1.05, "assist": 1.15, "tackle": 1.10, "duel": 1.05, "pass": 1.30},
    "ATT": {"goal": 1.20, "assist": 1.10, "tackle": 0.85, "duel": 1.00, "pass": 0.95}
  }'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

INSERT INTO public.rating_config (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.rating_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rating_config_read_auth ON public.rating_config;
CREATE POLICY rating_config_read_auth ON public.rating_config
  FOR SELECT TO authenticated
  USING (true);

ALTER TABLE public.player_match_stats
  ADD COLUMN IF NOT EXISTS auto_rating numeric(4,2) CHECK (auto_rating IS NULL OR (auto_rating >= 0 AND auto_rating <= 10)),
  ADD COLUMN IF NOT EXISTS admin_rating numeric(4,2) CHECK (admin_rating IS NULL OR (admin_rating >= 0 AND admin_rating <= 10)),
  ADD COLUMN IF NOT EXISTS rating_source text NOT NULL DEFAULT 'auto' CHECK (rating_source IN ('auto','assisted','validated','manual')),
  ADD COLUMN IF NOT EXISTS rating_note text,
  ADD COLUMN IF NOT EXISTS rating_updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rating_updated_at timestamptz;

CREATE OR REPLACE FUNCTION public.admin_update_rating_config(
  p_base_score numeric,
  p_weights jsonb,
  p_position_multipliers jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.rating_config;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.platform_roles WHERE profile_id = v_uid AND role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Réservé au Super Admin.';
  END IF;

  IF p_base_score IS NULL OR p_base_score < 4.0 OR p_base_score > 8.0 THEN
    RAISE EXCEPTION 'Note de base invalide (attendue entre 4,0 et 8,0).';
  END IF;

  UPDATE public.rating_config
  SET base_score = round(p_base_score, 2),
      weights = COALESCE(p_weights, weights),
      position_multipliers = COALESCE(p_position_multipliers, position_multipliers),
      updated_at = now(),
      updated_by = v_uid
  WHERE id = 'default'
  RETURNING * INTO v_row;

  INSERT INTO public.audit_log (actor, action, entity, entity_id, meta)
  VALUES (v_uid, 'rating_config.update', 'rating_config', 'default', jsonb_build_object('base_score', v_row.base_score));

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_player_rating(
  p_match uuid,
  p_lineup uuid,
  p_rating numeric,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean numeric(4,2);
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.platform_roles WHERE profile_id = v_uid AND role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Réservé au Super Admin.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.match_lineups WHERE id = p_lineup AND match_id = p_match
  ) THEN
    RAISE EXCEPTION 'Joueur introuvable dans la composition de ce match.';
  END IF;

  IF p_rating IS NOT NULL THEN
    IF p_rating < 0 OR p_rating > 10 THEN
      RAISE EXCEPTION 'La note doit être comprise entre 0 et 10.';
    END IF;
    v_clean := round(p_rating, 1);

    INSERT INTO public.player_match_stats (
      match_id, lineup_id, rating, admin_rating, rating_source, rating_note,
      rating_updated_by, rating_updated_at, confidence
    )
    VALUES (
      p_match, p_lineup, v_clean, v_clean, 'manual', nullif(trim(COALESCE(p_note, '')), ''),
      v_uid, now(), 1.0
    )
    ON CONFLICT (match_id, lineup_id) DO UPDATE
      SET rating = EXCLUDED.rating,
          admin_rating = EXCLUDED.admin_rating,
          rating_source = 'manual',
          rating_note = EXCLUDED.rating_note,
          rating_updated_by = v_uid,
          rating_updated_at = now();
  ELSE
    UPDATE public.player_match_stats
    SET admin_rating = NULL,
        rating = auto_rating,
        rating_source = 'auto',
        rating_note = NULL,
        rating_updated_by = v_uid,
        rating_updated_at = now()
    WHERE match_id = p_match AND lineup_id = p_lineup;
  END IF;

  INSERT INTO public.audit_log (actor, action, entity, entity_id, meta)
  VALUES (
    v_uid,
    CASE WHEN p_rating IS NULL THEN 'player_rating.reset' ELSE 'player_rating.override' END,
    'match_lineups',
    p_lineup::text,
    jsonb_build_object('match_id', p_match, 'rating', v_clean, 'note', p_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_match_ratings(p_match uuid)
RETURNS TABLE (
  lineup_id uuid,
  profile_id uuid,
  display_name text,
  side text,
  shirt_number int,
  player_position text,
  minutes numeric,
  goals int,
  assists int,
  passes int,
  passes_ok int,
  shots int,
  shots_on int,
  duels int,
  duels_won int,
  tackles int,
  interceptions int,
  fouls int,
  distance_m numeric,
  confidence numeric,
  auto_rating numeric,
  admin_rating numeric,
  rating numeric,
  rating_source text,
  rating_note text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.platform_roles WHERE profile_id = v_uid AND role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Réservé au Super Admin.';
  END IF;

  RETURN QUERY
  SELECT
    ml.id AS lineup_id,
    ml.profile_id,
    COALESCE(p.display_name, ml.guest_name, 'Joueur') AS display_name,
    mt.side::text AS side,
    ml.shirt_number,
    COALESCE(p.position, ml.role) AS player_position,
    pms.minutes,
    pms.goals,
    pms.assists,
    pms.passes,
    pms.passes_ok,
    pms.shots,
    pms.shots_on,
    pms.duels,
    pms.duels_won,
    pms.tackles,
    pms.interceptions,
    pms.fouls,
    pms.distance_m,
    pms.confidence,
    pms.auto_rating,
    pms.admin_rating,
    pms.rating,
    COALESCE(pms.rating_source, 'auto') AS rating_source,
    pms.rating_note
  FROM public.match_lineups ml
  LEFT JOIN public.match_teams mt ON mt.id = ml.match_team_id
  LEFT JOIN public.profiles p ON p.id = ml.profile_id
  LEFT JOIN public.player_match_stats pms ON pms.lineup_id = ml.id AND pms.match_id = ml.match_id
  WHERE ml.match_id = p_match
  ORDER BY mt.side, ml.shirt_number NULLS LAST, COALESCE(p.display_name, ml.guest_name, 'Joueur');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_rating_config(numeric, jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_player_rating(uuid, uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_match_ratings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_rating_config(numeric, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_player_rating(uuid, uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_match_ratings(uuid) TO authenticated;
