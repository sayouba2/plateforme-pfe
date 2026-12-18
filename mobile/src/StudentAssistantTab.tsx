import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ErreurApi, interrogerAssistant, type ReponseAssistant } from './api';
import { Icon } from './icons';
import { useTheme } from './theme';
import { Action, Field, Notice, Panel, PanelHeading } from './ui';

const MAX_QUESTION_CARACTERES = 500;

interface StudentAssistantTabProps {
  readonly access: string;
  readonly onSessionExpiree: () => void;
}

export function StudentAssistantTab({ access, onSessionExpiree }: StudentAssistantTabProps) {
  const { colors } = useTheme();
  const [question, setQuestion] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [resultat, setResultat] = useState<ReponseAssistant | null>(null);

  async function poserQuestion() {
    if (envoi) return;
    const propre = question.trim();
    if (propre.length < 3) {
      setErreur('Saisissez une question d’au moins 3 caractères.');
      return;
    }
    if (propre.length > MAX_QUESTION_CARACTERES) {
      setErreur(`La question ne doit pas dépasser ${MAX_QUESTION_CARACTERES} caractères.`);
      return;
    }
    setEnvoi(true);
    setErreur('');
    try {
      const rep = await interrogerAssistant(access, propre);
      setResultat(rep);
    } catch (cause) {
      if (cause instanceof ErreurApi) {
        if (cause.statut === 401) {
          onSessionExpiree();
          return;
        }
        if (cause.statut === 429) {
          setErreur('Vous avez atteint la limite de questions par minute. Patientez un instant.');
        } else if (cause.statut === 504) {
          setErreur('Le délai de réponse de l’assistant a été dépassé. Réessayez.');
        } else if (cause.statut === 503) {
          setErreur('L’assistant réglementaire est temporairement occupé. Réessayez.');
        } else {
          setErreur('Impossible de traiter votre question. Vérifiez votre saisie.');
        }
      } else {
        setErreur('L’interrogation de l’assistant a échoué.');
      }
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <View style={styles.section}>
      <Panel>
        <PanelHeading icon="message">Votre question</PanelHeading>
        <Text style={[styles.description, { color: colors.secondary }]}>
          Posez une question sur le règlement des stages de la FST.
        </Text>
        <Field
          accessibilityLabel="Question à l’assistant réglementaire"
          placeholder="Quelle est la durée réglementaire du stage PFE ?"
          value={question}
          onChangeText={setQuestion}
          multiline
          maxLength={MAX_QUESTION_CARACTERES}
          editable={!envoi}
        />
        <Text style={[styles.compteur, { color: colors.secondary }]}>
          {question.length} / {MAX_QUESTION_CARACTERES}
        </Text>
        {!!erreur && <Notice erreur>{erreur}</Notice>}
        <Action icon="arrow-right" disabled={envoi} onPress={() => void poserQuestion()}>
          {envoi ? 'Recherche en cours…' : 'Poser ma question'}
        </Action>
      </Panel>

      {resultat && (
        <Panel>
          <PanelHeading icon="clipboard">Réponse</PanelHeading>
          <Text style={[styles.avertissement, { color: colors.secondary, backgroundColor: colors.subtle }]}>{resultat.avertissement}</Text>
          <Text style={[styles.description, { color: colors.text }]}>{resultat.reponse}</Text>
          {resultat.sources.length > 0 && (
            <View style={[styles.sourcesBloc, { borderColor: colors.border }]}>
              <Text style={[styles.sourcesTitre, { color: colors.text }]} accessibilityRole="header">
                Sources ({resultat.sources.length})
              </Text>
              {resultat.sources.map((src) => (
                <View key={src.fragment_id} style={[styles.source, { backgroundColor: colors.subtle }]}>
                  <View style={styles.sourceEntete}>
                    <Icon name="document" color={colors.accent} size={16} />
                    <Text style={[styles.sourceTitre, { color: colors.text }]}>{src.document_titre}</Text>
                  </View>
                  <Text style={[styles.description, { color: colors.secondary }]}>{src.extrait}</Text>
                </View>
              ))}
            </View>
          )}
        </Panel>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  description: { fontSize: 14, lineHeight: 21 },
  compteur: { alignSelf: 'flex-end', fontSize: 12, fontVariant: ['tabular-nums'] },
  avertissement: { fontSize: 13, lineHeight: 19, padding: 9, borderRadius: 8, overflow: 'hidden' },
  sourcesBloc: { gap: 9, borderTopWidth: 1, paddingTop: 10 },
  sourcesTitre: { fontWeight: '800', fontSize: 16 },
  source: { gap: 5, borderRadius: 9, padding: 10 },
  sourceEntete: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  sourceTitre: { flex: 1, fontWeight: '700', fontSize: 14 },
});
