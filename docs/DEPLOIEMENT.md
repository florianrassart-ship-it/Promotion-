# Mise en ligne

Tout est gratuit à ce stade. Compte à créer par toi : Cloudflare (et plus tard Supabase).

## 1. Le site et le relais SPW (Cloudflare Workers, relié à GitHub)

Le projet est déployé comme **Worker** nommé `promotion` (Workers & Pages → Create → Import a repository).
`wrangler.toml` sert le dossier `web/` et passe `/api/spw/*` et `/api/comite` à `src/worker.js`.
Réglages du build : commande de build vide ou `npm ci`, commande de déploiement `npx wrangler deploy` (valeurs par défaut).
Chaque commit sur `main` redéploie le site. Les secrets se règlent dans le Worker : Settings → Variables and Secrets.

### Variante Cloudflare Pages (ancienne procédure)

Si l'on préfère Pages, remplacer `wrangler.toml` par `pages_build_output_dir = "web"` puis suivre les étapes ci-dessous.

1. Crée un compte gratuit sur https://dash.cloudflare.com.
2. Menu **Workers & Pages** → **Create** → onglet **Pages** → **Connect to Git**.
3. Autorise GitHub et choisis le dépôt `Promotion-`.
4. Réglages du build :
   - Framework preset : **None**
   - Build command : `npm ci` (installe le SDK Claude utilisé par `/api/comite`)
   - Build output directory : `web`
5. **Save and Deploy**. Le site est en ligne sur une adresse `https://<nom>.pages.dev`.
   Le dossier `functions/` est détecté automatiquement : le relais répond sur `/api/spw/...`.
6. Chaque modification poussée sur GitHub redéploie le site.

Vérification : ouvre `https://<nom>.pages.dev/api/spw/arcgis/rest/services/AMENAGEMENT_TERRITOIRE/PDS/MapServer/22?f=json`,
tu dois voir la description de la couche « plan de secteur ».

## 1 bis. La rédaction par Claude (« Préparer le comité »)

Sans ces réglages, l'outil fonctionne avec le texte automatique (sans IA) et affiche que la rédaction IA n'est pas configurée.

1. Crée une clé sur https://platform.claude.com (compte Anthropic à ton nom, facturé à l'usage).
2. Cloudflare → ton projet Pages → **Settings** → **Variables and Secrets** → ajoute deux secrets (type *Secret*) :
   - `ANTHROPIC_API_KEY` : la clé ;
   - `TERRALIS_CODE_ACCES` : un code de ton choix, demandé une fois par navigateur avant la première rédaction
     (protection provisoire, remplacée par les comptes Supabase).
3. Redéploie. Le modèle utilisé est `claude-opus-5-5` ; le dossier envoyé ne contient ni géométrie ni données de propriétaires.

## 2. La base de données (Supabase), quand on branchera les comptes

1. Crée un projet gratuit sur https://supabase.com (région Europe, par exemple Francfort).
2. **SQL Editor** → colle puis exécute, dans l'ordre, `supabase/migrations/0001_socle.sql`, `0002_dossiers.sql`, `0003_presentations.sql` et `0004_espace.sql`.
3. **Authentication → Sign In / Providers** : laisse « Email » activé (confirmation par e-mail conseillée).
4. Dans Terralis : **Paramètres → Base en ligne et comptes**, colle l'adresse du projet (`https://xxxx.supabase.co`) et la clé publique `anon`
   (jamais la clé `service_role`). Crée ton compte, puis ta société : le premier envoi y copie les dossiers de ton navigateur.
5. Tes collègues créent leur compte ; pour les ajouter à la société, insère une ligne dans la table `membres`
   (rôle `membre`, ou `lecture` pour un accès en lecture seule). L'écran d'invitation viendra ensuite.

Ce que la base en ligne couvre aujourd'hui : comptes, société, espace de travail partagé et versionné (deux enregistrements
concurrents ne s'écrasent pas : le second est refusé et l'outil propose de recharger). Les photos restent pour l'instant
dans le navigateur de chaque utilisateur : le bucket privé `fichiers` est créé par la migration 0004, l'envoi des photos
vers ce bucket est la prochaine étape.

Limites de l'offre gratuite à vérifier à l'inscription : taille de base limitée (de l'ordre de 500 Mo),
mise en pause après une semaine sans activité.

## 3. L'inventaire mensuel

Rien à faire : `.github/workflows/inventaire.yml` tourne le 2 de chaque mois et met à jour `data/wallonie/`.
On peut aussi le lancer à la main : onglet **Actions** du dépôt → « Inventaire mensuel » → **Run workflow**.
