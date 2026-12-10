# Rapport de tests de sécurité — Parcours F01/F02 : refus attendus

**Auteure :** Samia Rouigui  
**Date :** 10 décembre 2026  
**Issue :** #93 (sous-tâche tests)  
**Branche :** `test/93-parcours-f01-refus`  
**Fichier testé :** `backend/tests/test_parcours_f01_refus.py`  
**Pratique DevSecOps :** Tier 1 — Tests de sécurité automatisés

---

## 1. Objectif

Vérifier que le parcours d'authentification F01/F02 applique correctement les trois refus de
sécurité définis dans la matrice d'autorisations :

| Scénario | Référence |
| --- | --- |
| Compte désactivé (`is_active=False`) | RULES.md §12 — AUT-02 |
| Session terminée (logout révoque l'accès) | ARCHITECTURE.md §3 — D10 |
| Accès à une ressource réservée à un autre rôle (BFLA) | OWASP API5:2023 |

Ces tests couvrent également :
- L'anti-énumération des comptes (401 identique que l'email existe ou non)
- L'accès hors périmètre BOLA (404 identique objet absent ou hors périmètre)
- Le rejet des champs interdits côté client (`role`, `status`, `owner`)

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

Conséquence : désactiver un compte depuis l'interface admin révoque l'accès immédiatement,
sans attendre l'expiration de la session.

### 2.2 Refus par défaut

`settings.py` configure DRF avec `IsAuthenticated` comme permission par défaut :
tout endpoint sans permission explicite refuse les requêtes anonymes avec 401 ou 403.

### 2.3 Séparation 401 / 403 pour les comptes désactivés

| Situation | Code retourné | Raison |
| --- | --- | --- |
| Email inexistant ou mauvais mot de passe | `401 INVALID_CREDENTIALS` | Anti-énumération : réponse identique |
| Compte désactivé + bon mot de passe | `403 ACCOUNT_NOT_ACTIVE` | Distingue l'état du compte sans révéler son existence si le mdp est faux |
| Compte désactivé + mauvais mot de passe | `401 INVALID_CREDENTIALS` | Ne révèle pas que le compte est désactivé |

---

## 3. Résultats des vérifications locales

### 3.1 Exécution des tests

**Commande :**
```bash
uv run pytest tests/test_parcours_f01_refus.py -v
```

**Résultat :**
```
platform win32 -- Python 3.13.5, pytest-9.1.1
django: version: 5.2.18, settings: config.settings

collected 24 items

TestInscriptionEtudiant::test_inscription_valide_retourne_201              XFAIL
TestInscriptionEtudiant::test_inscription_ne_confirme_pas_existence_compte XFAIL
TestInscriptionEtudiant::test_role_impose_cote_serveur                     XFAIL
TestInscriptionEtudiant::test_mot_de_passe_trop_court_rejete_422           XFAIL
TestInscriptionEtudiant::test_champ_inconnu_rejete_422                     XFAIL
TestConnexion::test_connexion_valide_retourne_200                          XFAIL
TestConnexion::test_identifiants_incorrects_retourne_401                   XFAIL
TestConnexion::test_email_inexistant_retourne_401_identique                XFAIL
TestConnexion::test_compte_desactive_mot_de_passe_correct_retourne_403     XFAIL
TestConnexion::test_compte_desactive_mauvais_mot_de_passe_retourne_401     XFAIL
TestAccesCompteDesactive::test_compte_desactive_ne_peut_pas_acceder_au_profil XFAIL
TestAccesCompteDesactive::test_desactivation_revoque_acces_immediat        XFAIL
TestDeconnexion::test_logout_invalide_la_session                           XFAIL
TestDeconnexion::test_double_logout_ne_genere_pas_derreur_serveur          XFAIL
TestBFLA::test_etudiant_ne_peut_pas_acceder_aux_utilisateurs_admin         XFAIL
TestBFLA::test_etudiant_ne_peut_pas_creer_une_offre                        XFAIL
TestBFLA::test_etudiant_ne_peut_pas_valider_une_convention                 XFAIL
TestBFLA::test_responsable_ne_peut_pas_consulter_utilisateurs_admin        XFAIL
TestBFLA::test_utilisateur_non_authentifie_recoit_401                      XFAIL
TestBOLA::test_etudiant_ne_voit_pas_candidature_dun_autre                  XPASS
TestBOLA::test_etudiant_ne_voit_pas_cv_dun_autre                           XPASS
TestChampsInterdits::test_patch_me_avec_role_rejete                        XFAIL
TestChampsInterdits::test_patch_me_avec_status_rejete                      XFAIL
TestChampsInterdits::test_patch_me_champ_inconnu_rejete_422                XFAIL

22 xfailed, 2 xpassed in 2.73s
```

**Interprétation des statuts :**

- `XFAIL` (expected failure) : le test échoue comme prévu car les endpoints
  `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `POST /api/v1/auth/register/student`
  et `GET /api/v1/me` ne sont pas encore implémentés (dépendance issue #93 — Hamza).
  Ce statut est correct et intentionnel.

- `XPASS` (unexpected pass) : les deux tests `TestBOLA` passent car Django répond 404
  "route inconnue" pour `/api/v1/applications/999` et `/api/v1/cvs/99999/content`.
  Ce n'est pas encore le vrai contrôle d'accès par queryset filtré. Ces tests seront
  validés définitivement à la livraison des endpoints métier.

### 3.2 Suite complète unitaire

**Commande :**
```bash
uv run pytest -m "not integration" -v
```

**Résultat :**
```
55 passed, 1 deselected, 22 xfailed, 2 xpassed in 3.18s
```

Aucune régression introduite sur les 55 tests existants.

### 3.3 Analyse statique — Ruff (lint + sécurité)

**Commande :**
```bash
uv run ruff check tests/test_parcours_f01_refus.py
```

**Résultat :**
```
All checks passed!
```

### 3.4 Analyse statique — Bandit (SAST)

**Commande :**
```bash
uv run bandit -c pyproject.toml -r tests/test_parcours_f01_refus.py -ll -ii
```

**Résultat :**
```
No issues identified.

Total issues (by severity):   High: 0  Medium: 0  Low: 0
Total issues (by confidence): High: 0  Medium: 0  Low: 0
```

---

## 4. Couverture des scénarios

| ID matrice | Scénario | Classe de test | Statut |
| --- | --- | --- | --- |
| AUT-02 | Compte désactivé refusé même avec session | `TestAccesCompteDesactive` | `XFAIL` — attend `GET /api/v1/me` |
| AUT-02 | Compte désactivé + bon mot de passe → 403 | `TestConnexion` | `XFAIL` — attend `POST /api/v1/auth/login` |
| AUT-02 | Compte désactivé + mauvais mot de passe → 401 | `TestConnexion` | `XFAIL` — attend `POST /api/v1/auth/login` |
| — | Désactivation révoque l'accès immédiatement | `TestAccesCompteDesactive` | `XFAIL` — attend `GET /api/v1/me` |
| — | Logout révoque la session | `TestDeconnexion` | `XFAIL` — attend `POST /api/v1/auth/logout` |
| — | Double logout ne génère pas d'erreur 500 | `TestDeconnexion` | `XFAIL` — attend `POST /api/v1/auth/logout` |
| API5 | Étudiant accède à une ressource admin → 403 | `TestBFLA` | `XFAIL` — attend endpoints métier |
| API5 | Responsable accède à une ressource admin → 403 | `TestBFLA` | `XFAIL` — attend endpoints métier |
| API5 | Anonyme sur endpoint protégé → 401 | `TestBFLA` | `XFAIL` — attend endpoints métier |
| API1/OBJ-01 | Étudiant lit candidature d'un autre → 404 | `TestBOLA` | `XPASS` — route absente, à valider avec le vrai endpoint |
| API1/OBJ-01 | Étudiant lit CV d'un autre → 404 | `TestBOLA` | `XPASS` — route absente, à valider avec le vrai endpoint |
| API3/PROP-01 | Injection de `role` dans le payload → rejeté | `TestChampsInterdits` | `XFAIL` — attend `PATCH /api/v1/me` |
| — | Anti-énumération à l'inscription | `TestInscriptionEtudiant` | `XFAIL` — attend `POST /api/v1/auth/register/student` |

---

## 5. Dépendances

Ces tests deviendront verts (`PASSED`) dès que les endpoints suivants seront livrés :

| Endpoint | Responsable | Tests débloqués |
| --- | --- | --- |
| `POST /api/v1/auth/register/student` | Hamza (#93) | `TestInscriptionEtudiant` |
| `POST /api/v1/auth/login` | Hamza (#93) | `TestConnexion`, `TestDeconnexion` |
| `POST /api/v1/auth/logout` | Hamza (#93) | `TestDeconnexion` |
| `GET /api/v1/me` | Hamza (#93) | `TestAccesCompteDesactive`, `TestChampsInterdits` |
| `GET /api/v1/admin/users` | Issue à venir | `TestBFLA` |
| `POST /api/v1/offers` | Issue à venir | `TestBFLA` |
| `GET /api/v1/applications/{id}` | Issue à venir | `TestBOLA` (vrai contrôle d'accès) |
| `GET /api/v1/cvs/{id}/content` | Issue à venir | `TestBOLA` (vrai contrôle d'accès) |

**Point de coordination :** le préfixe `/api/v1/` est utilisé conformément à ARCHITECTURE.md §4.
À confirmer avec Hamza avant de retirer les marqueurs `xfail`.

---

## 6. Procédure de finalisation

Quand Hamza livre un endpoint, procéder dans cet ordre :

1. Retirer le marqueur `@pytest.mark.xfail` de la classe correspondante
2. Relancer : `uv run pytest tests/test_parcours_f01_refus.py -v`
3. Vérifier que les tests passent en `PASSED` (et non en `FAILED`)
4. Si un test échoue : diagnostiquer si c'est l'endpoint ou le test qui est incorrect,
   corriger la cause, ne pas remettre le marqueur `xfail`
5. Relancer la suite complète : `uv run pytest -m "not integration" -v`
6. Mettre à jour ce rapport avec la date et le résultat

---

## 7. Références

- `docs/RULES.md` §12 — Tests de sécurité obligatoires
- `docs/conception/matrice-autorisations.md` — Cas AUT-02, OBJ-01, PROP-01
- `docs/OWASP.md` — API1:2023 (BOLA), API5:2023 (BFLA)
- `backend/apps/accounts/permissions.py` — `PermissionDeRole.has_permission()`
- `backend/config/settings.py` — `DEFAULT_PERMISSION_CLASSES`
