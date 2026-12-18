# Plateforme de gestion des stages / PFE

Plateforme de gestion du cycle complet des stages et PFE (FST Marrakech, IRISI 3) reliant
**étudiants**, **responsables entreprise**, **tuteurs entreprise**, **encadrants académiques** et
**administration** : offres → candidatures → conventions → suivi & rapports → évaluation.

| Composant | Stack | Port local |
| --- | --- | --- |
| **API Backend** | Django 5.2 LTS + DRF, Python 3.13+ (`uv`) | `http://localhost:8000` |
| **Base & Cache** | PostgreSQL 17, Redis 7.4 (Docker Compose) | réseau interne Docker |
| **Application Web** | React 19 + Vite 8 + TypeScript (Entreprises, Encadrants, Tuteurs, Admin) | `http://localhost:5173` |
| **Application Mobile** | React Native 0.86 + Expo SDK 57 + TypeScript (Espace Étudiant — build natif) | Metro `8081` |
| **IA (optionnelle)** | OpenAI (anonymisation PII avant appel) + assistant réglementaire RAG | — |
| **CI/CD & Sécurité** | GitHub Actions, Lefthook, TruffleHog, Opengrep, Ruff, OSV-Scanner, SonarQube, ZAP | — |

---

## Prérequis

- **Docker** et **Docker Compose** (API + PostgreSQL + Redis + TruffleHog pre-commit)
- **Node.js 24 LTS** (indiqué dans `.nvmrc`) et `npm`
- **Python 3.13+** et [`uv`](https://docs.astral.sh/uv/) (tests backend et hooks Lefthook)
- **Pour le mobile uniquement** : SDK Android (`ANDROID_HOME`), un émulateur Android (AVD) ou appareil physique, et **JDK 21** (`JAVA_HOME`) pour Gradle. *Expo Go n'est pas compatible car l'application impose le module natif de certificate pinning (MASVS).*

---

## Démarrage rapide (Backend + Web)

### 1. Cloner le dépôt et installer les hooks locaux

```bash
git clone https://github.com/sayouba2/plateforme-pfe.git
cd plateforme-pfe
uv tool install lefthook==2.3.2 && lefthook install
```

### 2. Configurer l'environnement local (`.env`)

```bash
cp -n config.local.example .env
```

Ouvrir `.env` (jamais commité) et renseigner au minimum ces 3 secrets locaux :

- `DJANGO_SECRET_KEY`
- `POSTGRES_PASSWORD` (et répercuter la même valeur dans `DATABASE_URL` si vous lancez Django hors Docker)
- `REDIS_PASSWORD`

Pour générer une valeur aléatoire sûre (à exécuter pour chaque secret) :

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

*(Optionnel)* : renseigner `OPENAI_API_KEY` pour activer le scoring candidat et les suggestions IA (laisser vide sinon).

### 3. Lancer l'API, PostgreSQL et Redis

```bash
docker compose up --build
```

Les migrations Django s'appliquent automatiquement au démarrage :

- Sonde de santé : `http://localhost:8000/api/health/`
- Documentation OpenAPI / Swagger : `http://localhost:8000/api/docs/`

> Pour lancer Django hors Docker (dans un environnement `uv`), voir [backend/README.md](backend/README.md).

### 4. Lancer l'application Web

Dans un second terminal, depuis la racine du dépôt :

```bash
npm ci --prefix web
npm run dev --prefix web
```

- Interface web : `http://localhost:5173`
- Vite proxifie automatiquement `/api` vers `http://127.0.0.1:8000` (configurable via `VITE_API_PROXY_TARGET`).

L’inscription étudiante se fait dans l’application mobile, puis le lien reçu par e-mail ouvre la page
web de confirmation. L’envoi réel nécessite un service SMTP configuré. Voir le
[guide d’envoi des e-mails](backend/README.md#envoi-des-e-mails-en-production).

---

## Démarrer l'application Mobile (Android natif)

Par sécurité (OWASP MASVS), l'application mobile refuse le HTTP en clair (`usesCleartextTraffic: false`)
et impose **HTTPS + SSL public key pinning** (au moins 2 empreintes SPKI SHA-256 distinctes).

### 1. Exposer l'API locale en HTTPS

Ouvrir un tunnel HTTPS temporaire vers le port `8000` (exemple sans compte avec Pinggy, valable 60 min) :

```bash
ssh -p 443 -o StrictHostKeyChecking=accept-new -R0:127.0.0.1:8000 a.pinggy.io
```

Noter l'hôte HTTPS affiché (ex. `<sous-domaine>.run.pinggy-free.link`), l'ajouter à `DJANGO_ALLOWED_HOSTS` dans `.env` (ex. `,.run.pinggy-free.link`), puis redémarrer le conteneur API :

```bash
docker compose up -d --no-deps --force-recreate api
```

### 2. Récupérer les empreintes SPKI SHA-256 du tunnel

Remplacer `<HOTE_TUNNEL>` par le nom d'hôte HTTPS du tunnel :

```bash
HOTE="<HOTE_TUNNEL>"
openssl s_client -showcerts -servername "$HOTE" -connect "${HOTE}:443" </dev/null 2>/dev/null \
  | awk '/BEGIN CERTIFICATE/{n++; f="/tmp/pfe_cert_"n".pem"} f{print > f} /END CERTIFICATE/{close(f); f=""}'
for f in /tmp/pfe_cert_*.pem; do
  openssl x509 -in "$f" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64
done | paste -sd, -
rm -f /tmp/pfe_cert_*.pem
```

### 3. Configurer `mobile/.env.local`

```bash
cp -n mobile/config.local.example mobile/.env.local
```

Renseigner dans `mobile/.env.local` (ignoré par Git) :

```dotenv
EXPO_PUBLIC_API_URL=https://<HOTE_TUNNEL>/api/v1
EXPO_PUBLIC_API_SPKI_PINS=<EMPREINTE_1>,<EMPREINTE_2>
```

### 4. Compiler et lancer sur émulateur Android

```bash
npm ci --prefix mobile
cd mobile
JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 npx expo run:android
```

Pour les lancements suivants (sans recompilation native) :

```bash
adb reverse tcp:8081 tcp:8081
cd mobile && npx expo start --clear
```

> Détails complets (iOS, architecture de session SecureStore, dépannage) : [mobile/README.md](mobile/README.md).

---

## Tests et vérifications

| Composant | Commandes |
| --- | --- |
| **Backend** | `cd backend && uv sync --locked && uv run --locked ruff check . && uv run --locked pytest -m 'not integration'` |
| **Web** | `cd web && npm run lint && npm run typecheck && npm test && npm run build` |
| **Mobile** | `cd mobile && npm run lint && npm run typecheck && npm run check:dependencies && npm run build` |
| **Hooks locaux** | `lefthook run pre-commit --all-files` |

La suite d'intégration backend complète (`uv run --locked pytest`) nécessite PostgreSQL et Redis dédiés aux tests (voir [backend/README.md](backend/README.md)).

---

## Arborescence

```text
plateforme-pfe/
├── backend/                 # API Django 5.2 + DRF (accounts, offers, applications, internships, assistant, audit, core)
├── web/                     # Client Web React 19 + Vite + TypeScript
├── mobile/                  # Client Mobile Étudiant React Native + Expo SDK 57
├── infra/                   # Déploiement préproduction (Terraform Azure, Ansible, Nginx)
├── security/                # Règles SAST Opengrep + plan DAST OWASP ZAP
├── docs/                    # PRD, ARCHITECTURE, OWASP, RULES, ROADMAP, diagrammes UML
├── docker-compose.yml       # Stack locale API + PostgreSQL + Redis
├── config.local.example     # Modèle public de configuration backend (.env)
└── lefthook.yml             # Contrôles pre-commit (TruffleHog, Ruff, zizmor, YAML)
```

---

## Workflow Git et DevSecOps

- **Branches** : `main` (production) et `develop` (intégration par défaut). Créer une branche par sujet depuis `develop` (`feat/...`, `fix/...`, `docs/...`, `test/...`, `refactor/...`, `chore/...`, `ci/...`, `sec/...`). Aucun push direct sur `main` ou `develop`.
- **Pull Requests** : pipeline CI verte + relecture humaine obligatoire. Mentionner `Closes #<issue>` dans la PR.
- **Contrôles CI** : validation du nom de branche, TruffleHog, Opengrep, SonarQube Cloud, OSV-Scanner, Ruff + `pytest` + `check --deploy`, lint/typecheck/build Web & Mobile, Hadolint + Syft + Grype (image Docker), OWASP ZAP (DAST), zizmor et validation Terraform/Ansible.

### Documentation complémentaire

- Règles de développement sécurisé : [docs/RULES.md](docs/RULES.md)
- Besoin métier et rôles : [docs/PRD.md](docs/PRD.md)
- Architecture et décisions : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Matrice de sécurité OWASP : [docs/OWASP.md](docs/OWASP.md)
- Feuille de route : [docs/ROADMAP.md](docs/ROADMAP.md)
- Maintenance des dépendances : [docs/MAINTENANCE_DEPENDANCES.md](docs/MAINTENANCE_DEPENDANCES.md)
- Signalements CI : [docs/SIGNALEMENTS_CI.md](docs/SIGNALEMENTS_CI.md)
- Guides par composant : [backend/README.md](backend/README.md) · [web/README.md](web/README.md) · [mobile/README.md](mobile/README.md) · [infra/README.md](infra/README.md)
