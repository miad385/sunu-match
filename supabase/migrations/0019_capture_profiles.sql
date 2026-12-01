-- C8 v2 : D-25 (toutes les façons de filmer) et D-23 (ligne de fond).
-- Seule migration du cycle. 0018 reste intacte : les données de C7
-- (contours 'polygon') restent lisibles telles quelles.

-- ─── a) recordings.capture_profile : la réponse de l'utilisateur ───
-- « Comment as-tu filmé ? » (facultatif) : trépied/plan large, à la main,
-- terrain fermé, plusieurs caméras/montage, ou « je ne sais pas ».
alter table public.recordings
  add column capture_profile text
  check (capture_profile in ('fixed_wide', 'handheld', 'closed', 'multi_cam', 'unknown'));
comment on column public.recordings.capture_profile is
  'D-25 : façon de filmer déclarée par l''utilisateur (facultatif). '
  'Le worker mesure et propose ; en cas de contradiction nette, la mesure '
  'gagne et c''est affiché (profile_overridden dans summary.json).';

-- ─── b) pitch_calibrations : du contour unique aux stratégies ───
-- La stratégie héritée de C7 est 'polygon' : les lignes existantes restent
-- valides sans réécriture (défaut appliqué par la base).
alter table public.pitch_calibrations
  add column strategy text not null default 'polygon'
    check (strategy in ('polygon', 'far_line', 'none')),
  add column far_line jsonb,
  add column match_side text not null default 'below'
    check (match_side in ('below', 'above')),
  add column side_lines jsonb,
  add column snap boolean not null default true,
  add column proposed_by text not null default 'user'
    check (proposed_by in ('user', 'auto'));

-- La stratégie 'none' n'a aucune géométrie : le contour devient facultatif.
alter table public.pitch_calibrations alter column polygon drop not null;

-- Le CHECK historique de 0018 (is_valid_pitch_polygon(polygon)) évaluait
-- « NULL AND false », donc FALSE, pour un contour NULL : il rejetait les
-- stratégies sans contour. Remplacé par sa forme « NULL autorisé » (ligne
-- fautive corrigée ici, le fichier 0018 reste intact).
alter table public.pitch_calibrations drop constraint pitch_calibrations_polygon_check;
alter table public.pitch_calibrations
  add constraint pitch_calibrations_polygon_valid
    check (polygon is null or public.is_valid_pitch_polygon(polygon));

comment on column public.pitch_calibrations.strategy is
  'D-23/D-25 : polygon (contour fermé, plan fixe), far_line (ligne de fond '
  'raccrochée ou propagée), none (enceinte fermée : aucun filtre).';
comment on column public.pitch_calibrations.far_line is
  'Ligne de fond tracée par le responsable : 2 points ou plus, normalisés, '
  'ordonnés de gauche à droite. Raccrochée à la ligne blanche si snap.';
comment on column public.pitch_calibrations.match_side is
  'Côté du match par rapport à la ligne de fond : below (défaut, le match '
  'est sous la ligne, côté caméra) ou above.';
comment on column public.pitch_calibrations.side_lines is
  '0 à 2 limites latérales facultatives : [{points: [[x,y],…], side: '
  '"left"|"right"}] — side = côté de la ligne orientée où se trouve le match.';
comment on column public.pitch_calibrations.snap is
  'true : la ligne est raccrochée à la ligne blanche à chaque image (D-23). '
  'false : terrain sans lignes, propagation seule, confiance plafonnée.';
comment on column public.pitch_calibrations.proposed_by is
  'user : tracé/choix humain · auto : proposition du worker acceptée.';

-- Ligne valide : au moins 2 points [x, y], normalisés dans [0, 1].
create or replace function public.is_valid_pitch_line(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) >= 2
     and (select coalesce(bool_and(
            jsonb_typeof(pt) = 'array'
            and jsonb_array_length(pt) = 2
            and jsonb_typeof(pt -> 0) = 'number'
            and jsonb_typeof(pt -> 1) = 'number'
            and (pt ->> 0)::float8 between 0 and 1
            and (pt ->> 1)::float8 between 0 and 1
          ), false)
          from jsonb_array_elements(p) as pt)
$$;

-- Limites latérales valides : 0 à 2 lignes, chacune avec ses points et son
-- côté ('left' | 'right').
create or replace function public.is_valid_pitch_side_lines(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) <= 2
     and (select coalesce(bool_and(
            jsonb_typeof(entry) = 'object'
            and public.is_valid_pitch_line(entry -> 'points')
            and (entry ->> 'side') in ('left', 'right')
          ), false)
          from jsonb_array_elements(p) as entry)
$$;

alter table public.pitch_calibrations
  add constraint pitch_calibrations_far_line_valid
    check (far_line is null or public.is_valid_pitch_line(far_line)),
  add constraint pitch_calibrations_side_lines_valid
    check (side_lines is null or public.is_valid_pitch_side_lines(side_lines)),
  add constraint pitch_calibrations_shape_per_strategy check (
    (strategy = 'polygon'
       and polygon is not null and public.is_valid_pitch_polygon(polygon))
    or (strategy = 'far_line'
       and far_line is not null and public.is_valid_pitch_line(far_line))
    or (strategy = 'none'
       and polygon is null and far_line is null)
  );

-- Les politiques RLS de 0018 couvrent déjà la table entière : rien à changer.
