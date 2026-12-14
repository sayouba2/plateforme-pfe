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

`DRAFT` → `PUBLISHED` → `CLOSED`. Ce ticket ne livre que le brouillon. Les transitions sont des
actions dédiées (#131) : aucune écriture générique ne modifie `status`. Seul un brouillon est
modifiable. La publication doit verrouiller la ligne (`select_for_update`) comme la modification.

## Routes (`/api/v1`)

Réservées au responsable actif d'une entreprise validée (règle R3), session + CSRF.

| Méthode et chemin | Effet | Réponse |
| --- | --- | --- |
| `GET /company/offers?page=` | offres de son entreprise, paginées | 200 |
| `POST /company/offers` | créer un brouillon | 201 |
| `GET /company/offers/{id}` | consulter | 200 |
| `PATCH`, `PUT /company/offers/{id}` | modifier un brouillon | 200 |

Erreurs `{detail, code}` : 401 `NOT_AUTHENTICATED`, 403 `ROLE_FORBIDDEN` ou `CSRF_FAILED`,
404 `NOT_FOUND` (inexistante ou d'une autre entreprise), 405, 409 `INVALID_STATE`,
422 `VALIDATION_ERROR`. La suppression n'est pas exposée.

Le préfixe `/company/` s'écarte du brouillon PDF (`/offers`) pour laisser `GET /offers` au
catalogue (#132), dont le périmètre est différent.

## Entreprise (à compléter par #129 et #45)

`accounts.Entreprise` : `nom`, `responsable` (un seul compte), `validee_le` (vide tant que
l'entreprise n'est pas validée).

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
| AS-ENT01 (#137) | lire ou modifier l'offre d'une autre entreprise | requêtes filtrées par entreprise, 404 | `test_offres_brouillon.py` |
| AS-ENT02 (#138) | imposer l'entreprise ou l'état | serializer strict, 422 ; 409 hors brouillon | `test_offres_brouillon.py` |
| AS-ENT03 (#139) | XSS stocké | longueurs bornées, JSON + `nosniff`, rendu React échappé | `test_offres_brouillon.py`, `web/tests/offers.test.ts` |

## Preuve de démonstration

Parcours joué le 14 décembre 2026 dans Chromium sur PostgreSQL et Redis, données fictives :
connexion, création, rechargement, modification, rechargement. Aucune boîte de dialogue ni erreur
JavaScript ; la balise `<script>` saisie reste affichée en texte.

![Brouillon retrouvé après rechargement](../preuves/05-offres-brouillon/brouillon-apres-rechargement.png)
