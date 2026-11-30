# ADR-004 — Rôles d'équipe en `text[]` sur team_members, droits = UNION

**Statut :** adoptée · **Date :** 2026-11-30

## Contexte
La phase A du sprint 2 proposait un rôle principal par équipe (`team_members.role
text`), le cas « manager ET capitaine » se résolvant par les droits du rôle le
plus haut. La validation (décision A) a retenu le cumul exact : une personne
peut être manager **et** capitaine de la même équipe — cas fréquent en foot
amateur sénégalais, où le capitaine est souvent aussi l'organisateur. Être
joueur n'est pas un rôle : c'est la ligne `team_members` elle-même.

## Options envisagées
1. **Colonne `role text` unique + droits du rôle le plus haut** — simple en RLS,
   mais menteur : un manager-capitaine perdrait les capacités spécifiques du
   capitaine (proposer le score au bord du terrain) si manager ne les a pas,
   et inversement.
2. **Table dédiée `team_roles(team_id, profile_id, role)`** — cumul exact,
   mais une jointure de plus dans chaque politique et une table qui duplique la
   clé de `team_members`.
3. **`team_members.roles text[]`, droits = UNION des rôles du tableau** —
   cumul exact sans table ni jointure supplémentaire ; `roles = '{}'` exprime
   naturellement « joueur simple ». Retenue.

## Décision
`team_members.roles text[] not null default '{}'` ; les valeurs admises sont
`manager`, `captain`, `coach`, `staff` (CHECK `<@` sur un tableau constant).
Un tableau vide signifie « joueur simple ». Les politiques testent
`team_members.roles && p_roles` (intersection non vide), ce qui rend les
droits **additifs** : aucun rôle n'en absorbe un autre.

Unicités partielles :
- un seul capitaine **d'équipe** : index unique partiel
  `(team_id) where 'captain' = any(roles)` ;
- un seul capitaine **de match** par équipe : `match_lineups.is_captain
  boolean` + index unique partiel `(match_id, match_team_id) where is_captain`.

## Conséquences positives
- Le cumul manager + captain fonctionne sans cas particulier.
- Pas de table ni de jointure ajoutée aux politiques existantes.
- La distinction capitaine d'équipe / capitaine de match est explicite
  (le capitaine du jour n'est pas forcément le capitaine de la saison).

## Conséquences négatives acceptées
- Les politiques utilisent l'opérateur `&&` sur tableau plutôt qu'une simple
  égalité : indexation par GIN si le volume le demande (non nécessaire à
  l'échelle actuelle).
- La fonction `role_level()` (règle d'escalade « ≤ au sien ») prend le niveau
  du **plus haut** rôle du tableau de l'émetteur : c'est le seul endroit où un
  « rôle le plus haut » existe, et il ne sert qu'à l'invitation, pas aux droits.
