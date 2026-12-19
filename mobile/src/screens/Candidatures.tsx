import { useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import {
  ErreurApi,
  retirerCandidature,
  type StatutCandidature,
} from '../api';
import { useDonnees } from '../donnees';
import {
  dateCourte,
  heure,
  LIBELLES_STATUT,
  nomComplet,
  TONS_STATUT,
} from '../format';
import { Icon } from '../icons';
import { useNav, type EcranProps } from '../nav';
import { useSession } from '../session-context';
import { C, MARGE, OMBRE } from '../theme';
import {
  Avatar,
  Button,
  Carte,
  Chargement,
  Chip,
  Defile,
  Etiquette,
  Header,
  Logo,
  Message,
  Page,
  T,
  Vide,
} from '../ui';
import { messageErreurCandidature } from './Offre';

type FiltreStatut = 'toutes' | StatutCandidature;

const FILTRES: readonly { cle: FiltreStatut; label: string }[] = [
  { cle: 'toutes', label: 'Toutes' },
  { cle: 'soumise', label: 'Soumises' },
  { cle: 'preselectionnee', label: 'Présélectionnées' },
  { cle: 'entretien', label: 'Entretien' },
  { cle: 'acceptee', label: 'Acceptées' },
  { cle: 'refusee', label: 'Refusées' },
  { cle: 'retiree', label: 'Retirées' },
];

// ---------------------------------------------------------------- Liste des candidatures

export function ApplicationsEcran() {
  const nav = useNav();
  const { profil } = useSession();
  const { candidatures } = useDonnees();

  const [filtre, setFiltre] = useState<FiltreStatut>('toutes');
  const [rafraichissement, setRafraichissement] = useState(false);

  const filtrees = useMemo(
    () => (filtre === 'toutes' ? candidatures.liste : candidatures.liste.filter((c) => c.statut === filtre)),
    [candidatures.liste, filtre],
  );

  function actualiser() {
    setRafraichissement(true);
    candidatures.recharger();
    setTimeout(() => setRafraichissement(false), 600);
  }

  const nom = profil ? nomComplet(profil.first_name, profil.last_name) : 'ET';
  const total = candidatures.liste.length;

  return (
    <Page>
      <Header
        titre="Candidatures"
        droite={(
          <Pressable accessibilityRole="button" accessibilityLabel="Ouvrir le menu" onPress={() => nav.setMenuOuvert(true)}>
            <Avatar nom={nom} taille={38} />
          </Pressable>
        )}
      />

      <Defile
        style={{ paddingTop: 6 }}
        refreshControl={<RefreshControl refreshing={rafraichissement} onRefresh={actualiser} tintColor={C.primary} />}
      >
        <T s={22} w="sb" c={C.ink} style={{ marginBottom: 16 }} accessibilityRole="header">
          Vous avez{'\n'}
          {total} {total <= 1 ? 'candidature' : 'candidatures'} 👍
        </T>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
          style={{ marginHorizontal: -MARGE, marginBottom: 18 }}
        >
          {FILTRES.map((f) => (
            <Chip
              key={f.cle}
              label={f.label}
              actif={filtre === f.cle}
              onPress={() => setFiltre(f.cle)}
            />
          ))}
        </ScrollView>

        {candidatures.chargement && total === 0 ? (
          <Chargement libelle="Chargement des candidatures" />
        ) : candidatures.erreur && total === 0 ? (
          <View style={{ gap: 12 }}>
            <Message texte="Impossible de charger vos candidatures." erreur />
            <Button label="Réessayer" variant="outline" onPress={candidatures.recharger} />
          </View>
        ) : filtrees.length === 0 ? (
          <Vide
            titre={filtre === 'toutes' ? 'Aucune candidature pour le moment' : 'Aucune candidature dans cette catégorie'}
            texte={filtre === 'toutes'
              ? 'Parcourez les offres de stage pour soumettre votre première candidature.'
              : 'Changez de filtre pour consulter vos autres candidatures.'}
            action={filtre === 'toutes'
              ? <Button label="Voir les offres" variant="outline" onPress={() => nav.reset('home')} />
              : undefined}
          />
        ) : (
          <View style={{ gap: 12 }}>
            {filtrees.map((cand) => (
              <Carte
                key={cand.id}
                onPress={() => nav.push('applicationDetail', { candidature: cand })}
                accessibilityLabel={`${cand.offer_title}, ${cand.company_name}, ${LIBELLES_STATUT[cand.statut]}`}
                style={[styles.carteCand, OMBRE]}
              >
                <View style={styles.ligneHaut}>
                  <Logo nom={cand.company_name} taille={44} />
                  <View style={{ flex: 1, gap: 1 }}>
                    <T s={14} w="sb" c={C.ink} numberOfLines={1}>{cand.offer_title}</T>
                    <T s={12} c={C.gray} numberOfLines={1}>{cand.company_name}</T>
                  </View>
                  <View style={{ alignItems: 'flex-end', maxWidth: '38%', gap: 1 }}>
                    <T s={11} w="sb" c={C.ink}>{dateCourte(cand.soumise_le)}</T>
                    <T s={11} c={C.gray} numberOfLines={1}>{cand.offer_location}</T>
                  </View>
                </View>

                <View style={styles.ligneBas}>
                  <Etiquette label={LIBELLES_STATUT[cand.statut]} ton={TONS_STATUT[cand.statut]} />
                  <T s={11} w="sb" c={C.ink}>Stage</T>
                </View>
              </Carte>
            ))}
          </View>
        )}
      </Defile>
    </Page>
  );
}

// ---------------------------------------------------------------- Détail et suivi

type EtapeChrono = {
  id: string;
  titre: string;
  sousTitre: string;
  note?: string;
  type: 'futur' | 'courant' | 'passe' | 'clos';
};

export function ApplicationDetailEcran({ params }: EcranProps<'applicationDetail'>) {
  const nav = useNav();
  const { access, gererExpiration } = useSession();
  const { candidatures } = useDonnees();

  const cand = candidatures.liste.find((c) => c.id === params.candidature.id) ?? params.candidature;
  const [retraitEnCours, setRetraitEnCours] = useState(false);
  const [erreur, setErreur] = useState('');

  const enCours = cand.statut === 'soumise' || cand.statut === 'preselectionnee' || cand.statut === 'entretien';

  const etapes = useMemo<EtapeChrono[]>(() => {
    const liste: EtapeChrono[] = [];
    if (enCours) {
      liste.push({
        id: 'decision',
        titre: 'Décision finale',
        sousTitre: 'Pas encore',
        type: 'futur',
      });
    }

    const historique = [...(cand.historique_etapes ?? [])].sort(
      (a, b) => new Date(b.cree_le).getTime() - new Date(a.cree_le).getTime(),
    );

    if (historique.length > 0) {
      historique.forEach((e, idx) => {
        const date = `${dateCourte(e.cree_le)}   ${heure(e.cree_le)}`.trim();
        const estClotureNegative = e.nouveau_statut === 'refusee' || e.nouveau_statut === 'retiree';
        let typeEtape: EtapeChrono['type'] = 'passe';
        if (estClotureNegative) {
          typeEtape = 'clos';
        } else if (idx === 0 && enCours) {
          typeEtape = 'courant';
        }
        liste.push({
          id: `etape-${e.id}`,
          titre: LIBELLES_STATUT[e.nouveau_statut] ?? e.nouveau_statut,
          sousTitre: date,
          ...(e.note ? { note: e.note } : {}),
          type: typeEtape,
        });
      });
    }

    const aSoumission = historique.some((e) => e.nouveau_statut === 'soumise');
    if (!aSoumission) {
      liste.push({
        id: 'soumission',
        titre: 'Candidature envoyée',
        sousTitre: `${dateCourte(cand.soumise_le)}   ${heure(cand.soumise_le)}`.trim(),
        type: historique.length === 0 && enCours ? 'courant' : 'passe',
      });
    }
    return liste;
  }, [cand, enCours]);

  async function executerRetrait() {
    if (!access || retraitEnCours) return;
    setRetraitEnCours(true);
    setErreur('');
    try {
      await retirerCandidature(access, cand.id);
      candidatures.recharger();
      nav.pop();
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return;
      }
      setErreur(messageErreurCandidature(cause));
    } finally {
      setRetraitEnCours(false);
    }
  }

  function confirmerRetrait() {
    Alert.alert(
      'Retirer cette candidature ?',
      'Vous ne pourrez pas postuler à nouveau à cette offre.',
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Retirer', style: 'destructive', onPress: () => void executerRetrait() },
      ],
      { cancelable: true },
    );
  }

  const tailleKo = Math.max(1, Math.round(cand.cv_taille / 1024));

  return (
    <Page>
      <Header titre="Suivi de la candidature" fond={C.card} />

      <View style={styles.recap}>
        <Logo nom={cand.company_name} taille={44} />
        <View style={{ flex: 1, gap: 1 }}>
          <T s={14} w="sb" c={C.ink} numberOfLines={1}>{cand.offer_title}</T>
          <T s={12} c={C.gray} numberOfLines={1}>{cand.company_name}</T>
        </View>
        <View style={{ alignItems: 'flex-end', maxWidth: '38%', gap: 1 }}>
          <T s={11} w="sb" c={C.ink}>{dateCourte(cand.soumise_le)}</T>
          <T s={11} c={C.gray} numberOfLines={1}>{cand.offer_location}</T>
        </View>
      </View>

      <Defile style={{ paddingTop: 22 }}>
        <T s={16} w="sb" c={C.ink} style={{ marginBottom: 20 }} accessibilityRole="header">
          Suivi de la candidature
        </T>

        <View>
          {etapes.map((etape, idx) => {
            const dernier = idx === etapes.length - 1;
            const pointille = etape.type === 'futur';
            return (
              <View key={etape.id} style={styles.ligneChrono}>
                <View style={styles.colNoeud}>
                  {etape.type === 'futur' ? (
                    <View style={styles.noeudFutur}>
                      <Icon name="briefcase" color={C.grayMid} size={13} />
                    </View>
                  ) : etape.type === 'courant' ? (
                    <View style={styles.noeudCourant}>
                      <View style={styles.pointCourant} />
                    </View>
                  ) : etape.type === 'clos' ? (
                    <View style={styles.noeudClos}>
                      <Icon name="close" color="#FFFFFF" size={12} stroke={2.4} />
                    </View>
                  ) : (
                    <View style={styles.noeudPasse}>
                      <Icon name="check" color="#FFFFFF" size={12} stroke={2.4} />
                    </View>
                  )}
                  {!dernier ? (
                    <View
                      style={[
                        styles.traitChrono,
                        pointille ? styles.traitFutur : styles.traitActif,
                      ]}
                    />
                  ) : null}
                </View>

                <View style={[styles.corpsChrono, !dernier && { paddingBottom: 24 }]}>
                  <T s={14} w="m" c={etape.type === 'futur' ? C.gray : C.ink}>{etape.titre}</T>
                  <T s={11} c={C.gray} style={{ marginTop: 2 }}>{etape.sousTitre}</T>
                  {etape.note ? (
                    <T s={12} c={C.gray} style={{ marginTop: 6 }}>{etape.note}</T>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.sectionDoc}>
          <T s={14} w="sb" c={C.ink} style={{ marginBottom: 10 }}>CV transmis</T>
          <Carte style={[styles.carteDoc, OMBRE]}>
            <View style={styles.badgePdf}>
              <T s={10} w="b" c="#FFFFFF">PDF</T>
            </View>
            <View style={{ flex: 1 }}>
              <T s={13} w="m" c={C.ink} numberOfLines={1}>{cand.cv_nom_original}</T>
              <T s={11} c={C.gray}>{tailleKo} Ko</T>
            </View>
          </Carte>
        </View>

        {cand.message_motivation ? (
          <View style={styles.sectionDoc}>
            <T s={14} w="sb" c={C.ink} style={{ marginBottom: 10 }}>Message de motivation</T>
            <Carte style={OMBRE}>
              <T s={13} c={C.gray} style={{ lineHeight: 21 }}>{cand.message_motivation}</T>
            </Carte>
          </View>
        ) : null}

        {erreur ? <View style={{ marginTop: 16 }}><Message texte={erreur} erreur /></View> : null}

        {enCours ? (
          <View style={{ marginTop: 24 }}>
            <Button
              label={retraitEnCours ? 'Retrait…' : 'Retirer la candidature'}
              variant="danger"
              loading={retraitEnCours}
              onPress={confirmerRetrait}
            />
          </View>
        ) : null}
      </Defile>
    </Page>
  );
}

const styles = StyleSheet.create({
  chips: { paddingHorizontal: MARGE, gap: 8 },
  carteCand: { gap: 12 },
  ligneHaut: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ligneBas: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recap: {
    backgroundColor: C.card,
    paddingHorizontal: MARGE,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  ligneChrono: { flexDirection: 'row', alignItems: 'stretch', gap: 16 },
  colNoeud: { width: 26, alignItems: 'center' },
  noeudFutur: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: C.field,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noeudCourant: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: C.primary,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointCourant: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.primary },
  noeudPasse: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noeudClos: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  traitChrono: { flex: 1, width: 2, marginVertical: 4 },
  traitActif: { backgroundColor: C.primary },
  traitFutur: { backgroundColor: C.line },
  corpsChrono: { flex: 1, paddingTop: 1 },
  sectionDoc: { marginTop: 22 },
  carteDoc: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badgePdf: { backgroundColor: C.danger, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5 },
});
