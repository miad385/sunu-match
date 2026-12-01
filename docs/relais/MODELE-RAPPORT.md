# GABARIT — Rapport du constructeur à Claude

> À rendre **à la fin de chaque cycle**, tel quel, en remplissant chaque section.
> Une section sans objet porte la mention « néant » : jamais de section supprimée.

```
RAPPORT RELAIS — CYCLE C<n> — constructeur : <Kimi | GPT> — <date heure>

1. POINT DE DÉPART
   Branche / SHA attendus : <…>   ·   Trouvés : <…>   ·   Concordance : oui / non
   Travail non commité trouvé au démarrage : néant / <fichiers, commit wip SHA>

2. POINT D'ARRIVÉE (vérifiable sur GitHub)
   Branche : <…>   ·   SHA final poussé : <…>   ·   PR : <lien ou néant>

3. CE QUI A ÉTÉ FAIT — une ligne par livrable, avec sa preuve
   | Livrable | Statut ✅/⚠️/❌ | Preuve (commande + résultat en une ligne) |

4. AUTOCONTRÔLE — coller la sortie COMPLÈTE de :
   node scripts/relais-check.mjs --full

5. ÉCARTS
   Ouverts par moi : <E-xxx — niveau — résumé>
   Résolus par moi : <E-xxx — comment, preuve>
   Hors périmètre, à arbitrer par Claude : <…>

6. DÉCLARÉ MAIS NON VÉRIFIÉ — ce que j'affirme sans avoir pu le prouver
   <…> (une ligne vide ici est suspecte : il y a presque toujours quelque chose)

7. MIGRATIONS
   Appliquées ce cycle : <liste>   ·   Verrouillées (--update-lock) : oui / non
   Une migration existante a-t-elle été modifiée ? NON (sinon : écart 🔴 obligatoire)

8. DÉCISIONS QUE J'AI PRISES SEUL
   <décision — raison — réversible ? — ADR ?>

9. EN ATTENTE DE MIAD
   <action — pourquoi lui — urgence>

10. PROPOSITION POUR LE CYCLE SUIVANT
    <3 actions maximum, par ordre de priorité>
```
