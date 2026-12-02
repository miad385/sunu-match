# 09 — Rôles et permissions (matrice de référence)

**Statut : validée** — point d'arrêt A du sprint 2, 30/11/2025. Corrections A–G
intégrées. Toute migration 0007+ implémente ce document, pas l'inverse :
c'est la matrice qui fait foi. Une divergence entre le code et ce document est
un bug du code.

---

## 1. Principes

1. **Un rôle est toujours attaché à une portée** : plateforme, organisation,
   compétition, équipe, match, terrain (futur). Il n'existe pas de rôle « en l'air ».
2. **Une personne cumule N rôles sur N portées.** Le même profil peut être owner
   d'un club, joueur dans deux équipes adverses d'un week-end à l'autre
   (principe produit n°3), et arbitre sur une coupe.
3. **Le joueur est le profil lui-même** : être joueur n'est pas un rôle à accorder.
   C'est l'appartenance (team_members) ou l'alignement (match_lineups) qui le dit.
4. **Les droits sont l'UNION des rôles détenus** (décision A, ADR-004) : les
   rôles d'équipe sont un `text[]` sur `team_members` ; un tableau vide signifie
   « joueur simple ». Un manager-capitaine a les droits de manager **plus** ceux
   de capitaine. Il n'existe pas de « rôle le plus haut » qui absorbe les autres.
5. **Le super admin n'est pas un contournement permanent.** C'est un *mode admin*
   explicite : désactivé par défaut, session de 2 h maximum, activée par RPC,
   **chaque activation écrite dans `audit_log`**. Hors mode admin, la RLS
   s'applique au super admin comme à tout le monde — il est un tiers.
6. Les politiques ajoutent `or public.admin_mode_active()`, **jamais**
   `or public.is_super_admin()`. Le mode support suit le même mécanisme,
   en lecture seule.
7. Une fonction unique `has_role(p_scope_type, p_scope_id, p_roles text[])` sert
   de base à toutes les politiques : aucune logique de rôle dupliquée par table.
   `has_role` calcule aussi l'**héritage organisation → compétition**
   (décision D) : owner/admin d'une organisation ont les droits organizer/admin
   sur toutes les compétitions de cette organisation.
8. **La protection des mineurs s'applique aussi au mode admin** : le déclencheur
   `trg_minor_consent` bloque la publication d'un match alignant un mineur sans
   consentement, quels que soient les droits de l'appelant (c'est un trigger,
   pas une politique RLS).
9. La visibilité « voir les mineurs » (données identifiantes) est une capacité
   à part entière, restreinte par défaut. Le mineur voit ses propres données ;
   son représentant légal voit celles de l'enfant et révoque le consentement
   (décision G).
10. **La suppression est logique, jamais physique** (décision E) :
    `deleted_at timestamptz` sur organizations, teams, competitions, matches.
    Supprimer = renseigner `deleted_at` ; la purge intervient au-delà de 30 jours
    (traitement ultérieur). Toutes les lectures filtrent `deleted_at is null`.
11. **Le score a une hiérarchie de confiance** (décision B) :
    `validated > manual > assisted > auto`. Celui qui saisit ne valide jamais
    sa propre saisie.

---

## 2. Rôles par portée

### Plateforme
| Rôle | Sens |
|---|---|
| `super_admin` | tout, via le mode admin (session 2 h, journalisée) |
| `support` | lecture seule sur tout, via une session support expirante, journalisée |
| `moderator` | masquer/dépublier un contenu public signalé (clips publics, compétitions publiques) |

### Organisation (club, ODCAV/ASC, fédération, académie, école)
| Rôle | Sens |
|---|---|
| `owner` | propriétaire ; seul à pouvoir créer un autre owner et supprimer l'organisation |
| `admin` | administration courante : membres, équipes, matchs, clés API, crédits |
| `manager` | gestion sportive : équipes, compositions, matchs |
| `coach` | compositions et lecture des performances de ses équipes |
| `analyst` | lecture des statistiques et exports, aucune gestion |
| `media` | captation : déclarer des enregistrements, monter des clips |
| `member` | membre simple : voit la vie de l'organisation |

*`org_members.role` reste un `text` avec CHECK élargi en migration (pas de
nouvelle table) : owner, admin, manager, coach, analyst, media, member.*

### Compétition (ligue, coupe, tournoi, navétanes, série amicale)
| Rôle | Sens |
|---|---|
| `organizer` | propriétaire de la compétition ; crée d'autres staff, supprime |
| `admin` | administration : calendrier, inscriptions, phases, groupes |
| `commissioner` | arbitrage sportif : éligibilité, litiges, classements, sanctions |
| `referee` | arbitre : validation des événements et du score officiel |
| `scorer` | marqueur : saisie du score en direct (bouton But) |
| `camera_operator` | filmeur : déclare et suit les captations des matchs de la compétition |
| `media` | publie les contenus de la compétition (affiches, clips validés) |

*Une compétition peut exister **sans organisation** (décision D) : son créateur
devient `organizer` par déclencheur à l'insertion.*

### Équipe — `team_members.roles text[]` (décision A, ADR-004)
| Rôle | Sens |
|---|---|
| `manager` | gère effectif, compositions, invitations de l'équipe |
| `captain` | compose, saisit le score au bord du terrain ; **un seul par équipe** (index unique partiel) |
| `coach` | compose, lit les performances |
| `staff` | assiste (soigneur, intendance…) : lecture de la vie de l'équipe |
| *(joueur)* | **pas un rôle** : `roles = '{}'` = joueur simple |

*`match_lineups.is_captain` désigne le capitaine **du match** (un seul par
équipe et par match, index unique partiel) — distinct du capitaine d'équipe.*

### Match — table `match_staff`
| Rôle | Sens |
|---|---|
| `recorder` | filme ce match (déclaré par la captation) |
| `scorer` | saisit les événements manuels sur ce match |
| `referee` | valide les événements et le score de ce match |
| *(joueurs)* | via `match_lineups` — jamais via un rôle à accorder |

*Le staff de match est souvent extérieur aux équipes (principe n°3) → table
dédiée, pas de colonne sur une appartenance qui n'existe peut-être pas.*

### Terrain (futur — conception seulement, ADR-003)
`venue_owner`, `venue_manager`, `venue_staff`. **Rien en base au sprint 2.**

---

## 3. Matrice capacités × rôles

Capacités évaluées **au nom de la portée** (créer un match personnel reste
ouvert à tout compte vérifié — c'est le cœur du produit).
Lecture : ✓ = accordé · — = refusé · (✓) = avec restriction indiquée.

### Portée organisation

| Capacité | owner | admin | manager | coach | analyst | media | member |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Créer un match au nom de l'org | ✓ | ✓ | ✓ | — | — | — | — |
| Filmer (déclarer une captation) | ✓ | ✓ | ✓ | ✓ | — | ✓ | — |
| Saisir le score d'un match de l'org | ✓ | ✓ | ✓ | ✓ | — | — | — |
| Valider un but / un événement | ✓ | ✓ | — | — | — | — | — |
| Composer une équipe (lineup) | ✓ | ✓ | ✓ | ✓ | — | — | — |
| Inviter | ✓ | ✓ | ✓ | (✓) member seul | — | — | — |
| Inscrire une équipe à une compétition | ✓ | ✓ | ✓ | — | — | — | — |
| Publier un match (sous réserve mineurs) | ✓ | ✓ | — | — | — | — | — |
| Exporter les données | ✓ | ✓ | — | — | ✓ | — | — |
| Voir les mineurs (données identifiantes) | ✓ | ✓ | — | (✓) ses équipes | — | — | — |
| Gérer les clés API (provider_keys) | ✓ | ✓ | — | — | — | — | — |
| Acheter des crédits | ✓ | ✓ | — | — | — | — | — |
| Supprimer (org, équipes, matchs → `deleted_at`) | ✓ | (✓) hors org | — | — | — | — | — |

### Portée compétition

| Capacité | organizer | admin | commissioner | referee | scorer | camera_operator | media |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Créer un match (calendrier) | ✓ | ✓ | — | — | — | — | — |
| Filmer un match de la compétition | ✓ | ✓ | — | — | — | ✓ | — |
| Saisir le score | ✓ | ✓ | — | — | ✓ | — | — |
| Valider un but / score officiel | ✓ | — | ✓ | ✓ | — | — | — |
| Inscrire / radier une équipe | ✓ | ✓ | ✓ | — | — | — | — |
| Inviter | ✓ | ✓ | (✓) referee/scorer seul | — | — | — | — |
| Publier les contenus de la compétition | ✓ | — | — | — | — | — | ✓ |
| Exporter les données | ✓ | ✓ | ✓ | — | — | — | — |
| Voir les mineurs alignés | ✓ | ✓ | ✓ | (✓) ses matchs | — | — | — |
| Supprimer la compétition (`deleted_at`) | ✓ | — | — | — | — | — | — |

*Héritage (décision D) : owner/admin de l'organisation propriétaire héritent
des capacités organizer/admin sur cette compétition.*

### Portée équipe

| Capacité | manager | captain | coach | staff | joueur (membre) |
|---|:-:|:-:|:-:|:-:|:-:|
| Composer l'équipe pour un match | ✓ | ✓ | ✓ | — | — |
| Saisir le score au bord du terrain | ✓ | ✓ | — | — | — |
| Inviter un joueur | ✓ | ✓ | — | — | — |
| Lire les stats de l'équipe et des coéquipiers | ✓ | ✓ | ✓ | — | (✓) sauf données identifiantes des mineurs |
| Exporter les données de l'équipe | ✓ | — | ✓ | — | — |

*(décision F : le joueur lit les stats collectives et celles de ses
coéquipiers, hors données identifiantes des mineurs.)*

### Portée match

| Capacité | recorder | scorer | referee | joueur aligné |
|---|:-:|:-:|:-:|:-:|
| Déclarer / suivre la captation | ✓ | — | — | — |
| Saisir un événement manuel | — | ✓ | ✓ | — |
| Valider un événement automatique | — | ✓ | ✓ | — |
| Lire le match privé | ✓ | ✓ | ✓ | ✓ (principe n°3) |
| Lire SES stats / SES clips | ✓ | ✓ | ✓ | ✓ (principe n°3) |

### Score : hiérarchie et confirmation (décision B)

| Situation | Qui saisit | Qualité initiale | Qui valide |
|---|---|---|---|
| Match de compétition | scorer de la compétition | — | referee / commissioner / organizer → `validated` |
| Match d'organisation | coach / manager / admin | `manual` | owner / admin (≠ saisisseur) → `validated` |
| Capitaine au bord du terrain | captain | `assisted` (proposition) | referee/commissioner (compétition) ou capitaine adverse (amical) |
| Match amical | capitaines | `assisted` | **les deux capitaines** (un de chaque côté) → `validated` via `match_score_confirmations` |

Règles absolues :
1. Priorité affichée : `validated > manual > assisted > auto` — un score
   validé n'est jamais écrasé par une source de confiance inférieure.
2. **Jamais valider sa propre saisie** : `matches.score_set_by` enregistre
   l'auteur ; le validateur doit être différent.
3. Les fonctions `add_manual_event` / `undo_last_manual_event` (migration 0005)
   sont redéfinies en 0007+ sur `has_role` : scorer/referee du match,
   scorer/referee/commissioner de la compétition, ou droits d'écriture de l'org.

### Portée plateforme

| Capacité | super_admin (mode admin) | support (session) | moderator |
|---|:-:|:-:|:-:|
| Lire toute entité | ✓ journalisé | ✓ lecture seule, journalisé | — |
| Modifier / supprimer toute entité | ✓ journalisé | — | — |
| Masquer un contenu public signalé | ✓ | — | ✓ |
| Publier un match avec mineur non consenti | **— (bloqué par le déclencheur, comme tous)** | — | — |
| Créer un super_admin | ✓ **par script uniquement, jamais depuis l'interface** | — | — |

### Mineurs (décision G)

| Capacité | mineur lui-même | représentant légal | autres |
|---|:-:|:-:|:-:|
| Voir ses données identifiantes | ✓ | ✓ (celles de l'enfant) | selon matrices ci-dessus |
| Révoquer le consentement | — | ✓ | — |

Lien en base : `profile_guardians(profile_id, guardian_id)`. Un profil mineur
peut avoir plusieurs représentants ; un représentant suit plusieurs enfants.

---

## 4. Règles d'escalade — deux contrôles cumulatifs (décision C)

Une invitation n'est émise que si **les deux** contrôles passent :

1. **Contrôle de capacité** : l'émetteur a la ligne « Inviter » cochée dans la
   matrice de sa portée, **pour ce rôle cible précisément**. Exemples :
   coach (org) → `member` seul ; commissioner (compétition) → `referee`/`scorer`
   seul ; media → **rien**. Un media de compétition invitant un scorer est
   refusé au contrôle 1, même si le contrôle 2 passerait.
2. **Contrôle de niveau** : `role_level(cible) <= role_level(émetteur)` sur la
   même portée, via la fonction `role_level(scope_type, role)`.

Règles additionnelles :

1. On n'invite que sur la **même portée** que celle où l'on détient son rôle.
2. Seul un `owner` crée un autre `owner` (organisation). Seul un `organizer`
   crée un autre `organizer` (compétition).
3. Seul un `super_admin` crée un `super_admin`, et **uniquement par script**
   (`scripts/bootstrap-admin.ts`), jamais depuis l'interface.
4. Toute invitation est journalisée (émetteur, portée, rôle, jeton haché,
   expiration, révocation, utilisations).
5. Ordre des rôles par portée (niveaux décroissants) :
   - organisation : owner > admin > manager > coach > analyst = media > member
   - compétition : organizer > admin > commissioner > referee = scorer = camera_operator = media
   - équipe : manager > captain > coach > staff

---

## 5. Décisions validées A–G (point d'arrêt A, 30/11/2025)

- **A — Rôles d'équipe en `text[]`, droits = UNION.** Pas de « rôle le plus
  haut ». `roles = '{}'` = joueur simple. Unicité : un seul `captain` par
  équipe (index unique partiel sur `team_members`) ; un seul capitaine de match
  par équipe et par match (`match_lineups.is_captain` + index unique partiel).
- **B — Score : validated > manual > assisted > auto.** Capitaine/manager
  propose (`assisted`), scorer de compétition saisit,
  referee/commissioner/organizer valide. Jamais valider sa propre saisie
  (`matches.score_set_by`). Amical : `validated` quand un capitaine de **chaque**
  côté confirme (`match_score_confirmations`).
- **C — Escalade = 2 contrôles cumulatifs** (capacité matrice + niveau).
- **D — Héritage org → compétition** calculé dans `has_role`. Compétition sans
  organisation possible : le créateur devient `organizer` par déclencheur.
  La politique `competitions_write_admin` (0002), qui exigeait
  `org_id is not null`, est corrigée (drop/recreate) en 0007+.
- **E — Suppression logique** : `deleted_at` sur matches, competitions,
  organizations, teams. Un match de compétition supprimé passe au statut
  `cancelled` (élargissement du CHECK `matches.status`) : il reste au
  calendrier mais sort du classement. Vaut aussi pour le mode admin.
- **F — Stats d'équipe lisibles par le joueur membre** (siennes + coéquipiers),
  hors données identifiantes des mineurs.
- **G — Représentant légal** : table `profile_guardians` ; le représentant voit
  les données de l'enfant et révoque son consentement.

---

## 6. Conséquences pour le schéma (phase B — migrations 0007 à 0010)

- `platform_roles(profile_id, role)` + `admin_sessions(profile_id, kind, expires_at)`
  + RPC `enable_admin_mode()` / `admin_mode_active()` / `support_mode_active()`
  / `disable_admin_mode()` ; chaque activation dans `audit_log`.
- `has_role(scope_type, scope_id, roles[])` unique, security definer,
  search_path figé, avec héritage org → compétition.
- Élargissement du CHECK `org_members.role` (+ manager, + media).
- `team_members.roles text[]` (défaut `'{}'`), index unique partiel capitaine ;
  `match_lineups.is_captain` + index unique partiel.
- `competition_staff`, `match_staff`, `profile_guardians`.
- Compétitions : type (league/cup/tournament/navetanes/friendly_series), saison,
  phases, groupes, `competition_teams` (statuts), éligibilité paramétrable
  (un joueur = une équipe par compétition), vue `standings` calculée
  (les matchs `cancelled` en sont exclus).
- `matches.score_set_by`, `match_score_confirmations`, CHECK `matches.status`
  élargi (+ `cancelled`), `deleted_at` × 4 tables, `can_read_match` /
  `can_write_match` redéfinies (create or replace) avec `deleted_at is null`.
- `invitations` (jeton **haché**, portée, rôle, émetteur, destinataire optionnel,
  max_uses, used_count, expires_at, revoked_at) + RPC `create_invitation` /
  `accept_invitation` security definer, journalisées.
- Politiques : ajout de `admin_mode_active()` (for all) et
  `support_mode_active()` (for select) sur les tables existantes ; select
  admin+support sur `audit_log`.
- Terrains : **rien en base** — conception uniquement dans ADR-003.
- RLS activée sur toutes les nouvelles tables ; fonctions en
  `security definer set search_path = ''`.

### Tests requis (`tests/rls-roles.spec.ts`, nouveau fichier)

Refusés : super admin hors mode (= tiers) ; mode expiré ; invitation
expirée / révoquée / épuisée ; coach invitant un owner ; manager lisant des
équipes privées concurrentes d'une même compétition ; media de compétition
invitant un scorer (contrôle 1).
Autorisé : super admin en mode admin.
Un test minimum par décision A–G : 2e capitaine refusé + union
manager ∩ captain (A) ; capitaine propose `assisted`, validation de sa propre
saisie refusée, amical validé à deux capitaines (B) ; owner d'org hérite
organizer, compétition sans org créable (D) ; delete → `deleted_at`, match de
compétition → `cancelled` et hors standings (E) ; joueur lit les stats d'un
coéquipier non mineur (F) ; représentant lit et révoque (G).
**Les 33 tests de `tests/rls.spec.ts` restent verts** — attention aux
`create or replace` de `can_read_match` / `can_write_match`.
