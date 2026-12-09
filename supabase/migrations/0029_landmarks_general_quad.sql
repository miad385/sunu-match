-- =====================================================================
-- SUNU MATCH — 0029_landmarks_general_quad
-- Autorise 5+ repères à un même instant dès qu'il existe au moins un
-- quadruplet de 4 repères non alignés (sur le terrain ET sur l'image),
-- évitant le faux blocage lorsque l'utilisateur marque aussi des points
-- sur la ligne médiane ou le rond central (ex. mode panoramique 180°).
-- =====================================================================

create or replace function public.check_recording_landmarks() returns trigger
language plpgsql set search_path = '' as $$
declare
  spot uuid;
  p jsonb;
  has_quad boolean;
  inst bigint;
  cnt int;
begin
  for p in select value from jsonb_array_elements(new.landmarks) loop
    if not public.map_point_valid(p->'image') or not public.map_point_valid(p->'ground') then
      raise check_violation using message = 'Couple image et terrain invalide';
    end if;
    if p ? 't_ms' and (jsonb_typeof(p->'t_ms') <> 'number' or (p->>'t_ms')::numeric < 0) then
      raise check_violation using message = 'Instant de repère invalide';
    end if;
  end loop;

  if new.method = 'landmarks' then
    select m.camera_spot_id into spot
      from public.matches m join public.recordings r on r.match_id = m.id
     where r.id = new.recording_id;
    if jsonb_array_length(new.landmarks) = 0 then
      raise check_violation using message = 'Nombre de repères insuffisant (D-31)';
    end if;
    for inst, cnt in
      select coalesce(round((value->>'t_ms')::numeric)::bigint, new.reference_ms::bigint), count(*)
        from jsonb_array_elements(new.landmarks)
       group by 1
    loop
      if cnt < (case when spot is null then 4 else 3 end) then
        raise check_violation using message = format('Nombre de repères insuffisant à %s ms (D-31)', inst);
      end if;
      if spot is null then
        with pts as (
          select e.value as pt, e.ordinality as i
            from jsonb_array_elements(new.landmarks) with ordinality e
           where coalesce(round((e.value->>'t_ms')::numeric)::bigint, new.reference_ms::bigint) = inst
        )
        select exists (
          select 1
            from pts a
            join pts b on b.i > a.i
            join pts c on c.i > b.i
            join pts d on d.i > c.i
           where abs(((b.pt->'ground'->>0)::numeric - (a.pt->'ground'->>0)::numeric) * ((c.pt->'ground'->>1)::numeric - (a.pt->'ground'->>1)::numeric)
                   - ((c.pt->'ground'->>0)::numeric - (a.pt->'ground'->>0)::numeric) * ((b.pt->'ground'->>1)::numeric - (a.pt->'ground'->>1)::numeric)) >= 0.00000001
             and abs(((b.pt->'ground'->>0)::numeric - (a.pt->'ground'->>0)::numeric) * ((d.pt->'ground'->>1)::numeric - (a.pt->'ground'->>1)::numeric)
                   - ((d.pt->'ground'->>0)::numeric - (a.pt->'ground'->>0)::numeric) * ((b.pt->'ground'->>1)::numeric - (a.pt->'ground'->>1)::numeric)) >= 0.00000001
             and abs(((c.pt->'ground'->>0)::numeric - (a.pt->'ground'->>0)::numeric) * ((d.pt->'ground'->>1)::numeric - (a.pt->'ground'->>1)::numeric)
                   - ((d.pt->'ground'->>0)::numeric - (a.pt->'ground'->>0)::numeric) * ((c.pt->'ground'->>1)::numeric - (a.pt->'ground'->>1)::numeric)) >= 0.00000001
             and abs(((c.pt->'ground'->>0)::numeric - (b.pt->'ground'->>0)::numeric) * ((d.pt->'ground'->>1)::numeric - (b.pt->'ground'->>1)::numeric)
                   - ((d.pt->'ground'->>0)::numeric - (b.pt->'ground'->>0)::numeric) * ((c.pt->'ground'->>1)::numeric - (b.pt->'ground'->>1)::numeric)) >= 0.00000001
             and abs(((b.pt->'image'->>0)::numeric - (a.pt->'image'->>0)::numeric) * ((c.pt->'image'->>1)::numeric - (a.pt->'image'->>1)::numeric)
                   - ((c.pt->'image'->>0)::numeric - (a.pt->'image'->>0)::numeric) * ((b.pt->'image'->>1)::numeric - (a.pt->'image'->>1)::numeric)) >= 0.00000001
             and abs(((b.pt->'image'->>0)::numeric - (a.pt->'image'->>0)::numeric) * ((d.pt->'image'->>1)::numeric - (a.pt->'image'->>1)::numeric)
                   - ((d.pt->'image'->>0)::numeric - (a.pt->'image'->>0)::numeric) * ((b.pt->'image'->>1)::numeric - (a.pt->'image'->>1)::numeric)) >= 0.00000001
             and abs(((c.pt->'image'->>0)::numeric - (a.pt->'image'->>0)::numeric) * ((d.pt->'image'->>1)::numeric - (a.pt->'image'->>1)::numeric)
                   - ((d.pt->'image'->>0)::numeric - (a.pt->'image'->>0)::numeric) * ((c.pt->'image'->>1)::numeric - (a.pt->'image'->>1)::numeric)) >= 0.00000001
             and abs(((c.pt->'image'->>0)::numeric - (b.pt->'image'->>0)::numeric) * ((d.pt->'image'->>1)::numeric - (b.pt->'image'->>1)::numeric)
                   - ((d.pt->'image'->>0)::numeric - (b.pt->'image'->>0)::numeric) * ((c.pt->'image'->>1)::numeric - (b.pt->'image'->>1)::numeric)) >= 0.00000001
        ) into has_quad;
        if not has_quad then
          raise check_violation using message = format('Trois repères alignés à %s ms (D-31)', inst);
        end if;
      end if;
    end loop;
  end if;
  return new;
end $$;
