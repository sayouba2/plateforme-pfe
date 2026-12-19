import { useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  type TextInput,
  View,
} from 'react-native';

import { useDonnees } from '../donnees';
import { Icon, type IconName } from '../icons';
import { bientot } from '../indisponible';
import { useNav } from '../nav';
import { useSession } from '../session-context';
import { C, MARQUE } from '../theme';
import { Button, Chip, Defile, Header, Input, Lien, Message, Page, Pied, Section, T } from '../ui';

// ---------------------------------------------------------------- Réglages

function LigneReglage({ icone, label, danger = false, onPress }: {
  icone: IconName;
  label: string;
  danger?: boolean;
  onPress: () => void;
}) {
  const couleur = danger ? C.danger : C.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.ligneReglage, pressed && { opacity: 0.7 }]}
    >
      <Icon name={icone} color={danger ? C.danger : C.gray} size={20} />
      <T s={14} w="m" c={couleur} style={{ flex: 1 }}>{label}</T>
    </Pressable>
  );
}

export function SettingsEcran() {
  const nav = useNav();
  const { deconnecter } = useSession();

  function confirmerDeconnexion() {
    Alert.alert(
      'Se déconnecter ?',
      'Vous devrez saisir vos identifiants pour accéder à nouveau à votre espace.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Se déconnecter',
          style: 'destructive',
          onPress: () => {
            void deconnecter().then((err) => {
              if (err) {
                Alert.alert('Déconnexion', err);
              } else {
                nav.reset('login');
              }
            });
          },
        },
      ],
      { cancelable: true },
    );
  }

  return (
    <Page>
      <Header titre="Réglages" />
      <Defile style={{ paddingTop: 10 }}>
        <T s={12} w="m" c={C.gray} style={styles.groupeTitre}>Compte</T>
        <LigneReglage icone="user" label="Visibilité du profil" onPress={() => bientot('Visibilité du profil')} />
        <LigneReglage icone="bell" label="Notifications" onPress={() => bientot('Notifications')} />
        <LigneReglage icone="lock" label="Changer le mot de passe" onPress={() => nav.push('changePassword')} />
        <LigneReglage icone="globe" label="Langue" onPress={() => bientot('Langue')} />
        <LigneReglage icone="trash" label="Supprimer le compte" danger onPress={() => bientot('Supprimer le compte')} />

        <T s={12} w="m" c={C.gray} style={[styles.groupeTitre, { marginTop: 28 }]}>À propos</T>
        <LigneReglage icone="shield" label="Confidentialité" onPress={() => bientot('Confidentialité')} />
        <LigneReglage icone="document" label="Conditions générales" onPress={() => bientot('Conditions générales')} />
        <LigneReglage icone="help" label="Centre d’aide" onPress={() => bientot('Centre d’aide')} />
        <LigneReglage icone="message" label="Support" onPress={() => bientot('Support')} />
        <LigneReglage
          icone="info"
          label="À propos"
          onPress={() => Alert.alert(MARQUE, 'Plateforme de gestion des stages et PFE — FST Marrakech.\nVersion 0.1.0')}
        />

        <View style={{ marginTop: 22 }}>
          <LigneReglage icone="logout" label="Se déconnecter" danger onPress={confirmerDeconnexion} />
        </View>
      </Defile>
    </Page>
  );
}

// ---------------------------------------------------------------- Changer le mot de passe

export function ChangePasswordEcran() {
  const { modifierMotDePasse } = useSession();
  const [actuel, setActuel] = useState('');
  const [nouveau, setNouveau] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [succes, setSucces] = useState('');
  const [erreur, setErreur] = useState('');
  const champNouveau = useRef<TextInput>(null);
  const champConfirm = useRef<TextInput>(null);

  async function soumettre() {
    if (envoi) return;
    setErreur('');
    setSucces('');
    if (!actuel || nouveau.length < 12) {
      setErreur('Saisissez le mot de passe actuel et un nouveau mot de passe d’au moins 12 caractères.');
      return;
    }
    if (nouveau !== confirmation) {
      setErreur('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }
    const a = actuel;
    const n = nouveau;
    setActuel('');
    setNouveau('');
    setConfirmation('');
    setEnvoi(true);
    try {
      const err = await modifierMotDePasse(a, n);
      if (err) {
        setErreur(err);
      } else {
        setSucces('Mot de passe mis à jour. Vos autres sessions ont été révoquées.');
      }
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Page>
      <Header titre="Changer le mot de passe" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={{ paddingTop: 14 }}>
          <View style={{ gap: 14 }}>
            <Input
              icone="lock"
              secure
              placeholder="Mot de passe actuel"
              accessibilityLabel="Mot de passe actuel"
              value={actuel}
              onChangeText={setActuel}
              autoCapitalize="none"
              maxLength={128}
              editable={!envoi}
              returnKeyType="next"
              onSubmitEditing={() => champNouveau.current?.focus()}
            />
            <Input
              ref={champNouveau}
              icone="lock"
              secure
              placeholder="Nouveau mot de passe (12 caractères min.)"
              accessibilityLabel="Nouveau mot de passe"
              value={nouveau}
              onChangeText={setNouveau}
              autoCapitalize="none"
              maxLength={128}
              editable={!envoi}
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
              editable={!envoi}
              returnKeyType="done"
              onSubmitEditing={() => void soumettre()}
            />
            {succes ? <Message texte={succes} /> : null}
            {erreur ? <Message texte={erreur} erreur /> : null}
          </View>
        </Defile>
        <Pied>
          <Button
            label={envoi ? 'Mise à jour…' : 'Modifier le mot de passe'}
            loading={envoi}
            onPress={() => void soumettre()}
          />
        </Pied>
      </KeyboardAvoidingView>
    </Page>
  );
}

// ---------------------------------------------------------------- Préférences d'emploi

const ROLES_PREF = [
  'Designer',
  'Développeur',
  'Administratif',
  'Marketing',
  'Management',
  'Data',
  'Réseaux',
  'Cybersécurité',
] as const;

const LIEUX_PREF = ['Partout', 'Maroc', 'Marrakech', 'Casablanca', 'Rabat', 'Tanger', 'France'] as const;

const CONTRATS_PREF = [
  { cle: 'any', label: 'Tous' },
  { cle: 'full', label: 'Temps plein' },
  { cle: 'part', label: 'Temps partiel' },
  { cle: 'stage', label: 'Stage' },
] as const;

const BUREAUX_PREF = [
  { cle: 'any', label: 'Tous' },
  { cle: 'site', label: 'Sur site' },
  { cle: 'remote', label: 'À distance' },
] as const;

function basculer(liste: readonly string[], item: string): string[] {
  return liste.includes(item) ? liste.filter((v) => v !== item) : [...liste, item];
}

export function PreferencesEcran() {
  const nav = useNav();
  const { preferences } = useDonnees();

  const [roles, setRoles] = useState<string[]>(preferences.valeur.roles);
  const [lieux, setLieux] = useState<string[]>(preferences.valeur.lieux);
  const [contrat, setContrat] = useState<string>(preferences.valeur.contrat || 'any');
  const [bureau, setBureau] = useState<string>(preferences.valeur.bureau || 'any');

  function enregistrer() {
    preferences.enregistrer({
      ...preferences.valeur,
      roles,
      lieux,
      contrat,
      bureau,
    });
    nav.pop();
  }

  return (
    <Page>
      <Header titre="Préférences d’emploi" />
      <Defile style={{ paddingTop: 6 }}>
        <View style={styles.introPref}>
          <T s={12} c={C.gray} style={{ flex: 1 }}>
            Ces préférences sont enregistrées sur cet appareil.
          </T>
          <Lien label="Configurer pas à pas" onPress={() => nav.push('quizRoles')} s={12} w="m" />
        </View>

        <Section titre="Rôles recherchés" style={{ marginBottom: 24 }}>
          <View style={styles.wrapChips}>
            {ROLES_PREF.map((r) => (
              <Chip key={r} label={r} actif={roles.includes(r)} onPress={() => setRoles((p) => basculer(p, r))} />
            ))}
          </View>
        </Section>

        <Section titre="Lieu" style={{ marginBottom: 24 }}>
          <View style={styles.wrapChips}>
            {LIEUX_PREF.map((l) => (
              <Chip key={l} label={l} actif={lieux.includes(l)} onPress={() => setLieux((p) => basculer(p, l))} />
            ))}
          </View>
        </Section>

        <Section titre="Type de contrat" style={{ marginBottom: 24 }}>
          <View style={styles.wrapChips}>
            {CONTRATS_PREF.map((c) => (
              <Chip key={c.cle} label={c.label} actif={contrat === c.cle} onPress={() => setContrat(c.cle)} />
            ))}
          </View>
        </Section>

        <Section titre="Bureau">
          <View style={styles.wrapChips}>
            {BUREAUX_PREF.map((b) => (
              <Chip key={b.cle} label={b.label} actif={bureau === b.cle} onPress={() => setBureau(b.cle)} />
            ))}
          </View>
        </Section>
      </Defile>
      <Pied>
        <Button label="Enregistrer" onPress={enregistrer} />
      </Pied>
    </Page>
  );
}

const styles = StyleSheet.create({
  groupeTitre: { marginBottom: 8 },
  ligneReglage: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  introPref: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 20,
  },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
});
