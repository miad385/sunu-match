# PROMPT DU PROCHAIN CYCLE — à coller tel quel au constructeur (Kimi ou GPT)

> Écrit par Claude. Il fonctionne avec n'importe quel constructeur qui a accès au
> dossier du projet. Il remplace le précédent à chaque cycle.

```
RELAIS SUNU MATCH — CYCLE C5 « ANALYSE AUTOMATIQUE (INGESTION) » — Kimi ou GPT

Tu es le CONSTRUCTEUR. Claude a contrôlé C4, et le sprint 2 est fusionné dans
main (PR #2, D-15). Objectif de C5 : quand une vidéo est entièrement envoyée,
l'ingestion se lance toute seule. Elle produit un aperçu lisible par TOUTE
l'équipe du match. Le tout SANS AUCUNE DÉPENSE (D-16) : le worker tourne sur ce
PC, pas dans le nuage.
Dossier de travail : C:\dev\sunu-match.

══ ÉTAPE 0 — DÉMARRAGE STANDARD (RELAIS.md §5) ══
1. git fetch origin. Dernier commit de origin/main attendu :
   « relais: prompt C5 », écrit par Claude. Sinon : ARRÊTE-TOI.
2. git checkout main, git pull --ff-only, puis git checkout -b c5-ingestion.
   Les cycles partent désormais de main. sprint-2-roles est clos : n'y pousse
   plus rien.
3. Lis PASSATION.md, DECISIONS.md (D-01 à D-16, acquises) et ECARTS.md
   (ouverts : E-004, E-026, E-027, E-028).
4. Plan court (20 lignes au plus) dans le commit « relais: reprise du cycle C5 »,
   puis exécution sans attendre.

══ ÉTAPE 1 — MISE EN FILE AUTOMATIQUE ══
a) Migration NOUVELLE 0016 (autorisée pour ce cycle, AUCUNE migration existante
   modifiée). Un seul job « ingest » actif par enregistrement : index unique
   partiel sur jobs(recording_id, type) pour les statuts queued et running.
   Écris d'abord un test qui prouve le doublon possible sur le code actuel.
b) Côté client, Record.tsx, pour la captation ET pour l'import : quand le
   dernier segment est envoyé et que recordings.status passe à « uploaded »,
   appelle rpc('enqueue_job', { p_match_id, p_type: 'ingest', p_recording_id }).
   Un doublon refusé par l'index n'est pas une erreur pour l'utilisateur.
   Un segment encore en file locale (hors ligne) → la mise en file attend
   l'envoi complet.
c) Applique 0016 (supabase db push), puis node scripts/relais-check.mjs
   --update-lock. Mets la sortie de « supabase migration list » dans le rapport.

══ ÉTAPE 2 — WORKER LOCAL ══
Nouvelle commande : python -m eav.cli work [--once] [--poll-seconds 10]
- claim_next_job(p_provider => 'local') avec la clé service_role, lue dans .env
  et jamais affichée.
- Télécharge les segments du job (bucket « segments ») dans un dossier
  temporaire, puis lance run_ingest SANS HLS.
- Dépose dans le bucket « proxies », sous <match_id>/<recording_id>/ :
  proxy.mp4, les vignettes et highlights_candidates.json. Les chemins doivent
  commencer par match_id : la politique de lecture du bucket en dépend
  (can_read_match).
- recordings : proxy_uri, status = 'ready', duration_ms ; complete_job avec un
  coût de 0 et la durée de calcul réelle.
- E-028 : si proxy.mp4 dépasse 50 Mo, fail_job avec un message explicite,
  status = 'failed'. Les segments et la lecture brute restent intacts : on
  ne supprime jamais un segment.
- Toute autre erreur : fail_job, status = 'failed', message lisible. Le worker
  ne s'arrête pas pour autant en mode boucle.
- Ne modifie pas run_ingest. Les 42 tests worker existants restent verts.
- Tests pytest : Supabase et le stockage simulés, sur une vidéo synthétique
  générée par le test (aucun binaire dans Git). Couvre le succès, le proxy trop
  lourd et un segment manquant.

══ ÉTAPE 3 — LECTURE POUR TOUTE L'ÉQUIPE ══
a) Match.tsx, ordre de priorité :
   1. proxy (URL signée du bucket « proxies », 1 h), lisible par quiconque
      peut lire le match : joueurs et coéquipiers compris ;
   2. lecture brute (D-13), pour les responsables ;
   3. sinon, le message adapté au statut.
b) Statuts affichés :
   - uploaded → « Vidéo reçue, en attente d'analyse » ;
   - ingesting ou job running → « Analyse en cours » ;
   - ready → aperçu + pics sonores en marqueurs mm:ss cliquables ;
   - failed → message, et la lecture brute reste proposée aux responsables.
   Le worker passe recordings.status à 'ingesting' au début du job.
c) E-026 : le sondage s'arrête quand le statut est ready ou failed (ou passe
   par Realtime).
d) Tests contre la vraie base, sur des comptes synthétiques préfixés : URL
   signée du proxy ACCORDÉE au propriétaire et au joueur aligné, REFUSÉE à un
   compte sans lien. N'en retire aucun.

══ ÉTAPE 4 — BOUT EN BOUT ET MESURE ══
1. Avec un compte synthétique : crée un match, envoie une vidéo synthétique de
   2 min 10 (3 segments), lance « eav.cli work --once ». Vérifie, preuves dans
   le rapport :
   - job done ;
   - recordings.status = ready ;
   - URL signée du proxy accordée au joueur aligné.
2. Dans docs/bench.md, mesure le temps de calcul par minute de vidéo. Cette
   valeur servira à chiffrer C6 en $ HT.
3. AUCUN import de la vidéo SN Boys sur la plateforme (D-11).

══ ÉTAPE 5 — AUTOCONTRÔLE, PASSATION, PR, PRÉVIEW ══
1. node scripts/relais-check.mjs --full : tout doit être vert. M1 doit
   montrer 16 migrations verrouillées.
2. PASSATION.md, JOURNAL.md (ligne « C5 ») et ECARTS.md (E-026 RÉSOLU ;
   E-028 : le volet C5 RÉSOLU, le volet du vrai match reste OUVERT).
3. Dernier commit : « relais: passation cycle C5 », push de c5-ingestion.
4. Ouvre la PR c5-ingestion → main. NE LA FUSIONNE PAS.
5. Préview : netlify deploy --alias c5-<sha court> (déploiement de branche,
   JAMAIS --prod). Mets l'URL et l'état « ready » dans le rapport.
6. docs/worker/LANCER-LE-WORKER.md : comment Miad lance le worker sur son PC,
   en 3 commandes au plus, et comment il l'arrête.

══ HORS PÉRIMÈTRE C5 (ne pas commencer) ══
- Détection des joueurs, suivi, statistiques (GPU), HLS, R2.
- Déploiement Modal : tu peux préparer modal_app.py pour appeler la même
  fonction que « work --once », mais tu ne déploies rien et ne crées aucun
  compte.
- Mise en production (D-14).

══ POINTS D'ARRÊT ══
Mise en production · toute dépense ou création de compte · SSO Netlify ·
suppression de données réelles · migration autre que 0016 · modification d'une
migration verrouillée · conflit de fusion · SHA de départ inattendu · même
erreur 3 fois.

══ RAPPORT ══
Format docs/relais/MODELE-RAPPORT.md, avec les 10 sections. La section 4
contient la sortie COMPLÈTE de relais-check --full et les preuves de l'étape 4.
Termine par « À TESTER PAR MIAD » : 5 actions au plus, avec l'URL de la préview
C5. Au minimum :
- lancer le worker sur son PC (renvoi au doc de l'étape 5.6) ;
- filmer 2 min à la webcam → l'aperçu apparaît tout seul, avec les marqueurs ;
- ouvrir le même match avec un compte joueur de démonstration → l'aperçu est
  lisible.
```
