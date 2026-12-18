import { useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import confirmationPhone from '../../assets/illustrations/confirmation-phone.png';
import { ErreurApi, ErreurConfiguration, inscrireEtudiant } from '../api';
import { BrandIcon, Icon, type Marque } from '../icons';
import { bientot, MESSAGE_INDISPONIBLE } from '../indisponible';
import { useNav, type EcranProps } from '../nav';
import {
  envoyerCode,
  ErreurIndisponible,
  reinitialiserMotDePasse,
  verifierCode,
} from '../reinitialisation';
import { useSession } from '../session-context';
import { C, MARGE, MARQUE, OMBRE } from '../theme';
import { Button, Defile, Header, Input, Lien, Message, Page, Pied, T } from '../ui';

function BlocSocial() {
  const reseaux: { nom: Marque; label: string }[] = [
    { nom: 'apple', label: 'Continuer avec Apple' },
    { nom: 'google', label: 'Continuer avec Google' },
    { nom: 'facebook', label: 'Continuer avec Facebook' },
  ];
  return (
    <View style={styles.blocSocial}>
      <View style={styles.separateur}>
        <View style={styles.trait} />
        <T s={12} c={C.gray}>Ou continuer avec</T>
        <View style={styles.trait} />
      </View>
      <View style={styles.ligneSocial}>
        {reseaux.map((r) => (
          <Pressable
            key={r.nom}
            accessibilityRole="button"
            accessibilityLabel={r.label}
            onPress={() => bientot('Connexion tierce')}
            style={({ pressed }) => [styles.boutonSocial, pressed && { opacity: 0.75 }]}
          >
            <BrandIcon name={r.nom} size={24} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- Connexion

export function LoginEcran() {
  const nav = useNav();
  const { connecter, messageExpiration } = useSession();
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const champMdp = useRef<TextInput>(null);

  async function soumettre() {
    if (envoi) return;
    setErreur('');
    const saisieMdp = motDePasse;
    setMotDePasse('');
    setEnvoi(true);
    try {
      const err = await connecter(email, saisieMdp);
      if (err) {
        setErreur(err);
      } else {
        setEmail('');
        nav.reset('home');
      }
    } finally {
      setEnvoi(false);
    }
  }

  const alerte = erreur || messageExpiration;

  return (
    <Page>
      <Header onBack={() => (nav.profondeur > 1 ? nav.pop() : nav.reset('onboarding'))} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={styles.contenuAuth}>
          <T s={20} w="sb" c={C.primary}>{MARQUE}</T>
          <T s={24} w="sb" c={C.ink} style={{ marginTop: 6 }} accessibilityRole="header">
            Bon retour 👋
          </T>
          <T s={13} c={C.gray} style={{ marginTop: 4, marginBottom: 28 }}>
            Connectez-vous. Postulez aux offres !
          </T>

          <View style={styles.formulaire}>
            <Input
              icone="mail"
              placeholder="Adresse e-mail"
              accessibilityLabel="Adresse e-mail"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              keyboardType="email-address"
              maxLength={254}
              editable={!envoi}
              returnKeyType="next"
              onSubmitEditing={() => champMdp.current?.focus()}
            />
            <Input
              ref={champMdp}
              icone="lock"
              secure
              placeholder="Mot de passe"
              accessibilityLabel="Mot de passe"
              value={motDePasse}
              onChangeText={setMotDePasse}
              autoCapitalize="none"
              autoComplete="current-password"
              maxLength={128}
              editable={!envoi}
              returnKeyType="go"
              onSubmitEditing={() => void soumettre()}
            />

            {alerte ? <Message texte={alerte} erreur /> : null}

            <Button
              label={envoi ? 'Connexion…' : 'Se connecter'}
              loading={envoi}
              onPress={() => void soumettre()}
              style={{ marginTop: 12 }}
            />
          </View>

          <View style={styles.centreLigne}>
            <Lien label="Mot de passe oublié ?" onPress={() => nav.push('forgot')} s={13} />
          </View>

          <BlocSocial />

          <View style={styles.piedLien}>
            <T s={13} c={C.gray}>Pas encore de compte ? </T>
            <Lien label="S’inscrire" onPress={() => nav.push('register')} s={13} w="m" />
          </View>
        </Defile>
      </KeyboardAvoidingView>
    </Page>
  );
}

// ---------------------------------------------------------------- Inscription

export function RegisterEcran() {
  const nav = useNav();
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [email, setEmail] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [demandeEnvoyee, setDemandeEnvoyee] = useState(false);
  const champPrenom = useRef<TextInput>(null);
  const champEmail = useRef<TextInput>(null);
  const champMdp = useRef<TextInput>(null);
  const champConfirm = useRef<TextInput>(null);

  async function soumettre() {
    if (envoi) return;
    setErreur('');
    const adresse = email.trim().toLowerCase();
    if (!nom.trim() || !prenom.trim() || !adresse || !motDePasse || !confirmation) {
      setErreur('Veuillez remplir tous les champs.');
      return;
    }
    if (!/^[^@\s]+@uca\.ac\.ma$/.test(adresse)) {
      setErreur('Utilisez votre adresse e-mail institutionnelle (@uca.ac.ma).');
      return;
    }
    if (motDePasse.length < 12) {
      setErreur('Le mot de passe doit contenir au moins 12 caractères.');
      return;
    }
    if (motDePasse !== confirmation) {
      setErreur('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setEnvoi(true);
    try {
      await inscrireEtudiant({
        email: adresse,
        first_name: prenom.trim(),
        last_name: nom.trim(),
        password: motDePasse,
      });
      setMotDePasse('');
      setConfirmation('');
      setDemandeEnvoyee(true);
    } catch (cause) {
      if (cause instanceof ErreurConfiguration) {
        setErreur(cause.message);
      } else if (cause instanceof ErreurApi && cause.statut === 429) {
        setErreur('Trop de demandes. Réessayez plus tard.');
      } else if (cause instanceof ErreurApi && cause.statut === 422) {
        setErreur('Vérifiez vos informations et choisissez un mot de passe difficile à deviner.');
      } else {
        setErreur('Impossible d’envoyer la demande. Réessayez dans un instant.');
      }
    } finally {
      setEnvoi(false);
    }
  }

  if (demandeEnvoyee) {
    return (
      <ConfirmationAuth
        titre="Vérifiez votre boîte de réception"
        message="Si une confirmation est nécessaire, vous recevrez un e-mail. Ouvrez le lien pour activer votre compte, puis revenez vous connecter dans l’application. Pensez aussi à vérifier vos courriers indésirables."
        surNouvelleDemande={() => setDemandeEnvoyee(false)}
      />
    );
  }

  return (
    <Page>
      <Header />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={styles.contenuAuth}>
          <T s={20} w="sb" c={C.primary}>{MARQUE}</T>
          <T s={24} w="sb" c={C.ink} style={{ marginTop: 6 }} accessibilityRole="header">
            Inscription étudiante
          </T>
          <T s={13} c={C.gray} style={{ marginTop: 4, marginBottom: 24 }}>
            Créez votre compte avec votre adresse e-mail institutionnelle.
          </T>

          <View style={styles.formulaire}>
            <Input
              icone="user"
              placeholder="Nom"
              accessibilityLabel="Nom"
              value={nom}
              onChangeText={setNom}
              autoComplete="family-name"
              maxLength={150}
              editable={!envoi}
              returnKeyType="next"
              onSubmitEditing={() => champPrenom.current?.focus()}
            />
            <Input
              ref={champPrenom}
              icone="user"
              placeholder="Prénom"
              accessibilityLabel="Prénom"
              value={prenom}
              onChangeText={setPrenom}
              autoComplete="given-name"
              maxLength={150}
              editable={!envoi}
              returnKeyType="next"
              onSubmitEditing={() => champEmail.current?.focus()}
            />
            <Input
              ref={champEmail}
              icone="mail"
              placeholder="Adresse e-mail institutionnelle"
              accessibilityLabel="Adresse e-mail institutionnelle"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              keyboardType="email-address"
              maxLength={150}
              editable={!envoi}
              returnKeyType="next"
              onSubmitEditing={() => champMdp.current?.focus()}
            />
            <Input
              ref={champMdp}
              icone="lock"
              secure
              placeholder="Mot de passe (12 caractères min.)"
              accessibilityLabel="Mot de passe"
              value={motDePasse}
              onChangeText={setMotDePasse}
              autoCapitalize="none"
              autoComplete="new-password"
              maxLength={128}
              editable={!envoi}
              returnKeyType="next"
              onSubmitEditing={() => champConfirm.current?.focus()}
            />
            <Input
              ref={champConfirm}
              icone="lock"
              secure
              placeholder="Confirmer le mot de passe"
              accessibilityLabel="Confirmer le mot de passe"
              value={confirmation}
              onChangeText={setConfirmation}
              autoCapitalize="none"
              autoComplete="new-password"
              maxLength={128}
              editable={!envoi}
              returnKeyType="done"
              onSubmitEditing={() => void soumettre()}
            />
            {erreur ? <Message texte={erreur} erreur /> : null}

            <Button
              label={envoi ? 'Inscription en cours…' : 'S’inscrire'}
              loading={envoi}
              onPress={() => void soumettre()}
              style={{ marginTop: 12 }}
            />
          </View>

          <View style={styles.piedLien}>
            <T s={13} c={C.gray}>Déjà un compte ? </T>
            <Lien label="Se connecter" onPress={() => nav.pop()} s={13} w="m" />
          </View>
        </Defile>
      </KeyboardAvoidingView>
    </Page>
  );
}

// ---------------------------------------------------------------- Mot de passe oublié

export function ForgotEcran() {
  const nav = useNav();
  const [canal, setCanal] = useState<'email' | 'phone'>('email');
  const [email, setEmail] = useState('');
  const [telephone, setTelephone] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  async function envoyer() {
    if (envoi) return;
    setErreur('');
    const cible = (canal === 'email' ? email : telephone).trim();
    if (!cible) {
      setErreur(canal === 'email' ? 'Saisissez votre adresse e-mail.' : 'Saisissez votre numéro de mobile.');
      return;
    }
    setEnvoi(true);
    try {
      await envoyerCode();
      nav.push('verify', { canal, cible });
    } catch (cause) {
      setErreur(cause instanceof ErreurIndisponible ? MESSAGE_INDISPONIBLE : 'Impossible d’envoyer le code.');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Page>
      <Header />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={styles.contenuCentre}>
          <T s={20} w="sb" c={C.primary} style={styles.centreTexte}>{MARQUE}</T>
          <T s={24} w="sb" c={C.ink} style={[styles.centreTexte, { marginTop: 20 }]} accessibilityRole="header">
            Mot de passe oublié
          </T>
          <T s={13} c={C.gray} style={[styles.centreTexte, { marginTop: 10, maxWidth: 290, alignSelf: 'center' }]}>
            Saisissez votre e-mail ou votre numéro de mobile, nous vous enverrons un code de vérification.
          </T>

          <View style={styles.segment} accessibilityRole="tablist">
            {([
              { cle: 'email', libelle: 'E-mail' },
              { cle: 'phone', libelle: 'Numéro de mobile' },
            ] as const).map((opt) => {
              const actif = canal === opt.cle;
              return (
                <Pressable
                  key={opt.cle}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: actif }}
                  onPress={() => { setCanal(opt.cle); setErreur(''); }}
                  style={[styles.segmentBouton, actif && styles.segmentActif]}
                >
                  <T s={13} w={actif ? 'm' : 'r'} c={actif ? C.ink : C.gray}>{opt.libelle}</T>
                </Pressable>
              );
            })}
          </View>

          {canal === 'email' ? (
            <Input
              icone="mail"
              placeholder="Adresse e-mail"
              accessibilityLabel="Adresse e-mail"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              maxLength={254}
              returnKeyType="send"
              onSubmitEditing={() => void envoyer()}
            />
          ) : (
            <View style={styles.champTelephone}>
              <View style={styles.indicatif} accessible={false}>
                <T s={14}>🇲🇦</T>
                <Icon name="chevron-down" size={14} color={C.gray} />
              </View>
              <View style={styles.separateurVertical} />
              <TextInput
                value={telephone}
                onChangeText={setTelephone}
                placeholder="+212 6 00 00 00 00"
                placeholderTextColor={C.grayMid}
                keyboardType="phone-pad"
                maxLength={24}
                accessibilityLabel="Numéro de mobile"
                returnKeyType="send"
                onSubmitEditing={() => void envoyer()}
                style={styles.saisieTelephone}
              />
            </View>
          )}

          {erreur ? <View style={{ marginTop: 14 }}><Message texte={erreur} erreur /></View> : null}
        </Defile>
        <Pied>
          <Button label="Envoyer le code" loading={envoi} onPress={() => void envoyer()} />
        </Pied>
      </KeyboardAvoidingView>
    </Page>
  );
}

// ---------------------------------------------------------------- Vérification du code

export function VerifyEcran({ params }: EcranProps<'verify'>) {
  const nav = useNav();
  const [code, setCode] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const inputRef = useRef<TextInput>(null);

  function saisir(texte: string) {
    setCode(texte.replace(/\D/g, '').slice(0, 4));
    if (erreur) setErreur('');
  }

  async function valider() {
    if (envoi) return;
    if (code.length < 4) {
      setErreur('Saisissez les 4 chiffres du code.');
      return;
    }
    setEnvoi(true);
    setErreur('');
    try {
      const ok = await verifierCode(code);
      if (ok) {
        nav.push('reset');
      } else {
        setErreur('Code incorrect. Vérifiez votre saisie.');
      }
    } catch (cause) {
      setErreur(cause instanceof ErreurIndisponible ? MESSAGE_INDISPONIBLE : 'Impossible de vérifier le code.');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Page>
      <Header />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={styles.contenuCentre}>
          <T s={20} w="sb" c={C.primary} style={styles.centreTexte}>{MARQUE}</T>
          <T s={24} w="sb" c={C.ink} style={[styles.centreTexte, { marginTop: 20 }]} accessibilityRole="header">
            Vérification du code
          </T>
          <T s={13} c={C.gray} style={[styles.centreTexte, { marginTop: 10, maxWidth: 300, alignSelf: 'center' }]}>
            Saisissez le code de vérification envoyé à {params.cible}.
          </T>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Saisir le code à 4 chiffres"
            onPress={() => inputRef.current?.focus()}
            style={styles.casesCode}
          >
            {[0, 1, 2, 3].map((i) => {
              const chiffre = code[i] ?? '';
              const actif = code.length === i;
              const bordure = actif ? C.success : chiffre ? C.ink : C.line;
              return (
                <View key={i} style={[styles.caseCode, { borderColor: bordure }]}>
                  <T s={20} w="sb" c={C.ink}>{chiffre || (actif ? '|' : '')}</T>
                </View>
              );
            })}
          </Pressable>

          <TextInput
            ref={inputRef}
            value={code}
            onChangeText={saisir}
            keyboardType="number-pad"
            maxLength={4}
            autoFocus
            accessibilityLabel="Code de vérification"
            style={styles.inputCache}
          />

          {__DEV__ ? (
            <T s={12} c={C.gray} style={[styles.centreTexte, { marginTop: 12 }]}>
              Mode développement : code 1234
            </T>
          ) : null}

          {erreur ? <View style={{ marginTop: 16 }}><Message texte={erreur} erreur /></View> : null}
        </Defile>
        <Pied>
          <Button label="Vérifier" loading={envoi} onPress={() => void valider()} />
        </Pied>
      </KeyboardAvoidingView>
    </Page>
  );
}

// ---------------------------------------------------------------- Nouveau mot de passe

export function ResetEcran() {
  const nav = useNav();
  const [nouveau, setNouveau] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const champConfirm = useRef<TextInput>(null);

  async function valider() {
    if (envoi) return;
    setErreur('');
    if (nouveau.length < 12) {
      setErreur('Le nouveau mot de passe doit contenir au moins 12 caractères.');
      return;
    }
    if (nouveau !== confirmation) {
      setErreur('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setEnvoi(true);
    setNouveau('');
    setConfirmation('');
    try {
      await reinitialiserMotDePasse();
      nav.push('resetDone');
    } catch (cause) {
      setErreur(cause instanceof ErreurIndisponible ? MESSAGE_INDISPONIBLE : 'Impossible de réinitialiser le mot de passe.');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Page>
      <Header />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={styles.contenuCentre}>
          <T s={20} w="sb" c={C.primary} style={styles.centreTexte}>{MARQUE}</T>
          <T s={24} w="sb" c={C.ink} style={[styles.centreTexte, { marginTop: 20 }]} accessibilityRole="header">
            Réinitialiser le mot de passe
          </T>
          <T s={13} c={C.gray} style={[styles.centreTexte, { marginTop: 10, marginBottom: 32, maxWidth: 300, alignSelf: 'center' }]}>
            Saisissez votre nouveau mot de passe puis confirmez-le.
          </T>

          <View style={styles.formulaire}>
            <Input
              icone="lock"
              secure
              placeholder="Nouveau mot de passe (12 car. min.)"
              accessibilityLabel="Nouveau mot de passe"
              value={nouveau}
              onChangeText={setNouveau}
              autoCapitalize="none"
              maxLength={128}
              returnKeyType="next"
              onSubmitEditing={() => champConfirm.current?.focus()}
            />
            <Input
              ref={champConfirm}
              icone="lock"
              secure
              placeholder="Confirmer le nouveau mot de passe"
              accessibilityLabel="Confirmer le nouveau mot de passe"
              value={confirmation}
              onChangeText={setConfirmation}
              autoCapitalize="none"
              maxLength={128}
              returnKeyType="done"
              onSubmitEditing={() => void valider()}
            />
            {erreur ? <Message texte={erreur} erreur /> : null}
          </View>
        </Defile>
        <Pied>
          <Button label="Réinitialiser le mot de passe" loading={envoi} onPress={() => void valider()} />
        </Pied>
      </KeyboardAvoidingView>
    </Page>
  );
}

// ---------------------------------------------------------------- Confirmation

export function ResetDoneEcran() {
  return (
    <ConfirmationAuth
      titre="Confirmation"
      message="Votre mot de passe a été modifié. Connectez-vous avec votre nouveau mot de passe."
    />
  );
}

function ConfirmationAuth({ titre, message, surNouvelleDemande }: {
  titre: string;
  message: string;
  surNouvelleDemande?: () => void;
}) {
  const nav = useNav();
  return (
    <Page fond="#FAF9FE">
      <Header icone="close" onBack={() => nav.reset('login')} />
      <Defile style={styles.confirmationCorps}>
        <T s={20} w="sb" c={C.primary} style={styles.centreTexte}>{MARQUE}</T>
        <Image source={confirmationPhone} style={styles.confirmationImage} resizeMode="contain" accessible={false} />
        <T s={24} w="sb" c={C.ink} style={styles.centreTexte} accessibilityRole="header">
          {titre}
        </T>
        <T s={14} c={C.gray} style={[styles.centreTexte, { marginTop: 10, maxWidth: 280 }]}>
          {message}
        </T>
      </Defile>
      <Pied>
        <Button label="Se connecter" onPress={() => nav.reset('login')} />
        {surNouvelleDemande ? (
          <View style={styles.lienNouvelleDemande}>
            <Lien label="Faire une nouvelle demande" onPress={surNouvelleDemande} s={13} />
          </View>
        ) : null}
      </Pied>
    </Page>
  );
}

const styles = StyleSheet.create({
  contenuAuth: { paddingTop: 12 },
  contenuCentre: { paddingTop: 16 },
  centreTexte: { textAlign: 'center' },
  formulaire: { gap: 14 },
  centreLigne: { alignItems: 'center', marginTop: 22 },
  blocSocial: { marginTop: 34, gap: 22 },
  separateur: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trait: { flex: 1, height: 1, backgroundColor: C.line },
  ligneSocial: { flexDirection: 'row', justifyContent: 'center', gap: 24 },
  boutonSocial: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
    ...OMBRE,
  },
  piedLien: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 32 },
  segment: {
    flexDirection: 'row',
    backgroundColor: C.field,
    borderRadius: 12,
    padding: 4,
    marginTop: 36,
    marginBottom: 24,
  },
  segmentBouton: { flex: 1, minHeight: 42, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segmentActif: { backgroundColor: C.card, ...OMBRE },
  champTelephone: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 6,
    backgroundColor: C.card,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 10,
  },
  indicatif: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  separateurVertical: { width: 1, height: 22, backgroundColor: C.line },
  saisieTelephone: { flex: 1, minHeight: 46, fontSize: 14, color: C.ink },
  casesCode: { flexDirection: 'row', justifyContent: 'center', gap: 16, marginTop: 48 },
  caseCode: {
    width: 56,
    height: 56,
    borderRadius: 10,
    borderWidth: 1.4,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputCache: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  confirmationCorps: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: MARGE },
  confirmationImage: { width: 220, height: 220, marginVertical: 20 },
  lienNouvelleDemande: { alignItems: 'center', marginTop: 10 },
});
