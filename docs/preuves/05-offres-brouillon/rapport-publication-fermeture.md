# Preuve de tests et démo web — Publication et fermeture d'une offre (F20, #131)

- **Date :** 14 décembre 2026
- **Tickets complétés :** `#131` (F20 — Publier et fermer une offre), `#140` (`AS-ENT04`), `#141` (`AS-ENT05`)
- **Base :** PR `#148` (endpoints API `publish`/`close` + 26 tests initiaux) complétée par le durcissement API, les tests manquants et l'interface web.

## 1. Compléments livrés

- **API backend (`backend/apps/offers/`)** :
  - Factorisation de `PublierOffreView` et `FermerOffreView` sous `VueTransitionOffre(VueEspaceEntreprise)` : héritage commun de `EstResponsableEntrepriseValidee`, `Cache-Control: no-store` et journalisation des refus `403` dans `permission_denied()`.
  - Validation stricte du corps JSON par `TransitionOffreSerializer(SerializerStrict)` : tout champ forgé ou inconnu (`status`, `published_at`, `company_id`, etc.) est rejeté en `422 VALIDATION_ERROR`.
- **Tests backend (`backend/tests/test_offres_publication.py`)** :
  - **AS-ENT04 (`#140`)** : refus `403 ROLE_FORBIDDEN` et journalisation lorsqu'un responsable d'une entreprise non validée (R3) tente de publier ou fermer **ses propres** offres ; refus pour un responsable sans entreprise et pour un compte désactivé sur `close`.
  - **AS-ENT05 (`#141`)** : rejet `422` des champs forgés sur `publish`/`close` ; vérification des contraintes SQL (`offers_offre_statut_valide` et `offers_offre_limite_avant_debut` → `IntegrityError`) ; tests de concurrence PostgreSQL (`ThreadPoolExecutor` + `Barrier`) sur deux `publish` simultanés (`[200, 409]`) et deux `close` simultanés (`[200, 409]`).
- **Interface web (`web/`)** :
  - `offerService.publish(id)` et `offerService.close(id)` (`POST` avec jeton CSRF et corps vide `{}`).
  - Actions explicites **Publier l'offre** (désactivée tant que des modifications non enregistrées existent) et **Fermer l'offre** dans `OfferFormPage.tsx`, chacune sécurisée par une modale native `<dialog>` de confirmation.
  - Badges d'état (`Brouillon`, `Publiée`, `Fermée`) dans `CompanyOffersPage.tsx` et `OfferFormPage.tsx`, affichage de `Publiée le` en texte brut dans `OfferContent`.

## 2. Preuve end-to-end dans Chrome (données fictives)

Parcours exécuté dans Chrome (`http://localhost:5174` → Django `http://127.0.0.1:8001`) avec le compte fictif validé `responsable.demo@example.com` (`Atlas Démo (fictive)`) :

1. **Brouillon enregistré et prêt à publier (`DRAFT`)** : création de l'offre fictive `Stage PFE sécurité web et API (fictif)`, badge `Brouillon`, bouton `Publier l'offre` actif.

![Brouillon enregistré prêt à publier](offre-131-01-brouillon-pret.png)

2. **Publication confirmée (`DRAFT → PUBLISHED`)** : confirmation dans la modale `<dialog>`, `POST /api/v1/company/offers/1/publish` → `200`, passage en lecture seule (formulaire masqué), affichage de `Publiée le` et apparition du bouton `Fermer l'offre`. Persistance confirmée après rechargement complet de la page.

![Offre publiée en lecture seule avec bouton Fermer](offre-131-02-offre-publiee.png)

3. **Fermeture définitive (`PUBLISHED → CLOSED`)** : confirmation dans la modale `<dialog>`, `POST /api/v1/company/offers/1/close` → `200`, badge `Fermée`, suppression des boutons d'action, conservation de `Publiée le`, et vérification du badge `Fermée` dans la liste `/espace-entreprise`.

![Offre fermée définitivement](offre-131-03-offre-fermee.png)

*(Note d'intégration catalogue : la visibilité côté étudiant lors de la publication et le retrait lors de la fermeture seront démontrés en complément avec le catalogue `#132` une fois sa PR intégrée.)*
