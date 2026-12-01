# ADR-005 — Clips des matchs non publics servis par URL signée courte durée

## Contexte

Le bucket Storage `clips` est aujourd'hui **public** (migration 0004) : tout
fichier qui y est déposé est lisible par quiconque connaît l'URL. Or le
sprint 2 introduit des matchs **privés** et « par lien » (ADR-001), et les
visibilités d'équipe (`teams.visibility`). Un clip issu d'un match privé ne
doit pas être devinable ni listable. C'est une **faille de confidentialité
latente** : tant qu'aucun clip de match privé n'est produit elle ne mord
pas, mais le pipeline de montage (worker) va commencer à en générer.

Contraintes :

- Le traitement vidéo reste hors des fonctions Netlify (interdit absolu) :
  la signature d'URL doit être faite par Supabase Storage ou une Edge
  Function Deno, pas par un serveur applicatif supplémentaire.
- Dégradation gracieuse : si la signature échoue, on refuse l'accès au clip
  privé, on ne « tombe » jamais vers l'URL publique.
- Aucune reconnaissance faciale ; le droit à l'image reste à valider
  juridiquement avant ouverture publique (voir 00-ETAT §3).

## Options

1. **Un bucket par visibilité** (`clips-public` public, `clips-prive`
   privé). Simple à raisonner, mais un changement de visibilité d'un match
   impose de *déplacer* les fichiers (copie + suppression), donc des
   fenêtres d'incohérence.
2. **Un seul bucket privé + URL signées pour tout**, y compris les matchs
   publics. Uniforme, mais ajoute une signature (latence, dépendance) au
   chemin le plus fréquent — la consultation publique — et casse le
   partage direct de lien de clip public.
3. **Bucket `clips` privé + préfixe `public/` servi par politique, reste
   par URL signée** : les clips de matchs publics restent accessibles
   simplement, les clips de matchs privés/par-lien exigent une URL signée
   courte durée émise après contrôle `can_read_match()`.

## Décision

**Option 3**, en deux temps :

1. **Maintenant (sprint 2, avant tout clip réel)** : ne produire des clips
   que pour des matchs **publics**. Le match SN Boys de la phase F est
   créé en PRIVÉ et ses artefacts d'analyse restent **locaux**
   (`data/out/`), jamais envoyés dans le bucket `clips` public. La faille
   reste documentée ici et dans 00-ETAT tant que le point 2 n'est pas
   livré.
2. **Prochain sprint** : passer le bucket `clips` en privé
   (`update storage.buckets set public = false`), ajouter une politique de
   lecture limitée au préfixe `public/`, et une Edge Function
   `signed-clip-url` qui vérifie `can_read_match(match_id)` puis appelle
   `storage.createSignedUrl` avec une durée ≤ 15 minutes. Le worker
   dépose les clips sous `public/` ou `prive/` selon la visibilité du
   match au moment du montage ; un changement de visibilité ultérieur
   déplace le préfixe (opération rare, acceptée).

## Conséquences

- **Positif** : aucun clip privé ne peut fuiter par le bucket public tant
  que le point 1 tient ; le chemin public reste simple et sans signature.
- **Négatif** : un changement de visibilité d'un match exige de déplacer
  ses clips (coût opérationnel, à journaliser dans `audit_log`).
- **Vigilance** : la durée de 15 min est un compromis partage WhatsApp /
  confidentialité ; la réémission d'une URL est toujours possible tant que
  l'accès au match est valide. Les URL signées ne doivent jamais être
  journalisées en clair dans `audit_log` (journaliser
  match_id + demandeur + expiration, pas l'URL).
