# REGISTRE DES DÉCISIONS DE MIAD

> Les décisions consignées ici sont **acquises** : un constructeur ne les
> rediscute pas et les applique. Pour revenir sur l'une d'elles, il faut une
> nouvelle décision de Miad, ajoutée ici en nouvelle ligne : on ne réécrit
> jamais une ligne passée.
>
> **Délégation du 01/12/2026, 00 h 23** : Miad a délégué à Claude les décisions
> qui le concernent (« prendre la meilleure décision directement »). Claude
> tranche, avec une règle : aucune dépense, aucune mise en production, aucune
> suppression de données réelles sans geste explicite de Miad. Sont réservés à
> Miad les seuls gestes physiques qui exigent son identité : son compte Google,
> un moyen de paiement.

| ID | Date | Sujet | Décision | Raison | Réversible |
|----|------|-------|----------|--------|------------|
| D-01 | 01/12 | Branche `sprint-1b-exec` (E-005) | **Supprimer.** Exécution par le constructeur : le garde-fou de la session Claude refuse les suppressions distantes | Preuve vérifiée par Claude : arbre `2a1931d` identique à celui de `main @ bfe36f0`. Le squash explique l'absence de lien d'ascendance. Rien n'est perdu | Oui, depuis la PR #1 sur GitHub |
| D-02 | 01/12 | Connexion par SMS | **Reportée après la V1.** Pas de fournisseur SMS, pas de dépense. Connexion par Google et par lien magique. Le téléphone reste un champ déclaratif du profil, non vérifié, jamais un identifiant de connexion | Coût récurrent à chaque connexion, alors que Google et l'e-mail couvrent les tests et le lancement. Les invitations partent par WhatsApp sans OTP | Oui |
| D-03 | 01/12 | SSO de l'équipe Netlify | **Conservé** jusqu'au premier testeur extérieur. On le règlera alors site par site, avec la liste des sites affectés | Miad est membre de l'équipe, il accède aux préviews. Ouvrir maintenant n'apporte rien et touche peut-être d'autres sites | Oui |
| D-04 | 01/12 | Dépôt dans OneDrive (E-003) | **Migration vers `C:\dev\sunu-match`**, faite par le constructeur à la fin du cycle C3 : nouveau clone, copie vérifiée de `.env` et `data/`. **Aucune suppression** dans l'ancien dossier | Risque de corruption de Git, et synchronisation de la vidéo de personnes réelles vers le cloud de Microsoft | Oui |
| D-05 | 01/12 | Vidéo SN Boys d'origine (E-007) | **Conservée** à sa place. Copie dans le nouveau dossier, avec empreinte SHA-256 identique vérifiée. Son retrait de OneDrive reste un geste manuel de Miad, sans urgence | Une donnée source ne s'efface jamais tant qu'une copie vérifiée n'existe pas | Oui |
| D-06 | 01/12 | Passage en Supabase Pro (E-008) | **Pas maintenant.** Seulement au premier test d'upload d'un vrai match depuis un téléphone | 25 $ HT/mois sans usage tant qu'on ne dépasse pas 50 Mo par fichier | Oui |
| D-07 | 01/12 | Client OAuth Google (E-006) | **À créer par Miad lui-même**, et l'ID et le secret sont **saisis directement par Miad dans le tableau de bord Supabase** (Authentication → Providers → Google), **jamais collés dans une conversation d'IA**. Procédure : `docs/10-authentification.md` | Seul geste qui exige son compte Google. Un secret qui transite par un chat est un secret compromis | Oui (révocable dans Google Cloud) |
| D-08 | 01/12 | Tests RLS en CI sans variables Supabase | **Accepté jusqu'au lancement public** (E-012). Compensé par `relais-check --full`, obligatoire à chaque cycle, qui exécute les tests RLS contre la vraie base. Avant le lancement : projet Supabase de test dédié et secrets en CI | Mettre la clé `service_role` de la future production dans la CI pour tester serait le mauvais compromis | Oui |
| D-09 | 01/12 | Dimensions du terrain SN Boys | **105 × 68 m, marquées « estimées »**, tant que Miad ne fournit pas les vraies | Les mesures de distance seront fausses à l'échelle près ; les horodatages des pics sonores, qui sont l'objet du test, n'en dépendent pas | Oui |
| D-10 | 01/12 | Captation au-delà de 50 Mo (E-020) | **Segments de 60 s en offre Free**, au lieu de passer Pro maintenant. La durée devient un paramètre (`VITE_SEGMENT_SECONDS`, 60 par défaut) | Même résultat pour l'utilisateur, zéro dépense. D-06 tient toujours : Pro seulement quand un vrai match l'exige | Oui |
| D-11 | 01/12 | Vidéo SN Boys sur la plateforme | **Reste locale** pour l'instant. Si elle est importée, ce sera au cycle du pipeline dans le nuage, en visibilité **Privé**, jamais dans le bucket public des clips ni chez une IA tierce | Personnes réelles filmées ; le test d'analyse se fait très bien en local (`proxy.mp4`) | Oui |
| D-12 | 01/12 | Fusion de la PR #2 (sprint 2) | **Après C4**, une fois E-019 corrigé et contrôlé par Claude. La fusion dans `main` déploie la production : c'est **un geste de Miad**, pas d'un constructeur | Ne pas mettre en production un écran Espaces qui affiche les rôles des autres | Oui |
| D-13 | 01/12 | Qui peut revoir la vidéo brute (`segments`) | **Ceux qui gèrent le match**, selon la règle déjà en base (`can_write_match`) : le filmeur propriétaire, les administrateurs de l'organisation propriétaire (ex. l'ODCAV pour un match de navétanes) et l'organisateur, l'admin ou le commissaire de la compétition. **Pas** les joueurs, les coéquipiers ni le public : ils verront la vidéo analysée et les clips quand le pipeline existera. **Aucune migration** | Un organisateur doit pouvoir contrôler les images de ses matchs ; la vidéo brute filme des personnes réelles et n'a pas à circuler au-delà des responsables | Oui |
