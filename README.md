# Terralis, prospection foncière en Wallonie

Plateforme de prospection foncière et d'analyse immobilière pour la Belgique, en commençant par la Wallonie :
identifier une parcelle, comprendre ce que les règles permettent, simuler une opération, calculer le prix maximum du terrain.

Règle de base : aucune donnée ni prescription inventée. Chaque information affiche sa source ;
les hypothèses de démonstration sont signalées comme telles.

## Ce que contient le dépôt

| Dossier | Rôle |
|---|---|
| `web/` | Le site. `index.html` : l'application ; `css/terralis.css` : système de design ; `js/calc.js` : scénarios et bilan ; `js/spw.js` : client des services du SPW ; `js/prospect.js` et `js/prospect-view.js` : recherche par critères sur toute commune wallonne (parcelles, zones, bâti, inondation, sol, permis, façade, score, recommandation de programme) ; `js/db.js` : dossiers (opportunités, opérations) ; `js/comite.js` : « Préparer le comité » (dossier structuré, grille de décision, sensibilité et tornade, vérification, PowerPoint à sections choisies avec graphiques natifs, aperçu) ; `vendor/` : pptxgenjs. |
| `functions/api/spw/` | Relais Cloudflare vers geoservices.wallonie.be (le SPW ne permet pas l'appel direct depuis un navigateur). |
| `functions/api/comite.js` | Rédaction des textes du comité par Claude (`claude-opus-5-5`), au format structuré et sourcé ; vérification des chiffres côté serveur. |
| `supabase/migrations/` | Schéma de la base (PostGIS, comptes, opportunités, bilans, réglementation communale). |
| `scripts/inventaire.mjs` | Inventaire de la réglementation communale des 262 communes wallonnes. |
| `data/wallonie/` | Résultat de l'inventaire (CSV), mis à jour chaque mois par GitHub Actions. |
| `tests/` | Tests unitaires (relais, client SPW, bilan, dossiers, comité, API comité simulée), parcours navigateur (`tests/e2e/` : parcours, comité, navigation, débordement 1280 à 1920 px), migrations et isolation RLS (`tests/sql/`). |
| `docs/DEPLOIEMENT.md` | Mise en ligne pas à pas (Cloudflare Pages, Supabase). |

## Hébergement (gratuit au départ)

- Site et relais : Cloudflare Pages + Pages Functions.
- Base de données et comptes : Supabase (offre gratuite).
- Tâches planifiées : GitHub Actions.

## Commandes

```bash
npm test            # tests
npm run inventaire  # régénère data/wallonie (nécessite l'accès à geoservices.wallonie.be)
npm run dev         # site + relais en local (wrangler)
```

## Identité visuelle

Le système de design est dans `web/css/terralis.css` : jetons de couleur (blanc, bleu doux, vert sauge, beige),
typographie Inter, espacements en base 4, rayons, ombres légères, puis composants (boutons, champs, cartes,
tableaux, badges, segments, carte interactive, bilan, pipeline) et règles responsive.
