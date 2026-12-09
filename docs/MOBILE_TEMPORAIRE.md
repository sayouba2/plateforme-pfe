# Report temporaire de l'application mobile — 12 octobre 2026

## Réintégration — 9 décembre 2026

Le mobile est de nouveau dans le dépôt et dans la CI (décision D17 d'ARCHITECTURE.md). La suite
de ce document décrit le report et sert d'historique.

- Les deux avis bloquants ont été retirés par GitHub :
  [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) (`braces`) le
  23 octobre 2026 et [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv)
  (`node-forge`) le 1er décembre 2026. `node-forge` est de plus en 1.4.4, version corrigée.
- Le verrou a été régénéré (Expo 57.0.34, React Native 0.86.3), sans reprendre l'ancien.
- `@expo/fingerprint` exige `minimatch` 10, qui porte deux avis modérés corrigés en 11
  ([GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4),
  [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)). Un `overrides` npm lui
  impose `minimatch` 11 plutôt qu'une exception OSV-Scanner : l'empreinte Expo calculée avant et
  après est identique (même hash, mêmes 35 sources).
- Contrôles locaux verts : `npm ci`, lint, TypeScript, `expo install --check`, export Android et
  iOS, `npm audit` (0 vulnérabilité) et OSV-Scanner sur les trois verrous (aucun problème).
- Rétablis : la matrice frontend `[web, mobile]` avec les variables Expo et l'étape de
  compatibilité, l'entrée Dependabot `/mobile` (groupes Expo et outils), l'analyse SonarQube de
  `mobile/`. Le statut `Qualité et dépendances mobile` redevient requis après la fusion.
- Toujours requis avant une livraison mobile de production : builds natifs, tests sur appareil,
  `expo-secure-store`, certificate pinning et analyse MobSF de l'APK.

Le périmètre actuel du socle comprend l'API Django et le client web React. À la demande du
propriétaire, l'application Expo est temporairement retirée du dépôt de travail, avec son code,
ses ressources, son manifeste et son verrouillage. Le mobile reste une exigence du produit cible.

## Motif et portée

L'audit npm du 12 octobre 2026 relève toujours deux avis de sévérité élevée dans les dépendances
transitives du mobile, sans version corrigée publiée :

- `braces` 3.0.3 : [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm).
- `node-forge` 1.4.0 : [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv).

Les versions proposées par `npm audit fix --force` impliquent notamment un retour vers Expo 44,
hors de la combinaison Expo 57 / React Native 0.86 choisie. Ce retour n'a pas été appliqué.
L'avis modéré [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq) reste aussi à traiter.
La [validation initiale](preuves/validation-clients.md) conserve les résultats précédents.

La matrice frontend ne contient désormais que `web`. L'entrée Dependabot `/mobile` et les étapes
Expo sont retirées avec l'application. Les contrôles du web et du backend, les seuils d'audit,
les scans de secrets, SAST, de dépendances (OSV-Scanner), d'image (Grype) et ZAP restent actifs. Aucun avis de sécurité n'est ignoré.
Une CI verte valide ce périmètre réduit ; elle ne signifie pas que les failles mobiles sont corrigées
ni que le produit complet est prêt pour la production.

La règle GitHub « Protection main et develop » exige encore le statut
`Qualité et dépendances mobile`. Le propriétaire devra retirer ce seul statut des vérifications
requises après relecture du report, puis le rétablir à la réintégration. Sans cette adaptation,
GitHub attendra un job qui n'existe plus et bloquera la fusion même si les jobs exécutés réussissent.
Les autres vérifications requises et l'approbation humaine restent nécessaires.

## Code conservé et réintégration

Le client complet reste disponible dans le commit
[`ef598c309e18163c0e7bd281f2439184228cb995`](https://github.com/sayouba2/plateforme-pfe/tree/ef598c309e18163c0e7bd281f2439184228cb995/mobile).
L'historique n'est pas réécrit. Les PR de dépendances mobiles existantes ne doivent pas être
fusionnées tant que ce report est en vigueur ; leur contenu sera réévalué à la réintégration.

La reprise se fait dans une branche dédiée depuis `develop`, par exemple :

```bash
git switch -c feat/reintegration-mobile origin/develop
git restore --source=ef598c309e18163c0e7bd281f2439184228cb995 --staged --worktree -- mobile
```

Avant fusion de la PR de réintégration :

1. Vérifier les correctifs publiés et leur compatibilité avec Expo/React Native. Mettre à jour
   `mobile/package.json` et `mobile/package-lock.json` ensemble ; ne pas fusionner l'ancien lock
   vulnérable tel quel.
2. Réintroduire `mobile` dans la matrice frontend et les variables `EXPO_NO_DOTENV: "1"` et
   `EXPO_NO_TELEMETRY: "1"`. Rétablir l'étape `npm run check:dependencies` pour le mobile,
   avant `npm run build`, qui doit exporter Android et iOS.
3. Rétablir l'entrée npm `/mobile` dans Dependabot, ciblant `develop` avec un contrôle hebdomadaire.
4. Exécuter `npm ci`, lint, TypeScript, compatibilité Expo, export Android/iOS et
   `npm audit --audit-level=high`. OSV-Scanner analysera aussi `mobile/package-lock.json`, toutes
   sévérités confondues : une exception éventuelle va dans `mobile/osv-scanner.toml`, justifiée et
   datée. Tous ces contrôles doivent être bloquants et réussir en CI.
   Rétablir le statut mobile requis dans la protection de `main` et `develop`.
5. Mettre à jour les README, l'état du socle et les preuves, puis faire relire la PR. Les builds
   natifs, les tests sur appareil et MobSF restent requis avant la livraison mobile de production.

Les règles mobiles de `RULES.md`, les exigences du PRD et le modèle de menace restent applicables
à cette reprise.
