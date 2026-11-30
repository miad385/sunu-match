# 09 — Rôles et permissions (matrice de référence)

**Statut :** proposition — en attente de validation (point d'arrêt A du mandat sprint 2).
Toute migration 0007+ implémente ce document, pas l'inverse : c'est la matrice qui fait foi.

---

## 1. Principes

1. **Un rôle est toujours attaché à une portée** : plateforme, organisation,
   compétition, équipe, match, terrain (futur). Il n'existe pas de rôle « en l'air ».
2. **Une personne cumule N rôles sur N portées.** Le même profil peut être owner
   d'un club, joueur dans deux équipes adverses d'un week-end à l'autre
   (principe produit n°3), et arbitre sur une coupe.
3. **Le joueur est le profil lui-même** : être joueur n'est pas un rôle à accorder.
   C'est l'appartenance (team_members) ou l'alignement (match_lineups) qui le dit.
4. **Le super admin n'est pas un contournement permanent.** C'est un *mode admin*
   explicite : désactivé par défaut, session de 2 h maximum, activée par RPC,
   **chaque activation écrite dans `audit_log`**. Hors mode admin, la RLS
   s'applique au super admin comme à tout le monde — il est un tiers.
5. Les politiques ajoutent `or public.admin_mode_active()`, **jamais**
   `or public.is_super_admin()`. Le mode support suit le même mécanisme,
   en lecture seule.
6. Une fonction unique `has_role(p_scope_type, p_scope_id, p_roles text[])` sert
   de base à toutes les politiques : aucune logique de rôle dupliquée par table.
7. **La protection des mineurs s'applique aussi au mode admin** : le déclencheur
   `trg_minor_consent` bloque la publication d'un match alignant un mineur sans
   consentement, quels que soient les droits de l'appelant.
8. La visibilité « voir les mineurs » (données identifiantes) est une capacité
   à part entière, restreinte par défaut.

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

*Note : `org_members.role` est déjà un `text` avec CHECK — l'extension se fait
par élargissement du CHECK en migration, pas par nouvelle table.*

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

### Équipe
| Rôle | Sens |
|---|---|
| `manager` | gère effectif, compositions, invitations de l'équipe |
| `captain` | compose, saisit le score au bord du terrain |
| `coach` | compose, lit les performances |
| `staff` | assiste (soigneur, intendance…) : lecture de la vie de l'équipe |
| *(joueur)* | **pas un rôle** : c'est la ligne `team_members` elle-même |

### Match
| Rôle | Sens |
|---|---|
| `recorder` | filme ce match (déclaré par la captation) |
| `scorer` | saisit les événements manuels sur ce match |
| `referee` | valide les événements et le score de ce match |
| *(joueurs)* | via `match_lineups` — jamais via un rôle à accorder |

*Note : le staff de match est souvent extérieur aux équipes (principe n°3,
équipes ad hoc) → table dédiée `match_staff`, pas de colonne sur une
appartenance d'équipe qui n'existe peut-être pas.*

### Terrain (futur — conception seulement, ADR-003)
`venue_owner`, `venue_manager`, `venue_staff`. Rien en base aujourd'hui.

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
| Inviter (rôle ≤ au sien) | ✓ | ✓ | ✓ | (✓) member seul | — | — | — |
| Inscrire une équipe à une compétition | ✓ | ✓ | ✓ | — | — | — | — |
| Publier un match (sous réserve mineurs) | ✓ | ✓ | — | — | — | — | — |
| Exporter les données | ✓ | ✓ | — | — | ✓ | — | — |
| Voir les mineurs (données identifiantes) | ✓ | ✓ | — | (✓) ses équipes | — | — | — |
| Gérer les clés API (provider_keys) | ✓ | ✓ | — | — | — | — | — |
| Acheter des crédits | ✓ | ✓ | — | — | — | — | — |
| Supprimer (org, équipes, matchs) | ✓ | (✓) hors org | — | — | — | — | — |

### Portée compétition

| Capacité | organizer | admin | commissioner | referee | scorer | camera_operator | media |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Créer un match (calendrier) | ✓ | ✓ | — | — | — | — | — |
| Filmer un match de la compétition | ✓ | ✓ | — | — | — | ✓ | — |
| Saisir le score | ✓ | ✓ | — | — | ✓ | — | — |
| Valider un but / score officiel | ✓ | — | ✓ | ✓ | — | — | — |
| Inscrire / radier une équipe | ✓ | ✓ | ✓ | — | — | — | — |
| Inviter (rôle ≤ au sien) | ✓ | ✓ | (✓) referee/scorer | — | — | — | — |
| Publier les contenus de la compétition | ✓ | — | — | — | — | — | ✓ |
| Exporter les données | ✓ | ✓ | ✓ | — | — | — | — |
| Voir les mineurs alignés | ✓ | ✓ | ✓ | (✓) ses matchs | — | — | — |
| Supprimer la compétition | ✓ | — | — | — | — | — | — |

### Portée équipe

| Capacité | manager | captain | coach | staff | joueur (membre) |
|---|:-:|:-:|:-:|:-:|:-:|
| Composer l'équipe pour un match | ✓ | ✓ | ✓ | — | — |
| Saisir le score au bord du terrain | ✓ | ✓ | — | — | — |
| Inviter un joueur | ✓ | ✓ | — | — | — |
| Lire les stats de l'équipe | ✓ | ✓ | ✓ | — | (✓) les siennes |
| Exporter les données de l'équipe | ✓ | — | ✓ | — | — |

### Portée match

| Capacité | recorder | scorer | referee | joueur aligné |
|---|:-:|:-:|:-:|:-:|
| Déclarer / suivre la captation | ✓ | — | — | — |
| Saisir un événement manuel | — | ✓ | ✓ | — |
| Valider un événement automatique | — | ✓ | ✓ | — |
| Lire le match privé | ✓ | ✓ | ✓ | ✓ (règle n°3) |
| Lire SES stats / SES clips | ✓ | ✓ | ✓ | ✓ (règle n°3) |

### Portée plateforme

| Capacité | super_admin (mode admin) | support (session) | moderator |
|---|:-:|:-:|:-:|
| Lire toute entité | ✓ journalisé | ✓ lecture seule, journalisé | — |
| Modifier / supprimer toute entité | ✓ journalisé | — | — |
| Masquer un contenu public signalé | ✓ | — | ✓ |
| Publier un match avec mineur non consenti | **— (bloqué par le déclencheur, comme tous)** | — | — |
| Créer un super_admin | ✓ **par script uniquement, jamais depuis l'interface** | — | — |

---

## 4. Règles d'escalade

1. On n'invite qu'à un rôle **inférieur ou égal au sien**, sur la **même portée**.
2. Seul un `owner` crée un autre `owner` (organisation). Seul un `organizer`
   crée un autre `organizer` (compétition).
3. Seul un `super_admin` crée un `super_admin`, et **uniquement par script**
   (`scripts/bootstrap-admin.ts`), jamais depuis l'interface.
4. Toute invitation est journalisée (émetteur, portée, rôle, jeton haché,
   expiration, révocation, utilisations).
5. Ordre des rôles par portée (pour la règle « ≤ au sien ») :
   - organisation : owner > admin > manager > coach > analyst = media > member
   - compétition : organizer > admin > commissioner > referee = scorer = camera_operator = media
   - équipe : manager > captain > coach > staff

---

## 5. Ajustements proposés au modèle du mandat (à valider)

1. **« player » retiré des rôles d'équipe à accorder** — le mandat le dit
   lui-même (le joueur est le profil). La ligne `team_members` suffit ;
   la matrice le note « joueur (membre) » sans case d'octroi.
2. **Staff de match en table dédiée `match_staff`** — un marqueur ou arbitre
   de match n'appartient souvent à aucune des deux équipes (navétanes, équipes
   ad hoc). Une colonne sur `team_members` imposerait une appartenance fictive.
3. **Rôles d'équipe en colonne sur `team_members`** (recommandation pour
   l'ADR dédiée) — une personne a un rôle principal par équipe ; le cas
   « manager ET captain » se résout par le cumul des droits du rôle le plus
   haut (manager > captain), conforme au sprint 1 : simplicité de la RLS.
   Alternative si tu préfères le cumul exact : table dédiée `team_roles`.
4. **Session support = même mécanisme que le mode admin, lecture seule** —
   une seule machinerie (expiration, journal), deux profils de politiques.
5. **Hiérarchie d'escalade chiffrée** (§4.5) pour que la règle « ≤ au sien »
   soit vérifiable en SQL par une simple comparaison d'entiers.

---

## 6. Conséquences pour le schéma (phase B, après validation)

- `platform_roles(profile_id, role)` + sessions `admin_sessions(profile_id, kind, expires_at)`
  + RPC `enable_admin_mode()` / `admin_mode_active()` / `disable_admin_mode()`.
- Élargissement du CHECK `org_members.role`.
- `competition_staff`, `match_staff`, colonne `team_members.role`.
- `has_role(scope_type, scope_id, roles[])`, security definer, search_path figé.
- `invitations` (jeton **haché**, portée, rôle, max_uses, expires_at, revoked_at).
- Compétitions : type, saison, phases, groupes, `competition_teams`, éligibilité,
  vue `standings` calculée.
- Tests RLS étendus : super admin hors mode = tiers ; mode expiré ; invitation
  expirée/révoquée/épuisée ; coach qui invite un owner refusé ; manager qui lit
  les équipes concurrentes privées d'une même compétition refusé ; mode admin
  actif autorisé. Les 33 tests existants restent verts.
