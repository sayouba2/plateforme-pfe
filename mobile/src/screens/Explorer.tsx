import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { consulterOffre, listerOffres, type OffreCatalogue } from '../api';
import { useDonnees } from '../donnees';
import { dateCourte, nomComplet } from '../format';
import { useChargeur } from '../hooks';
import { Icon } from '../icons';
import { useNav, type EcranProps } from '../nav';
import { useSession } from '../session-context';
import { C, MARGE, OMBRE } from '../theme';
import {
  Avatar,
  BarreOnglets,
  Button,
  Carte,
  Chargement,
  Chip,
  Defile,
  Etiquette,
  Header,
  LigneOffre,
  Logo,
  Page,
  Section,
  T,
  TuileOffre,
  Vide,
} from '../ui';

const PASTELS = [
  { fond: '#F1E8FF', icone: '#7048E8' },
  { fond: '#E6F4FF', icone: '#1C7ED6' },
  { fond: '#FFEBF4', icone: '#D6336C' },
  { fond: '#E6FAF0', icone: '#12A36A' },
  { fond: '#FFF3E0', icone: '#E8590C' },
  { fond: '#E8EFF7', icone: '#356899' },
] as const;

function estCloturee(deadline: string): boolean {
  const finJournee = /^\d{4}-\d{2}-\d{2}$/.test(deadline)
    ? `${deadline}T23:59:59.999Z`
    : deadline;
  const d = new Date(finJournee);
  return !Number.isNaN(d.getTime()) && d.getTime() < Date.now();
}

// ---------------------------------------------------------------- Enregistrées

export function SavedEcran() {
  const nav = useNav();
  const { profil } = useSession();
  const { offres, candidatures, sauvegardes } = useDonnees();
  const [secteurActif, setSecteurActif] = useState('Toutes');

  const { trouver, memoriser } = offres;
  const idsCles = sauvegardes.ids.join(',');
  const chargerManquantes = useCallback(async (access: string) => {
    const ids = idsCles ? idsCles.split(',').map(Number).filter((n) => n > 0) : [];
    const manquants = ids.filter((id) => !trouver(id));
    if (manquants.length === 0) return [] as OffreCatalogue[];
    const resultats = await Promise.allSettled(manquants.map((id) => consulterOffre(access, id)));
    const recuperees: OffreCatalogue[] = [];
    for (const res of resultats) {
      if (res.status === 'fulfilled') recuperees.push(res.value);
    }
    if (recuperees.length > 0) memoriser(recuperees);
    return recuperees;
  }, [idsCles, trouver, memoriser]);

  const { donnees: chargees, chargement } = useChargeur(chargerManquantes);

  const resolues = useMemo(() => {
    const extra = new Map((chargees ?? []).map((o) => [o.id, o]));
    const resultat: OffreCatalogue[] = [];
    for (const id of sauvegardes.ids) {
      const o = offres.trouver(id) ?? extra.get(id);
      if (o) resultat.push(o);
    }
    return resultat;
  }, [sauvegardes.ids, offres, chargees]);

  const secteurs = useMemo(() => {
    const set = new Set<string>();
    for (const o of resolues) {
      if (o.company_sector.trim()) set.add(o.company_sector.trim());
    }
    return ['Toutes', ...Array.from(set)];
  }, [resolues]);

  const filtreActif = secteurs.includes(secteurActif) ? secteurActif : 'Toutes';
  const filtrees = filtreActif === 'Toutes'
    ? resolues
    : resolues.filter((o) => o.company_sector.trim() === filtreActif);

  const postulees = useMemo(() => new Set(candidatures.liste.map((c) => c.offer_id)), [candidatures.liste]);
  const nom = profil ? nomComplet(profil.first_name, profil.last_name) : 'ET';

  return (
    <Page>
      <Header
        titre="Enregistrées"
        onBack={() => nav.reset('home')}
        droite={(
          <Pressable accessibilityRole="button" accessibilityLabel="Ouvrir le menu" onPress={() => nav.setMenuOuvert(true)}>
            <Avatar nom={nom} taille={38} />
          </Pressable>
        )}
      />
      <Defile style={{ paddingTop: 6 }}>
        <T s={22} w="sb" c={C.ink} style={{ marginBottom: 16 }} accessibilityRole="header">
          Vous avez enregistré{'\n'}
          {resolues.length} {resolues.length <= 1 ? 'offre' : 'offres'} 👍
        </T>

        {secteurs.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
            style={{ marginHorizontal: -MARGE, marginBottom: 18 }}
          >
            {secteurs.map((sec) => (
              <Chip
                key={sec}
                label={sec}
                actif={filtreActif === sec}
                onPress={() => setSecteurActif(sec)}
              />
            ))}
          </ScrollView>
        ) : null}

        {chargement && resolues.length === 0 && sauvegardes.ids.length > 0 ? (
          <Chargement libelle="Chargement des offres enregistrées" />
        ) : filtrees.length === 0 ? (
          <Vide
            titre="Aucune offre enregistrée"
            texte="Touchez le marque-page d’une offre pour la retrouver ici."
            action={<Button label="Parcourir les offres" variant="outline" onPress={() => nav.reset('home')} />}
          />
        ) : (
          <View style={{ gap: 12 }}>
            {filtrees.map((offre) => {
              const dejaPostulee = postulees.has(offre.id);
              const close = estCloturee(offre.application_deadline);
              const etiquette = dejaPostulee
                ? { label: 'Postulée', ton: 'primary' as const }
                : close
                  ? { label: 'Clôturée', ton: 'danger' as const }
                  : { label: 'Ouverte', ton: 'success' as const };
              return (
                <LigneOffre
                  key={offre.id}
                  offre={offre}
                  onPress={() => nav.push('job', { offre })}
                  pied={(
                    <View style={styles.piedCarte}>
                      <Etiquette label={etiquette.label} ton={etiquette.ton} />
                      <T s={11} w="sb" c={C.ink}>Stage</T>
                    </View>
                  )}
                />
              );
            })}
          </View>
        )}
      </Defile>
      <BarreOnglets actif="saved" />
    </Page>
  );
}

// ---------------------------------------------------------------- Catégories

export function CategoriesEcran() {
  const nav = useNav();
  const { offres } = useDonnees();

  const secteurs = useMemo(() => {
    const comptes = new Map<string, number>();
    for (const o of offres.liste) {
      const s = o.company_sector.trim();
      if (s) comptes.set(s, (comptes.get(s) ?? 0) + 1);
    }
    return Array.from(comptes.entries())
      .map(([nom, count]) => ({ nom, count }))
      .sort((a, b) => b.count - a.count);
  }, [offres.liste]);

  const entreprises = useMemo(() => {
    const comptes = new Map<string, number>();
    for (const o of offres.liste) {
      const e = o.company_name.trim();
      if (e) comptes.set(e, (comptes.get(e) ?? 0) + 1);
    }
    return Array.from(comptes.entries())
      .map(([nom, count]) => ({ nom, count }))
      .sort((a, b) => b.count - a.count);
  }, [offres.liste]);

  const populaires = secteurs.slice(0, 4);
  const tendances = secteurs.slice(4, 8);

  return (
    <Page>
      <Header titre="Catégories" onBack={() => nav.reset('home')} />
      <Defile style={{ paddingTop: 8 }}>
        {offres.chargement && offres.liste.length === 0 ? (
          <Chargement libelle="Chargement des catégories" />
        ) : secteurs.length === 0 && entreprises.length === 0 ? (
          <Vide
            titre="Aucune catégorie disponible"
            texte="Les secteurs apparaîtront dès que des offres seront publiées."
          />
        ) : (
          <>
            {populaires.length > 0 ? (
              <Section titre="Populaires" style={{ marginBottom: 24 }}>
                <View style={styles.grille2}>
                  {populaires.map((sec, idx) => {
                    const p = PASTELS[idx % PASTELS.length] ?? PASTELS[0];
                    return (
                      <Pressable
                        key={sec.nom}
                        accessibilityRole="button"
                        accessibilityLabel={`${sec.nom}, ${sec.count} offres`}
                        onPress={() => nav.push('category', { secteur: sec.nom })}
                        style={({ pressed }) => [styles.tuileCat, pressed && { opacity: 0.85 }]}
                      >
                        <View style={[styles.iconeCat, { backgroundColor: p.fond }]}>
                          <Icon name="briefcase" color={p.icone} size={22} />
                        </View>
                        <T s={13} w="sb" c={C.ink} numberOfLines={1} style={{ textAlign: 'center' }}>{sec.nom}</T>
                        <T s={11} c={C.gray}>{sec.count} {sec.count <= 1 ? 'offre' : 'offres'}</T>
                      </Pressable>
                    );
                  })}
                </View>
              </Section>
            ) : null}

            {tendances.length > 0 ? (
              <Section titre="Tendances" style={{ marginBottom: 24 }}>
                <View style={styles.grille2}>
                  {tendances.map((sec, idx) => {
                    const p = PASTELS[(idx + 2) % PASTELS.length] ?? PASTELS[0];
                    return (
                      <Pressable
                        key={sec.nom}
                        accessibilityRole="button"
                        accessibilityLabel={`${sec.nom}, ${sec.count} offres`}
                        onPress={() => nav.push('category', { secteur: sec.nom })}
                        style={({ pressed }) => [styles.tuileCat, pressed && { opacity: 0.85 }]}
                      >
                        <View style={[styles.iconeCat, { backgroundColor: p.fond }]}>
                          <Icon name="briefcase" color={p.icone} size={22} />
                        </View>
                        <T s={13} w="sb" c={C.ink} numberOfLines={1} style={{ textAlign: 'center' }}>{sec.nom}</T>
                        <T s={11} c={C.gray}>{sec.count} {sec.count <= 1 ? 'offre' : 'offres'}</T>
                      </Pressable>
                    );
                  })}
                </View>
              </Section>
            ) : null}

            {entreprises.length > 0 ? (
              <Section
                titre="Entreprises"
                onVoirTout={() => nav.push('companies')}
              >
                <View style={styles.grille3}>
                  {entreprises.slice(0, 6).map((ent) => (
                    <Pressable
                      key={ent.nom}
                      accessibilityRole="button"
                      accessibilityLabel={`Voir les offres de ${ent.nom}`}
                      onPress={() => nav.push('company', { nom: ent.nom })}
                      style={({ pressed }) => [styles.tuileEnt, pressed && { opacity: 0.85 }]}
                    >
                      <Logo nom={ent.nom} taille={42} />
                      <T s={12} w="m" c={C.ink} numberOfLines={1} style={{ textAlign: 'center' }}>{ent.nom}</T>
                    </Pressable>
                  ))}
                </View>
              </Section>
            ) : null}
          </>
        )}
      </Defile>
      <BarreOnglets actif="categories" />
    </Page>
  );
}

// ---------------------------------------------------------------- Entreprises

export function CompaniesEcran() {
  const nav = useNav();
  const { offres } = useDonnees();

  const entreprises = useMemo(() => {
    const comptes = new Map<string, number>();
    for (const o of offres.liste) {
      const e = o.company_name.trim();
      if (e) comptes.set(e, (comptes.get(e) ?? 0) + 1);
    }
    return Array.from(comptes.entries())
      .map(([nom, count]) => ({ nom, count }))
      .sort((a, b) => b.count - a.count);
  }, [offres.liste]);

  const populaires = entreprises.slice(0, 6);
  const tendances = entreprises.slice(6);

  return (
    <Page>
      <Header titre="Entreprises" />
      <Defile style={{ paddingTop: 8 }}>
        {entreprises.length === 0 ? (
          <Vide titre="Aucune entreprise disponible" texte="Les entreprises apparaîtront avec les offres publiées." />
        ) : (
          <>
            <Section titre="Populaires" style={{ marginBottom: 24 }}>
              <View style={styles.grille3}>
                {populaires.map((ent) => (
                  <Pressable
                    key={ent.nom}
                    accessibilityRole="button"
                    onPress={() => nav.push('company', { nom: ent.nom })}
                    style={({ pressed }) => [styles.tuileEnt, pressed && { opacity: 0.85 }]}
                  >
                    <Logo nom={ent.nom} taille={44} />
                    <T s={12} w="m" c={C.ink} numberOfLines={1} style={{ textAlign: 'center' }}>{ent.nom}</T>
                  </Pressable>
                ))}
              </View>
            </Section>

            {tendances.length > 0 ? (
              <Section titre="Tendances">
                <View style={styles.grille3}>
                  {tendances.map((ent) => (
                    <Pressable
                      key={ent.nom}
                      accessibilityRole="button"
                      onPress={() => nav.push('company', { nom: ent.nom })}
                      style={({ pressed }) => [styles.tuileEnt, pressed && { opacity: 0.85 }]}
                    >
                      <Logo nom={ent.nom} taille={44} />
                      <T s={12} w="m" c={C.ink} numberOfLines={1} style={{ textAlign: 'center' }}>{ent.nom}</T>
                    </Pressable>
                  ))}
                </View>
              </Section>
            ) : null}
          </>
        )}
      </Defile>
    </Page>
  );
}

// ---------------------------------------------------------------- Offres d'une entreprise

export function CompanyEcran({ params }: EcranProps<'company'>) {
  const nav = useNav();
  const { offres } = useDonnees();

  const { memoriser } = offres;
  const charger = useCallback(async (access: string) => {
    const res = await listerOffres(access, { q: params.nom });
    memoriser(res.results);
    return res.results.filter((o) => o.company_name === params.nom);
  }, [params.nom, memoriser]);

  const { donnees, chargement } = useChargeur(charger);

  const liste = useMemo(() => {
    const map = new Map<number, OffreCatalogue>();
    for (const o of offres.liste) {
      if (o.company_name === params.nom) map.set(o.id, o);
    }
    for (const o of donnees ?? []) map.set(o.id, o);
    return Array.from(map.values());
  }, [offres.liste, donnees, params.nom]);

  const secteur = liste[0]?.company_sector || '—';

  return (
    <Page>
      <Header titre={`Offres ${params.nom}`} />
      <Defile style={{ paddingTop: 4 }}>
        <View style={styles.bandeauEntreprise}>
          <View style={styles.statEnt}>
            <T s={11} c={C.gray}>Ouvertes</T>
            <T s={15} w="sb" c={C.ink}>{liste.length}</T>
          </View>
          <View style={styles.centreEnt}>
            <Logo nom={params.nom} taille={56} />
            <T s={14} w="sb" c={C.ink} style={{ marginTop: 6 }} numberOfLines={1}>{params.nom}</T>
          </View>
          <View style={styles.statEnt}>
            <T s={11} c={C.gray}>Secteur</T>
            <T s={13} w="sb" c={C.ink} numberOfLines={1}>{secteur}</T>
          </View>
        </View>

        {chargement && liste.length === 0 ? (
          <Chargement libelle="Chargement des offres de l'entreprise" />
        ) : liste.length === 0 ? (
          <Vide titre="Aucune offre ouverte" texte={`Aucune offre active trouvée pour ${params.nom}.`} />
        ) : (
          <>
            {liste.length >= 2 ? (
              <Section titre="Offres à la une" style={{ marginBottom: 22 }}>
                <View style={styles.grille2}>
                  {liste.slice(0, 2).map((o) => (
                    <View key={o.id} style={styles.col2}>
                      <TuileOffre
                        nom={o.company_name}
                        titre={o.title}
                        soustitre={o.company_name}
                        prix={dateCourte(o.start_date)}
                        onPress={() => nav.push('job', { offre: o })}
                      />
                    </View>
                  ))}
                </View>
              </Section>
            ) : null}

            <Section titre="Toutes les offres">
              <View style={{ gap: 12 }}>
                {liste.map((o) => (
                  <LigneOffre key={o.id} offre={o} onPress={() => nav.push('job', { offre: o })} />
                ))}
              </View>
            </Section>
          </>
        )}
      </Defile>
    </Page>
  );
}

// ---------------------------------------------------------------- Offres d'une catégorie

export function CategoryEcran({ params }: EcranProps<'category'>) {
  const nav = useNav();
  const { offres } = useDonnees();

  const liste = useMemo(
    () => offres.liste.filter((o) => o.company_sector.trim() === params.secteur),
    [offres.liste, params.secteur],
  );
  const nbEntreprises = useMemo(() => new Set(liste.map((o) => o.company_name)).size, [liste]);

  return (
    <Page>
      <Header titre={`Offres ${params.secteur}`} />
      <Defile style={{ paddingTop: 6 }}>
        <Carte style={styles.bandeauCat}>
          <View style={[styles.iconeCatLarge, { backgroundColor: '#FFF0D6' }]}>
            <Icon name="briefcase" color="#C77A12" size={26} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={styles.metaCat}>
              <T s={12} w="sb" c={C.primary}>{liste.length} {liste.length <= 1 ? 'offre' : 'offres'}</T>
              <T s={12} c={C.gray}>{nbEntreprises} {nbEntreprises <= 1 ? 'entreprise' : 'entreprises'}</T>
            </View>
            <T s={12} c={C.gray}>Toutes les offres de stage et PFE du secteur {params.secteur}.</T>
          </View>
        </Carte>

        {liste.length === 0 ? (
          <Vide titre="Aucune offre dans ce secteur" texte="Chargez plus d’offres ou explorez d’autres secteurs." />
        ) : (
          <>
            {liste.length >= 2 ? (
              <Section titre="À la une" style={{ marginTop: 22, marginBottom: 22 }}>
                <View style={styles.grille2}>
                  {liste.slice(0, 2).map((o) => (
                    <View key={o.id} style={styles.col2}>
                      <TuileOffre
                        nom={o.company_name}
                        titre={o.title}
                        soustitre={o.company_name}
                        prix={dateCourte(o.start_date)}
                        onPress={() => nav.push('job', { offre: o })}
                      />
                    </View>
                  ))}
                </View>
              </Section>
            ) : null}

            <Section titre="Offres" style={{ marginTop: liste.length < 2 ? 22 : 0 }}>
              <View style={{ gap: 12 }}>
                {liste.map((o) => (
                  <LigneOffre key={o.id} offre={o} onPress={() => nav.push('job', { offre: o })} />
                ))}
              </View>
            </Section>
          </>
        )}

        {offres.aPlus ? (
          <Button
            label={offres.chargement ? 'Chargement…' : 'Afficher plus'}
            variant="outline"
            loading={offres.chargement}
            onPress={offres.chargerPlus}
            style={{ marginTop: 18 }}
          />
        ) : null}
      </Defile>
    </Page>
  );
}

const styles = StyleSheet.create({
  chips: { paddingHorizontal: MARGE, gap: 8 },
  piedCarte: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 2 },
  grille2: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  col2: { width: '48%' },
  tuileCat: {
    width: '48%',
    backgroundColor: C.card,
    borderRadius: 14,
    paddingVertical: 18,
    paddingHorizontal: 12,
    alignItems: 'center',
    gap: 6,
    ...OMBRE,
  },
  iconeCat: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  grille3: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tuileEnt: {
    width: '31%',
    backgroundColor: C.card,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 8,
    ...OMBRE,
  },
  bandeauEntreprise: {
    backgroundColor: C.card,
    borderRadius: 14,
    paddingVertical: 18,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
    ...OMBRE,
  },
  statEnt: { flex: 1, alignItems: 'center', gap: 2 },
  centreEnt: { flex: 1.2, alignItems: 'center' },
  bandeauCat: { flexDirection: 'row', alignItems: 'center', gap: 14, ...OMBRE },
  iconeCatLarge: { width: 58, height: 58, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  metaCat: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
