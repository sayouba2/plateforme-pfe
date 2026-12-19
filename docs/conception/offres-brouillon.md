# Offres de stage : brouillon (F20, #130)

Référence partagée pour la publication (#131) et le catalogue (#132). Le schéma détaillé est aussi
généré par drf-spectacular (`/api/schema/`).

## Champs d'une offre

| Champ | Type | Écrit par | Règle |
| --- | --- | --- | --- |
| `id` | entier | serveur | |
| `company_id`, `company_name` | entier, texte | serveur | entreprise du compte connecté |
| `title` | texte | responsable | obligatoire, 3 à 150 caractères |
| `description` | texte brut | responsable | obligatoire, 10 à 5000 caractères |
| `skills` | texte brut | responsable | facultatif, 1000 caractères au plus |
| `location` | texte | responsable | obligatoire, 2 à 150 caractères |
| `start_date` | date `AAAA-MM-JJ` | responsable | obligatoire |
| `application_deadline` | date `AAAA-MM-JJ` | responsable | obligatoire, au plus tard `start_date` |
| `status` | `DRAFT`, `PUBLISHED`, `CLOSED` | serveur | `DRAFT` à la création |
| `published_at` | date et heure ou `null` | serveur | fixé à la publication (#131) |
| `updated_at` | date et heure | serveur | dernière modification |

## États

`DRAFT` → `PUBLISHED` → `CLOSED`. Les transitions passent exclusivement par les actions dédiées
`publish` et `close` (#131) : aucune écriture générique ne modifie `status`. Seul un brouillon est
modifiable ; les transitions et modifications verrouillent la ligne (`select_for_update`).

## Routes (`/api/v1`)

Réservées au responsable actif d'une entreprise validée (règle R3), session + CSRF.

| Méthode et chemin | Effet | Réponse |
| --- | --- | --- |
| `GET /company/offers?page=` | offres de son entreprise, paginées | 200 |
| `POST /company/offers` | créer un brouillon | 201 |
| `GET /company/offers/{id}` | consulter | 200 |
| `PATCH`, `PUT /company/offers/{id}` | modifier un brouillon | 200 |
| `POST /company/offers/{id}/publish` | publier un brouillon (`DRAFT → PUBLISHED`, corps vide `{}`) | 200 |
| `POST /company/offers/{id}/close` | fermer une offre publiée (`PUBLISHED → CLOSED`, corps vide `{}`) | 200 |

### Catalogue des offres publiées (`F10`, `#95`, `#132`)

Accessible en lecture seule aux comptes autorisés et actifs. Le responsable d'une entreprise validée
consulte uniquement les offres publiées de son entreprise. Les autres rôles autorisés, dont les
administrateurs, disposent de l'ensemble du catalogue publié. Sans session, l'API répond
`401 NOT_AUTHENTICATED` (règles R3 et R8).

| Méthode et chemin | Effet | Réponse |
| --- | --- | --- |
| `GET /offers?q=&location=&page=&page_size=` | offres `PUBLISHED` d'entreprises validées et actives, paginées (20 par défaut, 100 max) | 200 |
| `GET /offers/{id}` | détail d'une offre publiée (`404 NOT_FOUND` uniforme si hors périmètre, brouillon, fermée, entreprise non validée ou inexistante) | 200 |

Champs exposés en lecture seule (`OffreCatalogueSerializer`, API3 – BOPLA) : `id`, `title`, `description`, `skills`, `location`, `start_date`, `application_deadline`, `published_at`, `company_name`, `company_sector`, `company_city`. Aucun champ interne (`company_id`, `responsable`, `email`, `validee_le`, `status`) n'est exposé. Paramètres inconnus, caractères de contrôle ou chaînes > 100 caractères rejetés en `422 VALIDATION_ERROR`.

Erreurs `{detail, code}` : 401 `NOT_AUTHENTICATED`, 403 `ROLE_FORBIDDEN` ou `CSRF_FAILED`,
404 `NOT_FOUND` (inexistante ou d'une autre entreprise), 405, 409 `INVALID_STATE`,
422 `VALIDATION_ERROR`. La suppression n'est pas exposée.

Le préfixe `/company/` s'écarte du brouillon PDF (`/offers`) pour laisser `GET /offers` au
catalogue (#132), dont le périmètre est différent.

## Entreprise (#129, #136, #45)

`accounts.Entreprise` : `nom`, `responsable` (un seul compte), `secteur`, `ville`, informations juridiques
(`forme_juridique`, `ice` avec contrôle modulo 97 `ice_cle_valide`, `identifiant_fiscal`,
`registre_commerce`, `adresse`), `validee_le` et `validee_par` (vides tant que l'entreprise n'est
pas validée par un administrateur, règle R3).

- Inscription responsable entreprise : `POST /api/v1/auth/register/company` (CSRF + throttle `inscription`,
  compte créé `is_active=False`, lien envoyé vers `/confirmation-entreprise#token=...`, réponse uniforme `201`).
- Confirmation e-mail entreprise : `POST /api/v1/auth/register/company/confirm` (CSRF + throttle `confirmation`,
  maintient `is_active=False` jusqu'à validation F40 — règle R3).
- Les identifiants juridiques sont exposés uniquement dans l'espace administrateur F40
  (`GET /api/v1/admin/company-accounts/pending`), jamais dans le catalogue étudiant (`API3 – BOPLA`).

Compte de démonstration fictif, en développement uniquement (`DJANGO_DEBUG=true`), depuis
`backend/` :

```bash
uv run python manage.py migrate
uv run python manage.py creer_responsable_demo   # demande un mot de passe
```

Puis se connecter sur le web avec `responsable.demo@example.com`.

## Abus couverts

| Ligne | Attaque | Contre-mesure | Tests |
| --- | --- | --- | --- |
| AS-ENT00 (#136) | inscription massive, énumération de comptes ou pré-validation | `SerializerStrict` (`422`), réponse uniforme `201`, CSRF (`403`), throttle (`429` + `Retry-After`), `is_active=False` après confirmation (R3), cloisonnement des jetons, BOPLA catalogue | `test_inscription_entreprise.py`, `web/tests/companyRegistration.test.ts` |
| AS-ENT01 (#137) | lire ou modifier l'offre d'une autre entreprise | requêtes filtrées par entreprise, 404 | `test_offres_brouillon.py` |
| AS-ENT02 (#138) | imposer l'entreprise ou l'état | serializer strict, 422 ; 409 hors brouillon | `test_offres_brouillon.py` |
| AS-ENT03 (#139) | XSS stocké | longueurs bornées, JSON + `nosniff`, rendu React échappé | `test_offres_brouillon.py`, `web/tests/offers.test.ts` |
| AS-ENT04 (#140) | publier/fermer sans validation R3, rôle non autorisé ou offre tierce | `EstResponsableEntrepriseValidee` (403), périmètre entreprise (404), CSRF (403) | `test_offres_publication.py` |
| AS-ENT05 (#141) | transition interdite, champs forgés ou concurrence | `409 INVALID_STATE`, `422` strict, `select_for_update` PostgreSQL, `CheckConstraint` | `test_offres_publication.py`, `web/tests/offers.test.ts` |
| AS-E13 (#142) | consulter un brouillon, une offre fermée ou d'entreprise non validée | queryset `PUBLISHED` + entreprise validée et active, `404` uniforme anti-énumération | `test_offres_catalogue.py`, `web/tests/catalog.test.ts` |
| AS-OFF-SEARCH (#143) | accès anonyme (R8), SQLi, saturation pagination/débit ou fuite BOPLA | `401` sans session, ORM paramétré + `SerializerStrict` (`422`), plafond 100, throttle DRF, liste blanche publique | `test_offres_catalogue.py`, `web/tests/catalog.test.ts` |
| AS-ETU04 (#158) | faux PDF / JS embarqué / path traversal / > 5 Mo (R7) / doublon R1 / dépassement R2 en concurrence | validation `%PDF-` + structure + rejet `/JavaScript`/`/JS`/`/Launch`, clé UUID privée, `UniqueConstraint` R1, `select_for_update()` R2 ≤ 10 | `test_candidatures.py` |
| AS-ETU05 (#159) | accès ou retrait d'une candidature tierce (BOLA), contournement R1 par retrait, vol de CV PDF | `404` BOLA, retrait `soumise → retiree` conservant l'historique et R1, téléchargement contrôlé `attachment` + `nosniff` + `no-store` + audit | `test_candidatures.py` |

## Preuves de démonstration

- **Inscription responsable entreprise et contrôle juridique (#129, #136)** — rapport complet et 7 captures Chrome (inscription + clé ICE mod 97 → confirmation R3 → blocage `403` → validation F40 → `/espace-entreprise`) :
  [rapport-inscription-entreprise.md](../preuves/07-inscription-entreprise/rapport-inscription-entreprise.md).
- **Brouillon (#130)** — parcours joué le 14 décembre 2026 dans Chromium sur PostgreSQL et Redis,
  données fictives : connexion, création, rechargement, modification, rechargement. Aucune boîte de
  dialogue ni erreur JavaScript ; la balise `<script>` saisie reste affichée en texte.

![Brouillon retrouvé après rechargement](../preuves/05-offres-brouillon/brouillon-apres-rechargement.png)

- **Publication et fermeture (#131)** — rapport complet et 3 captures Chrome (`DRAFT → PUBLISHED → CLOSED`) :
  [rapport-publication-fermeture.md](../preuves/05-offres-brouillon/rapport-publication-fermeture.md).
- **Catalogue, recherche, détail et disparition d'une offre fermée (#95, #132, #142, #143)** — rapport complet et 4 captures Chrome :
  [rapport-catalogue-offres.md](../preuves/06-offres-catalogue/rapport-catalogue-offres.md).
