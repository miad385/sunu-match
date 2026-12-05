# ADR 009 — Recalage proposé et aperçu des rôles

## Contexte

Les contrôles vidéo natifs du Studio étaient recouverts par la surimpression. Le parcours de configuration imposait des repères, même sur un terrain peint entièrement visible. Le super administrateur doit pouvoir revoir les parcours de l’Alpha sur un match fictif.

## Options

- Confier automatiquement une largeur, une longueur et une homographie à toute vidéo de football. Écarté pour les terrains variables et les cadrages partiels.
- Imposer des repères saisis même sur un terrain entièrement lisible. Écarté pour la friction avant l’analyse.
- Proposer les lignes et les coins avec vérification géométrique, avec une voie manuelle et une voie indicative. Présenter les rôles sur un scénario fictif contrôlé par l’administration existante.

## Décision

- Le canvas du lecteur laisse passer les interactions et le suivi est activable. Le lecteur ne redessine plus en boucle pendant une pause. Le Studio sert le lecteur courant aux analyses archivées compatibles.
- À l’étape du recalage, le Studio examine jusqu’à six images de l’aperçu. Il repère les lignes suggérées à proximité de la pelouse et compare les coins possibles au gabarit fourni, dont les marquages intérieurs. La proposition est acceptée par l’utilisateur, contrôlée côté serveur et notée `auto`. Le moteur de calibration décide ensuite image par image. Les mesures restent indisponibles quand les preuves sont insuffisantes.
- Le chemin `/admin?vue=roles` est sous le contrôle de la console super administrateur. Le choix du rôle modifie la démonstration locale, sans changer les droits du compte ni envoyer d’action métier. Les rôles après l’Alpha portent un libellé explicite.

## Conséquences

- Le gabarit dépend des dimensions sélectionnées. Le score de concordance de la proposition ne remplace pas le taux de calibration des résultats.
- Le mode indicatif conserve la vidéo et le suivi. Un terrain partiellement filmé peut demander une série de repères ou plusieurs instants si la caméra se déplace.
- Les PDF communaux utilisent les vidéos de démonstration déjà utilisées dans le projet. Les images de ces PDF ne désignent pas les terrains qui seront choisis pour le pilote.
