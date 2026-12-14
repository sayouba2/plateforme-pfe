# Rapport de tests de sécurité — Parcours F01/F02 : refus attendus

**Auteure :** Samia Rouigui  
**Date initiale :** 10 décembre 2026  
**Date de finalisation :** 14 décembre 2026  
**Issue :** #93 / #117 (parcours complet F01/F02 web)  
**Branche :** `test/93-parcours-f01-refus` (rebasée sur `develop` après livraison des endpoints)  
**Fichier testé :** `backend/tests/test_parcours_f01_refus.py`  
**Pratique DevSecOps :** Tier 1 — Tests de sécurité automatisés

---

## 1. Objectif

Vérifier que le parcours d'authentification F01/F02 applique correctement les trois refus de
sécurité définis dans la matrice d'autorisations, et que le parcours complet fonctionne de bout
en bout avec CSRF réel.

| Scénario | Référence |
| --- | --- |
| Compte désactivé (`is_active=False`) | RULES.md §12 — AUT-02 |
| Session terminée (logout révoque l'accès, rejeu de cookie bloqué) | ARCHITECTURE.md §3 — D10 |
| Accès à une ressource réservée à un autre rôle (BFLA) | OWASP API5:2023 |
| Parcours complet inscription → confirmation → connexion → espace → déconnexion | PRD F01/F02 |

Ces tests couvrent également :
- L'anti-énumération des comptes (401 identique que l'email existe ou non)
- La validation du domaine institutionnel `@uca.ac.ma` (PRD F01)
- Le rejet des champs interdits côté client (`role`, `status`, `owner`, champs inconnus)
- La limitation de débit sur inscription et connexion (429 + `Retry-After`)
- La vérification CSRF sur toutes les écritures web
- L'expiration de session et le blocage du rejeu de cookie

---

## 2. Mécanismes de sécurité vérifiés

### 2.1 Vérification de `is_active` à chaque requête

La classe `PermissionDeRole` dans `apps/accounts/permissions.py` vérifie explicitement
`user.is_active` à chaque appel API, indépendamment de l'existence d'une session :

```python
def has_permission(self, request, view):
    return bool(
        user.is_authenticated
        and user.is_active          # ← vérifié à chaque requête
        and user.role == self.role
    )
```

La classe `EstCompteActif` applique le même contrôle pour les routes non liées à un rôle :

```python
class EstCompteActif(BasePermission):
    def has_permission(self, request, view):
        return bool(user and user.is_authenticated and user.is_active)
```

Conséquence : désactiver un compte depuis l'interface admin révoque l'accès immédiatement,
sans attendre l'expiration de la session.

### 2.2 Séparation 401 / 403 pour les comptes désactivés

| Situation | Code retourné | Raison |
| --- | --- | --- |
| Email inexistant ou mauvais mot de passe | `401 INVALID_CREDENTIALS` | Anti-énumération : réponse identique |
| Compte désactivé + bon mot de passe | `403 ACCOUNT_NOT_ACTIVE` | Distingue l'état du compte sans le révéler si le mdp est faux |
| Compte désactivé + mauvais mot de passe | `401 INVALID_CREDENTIALS` | Ne révèle pas que le compte est désactivé |

### 2.3 Hachage anti-timing pour les adresses inconnues

`views.py` utilise un hachage factice pour que le temps de réponse soit identique
qu'une adresse existe ou non, évitant les attaques par timing :

```python
_HACHAGE_FACTICE = make_password(secrets.token_urlsafe(32))

def identifier_utilisateur(email, mot_de_passe):
    utilisateur = User.objects.filter(email__iexact=email).first()
    if utilisateur is None:
        check_password(mot_de_passe, _HACHAGE_FACTICE)  # même coût même si inexistant
        raise IdentifiantsInvalides
```

### 2.4 CSRF obligatoire sur toutes les écritures web

Toutes les vues d'écriture (`InscriptionEtudiantView`, `ConnexionView`, `DeconnexionView`) sont
décorées avec `@method_decorator(csrf_protect, name="dispatch")`. Une écriture sans jeton CSRF
valide retourne `403 CSRF_FAILED`.

### 2.5 Révocation de session à la déconnexion

`logout(request)` détruit la session en base. Un client qui rejoue l'ancien cookie de session
après déconnexion reçoit `401 NOT_AUTHENTICATED`.

---

## 3. Résultats des vérifications locales

### 3.1 Exécution des tests du fichier (après livraison des endpoints)

**Commande :**
```bash
uv run pytest tests/test_parcours_f01_refus.py -v
```

**Résultat :**
```
platform win32 -- Python 3.13.5, pytest-9.2.0
django: version: 5.2.20, settings: config.settings

collected 43 items

TestParcoursCompletWeb::test_parcours_inscription_...avec_csrf                          PASSED
TestInscriptionEtudiant::test_inscription_valide_retourne_201                           PASSED
TestInscriptionEtudiant::test_adresse_hors_domaine_...422 [x4 variantes]                PASSED
TestInscriptionEtudiant::test_inscription_compte_existant_meme_reponse_...              PASSED
TestInscriptionEtudiant::test_inscription_compte_en_attente_...renouvelle_le_lien       PASSED
TestInscriptionEtudiant::test_champs_reserves_ou_inconnus_rejetes_422 [x7 variantes]    PASSED
TestInscriptionEtudiant::test_mot_de_passe_trop_court_rejete_422                        PASSED
TestInscriptionEtudiant::test_limite_de_debit_inscription_retourne_429_avec_retry_after PASSED
TestConfirmationAdresse::test_lien_confirmation_expire_...                               PASSED
TestConfirmationAdresse::test_lien_confirmation_deja_utilise_...                        PASSED
TestConfirmationAdresse::test_lien_confirmation_inconnu_retourne_422                    PASSED
TestConfirmationAdresse::test_confirmation_ne_reactive_pas_un_compte_desactive          PASSED
TestConnexionEtLimitationDebit::test_connexion_valide_retourne_200                      PASSED
TestConnexionEtLimitationDebit::test_identifiants_invalides_...meme_401                 PASSED
TestConnexionEtLimitationDebit::test_compte_desactive_mot_de_passe_correct_retourne_403 PASSED
TestConnexionEtLimitationDebit::test_compte_desactive_mauvais_mot_de_passe_retourne_401 PASSED
TestConnexionEtLimitationDebit::test_depassement_seuil_...429_avec_retry_after          PASSED
TestAccesCompteDesactive::test_compte_desactive_ne_peut_pas_acceder_aux_routes          PASSED
TestAccesCompteDesactive::test_desactivation_revoque_acces_immediat                     PASSED
TestCsrfEtSessionWeb::test_csrf_verifie_sur_toutes_les_ecritures_web                   PASSED
TestCsrfEtSessionWeb::test_session_expiree_refuse_acces_espace_etudiant                PASSED
TestCsrfEtSessionWeb::test_logout_invalide_la_session_et_bloque_rejeu_cookie           PASSED
TestCsrfEtSessionWeb::test_double_logout_retourne_401_sans_erreur_serveur               PASSED
TestControleAccesEspaceEtudiant::test_etudiant_authentifie_accede_a_son_espace          PASSED
TestControleAccesEspaceEtudiant::test_visiteur_anonyme_recoit_401_...                   PASSED
TestControleAccesEspaceEtudiant::test_autres_roles_refuses_403_... [x4 rôles]           PASSED
TestChampsInterditsParcoursWeb::test_champs_interdits_rejetes_422_... [x5 variantes]    PASSED

43 passed in 5.67s
```

### 3.2 Suite complète unitaire (après intégration)

**Commande :**
```bash
uv run pytest -m "not integration" -v
```

**Résultat :**
```
337 passed, 1 skipped, 3 deselected, 1 warning in 31.88s
```

- **337 passed** : tous les tests unitaires du projet passent, aucune régression
- **1 skipped** : test de concurrence PostgreSQL (`test_deux_renouvellements_simultanes`)
  — nécessite un vrai serveur PostgreSQL, exclu des tests unitaires par conception
- **1 warning** : clé HMAC courte dans un test de sécurité JWT qui teste volontairement
  une clé faible ; comportement attendu et documenté

### 3.3 Analyse statique — Ruff (lint + sécurité)

**Commande :**
```bash
uv run ruff check tests/test_parcours_f01_refus.py
```

**Résultat :** `All checks passed!`

### 3.4 Analyse statique — Bandit (SAST)

**Commande :**
```bash
uv run bandit -c pyproject.toml -r tests/test_parcours_f01_refus.py -ll -ii
```

**Résultat :** `No issues identified.`

---

## 4. Couverture des scénarios

| Classe de test | Scénarios couverts | Statut final |
| --- | --- | --- |
| `TestParcoursCompletWeb` | Parcours complet F01→F02 avec CSRF réel (inscription, confirmation, connexion, espace, déconnexion) | ✅ PASSED |
| `TestInscriptionEtudiant` | Domaine `@uca.ac.ma`, anti-énumération doublon, champs interdits, mot de passe court, débit | ✅ PASSED |
| `TestConfirmationAdresse` | Lien expiré, déjà utilisé, inconnu, réactivation impossible d'un compte désactivé | ✅ PASSED |
| `TestConnexionEtLimitationDebit` | Connexion valide, anti-énumération 401, compte désactivé 403/401, débit 429 | ✅ PASSED |
| `TestAccesCompteDesactive` | Session active bloquée après désactivation (AUT-02), révocation immédiate | ✅ PASSED |
| `TestCsrfEtSessionWeb` | CSRF obligatoire sur toutes les écritures, expiration session, révocation logout, blocage rejeu cookie | ✅ PASSED |
| `TestControleAccesEspaceEtudiant` | Étudiant autorisé, visiteur 401, autres rôles 403 sans révéler le rôle (BFLA) | ✅ PASSED |
| `TestChampsInterditsParcoursWeb` | Champs `role`, `status`, `owner`, `company_id`, inconnus → 422 | ✅ PASSED |

---

## 5. Historique

| Date | Action |
| --- | --- |
| 10 décembre 2026 | Fichier de tests initial créé avec marqueurs `xfail` en attente des endpoints |
| 10 décembre 2026 | PR `test/93-parcours-f01-refus` ouverte, rapport de preuve initial créé |
| 14 décembre 2026 | Endpoints livrés par Hamza (#115, #116, #126, #133) ; rebase sur `develop` |
| 14 décembre 2026 | 43/43 tests passent — tous les `xfail` retirés par Hamza dans sa livraison |
| 14 décembre 2026 | Suite complète : 337 passed, 0 failed — rapport finalisé |

---

## 6. Références

- `docs/RULES.md` §12 — Tests de sécurité obligatoires
- `docs/conception/matrice-autorisations.md` — Cas AUT-02, OBJ-01, PROP-01
- `docs/OWASP.md` — API1:2023 (BOLA), API5:2023 (BFLA), A07:2025 (Authentication Failures)
- `backend/apps/accounts/permissions.py` — `PermissionDeRole`, `EstCompteActif`
- `backend/apps/accounts/views.py` — `identifier_utilisateur()`, hachage anti-timing
- `backend/config/settings.py` — `DEFAULT_PERMISSION_CLASSES`
