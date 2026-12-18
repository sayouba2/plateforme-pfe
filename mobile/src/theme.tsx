import * as SecureStore from 'expo-secure-store';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Appearance, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';

import { Icon } from './icons';

const PALETTES = {
  light: {
    background: '#F5F6F8', surface: '#FFFFFF', subtle: '#EDF0F4',
    text: '#15171B', secondary: '#555E6B', border: '#DCE1E8', fieldBorder: '#8993A1',
    accent: '#1556C0', accentSurface: '#EAF2FF', onAccent: '#FFFFFF', onText: '#FFFFFF',
    success: '#185E3B', successSurface: '#E6F4EC',
    warning: '#7B4D15', warningSurface: '#FCF1DB',
    danger: '#A02D36', dangerSurface: '#FBECEF',
  },
  dark: {
    background: '#101114', surface: '#181A1F', subtle: '#22252C',
    text: '#F3F4F6', secondary: '#ADB5C1', border: '#353A44', fieldBorder: '#727C8A',
    accent: '#7DD3FC', accentSurface: '#183144', onAccent: '#0C2734', onText: '#101114',
    success: '#8ED8AB', successSurface: '#173128',
    warning: '#F1CB88', warningSurface: '#382D1C',
    danger: '#FFADB4', dangerSurface: '#382228',
  },
} as const;

const PREFERENCE_KEY = 'pfe.theme.preference';
const OPTIONS = { system: 'Système', light: 'Clair', dark: 'Sombre' } as const;
type Preference = keyof typeof OPTIONS;
export type Palette = (typeof PALETTES)[keyof typeof PALETTES];

const ThemeContext = createContext<{
  mode: keyof typeof PALETTES;
  colors: Palette;
  preference: Preference;
  setPreference: (preference: Preference) => void;
} | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, updatePreference] = useState<Preference>('system');
  const choixManuel = useRef(false);
  const ecriture = useRef(Promise.resolve());

  useEffect(() => {
    let actif = true;
    void SecureStore.getItemAsync(PREFERENCE_KEY).then((valeur) => {
      if (actif && !choixManuel.current && (valeur === 'light' || valeur === 'dark')) {
        updatePreference(valeur);
      }
    }).catch(() => undefined);
    return () => { actif = false; };
  }, []);

  useEffect(() => {
    Appearance.setColorScheme(preference === 'system' ? 'unspecified' : preference);
  }, [preference]);

  function setPreference(valeur: Preference) {
    choixManuel.current = true;
    updatePreference(valeur);
    ecriture.current = ecriture.current.then(
      () => SecureStore.setItemAsync(PREFERENCE_KEY, valeur),
    ).catch(() => undefined);
  }

  const modeSysteme = system === 'dark' ? 'dark' : 'light';
  const mode = preference === 'system' ? modeSysteme : preference;

  return (
    <ThemeContext.Provider value={{ mode, colors: PALETTES[mode], preference, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('ThemeProvider manquant.');
  return theme;
}

export function AppHeader() {
  const { colors, preference, setPreference } = useTheme();
  const [ouvert, setOuvert] = useState(false);

  return (
    <View style={[headerStyles.surface, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={headerStyles.inner}>
        <View style={headerStyles.ligne}>
          <View style={headerStyles.marque}>
            <View style={[headerStyles.icone, { backgroundColor: colors.text }]}>
              <Icon name="briefcase" size={17} color={colors.onText} />
            </View>
            <Text style={[headerStyles.nom, { color: colors.text }]}>Plateforme PFE</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Thème, ${OPTIONS[preference]}`}
            accessibilityState={{ expanded: ouvert }}
            onPress={() => setOuvert((actuel) => !actuel)}
            style={({ pressed }) => [headerStyles.bouton, {
              backgroundColor: pressed ? colors.subtle : colors.surface,
              borderColor: colors.border,
            }]}
          >
            <Icon name="monitor" color={colors.secondary} size={15} />
            <Text style={[headerStyles.texteBouton, { color: colors.text }]}>{OPTIONS[preference]}</Text>
            <Icon name="chevron-down" color={colors.secondary} size={12} />
          </Pressable>
        </View>

        {ouvert && (
          <View style={[headerStyles.options, { backgroundColor: colors.subtle }]} accessibilityRole="radiogroup" accessibilityLabel="Apparence">
            {(Object.keys(OPTIONS) as Preference[]).map((choix) => (
              <Pressable
                key={choix}
                accessibilityRole="radio"
                accessibilityState={{ checked: preference === choix }}
                onPress={() => { setPreference(choix); setOuvert(false); }}
                style={[headerStyles.option, preference === choix && { backgroundColor: colors.surface }]}
              >
                <Text style={[headerStyles.texteBouton, { color: preference === choix ? colors.accent : colors.text }]}>
                  {OPTIONS[choix]}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

const headerStyles = StyleSheet.create({
  surface: { borderBottomWidth: 1 },
  inner: { gap: 8, maxWidth: 560, width: '100%', alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 8 },
  ligne: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  marque: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  icone: { width: 32, height: 32, borderRadius: 9, justifyContent: 'center', alignItems: 'center' },
  nom: { flexShrink: 1, fontSize: 15, fontWeight: '800' },
  bouton: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7 },
  texteBouton: { fontSize: 13, fontWeight: '700' },
  options: { flexDirection: 'row', borderRadius: 12, padding: 3, gap: 3 },
  option: { flex: 1, minHeight: 44, borderRadius: 9, justifyContent: 'center', alignItems: 'center' },
});
