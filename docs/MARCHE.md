# Onglet « Marché et programme » : sources et automatisation

| Bloc | Donnée | Source | Mise à jour |
| --- | --- | --- | --- |
| Démographie | Population par âge, évolution sur 10 ans, à 5 échelles (commune, communes à 5 km, à N km réglable, province, Wallonie) | Statbel, `TF_SOC_POP_STRUCT_<année>` | Fichier préparé chaque mois (`.github/workflows/statbel.yml`) |
| Démographie | Ménages, taille moyenne, isolés, ménages avec enfants, revenu médian | IWEPS WalStat sur l'ODWB (données Statbel) | En direct à l'ouverture de l'onglet |
| Démographie | Secteur statistique du projet : population, revenu médian | Statbel (secteurs 2026, revenus fiscaux) | Fichier préparé chaque mois |
| Marché | Prix médians et quartiles par type de logement, par année et semestre ; « échantillon faible » sous 10 ventes | Statbel (actes SPF Finances), `vastgoed_2010_9999` | Fichier préparé chaque mois |
| Marché | Prix moyen au m² des terrains à bâtir | Statbel be.STAT (vue `fdcf25a8…`) | Série arrêtée par Statbel en 2014 : affichée comme ordre de grandeur |
| Concurrence | Avis d'enquête publique, annonces de projet, permis (programme lu dans le texte) | Actualités des sites communaux iMio sur l'ODWB (environ 150 communes) | En direct, 24 derniers mois |
| Concurrence | Permis d'urbanisation à moins de 2 km | SPW, couche LOT | En direct |
| Concurrence | Logements neufs certifiés par an et par type | SPW Énergie, certificats PEB neufs (ODWB) | En direct |
| Concurrence | Permis uniques à volet commercial à moins de 5 km | SPW Économie (ODWB) | En direct |
| Références | Prix du neuf, programmes concurrents | Saisie de l'équipe, dans le projet | Manuel |

« Utiliser comme hypothèse » enregistre la valeur dans les hypothèses du bilan avec sa source (« Statbel 2025, Namur (médiane appartements ÷ 85 m²) » ou « Référence interne, 12/2026 »), visible à côté du champ ; une saisie manuelle retire la source.

Préparer les fichiers à la main : télécharger et décompresser les fichiers Statbel dans un dossier, puis `node scripts/statbel.mjs <dossier>`.
Tests : `node tests/marche.test.mjs` et `node tests/e2e/marche.cjs` (sources simulées).
