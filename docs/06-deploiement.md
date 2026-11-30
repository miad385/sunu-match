<!-- eAfrica Vision — extrait du dossier de déploiement v1.0 -->

# PARTIE 6 — DÉPLOIEMENT

## 6.1 Ordre d'opérations (une seule fois)

```bash
# 1. Dépôt
gh repo create eafrica-vision --private --clone && cd eafrica-vision
# colle AGENTS.md, netlify.toml, .gitignore, .env.example  → commit → push

# 2. Supabase (offre Pro)
supabase login && supabase link --project-ref <ref>
# Tableau de bord → Storage Settings → limite globale de taille de fichier : 5 Go
#   (suffit pour un master de 90 min ; jusqu'à 500 Go possible via TUS/S3 sur offre payante)
# Auth → activer OTP par téléphone (fournisseur SMS à configurer) + Google

# 3. Netlify
netlify init          # relie le dépôt GitHub, publish = apps/web/dist
netlify env:import .env

# 4. Modal (worker GPU)
pip install modal && modal token new
cd worker && modal deploy modal_app.py

# 5. Cloudflare
#    R2 : créer le bucket eav-media, un jeton S3, activer le domaine public pour /clips
#    Stream : activer, créer un jeton API (live uniquement)

# 6. Serveur froid (chez toi)
#    installer Garage ou MinIO, créer le bucket "masters", puis :
cloudflared tunnel create eav-cold
cloudflared tunnel route dns eav-cold cold.tondomaine.com
#    protéger derrière Cloudflare Access, ne JAMAIS ouvrir de port sur la box

# 7. Google Drive
rclone config        # remote "gdrive"
./scripts/sync-drive.sh
```

## 6.2 Environnements

| Environnement | Front | Base | Worker | Usage |
|---------------|-------|------|--------|-------|
| **local** | `npm run dev` | `supabase start` (Docker) | `modal run` ou CPU local | développement |
| **staging** | branche `develop` sur Netlify (déploiement de prévisualisation) | projet Supabase distinct | application Modal `-staging` | recette, tests réels |
| **prod** | branche `main` + domaine | projet Supabase prod | application Modal prod | public |

Parité maximale (module `10` §4) : même migrations, même configuration, seules les clés changent. **Ne jamais tester une migration directement en production** — règle qui semble évidente jusqu'au jour où tu perds la base de 40 matchs d'une compétition.

## 6.3 Mise en ligne : la liste de contrôle finale

- [ ] 2FA activée sur les 5 consoles (GitHub, Supabase, Netlify, Cloudflare, Modal)
- [ ] `tests/rls.spec.ts` vert dans la CI
- [ ] Sauvegarde Postgres quotidienne active **et restauration testée une fois** (date notée dans `docs/dr.md`)
- [ ] Limites de taille et de durée d'upload en place
- [ ] Plafonds de crédits et de minutes livrées actifs (protection contre la facture surprise)
- [ ] Alertes de coût configurées sur Modal et Cloudflare
- [ ] CGU, politique de confidentialité, droit à l'image publiées — 🔴 relues par un juriste
- [ ] Parcours de consentement et floutage testés sur un cas réel de mineur
- [ ] Page de statut et adresse de contact en place
- [ ] `/usage` final noté : coût total de construction de la V1

---
