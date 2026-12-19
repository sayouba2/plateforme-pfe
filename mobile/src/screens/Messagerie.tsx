import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErreurApi, interrogerAssistant, type SourceAssistant } from '../api';
import { Icon } from '../icons';
import { bientot } from '../indisponible';
import { useNav } from '../nav';
import { useSession } from '../session-context';
import { C, FONTS, MARGE, OMBRE } from '../theme';
import { BarreOnglets, Defile, Header, Message, Page, T, Vide } from '../ui';

const MAX_QUESTION_CARACTERES = 500;

// ---------------------------------------------------------------- Messages

export function MessagesEcran() {
  const nav = useNav();
  const [filtre, setFiltre] = useState('');
  const champRef = useRef<TextInput>(null);

  const terme = filtre.trim().toLocaleLowerCase('fr');
  const afficherAssistant =
    !terme ||
    'assistant réglementaire'.includes(terme) ||
    'règlement des stages'.includes(terme);

  return (
    <Page>
      <View style={styles.enteteMessages}>
        <T s={20} w="sb" c={C.ink} accessibilityRole="header">Messages</T>
        <View style={styles.actionsMessages}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Rechercher un message"
            hitSlop={8}
            onPress={() => champRef.current?.focus()}
            style={styles.boutonEntete}
          >
            <Icon name="search" color={C.ink} size={22} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Nouveau message"
            hitSlop={8}
            onPress={() => bientot('Nouveau message')}
            style={styles.boutonEntete}
          >
            <Icon name="compose" color={C.primary} size={22} />
          </Pressable>
        </View>
      </View>

      <Defile style={{ paddingTop: 4 }}>
        <View style={styles.champRecherche}>
          <Icon name="search" color={C.gray} size={18} />
          <TextInput
            ref={champRef}
            value={filtre}
            onChangeText={setFiltre}
            placeholder="Rechercher une conversation ou un message"
            placeholderTextColor={C.grayMid}
            selectionColor={C.primary}
            accessibilityLabel="Rechercher une conversation ou un message"
            style={styles.saisieRecherche}
          />
          {filtre ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Effacer" hitSlop={8} onPress={() => setFiltre('')}>
              <Icon name="close" color={C.gray} size={16} />
            </Pressable>
          ) : null}
        </View>

        {afficherAssistant ? (
          <View style={styles.blocMessages}>
            <T s={13} w="sb" c={C.ink} style={{ marginBottom: 8 }}>Assistant</T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ouvrir l'assistant réglementaire"
              onPress={() => nav.push('assistant')}
              style={({ pressed }) => [styles.ligneConversation, pressed && { opacity: 0.75 }]}
            >
              <View style={styles.avatarAssistant}>
                <Icon name="message" color="#FFFFFF" size={22} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T s={14} w="sb" c={C.ink}>Assistant réglementaire</T>
                <T s={12} c={C.gray} numberOfLines={1}>
                  Posez vos questions sur le règlement des stages
                </T>
              </View>
              <Icon name="chevron-right" color={C.grayMid} size={18} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.blocMessages}>
          <T s={13} w="sb" c={C.ink} style={{ marginBottom: 4 }}>Entreprises & messages</T>
          <Vide
            titre="Aucune conversation pour le moment"
            texte="La messagerie avec les entreprises sera disponible prochainement."
          />
        </View>
      </Defile>

      <BarreOnglets actif="messages" />
    </Page>
  );
}

// ---------------------------------------------------------------- Assistant réglementaire

type Bulle = {
  id: string;
  auteur: 'user' | 'assistant';
  texte: string;
  avertissement?: string;
  sources?: SourceAssistant[];
};

const ACCUEIL_ASSISTANT: Bulle = {
  id: 'accueil',
  auteur: 'assistant',
  texte: 'Bonjour ! Posez-moi une question sur le règlement des stages et des PFE de la FST Marrakech.',
};

export function AssistantEcran() {
  const { access, gererExpiration } = useSession();
  const { bottom } = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);

  const [messages, setMessages] = useState<Bulle[]>([ACCUEIL_ASSISTANT]);
  const [question, setQuestion] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  async function poserQuestion() {
    if (!access || envoi) return;
    const propre = question.trim();
    if (propre.length < 3) {
      setErreur('Saisissez une question d’au moins 3 caractères.');
      return;
    }
    if (propre.length > MAX_QUESTION_CARACTERES) {
      setErreur(`La question ne doit pas dépasser ${MAX_QUESTION_CARACTERES} caractères.`);
      return;
    }
    setErreur('');
    setQuestion('');
    const idQuestion = `u-${Date.now()}`;
    setMessages((prev) => [...prev, { id: idQuestion, auteur: 'user', texte: propre }]);
    setEnvoi(true);

    try {
      const rep = await interrogerAssistant(access, propre);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          auteur: 'assistant',
          texte: rep.reponse,
          ...(rep.avertissement ? { avertissement: rep.avertissement } : {}),
          ...(rep.sources.length > 0 ? { sources: rep.sources } : {}),
        },
      ]);
    } catch (cause) {
      if (cause instanceof ErreurApi) {
        if (cause.statut === 401) {
          gererExpiration();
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
    <Page>
      <Header titre="Assistant réglementaire" fond={C.card} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          contentContainerStyle={styles.filChat}
        >
          {messages.map((m) => {
            const estUser = m.auteur === 'user';
            return (
              <View key={m.id} style={[styles.bulleWrap, estUser ? styles.bulleDroite : styles.bulleGauche]}>
                <View style={[styles.bulle, estUser ? styles.bulleUser : styles.bulleBot]}>
                  {m.avertissement ? (
                    <View style={styles.avertissement}>
                      <T s={11} c={C.gray}>{m.avertissement}</T>
                    </View>
                  ) : null}
                  <T s={13} c={estUser ? '#FFFFFF' : C.ink} style={{ lineHeight: 20 }}>
                    {m.texte}
                  </T>
                  {m.sources && m.sources.length > 0 ? (
                    <View style={styles.blocSources}>
                      <T s={11} w="sb" c={C.ink}>Sources ({m.sources.length})</T>
                      {m.sources.map((src) => (
                        <View key={src.fragment_id} style={styles.source}>
                          <View style={styles.sourceTitreLigne}>
                            <Icon name="document" color={C.primary} size={14} />
                            <T s={11} w="sb" c={C.ink} style={{ flex: 1 }}>{src.document_titre}</T>
                          </View>
                          <T s={11} c={C.gray}>{src.extrait}</T>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })}

          {envoi ? (
            <View style={[styles.bulleWrap, styles.bulleGauche]}>
              <View style={[styles.bulle, styles.bulleBot, styles.bulleChargement]}>
                <ActivityIndicator color={C.primary} size="small" />
                <T s={12} c={C.gray}>Recherche en cours…</T>
              </View>
            </View>
          ) : null}

          {erreur ? <Message texte={erreur} erreur /> : null}
        </ScrollView>

        <View style={[styles.barreSaisie, { paddingBottom: Math.max(bottom, 12) }]}>
          <View style={styles.ligneSaisie}>
            <TextInput
              value={question}
              onChangeText={setQuestion}
              placeholder="Posez votre question…"
              placeholderTextColor={C.grayMid}
              selectionColor={C.primary}
              multiline
              maxLength={MAX_QUESTION_CARACTERES}
              editable={!envoi}
              accessibilityLabel="Question à l'assistant réglementaire"
              style={styles.champChat}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Envoyer la question"
              disabled={envoi}
              onPress={() => void poserQuestion()}
              style={({ pressed }) => [
                styles.boutonEnvoyer,
                envoi && { backgroundColor: C.disabled },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Icon name="send" color="#FFFFFF" size={18} />
            </Pressable>
          </View>
          <T s={10} c={C.gray} style={{ textAlign: 'right', marginTop: 4 }}>
            {question.length} / {MAX_QUESTION_CARACTERES}
          </T>
        </View>
      </KeyboardAvoidingView>
    </Page>
  );
}

const styles = StyleSheet.create({
  enteteMessages: {
    height: 56,
    paddingHorizontal: MARGE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actionsMessages: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  boutonEntete: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  champRecherche: {
    height: 48,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 10,
    backgroundColor: C.card,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  saisieRecherche: { flex: 1, height: 46, fontFamily: FONTS.r, fontSize: 13, color: C.ink },
  blocMessages: { marginTop: 22 },
  ligneConversation: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  avatarAssistant: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filChat: { padding: MARGE, gap: 12, flexGrow: 1 },
  bulleWrap: { flexDirection: 'row' },
  bulleDroite: { justifyContent: 'flex-end' },
  bulleGauche: { justifyContent: 'flex-start' },
  bulle: { maxWidth: '86%', borderRadius: 14, padding: 13, gap: 8 },
  bulleUser: { backgroundColor: C.primary, borderBottomRightRadius: 4 },
  bulleBot: { backgroundColor: C.card, borderBottomLeftRadius: 4, ...OMBRE },
  bulleChargement: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avertissement: { backgroundColor: C.field, borderRadius: 8, padding: 8 },
  blocSources: { borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8, gap: 6 },
  source: { backgroundColor: C.field, borderRadius: 8, padding: 8, gap: 3 },
  sourceTitreLigne: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  barreSaisie: {
    backgroundColor: C.card,
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingHorizontal: MARGE,
    paddingTop: 10,
  },
  ligneSaisie: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  champChat: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 22,
    backgroundColor: C.bg,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontFamily: FONTS.r,
    fontSize: 13,
    color: C.ink,
  },
  boutonEnvoyer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
