import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ErreurApi,
  listerCandidatures,
  listerOffres,
  postulerOffre,
  retirerCandidature,
  type CandidatureEtudiant,
  type OffreCatalogue,
  type Profil,
  type StatutCandidature,
} from './api';

import { StudentAssistantTab } from './StudentAssistantTab';
import { StudentStageTab } from './StudentStageTab';

type Onglet = 'offres' | 'candidatures' | 'stage' | 'assistant' | 'profil';
const MAX_CV_OCTETS = 5 * 1024 * 1024;

const LIBELLES_STATUT: Record<StatutCandidature, string> = {
  soumise: 'Soumise',
  acceptee: 'Acceptée',
  refusee: 'Refusée',
  retiree: 'Retirée',
};

interface StudentWorkspaceProps {
  readonly access: string;
  readonly profil: Profil;
  readonly occupe: boolean;
  readonly prenomEdition: string;
  readonly nomEdition: string;
  readonly mdpActuel: string;
  readonly mdpNouveau: string;
  readonly mdpConfirmation: string;
  readonly succes: string;
  readonly erreur: string;
  readonly onPrenomChange: (v: string) => void;
  readonly onNomChange: (v: string) => void;
  readonly onMdpActuelChange: (v: string) => void;
  readonly onMdpNouveauChange: (v: string) => void;
  readonly onMdpConfirmationChange: (v: string) => void;
  readonly onEnregistrerProfil: () => void;
  readonly onModifierMotDePasse: () => void;
  readonly onDeconnecter: () => void;
  readonly onSessionExpiree: () => void;
}

function messageErreurCandidature(cause: unknown): string {
  if (cause instanceof ErreurApi) {
    if (cause.code === 'APPLICATION_ALREADY_EXISTS') {
      return 'Vous avez déjà soumis une candidature pour cette offre (règle R1).';
    }
    if (cause.code === 'MAX_ACTIVE_APPLICATIONS') {
      return 'Vous avez atteint le plafond de 10 candidatures actives (règle R2).';
    }
    if (cause.code === 'INVALID_CV_FILE') {
      return 'Le CV doit être un document PDF valide de 5 Mo maximum (règle R7).';
    }
    if (cause.code === 'INVALID_STATE') {
      return 'Seule une candidature au statut soumise peut être retirée.';
    }
    if (cause.statut === 404) {
      return 'Cette offre n’est plus ouverte aux candidatures.';
    }
  }
  return 'L’opération a échoué. Réessayez dans un instant.';
}

export function StudentWorkspace(props: StudentWorkspaceProps) {
  const { access, profil, onSessionExpiree } = props;
  const [onglet, setOnglet] = useState<Onglet>('offres');

  const [recherche, setRecherche] = useState('');
  const [offres, setOffres] = useState<OffreCatalogue[]>([]);
  const [chargementOffres, setChargementOffres] = useState(true);
  const [offreActive, setOffreActive] = useState<OffreCatalogue | null>(null);
  const [cvChoisi, setCvChoisi] = useState<{ uri: string; name: string } | null>(null);
  const [motivation, setMotivation] = useState('');
  const [envoiCandidature, setEnvoiCandidature] = useState(false);

  const [candidatures, setCandidatures] = useState<CandidatureEtudiant[]>([]);
  const [chargementCandidatures, setChargementCandidatures] = useState(false);
  const [retraitEnAttenteId, setRetraitEnAttenteId] = useState<number | null>(null);
  const [retraitEnCours, setRetraitEnCours] = useState(false);

  const [messageSucces, setMessageSucces] = useState('');
  const [messageErreur, setMessageErreur] = useState('');

  const chargerOffres = useCallback(async (terme = '') => {
    setChargementOffres(true);
    setMessageErreur('');
    try {
      const page = await listerOffres(access, { q: terme });
      setOffres(page.results);
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        onSessionExpiree();
        return;
      }
      setMessageErreur('Impossible de charger les offres publiées.');
    } finally {
      setChargementOffres(false);
    }
  }, [access, onSessionExpiree]);

  useEffect(() => {
    let annule = false;
    async function synchroniser() {
      if (onglet === 'offres') {
        try {
          const page = await listerOffres(access, { q: '' });
          if (!annule) {
            setOffres(page.results);
            setMessageErreur('');
          }
        } catch (cause) {
          if (annule) return;
          if (cause instanceof ErreurApi && cause.statut === 401) {
            onSessionExpiree();
            return;
          }
          setMessageErreur('Impossible de charger les offres publiées.');
        } finally {
          if (!annule) setChargementOffres(false);
        }
      } else if (onglet === 'candidatures') {
        try {
          const page = await listerCandidatures(access);
          if (!annule) {
            setCandidatures(page.results);
            setMessageErreur('');
          }
        } catch (cause) {
          if (annule) return;
          if (cause instanceof ErreurApi && cause.statut === 401) {
            onSessionExpiree();
            return;
          }
          setMessageErreur('Impossible de charger vos candidatures.');
        } finally {
          if (!annule) setChargementCandidatures(false);
        }
      }
    }
    void synchroniser();
    return () => {
      annule = true;
    };
  }, [onglet, access, onSessionExpiree]);

  async function choisirCvPdf() {
    setMessageErreur('');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const fichier = res.assets[0];
      if (fichier.size !== undefined && fichier.size > MAX_CV_OCTETS) {
        setMessageErreur('Le CV dépasse la taille maximale autorisée de 5 Mo.');
        return;
      }
      setCvChoisi({ uri: fichier.uri, name: fichier.name || 'cv.pdf' });
    } catch {
      setMessageErreur('Impossible d’ouvrir le sélecteur de fichiers PDF.');
    }
  }

  async function soumettre() {
    if (!offreActive || envoiCandidature) return;
    if (!cvChoisi) {
      setMessageErreur('Veuillez sélectionner votre CV au format PDF avant de postuler.');
      return;
    }
    setEnvoiCandidature(true);
    setMessageErreur('');
    setMessageSucces('');
    try {
      await postulerOffre(access, offreActive.id, cvChoisi, motivation);
      setMessageSucces(`Candidature soumise pour « ${offreActive.title} ».`);
      setOffreActive(null);
      setCvChoisi(null);
      setMotivation('');
      setChargementCandidatures(true);
      setOnglet('candidatures');
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        onSessionExpiree();
        return;
      }
      setMessageErreur(messageErreurCandidature(cause));
    } finally {
      setEnvoiCandidature(false);
    }
  }

  async function confirmerRetrait(candidatureId: number) {
    if (retraitEnCours) return;
    setRetraitEnCours(true);
    setMessageErreur('');
    setMessageSucces('');
    try {
      const maj = await retirerCandidature(access, candidatureId);
      setCandidatures((prev) => prev.map((c) => (c.id === maj.id ? maj : c)));
      setRetraitEnAttenteId(null);
      setMessageSucces('Votre candidature a été retirée (historique conservé).');
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        onSessionExpiree();
        return;
      }
      setMessageErreur(messageErreurCandidature(cause));
    } finally {
      setRetraitEnCours(false);
    }
  }

  return (
    <View style={styles.conteneur}>
      <View style={styles.onglets} accessibilityRole="tablist">
        {(['offres', 'candidatures', 'stage', 'assistant', 'profil'] as const).map((cle) => {
          const actif = onglet === cle;
          const libelle =
            cle === 'offres'
              ? 'Offres'
              : cle === 'candidatures'
                ? 'Candidatures'
                : cle === 'stage'
                  ? 'Stage'
                  : cle === 'assistant'
                    ? 'RAG'
                    : 'Profil';
          return (
            <Pressable
              key={cle}
              accessibilityRole="tab"
              accessibilityState={{ selected: actif }}
              onPress={() => {
                if (cle === 'offres') setChargementOffres(true);
                if (cle === 'candidatures') setChargementCandidatures(true);
                setOnglet(cle);
                setOffreActive(null);
                setMessageErreur('');
                setMessageSucces('');
              }}
              style={[styles.onglet, actif && styles.ongletActif]}
            >
              <Text style={[styles.ongletTexte, actif && styles.ongletTexteActif]}>{libelle}</Text>
            </Pressable>
          );
        })}
      </View>

      {!!messageSucces && <Text style={styles.succes}>{messageSucces}</Text>}
      {!!messageErreur && <Text style={styles.erreur} accessibilityRole="alert">{messageErreur}</Text>}

      {onglet === 'offres' && !offreActive && (
        <View style={styles.section}>
          <TextInput
            style={styles.champ}
            accessibilityLabel="Rechercher une offre"
            placeholder="Mots-clés, ville, entreprise…"
            value={recherche}
            onChangeText={setRecherche}
            maxLength={100}
            returnKeyType="search"
            onSubmitEditing={() => void chargerOffres(recherche)}
          />
          <Pressable style={styles.bouton} onPress={() => void chargerOffres(recherche)}>
            <Text style={styles.texteBouton}>Rechercher</Text>
          </Pressable>

          {chargementOffres ? (
            <ActivityIndicator color="#176653" />
          ) : offres.length === 0 ? (
            <Text style={styles.description}>Aucune offre publiée ne correspond.</Text>
          ) : (
            offres.map((offre) => (
              <View key={offre.id} style={styles.itemCarte}>
                <Text style={styles.itemTitre}>{offre.title}</Text>
                <Text style={styles.itemSousTitre}>
                  {offre.company_name} · {offre.location}
                </Text>
                <Text style={styles.description}>Date limite : {offre.application_deadline}</Text>
                <Pressable
                  style={styles.bouton}
                  onPress={() => {
                    setOffreActive(offre);
                    setCvChoisi(null);
                    setMotivation('');
                    setMessageErreur('');
                  }}
                >
                  <Text style={styles.texteBouton}>Consulter et postuler</Text>
                </Pressable>
              </View>
            ))
          )}
        </View>
      )}

      {onglet === 'offres' && offreActive && (
        <View style={styles.section}>
          <Pressable style={styles.boutonSecondaire} onPress={() => setOffreActive(null)}>
            <Text style={styles.texteBoutonSecondaire}>← Retour aux offres</Text>
          </Pressable>
          <Text style={styles.itemTitre}>{offreActive.title}</Text>
          <Text style={styles.itemSousTitre}>
            {offreActive.company_name} · {offreActive.location}
          </Text>
          <Text style={styles.description}>{offreActive.description}</Text>
          {!!offreActive.skills && (
            <Text style={styles.description}>Compétences : {offreActive.skills}</Text>
          )}

          <Text style={styles.label}>CV (PDF uniquement, 5 Mo maximum)</Text>
          <Pressable style={styles.boutonSecondaire} onPress={() => void choisirCvPdf()}>
            <Text style={styles.texteBoutonSecondaire}>
              {cvChoisi ? `PDF sélectionné : ${cvChoisi.name}` : 'Choisir mon CV (PDF)'}
            </Text>
          </Pressable>

          <Text style={styles.label}>Message de motivation (facultatif)</Text>
          <TextInput
            style={[styles.champ, styles.champMultiligne]}
            accessibilityLabel="Message de motivation"
            value={motivation}
            onChangeText={setMotivation}
            multiline
            maxLength={2000}
            editable={!envoiCandidature}
          />

          <Pressable
            style={[styles.bouton, envoiCandidature && styles.desactive]}
            disabled={envoiCandidature}
            onPress={() => void soumettre()}
          >
            <Text style={styles.texteBouton}>
              {envoiCandidature ? 'Envoi en cours…' : 'Soumettre ma candidature'}
            </Text>
          </Pressable>
        </View>
      )}

      {onglet === 'candidatures' && (
        <View style={styles.section}>
          {chargementCandidatures ? (
            <ActivityIndicator color="#176653" />
          ) : candidatures.length === 0 ? (
            <Text style={styles.description}>Vous n’avez encore soumis aucune candidature.</Text>
          ) : (
            candidatures.map((cand) => (
              <View key={cand.id} style={styles.itemCarte}>
                <Text style={styles.itemTitre}>{cand.offer_title}</Text>
                <Text style={styles.itemSousTitre}>
                  {cand.company_name} · {cand.offer_location}
                </Text>
                <Text style={styles.badgeStatut}>Statut : {LIBELLES_STATUT[cand.statut]}</Text>
                <Text style={styles.description}>CV joint : {cand.cv_nom_original}</Text>

                {cand.statut === 'soumise' && retraitEnAttenteId !== cand.id && (
                  <Pressable
                    style={styles.boutonDanger}
                    onPress={() => setRetraitEnAttenteId(cand.id)}
                  >
                    <Text style={styles.texteBouton}>Retirer la candidature</Text>
                  </Pressable>
                )}

                {cand.statut === 'soumise' && retraitEnAttenteId === cand.id && (
                  <View style={styles.confirmationBloc}>
                    <Text style={styles.description}>
                      Confirmer le retrait ? Vous ne pourrez pas postuler à nouveau sur cette offre (R1).
                    </Text>
                    <Pressable
                      style={[styles.boutonDanger, retraitEnCours && styles.desactive]}
                      disabled={retraitEnCours}
                      onPress={() => void confirmerRetrait(cand.id)}
                    >
                      <Text style={styles.texteBouton}>
                        {retraitEnCours ? 'Retrait…' : 'Confirmer le retrait'}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={styles.boutonSecondaire}
                      onPress={() => setRetraitEnAttenteId(null)}
                    >
                      <Text style={styles.texteBoutonSecondaire}>Annuler</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            ))
          )}
        </View>
      )}

      {onglet === 'stage' && (
        <StudentStageTab access={access} onSessionExpiree={onSessionExpiree} />
      )}

      {onglet === 'assistant' && (
        <StudentAssistantTab access={access} onSessionExpiree={onSessionExpiree} />
      )}

      {onglet === 'profil' && (
        <View style={styles.section}>
          <Text style={styles.itemTitre}>
            {profil.first_name} {profil.last_name}
          </Text>
          <Text style={styles.description}>{profil.email} · Étudiant (protégé)</Text>

          <Text style={styles.sectionTitre}>Modifier mon profil (F03)</Text>
          <Text style={styles.label}>Prénom</Text>
          <TextInput
            style={styles.champ}
            accessibilityLabel="Prénom"
            value={props.prenomEdition}
            maxLength={150}
            editable={!props.occupe}
            onChangeText={props.onPrenomChange}
          />
          <Text style={styles.label}>Nom</Text>
          <TextInput
            style={styles.champ}
            accessibilityLabel="Nom"
            value={props.nomEdition}
            maxLength={150}
            editable={!props.occupe}
            onChangeText={props.onNomChange}
          />
          <Pressable
            style={[styles.bouton, props.occupe && styles.desactive]}
            disabled={props.occupe}
            onPress={props.onEnregistrerProfil}
          >
            <Text style={styles.texteBouton}>Enregistrer le profil</Text>
          </Pressable>

          <Text style={styles.sectionTitre}>Changer mon mot de passe</Text>
          <Text style={styles.label}>Mot de passe actuel</Text>
          <TextInput
            style={styles.champ}
            accessibilityLabel="Mot de passe actuel"
            value={props.mdpActuel}
            autoCapitalize="none"
            secureTextEntry
            maxLength={128}
            editable={!props.occupe}
            onChangeText={props.onMdpActuelChange}
          />
          <Text style={styles.label}>Nouveau mot de passe (12 caractères min.)</Text>
          <TextInput
            style={styles.champ}
            accessibilityLabel="Nouveau mot de passe"
            value={props.mdpNouveau}
            autoCapitalize="none"
            secureTextEntry
            maxLength={128}
            editable={!props.occupe}
            onChangeText={props.onMdpNouveauChange}
          />
          <Text style={styles.label}>Confirmer le nouveau mot de passe</Text>
          <TextInput
            style={styles.champ}
            accessibilityLabel="Confirmer le nouveau mot de passe"
            value={props.mdpConfirmation}
            autoCapitalize="none"
            secureTextEntry
            maxLength={128}
            editable={!props.occupe}
            onChangeText={props.onMdpConfirmationChange}
          />
          <Pressable
            style={[styles.bouton, props.occupe && styles.desactive]}
            disabled={props.occupe}
            onPress={props.onModifierMotDePasse}
          >
            <Text style={styles.texteBouton}>Changer le mot de passe</Text>
          </Pressable>

          {!!props.succes && <Text style={styles.succes}>{props.succes}</Text>}
          {!!props.erreur && <Text style={styles.erreur}>{props.erreur}</Text>}

          <Pressable
            style={[styles.boutonSecondaire, props.occupe && styles.desactive]}
            disabled={props.occupe}
            onPress={props.onDeconnecter}
          >
            <Text style={styles.texteBoutonSecondaire}>
              {props.occupe ? 'Déconnexion…' : 'Se déconnecter'}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  conteneur: { gap: 12 },
  onglets: { flexDirection: 'row', gap: 6 },
  onglet: {
    flex: 1, minHeight: 42, justifyContent: 'center', alignItems: 'center',
    borderRadius: 8, backgroundColor: '#eef3ef', paddingHorizontal: 8,
  },
  ongletActif: { backgroundColor: '#176653' },
  ongletTexte: { color: '#172d32', fontWeight: '600', fontSize: 14 },
  ongletTexteActif: { color: '#fff' },
  section: { gap: 10 },
  sectionTitre: { color: '#176653', fontSize: 16, fontWeight: '700', marginTop: 10 },
  itemCarte: {
    borderWidth: 1, borderColor: '#dce2dc', borderRadius: 10, padding: 14,
    gap: 6, backgroundColor: '#fbfcfa',
  },
  itemTitre: { fontSize: 17, fontWeight: '700', color: '#172d32' },
  itemSousTitre: { fontSize: 14, fontWeight: '600', color: '#176653' },
  badgeStatut: { fontSize: 14, fontWeight: '700', color: '#172d32' },
  description: { color: '#435650', fontSize: 14, lineHeight: 20 },
  label: { color: '#172d32', fontSize: 14, fontWeight: '600' },
  champ: {
    minHeight: 46, borderWidth: 1, borderColor: '#91a19a', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 8, color: '#172d32', fontSize: 15,
  },
  champMultiligne: { minHeight: 90, textAlignVertical: 'top' },
  bouton: {
    minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center',
    backgroundColor: '#176653', borderRadius: 8, alignItems: 'center',
  },
  boutonSecondaire: {
    minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center',
    backgroundColor: '#eef3ef', borderRadius: 8, alignItems: 'center',
  },
  boutonDanger: {
    minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center',
    backgroundColor: '#b02a37', borderRadius: 8, alignItems: 'center',
  },
  desactive: { opacity: 0.6 },
  texteBouton: { color: '#fff', fontSize: 15, fontWeight: '700' },
  texteBoutonSecondaire: { color: '#172d32', fontSize: 15, fontWeight: '700' },
  succes: { color: '#0f5132', backgroundColor: '#d1e7dd', fontSize: 14, padding: 10, borderRadius: 6 },
  erreur: { color: '#842721', backgroundColor: '#fbebe9', fontSize: 14, padding: 10, borderRadius: 6 },
  confirmationBloc: { gap: 8, paddingTop: 6 },
});
