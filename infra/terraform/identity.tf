data "azurerm_client_config" "current" {}

resource "azurerm_user_assigned_identity" "deployment" {
  name                = "pfe-github-deployment"
  resource_group_name = azurerm_resource_group.preproduction.name
  location            = azurerm_resource_group.preproduction.location
  tags                = local.tags
}

resource "azurerm_federated_identity_credential" "github" {
  name                      = "github-${var.environment_name}"
  user_assigned_identity_id = azurerm_user_assigned_identity.deployment.id
  issuer                    = "https://token.actions.githubusercontent.com"
  audience                  = ["api://AzureADTokenExchange"]
  subject                   = var.github_oidc_subject
}

resource "azurerm_role_definition" "run_command" {
  name        = "${var.resource_group_name} - exécution du déploiement"
  scope       = azurerm_resource_group.preproduction.id
  description = "Autorise l’exécution de Run Command sur la machine de l’environnement ${var.environment_name}."

  permissions {
    actions = [
      "Microsoft.Compute/virtualMachines/read",
      "Microsoft.Compute/virtualMachines/runCommand/action",
    ]
  }

  assignable_scopes = [azurerm_resource_group.preproduction.id]
}

resource "azurerm_role_assignment" "run_command" {
  scope              = azurerm_linux_virtual_machine.application.id
  role_definition_id = azurerm_role_definition.run_command.role_definition_resource_id
  principal_id       = azurerm_user_assigned_identity.deployment.principal_id
  principal_type     = "ServicePrincipal"
}

# Le suivi asynchrone Azure ne se fait pas dans la portée de la VM.
resource "azurerm_role_definition" "operation_status" {
  name        = "${var.resource_group_name} - état du déploiement"
  scope       = azurerm_resource_group.preproduction.id
  description = "Autorise la lecture de l’état des opérations Compute du groupe ${var.resource_group_name}."

  permissions {
    actions = ["Microsoft.Compute/locations/operations/read"]
  }

  assignable_scopes = [azurerm_resource_group.preproduction.id]
}

resource "azurerm_role_assignment" "operation_status" {
  scope              = azurerm_resource_group.preproduction.id
  role_definition_id = azurerm_role_definition.operation_status.role_definition_resource_id
  principal_id       = azurerm_user_assigned_identity.deployment.principal_id
  principal_type     = "ServicePrincipal"
}
