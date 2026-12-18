import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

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
} from './api';
import { Icon } from './icons';
import { useTheme } from './theme';
import { Action, Badge, Field, FileAttachment, Marque, Notice, Panel, PanelHeading, type Ton } from './ui';

const MAX_RAPPORT_OCTETS = 5 * 1024 * 1024;

const LIBELLES_STAGE: Record<string, string> = {
  en_cours: 'En cours',
  termine: 'Terminé (en attente d’évaluation)',
  evalue: 'Évalué',
};

interface StudentStageTabProps {
  readonly access: string;
  readonly onSessionExpiree: () => void;
  readonly onVoirCandidatures: () => void;
}

export function StudentStageTab({ access, onSessionExpiree, onVoirCandidatures }: StudentStageTabProps) {
  const { colors } = useTheme();
  const [chargement, setChargement] = useState(true);
  const [stages, setStages] = useState<StageEtudiant[]>([]);
  const [stageActif, setStageActif] = useState<StageEtudiant | null>(null);
  const [rapports, setRapports] = useState<RapportStage[]>([]);
  const [evaluation, setEvaluation] = useState<EvaluationEtudiant | null>(null);
  const [messageEvaluation, setMessageEvaluation] = useState('');

  const [typeRapport, setTypeRapport] = useState<TypeRapport>('avancement');
  const [titreRapport, setTitreRapport] = useState('');
  const [fichierChoisi, setFichierChoisi] = useState<{ uri: string; name: string } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [rechargement, setRechargement] = useState(0);
  const [succes, setSucces] = useState('');
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    let annule = false;
    async function charger() {
      try {
        const page = await listerMesStages(access);
        if (annule) return;
        setStages(page.results);
        const courant = page.results[0] ?? null;
        setStageActif(courant);
        if (courant) {
          const raps = await listerRapportsStage(access, courant.id);
          if (annule) return;
          setRapports(raps);
          if (courant.statut === 'evalue') {
            try {
              const ev = await consulterEvaluationStage(access, courant.id);
              if (!annule) {
                setEvaluation(ev);
                setMessageEvaluation('');
              }
            } catch {
              if (!annule) setEvaluation(null);
            }
          } else {
            setEvaluation(null);
            setMessageEvaluation(
              courant.statut === 'en_cours'
                ? 'Votre évaluation sera disponible après le dépôt du rapport final et la validation des deux grilles.'
                : 'Rapport final déposé : votre évaluation sera affichée dès que votre encadrant et votre tuteur l’auront finalisée.',
            );
          }
        }
      } catch (cause) {
        if (annule) return;
        if (cause instanceof ErreurApi && cause.statut === 401) {
          onSessionExpiree();
          return;
        }
        setErreur('Impossible de charger les informations de votre stage.');
      } finally {
        if (!annule) setChargement(false);
      }
    }
    void charger();
    return () => {
      annule = true;
    };
  }, [access, rechargement, onSessionExpiree]);

  async function choisirPdf() {
    setErreur('');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const fichier = res.assets[0];
      if (fichier.size !== undefined && fichier.size > MAX_RAPPORT_OCTETS) {
        setErreur('Le rapport dépasse la limite maximale de 5 Mo.');
        return;
      }
      setFichierChoisi({ uri: fichier.uri, name: fichier.name || 'rapport.pdf' });
    } catch {
      setErreur('Impossible d’ouvrir le sélecteur de fichiers PDF.');
    }
  }

  async function envoyerRapport() {
    if (!stageActif || envoi) return;
    if (!fichierChoisi) {
      setErreur('Sélectionnez un fichier PDF avant de déposer votre rapport.');
      return;
    }
    setEnvoi(true);
    setErreur('');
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
      setChargement(true);
      setRechargement((n) => n + 1);
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        onSessionExpiree();
        return;
      }
      if (cause instanceof ErreurApi && cause.code === 'INVALID_REPORT_FILE') {
        setErreur('Le fichier doit être un PDF valide de 5 Mo maximum.');
      } else if (cause instanceof ErreurApi && cause.code === 'INVALID_STATE') {
        setErreur('Le dépôt n’est autorisé que lorsque le stage est en cours.');
      } else {
        setErreur('Le dépôt du rapport a échoué.');
      }
    } finally {
      setEnvoi(false);
    }
  }

  function actualiser() {
    setChargement(true);
    setErreur('');
    setRechargement((n) => n + 1);
  }

  if (chargement) {
    return <ActivityIndicator color={colors.accent} accessibilityLabel="Chargement du stage" />;
  }

  if (stages.length === 0 || !stageActif) {
    return (
      <Panel>
        {erreur ? (
          <>
            <Notice erreur>{erreur}</Notice>
            <Action variant="secondary" onPress={actualiser}>Réessayer</Action>
          </>
        ) : (
          <>
            <PanelHeading icon="folder">Aucun stage associé</PanelHeading>
            <Text style={[styles.description, { color: colors.secondary }]}>
              Votre stage apparaîtra ici après la validation de votre convention.
            </Text>
            <Action variant="secondary" onPress={onVoirCandidatures}>Voir mes candidatures</Action>
          </>
        )}
      </Panel>
    );
  }

  const ton: Ton = stageActif.statut === 'evalue' ? 'success' : stageActif.statut === 'termine' ? 'warning' : 'accent';
  const description = [styles.description, { color: colors.secondary }];
  const sectionTitre = [styles.sectionTitre, { color: colors.text }];

  return (
    <View style={styles.section}>
      {!!succes && <Notice>{succes}</Notice>}

      <Panel>
        <View style={styles.ligneDocument}>
          <Marque nom={stageActif.company_name} taille={48} />
          <View style={styles.identite}>
            <Text style={[styles.titre, { color: colors.text }]} accessibilityRole="header">{stageActif.offer_title}</Text>
            <Text style={description}>{stageActif.company_name}</Text>
          </View>
        </View>
        <View style={styles.statuts}>
          <Badge ton={ton}>{LIBELLES_STAGE[stageActif.statut] ?? stageActif.statut}</Badge>
          <Badge icon="pin">{stageActif.offer_location}</Badge>
        </View>
        <View style={[styles.encadrant, { backgroundColor: colors.subtle }]}>
          <Icon name="user" color={colors.secondary} size={18} />
          <View style={styles.identite}>
            <Text style={description}>Encadrant académique</Text>
            <Text style={[styles.sectionTitre, { color: colors.text }]}>{stageActif.encadrant_nom ?? 'En attente d’affectation'}</Text>
          </View>
        </View>
      </Panel>

      {stageActif.statut === 'en_cours' && (
        <Panel>
          <PanelHeading icon="upload">Déposer un rapport</PanelHeading>
          <View style={[styles.ligneType, { backgroundColor: colors.subtle }]} accessibilityRole="radiogroup" accessibilityLabel="Type de rapport">
            {(['avancement', 'final'] as const).map((type) => (
              <Pressable
                key={type}
                style={[styles.pilule, typeRapport === type && { backgroundColor: colors.surface }]}
                accessibilityRole="radio"
                accessibilityState={{ checked: typeRapport === type, disabled: envoi }}
                disabled={envoi}
                onPress={() => setTypeRapport(type)}
              >
                <Text style={[styles.piluleTexte, { color: typeRapport === type ? colors.accent : colors.text }]}>
                  {type === 'avancement' ? 'Avancement' : 'Rapport final'}
                </Text>
              </Pressable>
            ))}
          </View>
          <Field
            icon="document"
            accessibilityLabel="Titre du rapport"
            placeholder="Titre du rapport (facultatif)"
            value={titreRapport}
            onChangeText={setTitreRapport}
            maxLength={150}
            editable={!envoi}
          />
          <FileAttachment label="Choisir le rapport PDF" name={fichierChoisi?.name} disabled={envoi}
            onPress={() => void choisirPdf()} />
          {!!erreur && <Notice erreur>{erreur}</Notice>}
          <Action icon="upload" disabled={envoi} onPress={() => void envoyerRapport()}>
            {envoi ? 'Envoi…' : 'Déposer le rapport'}
          </Action>
        </Panel>
      )}

      {stageActif.statut !== 'en_cours' && !!erreur && <Notice erreur>{erreur}</Notice>}

      <Panel>
        <PanelHeading icon="folder">{`Rapports déposés (${rapports.length})`}</PanelHeading>
        {rapports.length === 0 ? (
          <Text style={description}>Aucun rapport déposé pour le moment.</Text>
        ) : (
          rapports.map((rap) => (
            <View key={rap.id} style={[styles.sousCarte, { borderColor: colors.border }]}>
              <View style={styles.ligneDocument}>
                <Icon name="document" color={colors.accent} size={20} />
                <View style={styles.identite}>
                  <Text style={sectionTitre}>{rap.titre || rap.fichier_nom_original}</Text>
                  {!!rap.titre && <Text style={description}>{rap.fichier_nom_original}</Text>}
                </View>
              </View>
              <Badge>{rap.type_rapport === 'final' ? 'Rapport final' : 'Avancement'}</Badge>
              {rap.commentaires.map((com) => (
                <View key={com.id} style={[styles.commentaire, { backgroundColor: colors.subtle }]}>
                  <Text style={[styles.sectionTitre, { color: colors.text }]}>{com.auteur_nom}</Text>
                  <Text style={description}>{com.contenu}</Text>
                </View>
              ))}
            </View>
          ))
        )}
      </Panel>

      <Panel>
        <PanelHeading icon="clipboard">Mon évaluation finale</PanelHeading>
        {evaluation ? (
          <>
            <View style={styles.statuts}>
              {[
                { label: 'Note académique', note: evaluation.note_academique, appreciation: evaluation.appreciation_academique },
                { label: 'Note entreprise', note: evaluation.note_entreprise, appreciation: evaluation.appreciation_entreprise },
              ].map(({ label, note, appreciation }) => (
                <View key={label} style={[styles.note, { backgroundColor: colors.subtle }]}>
                  <Text style={description}>{label}</Text>
                  <Text style={[styles.valeurNote, { color: colors.text }]}>{note ?? '—'} / 20</Text>
                  {!!appreciation && <Text style={description}>{appreciation}</Text>}
                </View>
              ))}
            </View>
          </>
        ) : (
          <Text style={description}>{messageEvaluation || 'Votre évaluation n’est pas disponible.'}</Text>
        )}
      </Panel>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  sousCarte: { borderTopWidth: 1, paddingTop: 10, gap: 5 },
  titre: { fontSize: 18, fontWeight: '800' },
  sectionTitre: { fontSize: 16, fontWeight: '800' },
  description: { fontSize: 14, lineHeight: 21 },
  commentaire: { gap: 3, padding: 10, borderRadius: 8 },
  ligneDocument: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  identite: { flex: 1, gap: 3 },
  statuts: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  encadrant: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, borderRadius: 9 },
  note: { minWidth: 122, flex: 1, gap: 4, borderRadius: 9, padding: 10 },
  valeurNote: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  ligneType: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: 11 },
  pilule: { flex: 1, minHeight: 44, borderRadius: 8, paddingHorizontal: 5, justifyContent: 'center', alignItems: 'center' },
  piluleTexte: { fontWeight: '700', fontSize: 13, textAlign: 'center' },
});
