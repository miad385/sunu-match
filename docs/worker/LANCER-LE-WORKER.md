# Lancer les workers sur Windows

Deux workers tournent sur le PC, chacun dans sa propre fenêtre PowerShell :

- **ingestion** (CPU) : transforme les vidéos envoyées en aperçu privé
  (proxy MP4, pics sonores, indice de stabilité) ;
- **détection** (carte NVIDIA) : repère et suit les joueurs et le ballon
  sur l'aperçu, puis dépose les mesures et le résumé lisible par l'équipe.

Dans le clone `C:\dev\sunu-match`, l'environnement Python du worker et
FFmpeg sont déjà installés. Le fichier `.env` local doit contenir
`VITE_SUPABASE_URL` (ou `SUPABASE_URL`) et
`SUPABASE_SERVICE_ROLE_KEY`. Garde cette clé côté worker.

## Fenêtre 1 — ingestion (CPU)

```powershell
cd C:\dev\sunu-match
.\worker\.venv\Scripts\python.exe -m eav.cli work --poll-seconds 10
```

## Fenêtre 2 — détection (GPU NVIDIA)

```powershell
cd C:\dev\sunu-match
.\worker\.venv\Scripts\python.exe -m eav.cli work --provider local-gpu --poll-seconds 10
```

Les deux fenêtres peuvent tourner en même temps : l'ingestion ne prend que
les travaux d'ingestion, la détection que les travaux de détection.

## Pendant l'essai

Laisse les fenêtres et le PC allumés. Après « Vidéo reçue, en attente
d'analyse », la fiche affiche « Analyse en cours », puis l'aperçu, puis les
tuiles « Joueurs détectés » et « Ballon visible ». L'option `--once` traite
au plus un job.

Chaque worker prend un bail de 3 minutes et le renouvelle toutes les
minutes. Si le PC s'éteint en plein calcul, le travail est déclaré en échec
au plus 3 minutes plus tard, et un responsable du match peut cliquer
« Relancer l'analyse » sur la fiche.

## Arrêter

Appuie sur **Ctrl+C** dans chaque fenêtre, de préférence après le job
courant. Un arrêt brutal est sans danger : le travail sera marqué en échec
et pourra être relancé depuis la fiche du match.

## Limites connues

Si l'aperçu dépasse 50 Mo, les segments bruts restent accessibles aux
responsables du match. La détection exige la carte NVIDIA du PC ; sans elle,
le worker `local-gpu` refuse de démarrer (pas de repli silencieux sur le
processeur). Voir [worker/README.md](../../worker/README.md) pour
réinstaller les prérequis.

## C7 — ByteTrack et délimitation du terrain

Le suivi des joueurs utilise ByteTrack (paquet Roboflow `trackers`,
Apache 2.0). `trackers` déclare la variante graphique d'OpenCV, incompatible
avec la variante headless du worker : il s'installe SANS ses dépendances,
une fois, dans l'environnement du worker :

```powershell
cd C:\dev\sunu-match
.\worker\.venv\Scripts\python.exe -m pip install --no-deps trackers
.\worker\.venv\Scripts\python.exe -m pip install scipy rich jsonargparse docstring-parser "pydeprecate<0.16" requests
```

S'il est absent, le worker retombe sur l'association gloutonne et le dit
dans le résumé (`tracker`), sans échouer.

Si le responsable a délimité le terrain sur la fiche du match, la détection
ne compte que les personnes dont les pieds sont dans le contour (le ballon
est gardé avec une marge de 5 %), le contour suit les mouvements de caméra,
et le résumé l'indique (`pitch_calibrated`, `persons_excluded_offpitch`).
Sans délimitation, la confiance est plafonnée à 0,5.

## C8 — Profils de captation et stratégies de délimitation

Aucune installation nouvelle. Le worker lit la réponse « Comment as-tu
filmé ? » (`recordings.capture_profile`) au démarrage de chaque détection :
il suffit de relancer une détection depuis la fiche pour qu'elle en tienne
compte. Le résumé (`summary.json`) indique le profil mesuré, le profil
retenu et, si la mesure a contredit la réponse, la raison
(`profile_proposed`, `capture_profile`, `profile_overridden`).

Trois stratégies de délimitation, choisies sur la fiche du match :

- **contour complet** (`polygon`) : plan fixe, inchangé depuis C7 ;
- **ligne du fond** (`far_line`) : caméra qui suit le jeu — la ligne est
  raccrochée à la ligne blanche quand elle est visible et propagée par le
  mouvement sinon ; les images sans ancre ne sont pas filtrées (le résumé
  les compte dans `unreliable_frames`) ;
- **rien à délimiter** (`none`) : enceinte fermée, tout le monde compte.

Pour mesurer un clip local avec une délimitation donnée :

```powershell
.\worker\.venv\Scripts\python.exe -m eav.cli detect --video <clip.mp4> --out <dossier> --pitch-spec <delimitation.json>
```

Le diagnostic d'un suivi de ligne (raccrochage, coupures, dérive) s'écrit
en JSON à côté du résumé (`cuts_ignored_motion`, `cuts_without_anchor`,
`lines_snap_rate`).
