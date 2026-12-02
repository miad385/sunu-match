# PROMPT DE LA PISTE EN LIGNE — cycle C12

> Écrit par Claude (D-35, D-38). Deux pistes avancent en parallèle :
> - **piste locale** (logiciel SUNU MATCH Studio) : `C:\dev\sunu-match`, branche
>   `c10-studio`, prompt `PROMPT-SUIVANT.md`, constructeur GPT ;
> - **piste en ligne** (plateforme) : `C:\dev\sunu-match-web`, branche
>   `c12-web`, CE prompt, constructeur Antigravity (ou un autre, libre).
>
> Un constructeur par piste et par dossier. Jamais deux dans le même dossier.

```
RELAIS SUNU MATCH — CYCLE C12 « PLATEFORME EN LIGNE : LES RÉSULTATS D'ANALYSE SUR LA FICHE DU MATCH »

Tu es le CONSTRUCTEUR de la piste EN LIGNE.
- Claude est l'architecte-contrôleur : il vérifie sur GitHub, jamais sur parole.
- Miad décide et juge à l'œil. Il ne code pas.
- Un autre constructeur (GPT) travaille EN MÊME TEMPS sur la piste locale, dans C:\dev\sunu-match.
  Tu ne modifies JAMAIS ce dossier.

══ 0. AVANT TOUT (arrête-toi si un point échoue) ══
1. Crée TON dossier de travail : un « worktree » Git, partagé avec le dépôt mais séparé.
   Exécute ces commandes depuis C:\dev\sunu-match ; elles n'y changent aucun fichier :
     cd C:\dev\sunu-match
     git fetch origin
     $base = git log origin/c10-studio --grep "prompt C12 (D-37, D-38)" -1 --format=%H
     git worktree add C:\dev\sunu-match-web -b c12-web $base
   Puis ouvre ton espace de travail sur C:\dev\sunu-match-web, et UNIQUEMENT sur celui-ci.
   `git rev-parse --show-toplevel` doit répondre C:/dev/sunu-match-web.
   À ne jamais utiliser :
   - C:\dev\sunu-match (piste locale, celle de GPT) ;
   - C:\Users\momoj (dépôt égaré) ;
   - C:\Users\momoj\OneDrive\Desktop\SUNU MATCH (ancienne copie).
2. Prépare le dossier :
   - `npm ci`
   - `Copy-Item C:\dev\sunu-match\.env .env` : copie locale. N'en affiche JAMAIS le contenu et ne le commite jamais.
   - Python du worker, sans carte graphique, identique à la CI :
       py -3.12 -m venv worker\.venv-ci
       .\worker\.venv-ci\Scripts\pip install -e "worker[dev]"
       .\worker\.venv-ci\Scripts\pip install --no-deps supervision==0.32.3 trackers==2.7.1
       .\worker\.venv-ci\Scripts\pip install scipy "pydeprecate<0.16" defusedxml pyyaml tqdm pillow requests rich
3. Lis, dans cet ordre :
   - RELAIS.md et AGENTS.md ;
   - docs/relais/PASSATION.md, DECISIONS.md (D-01 à D-38) et ECARTS.md ;
   - docs/00-ETAT-DU-PROJET.md ;
   - docs/04-sprints.md, partie SPRINT 5 (règles de performance) ;
   - docs/12-roles-et-permissions.md ;
   - docs/adr/006-appartenance-au-match-carte-et-calibration.md ;
   - docs/relais/MODELE-RAPPORT.md.
4. Dans PASSATION.md, remplis la ligne C12 : ton nom, « en cours ».
   Commit « relais: prise du bâton C12 », puis `git push -u origin c12-web`.
5. État de départ, AVANT toute modification. Tout doit être vert :
   - `npm run lint` ;
   - `npm run typecheck` ;
   - `npm run build` ;
   - `npm test`. ICI, les tests RLS contre la vraie base sont AUTORISÉS et OBLIGATOIRES (D-08). Ils créent puis suppriment des comptes synthétiques. D-36 ne vaut que pour la piste locale.
   - `.\worker\.venv-ci\Scripts\python -m pytest worker -q -m "not gpu"`.

══ LE PROJET EN BREF ══
SUNU MATCH (eAfrica Vision) transforme la vidéo d'un match de foot amateur en statistiques, vue tactique 2D, clips et diffusion.
Un seul moteur d'analyse (worker/src/eav) sert deux formes :
- la plateforme en ligne (ta piste) ;
- le logiciel local SUNU MATCH Studio (piste de GPT).

Stack de la plateforme :
- React 18, TS strict, Vite, Tailwind, PWA ;
- Supabase (projet vxhxqqcsumbnazxourqe, Postgres avec RLS, 20 migrations verrouillées) ;
- Netlify (site « sunu-match », déployé par le CLI, jamais relié à Git) ;
- worker Python lancé sur la carte graphique du PC de Miad (D-17), qui prend ses jobs dans la table `jobs`.

PRINCIPE N° 1 : chaque chiffre porte sa confiance et sa source. Sous 0,7, il est gris et marqué « indicatif ». S'il manque, il est affiché « non mesurable ». Jamais un faux chiffre.

══ CE QUI EXISTE EN LIGNE ══
- Connexion Google, rôles, espaces, invitations, mode admin (sprint 2).
- Captation par segments et import (C4).
- Job d'ingestion : aperçu dans le bucket privé `proxies`, plus `summary.json` (C5).
- Job « detect » pris par le worker local de la carte graphique (C6 à C8).
- Cartes du complexe (0020).
- `recording_calibrations` (0020) : repères à un seul instant, 16 au plus, contrôlés par `check_recording_landmarks`.
- src/routes/Match.tsx (578 lignes) : fiche du match, lecture, état des jobs.
- Tables `events` et `player_match_stats`.
- L'énumération `job_type_t` contient déjà 'stats'.

══ CE QUI EXISTE EN LOCAL ET QUE TU RÉUTILISES SANS LE MODIFIER ══
- worker/src/eav/studio/analysis.py : `build_studio(result, …)` produit studio.json. Il contient :
  - les équipes par couleur du torse ;
  - les statistiques d'équipe et par piste, avec leur confiance ;
  - les événements, la possession, les cartes de chaleur ;
  - la qualité des données ;
  - la frise image par image.
- worker/src/eav/studio/static/studio-common.js : statsAt, frameAt, drawPitch2D, drawHeat, fmtValue.
- player.html et rapport.html : le modèle visuel du lecteur et du rapport.
TERRITOIRE DE LA PISTE LOCALE, que tu ne modifies pas :
- worker/src/eav/studio/** ;
- la fonction run_detect (detect_worker.py), qui est en cours de modification par GPT.
Tu les importes et tu les appelles. S'il faut les changer, arrête-toi et demande à Claude.

══ OBJECTIF C12 ══
Sur la fiche du match EN LIGNE, après l'analyse, on retrouve tout ce que montre le Studio local :
- le lecteur avec ses surimpressions ;
- les statistiques en direct ;
- le radar 2D ;
- la frise des événements ;
- le rapport imprimable ;
- la correction des équipes.
On peut aussi poser des repères guidés en ligne, à plusieurs instants.

══ J1 — WORKER : RÉSULTATS PUBLIÉS POUR LE WEB ══
- Dans le traitement du job « detect » (pas dans run_detect), juste après run_detect :
  1. appelle build_studio ;
  2. publie les fichiers web dans le bucket `proxies`, sous {match_id}/{recording_id}/analyse/ :
     - meta.json : schéma 1 ; meta, quality, teams, team_stats, players, events, possession, template_local ;
     - timeline-NNN.json : tranches de 60 s, échantillonnées à 5 Hz, boîtes arrondies à l'entier, 400 Ko au plus par fichier (règle du sprint 5) ;
  3. garde un cache local compact sur le PC du worker (dossier de données du worker, hors Git), pour pouvoir recalculer sans refaire la détection.
- Nouveau traitement du job 'stats' : il recalcule les statistiques après une correction d'équipe, à partir du cache. Sans cache, il relance la détection.
  Il lit les corrections dans la table de J2 et republie meta.json.
- Si aucun mode « détecteur simulé » n'existe pour les essais de bout en bout, ajoute-le, réservé aux tests, par la variable d'environnement EAV_FAKE_DETECTOR=1.
- pytest avec un faux stockage et un détecteur simulé :
  - noms et tailles des fichiers ;
  - échantillonnage à 5 Hz ;
  - correction d'équipe : source « validated ».

══ J2 — BASE : MIGRATION 0021 (ajouts seulement, rien de supprimé) ══
- Table `analysis_team_overrides` :
  - colonnes : recording_id, track_id int, team in ('A','B','autres'), set_by default auth.uid(), set_at ;
  - clé : (recording_id, track_id) ;
  - RLS : lecture par can_read_match, écriture par can_write_match, en passant par l'enregistrement puis le match.
- RPC `set_team_overrides(p_recording_id uuid, p_overrides jsonb)` :
  - elle écrit les corrections, puis met en file un job 'stats' ;
  - elle est journalisée comme les autres RPC sensibles (audit_log) ;
  - elle respecte les droits de 12-roles-et-permissions.md.
- `recording_calibrations` à plusieurs instants (E-050) :
  - un repère peut porter `t_ms` ;
  - 64 points au plus ;
  - la règle D-31 (3 repères avec poste connu, 4 sinon, jamais alignés) est vérifiée PAR INSTANT ;
  - sans `t_ms`, le repère compte pour reference_ms ;
  - nouvelle migration avec `create or replace` de la fonction et changement de la contrainte. 0020 est verrouillée : on n'y touche pas.
- Procédure (comme pour 0020) :
  1. tests RLS sur des comptes synthétiques d'abord ;
  2. `supabase db push` ;
  3. tests verts ;
  4. `relais-check --update-lock`, puis M1 = 21.
- La base est UNIQUE, partagée par la préview et la production. La migration doit donc rester compatible avec le code actuel de main.

══ J3 — WEB : SECTION « ANALYSE » DE LA FICHE DU MATCH ══
- Découpe Match.tsx en composants. Aucune nouvelle dépendance.
- src/lib/analysis.ts : statsAt, frameAt et fmtValue en TypeScript.
  Un test vitest de PARITÉ passe le même jeu de données dans analysis.ts ET dans studio-common.js et exige des résultats identiques. Ainsi, les deux formes ne divergent pas.
- Contenu de la section :
  - lecteur : aperçu par URL signée, plus un canvas pour les boîtes par équipe, le ballon et les étiquettes ;
  - statistiques en direct, cumulées jusqu'à l'instant lu ;
  - radar 2D synchronisé, chargé à la demande ;
  - frise cliquable ;
  - cartes de chaleur ;
  - bandeau QUALITÉ en tête (fiable ou indicatif, part calibrée, méthode) ;
  - correction des équipes, pour ceux qui gèrent le match seulement, par la RPC de J2.
  - Rapport : route /match/:id/rapport, imprimable en PDF depuis le navigateur. La qualité des données vient en premier.
- Les tranches de frise sont chargées autour de la position de lecture, jamais toutes à la fois.
- Tant que l'analyse n'est pas finie : son état et sa progression, jamais un écran vide.
- Performance : premier affichage en moins de 2,5 s, mesuré avec Lighthouse en profil mobile bridé, sur la préview. Aucun JSON de plus de 400 Ko.

══ J4 — REPÈRES GUIDÉS EN LIGNE ══
Pour ceux qui gèrent le match, sur la fiche :
- choix d'un instant ; l'image est prise dans le navigateur, depuis l'aperçu, avec un canvas ;
- on touche les repères nommés, comme à l'étape 3 de setup.html, à plusieurs instants ;
- en ligne pour C12 : 4 repères par instant au moins, et l'aperçu des lignes projetées est calculé dans le navigateur par homographie. Le cas « 3 repères avec poste connu » reste au Studio local pour l'instant (à noter dans le rapport) ;
- enregistrement dans recording_calibrations (méthode landmarks), puis relance de l'analyse par retry_analysis.

══ ESSAIS (D-20 : par toi) ══
1. De bout en bout, avec un compte synthétique (jamais le compte de Miad) et une vidéo synthétique :
   - import ;
   - ingestion par le worker local (.venv-ci, EAV_FAKE_DETECTOR=1) ;
   - detect, puis fichiers web publiés ;
   - section Analyse affichée ;
   - correction d'équipe, job 'stats', stats recalculées ;
   - repères J4 enregistrés, relance.
2. Préview : `netlify deploy --alias c12-<sha7>`. JAMAIS --prod.
   Vérifie dans un navigateur :
   - aucune erreur dans la console ;
   - aucune clé service_role dans le bundle ;
   - temps Lighthouse.
3. Les captures vont dans docs/relais/captures/c12/ (PNG de moins de 300 Ko, aucun visage lisible).

══ INTERDITS (absolus) ══
- Jamais `netlify deploy --prod`, jamais de fusion de PR : la production attend le « go prod » de Miad (D-14).
- Ne touche jamais à C:\dev\sunu-match, à la branche c10-studio, à worker/src/eav/studio/** ni à run_detect.
- Ne modifie aucune migration verrouillée. Une seule nouvelle migration (0021), avec ajouts seulement.
- Secrets :
  - .env n'est jamais affiché ni commité ;
  - service_role reste côté serveur ;
  - n'utilise jamais le compte Google de Miad ;
  - ne tape aucun mot de passe ni code 2FA.
- Aucune vidéo réelle, aucun fichier de data/ dans Git. Aucune vidéo réelle n'est importée sur la plateforme (D-11).
- Pas de reconnaissance faciale.
- Nouvelles dépendances : aucune sans l'accord de Claude. Licences MIT, Apache ou BSD seulement. Jamais Ultralytics/YOLO, jamais rfdetr[plus].
- Ne contourne jamais un refus d'outil ou de sécurité.
- Prix : toujours HT.

══ POINTS D'ARRÊT ══
- Un test vert devient rouge sans explication.
- Une décision ou une règle te semble fausse : dis-le avant de coder.
- Plus de 10 fichiers par jalon : propose un découpage.
- Il faut toucher le territoire de la piste locale, une dépense, une dépendance ou une donnée personnelle.
- Ton crédit ou ta capacité va manquer : pousse ce qui est vert, écris la passation, arrête-toi.

══ FIN DE CYCLE ══
- PASSATION.md : ligne C12, état prouvé, « rendu à Claude ».
- Une ligne C12 dans JOURNAL.md.
- `node scripts/relais-check.mjs --full`, AVEC la base ici. Recopie sa sortie.
- CI verte sur le dernier commit.
- Ouvre la PR c12-web → c10-studio en BROUILLON, avec l'API REST si la CLI échoue. Ne la fusionne pas.
- Rapport au format MODELE-RAPPORT.md. Chiffres recopiés, « déclaré, non vérifié » pour le reste.
- « À TESTER PAR MIAD », 2 actions au plus :
  1. ouvrir la préview sur son téléphone, puis la fiche du match de démonstration, section Analyse ;
  2. imprimer le rapport en PDF.
```
