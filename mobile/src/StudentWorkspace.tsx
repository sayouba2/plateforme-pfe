import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  consulterProfilAcademique,
  ErreurApi,
  listerCandidatures,
  listerOffres,
  mettreAJourProfilAcademique,
  obtenirSuggestionsOffres,
  postulerOffre,
  retirerCandidature,
  type CandidatureEtudiant,
  type OffreCatalogue,
  type Profil,
  type ResultatSuggestionsOffres,
  type StatutCandidature,
} from './api';
import { Icon, type IconName } from './icons';

import { StudentAssistantTab } from './StudentAssistantTab';
import { StudentStageTab } from './StudentStageTab';
import { useTheme, type Palette } from './theme';
import { Action, Badge, Field, FileAttachment, IconButton, Marque, Notice, Panel, PanelHeading, type Ton } from './ui';

type Onglet = 'offres' | 'candidatures' | 'stage' | 'assistant' | 'profil';
const MAX_CV_OCTETS = 5 * 1024 * 1024;

const LIBELLES_STATUT: Record<StatutCandidature, string> = {
  soumise: 'Soumise',
  preselectionnee: 'Présélectionnée',
  entretien: 'Entretien planifié',
  acceptee: 'Acceptée',
  refusee: 'Refusée',
  retiree: 'Retirée',
};

const TONS_STATUT: Record<StatutCandidature, Ton> = {
  soumise: 'accent', preselectionnee: 'accent', entretien: 'warning',
  acceptee: 'success', refusee: 'danger', retiree: 'neutral',
};

const ONGLETS = {
  offres: 'Offres', candidatures: 'Candidatures', stage: 'Stage', assistant: 'Assistant', profil: 'Profil',
} as const;

const ICONES_ONGLETS: Record<Onglet, IconName> = {
  offres: 'search', candidatures: 'clipboard', stage: 'folder', assistant: 'message', profil: 'user',
};

const FORMATEUR_DATE = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });

function afficherDate(valeur: string) {
  const date = new Date(valeur);
  return Number.isNaN(date.getTime()) ? valeur : FORMATEUR_DATE.format(date);
}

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
      return 'Vous avez déjà soumis une candidature pour cette offre.';
    }
    if (cause.code === 'MAX_ACTIVE_APPLICATIONS') {
      return 'Vous avez atteint le plafond de 10 candidatures en cours.';
    }
    if (cause.code === 'INVALID_CV_FILE') {
      return 'Le CV doit être un document PDF valide de 5 Mo maximum.';
    }
    if (cause.code === 'INVALID_STATE') {
      return 'Seule une candidature en cours de traitement peut être retirée.';
    }
    if (cause.statut === 404) {
      return 'Cette offre n’est plus ouverte aux candidatures.';
    }
  }
  return 'L’opération a échoué. Réessayez dans un instant.';
}

export function StudentWorkspace(props: StudentWorkspaceProps) {
  const { access, profil, onSessionExpiree } = props;
  const { colors } = useTheme();
  const styles = useMemo(() => creerStyles(colors), [colors]);
  const [onglet, setOnglet] = useState<Onglet>('offres');
  const defilement = useRef<ScrollView>(null);

  const [recherche, setRecherche] = useState('');
  const [rechercheActive, setRechercheActive] = useState('');
  const [lieu, setLieu] = useState('');
  const [lieuActif, setLieuActif] = useState('');
  const [filtresOuverts, setFiltresOuverts] = useState(false);
  const [nombreOffres, setNombreOffres] = useState(0);
  const [pageDemandee, setPageDemandee] = useState(1);
  const [pageSuivante, setPageSuivante] = useState(false);
  const [actualisation, setActualisation] = useState(0);
  const [offres, setOffres] = useState<OffreCatalogue[]>([]);
  const [chargementOffres, setChargementOffres] = useState(true);
  const [offreActive, setOffreActive] = useState<OffreCatalogue | null>(null);
  const [formulaireOuvert, setFormulaireOuvert] = useState(false);
  const [cvChoisi, setCvChoisi] = useState<{ uri: string; name: string } | null>(null);
  const [motivation, setMotivation] = useState('');
  const [envoiCandidature, setEnvoiCandidature] = useState(false);

  const [candidatures, setCandidatures] = useState<CandidatureEtudiant[]>([]);
  const [chargementCandidatures, setChargementCandidatures] = useState(false);
  const [retraitEnCours, setRetraitEnCours] = useState(false);

  const [messageSucces, setMessageSucces] = useState('');
  const [messageErreur, setMessageErreur] = useState('');

  const [suggestions, setSuggestions] = useState<ResultatSuggestionsOffres | null>(null);
  const [chargementSuggestions, setChargementSuggestions] = useState(false);

  const [filiere, setFiliere] = useState('');
  const [niveau, setNiveau] = useState('');
  const [ville, setVille] = useState('');
  const [competences, setCompetences] = useState('');
  const [bio, setBio] = useState('');
  const [completude, setCompletude] = useState(0);
  const [sauvegardeAcademique, setSauvegardeAcademique] = useState(false);

  function rechercher(terme: string, localisation = lieuActif) {
    setChargementOffres(true);
    setMessageErreur('');
    setRechercheActive(terme.trim());
    setLieuActif(localisation.trim());
    setPageDemandee(1);
    setActualisation((actuelle) => actuelle + 1);
  }

  function ouvrirOnglet(cle: Onglet) {
    if (cle === onglet && !offreActive) return;
    if (cle !== onglet) {
      if (cle === 'offres') {
        setPageDemandee(1);
        setChargementOffres(true);
      }
      if (cle === 'candidatures') setChargementCandidatures(true);
    }
    setOnglet(cle);
    setOffreActive(null);
    setFormulaireOuvert(false);
    setMessageErreur('');
    setMessageSucces('');
    defilement.current?.scrollTo({ y: 0, animated: false });
  }

  useEffect(() => {
    if (!offreActive) return;
    const abonnement = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!envoiCandidature) {
        if (formulaireOuvert) setFormulaireOuvert(false);
        else setOffreActive(null);
        setMessageErreur('');
        defilement.current?.scrollTo({ y: 0, animated: false });
      }
      return true;
    });
    return () => abonnement.remove();
  }, [offreActive, envoiCandidature, formulaireOuvert]);

  useEffect(() => {
    let annule = false;
    async function synchroniser() {
      if (onglet === 'offres') {
        try {
          const page = await listerOffres(access, { q: rechercheActive, location: lieuActif, page: pageDemandee });
          if (!annule) {
            setOffres((precedentes) => pageDemandee === 1 ? page.results : [
              ...precedentes,
              ...page.results.filter((offre) => !precedentes.some((ancienne) => ancienne.id === offre.id)),
            ]);
            setNombreOffres(page.count);
            setPageSuivante(Boolean(page.next));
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
      } else if (onglet === 'profil') {
        try {
          const acad = await consulterProfilAcademique(access);
          if (!annule) {
            setFiliere(acad.filiere);
            setNiveau(acad.niveau);
            setVille(acad.ville);
            setCompetences(acad.competences);
            setBio(acad.bio);
            setCompletude(acad.completude);
          }
        } catch (cause) {
          if (annule) return;
          if (cause instanceof ErreurApi && cause.statut === 401) {
            onSessionExpiree();
          }
        }
      }
    }
    void synchroniser();
    return () => {
      annule = true;
    };
  }, [onglet, access, onSessionExpiree, rechercheActive, lieuActif, pageDemandee, actualisation]);

  async function chargerSuggestionsIa() {
    if (chargementSuggestions) return;
    setChargementSuggestions(true);
    setMessageErreur('');
    try {
      const res = await obtenirSuggestionsOffres(access);
      setSuggestions(res);
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        onSessionExpiree();
        return;
      }
      if (cause instanceof ErreurApi && cause.code === 'PROFILE_INCOMPLETE') {
        setMessageErreur('Complétez d’abord votre profil académique (filière et compétences).');
      } else {
        setMessageErreur('Impossible de générer des suggestions IA pour le moment.');
      }
    } finally {
      setChargementSuggestions(false);
    }
  }

  async function enregistrerProfilAcademique() {
    if (sauvegardeAcademique) return;
    setSauvegardeAcademique(true);
    setMessageErreur('');
    setMessageSucces('');
    try {
      const maj = await mettreAJourProfilAcademique(access, {
        filiere,
        niveau,
        ville,
        competences,
        bio,
      });
      setCompletude(maj.completude);
      setMessageSucces(`Profil académique enregistré (${maj.completude} %).`);
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        onSessionExpiree();
        return;
      }
      setMessageErreur('Impossible d’enregistrer le profil académique.');
    } finally {
      setSauvegardeAcademique(false);
    }
  }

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
      setFormulaireOuvert(false);
      setCvChoisi(null);
      setMotivation('');
      setChargementCandidatures(true);
      setOnglet('candidatures');
      defilement.current?.scrollTo({ y: 0, animated: false });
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

  function fermerOffre() {
    if (formulaireOuvert) setFormulaireOuvert(false);
    else setOffreActive(null);
    setMessageErreur('');
    defilement.current?.scrollTo({ y: 0, animated: false });
  }

  function ouvrirOffre(offre: OffreCatalogue) {
    setOffreActive(offre);
    setFormulaireOuvert(false);
    setCvChoisi(null);
    setMotivation('');
    setMessageErreur('');
    defilement.current?.scrollTo({ y: 0, animated: false });
  }

  function confirmerAvecAlerte(candidatureId: number) {
    Alert.alert(
      'Retirer cette candidature ?',
      'Vous ne pourrez pas postuler à nouveau à cette offre.',
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Retirer', style: 'destructive', onPress: () => void confirmerRetrait(candidatureId) },
      ],
      { cancelable: true },
    );
  }

  const avecFiltres = Boolean(rechercheActive || lieuActif);

  const titres = {
    offres: 'Trouver un stage',
    candidatures: 'Mes candidatures',
    stage: 'Mon stage',
    assistant: 'Assistant réglementaire',
    profil: 'Mon profil',
  };

  return (
    <View style={styles.conteneur}>
      <ScrollView
        ref={defilement}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.contenu}
      >
        {!offreActive && (
          <View style={styles.entetePage}>
            <View style={styles.introduction}>
              {onglet === 'offres' && <Text style={styles.surtitre}>Bonjour {profil.first_name}</Text>}
              <Text style={styles.titrePage} accessibilityRole="header">{titres[onglet]}</Text>
              {onglet === 'offres' && (
                <Text style={styles.description}>Explorez les offres de stage et de PFE.</Text>
              )}
            </View>
            {onglet === 'offres' && (
              <Pressable accessibilityRole="button" accessibilityLabel="Ouvrir mon profil" onPress={() => ouvrirOnglet('profil')}>
                <Marque nom={`${profil.first_name} ${profil.last_name}`} taille={48} />
              </Pressable>
            )}
          </View>
        )}

        {!!messageSucces && <Notice>{messageSucces}</Notice>}
        {!!messageErreur && !offreActive && <Notice erreur>{messageErreur}</Notice>}

        {onglet === 'offres' && !offreActive && (
          <View style={styles.section}>
            <View style={styles.recherche}>
              <View style={styles.rechercheChamp}>
                <Field
                  icon="search"
                  style={styles.champRecherche}
                  accessibilityLabel="Rechercher une offre"
                  placeholder="Poste, entreprise, compétence…"
                  value={recherche}
                  onChangeText={setRecherche}
                  maxLength={100}
                  returnKeyType="search"
                  onSubmitEditing={() => rechercher(recherche)}
                />
                <Pressable
                  style={styles.envoyerRecherche}
                  accessibilityRole="button"
                  accessibilityLabel="Rechercher"
                  onPress={() => rechercher(recherche)}
                >
                  <Icon name="arrow-right" color={colors.accent} size={18} />
                </Pressable>
              </View>
              <IconButton
                icon="sliders"
                label="Filtres de recherche"
                active={filtresOuverts || Boolean(lieuActif)}
                expanded={filtresOuverts}
                onPress={() => { setLieu(lieuActif); setFiltresOuverts((ouvert) => !ouvert); }}
              />
            </View>

            {filtresOuverts && (
              <Panel>
                <PanelHeading icon="sliders">Filtrer les offres</PanelHeading>
                <Text style={styles.label}>Ville ou lieu du stage</Text>
                <Field
                  icon="pin"
                  accessibilityLabel="Ville ou lieu du stage"
                  value={lieu}
                  onChangeText={setLieu}
                  maxLength={100}
                  returnKeyType="search"
                  onSubmitEditing={() => { setFiltresOuverts(false); rechercher(recherche, lieu); }}
                />
                <Action onPress={() => { setFiltresOuverts(false); rechercher(recherche, lieu); }}>
                  Appliquer le filtre
                </Action>
              </Panel>
            )}

            {avecFiltres && (
              <View style={styles.infos}>
                {!!rechercheActive && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Effacer la recherche ${rechercheActive}`}
                    onPress={() => { setRecherche(''); rechercher(''); }}
                    style={styles.filtreActif}
                  >
                    <Text style={styles.filtreTexte}>{rechercheActive}</Text>
                    <Icon name="close" color={colors.accent} size={13} />
                  </Pressable>
                )}
                {!!lieuActif && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Retirer le filtre de lieu ${lieuActif}`}
                    onPress={() => { setLieu(''); rechercher(rechercheActive, ''); }}
                    style={styles.filtreActif}
                  >
                    <Icon name="pin" color={colors.accent} size={14} />
                    <Text style={styles.filtreTexte}>{lieuActif}</Text>
                    <Icon name="close" color={colors.accent} size={13} />
                  </Pressable>
                )}
              </View>
            )}

            <View style={styles.enteteListe}>
              <Text style={styles.sectionTitre} accessibilityRole="header">
                {avecFiltres ? 'Résultats de recherche' : 'Dernières offres'}
              </Text>
              {(!chargementOffres || pageDemandee > 1) && (!messageErreur || pageDemandee > 1) && (
                <Badge>{`${nombreOffres} ${nombreOffres === 1 ? 'offre' : 'offres'}`}</Badge>
              )}
            </View>

            {chargementOffres && pageDemandee === 1 ? (
              <View style={styles.chargement}>
                <ActivityIndicator color={colors.accent} accessibilityLabel="Chargement des offres" />
              </View>
            ) : messageErreur && pageDemandee === 1 ? (
              <Action variant="secondary" onPress={() => rechercher(rechercheActive)}>Réessayer</Action>
            ) : offres.length === 0 ? (
              <Panel style={styles.etatVide}>
                <PanelHeading icon="search">{avecFiltres ? 'Aucune offre pour ces critères' : 'Aucune offre publiée'}</PanelHeading>
                <Action variant="secondary" onPress={() => { setRecherche(''); setLieu(''); rechercher('', ''); }}>
                  {avecFiltres ? 'Effacer les critères' : 'Actualiser les offres'}
                </Action>
              </Panel>
            ) : (
              <>
                {offres.map((offre, index) => {
                  const miseEnAvant = index === 0 && !avecFiltres;
                  return (
                    <Pressable
                      key={offre.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Consulter ${offre.title}, ${offre.company_name}, ${offre.location}`}
                      accessibilityHint={`Date limite de candidature le ${afficherDate(offre.application_deadline)}`}
                      onPress={() => ouvrirOffre(offre)}
                      style={({ pressed }) => [styles.offreCarte, miseEnAvant && styles.offreEnAvant, pressed && styles.offreActive]}
                    >
                      <View style={styles.enteteOffre}>
                        <Marque nom={offre.company_name} taille={miseEnAvant ? 51 : 44} />
                        <View style={styles.identiteOffre}>
                          <Text style={styles.itemSousTitre}>{offre.company_name}</Text>
                          <Text style={[styles.itemTitre, miseEnAvant && styles.titreEnAvant]}>{offre.title}</Text>
                        </View>
                        {!miseEnAvant && <Icon name="chevron-right" color={colors.secondary} size={18} />}
                      </View>
                      {miseEnAvant && (
                        <Text style={styles.descriptionLongue} numberOfLines={2}>{offre.description}</Text>
                      )}
                      <View style={styles.infos}>
                        <Badge icon="pin">{offre.location}</Badge>
                        <View style={styles.meta}>
                          <Icon name="calendar" color={colors.secondary} size={14} />
                          <Text style={styles.dateOffre}>Jusqu’au {afficherDate(offre.application_deadline)}</Text>
                        </View>
                      </View>
                      {miseEnAvant && (
                        <View style={styles.lienOffre}>
                          <Text style={styles.lienTexte}>Consulter l’offre</Text>
                          <Icon name="arrow-right" color={colors.accent} size={18} />
                        </View>
                      )}
                    </Pressable>
                  );
                })}
                {pageSuivante && (
                  <Action
                    variant="secondary"
                    disabled={chargementOffres}
                    onPress={() => {
                      setChargementOffres(true);
                      setMessageErreur('');
                      if (messageErreur) setActualisation((actuelle) => actuelle + 1);
                      else setPageDemandee((actuelle) => actuelle + 1);
                    }}
                  >
                    {chargementOffres ? 'Chargement…' : messageErreur ? 'Réessayer' : 'Afficher plus d’offres'}
                  </Action>
                )}
              </>
            )}
          </View>
        )}

        {onglet === 'offres' && offreActive && (
          <View style={styles.section}>
            <Pressable
              accessibilityRole="button"
              style={styles.lien}
              disabled={envoiCandidature}
              onPress={fermerOffre}
            >
              <Icon name="arrow-left" color={colors.accent} size={17} />
              <Text style={styles.lienTexte}>{formulaireOuvert ? 'Retour à l’offre' : 'Retour aux offres'}</Text>
            </Pressable>

            {formulaireOuvert ? (
              <>
                <View style={styles.enteteOffre}>
                  <Marque nom={offreActive.company_name} />
                  <View style={styles.identiteOffre}>
                    <Text style={styles.itemSousTitre}>{offreActive.company_name}</Text>
                    <Text style={styles.itemTitre}>{offreActive.title}</Text>
                  </View>
                </View>
                <Text style={styles.titrePage} accessibilityRole="header">Postuler à ce stage</Text>
                <Panel>
                  <PanelHeading icon="document">CV requis</PanelHeading>
                  <FileAttachment
                    label="Choisir mon CV"
                    name={cvChoisi?.name}
                    disabled={envoiCandidature}
                    onPress={() => void choisirCvPdf()}
                  />
                  <View style={styles.groupeChamp}>
                    <Text style={styles.label}>Message de motivation (facultatif)</Text>
                    <Field
                      accessibilityLabel="Message de motivation"
                      value={motivation}
                      onChangeText={setMotivation}
                      multiline
                      maxLength={2000}
                      editable={!envoiCandidature}
                    />
                  </View>
                  {!!messageErreur && <Notice erreur>{messageErreur}</Notice>}
                  <Action icon="arrow-right" disabled={envoiCandidature} onPress={() => void soumettre()}>
                    {envoiCandidature ? 'Envoi en cours…' : 'Soumettre ma candidature'}
                  </Action>
                </Panel>
              </>
            ) : (
              <>
                <View style={styles.detailEntete}>
                  <Marque nom={offreActive.company_name} taille={62} />
                  <View style={styles.introduction}>
                    <Text style={styles.surtitre}>{offreActive.company_name}</Text>
                    <Text style={styles.titrePage} accessibilityRole="header">{offreActive.title}</Text>
                  </View>
                  <View style={styles.infos}>
                    <Badge icon="pin">{offreActive.location}</Badge>
                    {!!offreActive.company_sector && <Badge>{offreActive.company_sector}</Badge>}
                  </View>
                  <View style={styles.dates}>
                    <View style={styles.dateCellule}>
                      <Icon name="calendar" color={colors.accent} size={17} />
                      <Text style={styles.itemSousTitre}>Date de début</Text>
                      <Text style={styles.label}>{afficherDate(offreActive.start_date)}</Text>
                    </View>
                    <View style={styles.dateCellule}>
                      <Icon name="calendar" color={colors.accent} size={17} />
                      <Text style={styles.itemSousTitre}>Date limite</Text>
                      <Text style={styles.label}>{afficherDate(offreActive.application_deadline)}</Text>
                    </View>
                  </View>
                </View>
                <Panel>
                  <PanelHeading icon="briefcase">À propos de l’offre</PanelHeading>
                  <Text style={styles.descriptionLongue}>{offreActive.description}</Text>
                </Panel>
                {!!offreActive.skills && (
                  <Panel>
                    <PanelHeading icon="clipboard">Compétences recherchées</PanelHeading>
                    <Text style={styles.descriptionLongue}>{offreActive.skills}</Text>
                  </Panel>
                )}
              </>
            )}
          </View>
        )}

        {onglet === 'candidatures' && (
          <View style={styles.section}>
            {chargementCandidatures ? (
              <ActivityIndicator color={colors.accent} accessibilityLabel="Chargement des candidatures" />
            ) : messageErreur && candidatures.length === 0 ? (
              <Action variant="secondary" onPress={() => {
                setChargementCandidatures(true);
                setActualisation((actuelle) => actuelle + 1);
              }}>Réessayer</Action>
            ) : candidatures.length === 0 ? (
              <Panel style={styles.etatVide}>
                <PanelHeading icon="clipboard">Aucune candidature pour le moment</PanelHeading>
                <Action variant="secondary" onPress={() => ouvrirOnglet('offres')}>Voir les offres</Action>
              </Panel>
            ) : (
              candidatures.map((cand) => (
                <Panel key={cand.id}>
                  <View style={styles.enteteOffre}>
                    <Marque nom={cand.company_name} />
                    <View style={styles.identiteOffre}>
                      <Text style={styles.itemTitre} accessibilityRole="header">{cand.offer_title}</Text>
                      <Text style={styles.itemSousTitre}>{cand.company_name} · {cand.offer_location}</Text>
                    </View>
                  </View>
                  <View style={styles.infos}>
                    <Badge ton={TONS_STATUT[cand.statut]}>{LIBELLES_STATUT[cand.statut]}</Badge>
                    <Text style={styles.description}>{afficherDate(cand.soumise_le)}</Text>
                  </View>
                  <View style={styles.fichierJoint}>
                    <Icon name="document" color={colors.secondary} size={18} />
                    <Text style={styles.description}>{cand.cv_nom_original}</Text>
                  </View>

                  {!!cand.historique_etapes?.length && (
                    <View style={styles.historique}>
                      <Text style={styles.label}>Historique</Text>
                      {cand.historique_etapes.map((etape) => (
                        <View key={etape.id} style={styles.etape}>
                          <View style={styles.groupeChamp}>
                            <Text style={styles.label}>{LIBELLES_STATUT[etape.nouveau_statut]}</Text>
                            <Text style={styles.description}>{afficherDate(etape.cree_le)}</Text>
                            {!!etape.note && <Text style={styles.description}>{etape.note}</Text>}
                          </View>
                        </View>
                      ))}
                    </View>
                  )}

                  {(cand.statut === 'soumise' || cand.statut === 'preselectionnee' || cand.statut === 'entretien') && (
                    <Action variant="danger" disabled={retraitEnCours} onPress={() => confirmerAvecAlerte(cand.id)}>
                      {retraitEnCours ? 'Retrait…' : 'Retirer la candidature'}
                    </Action>
                  )}
                </Panel>
              ))
            )}
          </View>
        )}

        {onglet === 'stage' && (
          <StudentStageTab
            access={access}
            onSessionExpiree={onSessionExpiree}
            onVoirCandidatures={() => ouvrirOnglet('candidatures')}
          />
        )}

        {onglet === 'assistant' && (
          <StudentAssistantTab access={access} onSessionExpiree={onSessionExpiree} />
        )}

        {onglet === 'profil' && (
          <View style={styles.section}>
            <Panel style={styles.enteteOffre}>
              <Marque nom={`${profil.first_name} ${profil.last_name}`} taille={52} />
              <View style={styles.identiteOffre}>
                <Text style={styles.itemTitre}>{profil.first_name} {profil.last_name}</Text>
                <Text style={styles.description}>{profil.email}</Text>
              </View>
            </Panel>

            <Panel>
              <PanelHeading icon="clipboard">Profil académique</PanelHeading>
              <Badge ton="accent">{`Profil complété à ${completude} %`}</Badge>
              <Text style={styles.label}>Filière</Text>
              <Field
                accessibilityLabel="Filière"
                value={filiere}
                maxLength={120}
                editable={!sauvegardeAcademique}
                onChangeText={setFiliere}
              />
              <Text style={styles.label}>Niveau d’études</Text>
              <Field
                accessibilityLabel="Niveau d'études"
                value={niveau}
                maxLength={80}
                editable={!sauvegardeAcademique}
                onChangeText={setNiveau}
              />
              <Text style={styles.label}>Ville</Text>
              <Field
                accessibilityLabel="Ville"
                value={ville}
                maxLength={100}
                editable={!sauvegardeAcademique}
                onChangeText={setVille}
              />
              <Text style={styles.label}>Compétences clés</Text>
              <Field
                accessibilityLabel="Compétences clés"
                value={competences}
                multiline
                maxLength={1500}
                editable={!sauvegardeAcademique}
                onChangeText={setCompetences}
              />
              <Text style={styles.label}>Présentation</Text>
              <Field
                accessibilityLabel="Présentation"
                value={bio}
                multiline
                maxLength={2000}
                editable={!sauvegardeAcademique}
                onChangeText={setBio}
              />
              <Action disabled={sauvegardeAcademique} onPress={() => void enregistrerProfilAcademique()}>
                {sauvegardeAcademique ? 'Enregistrement…' : 'Enregistrer le profil académique'}
              </Action>

              <Action variant="secondary" disabled={chargementSuggestions} onPress={() => void chargerSuggestionsIa()}>
                {chargementSuggestions ? 'Analyse IA…' : 'Suggestions d’offres IA (OpenAI)'}
              </Action>

              {suggestions && suggestions.recommandations.map((rec) => (
                <View key={rec.offer_id} style={styles.itemCarte}>
                  <Text style={styles.itemTitre}>{rec.offer_title} ({rec.score}/100)</Text>
                  <Text style={styles.itemSousTitre}>{rec.company_name} · {rec.location}</Text>
                  <Text style={styles.description}>{rec.raison}</Text>
                </View>
              ))}
            </Panel>
            <Panel>
              <PanelHeading icon="user">Identité</PanelHeading>
              <Text style={styles.label}>Prénom</Text>
              <Field
                accessibilityLabel="Prénom"
                value={props.prenomEdition}
                maxLength={150}
                editable={!props.occupe}
                onChangeText={props.onPrenomChange}
              />
              <Text style={styles.label}>Nom</Text>
              <Field
                accessibilityLabel="Nom"
                value={props.nomEdition}
                maxLength={150}
                editable={!props.occupe}
                onChangeText={props.onNomChange}
              />
              <Action disabled={props.occupe} onPress={props.onEnregistrerProfil}>
                Enregistrer le profil
              </Action>
            </Panel>
            <Panel>
              <PanelHeading icon="lock">Mot de passe</PanelHeading>
              <Text style={styles.label}>Mot de passe actuel</Text>
              <Field
                accessibilityLabel="Mot de passe actuel"
                value={props.mdpActuel}
                autoCapitalize="none"
                secureTextEntry
                maxLength={128}
                editable={!props.occupe}
                onChangeText={props.onMdpActuelChange}
              />
              <Text style={styles.label}>Nouveau mot de passe (12 caractères min.)</Text>
              <Field
                accessibilityLabel="Nouveau mot de passe"
                value={props.mdpNouveau}
                autoCapitalize="none"
                secureTextEntry
                maxLength={128}
                editable={!props.occupe}
                onChangeText={props.onMdpNouveauChange}
              />
              <Text style={styles.label}>Confirmer le nouveau mot de passe</Text>
              <Field
                accessibilityLabel="Confirmer le nouveau mot de passe"
                value={props.mdpConfirmation}
                autoCapitalize="none"
                secureTextEntry
                maxLength={128}
                editable={!props.occupe}
                onChangeText={props.onMdpConfirmationChange}
              />
              <Action disabled={props.occupe} onPress={props.onModifierMotDePasse}>
                Changer le mot de passe
              </Action>
            </Panel>
            {!!props.succes && <Notice>{props.succes}</Notice>}
            {!!props.erreur && <Notice erreur>{props.erreur}</Notice>}

            <Action icon="logout" variant="secondary" disabled={props.occupe} onPress={props.onDeconnecter}>
              {props.occupe ? 'Déconnexion…' : 'Se déconnecter'}
            </Action>
          </View>
        )}
      </ScrollView>

      {offreActive && !formulaireOuvert && (
        <View style={styles.piedOffre}>
          <View style={styles.piedOffreContenu}>
            <Action icon="arrow-right" onPress={() => {
              setFormulaireOuvert(true);
              defilement.current?.scrollTo({ y: 0, animated: false });
            }}>Postuler à ce stage</Action>
          </View>
        </View>
      )}

      <View style={styles.navSurface}>
        <View style={styles.onglets} accessibilityRole="tablist" accessibilityLabel="Espace étudiant">
          {(Object.keys(ONGLETS) as Onglet[]).map((cle) => (
            <Pressable
              key={cle}
              accessibilityRole="tab"
              accessibilityState={{ selected: onglet === cle, disabled: envoiCandidature }}
              disabled={envoiCandidature}
              onPress={() => ouvrirOnglet(cle)}
              style={[styles.onglet, (cle === 'candidatures' || cle === 'assistant') && styles.ongletLarge]}
            >
              <View style={[styles.indicateurOnglet, onglet === cle && styles.indicateurOngletActif]} accessible={false}>
                <Icon name={ICONES_ONGLETS[cle]} color={onglet === cle ? colors.accent : colors.secondary} size={17} />
              </View>
              <Text style={[styles.ongletTexte, onglet === cle && styles.ongletTexteActif]}>{ONGLETS[cle]}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

function creerStyles(colors: Palette) {
  return StyleSheet.create({
    conteneur: { flex: 1 },
    contenu: { gap: 16, padding: 20, paddingBottom: 32, maxWidth: 560, width: '100%', alignSelf: 'center' },
    entetePage: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
    introduction: { gap: 5, flexShrink: 1, paddingVertical: 6 },
    surtitre: { color: colors.accent, fontSize: 14, fontWeight: '700' },
    titrePage: { color: colors.text, fontSize: 32, fontWeight: '800' },
    recherche: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    rechercheChamp: { flex: 1, minWidth: 0 },
    champRecherche: { paddingRight: 44 },
    envoyerRecherche: { position: 'absolute', top: 0, right: 0, width: 44, height: '100%', alignItems: 'center', justifyContent: 'center' },
    filtreActif: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, minHeight: 44, maxWidth: '100%', borderRadius: 12, backgroundColor: colors.accentSurface },
    filtreTexte: { color: colors.accent, flexShrink: 1, fontSize: 13, fontWeight: '600' },
    chargement: { minHeight: 108, justifyContent: 'center' },
    etatVide: { gap: 14, borderStyle: 'dashed' },
    enteteListe: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 },
    section: { gap: 12 },
    sectionTitre: { color: colors.text, fontSize: 17, fontWeight: '800' },
    itemCarte: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, gap: 5, backgroundColor: colors.subtle },
    offreCarte: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 15, gap: 13 },
    offreEnAvant: { borderColor: colors.fieldBorder, padding: 19, borderRadius: 22, gap: 14 },
    offreActive: { backgroundColor: colors.accentSurface, borderColor: colors.accent },
    enteteOffre: { flexDirection: 'row', alignItems: 'center', gap: 11 },
    identiteOffre: { gap: 3, flex: 1 },
    itemTitre: { fontSize: 16, fontWeight: '800', color: colors.text },
    titreEnAvant: { fontSize: 21 },
    itemSousTitre: { fontSize: 13, fontWeight: '600', color: colors.secondary },
    infos: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 9 },
    meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    lienOffre: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'space-between', paddingTop: 11, borderTopWidth: 1, borderColor: colors.border },
    detailEntete: { alignItems: 'flex-start', gap: 9, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 21, padding: 16 },
    dates: { flexDirection: 'row', flexWrap: 'wrap', width: '100%', gap: 8, marginTop: 5 },
    dateCellule: { flex: 1, minWidth: 116, gap: 4, borderRadius: 10, padding: 11, backgroundColor: colors.subtle },
    dateOffre: { color: colors.secondary, fontSize: 13, fontVariant: ['tabular-nums'] },
    description: { color: colors.secondary, fontSize: 14, lineHeight: 20 },
    descriptionLongue: { color: colors.text, fontSize: 15, lineHeight: 23 },
    label: { color: colors.text, fontSize: 14, fontWeight: '700' },
    groupeChamp: { gap: 4, flexShrink: 1 },
    lien: { minHeight: 44, flexDirection: 'row', gap: 7, alignItems: 'center', alignSelf: 'flex-start' },
    lienTexte: { color: colors.accent, fontSize: 14, fontWeight: '700' },
    historique: { gap: 9, borderTopWidth: 1, borderColor: colors.border, paddingTop: 12 },
    etape: { borderLeftWidth: 2, borderColor: colors.accent, paddingLeft: 10 },
    fichierJoint: { flexDirection: 'row', alignItems: 'center', gap: 7, padding: 9, borderRadius: 8, backgroundColor: colors.subtle },
    piedOffre: { backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border },
    piedOffreContenu: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 8 },
    navSurface: { backgroundColor: colors.surface, borderTopWidth: 1, borderColor: colors.border },
    onglets: { flexDirection: 'row', alignItems: 'stretch', maxWidth: 560, width: '100%', alignSelf: 'center', paddingHorizontal: 6, gap: 2 },
    onglet: { flex: 1, minHeight: 53, paddingTop: 6, paddingBottom: 9, paddingHorizontal: 2, gap: 5, alignItems: 'center' },
    ongletLarge: { flex: 1.45 },
    indicateurOnglet: { width: 36, height: 26, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    indicateurOngletActif: { backgroundColor: colors.accentSurface },
    ongletTexte: { color: colors.secondary, fontWeight: '600', fontSize: 12, textAlign: 'center' },
    ongletTexteActif: { color: colors.accent, fontWeight: '800' },
  });
}
