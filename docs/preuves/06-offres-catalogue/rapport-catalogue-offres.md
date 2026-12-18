# Preuve de tests et démonstration — Catalogue des offres de stage (F10)

Date : 18 décembre 2026
Branche : `feat/95-132-catalogue-offres-web`
Tickets couverts : `#95` (`ETU-03`), `#132` (`F10`), `#142` (`AS-E13`), `#143` (`AS-OFF-SEARCH`)

## 1. Périmètre vérifié

- **API catalogue en lecture seule (`GET /api/v1/offers`, `GET /api/v1/offers/<id>`)** :
  - Accès réservé aux comptes authentifiés actifs (`EstAccesCatalogueAutorise`) ; refus `401 NOT_AUTHENTICATED` sans session (règle R8).
  - Queryset filtré strictement sur `status = PUBLISHED`, `company__validee_le IS NOT NULL` (règle R3) et `company__responsable__is_active = True`.
  - Anti-énumération (`AS-E13`, `#142`) : réponse `404 NOT_FOUND` strictement identique pour une offre en brouillon, une offre fermée, une offre d'entreprise non validée ou un identifiant inexistant.
  - Validation stricte des paramètres (`FiltreCatalogueOffresSerializer` héritant de `SerializerStrict`) : recherche multi-mots ORM paramétrée (`q`, `location`, 100 caractères max, 8 termes max), rejet `422 VALIDATION_ERROR` sur paramètres inconnus/forgés (`status`, `company_id`, etc.), longueurs excessives ou caractères de contrôle.
  - Pagination bornée `PaginationStandard` (20 résultats par défaut, plafonnée à 100 même si `page_size=100000`), limitation de débit DRF (`429 THROTTLED`), `Cache-Control: no-store`, et liste blanche publique (`OffreCatalogueSerializer`, API3 – BOPLA).
- **Interface web React (`/offres`, `/offres/<id>`)** :
  - Protection par `AuthenticatedRoute` (redirection `/connexion` sans session).
  - Formulaire de recherche sémantique (`<search>`, `<label>` explicites, soumission explicite, annonce polie `role="status"` / `aria-live="polite"`), pagination `<nav aria-label="Pagination du catalogue">`, détail en texte brut échappé (`CatalogOfferDetailContent`, défense contre XSS `#139`).

## 2. Vérifications automatisées exécutées en local

| Contrôle | Commande / périmètre | Résultat |
| --- | --- | --- |
| Lint et SAST Python | `uv run --python 3.14 --locked --offline ruff check .` | 0 erreur (`All checks passed!`) |
| Tests backend (`#95`, `#132`, `#142`, `#143` + régression complète) | `uv run --python 3.14 --locked --offline pytest -m "not integration"` | 408 réussis, 0 échec (**100 % de couverture sur `apps/offers/views.py`, `serializers.py`, `urls.py`**) |
| Migrations Django | `python manage.py makemigrations --check --dry-run` | `No changes detected` |
| Contrat OpenAPI | `python manage.py spectacular --validate --fail-on-warn` | 0 avertissement |
| Durcissement déploiement | `python manage.py check --deploy --fail-level WARNING` | 0 erreur, 0 avertissement |
| Lint + TypeScript + Tests + Build web | `cd web && npm run lint && npm run typecheck && npm test && npm run build` | 0 erreur, 28 tests réussis, build OK |

## 3. Preuves end-to-end en conditions réelles (Chrome, données fictives)

Scénario joué dans un contexte navigateur isolé (`1280×900`) contre Vite (`http://localhost:5175`) relié à l'API Django (`http://127.0.0.1:8002`) sur une base SQLite temporaire peuplée uniquement de données fictives (2 offres publiées par une entreprise validée, 1 offre en brouillon, 1 offre d'une entreprise non validée) :

1. **Refus anonyme (R8 / `AS-OFF-SEARCH`)** : accès direct à `/offres` sans session → `GET /api/v1/me` renvoie `401` et l'application redirige immédiatement vers `/connexion`.
2. **Liste complète côté étudiant (`F10` / `AS-E13`)** : après connexion de l'étudiante fictive (`etudiant.demo@uca.ac.ma`), accès à `/offres` depuis `/espace-etudiant`. Seules les 2 offres publiées d'`Atlas Tech (fictif)` apparaissent (`Stage DevSecOps & API Django` et `Stage Data Engineering`) ; le brouillon et l'offre de l'entreprise non validée sont absents.

![Catalogue complet des offres publiées](catalogue-01-liste-complete.png)

3. **Recherche par mots-clés (`ETU-03` / `F10`)** : saisie de `DevSecOps` dans le champ « Mots-clés » puis clic sur « Rechercher » → résumé `1 offre publiée pour « DevSecOps ».`, seule `Stage DevSecOps & API Django` est affichée.

![Résultat filtré par mots-clés DevSecOps](catalogue-02-recherche-filtree.png)

4. **Consultation du détail (`ETU-03` / `F10` / API3)** : clic sur « Voir le détail » → `/offres/1` affiche les champs publics (entreprise, secteur, ville, lieu, dates, description, compétences) sans aucune erreur JavaScript ni donnée interne exposée.

![Détail d'une offre publiée](catalogue-03-detail-offre.png)

5. **Disparition immédiate d'une offre fermée (`F10` / `AS-E13`)** : le responsable fictif d'`Atlas Tech (fictif)` ferme `Stage DevSecOps & API Django` depuis `/espace-entreprise/offres/1` (`PUBLISHED → CLOSED`). De retour en tant qu'étudiante sur `/offres`, l'offre fermée a disparu (`1 offre publiée disponible.`, seule `Stage Data Engineering` subsiste), et l'accès direct à `/offres/1` renvoie `404` avec le message « Cette offre n’est pas disponible (fermée, non publiée ou introuvable). ».

![Catalogue après fermeture d'une offre](catalogue-04-apres-fermeture.png)
