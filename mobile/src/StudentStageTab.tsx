import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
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

const MAX_RAPPORT_OCTETS = 5 * 1024 * 1024;

const LIBELLES_STAGE: Record<string, string> = {
  en_cours: 'En cours',
  termine: 'Terminé (en attente d’évaluation)',
  evalue: 'Évalué',
};

interface StudentStageTabProps {
  readonly access: string;
  readonly onSessionExpiree: () => void;
}

export function StudentStageTab({ access, onSessionExpiree }: StudentStageTabProps) {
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
        setErreur('Le rapport dépasse la limite maximale de 5 Mo (règle R7).');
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
        setErreur('Le fichier doit être un PDF valide de 5 Mo maximum (règle R7).');
      } else if (cause instanceof ErreurApi && cause.code === 'INVALID_STATE') {
        setErreur('Le dépôt n’est autorisé que lorsque le stage est en cours.');
      } else {
        setErreur('Le dépôt du rapport a échoué.');
      }
    } finally {
      setEnvoi(false);
    }
  }

  if (chargement) {
    return <ActivityIndicator color="#176653" />;
  }

  if (stages.length === 0 || !stageActif) {
    return (
      <Text style={styles.description}>
        Aucun stage actif n’est encore associé à votre compte. Votre stage apparaîtra ici dès la
        validation administrative de votre convention.
      </Text>
    );
  }

  return (
    <View style={styles.section}>
      {!!succes && <Text style={styles.succes}>{succes}</Text>}
      {!!erreur && (
        <Text style={styles.erreur} accessibilityRole="alert">
          {erreur}
        </Text>
      )}

      <View style={styles.carte}>
        <Text style={styles.titre}>{stageActif.offer_title}</Text>
        <Text style={styles.sousTitre}>
          {stageActif.company_name} · {stageActif.offer_location}
        </Text>
        <Text style={styles.badge}>
          Statut : {LIBELLES_STAGE[stageActif.statut] ?? stageActif.statut}
        </Text>
        <Text style={styles.description}>
          Encadrant académique : {stageActif.encadrant_nom ?? 'En attente d’affectation'}
        </Text>
      </View>

      {stageActif.statut === 'en_cours' && (
        <View style={styles.carte}>
          <Text style={styles.sectionTitre}>Déposer un rapport (F13, PDF ≤ 5 Mo)</Text>
          <View style={styles.ligneType}>
            {(['avancement', 'final'] as const).map((t) => (
              <Pressable
                key={t}
                style={[styles.pilule, typeRapport === t && styles.piluleActive]}
                onPress={() => setTypeRapport(t)}
              >
                <Text style={[styles.piluleTexte, typeRapport === t && styles.piluleTexteActif]}>
                  {t === 'avancement' ? 'Avancement' : 'Rapport final'}
                </Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.champ}
            accessibilityLabel="Titre du rapport"
            placeholder="Titre du rapport (facultatif)"
            value={titreRapport}
            onChangeText={setTitreRapport}
            maxLength={150}
            editable={!envoi}
          />
          <Pressable style={styles.boutonSecondaire} onPress={() => void choisirPdf()}>
            <Text style={styles.texteSecondaire}>
              {fichierChoisi ? `PDF : ${fichierChoisi.name}` : 'Choisir le rapport PDF'}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.bouton, envoi && styles.desactive]}
            disabled={envoi}
            onPress={() => void envoyerRapport()}
          >
            <Text style={styles.texteBouton}>
              {envoi ? 'Envoi…' : 'Déposer le rapport'}
            </Text>
          </Pressable>
        </View>
      )}

      <View style={styles.carte}>
        <Text style={styles.sectionTitre}>Mes rapports déposés ({rapports.length})</Text>
        {rapports.length === 0 ? (
          <Text style={styles.description}>Aucun rapport déposé pour le moment.</Text>
        ) : (
          rapports.map((rap) => (
            <View key={rap.id} style={styles.sousCarte}>
              <Text style={styles.badge}>
                {rap.type_rapport === 'final' ? 'Rapport final' : 'Avancement'}
                {rap.titre ? ` · ${rap.titre}` : ''}
              </Text>
              <Text style={styles.description}>{rap.fichier_nom_original}</Text>
              {rap.commentaires.map((com) => (
                <Text key={com.id} style={styles.commentaire}>
                  {com.auteur_nom} : {com.contenu}
                </Text>
              ))}
            </View>
          ))
        )}
      </View>

      <View style={styles.carte}>
        <Text style={styles.sectionTitre}>Mon évaluation finale (F14)</Text>
        {evaluation ? (
          <>
            <Text style={styles.badge}>Note académique : {evaluation.note_academique} / 20</Text>
            {!!evaluation.appreciation_academique && (
              <Text style={styles.description}>{evaluation.appreciation_academique}</Text>
            )}
            <Text style={styles.badge}>Note entreprise : {evaluation.note_entreprise} / 20</Text>
            {!!evaluation.appreciation_entreprise && (
              <Text style={styles.description}>{evaluation.appreciation_entreprise}</Text>
            )}
          </>
        ) : (
          <Text style={styles.description}>{messageEvaluation}</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  carte: {
    borderWidth: 1, borderColor: '#dce2dc', borderRadius: 10, padding: 14,
    gap: 8, backgroundColor: '#fbfcfa',
  },
  sousCarte: {
    borderTopWidth: 1, borderTopColor: '#e5eae6', paddingTop: 8, gap: 4,
  },
  titre: { fontSize: 17, fontWeight: '700', color: '#172d32' },
  sousTitre: { fontSize: 14, fontWeight: '600', color: '#176653' },
  sectionTitre: { fontSize: 15, fontWeight: '700', color: '#176653' },
  badge: { fontSize: 14, fontWeight: '700', color: '#172d32' },
  description: { color: '#435650', fontSize: 14, lineHeight: 20 },
  commentaire: { color: '#172d32', fontSize: 13, backgroundColor: '#eef3ef', padding: 8, borderRadius: 6 },
  ligneType: { flexDirection: 'row', gap: 8 },
  pilule: {
    flex: 1, minHeight: 38, borderRadius: 8, backgroundColor: '#eef3ef',
    justifyContent: 'center', alignItems: 'center',
  },
  piluleActive: { backgroundColor: '#176653' },
  piluleTexte: { color: '#172d32', fontWeight: '600', fontSize: 13 },
  piluleTexteActif: { color: '#fff' },
  champ: {
    minHeight: 44, borderWidth: 1, borderColor: '#91a19a', borderRadius: 8,
    paddingHorizontal: 12, color: '#172d32', fontSize: 15,
  },
  bouton: {
    minHeight: 44, backgroundColor: '#176653', borderRadius: 8,
    justifyContent: 'center', alignItems: 'center',
  },
  boutonSecondaire: {
    minHeight: 44, backgroundColor: '#eef3ef', borderRadius: 8,
    justifyContent: 'center', alignItems: 'center',
  },
  desactive: { opacity: 0.6 },
  texteBouton: { color: '#fff', fontWeight: '700', fontSize: 15 },
  texteSecondaire: { color: '#172d32', fontWeight: '700', fontSize: 14 },
  succes: { color: '#0f5132', backgroundColor: '#d1e7dd', fontSize: 14, padding: 10, borderRadius: 6 },
  erreur: { color: '#842721', backgroundColor: '#fbebe9', fontSize: 14, padding: 10, borderRadius: 6 },
});
