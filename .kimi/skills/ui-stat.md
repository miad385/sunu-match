# Compétence : composant de statistique

Tout affichage de statistique rend : la valeur, son unité, son niveau de confiance.
Si confiance < 0,70 : valeur en gris + mention « indicatif » + lien « comment améliorer »
qui explique le palier matériel supérieur (docs/02-prd.md section 2.3).
Si la valeur est NULL : afficher « non mesurable » et pourquoi. Jamais d'approximation
silencieuse, jamais de zéro à la place d'une absence de mesure.
