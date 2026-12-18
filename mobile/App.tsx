import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { ErreurApi, ErreurConfiguration, type Profil } from './src/api';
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

type Ecran = 'verification' | 'connexion' | 'profil' | 'blocage';

function Bouton({ titre, agir, desactive = false, secondaire = false }: {
  titre: string;
  agir: () => void;
  desactive?: boolean;
  secondaire?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: desactive }}
      disabled={desactive}
      onPress={agir}
      style={({ pressed }) => [
        styles.bouton,
        secondaire && styles.boutonSecondaire,
        (pressed || desactive) && styles.boutonAttenue,
      ]}
    >
      <Text style={[styles.texteBouton, secondaire && styles.texteBoutonSecondaire]}>{titre}</Text>
    </Pressable>
  );
}

export default function App() {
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
    <SafeAreaProvider>
      <SafeAreaView style={styles.page}>
        <StatusBar style="dark" />
        <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.contenu} keyboardShouldPersistTaps="handled">
            <View style={styles.entete}>
              <Text style={styles.monogramme} accessible={false}>P</Text>
              <Text style={styles.marque}>Plateforme PFE</Text>
            </View>

            {ecran === 'verification' ? (
              <View style={styles.carte}>
                <ActivityIndicator color="#176653" />
                <Text style={styles.description} accessibilityLiveRegion="polite">Vérification de la session…</Text>
              </View>
            ) : (
              <>
                <Text style={styles.titre} accessibilityRole="header">
                  {ecran === 'profil' ? 'Espace étudiant' : 'Connexion'}
                </Text>
                <View style={styles.carte}>
                  {ecran === 'connexion' && (
                    <>
                      <Text style={styles.label}>Adresse e-mail</Text>
                      <TextInput
                        style={styles.champ}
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
                      <Text style={styles.label}>Mot de passe</Text>
                      <TextInput
                        ref={champMotDePasse}
                        style={styles.champ}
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
                    </>
                  )}

                  {profil && accessActif && ecran === 'profil' && (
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
                  )}

                  {ecran !== 'profil' && !!erreur && (
                    <Text style={styles.erreur} accessibilityRole="alert" accessibilityLiveRegion="polite">{erreur}</Text>
                  )}

                  {ecran === 'connexion' && (
                    <Bouton titre={occupe ? 'Connexion…' : 'Se connecter'} desactive={occupe} agir={() => void connecter()} />
                  )}
                  {ecran === 'blocage' && (
                    <Bouton titre="Réessayer" agir={() => void reprendre()} />
                  )}
                </View>
              </>
            )}

            <Text style={styles.pied}>FST Marrakech · Stages et PFE</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f7f8f4' },
  contenu: { padding: 24, maxWidth: 480, width: '100%', alignSelf: 'center' },
  entete: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 40 },
  monogramme: {
    backgroundColor: '#176653', color: '#fff', fontSize: 24, fontWeight: '700',
    textAlign: 'center', lineHeight: 40, width: 40, height: 40, borderRadius: 12, overflow: 'hidden',
  },
  marque: { fontSize: 18, fontWeight: '700', color: '#172d32' },
  titre: { fontSize: 32, fontWeight: '700', color: '#172d32', marginBottom: 20 },
  carte: { borderWidth: 1, borderColor: '#d5dfd6', backgroundColor: '#fff', borderRadius: 16, padding: 20, gap: 12 },
  label: { color: '#172d32', fontSize: 15, fontWeight: '600' },
  champ: {
    minHeight: 50, borderWidth: 1, borderColor: '#91a19a', borderRadius: 8, paddingHorizontal: 12,
    paddingVertical: 10, color: '#172d32', fontSize: 16, marginBottom: 4,
  },
  description: { color: '#435650', fontSize: 16, lineHeight: 24 },
  erreur: { color: '#842721', backgroundColor: '#fbebe9', fontSize: 15, lineHeight: 22, padding: 12, borderRadius: 6 },
  bouton: {
    minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, justifyContent: 'center',
    backgroundColor: '#176653', borderRadius: 8, alignItems: 'center', marginTop: 4,
  },
  boutonSecondaire: { backgroundColor: '#eef3ef' },
  boutonAttenue: { opacity: 0.65 },
  texteBouton: { color: '#fff', fontSize: 16, fontWeight: '700' },
  texteBoutonSecondaire: { color: '#172d32' },
  pied: { color: '#52665e', fontSize: 12, marginTop: 32 },
});
