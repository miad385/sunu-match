# Lancer le worker d’ingestion sur Windows

Le worker traite les vidéos déjà envoyées dans Supabase et publie l’aperçu
privé. Dans le clone `C:\dev\sunu-match`, l’environnement Python du worker
et FFmpeg sont déjà installés. Le fichier `.env` local doit contenir
`VITE_SUPABASE_URL` (ou `SUPABASE_URL`) et
`SUPABASE_SERVICE_ROLE_KEY`. Garde cette clé côté worker.

```powershell
cd C:\dev\sunu-match
.\worker\.venv\Scripts\python.exe -m eav.cli work --poll-seconds 10
```

Laisse la fenêtre et le PC allumés pendant l’essai. Après « Vidéo reçue, en
attente d’analyse », la fiche affiche « Analyse en cours », puis l’aperçu ou
un motif d’échec. L’option `--once` traite au plus un job. Pour arrêter la
boucle, appuie sur **Ctrl+C**, de préférence après le job courant.

Si l’aperçu dépasse 50 Mo, les segments bruts restent accessibles aux
responsables du match. Voir [worker/README.md](../../worker/README.md) pour
réinstaller les prérequis.
