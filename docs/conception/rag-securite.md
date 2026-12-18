# Politique de sécurité et gouvernance — Assistant réglementaire RAG (F04, F44)

Document de référence pour les tickets `#52` (`ADM-10`), `#53` (`ADM-11`), `#73` (`ENC-12`),
`#100` (`ETU-08`) et les abuse stories `#64` (`AS-ADM10`), `#65` (`AS-ADM11`) et `#66` (`AS-ADM12`).

## 1. Formats et limites dédiées (distincts des 5 Mo de CV/rapports)

| Paramètre | Variable d'environnement | Valeur par défaut | Objectif (API4 / LLM06) |
| --- | --- | --- | --- |
| Formats acceptés | — | Texte brut (`.txt`), Markdown (`.md`) | Éviter l'extraction lourde ou exécutable |
| Taille maximale d'un document | `RAG_MAX_DOCUMENT_BYTES` | `512 Ko` | Borner la mémoire et l'ingestion |
| Nombre maximal de caractères | `RAG_MAX_DOCUMENT_CHARS` | `50 000` | Borner le découpage |
| Nombre maximal de fragments | `RAG_MAX_FRAGMENTS_PER_DOCUMENT` | `80` (700 car. / chevauchement 100) | Empêcher l'explosion d'index |
| Longueur maximale d'une question | `RAG_MAX_QUESTION_CHARS` | `500` caractères | Rejet en `422` avant calcul |
| Longueur maximale de réponse | `RAG_MAX_RESPONSE_CHARS` | `2 000` caractères | Sortie bornée et validée |
| Débit questions par utilisateur | `DJANGO_THROTTLE_RAG_QUERY` | `20/min` (`429 THROTTLED`) | Anti-abus par compte |
| Débit d'ingestion admin | `DJANGO_THROTTLE_RAG_INGEST` | `10/hour` (`429 THROTTLED`) | Anti-saturation ingestion |
| Concurrence globale IA | `RAG_MAX_CONCURRENT_REQUESTS` | `4` (`503 ASSISTANT_BUSY`) | Préserver les routes non IA |
| Délai maximal Ollama | `RAG_OLLAMA_TIMEOUT_SECONDS` | `15 s` (`504 ASSISTANT_TIMEOUT`) | Interruption et libération garantie |

## 2. Gouvernance contre l'indexation de données personnelles (`AS-ADM10`)

Aucun CV, rapport d'étudiant ni donnée personnelle (loi marocaine 09-08) ne doit être indexé :
1. **Contrôle organisationnel obligatoire** : seul un administrateur actif avec MFA et CSRF peut
   soumettre un document officiel, en cochant explicitement `attestation_sans_donnees_personnelles=true`
   après revue humaine.
2. **Défense en profondeur automatisée (explicitement non exhaustive)** : un pré-filtrage rejette
   en `422 RAG_PII_DETECTED` (avec trace d'audit `REFUS` et zéro publication partielle) les motifs
   d'adresses e-mail, numéros de téléphone marocains, CIN/CNI, IBAN et marqueurs de CV. Ce filtre
   complète la revue humaine sans jamais la remplacer.

## 3. Autorisation documentaire et invalidation du cache (`RAG-01`, `LLM09`)

- Chaque fragment indexé porte ses autorisations dans la table SQL normalisée `DroitFragmentRole`.
- Un document sans rôle autorisé n'a aucune ligne dans `DroitFragmentRole` : **refus par défaut**.
- Le filtre `droits_roles__role=request.user.role` et `document__statut='indexe'` est appliqué dans
  la requête SQL **avant** tout calcul de similarité ou appel au modèle.
- Chaque ajout, restriction de rôles ou retrait incrémente l'époque partagée `rag:corpus_epoch`
  dans le cache Django/Redis, invalidant instantanément les réponses préalablement mises en cache.

## 4. Garde-fous LLM (`AS-ADM11`, OWASP LLM 2026)

- **Local uniquement (D5 / anti-SSRF)** : `RAG_OLLAMA_BASE_URL` n'accepte qu'un hôte loopback ou
  réseau privé (`localhost`, `ollama`, RFC 1918). Aucun envoi vers un service cloud externe.
- **Séparation instructions / données (LLM01)** : le prompt système (`PROMPT_VERSION = "rag-v1.0"`)
  ne contient aucun secret, aucune règle d'accès ni aucune donnée personnelle de l'utilisateur ;
  `<question>` et `<sources>` sont traités comme des données non fiables.
- **Zéro outil / zéro écriture (LLM03)** : le modèle ne peut déclencher aucune mutation métier.
- **Échec fermé et texte brut (LLM10)** : toute sortie JSON hors schéma ou citant un identifiant
  de fragment absent du périmètre autorisé est rejetée en `503`. Les clients web et mobile affichent
  exclusivement la réponse en texte brut échappé (aucun `dangerouslySetInnerHTML`).
