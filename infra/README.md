# Livraison continue sur Azure

La cible est une préproduction pour des données fictives. Terraform crée l'infrastructure Azure.
Ansible installe et configure le serveur. GitHub Actions publie sur GHCR l'image backend déjà
analysée en CI et les fichiers web déjà compilés, puis signe les deux artefacts avec Cosign.
Après validation de l'environnement GitHub, Actions vérifie les signatures et lance Ansible
avec Azure Run Command.

```mermaid
flowchart LR
  TF[Terraform] --> AZ[VM Ubuntu Azure]
  CI[Contrôles DevSecOps] --> GHCR[Artefacts signés dans GHCR]
  GHCR --> APPROVAL[Approbation GitHub preproduction]
  APPROVAL -->|OIDC et Azure Run Command| ANSIBLE[Ansible sur la VM]
  ANSIBLE -->|Images par empreinte| AZ
  CLIENT[Navigateur] -->|HTTPS| NGINX[Nginx sur la VM]
  NGINX --> WEB[Build React]
  NGINX -->|Boucle locale| API[API Django]
  API --> PG[(PostgreSQL)]
  API --> REDIS[(Redis)]
```

Le groupe de ressources héberge une seule VM, une IP publique statique et les ressources
nécessaires à l'accès fédéré. Le port 80 sert à la validation ACME et à la redirection vers
HTTPS. PostgreSQL, Redis, Django et SSH ne sont pas joignables depuis Internet. L'identité de
livraison peut lancer des commandes en tant que root **sur cette VM**. L'approbation GitHub et
la protection de `develop` contrôlent cet accès. Nginx sert React et Django sur la même origine.
Les messages de confirmation et de réinitialisation restent dans une boîte locale à accès
restreint sur la VM.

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

Renseigner `subscription_id`, `dns_label`, `admin_public_key` et `github_oidc_subject` dans
`infra/terraform/terraform.tfvars`. La clé SSH **publique** est demandée par Azure pour
provisionner Ubuntu. Terraform masque sa valeur dans la sortie du plan. La région par défaut est
`francecentral` et la taille est
`Standard_D2as_v5`. Pour le dépôt `sayouba2/plateforme-pfe` et l'environnement `preproduction`, utiliser
`repo:sayouba2@186341669/plateforme-pfe@1412881835:environment:preproduction` comme
`github_oidc_subject`. GitHub utilise les identifiants du propriétaire et du dépôt dans le
sujet OIDC par défaut des dépôts créés après le 15 juillet 2026.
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

1. Créer l'environnement **preproduction** dans **Settings → Environments**. Limiter ses
   déploiements à la branche `develop` et configurer les personnes qui les approuvent.
2. Dans cet environnement, créer les variables affichées par Terraform. Elles donnent les
   identifiants Azure, le groupe de ressources, la VM et le nom DNS `PFE_HOSTNAME`.
   La fédération OIDC dispense de créer un secret client Azure.
3. Après intégration du workflow dans `develop`, créer la **variable de dépôt**
   `PFE_PREPRODUCTION_ENABLED` avec la valeur `true`. Lancer **DevSecOps → Run workflow** sur
   `develop` ou passer par un nouveau merge. Les contrôles existants doivent réussir avant
   la publication.
4. Au premier passage, rendre publics les packages `plateforme-pfe-backend` et
   `plateforme-pfe-web` publiés dans GHCR pour permettre leur téléchargement anonyme par la VM.
   Approuver ensuite le déploiement pour l'environnement **preproduction**.
   [Visibilité des packages GitHub](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)

## 3. Vérifier la livraison et revenir à une version saine

Le job de déploiement conserve les références GHCR par empreinte dans son résumé. Ansible
applique les migrations, contrôle la configuration Django et teste l'accès à PostgreSQL et Redis.
Le job valide ensuite la réponse de l'API et le site en HTTPS depuis le runner.

```bash
curl --fail --show-error "https://<PFE_HOSTNAME>/api/health/"
curl --fail --show-error --head "https://<PFE_HOSTNAME>/"
```

Si les contrôles de la nouvelle version échouent sur la VM, Ansible remet en service la
dernière version saine si elle existe. Les migrations sont appliquées en avant et la base
reste persistante. Les migrations d'une livraison doivent donc rester compatibles avec
l'image précédente. Pour corriger une version déjà livrée, ouvrir une PR de correctif ou
de réversion vers `develop` et la livrer par le même circuit.

Conserver comme preuves le lien du run GitHub, le commit, les deux empreintes et le résultat
du contrôle HTTPS. La VM unique convient à une préproduction. La production nécessite
les critères d'exploitation de la [feuille de route](../docs/ROADMAP.md#préproduction-et-exploitation).
