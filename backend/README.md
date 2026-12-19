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

## Session web et confirmation d’adresse (F01, F02)

Contrat de référence : [`docs/conception/openapi-etudiant-web.yaml`](../docs/conception/openapi-etudiant-web.yaml).
Session Django par cookie `HttpOnly` ; le web n'utilise ni JWT ni `localStorage`.

| Méthode | Route | Rôle |
| --- | --- | --- |
| `GET` | `/api/v1/auth/csrf` | Pose le cookie `csrftoken` (préalable à tout `POST`) |
| `POST` | `/api/v1/auth/register/student/confirm` | Active le compte avec le jeton reçu par e-mail |
| `POST` | `/api/v1/auth/login` | Ouvre la session |
| `GET` | `/api/v1/me` | Compte de la session courante |
| `GET` | `/api/v1/student/me` | Profil de la session courante réservé à un étudiant actif |
| `POST` | `/api/v1/auth/logout` | Détruit la session |

- Les `POST` web exigent l'en-tête `X-CSRFToken`, y compris la confirmation et la connexion.
- Le jeton de confirmation est stocké haché, expire après 24 h et ne sert qu'une fois.
- La confirmation est limitée à 10 requêtes par minute et par IP. La connexion est limitée à
  5 requêtes par minute, par IP et par adresse.
- Erreurs : `{"detail": "...", "code": "..."}` ; `422` avec `errors` pour une saisie invalide.

Le formulaire d’inscription étudiant se trouve dans l’application mobile. Le lien reçu par e-mail
ouvre la page web `/confirmation` pour vérifier l’adresse et activer le compte. Un compte en attente
de confirmation ou désactivé reçoit `403 ACCOUNT_NOT_ACTIVE` si ses identifiants sont corrects.

### Démo locale de l’inscription

Depuis `backend/`, avec la base locale migrée et les variables de démarrage chargées, démarrez
Django avec une boîte fictive dans un dossier privé. Le serveur Vite utilise cette API à travers le
proxy `/api/` pour la page de confirmation.

```bash
pfe_demo_mailbox=$(mktemp -d /tmp/pfe-mails.XXXXXX)
DJANGO_DEBUG=1 \
DJANGO_EMAIL_BACKEND=django.core.mail.backends.filebased.EmailBackend \
DJANGO_EMAIL_FILE_PATH="$pfe_demo_mailbox" \
uv run --locked python manage.py runserver localhost:8000
```

Depuis l’application mobile configurée pour cette API, inscrivez un compte fictif avec une adresse
du domaine institutionnel. Ouvrez le message de confirmation dans la boîte de démo privée de la
machine de développement, suivez le lien et confirmez l’adresse. Vous pouvez ensuite vous connecter.

### Envoi des e-mails en production

Configurez `PUBLIC_WEB_URL` avec l’origine HTTPS du web et
`DJANGO_EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend`. Le serveur SMTP se règle
avec `DJANGO_EMAIL_HOST`, `DJANGO_EMAIL_PORT`, `DJANGO_EMAIL_USE_TLS` ou
`DJANGO_EMAIL_USE_SSL`, et les identifiants fournis par le déploiement. Configurez l’expéditeur avec
`DJANGO_DEFAULT_FROM_EMAIL`. La livraison réelle exige un service SMTP configuré. Le backend
mémoire par défaut conserve les messages dans le processus pour les tests. Le backend fichier
les écrit dans la boîte locale privée pour les démonstrations avec des données fictives.

## Inscription et authentification étudiantes sur mobile (F01, F02)

Le mobile envoie ses requêtes en HTTPS. Après la connexion, il utilise les jetons JWT de la décision
D10. L’API vérifie le rôle et l’état du compte côté serveur.

| Méthode | Route | Comportement |
| --- | --- | --- |
| `POST` | `/api/v1/auth/mobile/register/student` | Reçoit `email`, `first_name`, `last_name` et `password` en JSON, puis renvoie le même `201` quelle que soit l’existence du compte |
| `POST` | `/api/v1/auth/mobile/login` | Reçoit `email` et `password`, puis renvoie une paire `access` et `refresh` |
| `GET` | `/api/v1/auth/mobile/me` | Renvoie le profil étudiant pour un en-tête `Authorization: Bearer …` valide |
| `POST` | `/api/v1/auth/mobile/refresh` | Reçoit `refresh`, l’invalide et renvoie une nouvelle paire |
| `POST` | `/api/v1/auth/mobile/logout` | Reçoit `refresh` et révoque la session mobile côté serveur |

L’inscription mobile est accessible sans session ni jeton CSRF. Elle refuse les requêtes de navigateur
portant un en-tête `Origin` ou `Sec-Fetch-Site` avec `403 STUDENT_REGISTRATION_MOBILE_ONLY`. L’ancienne
route de création web `/api/v1/auth/register/student` renvoie `404`. Le serveur fixe le rôle `etudiant`,
exige une adresse `@uca.ac.ma` et un mot de passe d’au moins 12 caractères, et refuse les champs
inconnus en `422`. L’inscription est limitée à 5 requêtes par heure et par IP.

Si le compte étudiant est encore en attente, soumettre à nouveau le formulaire avec la même adresse
renouvelle le lien de confirmation. Le compte conserve son mot de passe d’origine. Le `201` confirme
la prise en compte de la demande. La livraison du message dépend du service de messagerie configuré.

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
