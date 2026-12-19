locals {
  public_hostname = coalesce(var.public_hostname, azurerm_public_ip.application.fqdn)
}

output "public_ip" {
  description = "Adresse IPv4 publique de l’environnement cible."
  value       = azurerm_public_ip.application.ip_address
}

output "public_hostname" {
  description = "Nom DNS public de l’environnement cible."
  value       = local.public_hostname
}

output "github_environment_variables" {
  description = "Variables de l’environnement GitHub (preproduction ou production)."
  value = {
    AZURE_CLIENT_ID       = azurerm_user_assigned_identity.deployment.client_id
    AZURE_TENANT_ID       = data.azurerm_client_config.current.tenant_id
    AZURE_SUBSCRIPTION_ID = var.subscription_id
    AZURE_RESOURCE_GROUP  = azurerm_resource_group.preproduction.name
    AZURE_VM_NAME         = azurerm_linux_virtual_machine.application.name
    PFE_HOSTNAME          = local.public_hostname
  }
}
