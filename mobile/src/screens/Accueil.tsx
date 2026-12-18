import { useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import {
  consulterOffre,
  ErreurApi,
  obtenirSuggestionsOffres,
  type OffreCatalogue,
  type ResultatSuggestionsOffres,
} from '../api';
import { useDonnees } from '../donnees';
import { dateCourte, nomComplet } from '../format';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { useSession } from '../session-context';
import { C, MARGE, OMBRE } from '../theme';
import {
  Avatar,
  BarreOnglets,
  BoutonSauvegarde,
  Button,
  ChampRecherche,
  Chargement,
  Defile,
  LigneOffre,
  Logo,
  Message,
  Motif,
  Page,
  Section,
  T,
  Tag,
  TuileOffre,
  Vide,
} from '../ui';

const COULEURS_UNE = [C.primary, C.blue, C.navy] as const;

export function HomeEcran() {
  const nav = useNav();
  const { width } = useWindowDimensions();
  const { profil, access, gererExpiration } = useSession();
  const { offres, sauvegardes } = useDonnees();

  const [indexUne, setIndexUne] = useState(0);
  const [rafraichissement, setRafraichissement] = useState(false);
  const [suggestions, setSuggestions] = useState<ResultatSuggestionsOffres | null>(null);
  const [chargementIa, setChargementIa] = useState(false);
  const [erreurIa, setErreurIa] = useState('');
  const [ouvertureOffre, setOuvertureOffre] = useState(false);

  const largeurCarte = Math.min(Math.max(width - 64, 260), 340);
  const pasCarrousel = largeurCarte + 14;
  const aLaUne = offres.liste.slice(0, 5);
  const populaires = (offres.liste.length > 5 ? offres.liste.slice(5) : offres.liste).slice(0, 6);

  function surDefilementUne(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(pasCarrousel, 1));
    if (idx >= 0 && idx < aLaUne.length) setIndexUne(idx);
  }

  function actualiser() {
    setRafraichissement(true);
    offres.recharger();
    setTimeout(() => setRafraichissement(false), 600);
  }

  async function genererSuggestions() {
    if (!access || chargementIa) return;
    setChargementIa(true);
    setErreurIa('');
    try {
      const res = await obtenirSuggestionsOffres(access);
      setSuggestions(res);
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return;
      }
      if (cause instanceof ErreurApi && cause.code === 'PROFILE_INCOMPLETE') {
        setErreurIa('Complétez d’abord votre profil académique (filière et compétences).');
      } else {
        setErreurIa('Impossible de générer des recommandations pour le moment.');
      }
    } finally {
      setChargementIa(false);
    }
  }

  async function ouvrirOffreParId(offreId: number) {
    if (ouvertureOffre) return;
    const locale = offres.trouver(offreId);
    if (locale) {
      nav.push('job', { offre: locale });
      return;
    }
    if (!access) return;
    setOuvertureOffre(true);
    setErreurIa('');
    try {
      const offre = await consulterOffre(access, offreId);
      offres.memoriser([offre]);
      nav.push('job', { offre });
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return;
      }
      setErreurIa('Impossible d’ouvrir cette offre pour le moment.');
    } finally {
      setOuvertureOffre(false);
    }
  }

  const prenom = profil?.first_name ?? '';
  const nom = profil ? nomComplet(profil.first_name, profil.last_name) : '';

  return (
    <Page>
      <Defile
        bas={24}
        refreshControl={<RefreshControl refreshing={rafraichissement} onRefresh={actualiser} tintColor={C.primary} />}
      >
        <View style={styles.entete}>
          <View style={{ flex: 1 }}>
            <T s={12} c={C.gray}>Bon retour !</T>
            <T s={22} w="sb" c={C.ink} numberOfLines={1} accessibilityRole="header">
              {prenom ? `${prenom} 👋` : 'Découvrez les offres 👋'}
            </T>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ouvrir le menu"
            onPress={() => nav.setMenuOuvert(true)}
            hitSlop={6}
          >
            <Avatar nom={nom || 'ET'} taille={48} />
          </Pressable>
        </View>

        <View style={{ marginBottom: 24 }}>
          <ChampRecherche
            placeholder="Rechercher un stage ou un poste"
            onPress={() => nav.push('search')}
            filtre={{ onPress: () => nav.push('filters') }}
          />
        </View>

        {offres.chargement && offres.liste.length === 0 ? (
          <Chargement libelle="Chargement des offres" />
        ) : offres.erreur && offres.liste.length === 0 ? (
          <View style={styles.blocErreur}>
            <Message texte="Impossible de charger les offres publiées." erreur />
            <Button label="Réessayer" variant="outline" onPress={offres.recharger} />
          </View>
        ) : offres.liste.length === 0 ? (
          <Vide
            titre="Aucune offre publiée"
            texte="Revenez bientôt pour découvrir de nouvelles offres de stage et de PFE."
            action={<Button label="Actualiser" variant="outline" onPress={offres.recharger} />}
          />
        ) : (
          <>
            <Section
              titre="Offres à la une"
              onVoirTout={() => nav.push('results', { q: '' })}
              style={{ marginBottom: 22 }}
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                snapToInterval={pasCarrousel}
                decelerationRate="fast"
                onMomentumScrollEnd={surDefilementUne}
                contentContainerStyle={styles.carrousel}
                style={{ marginHorizontal: -MARGE }}
              >
                {aLaUne.map((offre: OffreCatalogue, idx: number) => {
                  const fond = COULEURS_UNE[idx % COULEURS_UNE.length] ?? C.primary;
                  const sauvee = sauvegardes.estSauvee(offre.id);
                  return (
                    <Pressable
                      key={offre.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${offre.title}, ${offre.company_name}, ${offre.location}`}
                      onPress={() => nav.push('job', { offre })}
                      style={({ pressed }) => [
                        styles.carteUne,
                        { width: largeurCarte, backgroundColor: fond },
                        pressed && { opacity: 0.9 },
                      ]}
                    >
                      <Motif />
                      <View style={styles.uneHaut}>
                        <Logo nom={offre.company_name} taille={44} carre blanc />
                        <View style={{ flex: 1, gap: 1 }}>
                          <T s={15} w="sb" c="#FFFFFF" numberOfLines={1}>{offre.title}</T>
                          <T s={12} c="rgba(255,255,255,0.78)" numberOfLines={1}>{offre.company_name}</T>
                        </View>
                        <BoutonSauvegarde
                          sauvee={sauvee}
                          couleur="#FFFFFF"
                          onPress={() => sauvegardes.basculer(offre)}
                        />
                      </View>

                      <View style={styles.uneTags}>
                        {offre.company_sector ? <Tag label={offre.company_sector} /> : null}
                        <Tag label="Stage" />
                        {offre.location ? <Tag label={offre.location} /> : null}
                      </View>

                      <View style={styles.uneBas}>
                        <T s={12} w="sb" c="#FFFFFF">Début {dateCourte(offre.start_date)}</T>
                        <T s={12} w="m" c="rgba(255,255,255,0.9)" numberOfLines={1} style={{ maxWidth: '52%' }}>
                          {offre.location}
                        </T>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {aLaUne.length > 1 ? (
                <View style={styles.points} accessible={false}>
                  {aLaUne.map((o, i) => (
                    <View
                      key={o.id}
                      style={[styles.point, i === indexUne ? styles.pointActif : styles.pointInactif]}
                    />
                  ))}
                </View>
              ) : null}
            </Section>

            <Section titre="Offres recommandées" style={{ marginBottom: 24 }}>
              {suggestions && suggestions.recommandations.length > 0 ? (
                <>
                  <View style={styles.grilleReco}>
                    {suggestions.recommandations.slice(0, 4).map((rec, i) => (
                      <View key={rec.offer_id} style={styles.colReco}>
                        <TuileOffre
                          nom={rec.company_name}
                          titre={rec.offer_title}
                          soustitre={rec.company_name}
                          prix={`Score ${rec.score}/100`}
                          fond={i % 2 === 0 ? C.pink : C.paleBlue}
                          onPress={() => void ouvrirOffreParId(rec.offer_id)}
                        />
                      </View>
                    ))}
                  </View>
                  {suggestions.avertissement ? (
                    <T s={11} c={C.gray} style={{ marginTop: 8 }}>{suggestions.avertissement}</T>
                  ) : null}
                </>
              ) : (
                <View style={styles.carteIa}>
                  <View style={styles.iconeIa}>
                    <Icon name="briefcase" color={C.primary} size={22} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <T s={14} w="sb" c={C.ink}>Recommandations personnalisées</T>
                    <T s={12} c={C.gray}>
                      {suggestions && suggestions.recommandations.length === 0
                        ? 'Aucune recommandation disponible pour le moment.'
                        : 'Générez des suggestions adaptées à votre profil académique.'}
                    </T>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Générer des recommandations"
                    disabled={chargementIa}
                    onPress={() => void genererSuggestions()}
                    style={({ pressed }) => [styles.boutonIa, pressed && { opacity: 0.85 }]}
                  >
                    <T s={12} w="m" c="#FFFFFF">{chargementIa ? 'Analyse…' : 'Générer'}</T>
                  </Pressable>
                </View>
              )}
              {erreurIa ? <View style={{ marginTop: 10 }}><Message texte={erreurIa} erreur /></View> : null}
            </Section>

            <Section
              titre="Offres populaires"
              onVoirTout={() => nav.push('results', { q: '' })}
            >
              <View style={styles.listePopulaires}>
                {populaires.map((offre) => (
                  <LigneOffre
                    key={offre.id}
                    offre={offre}
                    onPress={() => nav.push('job', { offre })}
                  />
                ))}
              </View>
              {offres.aPlus ? (
                <Button
                  label={offres.chargement ? 'Chargement…' : 'Afficher plus d’offres'}
                  variant="outline"
                  loading={offres.chargement}
                  onPress={offres.chargerPlus}
                  style={{ marginTop: 16 }}
                />
              ) : null}
            </Section>
          </>
        )}
      </Defile>
      <BarreOnglets actif="home" />
    </Page>
  );
}

const styles = StyleSheet.create({
  entete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 14, marginBottom: 22, gap: 12 },
  blocErreur: { gap: 12, paddingVertical: 16 },
  carrousel: { paddingHorizontal: MARGE, gap: 14, paddingBottom: 4 },
  carteUne: {
    borderRadius: 18,
    padding: 18,
    minHeight: 158,
    justifyContent: 'space-between',
    overflow: 'hidden',
    ...OMBRE,
  },
  uneHaut: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  uneTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 14 },
  uneBas: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  points: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: 12 },
  point: { height: 6, borderRadius: 3 },
  pointActif: { width: 22, backgroundColor: C.primary },
  pointInactif: { width: 6, backgroundColor: C.line },
  grilleReco: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  colReco: { width: '48%' },
  carteIa: {
    backgroundColor: C.pink,
    borderRadius: 14,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconeIa: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boutonIa: {
    backgroundColor: C.primary,
    borderRadius: 8,
    paddingHorizontal: 14,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listePopulaires: { gap: 12 },
});
