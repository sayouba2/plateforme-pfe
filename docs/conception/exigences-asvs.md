# Exigences de sécurité web et API — OWASP ASVS 5.0 (niveau 2)

L'application web (React / Vite) et l'API (Django 5.2 LTS + DRF) visent la conformité
[OWASP ASVS 5.0 niveau 2](https://owasp.org/www-project-application-security-verification-standard/),
conformément au [PRD](../PRD.md#8-exigences-non-fonctionnelles). Ce document complète
[OWASP.md](../OWASP.md) (risques des 4 Top 10) et la matrice mobile MASVS 2.1.

Version 0.2 — 14 décembre 2026. État mesuré sur le périmètre livré à cette date : socle backend/web/mobile,
parcours d'inscription et d'authentification étudiant web (session + CSRF, F01/F02), authentification
mobile JWT avec rotation/révocation serveur, validation administrative des comptes entreprise (F40)
et journal d'audit immuable en lecture seule (`apps.audit`, F45).

## Mode d'emploi

- **Statut** :
  - `Couvert` : exigences applicables au périmètre actuel, implémentées et vérifiées par tests automatisés
    ou contrôles bloquants de la pipeline CI.
  - `Partiel` : une partie des contrôles est livrée et testée sur le socle / F01–F02 ; le reste dépend
    des phases P1–P3 ou de l'infrastructure de préproduction/production (Nginx, MinIO, MFA, `apps.audit`, IA).
  - `À livrer (Px)` : exigence retenue, non encore implémentée (spécifiée dans la conception).
  - `Non applicable` : toujours justifié explicitement et à réévaluer si l'architecture évolue.
- Les tests automatisés dédiés au socle et à l'authentification sont regroupés dans
  `backend/tests/test_asvs.py`, en complément de `test_securite_socle.py`, `test_comptes.py`,
  `test_auth_api.py`, `test_auth_mobile.py`, `test_admin_validation_entreprise.py`, `test_audit.py`,
  `test_pagination.py`, `test_configuration_deploiement.py`, `test_cache_integration.py`,
  `web/tests/login.test.ts` et `web/tests/admin.test.ts`.

## Synthèse des 17 chapitres ASVS 5.0

| Chapitre | Domaine | Applicable | État actuel | Complétion |
| --- | --- | --- | --- | --- |
| V1 | Encoding and Sanitization | Oui | Couvert | Continu |
| V2 | Validation and Business Logic | Oui | Partiel | P1–P2 (concurrence et transitions métier) |
| V3 | Web Frontend Security | Oui | Partiel | Préprod (CSP et HSTS sur Nginx) |
| V4 | API and Web Service | Oui | Couvert (périmètre actuel) | Continu (nouveaux endpoints P1–P3) |
| V5 | File Handling | Oui | Couvert (CV + Rapports PDF) | Préprod (MinIO) |
| V6 | Authentication | Oui | Couvert (périmètre actuel) | Continu (verrouillage AS-E09) |
| V7 | Session Management | Oui | Partiel | P2 (timeout d'inactivité et admin) |
| V8 | Authorization | Oui | Partiel | P1–P3 (BOLA/BOPLA de la matrice) |
| V9 | Self-contained Tokens | Oui | Couvert (JWT mobile) | Continu (révocation globale P2) |
| V10 | OAuth and OIDC | Non | Non applicable | — |
| V11 | Cryptography | Oui | Couvert | Continu |
| V12 | Secure Communication | Oui | Partiel | Préprod (TLS Nginx et SMTP prod) |
| V13 | Configuration | Oui | Partiel | P2 (`/admin/` restreint) et préprod |
| V14 | Data Protection | Oui | Partiel | Préprod (rétention loi 09-08, sauvegardes) |
| V15 | Secure Coding and Architecture | Oui | Partiel | P1–P3 (concurrence métier) |
| V16 | Security Logging and Error Handling | Oui | Partiel | P1 (`apps.audit` livré) et préprod (Loki/Grafana) |
| V17 | WebRTC | Non | Non applicable | — |

---

## V1 — Encoding and Sanitization

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V1.1 | Architecture d'encodage contextuel | Partiel | Sérialisation JSON DRF côté API ; échappement JSX par défaut côté React (aucun `dangerouslySetInnerHTML`) | SonarQube Cloud, revue de code |
| v5.0.0-V1.2 | Prévention des injections (SQL, commandes, XSS) | Partiel | ORM Django exclusivement ; aucune requête SQL brute construite ; rendu React échappé | Opengrep (`django-sql-brut-construit`), Ruff (`S608`), SonarQube Cloud, ZAP |
| v5.0.0-V1.3 | Assainissement des contenus non fiables | Couvert | Rendu texte brut des textes riches (profils, offres, rapports, sorties RAG), validation stricte par schéma des sorties IA (`apps.assistant.engine.valider_sortie_modele`, échec fermé) | `test_assistant_rag.py`, `web/tests/assistant.test.ts`, `web/tests/offers.test.ts`, ZAP |

## V2 — Validation and Business Logic

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V2.1 | Règles de validation et de logique métier documentées | Couvert | [PRD](../PRD.md#6-règles-métier), [matrice d'autorisations](matrice-autorisations.md), [contrat OpenAPI](openapi-etudiant-web.yaml) | Revue documentaire |
| v5.0.0-V2.2 | Validation stricte des entrées côté serveur | Couvert (F01/F02/F10/F20/F40/F45) | `SerializerStrict` refuse tout champ ou paramètre inconnu/forgé (`additionalProperties: false`) ; validation stricte `@uca.ac.ma` et identifiants juridiques entreprise (forme juridique, ICE 15 chiffres + contrôle mod 97, IF/IFU, RC/RCE, adresse) ; bornes de longueur et rejet des caractères de contrôle | `test_asvs.py` (`V2.2`), `test_auth_api.py`, `test_inscription_entreprise.py`, `test_offres_catalogue.py` |
| v5.0.0-V2.3 | Intégrité des règles et transitions métier | Couvert (P1–P2) | Livré pour R1, R2, R3, F01, F20, F23/F24/F41 conventions, F42 affectations, F43 utilisateurs, F11/F12 retrait, F13 rapport final (`en_cours → termine`) et F32/F33 évaluation unique (`termine → evalue`, `EVAL-01`) | `test_inscription_entreprise.py`, `test_admin_validation_entreprise.py`, `test_admin_gestion_utilisateurs.py`, `test_candidatures.py`, `test_conventions_stages_suivi.py`, `test_rapports_evaluations.py` (PostgreSQL) |
| v5.0.0-V2.4 | Contrôles anti-automatisation et anti-abus | Couvert (socle/F01/F02/F10) | Limitation de débit DRF (global + `inscription` 5/h, `confirmation` 10/min, `connexion` 5/min par IP+e-mail haché), `NUM_PROXIES=1` contre l'usurpation `X-Forwarded-For`, Redis partagé, pagination bornée à 100 (`page_size=100000` plafonné) | `test_asvs.py` (`V2.4`), `test_auth_api.py`, `test_inscription_entreprise.py`, `test_auth_mobile.py`, `test_pagination.py`, `test_offres_catalogue.py`, `test_cache_integration.py` |

## V3 — Web Frontend Security

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V3.1 | Politique de sécurité front-end documentée | Couvert | [ARCHITECTURE.md](../ARCHITECTURE.md) (D10, D11), [RULES.md](../RULES.md#7-web-react) | Revue |
| v5.0.0-V3.2 | Prévention d'interprétation involontaire de contenu | Couvert | `SECURE_CONTENT_TYPE_NOSNIFF = True` (`X-Content-Type-Options: nosniff`) ; réponses API en `application/json` | `test_securite_socle.py`, `test_asvs.py` (`V3.4`) |
| v5.0.0-V3.3 | Configuration sécurisée des cookies | Couvert | `sessionid` : `HttpOnly`, `SameSite=Lax`, `Secure` hors `DEBUG`, `Max-Age=28800` ; `csrftoken` : `SameSite=Lax`, `Secure` hors `DEBUG` (lisible par JS pour le schéma double-submit Django) | `test_asvs.py` (`V3.3`), `check --deploy` |
| v5.0.0-V3.4 | En-têtes de sécurité navigateur | Partiel | En place côté Django : `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Cross-Origin-Opener-Policy: same-origin`, HSTS configurable (`SECURE_HSTS_SECONDS`). Reste : `Content-Security-Policy` stricte servie par Nginx | `test_asvs.py` (`V3.4`), `check --deploy`, ZAP |
| v5.0.0-V3.5 | Séparation d'origine et protection CSRF | Couvert | Même origine web/API (D11), `CORS_ALLOWED_ORIGINS = []` par défaut, `csrf_protect` sur toutes les écritures web (y compris publiques), client web `credentials: 'same-origin'` + `redirect: 'error'` + rejet cross-origin | `test_asvs.py` (`V3.5`), `test_auth_api.py`, `web/tests/login.test.ts`, Opengrep (`django-csrf-exempt`) |

## V4 — API and Web Service

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V4.1 | Sécurité générique des services web | Couvert | Refus par défaut (`IsAuthenticated`), versionnage `/api/v1/`, `JSONRenderer` uniquement (pas de `BrowsableAPIRenderer` HTML), méthodes HTTP non autorisées refusées en `405`, OpenAPI généré (`drf-spectacular`) et désactivé par défaut | `test_asvs.py` (`V4.1`), `test_securite_socle.py`, ZAP |
| v5.0.0-V4.2 | Validation de la structure des messages HTTP | Couvert | `JSONParser` strict (`400 MALFORMED_REQUEST` sur JSON invalide, `415 UNSUPPORTED_MEDIA_TYPE` hors `application/json`), validation schéma stricte (`422`) | `test_asvs.py` (`V4.2`), `test_auth_api.py` |
| v5.0.0-V4.3 | Sécurité GraphQL | Non applicable | L'API est exclusivement REST/JSON ; aucun endpoint GraphQL n'est exposé | Revue d'architecture |
| v5.0.0-V4.4 | Sécurité WebSockets | Non applicable | Messagerie temps réel et WebSockets hors périmètre ([PRD §9](../PRD.md#9-hors-périmètre)) | Revue d'architecture |

## V5 — File Handling

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V5.1 | Politique de gestion de fichiers documentée | Couvert | [RULES.md §5](../RULES.md#5-fichiers-cv-rapports), [ARCHITECTURE.md §5](../ARCHITECTURE.md#5-fichiers) (D12) | Revue |
| v5.0.0-V5.2 | Validation des téléversements et du contenu | Couvert (CV & Rapports PDF) | Vérification signature réelle `%PDF-1./2.`, structure `obj`/`endobj` + `%%EOF`, rejet des directives actives (`/JavaScript`, `/JS`, `/Launch`), taille max 5 Mo (R7) | `test_candidatures.py` (`AS-ETU04`), `test_rapports_evaluations.py` (`ETU-06`) |
| v5.0.0-V5.3 | Stockage sécurisé des fichiers | Couvert (CV & Rapports PDF) | Nom régénéré en UUID pur (`cv/<uuid>.pdf`, `reports/<uuid>.pdf`), contrôle `is_relative_to()` anti path-traversal, stockage hors dossier statique/public | `test_candidatures.py`, `test_rapports_evaluations.py` |
| v5.0.0-V5.4 | Téléchargement sécurisé | Couvert (CV & Rapports PDF) | Téléchargement exclusivement via l'API (`/applications/<id>/cv`, `/supervisor/stages/<id>/cv`, `/reports/<id>/download`) après contrôle d'accès par rôle/propriétaire/affectation, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` et trace `TELECHARGEMENT_DOCUMENT` sans contenu | `test_candidatures.py`, `test_rapports_evaluations.py` (`ENC-06`, `ENC-07`, `ETU-06`) |

## V6 — Authentication

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V6.1 | Politique d'authentification documentée | Couvert | [ARCHITECTURE.md §3](../ARCHITECTURE.md#3-authentification-et-autorisation), [contrat OpenAPI](openapi-etudiant-web.yaml) | Revue |
| v5.0.0-V6.2 | Sécurité des mots de passe | Partiel | 12 à 128 caractères sans règle de composition arbitraire, espaces et Unicode conservés sans troncature (`trim_whitespace=False`, Argon2id), validateurs Django (`MinimumLengthValidator`, `CommonPasswordValidator`, `NumericPasswordValidator`, `UserAttributeSimilarityValidator`). Limite connue : liste de mots de passe compromis limitée à celle de Django (à renforcer avant prod) | `test_asvs.py` (`V6.2`), `test_auth_api.py` |
| v5.0.0-V6.3 | Sécurité générale de l'authentification | Partiel | Anti-énumération sur inscription (étudiant et entreprise) et connexion, hachage factice en temps constant (`_HACHAGE_FACTICE`), compte inactif refusé, limitation de débit 5/min par IP+e-mail. Reste : verrouillage temporaire complémentaire (AS-E09) | `test_asvs.py` (`V6.3`), `test_auth_api.py`, `test_inscription_entreprise.py`, `test_auth_mobile.py` |
| v5.0.0-V6.4 | Cycle de vie et récupération des facteurs | Couvert (périmètre actuel) | Confirmation d'e-mail par jeton 256 bits SHA-256 (usage unique, TTL 24 h, cloisonnement étudiant/entreprise), réinitialisation F05 (TTL 30 min, anti-énumération, usage unique sous `select_for_update`, conserve MFA et état désactivé) et changement de mot de passe F03 (vérification ancien MDP + révocation des autres sessions web et mobile) | `test_asvs.py` (`V6.3`, `V6.4`), `test_auth_api.py`, `test_inscription_entreprise.py`, `test_mfa_profils_reset.py` |
| v5.0.0-V6.5 | Authentification multifacteur (MFA) | Couvert (admin web) | MFA TOTP RFC 6238 obligatoire hors développement (`ADMIN_MFA_REQUIRED=not DEBUG`) pour les administrateurs, anti-rejeu par créneau, 8 codes de secours hachés SHA-256 à usage unique, rotation de session, limitation de débit `5/min` et audit sans secret | `test_mfa_profils_reset.py` (`ADM-01`, `AS-ADM01`), `web/tests/lot1AccountSecurity.test.ts` |

## V7 — Session Management

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V7.1 | Gestion de session documentée | Couvert | [ARCHITECTURE.md §3](../ARCHITECTURE.md#3-authentification-et-autorisation) (D10) et [contrat OpenAPI](openapi-etudiant-web.yaml) | Revue |
| v5.0.0-V7.2 | Sécurité fondamentale des sessions | Couvert | Session stockée côté serveur (PostgreSQL via Django), identifiant aléatoire à forte entropie, rotation de `sessionid` et `csrftoken` à la connexion (anti-fixation) | `test_asvs.py` (`V7.2`) |
| v5.0.0-V7.3 | Expiration des sessions | Partiel | Durée absolue web fixée à 8 h (`SESSION_COOKIE_AGE = 28800`), durée mobile 15 min accès / 24 h rafraîchissement. Reste : délai d'inactivité distinct et durée réduite pour les sessions administrateur (P2) | `test_asvs.py` (`V7.3`), `test_auth_api.py`, `test_auth_mobile.py` |
| v5.0.0-V7.4 | Terminaison et révocation des sessions | Couvert (périmètre actuel) | `POST /api/v1/auth/logout` détruit la session en base (rejeu du cookie refusé 401) ; changement ou réinitialisation de mot de passe (F03/F05) incrémente `session_epoch` et révoque immédiatement les autres sessions web et `SessionMobile` ; désactivation révoque immédiatement web et mobile | `test_asvs.py` (`V7.4`), `test_auth_api.py`, `test_auth_mobile.py`, `test_mfa_profils_reset.py` |

## V8 — Authorization

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V8.1 | Matrice d'autorisations documentée | Couvert | [matrice-autorisations.md](matrice-autorisations.md) (5 rôles × ressources × actions) | Revue |
| v5.0.0-V8.2 | Conception générale du contrôle d'accès | Couvert | Refus par défaut DRF (`IsAuthenticated`), permissions par rôle (`apps.accounts.permissions`) vérifiant `is_active`, séparation stricte session web / Bearer mobile, contraintes SQL sur `role`/`is_staff`/`is_superuser`, durcissement de `CompteAdmin` | `test_securite_socle.py`, `test_comptes.py`, `test_asvs.py` (`V8.2`), Opengrep (`drf-allowany-a-justifier`) |
| v5.0.0-V8.3 | Contrôle d'accès par opération et par objet | Couvert (périmètre P1–P3) | Vérifié sur comptes/profils, offres (`F10/F20`, `ENC-11`), candidatures/CV (`F11/F12`, `ENC-06`), conventions (`F41`, `ENC-05`), stages/affectations (`F42`, `ENC-03/04`, `OBJ-02`), rapports/commentaires/évaluations (`F13/F14/F32/F33`, `ENC-07..10`), administration (`F40/F43/ADM-07/F45`) et pré-filtrage SQL par rôle du RAG (`F04/F44`, `RAG-01`) | `test_auth_api.py`, `test_auth_mobile.py`, `test_comptes.py`, `test_admin_validation_entreprise.py`, `test_admin_gestion_utilisateurs.py`, `test_mfa_profils_reset.py`, `test_candidatures.py`, `test_conventions_stages_suivi.py`, `test_rapports_evaluations.py`, `test_assistant_rag.py`, `test_as_adm02.py`, `test_audit.py`, `test_offres_brouillon.py`, `test_offres_publication.py`, `test_offres_catalogue.py`, `test_asvs.py` (`V8.3`) |

## V9 — Self-contained Tokens

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V9.1 | Source et intégrité des jetons | Couvert | `djangorestframework-simplejwt` avec algorithme `HS256` explicitement épinglé et clé serveur ; rejet des jetons `alg: none`, signés par une mauvaise clé, altérés ou d'un autre algorithme | `test_asvs.py` (`V9.1`), `test_auth_mobile.py` |
| v5.0.0-V9.2 | Contenu, validité et révocation des jetons | Couvert | Revendications `iss` (`plateforme-pfe`), `aud` (`plateforme-pfe-mobile`), `exp`, `iat`, `jti`, `sid` et `token_type` vérifiées ; distinction stricte `access` / `refresh` ; état de révocation par appareil (`SessionMobile`) vérifié à chaque requête ; rotation atomique sous verrou PostgreSQL (`select_for_update`). *Arbitrage documenté* : un ancien `refresh` rejoué est refusé en `401` sans révoquer la session active afin de ne pas casser un appareil sur réseau instable lors de deux renouvellements concurrents | `test_asvs.py` (`V9.2`), `test_auth_mobile.py` |

## V10 — OAuth and OIDC

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V10.1–V10.7 | Clients, serveurs de ressources et d'autorisation OAuth/OIDC | Non applicable | La plateforme n'implémente ni client ni serveur OAuth 2.0 / OpenID Connect (authentification autonome par session Django sur le web et JWT interne sur mobile). À réévaluer si un SSO institutionnel est intégré | Revue d'architecture |

## V11 — Cryptography

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V11.1–V11.3 | Politique cryptographique et algorithmes | Couvert | Aucune cryptographie maison ; primitives standards (Django/argon2-cffi, PyJWT HMAC-SHA256, `secrets` CSPRNG) ; TLS géré par Nginx en production | `test_securite_socle.py`, `test_asvs.py` (`V11.4`), SonarQube Cloud |
| v5.0.0-V11.4 | Hachage des mots de passe et empreintes | Couvert | `Argon2PasswordHasher` (Argon2id) en premier hasher ; empreintes SHA-256 pour les jetons de confirmation et les clés de limitation de débit dans Redis | `test_securite_socle.py`, `test_comptes.py`, `test_asvs.py` (`V11.4`) |

## V12 — Secure Communication

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V12.1–V12.2 | TLS externe et redirection HTTPS | Partiel | `PUBLIC_WEB_URL` impose `https://` hors `DEBUG` ; `SECURE_SSL_REDIRECT`, `SECURE_HSTS_SECONDS` et `SECURE_PROXY_SSL_HEADER` configurés et vérifiés en CI ; SPKI pinning côté mobile (`mobile/src/api.ts`). Reste : déploiement Nginx TLS 1.2+/1.3 en préproduction/production | `check --deploy`, `test_asvs.py` (`V3.4`, `V13.2`), tests préprod |
| v5.0.0-V12.3 | Communications inter-services | Partiel | Réseau Docker `cache` interne sans exposition externe, Redis authentifié par mot de passe, `EMAIL_USE_TLS` activé par défaut. Reste : isolation `internal: true` complète pour PostgreSQL, MinIO et Ollama en production | `docker-compose.yml`, revue infra |

## V13 — Configuration

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V13.1 | Configuration de sécurité documentée | Couvert | [ARCHITECTURE.md §7](../ARCHITECTURE.md#7-déploiement-et-durcissement), `config.local.example` | Revue |
| v5.0.0-V13.2 | Configuration des services back-end | Couvert | Redis partagé exigé en déploiement (`core.E001`) ; refus au démarrage du backend e-mail `console` et d'un `PUBLIC_WEB_URL` non HTTPS hors `DEBUG` ; conteneurs durcis (`USER app`, `read_only`, `cap_drop: ALL`, `no-new-privileges`) | `test_configuration_deploiement.py`, `test_asvs.py` (`V13.2`), Hadolint, CI |
| v5.0.0-V13.3 | Gestion des secrets | Couvert | `DJANGO_SECRET_KEY` obligatoire (refus de démarrer sans), `.env` ignoré par Git, secrets GitHub en CI, aucun secret dans `web/` ni `mobile/` | `test_asvs.py` (`V13.2`), TruffleHog (pre-commit + CI) |
| v5.0.0-V13.4 | Prévention des fuites de configuration | Partiel | `DEBUG=False` et `ALLOWED_HOSTS=[]` par défaut ; `API_DOCS_ENABLED=False` par défaut (`/api/schema/` et `/api/docs/` en `404`) ; `BrowsableAPIRenderer` désactivé ; `pip`/`ensurepip` retirés de l'image Docker. Reste : restreindre `/admin/` au réseau interne + MFA (Phase 2) | `test_asvs.py` (`V4.1`, `V13.4`), `check --deploy`, ZAP |

## V14 — Data Protection

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V14.1 | Classification et gouvernance des données | Partiel | Principes loi marocaine 09-08 et durée de conservation cible (5 ans) posés dans [PRD §8](../PRD.md#8-exigences-non-fonctionnelles) ; données fictives en dev/CI. Reste : purge automatisée et procédure de suppression avant prod | Revue |
| v5.0.0-V14.2 | Protection des données sensibles en transit et en réponse | Couvert (périmètre actuel) | `Cache-Control: no-store` sur toutes les routes d'authentification et de profil ; `MeSerializer` et `OffreCatalogueSerializer` limitent les champs exposés (jamais `password`, `is_staff`, hash de jeton, ni identifiants juridiques entreprise côté catalogue) ; jeton de confirmation transmis en fragment `#token=` puis en corps `POST` ; aucun e-mail en clair dans les clés Redis | `test_asvs.py` (`V6.4`, `V14.2`), `test_auth_api.py`, `test_inscription_entreprise.py`, `test_auth_mobile.py` |
| v5.0.0-V14.3 | Protection côté client | Couvert (F01/F02) | Aucun jeton dans `localStorage`/`sessionStorage` côté web ; cookie `sessionid` `HttpOnly` ; `cache: 'no-store'` dans `web/src/services/httpClient.ts` ; jeton mobile dans `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) | `web/tests/login.test.ts`, revue `mobile/src/session.ts` |

## V15 — Secure Coding and Architecture

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V15.1–V15.2 | Architecture sûre et chaîne d'approvisionnement | Couvert | `uv.lock` haché, `package-lock.json`, Dependabot, OSV-Scanner, SBOM CycloneDX (Syft) + Grype, actions GitHub épinglées par SHA + audit zizmor, images outils épinglées par digest SHA-256 | Pipeline [devsecops.yml](../../.github/workflows/devsecops.yml) |
| v5.0.0-V15.3 | Codage défensif | Couvert | [RULES.md](../RULES.md), Ruff (`S`, `DJ`), Opengrep, SonarQube Cloud (quality gate bloquante), TypeScript strict + ESLint (`--max-warnings 0`) | CI (`tests`, `opengrep`, `sonarqube`, `frontend`) |
| v5.0.0-V15.4 | Concurrence sûre | Couvert (P1–P2) | Transactions atomiques avec `select_for_update()` sur inscription, confirmation, renouvellement mobile, F40, F05, F43, plafond R2, F41 (`ETAT-01`), F42 (`AS-ADM07`), dépôt rapport final et double notation (`EVAL-01`) — tests concurrents PostgreSQL | `test_auth_mobile.py`, `test_admin_validation_entreprise.py`, `test_mfa_profils_reset.py`, `test_admin_gestion_utilisateurs.py`, `test_candidatures.py`, `test_conventions_stages_suivi.py`, `test_rapports_evaluations.py` (PostgreSQL) |

## V16 — Security Logging and Error Handling

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V16.1–V16.2 | Politique et contenu de journalisation | Partiel | Loggers `django.security` / `pfe.audit.authentication` et journal métier `apps.audit` (`EvenementAudit`, filtrage automatique des clés sensibles : mots de passe, jetons, cookies, secrets MFA, contenu CV/rapport ; rétention configurée 5 ans R9). Reste : centralisation et alertes préprod (Loki/Grafana) | `test_asvs.py` (`V16.2`), `test_audit.py`, `test_auth_api.py`, `test_auth_mobile.py` |
| v5.0.0-V16.3 | Journalisation des événements de sécurité | Partiel | Succès, échecs, refus de compte inactif, refus de rôle mobile, déconnexions, MFA TOTP, modification de profil, changement/réinitialisation de mot de passe (F03/F05/F43), désactivation de compte (F43), validation entreprise (F40), décisions de convention (F41), affectations/réaffectations d'encadrants (F42), évaluations de stage (`EVALUATION_STAGE`), gestion de la base RAG (`GESTION_BASE_RAG` sans contenu ni échange inutile), téléchargement de CV/rapports PDF (`TELECHARGEMENT_DOCUMENT` sans contenu) et consultations/refus administratifs (F40/F41/F42/F43/ADM-07/F45) journalisés sans secret. Reste : alertes Grafana préprod | `test_asvs.py` (`V16.2`), `test_admin_validation_entreprise.py`, `test_mfa_profils_reset.py`, `test_admin_gestion_utilisateurs.py`, `test_candidatures.py`, `test_conventions_stages_suivi.py`, `test_rapports_evaluations.py`, `test_assistant_rag.py`, `test_audit.py` |
| v5.0.0-V16.4 | Protection des journaux (intégrité et anti-injection) | Couvert (périmètre actuel) | Journal `apps.audit` strictement en lecture seule (API `405`, ORM `PermissionError`, Django Admin lecture seule, `on_delete=PROTECT` sur `acteur`, déclencheur PostgreSQL `BEFORE UPDATE OR DELETE`), assainissement anti-CRLF et rendu texte brut côté web | `test_asvs.py` (`V16.2`), `test_audit.py` (dont déclencheur PostgreSQL) |
| v5.0.0-V16.5 | Gestion sûre des erreurs | Couvert | Gestionnaire unique `apps.core.exceptions.gestionnaire_exceptions` (`{"detail", "code"}`), `csrf_failure` sans `reason`, erreurs `404`/`500` génériques sans stack trace ni fuite interne, échec fermé sur panne SMTP | `test_asvs.py` (`V3.5`, `V16.5`), `test_auth_api.py` |

## V17 — WebRTC

| Sous-section | Exigence clé (ASVS 5.0 L2) | Statut | Mise en œuvre | Vérification |
| --- | --- | --- | --- | --- |
| v5.0.0-V17.1–V17.3 | Sécurité WebRTC, signalisation et médias | Non applicable | Aucune fonctionnalité audio/vidéo ou pair-à-pair temps réel ([PRD §9](../PRD.md#9-hors-périmètre)) | Revue d'architecture |
