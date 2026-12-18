import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  type TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { ErreurApi, ErreurConfiguration, type Profil } from './src/api';
import { Icon } from './src/icons';
import {
  changerMotDePasseSession,
  fermerSession,
  messageConnexion,
  modifierProfilSession,
  ouvrirSession,
  restaurerSession,
  verifierSession,
} from './src/session';
import { StudentWorkspace } from './src/StudentWorkspace';
import { AppHeader, ThemeProvider, useTheme } from './src/theme';
import { Action, Field, Notice, Panel } from './src/ui';

type Ecran = 'verification' | 'connexion' | 'profil' | 'blocage';

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Application />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function Application() {
  const { colors, mode } = useTheme();
  const [ecran, setEcran] = useState<Ecran>('verification');
  const [profil, setProfil] = useState<Profil | null>(null);
  const [accessActif, setAccessActif] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [prenomEdition, setPrenomEdition] = useState('');
  const [nomEdition, setNomEdition] = useState('');
  const [mdpActuel, setMdpActuel] = useState('');
  const [mdpNouveau, setMdpNouveau] = useState('');
  const [mdpConfirmation, setMdpConfirmation] = useState('');
  const [succes, setSucces] = useState('');
  const [erreur, setErreur] = useState('');
  const [occupe, setOccupe] = useState(false);
  const access = useRef<string | null>(null);
  const verrou = useRef(false);
  const champMotDePasse = useRef<TextInput>(null);

  const synchroniserProfil = useCallback((p: Profil | null, jeton: string | null) => {
    access.current = jeton;
    setAccessActif(jeton);
    setProfil(p);
    setPrenomEdition(p?.first_name ?? '');
    setNomEdition(p?.last_name ?? '');
  }, []);

  const reprendre = useCallback(async () => {
    if (verrou.current) return;
    verrou.current = true;

    try {
      const enSession = access.current !== null;
      const session = access.current
        ? await verifierSession(access.current)
        : await restaurerSession();
      synchroniserProfil(session?.profil ?? null, session?.access ?? null);
      setErreur(enSession && !session ? 'Votre session a expiré. Veuillez vous reconnecter.' : '');
      setEcran(session ? 'profil' : 'connexion');
    } catch (cause) {
      synchroniserProfil(null, null);
      setErreur(cause instanceof ErreurConfiguration
        ? cause.message
        : 'Votre session n’a pas pu être vérifiée. Réessayez dans un instant.');
      setEcran('blocage');
    } finally {
      verrou.current = false;
    }
  }, [synchroniserProfil]);

  useEffect(() => {
    void reprendre();
    const abonnement = AppState.addEventListener('change', (etat) => {
      if (etat === 'active' && access.current) void reprendre();
    });
    return () => abonnement.remove();
  }, [reprendre]);

  async function connecter() {
    if (verrou.current) return;
    const adresse = email.trim();
    if (!adresse || !motDePasse) {
      setErreur('Saisissez votre adresse e-mail et votre mot de passe.');
      return;
    }

    verrou.current = true;
    setOccupe(true);
    setErreur('');
    setMotDePasse('');
    try {
      const session = await ouvrirSession(adresse, motDePasse);
      synchroniserProfil(session.profil, session.access);
      setEmail('');
      setSucces('');
      setEcran('profil');
    } catch (cause) {
      setErreur(messageConnexion(cause));
    } finally {
      setOccupe(false);
      verrou.current = false;
    }
  }

  async function enregistrerProfil() {
    if (verrou.current || !access.current) return;
    const p = prenomEdition.trim();
    const n = nomEdition.trim();
    if (!p || !n) {
      setErreur('Le prénom et le nom sont obligatoires.');
      return;
    }
    verrou.current = true;
    setOccupe(true);
    setErreur('');
    setSucces('');
    try {
      const misAJour = await modifierProfilSession(access.current, p, n);
      synchroniserProfil(misAJour, access.current);
      setSucces('Votre profil étudiant a été mis à jour.');
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        synchroniserProfil(null, null);
        setEcran('connexion');
        setErreur('Votre session a expiré. Veuillez vous reconnecter.');
      } else {
        setErreur('Impossible de mettre à jour votre profil. Vérifiez votre saisie.');
      }
    } finally {
      setOccupe(false);
      verrou.current = false;
    }
  }

  async function modifierMotDePasse() {
    if (verrou.current || !access.current) return;
    if (!mdpActuel || mdpNouveau.length < 12) {
      setErreur('Saisissez le mot de passe actuel et un nouveau mot de passe d’au moins 12 caractères.');
      return;
    }
    if (mdpNouveau !== mdpConfirmation) {
      setErreur('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }
    verrou.current = true;
    setOccupe(true);
    setErreur('');
    setSucces('');
    const actuel = mdpActuel;
    const nouveau = mdpNouveau;
    setMdpActuel('');
    setMdpNouveau('');
    setMdpConfirmation('');
    try {
      const nouvelAccess = await changerMotDePasseSession(access.current, actuel, nouveau);
      synchroniserProfil(profil, nouvelAccess);
      setSucces('Mot de passe mis à jour. Vos autres sessions ont été révoquées.');
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 422) {
        setErreur('Mot de passe actuel incorrect ou nouveau mot de passe trop faible.');
      } else if (cause instanceof ErreurApi && cause.statut === 401) {
        synchroniserProfil(null, null);
        setEcran('connexion');
        setErreur('Votre session a expiré. Veuillez vous reconnecter.');
      } else {
        setErreur('La mise à jour du mot de passe a échoué.');
      }
    } finally {
      setOccupe(false);
      verrou.current = false;
    }
  }

  const gererSessionExpiree = useCallback(() => {
    synchroniserProfil(null, null);
    setEcran('connexion');
    setErreur('Votre session a expiré. Veuillez vous reconnecter.');
  }, [synchroniserProfil]);

  async function deconnecter() {
    if (verrou.current) return;
    verrou.current = true;
    setOccupe(true);
    setErreur('');
    setSucces('');
    try {
      await fermerSession();
      synchroniserProfil(null, null);
      setEcran('connexion');
    } catch {
      setErreur('La déconnexion n’a pas été confirmée. Réessayez.');
    } finally {
      setOccupe(false);
      verrou.current = false;
    }
  }

  return (
    <SafeAreaView style={[styles.page, { backgroundColor: colors.surface }]}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <KeyboardAvoidingView
        style={[styles.page, { backgroundColor: colors.background }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <AppHeader />
        {profil && accessActif && ecran === 'profil' ? (
          <StudentWorkspace
            access={accessActif}
            profil={profil}
            occupe={occupe}
            prenomEdition={prenomEdition}
            nomEdition={nomEdition}
            mdpActuel={mdpActuel}
            mdpNouveau={mdpNouveau}
            mdpConfirmation={mdpConfirmation}
            succes={succes}
            erreur={erreur}
            onPrenomChange={setPrenomEdition}
            onNomChange={setNomEdition}
            onMdpActuelChange={setMdpActuel}
            onMdpNouveauChange={setMdpNouveau}
            onMdpConfirmationChange={setMdpConfirmation}
            onEnregistrerProfil={() => void enregistrerProfil()}
            onModifierMotDePasse={() => void modifierMotDePasse()}
            onDeconnecter={() => void deconnecter()}
            onSessionExpiree={gererSessionExpiree}
          />
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.defilement}>
            <View style={styles.contenu}>
              {ecran === 'verification' ? (
                <Panel>
                  <ActivityIndicator color={colors.accent} />
                  <Text style={[styles.description, styles.centre, { color: colors.secondary }]} accessibilityLiveRegion="polite">
                    Vérification de la session…
                  </Text>
                </Panel>
              ) : (
                <>
                  {ecran === 'connexion' && (
                    <View style={[styles.illustration, { backgroundColor: colors.accentSurface }]} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      <View style={[styles.halo, { borderColor: colors.border }]} />
                      <View style={[styles.ficheArriere, { backgroundColor: colors.subtle, borderColor: colors.border }]} />
                      <View style={[styles.fiche, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <View style={[styles.puce, { backgroundColor: colors.accentSurface }]}>
                          <Icon name="briefcase" color={colors.accent} size={19} />
                        </View>
                        <View style={[styles.trait, { backgroundColor: colors.border }]} />
                        <View style={[styles.traitCourt, { backgroundColor: colors.border }]} />
                        <View style={[styles.validation, { backgroundColor: colors.accent }]}>
                          <Icon name="check" color={colors.onAccent} size={16} />
                        </View>
                      </View>
                    </View>
                  )}
                  <View style={styles.introduction}>
                    <Text style={[styles.surtitre, { color: colors.accent }]}>Espace étudiant</Text>
                    <Text style={[styles.titre, { color: colors.text }]} accessibilityRole="header">
                      {ecran === 'connexion' ? 'Connexion' : 'Connexion indisponible'}
                    </Text>
                    {ecran === 'connexion' && (
                      <Text style={[styles.description, { color: colors.secondary }]}>
                        Accédez aux offres de stage et suivez vos candidatures.
                      </Text>
                    )}
                  </View>
                  <Panel>
                    {ecran === 'connexion' && (
                      <>
                        <View style={styles.groupeChamp}>
                          <Text style={[styles.label, { color: colors.text }]}>Adresse e-mail</Text>
                          <Field
                            icon="mail"
                            accessibilityLabel="Adresse e-mail"
                            value={email}
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoComplete="username"
                            keyboardType="email-address"
                            maxLength={254}
                            editable={!occupe}
                            onChangeText={setEmail}
                            returnKeyType="next"
                            onSubmitEditing={() => champMotDePasse.current?.focus()}
                          />
                        </View>
                        <View style={styles.groupeChamp}>
                          <Text style={[styles.label, { color: colors.text }]}>Mot de passe</Text>
                          <Field
                            icon="lock"
                            ref={champMotDePasse}
                            accessibilityLabel="Mot de passe"
                            value={motDePasse}
                            autoCapitalize="none"
                            autoComplete="current-password"
                            secureTextEntry
                            maxLength={128}
                            editable={!occupe}
                            onChangeText={setMotDePasse}
                            returnKeyType="go"
                            onSubmitEditing={() => void connecter()}
                          />
                        </View>
                      </>
                    )}

                    {!!erreur && <Notice erreur>{erreur}</Notice>}
                    {ecran === 'connexion' && (
                      <Action icon="arrow-right" disabled={occupe} onPress={() => void connecter()}>
                        {occupe ? 'Connexion…' : 'Se connecter'}
                      </Action>
                    )}
                    {ecran === 'blocage' && <Action onPress={() => void reprendre()}>Réessayer</Action>}
                  </Panel>
                  <Text style={[styles.pied, { color: colors.secondary }]}>FST Marrakech · Stages et PFE</Text>
                </>
              )}
            </View>
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  defilement: { flexGrow: 1, justifyContent: 'center', padding: 20, paddingVertical: 32 },
  contenu: { maxWidth: 420, width: '100%', alignSelf: 'center', gap: 17 },
  illustration: { height: 132, borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  halo: { position: 'absolute', width: 185, height: 185, borderRadius: 100, borderWidth: 1, top: -28, right: -23 },
  ficheArriere: { width: 66, height: 78, position: 'absolute', borderRadius: 11, borderWidth: 1, transform: [{ translateX: 23 }, { rotate: '13deg' }] },
  fiche: { width: 70, height: 87, borderRadius: 11, borderWidth: 1, gap: 7, padding: 9, transform: [{ translateX: -9 }, { rotate: '-7deg' }] },
  puce: { width: 29, height: 29, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  trait: { height: 4, borderRadius: 3, width: '100%' },
  traitCourt: { height: 4, borderRadius: 3, width: '67%' },
  validation: { position: 'absolute', right: -11, bottom: 7, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  introduction: { gap: 7 },
  surtitre: { fontSize: 13, fontWeight: '700' },
  titre: { fontSize: 38, fontWeight: '800' },
  description: { fontSize: 16, lineHeight: 24 },
  centre: { textAlign: 'center' },
  groupeChamp: { gap: 6 },
  label: { fontSize: 14, fontWeight: '700' },
  pied: { fontSize: 13, textAlign: 'center' },
});
