-- =====================================================================
-- SUNU MATCH — 0012_competitions_created_by
-- Correctif : un INSERT ... RETURNING sur competitions échouait quand
-- l'accès en lecture reposait sur la ligne competition_staff créée par
-- le déclencheur AFTER INSERT (décision D) : la politique SELECT du
-- RETURNING est évaluée dans le même statement, qui ne voit pas la
-- ligne du déclencheur (snapshot du début de la commande, même en
-- VOLATILE — vérifié empiriquement le 30/11).
-- Solution : colonne created_by posée à l'insertion, prise en compte
-- par la politique SELECT — prédicat sur la ligne elle-même, aucune
-- visibilité inter-tables requise. Le déclencheur organizer est
-- conservé : il donne les droits d'écriture et l'accès des sessions
-- ultérieures.
-- =====================================================================

alter table public.competitions
  add column created_by uuid references public.profiles(id) on delete set null
  default auth.uid();

drop policy if exists competitions_select on public.competitions;
create policy competitions_select on public.competitions
  for select to anon, authenticated using (
    deleted_at is null and (
      visibility = 'public'
      or created_by = auth.uid()
      or (org_id is not null and public.is_org_member(org_id))
      or public.has_role('competition', id,
           array['organizer','admin','commissioner','referee','scorer','camera_operator','media']::text[])
    )
  );
