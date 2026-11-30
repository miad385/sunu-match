# ADR-001 — La visibilité « par lien » ne passe pas par une politique RLS

**Statut :** adoptée · **Date :** 2026-11-30

## Contexte
Le cahier des charges initial (Partie 3.4, règle RLS n°2) prévoyait qu'un match
soit lisible si `visibility = 'link'` et que le demandeur possède le `join_code`.

En écrivant les politiques, un défaut est apparu : une politique RLS ne peut pas
vérifier que l'appelant « connaît le lien ». Elle ne voit que la ligne et
l'identité de l'appelant. Une politique `visibility in ('public','link')`
rendrait donc lisible **l'ensemble des matchs partagés par lien de toute la
plateforme** à n'importe quel utilisateur connecté faisant un simple
`select * from matches`. Sur des vidéos de matchs amateurs impliquant des
mineurs, c'est une fuite grave.

## Options envisagées
1. **Politique RLS incluant 'link'** — simple, et fausse : fuite générale.
2. **Colonne secrète comparée dans la requête client** — le client peut toujours
   omettre le filtre ; la politique reste le seul rempart. Rejetée.
3. **Fonction `security definer` prenant le code en paramètre** — la fonction ne
   renvoie que la ligne dont le code correspond exactement ; la politique RLS
   ignore 'link'. Retenue.

## Décision
`can_read_match()` n'accorde la lecture que pour : `visibility = 'public'`,
propriétaire, membre de l'organisation propriétaire, joueur aligné, ou membre
d'une équipe alignée. Le partage par lien passe par
`public.match_by_code(p_code text)`, en `security definer`, qui renvoie au
maximum une ligne, et uniquement sur correspondance exacte du code.

## Conséquences positives
- Aucune énumération possible des matchs partagés par lien.
- Le code de partage devient un véritable secret porteur d'accès, révocable en
  le régénérant.

## Conséquences négatives acceptées
- Le client doit appeler une fonction RPC plutôt qu'une simple requête de table
  pour ouvrir un match par lien (implémenté dans `src/routes/Join.tsx`).
- Les tables filles (événements, statistiques, clips) ne sont pas lisibles par
  le seul porteur du lien : il faudra, au sprint de partage public, soit exposer
  une vue agrégée par la même mécanique, soit basculer le match en `public`
  après consentement.
