# Consommation de crédits par sprint

| Date | Sprint | Modèle | Tokens in | Tokens out | Coût estimé HT | Ce qui a coûté le plus cher |
|------|--------|--------|-----------|------------|----------------|------------------------------|
|      | 0      |        |           |            |                |                              |
| 2026-11-30 | 1b (partiel : code seulement, base non appliquée) | Kimi Work (agent local) | n/d | n/d | n/d (abonnement local, pas de compteur tokens exposé) | Lecture des 5 migrations (1 122 lignes) pour écrire rls.spec.ts au plus près du schéma |
| 2026-11-30 | 1b-exec (migrations appliquées, 33/33 RLS, seed+purge, 0006, préview Netlify) | Kimi Work (agent local) | n/d | n/d | n/d (abonnement local) + 0 $ côté Supabase/Netlify (offres existantes, aucun achat) | Installation npm (509 paquets) et venv worker ; diagnostics d'accès sans Docker |
| 2026-11-30 | 2 phase B (rôles, compétitions, invitations, scores, mode admin : migrations 0007→0014, 24 tests RLS supplémentaires) | Kimi Work (agent local) | n/d | n/d | n/d (abonnement local) + 0 $ (aucun achat ; conseiller sécurité traité par migration, pas par offre) | Diagnostic du RETURNING invisible au déclencheur (0011→0012) et des DEFAULT PRIVILEGES Supabase (0014) |
| 2026-11-30 | 2 phases C/D/E (auth Google+e-mail, 0015, bootstrap-admin, espaces + tableaux de bord, Inviter/wa.me, bandeau admin, préview Netlify) | Kimi Work (agent local) | n/d | n/d | n/d (abonnement local) + 0 $ (aucun achat) | Correction des types de jointures PostgREST (objet vs tableau) dans roles.ts ; copie vidéo tronquée détectée par ffprobe (moov absent) |
| 2026-12-01 | Relais C4 (Espaces, captation, lecture brute, stabilité et audit npm) | GPT (Codex) | n/d | n/d | Aucun achat ni changement d’offre | Tests Supabase avec des comptes synthétiques et ingestion locale SN Boys sur CPU |
| 2026-12-01 | Relais C5 (enfilement, worker local et aperçu pour l’équipe) | GPT (Codex) | n/d | n/d | Job à 0, aucun achat ni changement d’offre | Essai TUS sur trois segments synthétiques, 8,78 s de calcul CPU |
