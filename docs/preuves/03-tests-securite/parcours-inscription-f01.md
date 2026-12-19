# Vérification du parcours d’inscription étudiant F01

Ticket [#116](https://github.com/sayouba2/plateforme-pfe/issues/116).

## Démo navigateur

Le build React a été testé dans Chrome avec Django sur la même origine locale, une base
SQLite temporaire, un compte fictif et une boîte de réception Django en mémoire. Suivre
les étapes de la [démo locale](../../../backend/README.md#démo-locale-de-linscription).

| Étape | Résultat observé |
| --- | --- |
| Envoyer le formulaire d’inscription | `201` et invitation à consulter la boîte de réception |
| Se connecter avant la confirmation | `403 ACCOUNT_NOT_ACTIVE` |
| Suivre le lien reçu et confirmer l’adresse | `204` et affichage de la confirmation |
| Se connecter après confirmation | `200` et ouverture de l’espace étudiant |
| Actualiser la page | `GET /api/v1/me` renvoie `200` et restaure l’espace étudiant |
| Se déconnecter | `204`, retour au formulaire et `401` sur le profil après actualisation |

![Espace étudiant ouvert avec le compte de démo](espace-etudiant-f01.png)

## Tests automatisés

La suite backend hors intégration réussit avec 83 tests. Les tests couvrent notamment
le refus d’un lien expiré ou réutilisé, la réponse identique pour un doublon normalisé,
le refus des champs réservés et le `429` avec `Retry-After` après la limite d’inscription.
La configuration refuse un lien de confirmation HTTP en production et le backend e-mail
console.

- [Tests d’inscription et d’authentification](../../../backend/tests/test_auth_api.py)
- [Tests de configuration](../../../backend/tests/test_configuration_deploiement.py)
