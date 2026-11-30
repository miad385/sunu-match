-- =====================================================================
-- SUNU MATCH — 0005_manual_events
-- Saisie humaine pendant le match (bouton « But A » au bord du terrain).
-- La table events reste fermée en écriture au client : tout passe par cette
-- fonction, qui vérifie les droits et marque la source comme 'manual'.
-- =====================================================================
create or replace function public.add_manual_event(
  p_match uuid,
  p_t_ms bigint,
  p_type event_t,
  p_side char default null,
  p_lineup uuid default null,
  p_half int default 1
) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not public.can_write_match(p_match) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;

  insert into public.events (match_id, t_ms, half, type, side, lineup_id, confidence, source, validated_by)
  values (p_match, p_t_ms, p_half, p_type, p_side, p_lineup, 1.0, 'manual', auth.uid())
  returning id into v_id;

  -- Un but saisi à la main met le score à jour et le marque comme validé :
  -- le score humain prime toujours sur le score détecté.
  if p_type = 'goal' and p_side is not null then
    if p_side = 'A' then
      update public.matches set score_a = score_a + 1, score_source = 'manual' where id = p_match;
    else
      update public.matches set score_b = score_b + 1, score_source = 'manual' where id = p_match;
    end if;
    update public.match_teams set score = score + 1 where match_id = p_match and side = p_side;
  end if;

  return v_id;
end $$;
revoke all on function public.add_manual_event(uuid, bigint, event_t, char, uuid, int) from public;
grant execute on function public.add_manual_event(uuid, bigint, event_t, char, uuid, int) to authenticated;

-- Annulation de la dernière saisie (le pouce glisse, ça arrive au bord d'un terrain).
create or replace function public.undo_last_manual_event(p_match uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_event public.events;
begin
  if not public.can_write_match(p_match) then
    raise exception 'Droits insuffisants sur ce match' using errcode = 'insufficient_privilege';
  end if;

  select * into v_event from public.events
  where match_id = p_match and source = 'manual'
  order by id desc limit 1;

  if not found then return false; end if;

  if v_event.type = 'goal' and v_event.side is not null then
    if v_event.side = 'A' then
      update public.matches set score_a = greatest(0, score_a - 1) where id = p_match;
    else
      update public.matches set score_b = greatest(0, score_b - 1) where id = p_match;
    end if;
    update public.match_teams set score = greatest(0, score - 1) where match_id = p_match and side = v_event.side;
  end if;

  delete from public.events where id = v_event.id;
  return true;
end $$;
revoke all on function public.undo_last_manual_event(uuid) from public;
grant execute on function public.undo_last_manual_event(uuid) to authenticated;
