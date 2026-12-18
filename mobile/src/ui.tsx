import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from './icons';
import { useTheme } from './theme';

export function Action({ children, onPress, disabled = false, variant = 'primary', icon }: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
  icon?: IconName;
}) {
  const { colors } = useTheme();
  const backgroundColor = variant === 'primary' ? colors.accent : variant === 'danger' ? colors.dangerSurface : colors.subtle;
  const color = variant === 'primary' ? colors.onAccent : variant === 'danger' ? colors.danger : colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.bouton, { backgroundColor }, (pressed || disabled) && styles.attenue]}
    >
      {icon && <Icon name={icon} color={color} size={17} />}
      <Text style={[styles.texteBouton, { color }]}>{children}</Text>
    </Pressable>
  );
}

export function Field({ style, icon, ...props }: ComponentPropsWithRef<typeof TextInput> & { icon?: IconName }) {
  const { colors, mode } = useTheme();
  const input = (
    <TextInput
      {...props}
      keyboardAppearance={mode}
      placeholderTextColor={colors.secondary}
      selectionColor={colors.accent}
      style={[styles.champ, { color: colors.text, borderColor: colors.fieldBorder, backgroundColor: colors.surface },
        props.multiline && styles.multiligne, icon && styles.champIcone, style]}
    />
  );
  return icon ? (
    <View style={styles.champAvecIcone}>
      {input}
      <View pointerEvents="none" style={styles.iconeChamp}>
        <Icon name={icon} color={colors.secondary} size={18} />
      </View>
    </View>
  ) : input;
}

export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[styles.carte, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>{children}</View>;
}

export function IconButton({ icon, label, onPress, active = false, expanded, disabled = false }: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
  expanded?: boolean;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.boutonIcone, {
        borderColor: active ? colors.accent : colors.fieldBorder,
        backgroundColor: active ? colors.accentSurface : colors.surface,
      }, (pressed || disabled) && styles.attenue]}
    >
      <Icon name={icon} color={active ? colors.accent : colors.text} />
    </Pressable>
  );
}

export function Marque({ nom, taille = 44 }: { nom: string; taille?: number }) {
  const { colors } = useTheme();
  const [premier = '', second] = nom.trim().split(/\s+/);
  const lettres = (second ? `${premier.charAt(0)}${second.charAt(0)}` : premier.slice(0, 2)).toLocaleUpperCase('fr');
  return (
    <View
      accessible={false}
      style={[styles.marque, { width: taille, height: taille, backgroundColor: colors.accentSurface, borderColor: colors.border }]}
    >
      {lettres ? (
        <Text style={{ fontSize: taille * 0.32, color: colors.accent, fontWeight: '800' }} allowFontScaling={false}>{lettres}</Text>
      ) : <Icon name="briefcase" color={colors.accent} />}
    </View>
  );
}

export function PanelHeading({ icon, children }: { icon: IconName; children: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.titreSection}>
      <View style={[styles.iconeSection, { backgroundColor: colors.accentSurface }]}>
        <Icon name={icon} color={colors.accent} size={17} />
      </View>
      <Text style={[styles.texteTitre, { color: colors.text }]} accessibilityRole="header">{children}</Text>
    </View>
  );
}

export function FileAttachment({ name, label, onPress, disabled = false }: {
  name?: string | undefined;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name ? `Remplacer le fichier ${name}` : label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.fichier, {
        backgroundColor: name ? colors.successSurface : colors.accentSurface,
        borderColor: name ? colors.success : colors.accent,
        borderStyle: name ? 'solid' : 'dashed',
      }, (pressed || disabled) && styles.attenue]}
    >
      <View style={[styles.iconeSection, { backgroundColor: colors.surface }]}>
        <Icon name={name ? 'document' : 'upload'} color={name ? colors.success : colors.accent} />
      </View>
      <View style={styles.fichierCorps}>
        <Text style={[styles.fichierTitre, { color: colors.text }]}>{name || label}</Text>
        <Text style={{ color: colors.secondary, fontSize: 12 }}>{name ? 'PDF joint · Appuyer pour remplacer' : 'PDF · 5 Mo maximum'}</Text>
      </View>
      <Icon name={name ? 'check' : 'chevron-right'} color={name ? colors.success : colors.accent} size={17} />
    </Pressable>
  );
}

export type Ton = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

function useTon(ton: Ton) {
  const { colors } = useTheme();
  if (ton === 'accent') return { color: colors.accent, backgroundColor: colors.accentSurface };
  if (ton === 'success') return { color: colors.success, backgroundColor: colors.successSurface };
  if (ton === 'warning') return { color: colors.warning, backgroundColor: colors.warningSurface };
  if (ton === 'danger') return { color: colors.danger, backgroundColor: colors.dangerSurface };
  return { color: colors.secondary, backgroundColor: colors.subtle };
}

export function Badge({ children, ton = 'neutral', icon }: { children: string; ton?: Ton; icon?: IconName }) {
  const { color, backgroundColor } = useTon(ton);
  return (
    <View style={[styles.badge, { backgroundColor }]}>
      {icon && <Icon name={icon} color={color} size={13} />}
      <Text style={[styles.texteBadge, { color }]}>{children}</Text>
    </View>
  );
}

export function Notice({ children, erreur = false }: { children: string; erreur?: boolean }) {
  const { color, backgroundColor } = useTon(erreur ? 'danger' : 'success');
  return (
    <View
      style={[styles.notice, { backgroundColor }]}
      accessibilityRole={erreur ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
    >
      <Icon name={erreur ? 'alert' : 'check'} color={color} size={18} />
      <Text style={[styles.noticeTexte, { color }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bouton: { minHeight: 50, flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  texteBouton: { flexShrink: 1, textAlign: 'center', fontSize: 15, fontWeight: '700' },
  attenue: { opacity: 0.72 },
  champ: { minHeight: 50, borderWidth: 1, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 8, fontSize: 16 },
  champAvecIcone: { position: 'relative' },
  champIcone: { paddingLeft: 42 },
  iconeChamp: { position: 'absolute', left: 14, top: 0, bottom: 0, justifyContent: 'center' },
  multiligne: { minHeight: 96, textAlignVertical: 'top' },
  carte: { gap: 13, borderWidth: 1, borderRadius: 19, padding: 16 },
  boutonIcone: { width: 50, height: 50, borderWidth: 1, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  marque: { borderWidth: 1, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  titreSection: { flexDirection: 'row', gap: 9, alignItems: 'center' },
  iconeSection: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  texteTitre: { flex: 1, fontSize: 17, fontWeight: '800' },
  fichier: { borderWidth: 1.3, borderRadius: 13, padding: 10, gap: 10, minHeight: 66, flexDirection: 'row', alignItems: 'center' },
  fichierCorps: { flex: 1, gap: 3 },
  fichierTitre: { fontSize: 14, fontWeight: '700' },
  badge: { flexDirection: 'row', gap: 5, alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5 },
  texteBadge: { flexShrink: 1, fontSize: 12, fontWeight: '700' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 12, borderRadius: 10 },
  noticeTexte: { flex: 1, fontSize: 14, lineHeight: 20 },
});
