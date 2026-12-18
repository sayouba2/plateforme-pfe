import { LinearGradient } from 'expo-linear-gradient';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import onboardingApply from '../../assets/illustrations/onboarding-apply.png';
import onboardingBrowse from '../../assets/illustrations/onboarding-browse.png';
import onboardingCareer from '../../assets/illustrations/onboarding-career.png';
import onboardingSearch from '../../assets/illustrations/onboarding-search.png';
import { useNav } from '../nav';
import { marquerOnboardingVu } from '../onboarding';
import { useSession } from '../session-context';
import { C, MARGE, MARQUE } from '../theme';
import { Button, Message, T } from '../ui';

// Logo Jôbizz : loupe contenant un petit personnage (maquette splash).
function LogoMarque() {
  return (
    <Svg width={68} height={68} viewBox="0 0 64 64" fill="none" accessible={false} importantForAccessibility="no">
      <Circle cx="28" cy="27" r="18" stroke="#FFFFFF" strokeWidth="3.5" />
      <Path d="M41.5 40.5L54 53" stroke="#FFFFFF" strokeWidth="4.5" strokeLinecap="round" />
      <Circle cx="28" cy="21" r="4.2" fill="#FFFFFF" />
      <Path
        d="M21 36.5c.8-5 3.6-7.5 7-7.5s6.2 2.5 7 7.5"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <Path d="M28 29v5.5" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
    </Svg>
  );
}

export function SplashEcran() {
  const { etat, erreurBlocage, reessayer } = useSession();
  const { bottom } = useSafeAreaInsets();

  return (
    <LinearGradient colors={['#356798', '#143652']} style={styles.splash}>
      <View style={styles.splashCentre}>
        <LogoMarque />
        <T s={26} w="sb" c="#FFFFFF" style={{ marginTop: 12, letterSpacing: 0.4 }}>
          {MARQUE}
        </T>
        {etat === 'verification' ? (
          <ActivityIndicator color="rgba(255,255,255,0.8)" style={{ marginTop: 28 }} accessibilityLabel="Vérification de la session" />
        ) : null}
      </View>

      {etat === 'blocage' ? (
        <View style={[styles.splashBlocage, { paddingBottom: Math.max(bottom, 24) }]}>
          <Message texte={erreurBlocage} erreur />
          <Button label="Réessayer" onPress={reessayer} variant="outline" style={{ backgroundColor: '#FFFFFF' }} />
        </View>
      ) : null}
    </LinearGradient>
  );
}

const ETAPES = [
  {
    cle: 'search',
    image: onboardingSearch,
    titre: 'Trouvez votre stage',
    texte: 'Définissez vos priorités selon votre filière, la ville et les missions qui vous correspondent.',
  },
  {
    cle: 'browse',
    image: onboardingBrowse,
    titre: 'Parcourez les offres',
    texte: 'Notre catalogue regroupe des stages et PFE dans plusieurs secteurs pour trouver la meilleure offre.',
  },
  {
    cle: 'apply',
    image: onboardingApply,
    titre: 'Postulez facilement',
    texte: 'Déposez votre CV au format PDF et suivez l’avancement de chaque candidature en temps réel.',
  },
  {
    cle: 'career',
    image: onboardingCareer,
    titre: 'Lancez votre carrière',
    texte: 'Nous vous accompagnons de la recherche jusqu’au suivi et à l’évaluation de votre stage PFE.',
  },
] as const;

export function OnboardingEcran() {
  const nav = useNav();
  const { width } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const [index, setIndex] = useState(0);

  const dernier = index === ETAPES.length - 1;
  const diametreArc = Math.round(width * 1.42);
  const tailleIllustration = Math.min(width - 56, 280);

  function terminer() {
    marquerOnboardingVu();
    nav.reset('login');
  }

  function suivant() {
    if (dernier) {
      terminer();
      return;
    }
    const prochaine = index + 1;
    setIndex(prochaine);
    scrollRef.current?.scrollTo({ x: prochaine * width, animated: true });
  }

  function surScrollFin(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const page = Math.round(e.nativeEvent.contentOffset.x / Math.max(width, 1));
    if (page >= 0 && page < ETAPES.length) setIndex(page);
  }

  return (
    <View style={[styles.onboarding, { paddingBottom: Math.max(bottom, 20) }]}>
      <View
        pointerEvents="none"
        accessible={false}
        style={[
          styles.arc,
          {
            width: diametreArc,
            height: diametreArc,
            borderRadius: diametreArc / 2,
            top: -(diametreArc - (top + 115)),
            left: (width - diametreArc) / 2,
          },
        ]}
      />

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={surScrollFin}
        scrollEventThrottle={16}
        style={{ flex: 1 }}
      >
        {ETAPES.map((etape) => (
          <View key={etape.cle} style={[styles.slide, { width, paddingTop: top + 110 }]}>
            <Image
              source={etape.image}
              style={{ width: tailleIllustration, height: tailleIllustration }}
              resizeMode="contain"
              accessible={false}
            />
            <View style={styles.slideTexte}>
              <T s={24} w="sb" c={C.ink} style={styles.centre} accessibilityRole="header">
                {etape.titre}
              </T>
              <T s={14} w="r" c={C.gray} style={[styles.centre, { marginTop: 12 }]}>
                {etape.texte}
              </T>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.indicateurs} accessibilityLabel={`Étape ${index + 1} sur ${ETAPES.length}`}>
        {ETAPES.map((etape, i) => (
          <View
            key={etape.cle}
            style={[styles.point, i === index ? styles.pointActif : styles.pointInactif]}
          />
        ))}
      </View>

      <View style={styles.piedOnboarding}>
        {dernier ? (
          <Button label="Explorer" onPress={terminer} style={{ flex: 1 }} />
        ) : (
          <View style={styles.ligneActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Passer l'introduction"
              onPress={terminer}
              style={styles.boutonPasser}
            >
              <T s={15} w="m" c={C.gray}>Passer</T>
            </Pressable>
            <Button label="Suivant" onPress={suivant} style={styles.boutonSuivant} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  splashCentre: { alignItems: 'center', justifyContent: 'center' },
  splashBlocage: { position: 'absolute', left: MARGE, right: MARGE, bottom: 0, gap: 12 },
  onboarding: { flex: 1, backgroundColor: '#FAF9FE' },
  arc: { position: 'absolute', backgroundColor: '#CED5DF' },
  slide: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  slideTexte: { marginTop: 24, maxWidth: 320, alignItems: 'center' },
  centre: { textAlign: 'center' },
  indicateurs: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginBottom: 28 },
  point: { height: 7, borderRadius: 4 },
  pointActif: { width: 26, backgroundColor: C.primary },
  pointInactif: { width: 7, backgroundColor: '#DFE2E8' },
  piedOnboarding: { paddingHorizontal: MARGE, minHeight: 56, justifyContent: 'center' },
  ligneActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  boutonPasser: { minHeight: 48, minWidth: 72, justifyContent: 'center', paddingHorizontal: 8 },
  boutonSuivant: { width: '44%', minWidth: 140 },
});
