# Preuves de démonstration — Inscription responsable entreprise & contrôle juridique (F01, R3, #129, #136)

Parcours bout en bout exécuté le 18 décembre 2026 dans Chrome (contexte isolé, viewport `1280×900`) sur l'API Django 5.2 LTS + DRF et l'interface React/Vite, avec des **données 100 % fictives** et une boîte e-mail locale sur fichier (`EmailBackend`).

## Périmètre vérifié

- **#129 `[Story F01]`** : inscription web d'un responsable entreprise (`/inscription-entreprise`), saisie des informations juridiques (`forme_juridique`, `ICE`, `IF / IFU`, `RC / RCE`, `adresse`), envoi du lien de confirmation en fragment `#token=`, confirmation dédiée (`/confirmation-entreprise`), maintien du compte inactif après confirmation (règle **R3**), contrôle juridique et validation administrative **F40** (`/administration`), puis connexion et accès à `/espace-entreprise`.
- **#136 `[Abus AS-ENT00]`** : rejet `422 VALIDATION_ERROR` des champs réservés (`role`, `is_active`, `is_staff`, `est_validee`, `status`, `company_id`…) et formats invalides, réponse uniforme `201` sur doublon d'adresse (anti-énumération, aucun oracle sur ICE/IF/RC), protection CSRF obligatoire (`403 CSRF_FAILED`), limitation de débit (`429 THROTTLED` + `Retry-After`), rejet hors JSON (`415`), cloisonnement inter-parcours des jetons et non-exposition des identifiants juridiques dans le catalogue public (`API3 – BOPLA`).

## Vérification des identifiants juridiques (choix d'architecture)

Aucune API REST publique officielle et gratuite n'est ouverte par l'OMPIC (`directinfo.ma`), le portail `ice.gov.ma` ou la DGI marocaine pour interroger automatiquement l'ICE, l'IF ou le RC (et le recours à du scraping ou à une API tierce non officielle contreviendrait aux règles de confidentialité et de sécurité du projet). Le contrôle combine donc :

1. **Validation syntaxique stricte côté serveur** (`InscriptionEntrepriseSerializer`, `SerializerStrict`) : forme juridique issue d'une liste contrôlée (et contrainte SQL `CheckConstraint`), ICE exactement 15 chiffres (`^\d{15}$`), IF / IFU 7 à 10 chiffres (`^\d{7,10}$`), RC / RCE 2 à 64 caractères autorisés sans caractères de contrôle, adresse du siège 5 à 255 caractères.
2. **Contrôle automatique de la clé modulo 97 de l'ICE** (`int(ice) % 97 == 0`) : indicateur temps réel non bloquant sur le formulaire d'inscription (pour ne pas bloquer d'éventuels anciens ICE historiques) et badge dédié côté administrateur (`Clé mod 97 valide` / `Clé à vérifier`).
3. **Aide au contrôle humain F40 (R3)** : affichage complet des informations juridiques dans `/administration` (tableau + modale `<dialog>`), accompagné de liens directs sécurisés (`rel="noopener noreferrer"`) vers les portails officiels [ice.gov.ma](https://www.ice.gov.ma/) et [directinfo.ma](https://www.directinfo.ma/).

## Étapes vérifiées dans Chrome

### 1. Formulaire d'inscription entreprise enrichi (`POST /api/v1/auth/register/company` → `201`)

- Entreprise fictive : **Nova Systèmes (fictif)** (`SARL`, `ICE 001234567000062` → indicateur vert `Clé de contrôle ICE (modulo 97) valide.`, `IF / IFU 12345678`, `RC 45678 - Marrakech`, `12 Bd Mohammed VI, Marrakech`).
- Requête vérifiée : `GET /api/v1/auth/csrf` (`204`) puis `POST /api/v1/auth/register/company` (`201`) contenant strictement les 12 champs autorisés (aucun champ privilégié), réponse uniforme `{"detail": "Si l'adresse est admissible, un e-mail vient d'être envoyé."}`.

![Formulaire d'inscription entreprise rempli avec informations juridiques](./01-formulaire-inscription-juridique.png)

![Écran de confirmation d'envoi d'e-mail](./02-envoi-confirmation.png)

### 2. Confirmation de l'adresse e-mail et blocage R3 (`POST /api/v1/auth/register/company/confirm` → `204`)

- Ouverture du lien reçu dans la boîte mail fictive (`/confirmation-entreprise#token=...`) : le fragment `#token=` est immédiatement retiré de la barre d'adresse (`location.hash === ""`) avant l'envoi en `POST` JSON avec `X-CSRFToken`.
- Après confirmation (`204`), le compte reste **inactif** conformément à la règle **R3** : une tentative de connexion sur `/connexion` est refusée par `POST /api/v1/auth/login` en **`403 Forbidden`** (`code: "ACCOUNT_NOT_ACTIVE"`), sans cookie de session.

![Confirmation d'adresse e-mail entreprise (attente validation administrative R3)](./03-confirmation-email-r3.png)

![Refus de connexion 403 ACCOUNT_NOT_ACTIVE avant validation administrative](./04-refus-connexion-r3.png)

### 3. Contrôle juridique et validation administrative F40 (`/administration`)

- Connexion administratrice fictive (`admin.demo@uca.ac.ma`) : le tableau F40 affiche la colonne **Informations juridiques** (`SARL`, `ICE : 001234567000062` + badge `Clé mod 97 valide`, `IF / IFU : 12345678`, `RC : RC 45678 - Marrakech`).
- La modale `<dialog>` de confirmation récapitule l'ensemble du dossier juridique (dont l'adresse du siège) et propose les liens externes sécurisés vers **Portail ICE** et **DirectInfo (OMPIC)**.
- Validation confirmée : `POST /api/v1/admin/company-accounts/2/validate` → `200 OK` (action atomique journalisée dans `apps.audit`).

![Tableau F40 des comptes entreprise en attente avec informations juridiques](./05-admin-f40-tableau-juridique.png)

![Modale de confirmation F40 avec détail juridique et portails officiels](./06-admin-f40-modale-juridique.png)

### 4. Connexion du responsable entreprise après validation F40

- Après déconnexion administratrice, la connexion de `rh.demo@nova-fictif.ma` aboutit (`200 OK`, cookie `sessionid` `HttpOnly; SameSite=Lax`), redirige vers `/espace-entreprise` et charge `GET /api/v1/company/offers?page=1` (`200 OK`).
- Console JavaScript : **0 exception JS, 0 erreur React, 0 avertissement applicatif** (seuls les statuts HTTP attendus `401` initial non authentifié et `403` du test R3 volontaire apparaissent).

![Espace entreprise accessible après validation F40](./07-espace-entreprise-connecte.png)

## Tests automatisés associés

- **Backend** : `backend/tests/test_inscription_entreprise.py` (28 tests dédiés `#129` + `#136` + infos juridiques / BOPLA / SQL constraint) ; suite complète : **448 tests passés**, `ruff check .` 0 erreur, `spectacular --validate --fail-on-warn` 0 avertissement.
- **Web** : `web/tests/companyRegistration.test.ts`, `web/tests/admin.test.ts` (31 tests unitaires passés), `eslint --max-warnings 0`, `tsc -b` et `vite build` verts.
