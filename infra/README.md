# Livraison continue et observabilité sur Azure

L'infrastructure couvre deux environnements isolés : **préproduction** (branchée sur `develop`)
et **production** (branchée sur `main`). Terraform crée chaque environnement Azure dans son
propre groupe de ressources et son propre fichier d'état distant. Ansible installe et configure
le serveur applicatif ainsi que la pile d'observabilité (**Prometheus**, **Alertmanager**,
**Grafana** et les exporters PostgreSQL, Redis, Nginx et hôte) et la sauvegarde quotidienne de
PostgreSQL. GitHub Actions publie sur GHCR l'image backend déjà analysée en CI et les fichiers
web déjà compilés, puis signe les deux artefacts avec Cosign. Après validation de
l'environnement GitHub, Actions vérifie les signatures et lance Ansible avec Azure Run Command.

```mermaid
flowchart LR
  TF[Terraform] --> AZ[VM Ubuntu Azure]
  CI[Contrôles DevSecOps] --> GHCR[Artefacts signés dans GHCR]
  GHCR --> APPROVAL[Approbation GitHub preproduction ou production]
  APPROVAL -->|OIDC et Azure Run Command| ANSIBLE[Ansible sur la VM]
  ANSIBLE -->|Images par empreinte| AZ
  CLIENT[Navigateur] -->|HTTPS| NGINX[Nginx sur la VM]
  NGINX --> WEB[Build React]
  NGINX -->|Boucle locale| API[API Django]
  NGINX -->|/grafana/| GRAFANA[Grafana]
  API --> PG[(PostgreSQL)]
  API --> REDIS[(Redis)]
  PROM[Prometheus] -->|/api/metrics avec jeton Bearer| API
  PROM --> EXP[Exporters PG, Redis, Nginx, Node]
  PROM --> AM[Alertmanager]
  GRAFANA --> PROM
  GRAFANA --> AM
```

Chaque groupe de ressources héberge une VM dédiée, une IP publique statique et une identité
managée fédérée limitée à son environnement GitHub. Le port 80 sert à la validation ACME et à
la redirection vers HTTPS. PostgreSQL, Redis, Django, Prometheus (`:9090`), Alertmanager
(`:9093`), `/api/metrics`, `/admin/` et SSH ne sont pas joignables depuis Internet. Seuls le
site React (`/`), l'API (`/api/` hors `/api/metrics`) et Grafana (`/grafana/`, protégé par
authentification administrateur) sont exposés en HTTPS derrière Nginx. L'identité de livraison
peut lancer des commandes en tant que root **sur cette VM**. L'approbation GitHub et la
protection des branches `develop` et `main` contrôlent cet accès. Les messages de confirmation
et de réinitialisation restent dans une boîte locale à accès restreint sur la VM.

## 1. Initialiser Terraform

1. Installer l'[Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) et choisir
   un abonnement Azure où le compte peut créer les ressources et les attributions de rôles
   nécessaires. Vérifier le quota de VM et le coût de la région retenue, du disque et de l'IP.
2. Dans un groupe de ressources distinct, créer un compte de stockage Azure Storage v2 avec
   accès anonyme et accès par clé de compte désactivés. Créer un conteneur Blob privé
   `tfstate` et activer le versionnage et la suppression réversible des blobs. Attribuer au
   compte opérateur le rôle `Storage Blob Data Contributor` sur ce conteneur. Le backend
   utilise Microsoft Entra ID pour l'accès aux blobs et verrouille l'état lors des écritures.
   [Configuration du backend AzureRM](https://developer.hashicorp.com/terraform/language/backend/azurerm)
3. Se connecter à Azure et initialiser le backend depuis la racine du dépôt.

```bash
az login
az account set --subscription '<ID_ABONNEMENT>'
az provider register --namespace Microsoft.Compute --wait
az provider register --namespace Microsoft.Network --wait
az provider register --namespace Microsoft.ManagedIdentity --wait
terraform -chdir=infra/terraform init \
  -backend-config='resource_group_name=<GROUPE_ETAT>' \
  -backend-config='storage_account_name=<COMPTE_STOCKAGE>' \
  -backend-config='container_name=tfstate' \
  -backend-config='key=pfe-preproduction.tfstate'
```

Renseigner `subscription_id`, `environment_name` (`preproduction` ou `production`),
`resource_group_name`, `dns_label`, `admin_public_key` et `github_oidc_subject` dans
`infra/terraform/terraform.tfvars` (ou en variables CLI pour un déploiement isolé). La clé SSH
**publique** est demandée par Azure pour provisionner Ubuntu. Terraform masque sa valeur dans
la sortie du plan. La région par défaut est `francecentral` et la taille est `Standard_D2as_v5`.
Utiliser une clé d'état distante distincte par environnement (`pfe-preproduction.tfstate` et
`pfe-production.tfstate`). Pour le dépôt `sayouba2/plateforme-pfe`, utiliser :

- préproduction : `repo:sayouba2@186341669/plateforme-pfe@1412881835:environment:preproduction`
- production : `repo:sayouba2@186341669/plateforme-pfe@1412881835:environment:production`

GitHub utilise les identifiants du propriétaire et du dépôt dans le sujet OIDC par défaut des
dépôts créés après le 15 juillet 2026.
[Référence OIDC GitHub](https://docs.github.com/en/actions/reference/security/oidc)

```bash
terraform -chdir=infra/terraform plan -out=preproduction.tfplan
terraform -chdir=infra/terraform apply preproduction.tfplan
terraform -chdir=infra/terraform output -json github_environment_variables
```

Relire le plan avant de l'appliquer. Le DNS public fourni par Azure peut servir directement
pour HTTPS. Pour utiliser un domaine dédié, renseigner `public_hostname`, faire pointer le
domaine vers `public_ip` et vérifier la résolution publique avant la première livraison.
Les volumes Docker sont stockés sur le disque système. Sauvegarder les données à conserver
avant toute opération qui détruit ou remplace la VM.

## 2. Activer la livraison dans GitHub

1. Créer l'environnement **preproduction** (limité à `develop`) et l'environnement
   **production** (limité à `main`) dans **Settings → Environments**, chacun avec ses
   approbateurs dédiés.
2. Dans chaque environnement, créer les variables affichées par Terraform (`AZURE_CLIENT_ID`,
   `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `AZURE_VM_NAME`,
   `PFE_HOSTNAME`). La fédération OIDC dispense de créer un secret client Azure.
3. Créer les **variables de dépôt** `PFE_PREPRODUCTION_ENABLED` et `PFE_PRODUCTION_ENABLED`
   avec la valeur `true` selon les environnements actifs.
4. Au premier passage, rendre publics les packages `plateforme-pfe-backend` et
   `plateforme-pfe-web` publiés dans GHCR pour permettre leur téléchargement anonyme par la VM.
   Approuver ensuite le déploiement pour l'environnement ciblé.
   [Visibilité des packages GitHub](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)

## 3. Observabilité, alertes et sauvegardes

Ansible provisionne automatiquement sur chaque VM :

- **Métriques applicatives et sécurité Django** (`/api/metrics`, accessible uniquement depuis le
  réseau interne Docker avec jeton Bearer, bloqué en `404` par Nginx côté public) : trafic HTTP,
  latence p95, refus `401`/`403`/`429` et volume d'événements d'audit (`pfe_audit_events_total`).
- **Prometheus** (`127.0.0.1:9090`, rétention 15 jours / 2 Go) avec 10 règles d'alerte
  (`infra/deployment/templates/monitoring/alerts.yml`) couvrant la disponibilité, les erreurs 5xx,
  la latence p95, les pics d'échecs d'authentification (`401`/`403`) et de limitation de débit
  (`429`), ainsi que la saturation CPU, RAM et disque.
- **Alertmanager** (`127.0.0.1:9093`) pour le regroupement, la déduplication et l'inhibition des
  alertes.
- **Grafana** accessible sur `https://<PFE_HOSTNAME>/grafana/` avec les sources Prometheus et
  Alertmanager et le tableau de bord d'accueil « Jôbizz — Production & Sécurité DevSecOps »
  provisionnés automatiquement. L'identifiant est `admin` et le mot de passe aléatoire est généré
  sur la VM dans `/srv/pfe/secrets/runtime.conf` (`GRAFANA_ADMIN_PASSWORD`, jamais versionné).
  Pour le récupérer de manière sécurisée en tant qu'opérateur Azure :

```bash
az vm run-command invoke \
  --resource-group pfe-production \
  --name pfe-app \
  --command-id RunShellScript \
  --scripts "grep '^GRAFANA_ADMIN_PASSWORD=' /srv/pfe/secrets/runtime.conf"
```

- **Sauvegardes quotidiennes PostgreSQL** via `/etc/cron.daily/pfe-pg-backup` : dump compressé
  (`gzip`, droits `0600`) dans `/srv/pfe/backups/` avec rétention automatique de 7 jours.
- **Médias privés persistants** : les CV, rapports et documents réglementaires RAG sont stockés
  dans `/srv/pfe/private_media` (droits `0700`, UID `10001`), monté dans le conteneur API sur
  `/var/pfe/private_media` pour survivre aux redéploiements.
- **Intégrations optionnelles (OpenAI & SMTP)** : `create-secrets.py` préserve toute variable
  ajoutée par l'opérateur dans `/srv/pfe/secrets/runtime.conf` (`OPENAI_API_KEY`,
  `OPENAI_MODEL`, `DJANGO_EMAIL_BACKEND`, `DJANGO_EMAIL_HOST`, `DJANGO_EMAIL_PORT`,
  `DJANGO_EMAIL_HOST_USER`, `DJANGO_EMAIL_HOST_PASSWORD`, `DJANGO_EMAIL_USE_TLS`,
  `DJANGO_EMAIL_USE_SSL`, `DJANGO_DEFAULT_FROM_EMAIL`). Par défaut (préproduction), les
  e-mails restent dans `/srv/pfe/mail` ; en production Azure, utiliser un relais SMTP en port
  `587` (STARTTLS) ou `465` (SSL, avec `DJANGO_EMAIL_USE_SSL=True` et
  `DJANGO_EMAIL_USE_TLS=False`), le port `25` sortant étant bloqué par Azure.

## 4. Vérifier la livraison et revenir à une version saine

Le job de déploiement conserve les références GHCR par empreinte dans son résumé. Ansible
applique les migrations, contrôle la configuration Django, teste l'accès à PostgreSQL et Redis,
puis démarre et vérifie Prometheus, Alertmanager et Grafana. Le job valide ensuite la réponse
HTTPS publique depuis le runner :

```bash
curl --fail --show-error "https://<PFE_HOSTNAME>/api/health/"
curl --fail --show-error --head "https://<PFE_HOSTNAME>/"
curl --fail --show-error "https://<PFE_HOSTNAME>/grafana/api/health"
curl --silent --output /dev/null --write-out '%{http_code}\n' "https://<PFE_HOSTNAME>/api/metrics"  # attendu : 404
```

Si les contrôles de la nouvelle version échouent sur la VM, Ansible remet en service la
dernière version saine si elle existe. Les migrations sont appliquées en avant et la base
reste persistante. Les migrations d'une livraison doivent donc rester compatibles avec
l'image précédente. Pour corriger une version déjà livrée, ouvrir une PR de correctif ou
de réversion vers `develop` puis `main` et la livrer par le même circuit.

Conserver comme preuves le lien du run GitHub, le commit, les deux empreintes et le résultat
du contrôle HTTPS. Pour la montée en charge multi-nœuds et la haute disponibilité, consulter la
[feuille de route](../docs/ROADMAP.md#préproduction-et-exploitation).
