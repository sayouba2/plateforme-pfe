import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import successDone from '../../assets/illustrations/success-done.png';
import {
  consulterProfilAcademique,
  ErreurApi,
  postulerOffre,
  type OffreCatalogue,
} from '../api';
import { useDonnees } from '../donnees';
import { dateCourte, dateLongue, nomComplet } from '../format';
import { useChargeur } from '../hooks';
import { Icon } from '../icons';
import { useNav, type EcranProps } from '../nav';
import { useSession } from '../session-context';
import { C, MARGE, OMBRE } from '../theme';
import {
  Avatar,
  BoutonSauvegarde,
  Button,
  Carte,
  Defile,
  Header,
  Input,
  Logo,
  Message,
  Motif,
  Page,
  Pied,
  T,
  Tag,
  Vide,
} from '../ui';

const MAX_CV_OCTETS = 5 * 1024 * 1024;
type OngletDetail = 'description' | 'prerequis' | 'apropos' | 'avis';

const ONGLETS_DETAIL: readonly { cle: OngletDetail; label: string }[] = [
  { cle: 'description', label: 'Description' },
  { cle: 'prerequis', label: 'Prérequis' },
  { cle: 'apropos', label: 'À propos' },
  { cle: 'avis', label: 'Avis' },
];

export function messageErreurCandidature(cause: unknown): string {
  if (cause instanceof ErreurApi) {
    if (cause.code === 'APPLICATION_ALREADY_EXISTS') {
      return 'Vous avez déjà soumis une candidature pour cette offre.';
    }
    if (cause.code === 'MAX_ACTIVE_APPLICATIONS') {
      return 'Vous avez atteint le plafond de 10 candidatures en cours.';
    }
    if (cause.code === 'INVALID_CV_FILE') {
      return 'Le CV doit être un document PDF valide de 5 Mo maximum.';
    }
    if (cause.code === 'INVALID_STATE') {
      return 'Seule une candidature en cours de traitement peut être retirée.';
    }
    if (cause.statut === 404) {
      return 'Cette offre n’est plus ouverte aux candidatures.';
    }
  }
  return 'L’opération a échoué. Réessayez dans un instant.';
}

function RecapOffre({ offre }: { offre: OffreCatalogue }) {
  return (
    <View style={styles.recap}>
      <Logo nom={offre.company_name} taille={44} />
      <View style={{ flex: 1, gap: 1 }}>
        <T s={14} w="sb" c={C.ink} numberOfLines={1}>{offre.title}</T>
        <T s={12} c={C.gray} numberOfLines={1}>{offre.company_name}</T>
      </View>
      <View style={{ alignItems: 'flex-end', maxWidth: '38%', gap: 1 }}>
        <T s={12} w="sb" c={C.ink} numberOfLines={1}>{dateCourte(offre.start_date)}</T>
        <T s={11} c={C.gray} numberOfLines={1}>{offre.location}</T>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- Détail d'offre

export function JobEcran({ params }: EcranProps<'job'>) {
  const nav = useNav();
  const { top } = useSafeAreaInsets();
  const { sauvegardes, candidatures, consultees } = useDonnees();
  const [onglet, setOnglet] = useState<OngletDetail>('description');

  const { offre } = params;
  const marquer = consultees.marquer;

  useEffect(() => {
    marquer(offre);
  }, [marquer, offre]);

  const candidatureExistante = useMemo(
    () => candidatures.liste.find((c) => c.offer_id === offre.id),
    [candidatures.liste, offre.id],
  );

  const [maintenant] = useState(() => Date.now());

  const cloturee = useMemo(() => {
    const finJournee = /^\d{4}-\d{2}-\d{2}$/.test(offre.application_deadline)
      ? `${offre.application_deadline}T23:59:59.999Z`
      : offre.application_deadline;
    const d = new Date(finJournee);
    return !Number.isNaN(d.getTime()) && d.getTime() < maintenant;
  }, [offre.application_deadline, maintenant]);

  const prerequis = useMemo(() => {
    return offre.skills
      .split(/[\n,;•]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [offre.skills]);

  const sauvee = sauvegardes.estSauvee(offre.id);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={[styles.hero, { paddingTop: top + 6 }]}>
        <Motif />
        <View style={styles.heroBarre}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retour"
            hitSlop={8}
            onPress={nav.pop}
            style={styles.heroBouton}
          >
            <Icon name="back" color="#FFFFFF" size={24} stroke={1.8} />
          </Pressable>
          <BoutonSauvegarde
            sauvee={sauvee}
            couleur="#FFFFFF"
            size={22}
            onPress={() => sauvegardes.basculer(offre)}
          />
        </View>

        <View style={styles.heroCentre}>
          <Logo nom={offre.company_name} taille={66} blanc />
          <T s={18} w="sb" c="#FFFFFF" style={{ textAlign: 'center', marginTop: 12 }} accessibilityRole="header">
            {offre.title}
          </T>
          <T s={13} c="rgba(255,255,255,0.78)" style={{ textAlign: 'center', marginTop: 2 }}>
            {offre.company_name}
          </T>

          <View style={styles.heroTags}>
            {offre.company_sector ? <Tag label={offre.company_sector} /> : null}
            <Tag label="Stage" />
            {offre.location ? <Tag label={offre.location} /> : null}
          </View>
        </View>

        <View style={styles.heroBas}>
          <T s={13} w="sb" c="#FFFFFF">Début {dateLongue(offre.start_date)}</T>
          <T s={13} w="sb" c="#FFFFFF" numberOfLines={1} style={{ maxWidth: '48%' }}>
            {offre.location}
          </T>
        </View>
      </View>

      <View style={styles.barreOngletsDetail} accessibilityRole="tablist">
        {ONGLETS_DETAIL.map((tab) => {
          const actif = onglet === tab.cle;
          return (
            <Pressable
              key={tab.cle}
              accessibilityRole="tab"
              accessibilityState={{ selected: actif }}
              onPress={() => setOnglet(tab.cle)}
              style={styles.ongletDetail}
            >
              <T s={13} w={actif ? 'sb' : 'r'} c={actif ? C.ink : C.gray}>{tab.label}</T>
            </Pressable>
          );
        })}
      </View>

      <Defile style={{ paddingTop: 14 }}>
        {onglet === 'description' ? (
          <T s={13} c={C.gray} style={{ lineHeight: 22 }}>
            {offre.description}
          </T>
        ) : null}

        {onglet === 'prerequis' ? (
          prerequis.length === 0 ? (
            <Vide titre="Aucun prérequis précisé" texte="Consultez la description pour plus de détails." />
          ) : (
            <View style={{ gap: 10 }}>
              <T s={14} w="sb" c={C.ink} style={{ marginBottom: 2 }}>Compétences recherchées</T>
              {prerequis.map((item) => (
                <View key={item} style={styles.puceLigne}>
                  <View style={styles.pucePoint} />
                  <T s={13} c={C.gray} style={{ flex: 1, lineHeight: 21 }}>{item}</T>
                </View>
              ))}
            </View>
          )
        ) : null}

        {onglet === 'apropos' ? (
          <Carte style={{ gap: 12, ...OMBRE }}>
            <LigneInfo label="Entreprise" valeur={offre.company_name} />
            <LigneInfo label="Secteur" valeur={offre.company_sector || '—'} />
            <LigneInfo label="Ville" valeur={offre.company_city || offre.location} />
            <LigneInfo label="Date de début" valeur={dateLongue(offre.start_date)} />
            <LigneInfo label="Date limite" valeur={dateLongue(offre.application_deadline)} dernier />
          </Carte>
        ) : null}

        {onglet === 'avis' ? (
          <Vide
            titre="Aucun avis pour le moment"
            texte="Les avis étudiants sur les entreprises ne sont pas encore disponibles."
          />
        ) : null}
      </Defile>

      <Pied>
        {candidatureExistante ? (
          <Button
            label="Suivre ma candidature"
            onPress={() => nav.push('applicationDetail', { candidature: candidatureExistante })}
          />
        ) : cloturee ? (
          <Button label="Candidatures closes" disabled onPress={() => undefined} />
        ) : (
          <Button label="Postuler" onPress={() => nav.push('apply', { offre })} />
        )}
      </Pied>
    </View>
  );
}

function LigneInfo({ label, valeur, dernier = false }: { label: string; valeur: string; dernier?: boolean }) {
  return (
    <View style={[styles.ligneInfo, !dernier && styles.ligneInfoBord]}>
      <T s={12} c={C.gray}>{label}</T>
      <T s={13} w="m" c={C.ink} style={{ flex: 1, textAlign: 'right' }}>{valeur}</T>
    </View>
  );
}

// ---------------------------------------------------------------- Postuler

export function ApplyEcran({ params }: EcranProps<'apply'>) {
  const nav = useNav();
  const { profil, access, gererExpiration } = useSession();
  const { cv, candidatures } = useDonnees();

  const [motivation, setMotivation] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const chargerAcad = useCallback((jeton: string) => consulterProfilAcademique(jeton), []);
  const { donnees: acad } = useChargeur(chargerAcad);

  async function choisirPdf() {
    setErreur('');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const fichier = res.assets[0];
      if (fichier.size !== undefined && fichier.size > MAX_CV_OCTETS) {
        setErreur('Le CV dépasse la taille maximale autorisée de 5 Mo.');
        return;
      }
      cv.definir({ uri: fichier.uri, name: fichier.name || 'cv.pdf' });
    } catch {
      setErreur('Impossible d’ouvrir le sélecteur de fichiers PDF.');
    }
  }

  async function soumettre() {
    if (!access || envoi) return;
    if (!cv.fichier) {
      setErreur('Veuillez sélectionner votre CV au format PDF avant de postuler.');
      return;
    }
    setEnvoi(true);
    setErreur('');
    try {
      await postulerOffre(access, params.offre.id, cv.fichier, motivation);
      candidatures.recharger();
      nav.replace('applySuccess', { offre: params.offre });
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return;
      }
      setErreur(messageErreurCandidature(cause));
    } finally {
      setEnvoi(false);
    }
  }

  const nom = profil ? nomComplet(profil.first_name, profil.last_name) : 'Étudiant';
  const sousTitreProfil = acad?.filiere ? `Étudiant · ${acad.filiere}` : 'Étudiant';

  return (
    <Page>
      <Header titre="Postuler" fond={C.card} />
      <RecapOffre offre={params.offre} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={{ paddingTop: 20 }}>
          <T s={15} w="sb" c={C.ink} style={{ marginBottom: 12 }}>Sélectionner un profil</T>
          <View style={styles.carteProfil}>
            <View style={styles.cocheProfil}>
              <Icon name="check" color="#FFFFFF" size={12} stroke={2.4} />
            </View>
            <Avatar nom={nom} taille={56} />
            <T s={14} w="sb" c={C.ink} style={{ marginTop: 10, textAlign: 'center' }} numberOfLines={1}>
              {nom}
            </T>
            <T s={11} c={C.gray} style={{ textAlign: 'center' }} numberOfLines={1}>
              {sousTitreProfil}
            </T>
          </View>

          <T s={15} w="sb" c={C.ink} style={{ marginTop: 24, marginBottom: 12 }}>Sélectionner un CV</T>
          <View style={{ gap: 10 }}>
            {cv.fichier ? (
              <Carte style={[styles.carteCv, OMBRE]}>
                <View style={styles.radioActif}>
                  <Icon name="check" color="#FFFFFF" size={12} stroke={2.4} />
                </View>
                <View style={styles.badgePdf}>
                  <T s={10} w="b" c="#FFFFFF">PDF</T>
                </View>
                <View style={{ flex: 1 }}>
                  <T s={13} w="sb" c={C.ink} numberOfLines={1}>{cv.fichier.name}</T>
                  <T s={11} c={C.gray}>CV sélectionné</T>
                </View>
              </Carte>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={cv.fichier ? 'Remplacer le CV PDF' : 'Ajouter un CV au format PDF'}
              disabled={envoi}
              onPress={() => void choisirPdf()}
              style={({ pressed }) => [styles.zoneAjoutCv, pressed && { opacity: 0.8 }]}
            >
              <Icon name="upload" color={C.primary} size={20} />
              <T s={13} w="m" c={C.primary}>
                {cv.fichier ? 'Remplacer le CV (PDF)' : 'Ajouter un CV (PDF · 5 Mo max)'}
              </T>
            </Pressable>
          </View>

          <View style={styles.enteteMotivation}>
            <T s={15} w="sb" c={C.ink}>Lettre de motivation</T>
            <T s={12} c={C.gray}> (facultatif)</T>
          </View>
          <Input
            placeholder="Rédigez un court message de motivation…"
            accessibilityLabel="Lettre de motivation"
            value={motivation}
            onChangeText={setMotivation}
            multiline
            maxLength={2000}
            editable={!envoi}
          />
          <T s={11} c={C.gray} style={{ textAlign: 'right', marginTop: 6 }}>
            {motivation.length} / 2000
          </T>

          {erreur ? <View style={{ marginTop: 12 }}><Message texte={erreur} erreur /></View> : null}
        </Defile>

        <Pied>
          <Button
            label={envoi ? 'Envoi en cours…' : 'Postuler'}
            loading={envoi}
            onPress={() => void soumettre()}
          />
        </Pied>
      </KeyboardAvoidingView>
    </Page>
  );
}

// ---------------------------------------------------------------- Succès

export function ApplySuccessEcran({ params }: EcranProps<'applySuccess'>) {
  const nav = useNav();

  function suivre() {
    nav.reset('home');
    nav.push('applications');
  }

  return (
    <Page fond="#FAF9FE">
      <Header titre="Confirmation" fond={C.card} onBack={() => nav.reset('home')} />
      <RecapOffre offre={params.offre} />

      <View style={styles.succesCorps}>
        <Image source={successDone} style={styles.succesImage} resizeMode="contain" accessible={false} />
        <T s={22} w="sb" c={C.ink} style={{ textAlign: 'center' }} accessibilityRole="header">
          Candidature envoyée
        </T>
        <T s={13} c={C.gray} style={styles.succesTexte}>
          Vous avez postulé avec succès à {params.offre.title} chez {params.offre.company_name}. Suivez l’avancement dans vos candidatures.
        </T>
      </View>

      <Pied>
        <View style={{ gap: 12 }}>
          <Button label="Suivre ma candidature" onPress={suivre} />
          <Button label="Parcourir les offres" variant="outline" onPress={() => nav.reset('home')} />
        </View>
      </Pied>
    </Page>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: C.primary, paddingHorizontal: MARGE, paddingBottom: 20, overflow: 'hidden' },
  heroBarre: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroBouton: { width: 40, height: 44, justifyContent: 'center' },
  heroCentre: { alignItems: 'center', marginTop: 4 },
  heroTags: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 14 },
  heroBas: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, gap: 12 },
  barreOngletsDetail: {
    flexDirection: 'row',
    backgroundColor: C.bg,
    paddingHorizontal: MARGE,
    paddingTop: 14,
    paddingBottom: 6,
    justifyContent: 'space-between',
  },
  ongletDetail: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  puceLigne: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  pucePoint: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.primary, marginTop: 8 },
  ligneInfo: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 10 },
  ligneInfoBord: { borderBottomWidth: 1, borderBottomColor: C.line },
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
  carteProfil: {
    width: 170,
    backgroundColor: C.card,
    borderRadius: 14,
    paddingVertical: 18,
    paddingHorizontal: 12,
    alignItems: 'center',
    ...OMBRE,
  },
  cocheProfil: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: C.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  carteCv: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  radioActif: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: C.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgePdf: {
    backgroundColor: C.danger,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  zoneAjoutCv: {
    minHeight: 54,
    borderRadius: 10,
    borderWidth: 1.3,
    borderStyle: 'dashed',
    borderColor: C.primary,
    backgroundColor: C.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  enteteMotivation: { flexDirection: 'row', alignItems: 'baseline', marginTop: 24, marginBottom: 10 },
  succesCorps: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  succesImage: { width: 220, height: 220, marginBottom: 12 },
  succesTexte: { textAlign: 'center', marginTop: 10, lineHeight: 21 },
});
