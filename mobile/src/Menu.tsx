import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { nomComplet } from './format';
import { Icon, type IconName } from './icons';
import { useNav } from './nav';
import { useSession } from './session-context';
import { C, MARGE } from './theme';
import { Avatar, Button, Lien, T } from './ui';

type ItemMenu = {
  readonly label: string;
  readonly icone: IconName;
  readonly action: () => void;
  readonly danger?: boolean;
};

export function MenuLateral() {
  const nav = useNav();
  const { profil, deconnecter } = useSession();
  const { top, bottom } = useSafeAreaInsets();

  if (!profil || !nav.menuOuvert) return null;

  const fermer = () => nav.setMenuOuvert(false);
  const aller = (action: () => void) => {
    fermer();
    action();
  };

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
            fermer();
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

  const items: readonly ItemMenu[] = [
    { label: 'Informations personnelles', icone: 'info', action: () => nav.push('editProfile') },
    { label: 'Candidatures', icone: 'clipboard', action: () => nav.push('applications') },
    { label: 'Mon stage', icone: 'briefcase', action: () => nav.push('stage') },
    { label: 'CV et portfolio', icone: 'document', action: () => nav.push('resume') },
    { label: 'Préférences d’emploi', icone: 'filter', action: () => nav.push('preferences') },
    { label: 'Assistant réglementaire', icone: 'message', action: () => nav.push('assistant') },
    { label: 'Réglages', icone: 'settings', action: () => nav.push('settings') },
    { label: 'Se déconnecter', icone: 'logout', danger: true, action: confirmerDeconnexion },
  ];

  const nom = nomComplet(profil.first_name, profil.last_name);

  return (
    <Modal
      visible={nav.menuOuvert}
      transparent
      animationType="fade"
      onRequestClose={fermer}
      statusBarTranslucent
    >
      <View style={styles.conteneur}>
        <View style={[styles.tiroir, { paddingTop: top + 10, paddingBottom: Math.max(bottom, 18) }]}>
          <View style={styles.barreHaut}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fermer le menu"
              hitSlop={10}
              onPress={fermer}
              style={styles.fermer}
            >
              <Icon name="close" color={C.ink} size={22} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.contenu}>
            <View style={styles.entete}>
              <Avatar nom={nom} taille={84} />
              <T s={18} w="sb" c={C.ink} style={{ marginTop: 12, textAlign: 'center' }} numberOfLines={1}>
                {nom}
              </T>
              <View style={styles.roleLigne}>
                <T s={12} c={C.gray}>Étudiant</T>
                <View style={styles.verifie}>
                  <Icon name="check" color="#FFFFFF" size={9} stroke={2.8} />
                </View>
              </View>
              <View style={{ marginTop: 6 }}>
                <Lien
                  label="Voir le profil"
                  onPress={() => aller(() => nav.push('profile'))}
                  couleur={C.primary}
                  s={13}
                  w="m"
                />
              </View>
            </View>

            <View style={styles.liste}>
              {items.map((item) => (
                <Pressable
                  key={item.label}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  onPress={() => (item.danger ? item.action() : aller(item.action))}
                  style={({ pressed }) => [styles.ligne, pressed && { opacity: 0.7 }]}
                >
                  <Icon name={item.icone} color={item.danger ? C.danger : C.gray} size={20} />
                  <T s={14} w="m" c={item.danger ? C.danger : C.ink} style={{ flex: 1 }}>
                    {item.label}
                  </T>
                </Pressable>
              ))}
            </View>
          </ScrollView>

          <View style={styles.pied}>
            <Button
              label="Configurer mes préférences"
              icon="briefcase"
              onPress={() => aller(() => nav.push('quizRoles'))}
            />
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fermer le menu"
          onPress={fermer}
          style={styles.voile}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  conteneur: { flex: 1, flexDirection: 'row', backgroundColor: C.overlay },
  tiroir: { width: '78%', maxWidth: 320, backgroundColor: C.card, paddingHorizontal: MARGE },
  voile: { flex: 1 },
  barreHaut: { alignItems: 'flex-end' },
  fermer: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  contenu: { paddingBottom: 16 },
  entete: { alignItems: 'center', marginBottom: 24 },
  roleLigne: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  verifie: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: C.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liste: { gap: 4 },
  ligne: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 14 },
  pied: { paddingTop: 10 },
});
