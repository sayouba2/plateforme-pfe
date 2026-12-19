import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useDonnees } from '../donnees';
import { Icon, type IconName } from '../icons';
import { useNav } from '../nav';
import { C, MARQUE, OMBRE } from '../theme';
import { Button, Defile, Header, Page, Pied, T } from '../ui';

type OptionQuiz = { readonly label: string; readonly icone: IconName };

const OPTIONS_ROLES: readonly OptionQuiz[] = [
  { label: 'Designer', icone: 'edit' },
  { label: 'Développeur', icone: 'grid' },
  { label: 'Administratif', icone: 'clipboard' },
  { label: 'Marketing', icone: 'globe' },
  { label: 'Management', icone: 'briefcase' },
  { label: 'Autres', icone: 'info' },
];

const OPTIONS_TYPES: readonly OptionQuiz[] = [
  { label: 'Temps plein', icone: 'briefcase' },
  { label: 'Temps partiel', icone: 'history' },
  { label: 'Contrat', icone: 'document' },
  { label: 'Stage', icone: 'clipboard' },
  { label: 'Freelance', icone: 'user' },
];

function ListeQuiz({ options, selection, onToggle, onEnregistrer }: {
  options: readonly OptionQuiz[];
  selection: readonly string[];
  onToggle: (label: string) => void;
  onEnregistrer: () => void;
}) {
  return (
    <Page>
      <Header icone="close" />
      <Defile style={styles.contenu}>
        <T s={20} w="sb" c={C.primary} style={{ textAlign: 'center' }}>{MARQUE}</T>
        <T s={22} w="sb" c={C.ink} style={styles.titre} accessibilityRole="header">
          Quel type d’emploi recherchez-vous ?
        </T>

        <View style={styles.liste}>
          {options.map((opt) => {
            const coche = selection.includes(opt.label);
            return (
              <Pressable
                key={opt.label}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: coche }}
                accessibilityLabel={opt.label}
                onPress={() => onToggle(opt.label)}
                style={({ pressed }) => [styles.ligne, pressed && { opacity: 0.85 }]}
              >
                <Icon name={opt.icone} color={C.gray} size={20} />
                <T s={14} w="m" c={C.ink} style={{ flex: 1 }}>{opt.label}</T>
                <View style={[styles.radio, coche && styles.radioActif]}>
                  {coche ? <Icon name="check" color="#FFFFFF" size={13} stroke={2.4} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Defile>
      <Pied>
        <Button label="Enregistrer" onPress={onEnregistrer} />
      </Pied>
    </Page>
  );
}

function basculer(liste: readonly string[], item: string): string[] {
  return liste.includes(item) ? liste.filter((v) => v !== item) : [...liste, item];
}

export function QuizRolesEcran() {
  const nav = useNav();
  const { preferences } = useDonnees();
  const [roles, setRoles] = useState<string[]>(preferences.valeur.roles);

  return (
    <ListeQuiz
      options={OPTIONS_ROLES}
      selection={roles}
      onToggle={(label) => setRoles((prev) => basculer(prev, label))}
      onEnregistrer={() => {
        preferences.enregistrer({ ...preferences.valeur, roles });
        nav.replace('quizTypes');
      }}
    />
  );
}

export function QuizTypesEcran() {
  const nav = useNav();
  const { preferences } = useDonnees();
  const [types, setTypes] = useState<string[]>(preferences.valeur.types);

  return (
    <ListeQuiz
      options={OPTIONS_TYPES}
      selection={types}
      onToggle={(label) => setTypes((prev) => basculer(prev, label))}
      onEnregistrer={() => {
        preferences.enregistrer({ ...preferences.valeur, types });
        nav.pop();
      }}
    />
  );
}

const styles = StyleSheet.create({
  contenu: { paddingTop: 8 },
  titre: { marginTop: 22, marginBottom: 24 },
  liste: { gap: 12 },
  ligne: {
    minHeight: 54,
    backgroundColor: C.card,
    borderRadius: 10,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    ...OMBRE,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.4,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActif: { backgroundColor: C.blue, borderColor: C.blue },
});
