import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';

import {
  consulterEvaluationStage,
  deposerRapportStage,
  ErreurApi,
  listerMesStages,
  listerRapportsStage,
  type EvaluationEtudiant,
  type RapportStage,
  type StageEtudiant,
  type TypeRapport,
} from '../api';
import { dateCourte, type Ton } from '../format';
import { useChargeur } from '../hooks';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { useSession } from '../session-context';
import { C, OMBRE } from '../theme';
import {
  Button,
  Carte,
  Chargement,
  Chip,
  Defile,
  Etiquette,
  Header,
  Input,
  Logo,
  Message,
  Page,
  Section,
  T,
  Vide,
} from '../ui';

const MAX_RAPPORT_OCTETS = 5 * 1024 * 1024;

const LIBELLES_STAGE: Record<string, string> = {
  en_cours: 'En cours',
  termine: 'Terminé',
  evalue: 'Évalué',
};

type EtatStage = {
  stage: StageEtudiant | null;
  rapports: RapportStage[];
  evaluation: EvaluationEtudiant | null;
  messageEvaluation: string;
};

export function StageEcran() {
  const nav = useNav();
  const { access, gererExpiration } = useSession();

  const [typeRapport, setTypeRapport] = useState<TypeRapport>('avancement');
  const [titreRapport, setTitreRapport] = useState('');
  const [fichierChoisi, setFichierChoisi] = useState<{ uri: string; name: string } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [succes, setSucces] = useState('');
  const [erreurEnvoi, setErreurEnvoi] = useState('');

  const charger = useCallback(async (jeton: string): Promise<EtatStage> => {
    const page = await listerMesStages(jeton);
    const courant = page.results[0] ?? null;
    if (!courant) {
      return { stage: null, rapports: [], evaluation: null, messageEvaluation: '' };
    }
    const rapports = await listerRapportsStage(jeton, courant.id);
    if (courant.statut === 'evalue') {
      try {
        const evaluation = await consulterEvaluationStage(jeton, courant.id);
        return { stage: courant, rapports, evaluation, messageEvaluation: '' };
      } catch {
        return { stage: courant, rapports, evaluation: null, messageEvaluation: 'Votre évaluation n’est pas encore disponible.' };
      }
    }
    const messageEvaluation = courant.statut === 'en_cours'
      ? 'Votre évaluation sera disponible après le dépôt du rapport final et la validation des deux grilles.'
      : 'Rapport final déposé : votre évaluation sera affichée dès que votre encadrant et votre tuteur l’auront finalisée.';
    return { stage: courant, rapports, evaluation: null, messageEvaluation };
  }, []);

  const { donnees, chargement, erreur, recharger } = useChargeur(charger);

  async function choisirPdf() {
    setErreurEnvoi('');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const fichier = res.assets[0];
      if (fichier.size !== undefined && fichier.size > MAX_RAPPORT_OCTETS) {
        setErreurEnvoi('Le rapport dépasse la limite maximale de 5 Mo.');
        return;
      }
      setFichierChoisi({ uri: fichier.uri, name: fichier.name || 'rapport.pdf' });
    } catch {
      setErreurEnvoi('Impossible d’ouvrir le sélecteur de fichiers PDF.');
    }
  }

  async function envoyerRapport() {
    const stageActif = donnees?.stage;
    if (!access || !stageActif || envoi) return;
    if (!fichierChoisi) {
      setErreurEnvoi('Sélectionnez un fichier PDF avant de déposer votre rapport.');
      return;
    }
    setEnvoi(true);
    setErreurEnvoi('');
    setSucces('');
    try {
      await deposerRapportStage(access, stageActif.id, typeRapport, fichierChoisi, titreRapport);
      setFichierChoisi(null);
      setTitreRapport('');
      setSucces(
        typeRapport === 'final'
          ? 'Rapport final déposé : votre stage passe au statut « Terminé ».'
          : 'Rapport d’avancement déposé avec succès.',
      );
      recharger();
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return;
      }
      if (cause instanceof ErreurApi && cause.code === 'INVALID_REPORT_FILE') {
        setErreurEnvoi('Le fichier doit être un PDF valide de 5 Mo maximum.');
      } else if (cause instanceof ErreurApi && cause.code === 'INVALID_STATE') {
        setErreurEnvoi('Le dépôt n’est autorisé que lorsque le stage est en cours.');
      } else {
        setErreurEnvoi('Le dépôt du rapport a échoué.');
      }
    } finally {
      setEnvoi(false);
    }
  }

  const stageActif = donnees?.stage ?? null;
  const ton: Ton = stageActif?.statut === 'evalue'
    ? 'success'
    : stageActif?.statut === 'termine'
      ? 'warning'
      : 'primary';

  return (
    <Page>
      <Header titre="Mon stage" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={{ paddingTop: 8 }}>
          {chargement && !donnees ? (
            <Chargement libelle="Chargement du stage" />
          ) : erreur && !donnees ? (
            <View style={{ gap: 12 }}>
              <Message texte="Impossible de charger les informations de votre stage." erreur />
              <Button label="Réessayer" variant="outline" onPress={recharger} />
            </View>
          ) : !stageActif ? (
            <Vide
              titre="Aucun stage associé"
              texte="Votre stage apparaîtra ici après la validation de votre convention."
              action={<Button label="Voir mes candidatures" variant="outline" onPress={() => nav.push('applications')} />}
            />
          ) : (
            <View style={{ gap: 20 }}>
              {succes ? <Message texte={succes} /> : null}

              <Carte style={[OMBRE, { gap: 14 }]}>
                <View style={styles.ligneHaut}>
                  <Logo nom={stageActif.company_name} taille={48} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <T s={15} w="sb" c={C.ink} accessibilityRole="header">{stageActif.offer_title}</T>
                    <T s={12} c={C.gray}>{stageActif.company_name}</T>
                  </View>
                </View>

                <View style={styles.ligneMeta}>
                  <Etiquette label={LIBELLES_STAGE[stageActif.statut] ?? stageActif.statut} ton={ton} />
                  <Etiquette label={stageActif.offer_location} />
                  <Etiquette label={`Début ${dateCourte(stageActif.date_debut)}`} />
                </View>

                <View style={styles.encadrant}>
                  <Icon name="user" color={C.primary} size={18} />
                  <View style={{ flex: 1 }}>
                    <T s={11} c={C.gray}>Encadrant académique</T>
                    <T s={13} w="sb" c={C.ink}>
                      {stageActif.encadrant_nom ?? 'En attente d’affectation'}
                    </T>
                  </View>
                </View>
              </Carte>

              {stageActif.statut === 'en_cours' ? (
                <Section titre="Déposer un rapport">
                  <Carte style={[OMBRE, { gap: 14 }]}>
                    <View style={styles.ligneChips}>
                      <Chip
                        label="Avancement"
                        actif={typeRapport === 'avancement'}
                        onPress={() => setTypeRapport('avancement')}
                      />
                      <Chip
                        label="Rapport final"
                        actif={typeRapport === 'final'}
                        onPress={() => setTypeRapport('final')}
                      />
                    </View>

                    <Input
                      icone="document"
                      placeholder="Titre du rapport (facultatif)"
                      accessibilityLabel="Titre du rapport"
                      value={titreRapport}
                      onChangeText={setTitreRapport}
                      maxLength={150}
                      editable={!envoi}
                    />

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={fichierChoisi ? `Remplacer ${fichierChoisi.name}` : 'Choisir le rapport PDF'}
                      disabled={envoi}
                      onPress={() => void choisirPdf()}
                      style={({ pressed }) => [styles.zoneFichier, pressed && { opacity: 0.8 }]}
                    >
                      <Icon name={fichierChoisi ? 'document' : 'upload'} color={C.primary} size={20} />
                      <View style={{ flex: 1 }}>
                        <T s={13} w="m" c={C.ink} numberOfLines={1}>
                          {fichierChoisi ? fichierChoisi.name : 'Choisir le rapport PDF'}
                        </T>
                        <T s={11} c={C.gray}>
                          {fichierChoisi ? 'Appuyez pour remplacer' : 'Format PDF · 5 Mo maximum'}
                        </T>
                      </View>
                    </Pressable>

                    {erreurEnvoi ? <Message texte={erreurEnvoi} erreur /> : null}

                    <Button
                      label={envoi ? 'Envoi…' : 'Déposer le rapport'}
                      icon="upload"
                      loading={envoi}
                      onPress={() => void envoyerRapport()}
                    />
                  </Carte>
                </Section>
              ) : null}

              <Section titre={`Rapports déposés (${donnees?.rapports.length ?? 0})`}>
                {!donnees || donnees.rapports.length === 0 ? (
                  <Carte style={OMBRE}>
                    <T s={12} c={C.gray}>Aucun rapport déposé pour le moment.</T>
                  </Carte>
                ) : (
                  <View style={{ gap: 12 }}>
                    {donnees.rapports.map((rap) => (
                      <Carte key={rap.id} style={[OMBRE, { gap: 10 }]}>
                        <View style={styles.ligneHaut}>
                          <View style={styles.badgePdf}>
                            <T s={10} w="b" c="#FFFFFF">PDF</T>
                          </View>
                          <View style={{ flex: 1 }}>
                            <T s={13} w="sb" c={C.ink}>{rap.titre || rap.fichier_nom_original}</T>
                            {rap.titre ? <T s={11} c={C.gray}>{rap.fichier_nom_original}</T> : null}
                          </View>
                          <Etiquette
                            label={rap.type_rapport === 'final' ? 'Final' : 'Avancement'}
                            ton={rap.type_rapport === 'final' ? 'primary' : 'neutral'}
                          />
                        </View>

                        {rap.commentaires.map((com) => (
                          <View key={com.id} style={styles.commentaire}>
                            <T s={12} w="sb" c={C.ink}>{com.auteur_nom}</T>
                            <T s={12} c={C.gray}>{com.contenu}</T>
                          </View>
                        ))}
                      </Carte>
                    ))}
                  </View>
                )}
              </Section>

              <Section titre="Mon évaluation finale">
                <Carte style={OMBRE}>
                  {donnees?.evaluation ? (
                    <View style={styles.grilleNotes}>
                      {[
                        {
                          label: 'Note académique',
                          note: donnees.evaluation.note_academique,
                          appreciation: donnees.evaluation.appreciation_academique,
                        },
                        {
                          label: 'Note entreprise',
                          note: donnees.evaluation.note_entreprise,
                          appreciation: donnees.evaluation.appreciation_entreprise,
                        },
                      ].map((item) => (
                        <View key={item.label} style={styles.blocNote}>
                          <T s={11} c={C.gray}>{item.label}</T>
                          <T s={20} w="b" c={C.primary}>{item.note || '—'} / 20</T>
                          {item.appreciation ? <T s={12} c={C.gray}>{item.appreciation}</T> : null}
                        </View>
                      ))}
                    </View>
                  ) : (
                    <T s={12} c={C.gray}>
                      {donnees?.messageEvaluation || 'Votre évaluation n’est pas encore disponible.'}
                    </T>
                  )}
                </Carte>
              </Section>
            </View>
          )}
        </Defile>
      </KeyboardAvoidingView>
    </Page>
  );
}

const styles = StyleSheet.create({
  ligneHaut: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ligneMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  encadrant: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.field,
    borderRadius: 10,
    padding: 12,
  },
  ligneChips: { flexDirection: 'row', gap: 10 },
  zoneFichier: {
    minHeight: 56,
    borderRadius: 10,
    borderWidth: 1.3,
    borderStyle: 'dashed',
    borderColor: C.primary,
    backgroundColor: C.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  badgePdf: { backgroundColor: C.danger, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5 },
  commentaire: { backgroundColor: C.field, borderRadius: 8, padding: 10, gap: 2 },
  grilleNotes: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  blocNote: { flex: 1, minWidth: 130, backgroundColor: C.field, borderRadius: 10, padding: 12, gap: 4 },
});
