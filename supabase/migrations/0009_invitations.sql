-- =====================================================================
-- SUNU MATCH — 0009_invitations
-- Sprint 2 phase B : invitations à jeton haché, émises et acceptées
-- uniquement par RPC security definer, journalisées dans audit_log.
-- Escalade = deux contrôles cumulatifs (décision C) :
--   1. capacité « Inviter » de la matrice pour CE rôle cible ;
--   2. niveau du rôle cible ≤ niveau de l'émetteur (role_level).
-- =====================================================================

create table public.invitations (
  id           uuid primary key default gen_random_uuid(),
  token_hash   text not null unique,          -- sha256 du jeton, jamais le jeton
  scope_type   text not null check (scope_type in ('org','competition','team','match')),
  scope_id     uuid not null,
  role         text not null,
  invited_email text,                          -- optionnel : restreint l'usage
  max_uses     int not null default 1 check (max_uses >= 1),
  used_count   int not null default 0 check (used_count >= 0),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index invitations_scope_idx on public.invitations (scope_type, scope_id);
create index invitations_creator_idx on public.invitations (created_by);

alter table public.invitations enable row level security;

-- Lecture : l'émetteur, ou un administrateur de la portée.
create policy invitations_select on public.invitations
  for select to authenticated using (
    created_by = auth.uid()
    or (scope_type = 'org' and public.has_role('org', scope_id, array['owner','admin']::text[]))
    or (scope_type = 'competition' and public.has_role('competition', scope_id, array['organizer','admin']::text[]))
    or (scope_type = 'team' and public.has_role('team', scope_id, array['manager']::text[]))
    or (scope_type = 'match' and public.can_write_match(scope_id))
  );
-- Aucune politique d'écriture côté client : tout passe par les RPC.

-- ---------- Émission ----------
-- Renvoie l'identifiant et le jeton EN CLAIR une seule fois ; seul son
-- haché est conservé.
create or replace function public.create_invitation(
  p_scope_type text,
  p_scope_id uuid,
  p_role text,
  p_invited_email text default null,
  p_max_uses int default 1,
  p_ttl_hours int default 168
) returns table (id uuid, token text)
language plpgsql security definer set search_path = '' as $$
declare
  v_level        int;
  v_caller_level int;
  v_allowed      boolean := false;
  v_token        text;
  v_id           uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;

  v_level := public.role_level(p_scope_type, p_role);
  if v_level = 0 then
    raise exception 'Rôle % invalide pour la portée %', p_role, p_scope_type
      using errcode = 'raise_exception';
  end if;

  -- Contrôle 1 : capacité d'inviter selon la matrice (docs/09 §3 et §4).
  if p_scope_type = 'org' then
    v_allowed := exists (
      select 1 from public.org_members m
      where m.org_id = p_scope_id and m.profile_id = auth.uid()
        and (m.role in ('owner','admin','manager')
             or (m.role = 'coach' and p_role = 'member')));
  elsif p_scope_type = 'competition' then
    v_allowed := exists (
      select 1 from public.competition_staff s
      where s.competition_id = p_scope_id and s.profile_id = auth.uid()
        and (s.role in ('organizer','admin')
             or (s.role = 'commissioner' and p_role in ('referee','scorer'))))
      or exists (  -- héritage organisation → compétition (décision D)
        select 1 from public.competitions c
        join public.org_members m on m.org_id = c.org_id
        where c.id = p_scope_id and m.profile_id = auth.uid()
          and m.role in ('owner','admin'));
  elsif p_scope_type = 'team' then
    -- Portée équipe : on invite un joueur, c'est tout (matrice §3).
    v_allowed := p_role = 'player'
      and public.has_role('team', p_scope_id, array['manager','captain']::text[]);
  elsif p_scope_type = 'match' then
    v_allowed := public.can_write_match(p_scope_id)
      or public.has_role('match', p_scope_id, array['referee']::text[]);
  end if;

  if not v_allowed then
    raise exception 'Capacité d''invitation insuffisante pour ce rôle (contrôle 1)'
      using errcode = 'insufficient_privilege';
  end if;

  -- Contrôle 2 : niveau du rôle cible ≤ niveau de l'émetteur.
  v_caller_level := public.my_role_level(p_scope_type, p_scope_id);
  if v_level > v_caller_level then
    raise exception 'On n''invite qu''à un rôle inférieur ou égal au sien (contrôle 2)'
      using errcode = 'insufficient_privilege';
  end if;

  v_token := encode(extensions.gen_random_bytes(24), 'hex');

  insert into public.invitations
    (token_hash, scope_type, scope_id, role, invited_email, max_uses, expires_at, created_by)
  values
    (encode(extensions.digest(v_token, 'sha256'), 'hex'),
     p_scope_type, p_scope_id, p_role, p_invited_email,
     p_max_uses, now() + make_interval(hours => p_ttl_hours), auth.uid())
  returning invitations.id into v_id;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'invitation.create', p_scope_type, p_scope_id::text,
          jsonb_build_object('role', p_role, 'invitation_id', v_id));

  return query select v_id, v_token;
end $$;
revoke all on function public.create_invitation(text, uuid, text, text, int, int) from public;
grant execute on function public.create_invitation(text, uuid, text, text, int, int) to authenticated;

-- ---------- Révocation ----------
create or replace function public.revoke_invitation(p_invitation uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_inv public.invitations;
begin
  select * into v_inv from public.invitations where id = p_invitation;
  if not found then
    raise exception 'Invitation introuvable' using errcode = 'no_data_found';
  end if;
  if not (
    v_inv.created_by = auth.uid()
    or (v_inv.scope_type = 'org' and public.has_role('org', v_inv.scope_id, array['owner','admin']::text[]))
    or (v_inv.scope_type = 'competition' and public.has_role('competition', v_inv.scope_id, array['organizer','admin']::text[]))
    or (v_inv.scope_type = 'team' and public.has_role('team', v_inv.scope_id, array['manager']::text[]))
    or (v_inv.scope_type = 'match' and public.can_write_match(v_inv.scope_id))
  ) then
    raise exception 'Droits insuffisants pour révoquer cette invitation'
      using errcode = 'insufficient_privilege';
  end if;

  update public.invitations set revoked_at = now() where id = p_invitation;
  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'invitation.revoke', v_inv.scope_type, v_inv.scope_id::text,
          jsonb_build_object('invitation_id', p_invitation));
  return true;
end $$;
revoke all on function public.revoke_invitation(uuid) from public;
grant execute on function public.revoke_invitation(uuid) to authenticated;

-- ---------- Acceptation ----------
create or replace function public.accept_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_inv   public.invitations;
  v_email text;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise' using errcode = 'insufficient_privilege';
  end if;

  select * into v_inv
    from public.invitations
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');

  if not found then
    raise exception 'Invitation invalide' using errcode = 'no_data_found';
  end if;
  if v_inv.revoked_at is not null then
    raise exception 'Invitation révoquée' using errcode = 'raise_exception';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'Invitation expirée' using errcode = 'raise_exception';
  end if;
  if v_inv.used_count >= v_inv.max_uses then
    raise exception 'Invitation épuisée' using errcode = 'raise_exception';
  end if;

  if v_inv.invited_email is not null then
    select lower(u.email) into v_email from auth.users u where u.id = auth.uid();
    if v_email is distinct from lower(v_inv.invited_email) then
      raise exception 'Cette invitation est adressée à une autre adresse'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  -- Application du rôle selon la portée.
  if v_inv.scope_type = 'org' then
    insert into public.org_members (org_id, profile_id, role)
    values (v_inv.scope_id, auth.uid(), v_inv.role)
    on conflict (org_id, profile_id) do nothing;
  elsif v_inv.scope_type = 'competition' then
    insert into public.competition_staff (competition_id, profile_id, role)
    values (v_inv.scope_id, auth.uid(), v_inv.role)
    on conflict do nothing;
  elsif v_inv.scope_type = 'team' then
    -- 'player' = tableau de rôles vide (ADR-004 : le joueur est la ligne).
    insert into public.team_members (team_id, profile_id, roles)
    values (v_inv.scope_id, auth.uid(),
            case when v_inv.role = 'player' then '{}'::text[] else array[v_inv.role] end)
    on conflict (team_id, profile_id) do nothing;
  elsif v_inv.scope_type = 'match' then
    insert into public.match_staff (match_id, profile_id, role)
    values (v_inv.scope_id, auth.uid(), v_inv.role)
    on conflict do nothing;
  end if;

  update public.invitations set used_count = used_count + 1 where id = v_inv.id;

  insert into public.audit_log (actor, action, entity, entity_id, meta)
  values (auth.uid(), 'invitation.accept', v_inv.scope_type, v_inv.scope_id::text,
          jsonb_build_object('invitation_id', v_inv.id, 'role', v_inv.role));

  return jsonb_build_object(
    'scope_type', v_inv.scope_type, 'scope_id', v_inv.scope_id, 'role', v_inv.role);
end $$;
revoke all on function public.accept_invitation(text) from public;
grant execute on function public.accept_invitation(text) to authenticated;
