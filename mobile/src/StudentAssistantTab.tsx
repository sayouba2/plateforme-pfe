import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ErreurApi, interrogerAssistant, type ReponseAssistant } from './api';

const MAX_QUESTION_CARACTERES = 500;

interface StudentAssistantTabProps {
  readonly access: string;
  readonly onSessionExpiree: () => void;
}

export function StudentAssistantTab({ access, onSessionExpiree }: StudentAssistantTabProps) {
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
      <Text style={styles.sectionTitre}>Assistant réglementaire (F04)</Text>
      <Text style={styles.description}>
        Posez vos questions sur les règles de stage de la FST. Seuls les documents autorisés aux
        étudiants sont consultés (500 caractères max).
      </Text>

      <TextInput
        style={styles.champ}
        accessibilityLabel="Question à l'assistant réglementaire"
        placeholder="Ex. Quelle est la durée réglementaire du stage PFE ?"
        value={question}
        onChangeText={setQuestion}
        multiline
        maxLength={MAX_QUESTION_CARACTERES}
        editable={!envoi}
      />
      <Pressable
        style={[styles.bouton, envoi && styles.desactive]}
        disabled={envoi}
        onPress={() => void poserQuestion()}
      >
        <Text style={styles.texteBouton}>
          {envoi ? 'Recherche en cours…' : 'Poser ma question'}
        </Text>
      </Pressable>

      {!!erreur && (
        <Text style={styles.erreur} accessibilityRole="alert">
          {erreur}
        </Text>
      )}

      {resultat && (
        <View style={styles.carte}>
          <Text style={styles.avertissement}>{resultat.avertissement}</Text>
          <Text style={styles.reponse}>{resultat.reponse}</Text>
          {resultat.sources.length > 0 && (
            <View style={styles.sourcesBloc}>
              <Text style={styles.sourcesTitre}>Sources ({resultat.sources.length})</Text>
              {resultat.sources.map((src) => (
                <Text key={src.fragment_id} style={styles.sourceItem}>
                  • {src.document_titre} : {src.extrait}
                </Text>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  sectionTitre: { color: '#176653', fontSize: 16, fontWeight: '700' },
  description: { color: '#435650', fontSize: 14, lineHeight: 20 },
  champ: {
    minHeight: 84, borderWidth: 1, borderColor: '#91a19a', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 8, color: '#172d32', fontSize: 15,
    textAlignVertical: 'top',
  },
  bouton: {
    minHeight: 44, backgroundColor: '#176653', borderRadius: 8,
    justifyContent: 'center', alignItems: 'center',
  },
  desactive: { opacity: 0.6 },
  texteBouton: { color: '#fff', fontWeight: '700', fontSize: 15 },
  erreur: { color: '#842721', backgroundColor: '#fbebe9', fontSize: 14, padding: 10, borderRadius: 6 },
  carte: {
    borderWidth: 1, borderColor: '#dce2dc', borderRadius: 10, padding: 14,
    gap: 8, backgroundColor: '#fbfcfa',
  },
  avertissement: {
    color: '#172d32', backgroundColor: '#eef3ef', fontSize: 12, padding: 8, borderRadius: 6,
  },
  reponse: { color: '#172d32', fontSize: 14, lineHeight: 21 },
  sourcesBloc: { gap: 4, borderTopWidth: 1, borderTopColor: '#e5eae6', paddingTop: 8 },
  sourcesTitre: { color: '#176653', fontWeight: '700', fontSize: 13 },
  sourceItem: { color: '#435650', fontSize: 13, lineHeight: 19 },
});
