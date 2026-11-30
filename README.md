# eAfrica Vision — SUNU MATCH

Analyse et diffusion vidéo de matchs de football amateur par IA. PWA + Supabase + worker GPU.

## Démarrage
```bash
cp .env.example .env     # remplis tes clés
npm install && npm run dev
```

## Comment reprendre le projet
1. **`docs/00-ETAT-DU-PROJET.md`** — où en est le projet, ce qui est prouvé, ce qui
   reste à prouver, la prochaine action. À lire en premier, toujours.
2. **`docs/CONTINUER-SUR-KIMI.md`** — installation sur ta machine, déblocage de
   Supabase, et les prompts à coller dans Kimi, sprint par sprint.
3. `AGENTS.md` — les règles que tout agent de code doit suivre sur ce dépôt.
4. `docs/` — le dossier de déploiement complet, découpé par partie.
5. `docs/startup-factory-os/` — le système IA Startup Factory (modules 00 à 22).
6. `docs/credits.md` et `docs/bench.md` — à alimenter à chaque session.

## Vérifier que le projet est sain
```bash
npm run build                               # doit réussir
cd worker && PYTHONPATH=src:. pytest -q     # doit afficher 39 passed
```

Prix et montants : **toujours hors taxes (HT)**.
