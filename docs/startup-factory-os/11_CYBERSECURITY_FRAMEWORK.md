# MODULE 11 — CYBERSECURITY FRAMEWORK
### Sécurité by design : menaces, contrôles, accès, incidents, conformité
**Version :** 1.0 · **Dépend de :** `09`, `10`, `07` · **Phase :** P4, continu · **Cabinet :** Cybersecurity Office

---

## 1. Objectif

Protéger le produit, les données et l'entreprise par une sécurité **intégrée dès la conception**, proportionnée au risque et au stade, et alignée sur les exigences de conformité (`07`) et clients (SOC2/ISO 🔴).

## 2. Contexte et hypothèses

- ✅ Principe : **sécurité by design & by default**, moindre privilège, défense en profondeur.
- 🟡 Le niveau requis dépend des données traitées : des données sensibles (santé, finance, PII) élèvent fortement les exigences 🔴.
- 🔴 Certifications (SOC 2, ISO 27001) et exigences réglementaires = cadrées avec des spécialistes.

## 3. Modèle de menaces (threat modeling)

Méthode **STRIDE** : Spoofing (usurpation) · Tampering (altération) · Repudiation · Information disclosure (fuite) · Denial of service · Elevation of privilege. Pour chaque actif critique : menaces → probabilité/impact (lien `21`) → contrôles.

## 4. Domaines de contrôle

| Domaine | Contrôles clés |
|---------|----------------|
| Identité & accès (IAM) | MFA, moindre privilège, revue des accès, SSO |
| Données | Chiffrement en transit et au repos, classification, minimisation |
| Application (AppSec) | Validation des entrées, protection OWASP Top 10, gestion des secrets |
| Infrastructure | Segmentation réseau, durcissement, patchs |
| Dépendances | Scan de vulnérabilités, SBOM, mises à jour |
| Surveillance | Logs de sécurité, détection, alerting |
| Sauvegarde/continuité | Backups chiffrés testés, plan de reprise (`21`) |
| Humain | Sensibilisation, anti-phishing, politique BYOD |

## 5. Gestion des accès (IAM)

Moindre privilège par défaut · MFA obligatoire sur les accès sensibles · comptes nominatifs · rotation des secrets · revue périodique des droits · offboarding immédiat. Les secrets ne vivent jamais dans le code (gestionnaire de secrets — `10`).

## 6. Sécurité applicative dans le pipeline (DevSecOps)

Intégrer à la CI (`09`) : SAST (analyse statique), scan de dépendances, détection de secrets, DAST avant prod. « Shift left » : détecter tôt, corriger avant déploiement.

## 7. Réponse à incident (IR)

```
Préparation → Détection → Confinement → Éradication → Récupération → Post-mortem
```

Définir : plan IR, rôles, canal de crise, obligations de notification 🔴 (RGPD : notification sous 72 h selon les cas), registre des incidents. Un post-mortem **blameless** par incident.

## 8. Conformité & certifications 🔴

| Cadre | Quand |
|-------|-------|
| RGPD (`07`) | Dès données personnelles (UE) |
| SOC 2 | Demandé par clients B2B (US notamment) |
| ISO 27001 | Maturité SSI, grands comptes |
| Sectoriel (HDS, PCI-DSS…) | Santé, paiement, etc. |

Ces cadres se **préparent avec des spécialistes** ; ce module structure la démarche, il ne certifie pas.

## 9. Livrables du module

1. Modèle de menaces (STRIDE) · 2. Politique de sécurité (SSI) · 3. Politique IAM & gestion des secrets · 4. Intégration DevSecOps au pipeline · 5. Plan de réponse à incident · 6. Feuille de route conformité/certifications 🔴.

## 10. Checklist de validation (contribue à G4)

- [ ] Menaces modélisées sur les actifs critiques.
- [ ] Chiffrement en transit et au repos.
- [ ] MFA + moindre privilège + revue des accès.
- [ ] Secrets hors du code, gérés et tournés.
- [ ] Scans sécurité intégrés à la CI.
- [ ] Plan de réponse à incident + notifications 🔴.
- [ ] Feuille de route conformité si données sensibles 🔴.

## 11. Risques et points de vigilance

- 🔴 **Fuite de données** : impact réputationnel, légal et financier majeur → priorité absolue si PII.
- 🟡 **Sécurité en après-coup** : bien plus coûteuse que « by design ».
- 🟡 **Secrets dans le code / dépôts** : cause fréquente de compromission.
- 🔴 Obligations de notification et exigences sectorielles = **[VALIDATION EXPERT]**.

## 12. Prochaines étapes

1. **Lot 4 — Construction terminé** (`08`→`11`) : produit, usine logicielle, infra, sécurité.
2. Enchaîner sur **Lot 5 — Marché** (`12`, `13`, `18`).
3. Sur projet réel : threat model + politique SSI de base.
