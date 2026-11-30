# Compétence : revue des politiques de sécurité de la base

Vérifie, table par table : RLS activée ? politique de lecture ? d'écriture ? fonction
security definer justifiée et au périmètre minimal ? Points de contrôle spécifiques au projet :
(1) un joueur aligné lit toujours ses propres clips et stats, même sur un match privé ;
(2) provider_keys illisible côté client ; (3) un mineur sans consentement du représentant légal
ne peut pas apparaître sur un match public ; (4) seul service_role écrit dans jobs, events,
*_stats, tracking_artifacts. Sortie : liste des failles classées par gravité + correctif SQL.
N'applique rien sans accord.
