# ADR-003 — Terrains et réservation : conception seulement, rien en base au sprint 2

**Statut :** adoptée · **Date :** 2026-11-30

## Contexte
Le produit prévoit à terme un annuaire de terrains (stades municipaux, terrains
de quartier, synthétiques privés) avec réservation de créneaux : au Sénégal, le
premier problème logistique d'un match amateur est souvent le terrain, pas la
caméra. Le mandat du sprint 2 demande une conception validée **sans** créer les
tables, pour ne pas alourdir la phase B (rôles, compétitions, invitations).

## Options envisagées
1. **Créer les tables dès maintenant** — rejetée : aucune fonctionnalité ne les
   utilise au sprint 2 ; le modèle évoluerait à l'aveugle, et chaque table
   ajoutée alourdit les politiques RLS et les tests.
2. **Ne rien documenter** — rejetée : les choix structurants (tarifs HT,
   double réservation) se perdraient.
3. **Conception en ADR, implémentation différée** — retenue.

## Décision
Aucune table « terrain » au sprint 2. Le modèle ci-dessous fait foi pour la
migration future.

### Modèle conceptuel
- `venues` : nom, adresse/zone, géolocalisation, superficie, surface
  (herbe/synthétique/sable), photos, gestionnaire (organisation ou personne),
  statut de modération.
- `pitches` : sous-terrain d'un venue (un complexe peut avoir 3 terrains) ;
  dimensions réelles (principe n°2 : le terrain n'est pas standard — ces
  dimensions alimenteront directement le `pitch_profile` de l'analyse).
- `availability_slots` : créneaux récurrents ou ponctuels, par pitch.
- `bookings` : réservation d'un créneau par une organisation ou un profil ;
  statut (requested / confirmed / cancelled / completed) ; tarif **HT**
  obligatoire (interdit absolu : aucun prix TTC).
- `venue_staff` : `venue_owner`, `venue_manager`, `venue_staff` — rôles
  alignés sur la machinerie `has_role(scope_type, scope_id, roles[])` du
  sprint 2, portée `'venue'`.

### Vigilances à traiter à l'implémentation
1. **Double réservation** : contrainte d'exclusion Postgres
   (`exclude using gist` sur le créneau et le pitch) — pas un simple check
   applicatif, qui passerait sous deux requêtes concurrentes.
2. **Annulation et remboursement** : politique explicite par venue ; la
   plateforme n'est jamais intermédiaire de paiement au début (paiement sur
   place), ce qui écarte la conformité PSP.
3. **Prix HT partout**, libellés « HT » dans l'interface.

## Conséquences positives
- La phase B reste concentrée sur les rôles ; aucune table morte en base.
- La portée `'venue'` s'ajoutera à `has_role` sans refactor : un scope_type de
  plus, une table de rôles de plus.

## Conséquences négatives acceptées
- Le champ « terrain » des matchs reste un texte libre au sprint 2 ; la
  migration future devra réconcilier les saisies libres avec les `venues`.
- Les dimensions réelles des terrains ne sont pas encore collectées
  systématiquement : le `pitch_profile` continue d'être saisi au match.
