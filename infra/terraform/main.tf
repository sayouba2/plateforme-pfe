locals {
  tags = {
    application = "plateforme-pfe"
    environment = var.environment_name
    managed-by  = "terraform"
  }
}

resource "azurerm_resource_group" "preproduction" {
  name     = var.resource_group_name
  location = var.location
  tags     = local.tags
}

resource "azurerm_virtual_network" "preproduction" {
  name                = "pfe-vnet"
  resource_group_name = azurerm_resource_group.preproduction.name
  location            = azurerm_resource_group.preproduction.location
  address_space       = ["10.42.0.0/16"]
  tags                = local.tags
}

resource "azurerm_subnet" "application" {
  name                            = "application"
  resource_group_name             = azurerm_resource_group.preproduction.name
  virtual_network_name            = azurerm_virtual_network.preproduction.name
  address_prefixes                = ["10.42.1.0/24"]
  default_outbound_access_enabled = false
}

resource "azurerm_network_security_group" "application" {
  name                = "pfe-web"
  resource_group_name = azurerm_resource_group.preproduction.name
  location            = azurerm_resource_group.preproduction.location
  tags                = local.tags

  security_rule {
    name                       = "Web"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    destination_port_ranges    = ["80", "443"]
    source_address_prefix      = "Internet"
    destination_address_prefix = "*"
  }

  security_rule {
    name                       = "Refuser-autres-flux-entrants"
    priority                   = 200
    direction                  = "Inbound"
    access                     = "Deny"
    protocol                   = "*"
    source_port_range          = "*"
    destination_port_range     = "*"
    source_address_prefix      = "*"
    destination_address_prefix = "*"
  }
}

resource "azurerm_subnet_network_security_group_association" "application" {
  subnet_id                 = azurerm_subnet.application.id
  network_security_group_id = azurerm_network_security_group.application.id
}

resource "azurerm_public_ip" "application" {
  name                = "pfe-public"
  resource_group_name = azurerm_resource_group.preproduction.name
  location            = azurerm_resource_group.preproduction.location
  allocation_method   = "Static"
  ip_version          = "IPv4"
  sku                 = "Standard"
  domain_name_label   = var.dns_label
  tags                = local.tags
}

resource "azurerm_network_interface" "application" {
  name                = "pfe-nic"
  resource_group_name = azurerm_resource_group.preproduction.name
  location            = azurerm_resource_group.preproduction.location
  tags                = local.tags

  ip_configuration {
    name                          = "application"
    subnet_id                     = azurerm_subnet.application.id
    private_ip_address_allocation = "Dynamic"
    public_ip_address_id          = azurerm_public_ip.application.id
  }

  depends_on = [azurerm_subnet_network_security_group_association.application]
}

resource "azurerm_linux_virtual_machine" "application" {
  name                            = "pfe-app"
  resource_group_name             = azurerm_resource_group.preproduction.name
  location                        = azurerm_resource_group.preproduction.location
  size                            = var.vm_size
  admin_username                  = "azureadmin"
  disable_password_authentication = true
  provision_vm_agent              = true
  secure_boot_enabled             = true
  vtpm_enabled                    = true
  patch_mode                      = "AutomaticByPlatform"
  patch_assessment_mode           = "AutomaticByPlatform"
  network_interface_ids           = [azurerm_network_interface.application.id]
  tags                            = local.tags

  admin_ssh_key {
    username   = "azureadmin"
    public_key = trimspace(var.admin_public_key)
  }

  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "StandardSSD_LRS"
    disk_size_gb         = 64
  }

  source_image_reference {
    publisher = "Canonical"
    offer     = "ubuntu-24_04-lts"
    sku       = "server"
    version   = "latest"
  }

  boot_diagnostics {}
}
