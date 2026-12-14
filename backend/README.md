# Backend — API Django REST

Django 5.2 (LTS) + Django REST Framework, Python 3.14, dépendances gérées avec [uv](https://docs.astral.sh/uv/).

Si le venv existe déjà dans `.venv/` à la racine, le compléter depuis la racine avec les versions
du lock, outils de développement compris :

```bash
export UV_PROJECT_ENVIRONMENT="$PWD/.venv"
uv sync --project backend --locked
```

Cet export permet aussi aux commandes `uv run` ci-dessous de réutiliser ce venv. Sans cet export,
uv gère son environnement dans `backend/.venv`. Les dépendances directes sont déclarées dans
`pyproject.toml` ; toutes leurs dépendances et versions exactes sont consignées dans `uv.lock`.

## Démarrer en local

```bash
pip install uv                 # une fois
cd backend
uv sync --locked               # vérifie uv.lock et installe les versions verrouillées
cp -n ../config.local.example ../.env # compléter les secrets vides ; conserver un .env existant
DJANGO_READ_DOT_ENV=True uv run --locked python manage.py migrate
DJANGO_READ_DOT_ENV=True uv run --locked python manage.py runserver
```

- Sonde : http://localhost:8000/api/health/
- Documentation de l'API (si `DJANGO_API_DOCS_ENABLED=True`) : http://localhost:8000/api/docs/

La lecture du fichier de configuration local est **explicite** avec `DJANGO_READ_DOT_ENV=True`.
En conteneur et en CI, les paramètres sont fournis par l'environnement, sans lecture de ce fichier.
`AUTH_USER_MODEL=accounts.User` est déjà configuré : la migration initiale des comptes doit faire
partie de toute nouvelle base. Si une base contient déjà les anciennes tables `auth.User`, préparer
une migration de données dédiée avant d'appliquer ces changements ; ne pas effacer cette base.

`CACHE_URL` désigne le Redis partagé ; `REDIS_PASSWORD` transmet son mot de passe séparément.
Si PostgreSQL et Redis tournent dans Docker et Django dans le venv de la machine, renseigner
`DATABASE_URL` et `CACHE_URL` avec l'hôte et les **ports publiés sur la machine**. Les noms de services
`db` et `redis` sont résolus entre conteneurs, pas par le venv. Les variables `POSTGRES_DB`,
`POSTGRES_USER` et `POSTGRES_PASSWORD` seules configurent Compose ; elles ne remplacent pas
`DATABASE_URL` pour ce lancement. Le chargement local nécessite `DJANGO_READ_DOT_ENV=True`.

Sans `CACHE_URL`, le cache mémoire convient uniquement au développement à un seul processus.
Compose impose Redis pour les trois workers et `check --deploy` refuse le cache mémoire.
La pagination utilise 20 éléments par défaut et
plafonne `page_size` à 100.

## Authentification web (F01, F02)

Contrat de référence : [`docs/conception/openapi-etudiant-web.yaml`](../docs/conception/openapi-etudiant-web.yaml).
Session Django par cookie `HttpOnly` ; le web n'utilise ni JWT ni `localStorage`.

| Méthode | Route | Rôle |
| --- | --- | --- |
| `GET` | `/api/v1/auth/csrf` | Pose le cookie `csrftoken` (préalable à tout `POST`) |
| `POST` | `/api/v1/auth/register/student` | Inscription étudiante, domaine `@uca.ac.ma` |
| `POST` | `/api/v1/auth/register/student/confirm` | Active le compte avec le jeton reçu par e-mail |
| `POST` | `/api/v1/auth/login` | Ouvre la session |
| `GET` | `/api/v1/me` | Compte de la session courante |
| `GET` | `/api/v1/student/me` | Profil de la session courante réservé à un étudiant actif |
| `POST` | `/api/v1/auth/logout` | Détruit la session |

- Les `POST` exigent l'en-tête `X-CSRFToken`, y compris l'inscription et la connexion.
- Le rôle `etudiant` est fixé côté serveur ; tout champ inconnu (`role`, `status`…) est refusé en `422`.
- L'inscription renvoie toujours le même message, que l'adresse existe ou non.
- Le mot de passe doit faire au moins 12 caractères (validateurs Django, hachage Argon2).
- Le jeton de confirmation est stocké haché, expire après 24 h et ne sert qu'une fois.
- Limites de débit : inscription 5/h/IP, confirmation 10/min/IP, connexion 5/min par IP et adresse.
- Erreurs : `{"detail": "...", "code": "..."}` ; `422` avec `errors` pour une saisie invalide.

Un compte en attente de confirmation ou désactivé reçoit `403 ACCOUNT_NOT_ACTIVE` si ses
identifiants sont corrects.

### Démo locale de l’inscription

Depuis `backend/`, une fois la base locale migrée, démarrez Django avec une boîte fictive dans
un dossier privé. Le serveur Vite utilise cette API à travers le proxy `/api/`.

```bash
pfe_demo_mailbox=$(mktemp -d /tmp/pfe-mails.XXXXXX)
DJANGO_DEBUG=1 \
DJANGO_EMAIL_BACKEND=django.core.mail.backends.filebased.EmailBackend \
DJANGO_EMAIL_FILE_PATH="$pfe_demo_mailbox" \
uv run --locked python manage.py runserver localhost:8000
```

Sur `http://localhost:5173/inscription`, inscrivez un compte fictif avec une adresse du domaine
institutionnel. Ouvrez le message de confirmation dans la boîte de démo, suivez le lien et
confirmez l’adresse. La connexion devient alors possible.

### Envoi des e-mails en production

Configurez `PUBLIC_WEB_URL` avec l’origine HTTPS du web et
`DJANGO_EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend`. Le serveur SMTP se règle
avec `DJANGO_EMAIL_HOST`, `DJANGO_EMAIL_PORT`, `DJANGO_EMAIL_USE_TLS` ou
`DJANGO_EMAIL_USE_SSL`, et les identifiants fournis par le déploiement. Configurez l’expéditeur avec
`DJANGO_DEFAULT_FROM_EMAIL`. Le backend mémoire par défaut ne livre aucun e-mail à l’extérieur.

## Authentification étudiante mobile (F02)

Le mobile envoie ses requêtes en HTTPS et utilise les jetons JWT de la décision D10. L’API vérifie
le rôle et l’état du compte côté serveur. Le web continue à utiliser la session Django et le CSRF.

| Méthode | Route | Comportement |
| --- | --- | --- |
| `POST` | `/api/v1/auth/mobile/login` | Reçoit `email` et `password`, puis renvoie une paire `access` et `refresh` |
| `GET` | `/api/v1/auth/mobile/me` | Renvoie le profil étudiant pour un en-tête `Authorization: Bearer …` valide |
| `POST` | `/api/v1/auth/mobile/refresh` | Reçoit `refresh`, l’invalide et renvoie une nouvelle paire |
| `POST` | `/api/v1/auth/mobile/logout` | Reçoit `refresh` et révoque la session mobile côté serveur |

Le jeton d’accès expire après 15 minutes. Le rafraîchissement tourne à chaque utilisation.
L’API vérifie que la session mobile est toujours active, y compris après la déconnexion. Un compte
inactif avec les bons identifiants conserve la réponse `403 ACCOUNT_NOT_ACTIVE`. La connexion et
la déconnexion sont journalisées avec une référence interne au compte.

## Commandes utiles

| Action | Commande |
| --- | --- |
| Suite complète (PostgreSQL et Redis dédiés aux tests) | `uv run --locked pytest` |
| Tests unitaires seuls (SQLite et cache mémoire) | `uv run --locked pytest -m 'not integration'` |
| Lint + règles de sécurité | `uv run --locked ruff check .` |
| Tests avec couverture (comme la CI, pour SonarQube Cloud) | `uv run --locked pytest --cov --cov-report=xml` |
| SAST | en CI : SonarQube Cloud et Opengrep ; en local, les règles `S` de Ruff ci-dessus |
| Cohérence du verrouillage | `uv lock --check` |
| Migrations cohérentes avec les modèles | `uv run --locked python manage.py makemigrations --check --dry-run` |
| Ajouter une dépendance | `uv add nom-du-paquet` (met à jour `pyproject.toml` et `uv.lock`) |
| Ajouter un outil de dev | `uv add --dev nom-du-paquet` |
| Créer une application métier | `uv run python manage.py startapp nom apps/nom` |

Toujours commiter `pyproject.toml` **et** `uv.lock` ensemble : la pipeline refuse un lock désynchronisé.

Les tests nécessitent une configuration d'exécution avec une clé Django éphémère et, pour la suite
complète, `DATABASE_URL` et `CACHE_URL` vers des services de test. Ils ne doivent jamais cibler une
base de production. La CI fournit ces services, génère la clé sans l'afficher et exécute toute la suite.
Le test Redis échoue explicitement si le service requis n'est pas configuré.

### Préparer le compte PostgreSQL des tests

Django crée une base séparée, préfixée par `test_`, puis la supprime en fin de suite. Le compte
PostgreSQL utilisé pour les tests doit pouvoir créer cette base, même si la base de développement
existe déjà. Sur le PostgreSQL local de Docker, un administrateur peut attribuer le droit nécessaire :

```sql
ALTER ROLE "UTILISATEUR_DES_TESTS" CREATEDB;
```

Remplacer `UTILISATEUR_DES_TESTS` par le compte utilisé dans `DATABASE_URL` pour les tests locaux.
Ce droit concerne l'environnement de développement/test ; le compte applicatif de production reste
sans droit de création de bases. Voir la [documentation Django](https://docs.djangoproject.com/en/5.2/topics/testing/overview/#the-test-database).

Si l'exécution affiche `permission denied to create database`, puis `SystemExit: 2` et de nombreux
`AssertionError` sur `_finalizers`, traiter d'abord le refus PostgreSQL. Avec pytest 9.1.1,
l'arrêt de l'initialisation peut entraîner ces erreurs en cascade. Pour isoler la première erreur,
relancer depuis la racine :

```bash
export UV_PROJECT_ENVIRONMENT="$PWD/.venv"
DJANGO_READ_DOT_ENV=True uv run --directory backend --locked pytest -x -vv --tb=short
```

La dépendance `redis` utilise le backend natif Django ; provenance vérifiée sur
[PyPI](https://pypi.org/project/redis/8.1.0/) et le
[dépôt officiel redis-py](https://github.com/redis/redis-py). Ses distributions sont hachées dans le lock.

## Applications du backend

Le socle `accounts` est créé avant les premières migrations. Les autres domaines, issus du diagramme
de cas d'utilisation, seront implémentés après leur modèle de classes et leur contrat d'API :

| Application | Contenu |
| --- | --- |
| `accounts` | Utilisateur et 5 rôles ; inscription étudiante, connexion/déconnexion (F01/F02) livrées ; validation des comptes entreprise et tuteurs à livrer |
| `offers` | Offres de stage |
| `applications` | Candidatures, téléversement des CV |
| `agreements` | Conventions (approbation entreprise, validation admin) |
| `internships` | Suivi : affectation encadrant et tuteur, rapports, commentaires |
| `evaluations` | Fiche d'évaluation entreprise, note du rapport final |
| `assistant` | IA : score de compatibilité CV ↔ offre, assistant RAG |
| `audit` | Journal d'audit des actions sensibles |
