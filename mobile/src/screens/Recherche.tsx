import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErreurApi, listerOffres, type OffreCatalogue } from '../api';
import { useDonnees } from '../donnees';
import { Icon } from '../icons';
import { useNav, type EcranProps } from '../nav';
import { useSession } from '../session-context';
import { C, MARGE } from '../theme';
import {
  BoutonIcone,
  Button,
  ChampRecherche,
  Chargement,
  Chip,
  Defile,
  Header,
  Input,
  Lien,
  LigneOffre,
  Message,
  Page,
  Pied,
  T,
  Vide,
} from '../ui';

const ROLES_POPULAIRES = [
  'Développeur',
  'Data',
  'Réseaux',
  'Cybersécurité',
  'IA',
  'DevOps',
  'Mobile',
  'Web',
  'Gestion',
  'Marketing',
] as const;

// ---------------------------------------------------------------- Recherche

export function SearchEcran({ params }: EcranProps<'search'>) {
  const nav = useNav();
  const { access, gererExpiration } = useSession();
  const { recherches, consultees, offres } = useDonnees();

  const [texte, setTexte] = useState(params?.q ?? '');
  const [suggestions, setSuggestions] = useState<{ requete: string; titres: string[] }>({ requete: '', titres: [] });

  const terme = texte.trim();

  useEffect(() => {
    if (!access || terme.length < 2) return;
    let annule = false;
    const chrono = setTimeout(() => {
      listerOffres(access, { q: terme }).then((page) => {
        if (annule) return;
        offres.memoriser(page.results);
        const vus = new Set<string>();
        const titres: string[] = [];
        for (const o of page.results) {
          const cle = o.title.toLocaleLowerCase('fr');
          if (!vus.has(cle)) {
            vus.add(cle);
            titres.push(o.title);
          }
          if (titres.length >= 8) break;
        }
        setSuggestions({ requete: terme, titres });
      }).catch((cause: unknown) => {
        if (annule) return;
        if (cause instanceof ErreurApi && cause.statut === 401) gererExpiration();
      });
    }, 300);
    return () => {
      annule = true;
      clearTimeout(chrono);
    };
  }, [access, terme, offres, gererExpiration]);

  function lancer(valeur: string) {
    const propre = valeur.trim();
    if (propre) recherches.ajouter(propre);
    nav.push('results', { q: propre });
  }

  const listeSuggestions = terme.length >= 2 && suggestions.requete === terme ? suggestions.titres : [];

  return (
    <Page>
      <Header icone="close" titre="Recherche" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={{ paddingTop: 8 }}>
          <ChampRecherche
            valeur={texte}
            onChange={setTexte}
            onSubmit={() => lancer(texte)}
            placeholder="Rechercher un stage ou un poste"
            autoFocus
            filtre={{ onPress: () => nav.push('filters', terme ? { q: terme } : undefined) }}
          />

          {terme.length >= 2 ? (
            <View style={styles.suggestions}>
              {listeSuggestions.length === 0 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => lancer(terme)}
                  style={styles.ligneSuggestion}
                >
                  <Icon name="search" color={C.gray} size={16} />
                  <T s={14} c={C.ink}>Rechercher « {terme} »</T>
                </Pressable>
              ) : (
                listeSuggestions.map((titre) => {
                  const pos = titre.toLocaleLowerCase('fr').indexOf(terme.toLocaleLowerCase('fr'));
                  return (
                    <Pressable
                      key={titre}
                      accessibilityRole="button"
                      onPress={() => lancer(titre)}
                      style={({ pressed }) => [styles.ligneSuggestion, pressed && { opacity: 0.7 }]}
                    >
                      {pos >= 0 ? (
                        <T s={14} c={C.gray} numberOfLines={1}>
                          {titre.slice(0, pos)}
                          <T s={14} w="sb" c={C.ink}>{titre.slice(pos, pos + terme.length)}</T>
                          {titre.slice(pos + terme.length)}
                        </T>
                      ) : (
                        <T s={14} c={C.ink} numberOfLines={1}>{titre}</T>
                      )}
                    </Pressable>
                  );
                })
              )}
            </View>
          ) : (
            <>
              <View style={styles.bloc}>
                <View style={styles.enteteSection}>
                  <T s={14} w="sb" c={C.ink}>Recherches récentes</T>
                  {recherches.liste.length > 0 ? (
                    <Lien label="Effacer" onPress={recherches.vider} couleur={C.gray} s={12} />
                  ) : null}
                </View>

                {recherches.liste.length === 0 ? (
                  <T s={12} c={C.gray}>Vous n’avez pas d’historique de recherche.</T>
                ) : (
                  <View>
                    {recherches.liste.map((item) => (
                      <View key={item} style={styles.ligneHistorique}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => lancer(item)}
                          style={styles.histoBouton}
                        >
                          <Icon name="history" color={C.gray} size={18} />
                          <T s={13} c={C.gray} style={{ flex: 1 }} numberOfLines={1}>{item}</T>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Retirer ${item}`}
                          hitSlop={10}
                          onPress={() => recherches.retirer(item)}
                          style={styles.histoRetirer}
                        >
                          <Icon name="close" color={C.grayMid} size={16} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}
              </View>

              <View style={styles.bloc}>
                <T s={14} w="sb" c={C.ink} style={{ marginBottom: 12 }}>Rôles populaires</T>
                <View style={styles.grilleRoles}>
                  {ROLES_POPULAIRES.map((role) => (
                    <Pressable
                      key={role}
                      accessibilityRole="button"
                      onPress={() => lancer(role)}
                      style={({ pressed }) => [styles.pastilleRole, pressed && { opacity: 0.8 }]}
                    >
                      <T s={12} w="m" c={C.ink}>{role}</T>
                    </Pressable>
                  ))}
                </View>
              </View>

              {consultees.liste.length > 0 ? (
                <View style={styles.bloc}>
                  <T s={14} w="sb" c={C.ink} style={{ marginBottom: 12 }}>Récemment consultées</T>
                  <View style={{ gap: 10 }}>
                    {consultees.liste.slice(0, 4).map((offre) => (
                      <LigneOffre
                        key={offre.id}
                        offre={offre}
                        onPress={() => nav.push('job', { offre })}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
            </>
          )}
        </Defile>
      </KeyboardAvoidingView>
    </Page>
  );
}

// ---------------------------------------------------------------- Filtres (feuille)

export function FiltersEcran({ params }: EcranProps<'filters'>) {
  const nav = useNav();
  const { top } = useSafeAreaInsets();
  const initMots = (params?.q ?? '').split(/\s+/).map((m) => m.trim()).filter(Boolean);
  const [pastilles, setPastilles] = useState<string[]>(initMots);
  const [saisie, setSaisie] = useState('');
  const [lieu, setLieu] = useState(params?.location ?? '');

  function ajouterMot() {
    const mot = saisie.trim();
    if (!mot) return;
    setPastilles((prev) => (prev.includes(mot) ? prev : [...prev, mot].slice(0, 8)));
    setSaisie('');
  }

  function appliquer() {
    const mot = saisie.trim();
    const tous = mot && !pastilles.includes(mot) ? [...pastilles, mot] : pastilles;
    const q = tous.join(' ').trim();
    const location = lieu.trim();
    nav.replace('results', location ? { q, location } : { q });
  }

  return (
    <View style={[styles.fondFeuille, { paddingTop: top + 12 }]}>
      <KeyboardAvoidingView style={styles.feuille} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header
          icone="close"
          titre="Filtres"
          droite={<Lien label="OK" onPress={appliquer} couleur={C.primary} s={14} w="sb" />}
        />

        <Defile style={{ paddingTop: 12 }}>
          <Input
            icone="search"
            placeholder="Ajouter un rôle, une entreprise ou un mot-clé"
            accessibilityLabel="Ajouter un rôle, une entreprise ou un mot-clé"
            value={saisie}
            onChangeText={setSaisie}
            maxLength={50}
            returnKeyType="done"
            onSubmitEditing={ajouterMot}
          />

          {pastilles.length > 0 ? (
            <View style={styles.pastillesFiltre}>
              {pastilles.map((mot) => (
                <Chip
                  key={mot}
                  label={mot}
                  onRetirer={() => setPastilles((prev) => prev.filter((m) => m !== mot))}
                />
              ))}
            </View>
          ) : null}

          <View style={styles.champBloc}>
            <T s={13} w="m" c={C.gray} style={{ marginBottom: 8 }}>Lieu</T>
            <Input
              icone="pin"
              placeholder="Ville ou région (ex. Marrakech, Casablanca)"
              accessibilityLabel="Lieu du stage"
              value={lieu}
              onChangeText={setLieu}
              maxLength={100}
              returnKeyType="done"
              onSubmitEditing={appliquer}
            />
          </View>
        </Defile>

        <Pied>
          <Button label="Appliquer les filtres" onPress={appliquer} />
        </Pied>
      </KeyboardAvoidingView>
    </View>
  );
}

// ---------------------------------------------------------------- Résultats

export function ResultsEcran({ params }: EcranProps<'results'>) {
  const nav = useNav();
  const { access, gererExpiration } = useSession();
  const { offres } = useDonnees();

  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [liste, setListe] = useState<OffreCatalogue[]>([]);
  const [total, setTotal] = useState(0);
  const [aPlus, setAPlus] = useState(false);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState(false);

  const q = params.q.trim();
  const location = params.location?.trim() ?? '';

  useEffect(() => {
    if (!access) return;
    let annule = false;
    listerOffres(access, {
      ...(q ? { q } : {}),
      ...(location ? { location } : {}),
      page,
    }).then((res) => {
      if (annule) return;
      offres.memoriser(res.results);
      setListe((prec) => (page === 1 ? res.results : [
        ...prec,
        ...res.results.filter((o) => !prec.some((a) => a.id === o.id)),
      ]));
      setTotal(res.count);
      setAPlus(Boolean(res.next));
      setErreur(false);
      setChargement(false);
    }).catch((cause: unknown) => {
      if (annule) return;
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return;
      }
      setErreur(true);
      setChargement(false);
    });
    return () => { annule = true; };
  }, [access, q, location, page, version, offres, gererExpiration]);

  function reessayer() {
    setChargement(true);
    setErreur(false);
    setVersion((v) => v + 1);
  }

  const titre = q || location || 'Toutes les offres';
  const libelleCompte = `${total} ${total <= 1 ? 'offre trouvée' : 'offres trouvées'}`;

  return (
    <Page>
      <Header
        titre={titre}
        droite={(
          <Pressable accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={8} onPress={nav.pop}>
            <Icon name="close" color={C.gray} size={22} />
          </Pressable>
        )}
      />
      <View style={styles.barreResultats}>
        <T s={13} w="m" c={C.primary}>{chargement && page === 1 ? 'Recherche…' : libelleCompte}</T>
        <BoutonIcone
          icone="filter"
          label="Modifier les filtres"
          taille={40}
          active={Boolean(q || location)}
          onPress={() => nav.push('filters', { ...(q ? { q } : {}), ...(location ? { location } : {}) })}
        />
      </View>

      <Defile style={{ paddingTop: 6 }}>
        {chargement && page === 1 ? (
          <Chargement libelle="Chargement des résultats" />
        ) : erreur && liste.length === 0 ? (
          <View style={{ gap: 12, paddingTop: 12 }}>
            <Message texte="Impossible de charger les offres pour cette recherche." erreur />
            <Button label="Réessayer" variant="outline" onPress={reessayer} />
          </View>
        ) : liste.length === 0 ? (
          <Vide
            titre="Aucune offre pour ces critères"
            texte="Essayez d’autres mots-clés ou élargissez la localisation."
            action={(
              <Button
                label="Modifier les filtres"
                variant="outline"
                onPress={() => nav.push('filters', { ...(q ? { q } : {}), ...(location ? { location } : {}) })}
              />
            )}
          />
        ) : (
          <View style={{ gap: 12 }}>
            {liste.map((offre) => (
              <LigneOffre
                key={offre.id}
                offre={offre}
                onPress={() => nav.push('job', { offre })}
              />
            ))}
            {aPlus ? (
              <Button
                label={chargement ? 'Chargement…' : 'Afficher plus'}
                variant="outline"
                loading={chargement}
                onPress={() => { setChargement(true); setPage((p) => p + 1); }}
                style={{ marginTop: 6 }}
              />
            ) : null}
          </View>
        )}
      </Defile>
    </Page>
  );
}

const styles = StyleSheet.create({
  bloc: { marginTop: 24 },
  enteteSection: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  ligneHistorique: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: C.line,
    minHeight: 46,
  },
  histoBouton: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  histoRetirer: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  grilleRoles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pastilleRole: {
    backgroundColor: C.card,
    borderRadius: 8,
    paddingHorizontal: 14,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.line,
  },
  suggestions: { marginTop: 14 },
  ligneSuggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  fondFeuille: { flex: 1, backgroundColor: C.navy },
  feuille: {
    flex: 1,
    backgroundColor: C.bg,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
  },
  pastillesFiltre: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  champBloc: { marginTop: 24 },
  barreResultats: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: MARGE,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
