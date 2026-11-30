"""SUNU MATCH — worker d'analyse vidéo.

Principe directeur, repris d'AGENTS.md : une étape qui échoue ne fait jamais
échouer le match. Chaque étape écrit son artefact, mesure son coût et renvoie
une confiance. On livre ce qu'on a.
"""
__version__ = "0.1.0"
