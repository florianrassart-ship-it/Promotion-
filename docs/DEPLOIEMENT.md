# Mise en ligne

Tout est gratuit à ce stade. Compte à créer par toi : Cloudflare (et plus tard Supabase).

## 1. Le site et le relais SPW (Cloudflare Pages)

1. Crée un compte gratuit sur https://dash.cloudflare.com.
2. Menu **Workers & Pages** → **Create** → onglet **Pages** → **Connect to Git**.
3. Autorise GitHub et choisis le dépôt `Promotion-`.
4. Réglages du build :
   - Framework preset : **None**
   - Build command : *(laisser vide)*
   - Build output directory : `web`
5. **Save and Deploy**. Le site est en ligne sur une adresse `https://<nom>.pages.dev`.
   Le dossier `functions/` est détecté automatiquement : le relais répond sur `/api/spw/...`.
6. Chaque modification poussée sur GitHub redéploie le site.

Vérification : ouvre `https://<nom>.pages.dev/api/spw/arcgis/rest/services/AMENAGEMENT_TERRITOIRE/PDS/MapServer/22?f=json`,
tu dois voir la description de la couche « plan de secteur ».

## 2. La base de données (Supabase), quand on branchera les comptes

1. Crée un projet gratuit sur https://supabase.com (région Europe, par exemple Francfort).
2. **SQL Editor** → colle le contenu de `supabase/migrations/0001_socle.sql` → **Run**.
3. Communique l'URL du projet et la clé publique `anon` (jamais la clé `service_role`).

Limites de l'offre gratuite à vérifier à l'inscription : taille de base limitée (de l'ordre de 500 Mo),
mise en pause après une semaine sans activité.

## 3. L'inventaire mensuel

Rien à faire : `.github/workflows/inventaire.yml` tourne le 2 de chaque mois et met à jour `data/wallonie/`.
On peut aussi le lancer à la main : onglet **Actions** du dépôt → « Inventaire mensuel » → **Run workflow**.
