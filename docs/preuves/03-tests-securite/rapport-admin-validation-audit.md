# Preuve de tests — Validation des comptes entreprise (F40) et journal d'audit immuable (F45)

Date : 14 décembre 2026
Branche : `feat/45-54-validation-entreprise-audit`
Tickets couverts : `#45` (ADM-04), `#54` (ADM-12), `#56` (AS-ADM02), `#59` (AS-ADM05), `#67` (AS-ADM13)

## 1. Périmètre vérifié

- **F40 — Validation des comptes entreprise (`#45`, R3, R9)** :
  - `GET /api/v1/admin/company-accounts/pending` : liste paginée (`Cache-Control: no-store`), champs minimaux uniquement, consultation journalisée.
  - `POST /api/v1/admin/company-accounts/<id>/validate` : action dédiée atomique avec confirmation explicite (`{"confirmation": true}`), verrouillage `select_for_update()` sur l'utilisateur et l'entreprise, activation simultanée du compte et de l'entreprise, traçabilité des succès et des refus.
  - Règle métier **R3** : la confirmation d'e-mail d'un `responsable_entreprise` enregistre `email_verifie_le` tout en maintenant `is_active = False` jusqu'à la validation administrative ; défense en profondeur dans `identifier_utilisateur` et `EstResponsableEntrepriseValidee`.
- **F45 — Journal d'audit immuable (`#54`, R9)** :
  - `apps.audit` : modèle `EvenementAudit`, service partagé `enregistrer_evenement()`, endpoints strictement en lecture seule `GET /api/v1/admin/audit-logs` et `GET /api/v1/admin/audit-logs/<id>` avec filtres stricts (`action`, `resultat`, `acteur_id`, `date_debut`, `date_fin`) et pagination.
  - Chaque consultation du journal est journalisée une seule fois après lecture du queryset, sans boucle récursive.
- **AS-ADM02 (`#56`)** :
  - Matrice des 4 rôles non-administrateurs (`etudiant`, `responsable_entreprise`, `tuteur_entreprise`, `encadrant`) refusés en `403 ROLE_FORBIDDEN` avec journalisation du refus ; anonyme en `401` ; administrateur désactivé en `403` ; protection CSRF vérifiée avec `Client(enforce_csrf_checks=True)` (`403 CSRF_FAILED`) ; moindre privilège (`is_staff = False`, `is_superuser = False`).
  - Note de jalon : la MFA administrateur (`ADM-01` `#42` / `AS-ADM01` `#55`) est planifiée en Phase P2 selon `docs/ROADMAP.md`.
- **AS-ADM05 (`#59`)** :
  - Refus `409 EMAIL_NOT_VERIFIED` si l'adresse e-mail n'est pas confirmée, `409 COMPANY_VALIDATION_NOT_ELIGIBLE` pour tout rôle/compte non éligible, `409 ALREADY_VALIDATED` en cas de double validation, `404` sur compte inexistant, `422` sur absence de confirmation ou champs forgés (`is_active`, `role`, `is_staff`, `validee_le`).
  - Contrainte SQL (`accounts_entreprise_validation_coherente`, unicité `OneToOneField` `responsable` partagée avec `apps.offers`) et test de concurrence PostgreSQL (`select_for_update` + `ThreadPoolExecutor` / `Barrier`).
- **AS-ADM13 (`#67`)** :
  - API en lecture seule (`POST`/`PUT`/`PATCH`/`DELETE` refusés en `405`), ORM immuable (`save()` sur existant, `delete()`, `QuerySet.update()`, `QuerySet.delete()` lèvent `PermissionError`), interface Django Admin en lecture seule, `on_delete=PROTECT` sur `acteur`, déclencheur PostgreSQL `BEFORE UPDATE OR DELETE` (`audit_evenement_immuable`) vérifié sur PostgreSQL en CI.
  - Assainissement anti-CRLF (`\r`, `\n`, caractères de contrôle remplacés), plafonnement de taille et filtrage automatique des clés sensibles (mots de passe, jetons, cookies, secrets MFA, contenu CV/rapport).

## 2. Vérifications automatisées exécutées en local

| Contrôle | Commande / périmètre | Résultat |
| --- | --- | --- |
| Lint et règles SAST Python | `uv run --python 3.14 --locked --offline ruff check .` | 0 erreur (`All checks passed!`) |
| Tests backend (dont ASVS, F40, F45, AS-ADM02/05/13) | `uv run --python 3.14 --locked --offline pytest -m "not integration" --cov --cov-report=term-missing` | 268 réussis, 0 échec, couverture globale 98 % (**100 % sur `apps/audit/*` et `apps/accounts/admin_views.py`**) |
| Migrations Django | `python manage.py makemigrations --check --dry-run` | `No changes detected` |
| Durcissement déploiement | `python manage.py check --deploy --fail-level WARNING` | 0 erreur, 0 avertissement |
| Contrat OpenAPI | `python manage.py spectacular --validate --fail-on-warn` | 0 avertissement |
| Tests unitaires web | `cd web && npm test` | 17 réussis, 0 échec |
| Lint + TypeScript + Build web | `cd web && npm run lint && npm run build` | 0 erreur, 0 avertissement |

Note : les 2 nouveaux tests marqués `@pytest.mark.integration` (concurrence `select_for_update` sur PostgreSQL pour `AS-ADM05` et déclencheur SQL d'immuabilité PostgreSQL pour `AS-ADM13`) s'exécutent dans le job CI `tests` connecté à PostgreSQL et Redis.

## 3. Preuves end-to-end en conditions réelles (Chrome)

Scénario exécuté contre l'application web Vite (`http://localhost:5174`) reliée à l'API Django (`http://127.0.0.1:8001`) sur une base SQLite temporaire peuplée uniquement de données fictives :

1. **Refus non-administrateur (AS-ADM02)** : connexion de l'étudiante fictive `etudiant.demo@uca.ac.ma` puis accès direct à `/administration` → réponse `403 ROLE_FORBIDDEN`, affichage de l'écran « Accès restreint », aucune donnée administrative exposée, refus journalisé côté serveur.
2. **Liste des comptes entreprise en attente (F40, AS-ADM05)** : connexion de l'administrateur fictif `admin.demo@uca.ac.ma` → redirection automatique vers `/administration` ; `Atlas Tech (fictif)` (e-mail confirmé) est validable tandis que `Beta Labs (fictif)` (e-mail non confirmé) a son bouton désactivé (`E-mail non confirmé`).

![Comptes entreprise en attente](admin-45-01-entreprises-attente.png)

3. **Confirmation explicite par modale native `<dialog>` (F40)** : clic sur `Valider` pour `Atlas Tech (fictif)` → ouverture de la modale récapitulant l'entreprise, le responsable et l'adresse e-mail, avec bouton sécurisé `Annuler` et action `Confirmer la validation`.

![Modale de confirmation de validation](admin-45-02-confirmation-validation.png)

4. **Validation effective et mise à jour de la file d'attente (F40)** : après confirmation (`POST .../validate` avec CSRF et `{"confirmation": true}`), bandeau de succès, retrait d'`Atlas Tech (fictif)` de la liste et maintien de `Beta Labs (fictif)`.

![Validation confirmée et liste mise à jour](admin-45-03-entreprise-validee.png)

5. **Consultation et filtrage du journal d'audit en lecture seule (F45, AS-ADM13)** : ouverture de l'onglet « Journal d'audit (lecture seule) », vérification des événements tracés (dont la validation `Succès` et le refus étudiant `Refus`), filtrage par action `Validation d'un compte entreprise` et absence totale de boutons de modification ou de suppression.

![Journal d'audit filtré en lecture seule](admin-54-04-journal-audit.png)

6. **Déconnexion et contrôle de session** : déconnexion vers `/connexion`, puis nouvel accès à `/administration` redirigé automatiquement vers `/connexion`.
