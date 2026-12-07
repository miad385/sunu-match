-- =====================================================================
-- SUNU MATCH — 0026_player_tags_claim
-- Sous-lot 2B : tagging des pistes IA par dossard/prénom et réclamation
-- sécurisée d'une place joueur par un coéquipier via WhatsApp.
-- =====================================================================

drop policy if exists identities_insert_assisted on public.player_identities;
create policy identities_insert_assisted on public.player_identities
  for insert to authenticated
  with check (public.can_write_match(match_id));

drop policy if exists identities_delete_assisted on public.player_identities;
create policy identities_delete_assisted on public.player_identities
  for delete to authenticated
  using (public.can_write_match(match_id));

-- Associe une piste suivie (#track_id) à une équipe, un prénom/surnom et un dossard
-- dans `match_lineups`, et met à jour `player_identities` sans reconnaissance faciale.
create or replace function public.tag_player_track(
  p_match_id uuid,
  p_track_id int,
  p_side text,
  p_guest_name text,
  p_shirt_number int default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name      text := trim(coalesce(p_guest_name, ''));
  v_team_id   uuid;
  v_lineup_id uuid;
begin
  if auth.uid() is null or not public.can_write_match(p_match_id) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from public.matches where id = p_match_id and deleted_at is null) then
    raise exception 'Match introuvable' using errcode = 'no_data_found';
  end if;

  if p_track_id is null or p_track_id <= 0 then
    raise exception 'Piste invalide' using errcode = 'invalid_parameter_value';
  end if;

  if p_side not in ('A', 'B') then
    raise exception 'Équipe invalide (A ou B attendu)' using errcode = 'invalid_parameter_value';
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 60 then
    raise exception 'Prénom ou nom requis (1 à 60 caractères)' using errcode = 'invalid_parameter_value';
  end if;

  if p_shirt_number is not null and (p_shirt_number < 1 or p_shirt_number > 99) then
    raise exception 'Dossard invalide (1 à 99)' using errcode = 'invalid_parameter_value';
  end if;

  select id into v_team_id
    from public.match_teams
   where match_id = p_match_id and side = p_side;

  if v_team_id is null then
    insert into public.match_teams (match_id, side, label)
    values (p_match_id, p_side, 'Équipe ' || p_side)
    on conflict (match_id, side) do nothing;

    select id into v_team_id
      from public.match_teams
     where match_id = p_match_id and side = p_side;
  end if;

  select pi.lineup_id into v_lineup_id
    from public.player_identities pi
   where pi.match_id = p_match_id and pi.track_id = p_track_id;

  if v_lineup_id is not null then
    update public.match_lineups
       set match_team_id = v_team_id,
           guest_name = v_name,
           shirt_number = p_shirt_number
     where id = v_lineup_id and match_id = p_match_id;

    if not found then
      v_lineup_id := null;
    end if;
  end if;

  if v_lineup_id is null then
    insert into public.match_lineups (match_id, match_team_id, guest_name, shirt_number, role)
    values (p_match_id, v_team_id, v_name, p_shirt_number, 'player')
    returning id into v_lineup_id;
  end if;

  insert into public.player_identities (match_id, track_id, side, shirt_number, lineup_id, method, confidence)
  values (p_match_id, p_track_id, p_side, p_shirt_number, v_lineup_id, 'manual', 1.0)
  on conflict (match_id, track_id)
  do update set
    side = excluded.side,
    shirt_number = excluded.shirt_number,
    lineup_id = excluded.lineup_id,
    method = 'manual',
    confidence = 1.0;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (
    auth.uid(),
    'player.tag_track',
    'match',
    p_match_id::text,
    jsonb_build_object('track_id', p_track_id, 'side', p_side, 'lineup_id', v_lineup_id)
  );

  return v_lineup_id;
end $$;

revoke all on function public.tag_player_track(uuid, int, text, text, int) from public, anon;
grant execute on function public.tag_player_track(uuid, int, text, text, int) to authenticated;

-- Permet à un joueur connecté connaissant le code secret du match et l'ID de place
-- d'associer son compte (`profile_id`) à une place non encore réclamée.
create or replace function public.claim_match_lineup(
  p_code text,
  p_lineup_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code       text := upper(trim(coalesce(p_code, '')));
  v_match_id   uuid;
  v_guest_name text;
  v_shirt      int;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;

  select id into v_match_id
    from public.matches
   where join_code = v_code
     and visibility in ('link', 'public')
     and deleted_at is null
   limit 1;

  if v_match_id is null then
    raise exception 'Code match invalide ou expiré' using errcode = 'no_data_found';
  end if;

  select guest_name, shirt_number into v_guest_name, v_shirt
    from public.match_lineups
   where id = p_lineup_id
     and match_id = v_match_id
     and profile_id = auth.uid();

  if found then
    return jsonb_build_object(
      'match_id', v_match_id,
      'lineup_id', p_lineup_id,
      'guest_name', v_guest_name,
      'shirt_number', v_shirt,
      'already_claimed', true
    );
  end if;

  update public.match_lineups
     set profile_id = auth.uid()
   where id = p_lineup_id
     and match_id = v_match_id
     and profile_id is null
  returning guest_name, shirt_number into v_guest_name, v_shirt;

  if not found then
    raise exception 'Place joueur introuvable ou déjà réclamée' using errcode = 'raise_exception';
  end if;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (
    auth.uid(),
    'lineup.claim',
    'match',
    v_match_id::text,
    jsonb_build_object('lineup_id', p_lineup_id)
  );

  return jsonb_build_object(
    'match_id', v_match_id,
    'lineup_id', p_lineup_id,
    'guest_name', v_guest_name,
    'shirt_number', v_shirt,
    'already_claimed', false
  );
end $$;

revoke all on function public.claim_match_lineup(text, uuid) from public, anon;
grant execute on function public.claim_match_lineup(text, uuid) to authenticated;
