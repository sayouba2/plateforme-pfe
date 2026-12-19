"""Services transactionnels et moteur de requête de l'assistant réglementaire (F04, F44)."""

import hashlib

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound

from apps.accounts.models import Role
from apps.audit.models import ActionAudit, ResultatAudit
from apps.audit.services import enregistrer_evenement
from apps.internships.exceptions import TransitionEtatInvalide

from .engine import (
    AVERTISSEMENT_IA,
    EMBEDDING_VERSION,
    MESSAGE_SANS_SOURCE,
    MODELE_EXTRACTION_LOCAL,
    PROMPT_VERSION,
    SEUIL_SIMILARITE_MIN,
    TTL_CACHE_RAG_SECONDES,
    appeler_ollama_local,
    appeler_openai_rag,
    calculer_vecteur_local,
    cle_cache_requete_rag,
    extraire_jetons,
    extraire_racines,
    invalider_cache_rag,
    reserver_creneau_inference,
    similarite_cosinus,
    synthetiser_extrait_local,
    valider_et_decouper_document,
    valider_sortie_modele,
)
from .exceptions import DocumentRagInvalide, DonneesPersonnellesDetectees
from .models import (
    DocumentReglementaire,
    DroitFragmentRole,
    FragmentReglementaire,
    StatutDocumentRag,
)


def _normaliser_roles(roles: list[str]) -> list[str]:
    valides = set(Role.values)
    nettoyes = sorted({r for r in roles if r in valides})
    if len(nettoyes) != len(set(roles)):
        raise DocumentRagInvalide("Un ou plusieurs rôles autorisés sont inconnus.")
    return nettoyes


def ingerer_document_reglementaire(
    *,
    administrateur,
    titre: str,
    contenu: str,
    source_format: str,
    roles_autorises: list[str],
) -> DocumentReglementaire:
    """F44 (#52, #64, #66) : valide, découpe et indexe atomiquement (zéro partiel)."""
    roles_propres = _normaliser_roles(roles_autorises)
    try:
        morceaux = valider_et_decouper_document(contenu)
    except (DocumentRagInvalide, DonneesPersonnellesDetectees) as exc:
        enregistrer_evenement(
            action=ActionAudit.GESTION_BASE_RAG,
            resultat=ResultatAudit.REFUS,
            acteur=administrateur,
            cible_type="document_rag",
            details={"operation": "ingestion", "code": exc.default_code},
        )
        raise

    octets = contenu.encode("utf-8")
    empreinte = hashlib.sha256(octets).hexdigest()

    with transaction.atomic():
        doc = DocumentReglementaire.objects.create(
            titre=titre,
            source_format=source_format,
            statut=StatutDocumentRag.INDEXE,
            roles_autorises=roles_propres,
            version_modele_embedding=EMBEDDING_VERSION,
            empreinte_sha256=empreinte,
            taille_octets=len(octets),
            nombre_fragments=len(morceaux),
            cree_par=administrateur,
        )
        fragments = FragmentReglementaire.objects.bulk_create(
            [
                FragmentReglementaire(
                    document=doc,
                    position=idx,
                    contenu=texte,
                    vecteur=calculer_vecteur_local(f"{titre}\n{texte}"),
                    est_actif=True,
                )
                for idx, texte in enumerate(morceaux, start=1)
            ]
        )
        droits = [
            DroitFragmentRole(fragment=frag, role=role)
            for frag in fragments
            for role in roles_propres
        ]
        if droits:
            DroitFragmentRole.objects.bulk_create(droits)

        enregistrer_evenement(
            action=ActionAudit.GESTION_BASE_RAG,
            resultat=ResultatAudit.SUCCES,
            acteur=administrateur,
            cible_type="document_rag",
            cible_id=doc.pk,
            details={
                "operation": "ingestion",
                "roles_autorises": roles_propres,
                "nombre_fragments": len(morceaux),
            },
        )

    invalider_cache_rag()
    return doc


def mettre_a_jour_roles_document(
    *,
    administrateur,
    document_id: int,
    roles_autorises: list[str],
) -> DocumentReglementaire:
    """Met à jour les rôles autorisés, propage aux fragments et invalide immédiatement le cache."""
    roles_propres = _normaliser_roles(roles_autorises)
    with transaction.atomic():
        doc = (
            DocumentReglementaire.objects.select_for_update()
            .filter(pk=document_id)
            .first()
        )
        if doc is None:
            raise NotFound
        if doc.statut == StatutDocumentRag.RETIRE:
            raise TransitionEtatInvalide("Un document retiré ne peut plus être modifié.")

        anciens_roles = list(doc.roles_autorises)
        doc.roles_autorises = roles_propres
        doc.save(update_fields=["roles_autorises", "mise_a_jour_le"])

        fragment_ids = list(
            FragmentReglementaire.objects.filter(document=doc, est_actif=True).values_list(
                "id", flat=True
            )
        )
        DroitFragmentRole.objects.filter(fragment_id__in=fragment_ids).delete()
        if roles_propres and fragment_ids:
            DroitFragmentRole.objects.bulk_create(
                [
                    DroitFragmentRole(fragment_id=fid, role=role)
                    for fid in fragment_ids
                    for role in roles_propres
                ]
            )

        enregistrer_evenement(
            action=ActionAudit.GESTION_BASE_RAG,
            resultat=ResultatAudit.SUCCES,
            acteur=administrateur,
            cible_type="document_rag",
            cible_id=doc.pk,
            details={
                "operation": "modification_roles",
                "anciens_roles": anciens_roles,
                "nouveaux_roles": roles_propres,
            },
        )

    invalider_cache_rag()
    return doc


def retirer_document_reglementaire(*, administrateur, document_id: int) -> DocumentReglementaire:
    """Retire un document, désactive ses fragments, supprime ses droits et purge le cache RAG."""
    with transaction.atomic():
        doc = (
            DocumentReglementaire.objects.select_for_update()
            .filter(pk=document_id)
            .first()
        )
        if doc is None:
            raise NotFound
        if doc.statut == StatutDocumentRag.RETIRE:
            raise TransitionEtatInvalide("Ce document a déjà été retiré.")

        doc.statut = StatutDocumentRag.RETIRE
        doc.roles_autorises = []
        doc.retire_le = timezone.now()
        doc.save(update_fields=["statut", "roles_autorises", "retire_le", "mise_a_jour_le"])

        FragmentReglementaire.objects.filter(document=doc).update(est_actif=False)
        DroitFragmentRole.objects.filter(fragment__document=doc).delete()

        enregistrer_evenement(
            action=ActionAudit.GESTION_BASE_RAG,
            resultat=ResultatAudit.SUCCES,
            acteur=administrateur,
            cible_type="document_rag",
            cible_id=doc.pk,
            details={"operation": "retrait"},
        )

    invalider_cache_rag()
    return doc


def interroger_assistant_reglementaire(*, utilisateur, question: str) -> dict:
    """F04 (#53, #73, #100, #64–#66) : pré-filtre SQL par rôle, inférence bornée, sortie validée."""
    url_ollama = getattr(settings, "RAG_OLLAMA_BASE_URL", "").strip()
    cle_openai = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
    if url_ollama:
        fournisseur = "ollama"
    elif cle_openai:
        fournisseur = "openai"
    else:
        fournisseur = "local"

    cle_cache = cle_cache_requete_rag(
        role=utilisateur.role,
        question=question,
        fournisseur=fournisseur,
    )
    en_cache = cache.get(cle_cache)
    if isinstance(en_cache, dict):
        return en_cache

    with reserver_creneau_inference():
        # Filtre par rôle appliqué dans la requête SQL AVANT tout calcul de proximité (RAG-01).
        fragments_autorises = list(
            FragmentReglementaire.objects.filter(
                est_actif=True,
                document__statut=StatutDocumentRag.INDEXE,
                droits_roles__role=utilisateur.role,
            )
            .select_related("document")
            .distinct()
        )

        vecteur_q = calculer_vecteur_local(question)
        jetons_q = set(extraire_jetons(question))
        racines_q = extraire_racines(question)

        candidats_scores: list[tuple[float, dict]] = []
        for frag in fragments_autorises:
            texte_frag = f"{frag.document.titre} {frag.contenu}"
            jetons_frag = set(extraire_jetons(texte_frag))
            chevauchement_exact = (
                len(jetons_q & jetons_frag) / max(1, len(jetons_q)) if jetons_q else 0.0
            )
            racines_frag = extraire_racines(texte_frag)
            chevauchement_racines = (
                len(racines_q & racines_frag) / max(1, len(racines_q)) if racines_q else 0.0
            )
            chevauchement = max(chevauchement_exact, 0.85 * chevauchement_racines)
            if chevauchement <= 0.0:
                continue
            score_cos = max(0.0, similarite_cosinus(vecteur_q, frag.vecteur or []))
            score = round(0.55 * score_cos + 0.45 * chevauchement, 4)
            if score >= SEUIL_SIMILARITE_MIN:
                candidats_scores.append(
                    (
                        score,
                        {
                            "id": frag.pk,
                            "document_id": frag.document_id,
                            "document_titre": frag.document.titre,
                            "contenu": frag.contenu,
                            "score": score,
                        },
                    )
                )

        candidats_scores.sort(key=lambda item: (-item[0], item[1]["id"]))
        top_fragments = [item[1] for item in candidats_scores[:5]]

        if not top_fragments:
            sortie = {
                "reponse": MESSAGE_SANS_SOURCE,
                "sources_utilisees": [],
                "sans_source": True,
            }
            if url_ollama:
                modele_utilise = getattr(settings, "RAG_OLLAMA_MODEL", MODELE_EXTRACTION_LOCAL)
            elif cle_openai:
                modele_utilise = getattr(settings, "OPENAI_MODEL", "gpt-4o-mini")
            else:
                modele_utilise = MODELE_EXTRACTION_LOCAL
        elif url_ollama:
            contenu_brut, modele_utilise = appeler_ollama_local(
                question=question,
                fragments=top_fragments,
            )
            sortie = valider_sortie_modele(
                contenu_json=contenu_brut,
                ids_autorises={f["id"] for f in top_fragments},
            )
        elif cle_openai:
            contenu_brut, modele_utilise = appeler_openai_rag(
                question=question,
                fragments=top_fragments,
                identifiants_connus=(
                    utilisateur.email,
                    utilisateur.first_name,
                    utilisateur.last_name,
                ),
            )
            sortie = valider_sortie_modele(
                contenu_json=contenu_brut,
                ids_autorises={f["id"] for f in top_fragments},
            )
        else:
            sortie = synthetiser_extrait_local(fragments=top_fragments)
            modele_utilise = MODELE_EXTRACTION_LOCAL

        par_id = {f["id"]: f for f in top_fragments}
        sources_citees = [
            {
                "fragment_id": fid,
                "document_id": par_id[fid]["document_id"],
                "document_titre": par_id[fid]["document_titre"],
                "extrait": par_id[fid]["contenu"][:400],
            }
            for fid in sortie["sources_utilisees"]
            if fid in par_id
        ]

        resultat = {
            "reponse": sortie["reponse"],
            "sans_source": sortie["sans_source"],
            "sources": sources_citees,
            "avertissement": AVERTISSEMENT_IA,
            "indicatif": True,
            "modele_version": modele_utilise,
            "prompt_version": PROMPT_VERSION,
        }

    cache.set(cle_cache, resultat, timeout=TTL_CACHE_RAG_SECONDES)
    return resultat
