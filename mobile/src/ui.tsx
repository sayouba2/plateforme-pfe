import type { ComponentPropsWithRef, ReactNode } from 'react';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { OffreCatalogue } from './api';
import { dateCourte, initiales, type Ton } from './format';
import { Icon, type IconName } from './icons';
import { ONGLETS, useNav, type NomRoute } from './nav';
import { C, FONTS, MARGE, OMBRE, type Poids } from './theme';

// ---------------------------------------------------------------- Texte

export function T({ s = 14, w = 'r', c = C.ink, style, children, ...props }: TextProps & {
  s?: number;
  w?: Poids;
  c?: string;
  style?: StyleProp<TextStyle>;
  children?: ReactNode;
}) {
  return (
    <Text
      {...props}
      style={[{ fontFamily: FONTS[w], fontSize: s, lineHeight: Math.round(s * 1.5), color: c }, style]}
    >
      {children}
    </Text>
  );
}

// ---------------------------------------------------------------- Pages

export function Page({ children, style, fond = C.bg }: { children: ReactNode; style?: StyleProp<ViewStyle>; fond?: string }) {
  const { top } = useSafeAreaInsets();
  return <View style={[{ flex: 1, backgroundColor: fond, paddingTop: top }, style]}>{children}</View>;
}

export function Defile({ children, style, bas = 28, ...props }: ComponentPropsWithRef<typeof ScrollView> & {
  children: ReactNode;
  bas?: number;
}) {
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      {...props}
      contentContainerStyle={[{ paddingHorizontal: MARGE, paddingBottom: bas }, style]}
    >
      {children}
    </ScrollView>
  );
}

export function Pied({ children }: { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  return <View style={[styles.pied, { paddingBottom: Math.max(bottom, 14) }]}>{children}</View>;
}

export function Header({ titre, onBack, droite, fond, couleur = C.ink, icone = 'back' }: {
  titre?: string;
  onBack?: (() => void) | undefined;
  droite?: ReactNode;
  fond?: string;
  couleur?: string;
  icone?: 'back' | 'close';
}) {
  const nav = useNav();
  const retour = onBack ?? nav.pop;
  return (
    <View style={[styles.header, fond ? { backgroundColor: fond } : null]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={icone === 'close' ? 'Fermer' : 'Retour'}
        hitSlop={8}
        onPress={retour}
        style={styles.headerBouton}
      >
        <Icon name={icone === 'close' ? 'close' : 'back'} color={couleur} size={icone === 'close' ? 24 : 24} stroke={1.8} />
      </Pressable>
      {titre ? (
        <T s={15} w="sb" c={couleur} style={styles.headerTitre} numberOfLines={1} accessibilityRole="header">{titre}</T>
      ) : <View style={{ flex: 1 }} />}
      <View style={styles.headerDroite}>{droite}</View>
    </View>
  );
}

// ---------------------------------------------------------------- Boutons

export function Button({ label, onPress, variant = 'primary', disabled = false, loading = false, icon, style }: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const inactif = disabled || loading;
  const outline = variant === 'outline';
  const fond = outline ? C.card : variant === 'danger' ? C.dangerSoft : inactif ? C.disabled : C.primary;
  const texte = outline ? C.primary : variant === 'danger' ? C.danger : C.onPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactif, busy: loading }}
      disabled={inactif}
      onPress={onPress}
      style={({ pressed }) => [
        styles.bouton,
        { backgroundColor: fond, borderColor: outline ? C.primary : fond },
        outline && inactif ? { borderColor: C.disabled } : null,
        pressed && { opacity: 0.85 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={texte} /> : (
        <>
          {icon ? <Icon name={icon} color={texte} size={18} /> : null}
          <T s={14} w="m" c={outline && inactif ? C.disabled : texte}>{label}</T>
        </>
      )}
    </Pressable>
  );
}

export function Lien({ label, onPress, couleur = C.primary, s = 12, w = 'm' }: {
  label: string;
  onPress: () => void;
  couleur?: string;
  s?: number;
  w?: Poids;
}) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} hitSlop={8} style={styles.lien}>
      <T s={s} w={w} c={couleur}>{label}</T>
    </Pressable>
  );
}

export function BoutonIcone({ icone, label, onPress, taille = 48, bordure = true, active = false }: {
  icone: IconName;
  label: string;
  onPress: () => void;
  taille?: number;
  bordure?: boolean;
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.boutonIcone,
        { width: taille, height: taille },
        bordure ? { borderWidth: 1, borderColor: active ? C.primary : C.line, backgroundColor: C.card } : { backgroundColor: C.field },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Icon name={icone} color={active ? C.primary : C.gray} size={20} />
    </Pressable>
  );
}

// ---------------------------------------------------------------- Champs

export function Input({ icone, secure = false, style, onFocus, onBlur, value, ...props }: ComponentPropsWithRef<typeof TextInput> & {
  icone?: IconName;
  secure?: boolean;
}) {
  const [focus, setFocus] = useState(false);
  const [visible, setVisible] = useState(false);
  const rempli = typeof value === 'string' && value.length > 0;
  const bordure = focus ? C.primary : rempli ? C.ink : C.line;
  const multiligne = props.multiline === true;
  return (
    <View style={[styles.champ, { borderColor: bordure }, multiligne && styles.champMulti]}>
      {icone ? (
        <View style={styles.champIcone}>
          <Icon name={icone} color={focus || rempli ? C.ink : C.grayMid} size={18} />
        </View>
      ) : null}
      <TextInput
        {...props}
        value={value}
        secureTextEntry={secure && !visible}
        placeholderTextColor={C.grayMid}
        selectionColor={C.primary}
        onFocus={(e) => { setFocus(true); onFocus?.(e); }}
        onBlur={(e) => { setFocus(false); onBlur?.(e); }}
        style={[styles.saisie, multiligne && styles.saisieMulti, style]}
      />
      {secure ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
          hitSlop={8}
          onPress={() => setVisible((v) => !v)}
          style={styles.champIcone}
        >
          <Icon name={visible ? 'eye' : 'eye-off'} color={rempli ? C.ink : C.grayMid} size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function ChampRecherche({ valeur, onChange, onSubmit, onPress, placeholder, autoFocus = false, filtre }: {
  valeur?: string;
  onChange?: (texte: string) => void;
  onSubmit?: () => void;
  onPress?: () => void;
  placeholder: string;
  autoFocus?: boolean;
  filtre?: { onPress: () => void; active?: boolean };
}) {
  const [focus, setFocus] = useState(false);
  const lecture = onPress !== undefined;
  const boite = (
    <View style={[
      styles.recherche,
      lecture ? { backgroundColor: C.field, borderColor: C.field } : { backgroundColor: C.card, borderColor: focus ? C.primary : C.line },
    ]}>
      <Icon name="search" color={C.gray} size={18} />
      {lecture ? (
        <T s={13} c={C.gray} style={{ flex: 1 }}>{placeholder}</T>
      ) : (
        <TextInput
          value={valeur ?? ''}
          onChangeText={onChange}
          onSubmitEditing={onSubmit}
          autoFocus={autoFocus}
          returnKeyType="search"
          maxLength={100}
          placeholder={placeholder}
          placeholderTextColor={C.grayMid}
          selectionColor={C.primary}
          accessibilityLabel={placeholder}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={styles.saisieRecherche}
        />
      )}
    </View>
  );
  return (
    <View style={styles.ligneRecherche}>
      {lecture ? (
        <Pressable accessibilityRole="search" accessibilityLabel={placeholder} onPress={onPress} style={{ flex: 1 }}>{boite}</Pressable>
      ) : <View style={{ flex: 1 }}>{boite}</View>}
      {filtre ? <BoutonIcone icone="filter" label="Filtres" onPress={filtre.onPress} bordure={!lecture} active={filtre.active ?? false} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- Pastilles

export function Chip({ label, actif = false, onPress, onRetirer, style }: {
  label: string;
  actif?: boolean;
  onPress?: () => void;
  onRetirer?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const fond = onRetirer ? C.paleBlue : actif ? C.primary : C.card;
  const couleur = onRetirer ? C.primary : actif ? C.onPrimary : C.gray;
  return (
    <Pressable
      accessibilityRole={onRetirer ? 'button' : 'radio'}
      accessibilityLabel={onRetirer ? `Retirer ${label}` : label}
      accessibilityState={onRetirer ? {} : { selected: actif }}
      onPress={onRetirer ?? onPress}
      style={[styles.chip, { backgroundColor: fond, borderColor: actif || onRetirer ? fond : C.grayMid }, style]}
    >
      <T s={12} w={actif ? 'm' : 'r'} c={couleur}>{label}</T>
      {onRetirer ? <Icon name="close" color={C.primary} size={12} stroke={2} /> : null}
    </Pressable>
  );
}

export function Etiquette({ label, ton = 'neutral', style }: { label: string; ton?: Ton; style?: StyleProp<ViewStyle> }) {
  const palette = {
    neutral: { fond: C.field, texte: C.gray },
    primary: { fond: C.paleBlue, texte: C.blue },
    success: { fond: C.successSoft, texte: C.success },
    warning: { fond: C.warningSoft, texte: C.warning },
    danger: { fond: C.dangerSoft, texte: C.danger },
  }[ton];
  return (
    <View style={[styles.etiquette, { backgroundColor: palette.fond }, style]}>
      <T s={11} w="m" c={palette.texte}>{label}</T>
    </View>
  );
}

export function Tag({ label }: { label: string }) {
  return (
    <View style={styles.tag}>
      <T s={10} c="rgba(255,255,255,0.85)" numberOfLines={1}>{label}</T>
    </View>
  );
}

// ---------------------------------------------------------------- Avatars et logos

export function Avatar({ nom, taille = 48, pastille = false }: { nom: string; taille?: number; pastille?: boolean }) {
  return (
    <View
      accessible={false}
      style={{ width: taille, height: taille, borderRadius: taille / 2, backgroundColor: C.paleBlue, alignItems: 'center', justifyContent: 'center' }}
    >
      <T s={taille * 0.34} w="sb" c={C.primary} allowFontScaling={false} style={{ lineHeight: taille * 0.5 }}>{initiales(nom)}</T>
      {pastille ? <View style={[styles.pastille, { right: taille * 0.02, top: taille * 0.02 }]} /> : null}
    </View>
  );
}

const COULEURS_LOGO = ['#EA4335', '#356899', '#12A36A', '#E8590C', '#7048E8', '#0B7285', '#C2255C', '#1C7ED6'] as const;

function couleurLogo(nom: string): string {
  let hash = 0;
  for (const caractere of nom) hash = (hash * 31 + caractere.charCodeAt(0)) >>> 0;
  return COULEURS_LOGO[hash % COULEURS_LOGO.length] ?? C.primary;
}

export function Logo({ nom, taille = 44, carre = false, blanc = false }: {
  nom: string;
  taille?: number;
  carre?: boolean;
  blanc?: boolean;
}) {
  const couleur = couleurLogo(nom);
  return (
    <View
      accessible={false}
      style={{
        width: taille,
        height: taille,
        borderRadius: carre ? taille * 0.24 : taille / 2,
        backgroundColor: blanc ? '#FFFFFF' : couleur,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <T s={taille * 0.4} w="b" c={blanc ? couleur : '#FFFFFF'} allowFontScaling={false} style={{ lineHeight: taille * 0.6 }}>
        {nom.trim().charAt(0).toLocaleUpperCase('fr') || '?'}
      </T>
    </View>
  );
}

// ---------------------------------------------------------------- Divers

export function Section({ titre, onVoirTout, voirTout = 'Voir tout', children, style }: {
  titre: string;
  onVoirTout?: () => void;
  voirTout?: string;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={style}>
      <View style={styles.sectionEntete}>
        <T s={15} w="sb" accessibilityRole="header">{titre}</T>
        {onVoirTout ? (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={onVoirTout}>
            <T s={11} c={C.gray}>{voirTout}</T>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function Carte({ children, style, onPress, accessibilityLabel }: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        {...(accessibilityLabel ? { accessibilityLabel } : {})}
        onPress={onPress}
        style={({ pressed }) => [styles.carte, pressed && { opacity: 0.85 }, style]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.carte, style]}>{children}</View>;
}

export function Message({ texte, erreur = false }: { texte: string; erreur?: boolean }) {
  const couleur = erreur ? C.danger : C.success;
  return (
    <View
      accessibilityRole={erreur ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.message, { backgroundColor: erreur ? C.dangerSoft : C.successSoft }]}
    >
      <Icon name={erreur ? 'info' : 'check'} color={couleur} size={18} />
      <T s={12} c={couleur} style={{ flex: 1 }}>{texte}</T>
    </View>
  );
}

export function Chargement({ libelle = 'Chargement' }: { libelle?: string }) {
  return (
    <View style={styles.chargement} accessibilityLabel={libelle}>
      <ActivityIndicator color={C.primary} />
    </View>
  );
}

export function Vide({ titre, texte, action }: { titre: string; texte?: string; action?: ReactNode }) {
  return (
    <View style={styles.vide}>
      <View style={styles.videIcone}><Icon name="search" color={C.primary} size={26} /></View>
      <T s={14} w="sb" style={{ textAlign: 'center' }}>{titre}</T>
      {texte ? <T s={12} c={C.gray} style={{ textAlign: 'center' }}>{texte}</T> : null}
      {action}
    </View>
  );
}

// Motif décoratif des cartes bleues (formes discrètes en filigrane).
const FORMES: readonly { x: number; y: number; t: 0 | 1 | 2 | 3 | 4; r: number }[] = [
  { x: 14, y: 20, t: 0, r: 0 }, { x: 64, y: 78, t: 2, r: 20 }, { x: 118, y: 18, t: 1, r: 0 },
  { x: 176, y: 70, t: 3, r: 10 }, { x: 236, y: 22, t: 2, r: -15 }, { x: 292, y: 84, t: 0, r: 0 },
  { x: 332, y: 24, t: 4, r: 25 }, { x: 28, y: 140, t: 3, r: -10 }, { x: 96, y: 168, t: 1, r: 0 },
  { x: 150, y: 132, t: 4, r: 0 }, { x: 214, y: 176, t: 0, r: 0 }, { x: 268, y: 140, t: 2, r: 35 },
  { x: 330, y: 170, t: 3, r: 0 }, { x: 52, y: 210, t: 2, r: 0 }, { x: 188, y: 224, t: 1, r: 0 },
  { x: 306, y: 220, t: 4, r: -20 },
];

export function Motif({ opacite = 0.09 }: { opacite?: number }) {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 360 240" preserveAspectRatio="xMidYMid slice" style={StyleSheet.absoluteFill} pointerEvents="none">
      {FORMES.map((f, i) => (
        <G key={i} transform={`translate(${f.x} ${f.y}) rotate(${f.r})`} opacity={opacite} fill="none" stroke="#FFFFFF" strokeWidth={2.4} strokeLinecap="round">
          {f.t === 0 && <Circle r={9} />}
          {f.t === 1 && <Path d="M-10 0h20M0 -10v20" />}
          {f.t === 2 && <Path d="M-14 4l7 -8 7 8 7 -8" />}
          {f.t === 3 && <Rect x={-9} y={-9} width={18} height={18} rx={4} />}
          {f.t === 4 && <Path d="M0 -11l10 18h-20z" />}
        </G>
      ))}
    </Svg>
  );
}

// ---------------------------------------------------------------- Offres

export function bookmarkLabel(sauvee: boolean): string {
  return sauvee ? 'Retirer des offres enregistrées' : 'Enregistrer cette offre';
}

export function BoutonSauvegarde({ sauvee, onPress, couleur = C.gray, size = 20 }: {
  sauvee: boolean;
  onPress: () => void;
  couleur?: string;
  size?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={bookmarkLabel(sauvee)}
      accessibilityState={{ selected: sauvee }}
      hitSlop={10}
      onPress={onPress}
    >
      <Icon name="bookmark" color={couleur} size={size} fill={sauvee ? couleur : 'none'} />
    </Pressable>
  );
}

export function LigneOffre({ offre, onPress, pied, droite }: {
  offre: Pick<OffreCatalogue, 'title' | 'company_name' | 'location' | 'start_date'>;
  onPress?: () => void;
  pied?: ReactNode;
  droite?: ReactNode;
}) {
  const contenu = (
    <>
      <View style={styles.ligneOffre}>
        <Logo nom={offre.company_name} taille={44} />
        <View style={{ flex: 1, gap: 1 }}>
          <T s={13} w="sb" numberOfLines={1}>{offre.title}</T>
          <T s={11} c={C.gray} numberOfLines={1}>{offre.company_name}</T>
        </View>
        {droite ?? (
          <View style={{ alignItems: 'flex-end', maxWidth: '38%', gap: 1 }}>
            <T s={11} w="sb" numberOfLines={1}>{dateCourte(offre.start_date)}</T>
            <T s={11} c={C.gray} numberOfLines={1}>{offre.location}</T>
          </View>
        )}
      </View>
      {pied}
    </>
  );
  return (
    <Carte onPress={onPress ?? (() => undefined)} accessibilityLabel={`${offre.title}, ${offre.company_name}, ${offre.location}`} style={styles.carteOffre}>
      {contenu}
    </Carte>
  );
}

export function TuileOffre({ titre, soustitre, prix, nom, fond, onPress }: {
  titre: string;
  soustitre: string;
  prix?: string;
  nom: string;
  fond?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${titre}, ${soustitre}`}
      onPress={onPress}
      style={({ pressed }) => [styles.tuile, { backgroundColor: fond ?? C.card }, !fond && OMBRE, pressed && { opacity: 0.85 }]}
    >
      <Logo nom={nom} taille={40} />
      <T s={12} w="sb" numberOfLines={1} style={{ textAlign: 'center' }}>{titre}</T>
      <T s={10} c={C.gray} numberOfLines={1} style={{ textAlign: 'center' }}>{soustitre}</T>
      {prix ? <T s={10} w="sb" numberOfLines={1} style={{ textAlign: 'center' }}>{prix}</T> : null}
    </Pressable>
  );
}

// ---------------------------------------------------------------- Barre d'onglets

const ICONES_ONGLETS: Record<string, { icone: IconName; label: string }> = {
  home: { icone: 'home', label: 'Accueil' },
  messages: { icone: 'message', label: 'Messages' },
  saved: { icone: 'bookmark', label: 'Enregistrées' },
  categories: { icone: 'grid', label: 'Catégories' },
};

export function BarreOnglets({ actif }: { actif: NomRoute }) {
  const nav = useNav();
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={[styles.onglets, { paddingBottom: Math.max(bottom, 10) }]} accessibilityRole="tablist">
      {ONGLETS.map((nom) => {
        const def = ICONES_ONGLETS[nom];
        if (!def) return null;
        const selectionne = nom === actif;
        return (
          <Pressable
            key={nom}
            accessibilityRole="tab"
            accessibilityLabel={def.label}
            accessibilityState={{ selected: selectionne }}
            onPress={() => { if (!selectionne) nav.reset(nom as 'home'); }}
            style={styles.onglet}
          >
            <Icon name={def.icone} color={selectionne ? C.primary : C.grayMid} size={24} fill={selectionne && nom !== 'categories' ? C.primary : 'none'} />
            <View style={[styles.ongletPoint, { opacity: selectionne ? 1 : 0 }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  pied: { paddingHorizontal: MARGE, paddingTop: 12, backgroundColor: C.bg },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: MARGE },
  headerBouton: { width: 40, height: 44, justifyContent: 'center' },
  headerTitre: { flex: 1, textAlign: 'center' },
  headerDroite: { minWidth: 40, alignItems: 'flex-end', justifyContent: 'center' },
  bouton: { minHeight: 50, borderRadius: 6, borderWidth: 1, flexDirection: 'row', gap: 8, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  lien: { minHeight: 32, justifyContent: 'center' },
  boutonIcone: { borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  champ: { minHeight: 48, borderWidth: 1, borderRadius: 6, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10 },
  champMulti: { alignItems: 'flex-start', paddingVertical: 12 },
  champIcone: { justifyContent: 'center' },
  saisie: { flex: 1, minHeight: 46, paddingVertical: 0, fontFamily: FONTS.r, fontSize: 13, color: C.ink },
  saisieMulti: { minHeight: 96, textAlignVertical: 'top', paddingVertical: 0 },
  recherche: { height: 48, borderWidth: 1, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  saisieRecherche: { flex: 1, height: 46, paddingVertical: 0, fontFamily: FONTS.r, fontSize: 13, color: C.ink },
  ligneRecherche: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  chip: { minHeight: 32, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  etiquette: { alignSelf: 'flex-start', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 3 },
  tag: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 3, maxWidth: 110 },
  pastille: { position: 'absolute', width: 11, height: 11, borderRadius: 6, backgroundColor: C.danger, borderWidth: 2, borderColor: C.bg },
  sectionEntete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  carte: { backgroundColor: C.card, borderRadius: 12, padding: 14 },
  message: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 8, padding: 12 },
  chargement: { minHeight: 96, alignItems: 'center', justifyContent: 'center' },
  vide: { alignItems: 'center', gap: 10, paddingVertical: 32, paddingHorizontal: 24 },
  videIcone: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.paleBlue, alignItems: 'center', justifyContent: 'center' },
  ligneOffre: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  carteOffre: { gap: 10 },
  tuile: { flex: 1, borderRadius: 12, paddingVertical: 18, paddingHorizontal: 10, alignItems: 'center', gap: 4 },
  onglets: { flexDirection: 'row', backgroundColor: C.card, paddingTop: 10, ...OMBRE, shadowOffset: { width: 0, height: -3 } },
  onglet: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', gap: 4 },
  ongletPoint: { width: 4, height: 4, borderRadius: 2, backgroundColor: C.primary },
});
