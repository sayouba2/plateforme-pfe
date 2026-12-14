# Rapport de tests de sécurité et preuve web — Parcours F01/F02 (#117)

- **Base initiale :** Samia Rouigui (`test/93-parcours-f01-refus`, 10 décembre 2026)
- **Finalisation sur `develop` :** 14 décembre 2026
- **Tickets :** [#117](https://github.com/sayouba2/plateforme-pfe/issues/117) (sous-tâche de [#93](https://github.com/sayouba2/plateforme-pfe/issues/93), s'appuyant sur [#115](https://github.com/sayouba2/plateforme-pfe/issues/115) et [#116](https://github.com/sayouba2/plateforme-pfe/issues/116))
- **Branche :** `test/117-parcours-inscription-session-web`
- **Fichier de tests :** [`backend/tests/test_parcours_f01_refus.py`](../../../backend/tests/test_parcours_f01_refus.py)
- **Pratique DevSecOps :** Tier 1 — Automated Security Testing

---

## 1. Objectif et traçabilité du ticket #117

Valider de bout en bout le parcours web d'inscription étudiante (F01) et de gestion de session (F02) avec des données et une boîte de réception fictives, ainsi que les refus de sécurité attendus selon le contrat [#115](../../conception/openapi-etudiant-web.yaml) et la [matrice d'autorisations](../../conception/matrice-autorisations.md) :

| Scénario (#117) | Exigence vérifiée | Classe dans `test_parcours_f01_refus.py` | Statut |
| --- | --- | --- | --- |
| 1. Parcours complet F01 → F02 | Inscription `@uca.ac.ma`, refus avant confirmation (`403`), confirmation (`204`), connexion (`200`), accès `/me` et `/student/me`, déconnexion (`204`) avec CSRF réel | `TestParcoursCompletWeb` | ✅ `PASSED` |
| 2. Domaine & anti-énumération | Adresses hors domaine/sous-domaines refusées (`422`) ; doublon sur compte actif ou en attente → même réponse publique `201` sans altérer le compte existant | `TestInscriptionEtudiant` | ✅ `PASSED` |
| 3. Liens invalides & compte désactivé | Lien expiré, déjà utilisé ou inconnu (`422 CONFIRMATION_LINK_INVALID`) sans changer l'état ; compte désactivé refusé (`403`/`401`) et révocation immédiate (AUT-02) | `TestConfirmationAdresse`, `TestConnexionEtLimitationDebit`, `TestAccesCompteDesactive` | ✅ `PASSED` |
| 4. Identifiants invalides & débit | Réponse générique identique (`401 INVALID_CREDENTIALS`) ; dépassement du seuil connexion/inscription → `429 THROTTLED` + `Retry-After` | `TestConnexionEtLimitationDebit`, `TestInscriptionEtudiant` | ✅ `PASSED` |
| 5. CSRF & cycle de vie session | `403 CSRF_FAILED` sans jeton sur toutes les écritures web ; session expirée ou révoquée à la déconnexion → `401 NOT_AUTHENTICATED` (rejeu cookie bloqué, double logout sans `500`) | `TestCsrfEtSessionWeb` | ✅ `PASSED` |
| 6. Contrôle d'accès & champs interdits | Étudiant autorisé (`200`), visiteur (`401`), 4 autres rôles en `403 ROLE_FORBIDDEN` sans révéler le rôle attendu (API5) ; champs forgés/inconnus rejetés en `422` (API3) | `TestControleAccesEspaceEtudiant`, `TestChampsInterditsParcoursWeb` | ✅ `PASSED` |

> **Évolution depuis le brouillon `test/93-parcours-f01-refus`** : tous les marqueurs `@pytest.mark.xfail` sur les endpoints F01/F02 ont été levés (`0 xfail`, `0 xpass`). Les anciens cas exploratoires portant sur des endpoints métier hors périmètre de #117 (`/api/v1/admin/users`, `/api/v1/offers`, `/api/v1/admin/conventions/1/validate`, `/api/v1/applications/999`, `/api/v1/cvs/99999/content`, `PATCH /api/v1/me` — phases P1/P2 ultérieures) ont été retirés de ce fichier pour éviter des `XPASS` trompeurs sur routes inexistantes ; ils seront implémentés avec leurs stories dédiées (F03, F11, F20, F41, F43).

---

## 2. Résultats des vérifications automatisées

### 2.1 Suite dédiée au ticket #117

```bash
uv run --locked pytest tests/test_parcours_f01_refus.py -v
```

- **Résultat :** **`43 passed in 7.13s`** (`0 failed`, `0 xfailed`, `0 xpassed`), Python 3.14.4, Django 5.2.20, pytest 9.2.0.

### 2.2 Suite backend complète (hors services PostgreSQL/Redis) et qualité

| Contrôle | Commande | Résultat |
| --- | --- | --- |
| Tests backend complets + couverture | `uv run --locked pytest -m "not integration" --cov` | ✅ **228 passed**, 1 skipped (concurrence PostgreSQL), 1 deselected (Redis) — **96 % de couverture** (100 % sur `apps/accounts/views.py`, `mobile.py`, `permissions.py`, `serializers.py`) |
| Lint + règles de sécurité Ruff (`S`, `DJ`) | `uv run --locked ruff check .` | ✅ `All checks passed!` |
| Tests unitaires web (F01 + F02) | `node --experimental-strip-types --test tests/*.test.ts` | ✅ **13 / 13 passed** (`login.test.ts`, `registration.test.ts`) |

*(Les tests d'intégration PostgreSQL et Redis ainsi que SonarQube Cloud, Opengrep, OSV-Scanner, Hadolint/Syft/Grype, ZAP et zizmor sont exécutés par la pipeline CI sur la PR.)*

---

## 3. Preuve du parcours web de bout en bout (données fictives)

Le parcours complet a été exécuté dans **Google Chrome** contre le client web React (Vite) et l'API Django réels, sur une même origine locale (`http://localhost:5174`, proxy `/api` → `http://127.0.0.1:8001`), avec une base SQLite temporaire, une boîte e-mail locale fictive (`filebased.EmailBackend`) et un compte fictif (`Lina Exemple`, `lina.exemple@uca.ac.ma`).

### 3.1 Déroulé et réponses observées

| Étape | Action dans le navigateur | Requêtes réseau observées | Résultat UI & sécurité |
| --- | --- | --- | --- |
| 1 | Soumission du formulaire `/inscription` (`Lina Exemple`, `lina.exemple@uca.ac.ma`, CGU cochées) | `GET /api/v1/auth/csrf` → `204`, `POST /api/v1/auth/register/student` → `201` | Écran « Vérifiez votre boîte de réception », message générique anti-énumération, e-mail généré dans la boîte fictive avec lien `/confirmation#token=...` |
| 2 | Tentative de connexion sur `/connexion` **avant** confirmation | `GET /api/v1/auth/csrf` → `204`, `POST /api/v1/auth/login` → **`403 ACCOUNT_NOT_ACTIVE`** | Refus affiché : « Votre compte est inactif ou en attente de confirmation par e-mail. » |
| 3 | Ouverture du lien reçu `/confirmation#token=...` puis clic sur « Confirmer mon adresse » | `GET /api/v1/auth/csrf` → `204`, `POST /api/v1/auth/register/student/confirm` → **`204`** | Fragment `#token=` retiré de la barre d'adresse par `history.replaceState` ; écran « Compte activé » |
| 4 | Connexion sur `/connexion` **après** confirmation, redirection vers `/espace-etudiant` puis **rechargement complet** | `POST /api/v1/auth/login` → **`200`** (`Set-Cookie: sessionid=...; HttpOnly; Max-Age=28800; SameSite=Lax`, `Cache-Control: no-store`, rotation `csrftoken`) ; après reload : `GET /api/v1/me` → `200`, `GET /api/v1/student/me` → `200` | Espace étudiant affiché (`Lina Exemple`, rôle `etudiant`, `#1`) ; session conservée après actualisation ; `document.cookie` ne voit pas `sessionid` (`HttpOnly`) et aucun jeton dans `localStorage` ni `sessionStorage` |
| 5 | Clic sur « Se déconnecter », puis accès direct à `/espace-etudiant` | `POST /api/v1/auth/logout` → **`204`** (`sessionid=""; Max-Age=0`) ; accès direct : `GET /api/v1/me` → **`401`** | Redirection immédiate vers `/connexion` (session révoquée côté serveur) |

### 3.2 Captures d'écran du parcours

**1. Inscription soumise (compte en attente, réponse générique `201`)**

![Confirmation d'envoi d'e-mail après inscription](parcours-117-01-inscription-envoyee.png)

**2. Connexion refusée avant confirmation (`403 ACCOUNT_NOT_ACTIVE`)**

![Refus de connexion avant confirmation de l'adresse e-mail](parcours-117-02-refus-avant-confirmation.png)

**3. Compte activé après validation du lien reçu dans la boîte fictive (`204`)**

![Écran Compte activé après confirmation](parcours-117-03-compte-active.png)

**4. Espace étudiant ouvert après connexion et conservé après actualisation (`200`, cookie `HttpOnly`)**

![Espace étudiant authentifié de Lina Exemple](parcours-117-04-espace-etudiant-connecte.png)

**5. Retour sur `/connexion` après déconnexion (`204`) et rejet d'un accès direct à `/espace-etudiant` (`401`)**

![Redirection vers la connexion après déconnexion](parcours-117-05-deconnexion-et-redirection.png)

---

## 4. Références

- [`docs/conception/openapi-etudiant-web.yaml`](../../conception/openapi-etudiant-web.yaml) — Contrat API web F01/F02 (#115)
- [`docs/conception/matrice-autorisations.md`](../../conception/matrice-autorisations.md) — Cas AUT-01, AUT-02, AUT-03
- [`docs/conception/exigences-asvs.md`](../../conception/exigences-asvs.md) — Couverture ASVS 5.0 niveau 2
- [`docs/preuves/03-tests-securite/parcours-inscription-f01.md`](parcours-inscription-f01.md) — Preuve complémentaire F01 (#116)
