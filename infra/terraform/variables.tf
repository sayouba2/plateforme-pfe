variable "subscription_id" {
  description = "Identifiant de l’abonnement Azure sélectionné pour l’environnement cible."
  type        = string
}

variable "environment_name" {
  description = "Nom de l’environnement cible (preproduction ou production)."
  type        = string
  default     = "preproduction"

  validation {
    condition     = contains(["preproduction", "production"], var.environment_name)
    error_message = "L’environnement doit être preproduction ou production."
  }
}

variable "resource_group_name" {
  description = "Nom du groupe de ressources dédié à l’environnement."
  type        = string
  default     = "pfe-preproduction"
}

variable "location" {
  description = "Région Azure de déploiement."
  type        = string
  default     = "francecentral"
}

variable "vm_size" {
  description = "Taille de VM Azure x64 compatible avec Trusted Launch."
  type        = string
  default     = "Standard_D2as_v5"
}

variable "dns_label" {
  description = "Label DNS disponible dans la région Azure pour le nom public de la VM."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,61}[a-z0-9]$", var.dns_label))
    error_message = "Le label DNS doit comporter entre 3 et 63 caractères minuscules, chiffres ou tirets et commencer par une lettre."
  }
}

variable "public_hostname" {
  description = "Nom DNS personnalisé pointant vers l’IP publique. Par défaut, Terraform utilise le nom DNS Azure."
  type        = string
  default     = null

  validation {
    condition = var.public_hostname == null ? true : (
      length(var.public_hostname) <= 253 &&
      can(regex("^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$", var.public_hostname))
    )
    error_message = "Fournir un nom DNS complet en minuscules, sans protocole ni chemin."
  }
}

variable "admin_public_key" {
  description = "Clé publique OpenSSH requise par Azure pour créer le compte administrateur local."
  type        = string
  sensitive   = true

  validation {
    condition     = can(regex("^ssh-(ed25519|rsa) [A-Za-z0-9+/=]+([ \t][^\n\r]*)?$", trimspace(var.admin_public_key)))
    error_message = "Fournir une clé publique OpenSSH Ed25519 ou RSA sur une seule ligne."
  }
}

variable "github_oidc_subject" {
  description = "Valeur exacte du claim sub OIDC GitHub pour l’environnement cible (preproduction ou production)."
  type        = string

  validation {
    condition     = can(regex("^repo:[A-Za-z0-9_.-]+(@[0-9]+)?/[A-Za-z0-9_.-]+(@[0-9]+)?:environment:(preproduction|production)$", var.github_oidc_subject))
    error_message = "Fournir le sujet OIDC du dépôt GitHub pour l’environnement preproduction ou production."
  }
}
