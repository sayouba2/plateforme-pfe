import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  type TextInput,
  View,
} from 'react-native';

import {
  consulterProfilAcademique,
  ErreurApi,
  listerMesStages,
  mettreAJourProfilAcademique,
  type ProfilAcademiqueEtudiant,
} from '../api';
import { useDonnees } from '../donnees';
import { dateCourte, nomComplet } from '../format';
import { useChargeur } from '../hooks';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { useSession } from '../session-context';
import { C, OMBRE } from '../theme';
import {
  Avatar,
  Button,
  Carte,
  Chargement,
  Defile,
  Header,
  Input,
  Lien,
  Logo,
  Message,
  Page,
  Pied,
  Section,
  T,
} from '../ui';

const MAX_CV_OCTETS = 5 * 1024 * 1024;

// ---------------------------------------------------------------- Profil

export function ProfileEcran() {
  const nav = useNav();
  const { profil } = useSession();
  const { candidatures, cv } = useDonnees();

  const chargerAcad = useCallback((access: string) => consulterProfilAcademique(access), []);
  const chargerStages = useCallback((access: string) => listerMesStages(access), []);
  const { donnees: acad } = useChargeur(chargerAcad);
  const { donnees: stagesPage } = useChargeur(chargerStages);

  const stats = useMemo(() => {
    const liste = candidatures.liste;
    const examinees = liste.filter(
      (c) => c.statut === 'preselectionnee' || c.statut === 'entretien' || c.statut === 'acceptee' || c.statut === 'refusee',
    ).length;
    const entretiens = liste.filter((c) => c.statut === 'entretien').length;
    return { postulees: liste.length, examinees, entretiens };
  }, [candidatures.liste]);

  const stageActif = stagesPage?.results[0] ?? null;
  const dernierCv = cv.fichier?.name ?? candidatures.liste[0]?.cv_nom_original ?? '';
  const nom = profil ? nomComplet(profil.first_name, profil.last_name) : 'Étudiant';
  const completude = Math.min(100, Math.max(0, acad?.completude ?? 0));
  const portfolio = acad?.url_portfolio?.trim() ?? '';
  const portfolioHttps = portfolio.startsWith('https://');

  return (
    <Page>
      <Header
        droite={<Lien label="Modifier" onPress={() => nav.push('editProfile')} couleur={C.gray} s={14} w="m" />}
      />
      <Defile style={{ paddingTop: 4 }}>
        <View style={styles.enteteProfil}>
          <Avatar nom={nom} taille={94} />
          <T s={20} w="sb" c={C.ink} style={{ marginTop: 12 }} accessibilityRole="header">
            {nom}
          </T>
          <View style={styles.sousTitreLigne}>
            <T s={12} c={C.gray}>
              {acad?.filiere ? `Étudiant · ${acad.filiere}` : 'Étudiant'}
            </T>
            <View style={styles.verifie}>
              <Icon name="check" color="#FFFFFF" size={9} stroke={2.8} />
            </View>
          </View>
        </View>

        <View style={styles.stats}>
          <View style={styles.statBloc}>
            <T s={18} w="sb" c={C.ink}>{stats.postulees}</T>
            <T s={12} c={C.gray}>Postulées</T>
          </View>
          <View style={styles.statBloc}>
            <T s={18} w="sb" c={C.ink}>{stats.examinees}</T>
            <T s={12} c={C.gray}>Examinées</T>
          </View>
          <View style={styles.statBloc}>
            <T s={18} w="sb" c={C.ink}>{stats.entretiens}</T>
            <T s={12} c={C.gray}>Entretiens</T>
          </View>
        </View>

        <Section titre="Stage" onVoirTout={() => nav.push('stage')} style={{ marginBottom: 22 }}>
          {stageActif ? (
            <Carte onPress={() => nav.push('stage')} style={[styles.carteLigne, OMBRE]}>
              <Logo nom={stageActif.company_name} taille={44} />
              <View style={{ flex: 1, gap: 1 }}>
                <T s={13} w="sb" c={C.ink} numberOfLines={1}>{stageActif.offer_title}</T>
                <T s={11} c={C.gray} numberOfLines={1}>{stageActif.company_name}</T>
              </View>
              <View style={{ alignItems: 'flex-end', maxWidth: '38%', gap: 1 }}>
                <T s={11} w="sb" c={C.ink} numberOfLines={1}>{stageActif.offer_location}</T>
                <T s={11} c={C.gray}>{dateCourte(stageActif.date_debut)}</T>
              </View>
            </Carte>
          ) : (
            <Carte style={OMBRE}>
              <T s={12} c={C.gray}>Aucun stage pour le moment.</T>
            </Carte>
          )}
        </Section>

        <Section
          titre="Formation"
          voirTout="Modifier"
          onVoirTout={() => nav.push('editProfile')}
          style={{ marginBottom: 22 }}
        >
          <Carte onPress={() => nav.push('editProfile')} style={[styles.carteLigne, OMBRE]}>
            <View style={styles.iconeFormation}>
              <Icon name="building" color="#E8590C" size={22} />
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <T s={13} w="sb" c={C.ink} numberOfLines={1}>
                {acad?.filiere || 'Filière non renseignée'}
              </T>
              <T s={11} c={C.gray} numberOfLines={1}>
                {acad?.niveau || 'Niveau non renseigné'}
              </T>
            </View>
            <View style={{ alignItems: 'flex-end', maxWidth: '34%' }}>
              <T s={11} w="m" c={C.ink} numberOfLines={1}>{acad?.ville || '—'}</T>
            </View>
          </Carte>
        </Section>

        <Section
          titre="CV"
          voirTout="Gérer mon CV"
          onVoirTout={() => nav.push('resume')}
          style={{ marginBottom: 22 }}
        >
          <Carte onPress={() => nav.push('resume')} style={[styles.carteCvResume, OMBRE]}>
            <View style={styles.enteteCv}>
              <View style={styles.pillCv}>
                <T s={10} w="sb" c="#FFFFFF">CV</T>
              </View>
              <View style={{ flex: 1, alignItems: 'center' }}>
                <T s={13} w="sb" c={C.ink} numberOfLines={1}>{nom}</T>
                <T s={11} c={C.gray} numberOfLines={1}>
                  {dernierCv || 'Aucun CV sélectionné'}
                </T>
              </View>
              <View style={styles.pillPdf}>
                <T s={10} w="sb" c="#FFFFFF">PDF</T>
              </View>
            </View>
            {acad?.bio ? (
              <T s={11} c={C.gray} numberOfLines={3} style={{ marginTop: 10, lineHeight: 18 }}>
                {acad.bio}
              </T>
            ) : null}
          </Carte>
        </Section>

        <Section titre="Complétude du profil" style={{ marginBottom: 22 }}>
          <Carte style={[OMBRE, { gap: 8 }]}>
            <View style={styles.barreCompletudeFond}>
              <View style={[styles.barreCompletudeValeur, { width: `${completude}%` }]} />
            </View>
            <T s={12} c={C.gray}>Profil académique complété à {completude} %</T>
          </Carte>
        </Section>

        {portfolio ? (
          <Section titre="Portfolio">
            <Carte
              {...(portfolioHttps ? { onPress: () => void Linking.openURL(portfolio) } : {})}
              style={[styles.carteLigne, OMBRE]}
            >
              <Icon name="globe" color={C.primary} size={20} />
              <T s={12} w="m" c={portfolioHttps ? C.primary : C.ink} style={{ flex: 1 }} numberOfLines={1}>
                {portfolio}
              </T>
            </Carte>
          </Section>
        ) : null}
      </Defile>
    </Page>
  );
}

// ---------------------------------------------------------------- Modifier le profil

function FormulaireEdition({ initial, prenomInit, nomInit }: {
  initial: ProfilAcademiqueEtudiant | null;
  prenomInit: string;
  nomInit: string;
}) {
  const { access, modifierProfil, gererExpiration } = useSession();
  const [prenom, setPrenom] = useState(prenomInit);
  const [nom, setNom] = useState(nomInit);
  const [filiere, setFiliere] = useState(initial?.filiere ?? '');
  const [niveau, setNiveau] = useState(initial?.niveau ?? '');
  const [telephone, setTelephone] = useState(initial?.telephone ?? '');
  const [ville, setVille] = useState(initial?.ville ?? '');
  const [disponibilite, setDisponibilite] = useState(initial?.disponibilite ?? '');
  const [competences, setCompetences] = useState(initial?.competences ?? '');
  const [bio, setBio] = useState(initial?.bio ?? '');
  const [envoi, setEnvoi] = useState(false);
  const [succes, setSucces] = useState('');
  const [erreur, setErreur] = useState('');
  const champNom = useRef<TextInput>(null);

  async function enregistrer() {
    if (!access || envoi) return;
    setErreur('');
    setSucces('');
    if (!prenom.trim() || !nom.trim()) {
      setErreur('Le prénom et le nom sont obligatoires.');
      return;
    }
    setEnvoi(true);
    try {
      if (prenom.trim() !== prenomInit || nom.trim() !== nomInit) {
        const errIdentite = await modifierProfil(prenom, nom);
        if (errIdentite) {
          setErreur(errIdentite);
          return;
        }
      }
      const maj = await mettreAJourProfilAcademique(access, {
        filiere,
        niveau,
        telephone,
        ville,
        disponibilite,
        competences,
        bio,
      });
      setSucces(`Profil enregistré (complétude : ${maj.completude} %).`);
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return;
      }
      setErreur('Impossible d’enregistrer votre profil. Vérifiez votre saisie.');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Defile style={{ paddingTop: 8 }}>
        <View style={{ alignItems: 'center', marginBottom: 20 }}>
          <Avatar nom={nomComplet(prenom, nom) || 'ET'} taille={76} />
        </View>

        <View style={{ gap: 14 }}>
          <ChampEtiquette label="Prénom">
            <Input
              value={prenom}
              onChangeText={setPrenom}
              maxLength={150}
              editable={!envoi}
              accessibilityLabel="Prénom"
              returnKeyType="next"
              onSubmitEditing={() => champNom.current?.focus()}
            />
          </ChampEtiquette>
          <ChampEtiquette label="Nom">
            <Input
              ref={champNom}
              value={nom}
              onChangeText={setNom}
              maxLength={150}
              editable={!envoi}
              accessibilityLabel="Nom"
            />
          </ChampEtiquette>
          <ChampEtiquette label="Filière">
            <Input
              value={filiere}
              onChangeText={setFiliere}
              placeholder="Ex. Génie Informatique"
              maxLength={120}
              editable={!envoi}
              accessibilityLabel="Filière"
            />
          </ChampEtiquette>
          <ChampEtiquette label="Niveau d’études">
            <Input
              value={niveau}
              onChangeText={setNiveau}
              placeholder="Ex. Master 2, Cycle Ingénieur"
              maxLength={80}
              editable={!envoi}
              accessibilityLabel="Niveau d'études"
            />
          </ChampEtiquette>
          <ChampEtiquette label="Téléphone">
            <Input
              icone="phone"
              value={telephone}
              onChangeText={setTelephone}
              placeholder="Ex. +212 6 00 00 00 00"
              keyboardType="phone-pad"
              maxLength={30}
              editable={!envoi}
              accessibilityLabel="Téléphone"
            />
          </ChampEtiquette>
          <ChampEtiquette label="Ville">
            <Input
              icone="pin"
              value={ville}
              onChangeText={setVille}
              placeholder="Ex. Marrakech"
              maxLength={100}
              editable={!envoi}
              accessibilityLabel="Ville"
            />
          </ChampEtiquette>
          <ChampEtiquette label="Disponibilité">
            <Input
              icone="calendar"
              value={disponibilite}
              onChangeText={setDisponibilite}
              placeholder="Ex. Février 2027 (6 mois)"
              maxLength={120}
              editable={!envoi}
              accessibilityLabel="Disponibilité"
            />
          </ChampEtiquette>
          <ChampEtiquette label="Compétences clés">
            <Input
              value={competences}
              onChangeText={setCompetences}
              placeholder="Python, Django, React, SQL…"
              multiline
              maxLength={1500}
              editable={!envoi}
              accessibilityLabel="Compétences clés"
            />
          </ChampEtiquette>
          <ChampEtiquette label="Présentation">
            <Input
              value={bio}
              onChangeText={setBio}
              placeholder="Présentez votre parcours et vos objectifs de PFE…"
              multiline
              maxLength={2000}
              editable={!envoi}
              accessibilityLabel="Présentation"
            />
          </ChampEtiquette>

          {succes ? <Message texte={succes} /> : null}
          {erreur ? <Message texte={erreur} erreur /> : null}
        </View>
      </Defile>
      <Pied>
        <Button label={envoi ? 'Enregistrement…' : 'Enregistrer'} loading={envoi} onPress={() => void enregistrer()} />
      </Pied>
    </KeyboardAvoidingView>
  );
}

function ChampEtiquette({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <T s={12} w="m" c={C.gray}>{label}</T>
      {children}
    </View>
  );
}

export function EditProfileEcran() {
  const { profil } = useSession();
  const chargerAcad = useCallback((access: string) => consulterProfilAcademique(access), []);
  const { donnees: acad, chargement } = useChargeur(chargerAcad);

  return (
    <Page>
      <Header titre="Modifier le profil" />
      {chargement && !acad ? (
        <Chargement libelle="Chargement du profil" />
      ) : (
        <FormulaireEdition
          key={acad ? 'charge' : 'vide'}
          initial={acad}
          prenomInit={profil?.first_name ?? ''}
          nomInit={profil?.last_name ?? ''}
        />
      )}
    </Page>
  );
}

// ---------------------------------------------------------------- CV & Portfolio

function FormulairePortfolio({ initial }: { initial: string }) {
  const { access, gererExpiration } = useSession();
  const [url, setUrl] = useState(initial);
  const [envoi, setEnvoi] = useState(false);
  const [succes, setSucces] = useState('');
  const [erreur, setErreur] = useState('');

  async function enregistrerLien() {
    if (!access || envoi) return;
    setErreur('');
    setSucces('');
    const propre = url.trim();
    if (propre && !propre.startsWith('https://')) {
      setErreur('Le lien portfolio doit être une URL HTTPS valide (https://…).');
      return;
    }
    setEnvoi(true);
    try {
      await mettreAJourProfilAcademique(access, { url_portfolio: propre });
      setSucces(propre ? 'Lien du portfolio enregistré.' : 'Lien du portfolio supprimé.');
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return;
      }
      setErreur('Impossible d’enregistrer le lien portfolio. Vérifiez qu’il s’agit d’une URL HTTPS valide.');
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Input
        icone="globe"
        placeholder="https://mon-portfolio.example.org"
        accessibilityLabel="Lien du portfolio"
        value={url}
        onChangeText={setUrl}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        maxLength={255}
        editable={!envoi}
      />
      {succes ? <Message texte={succes} /> : null}
      {erreur ? <Message texte={erreur} erreur /> : null}
      <Button
        label={envoi ? 'Enregistrement…' : 'Enregistrer le lien'}
        variant="outline"
        loading={envoi}
        onPress={() => void enregistrerLien()}
      />
    </View>
  );
}

export function ResumeEcran() {
  const nav = useNav();
  const { cv } = useDonnees();
  const [erreurCv, setErreurCv] = useState('');

  const chargerAcad = useCallback((access: string) => consulterProfilAcademique(access), []);
  const { donnees: acad } = useChargeur(chargerAcad);

  async function choisirPdf() {
    setErreurCv('');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const fichier = res.assets[0];
      if (fichier.size !== undefined && fichier.size > MAX_CV_OCTETS) {
        setErreurCv('Le CV dépasse la taille maximale autorisée de 5 Mo.');
        return;
      }
      cv.definir({ uri: fichier.uri, name: fichier.name || 'cv.pdf' });
    } catch {
      setErreurCv('Impossible d’ouvrir le sélecteur de fichiers PDF.');
    }
  }

  return (
    <Page>
      <Header
        titre="CV et portfolio"
        droite={<Lien label="Passer" onPress={nav.pop} couleur={C.primary} s={14} w="m" />}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Defile style={{ paddingTop: 10 }}>
          <T s={15} w="sb" c={C.ink} style={{ marginBottom: 14 }}>CV</T>

          <View style={styles.cadrePointille}>
            <T s={12} c={C.gray} style={{ textAlign: 'center', maxWidth: 250 }}>
              Importez votre CV au format PDF et utilisez-le lors de vos candidatures.
            </T>

            {cv.fichier ? (
              <View style={styles.carteFichier}>
                <View style={styles.badgePdf}>
                  <T s={10} w="b" c="#FFFFFF">PDF</T>
                </View>
                <View style={{ flex: 1 }}>
                  <T s={13} w="sb" c={C.ink} numberOfLines={1}>{cv.fichier.name}</T>
                  <T s={11} c={C.gray}>Prêt pour vos candidatures</T>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Retirer le CV"
                  hitSlop={10}
                  onPress={() => cv.definir(null)}
                  style={styles.boutonRetirer}
                >
                  <Icon name="close" color={C.ink} size={14} stroke={2} />
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Choisir un fichier PDF"
                onPress={() => void choisirPdf()}
                style={styles.zonePdf}
              >
                <T s={13} w="sb" c={C.primary}>Importer un fichier PDF (5 Mo max)</T>
              </Pressable>
            )}

            <Button
              label={cv.fichier ? 'Remplacer le CV' : 'Importer'}
              onPress={() => void choisirPdf()}
              style={{ minWidth: 168 }}
            />
            <T s={11} c={C.gray} style={{ textAlign: 'center' }}>
              Conservé sur cet appareil pour vos prochaines candidatures.
            </T>
          </View>

          {erreurCv ? <View style={{ marginTop: 12 }}><Message texte={erreurCv} erreur /></View> : null}

          <View style={styles.entetePortfolio}>
            <T s={15} w="sb" c={C.ink}>Portfolio</T>
            <T s={12} c={C.gray}> (facultatif)</T>
          </View>
          <FormulairePortfolio key={acad ? 'charge' : 'init'} initial={acad?.url_portfolio ?? ''} />
        </Defile>

        <Pied>
          <Button label="Enregistrer" disabled={!cv.fichier} onPress={nav.pop} />
        </Pied>
      </KeyboardAvoidingView>
    </Page>
  );
}

const styles = StyleSheet.create({
  enteteProfil: { alignItems: 'center', marginBottom: 24 },
  sousTitreLigne: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  verifie: {
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: C.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stats: { flexDirection: 'row', justifyContent: 'space-around', marginBottom: 28 },
  statBloc: { alignItems: 'center', gap: 2 },
  carteLigne: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconeFormation: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFF0E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  carteCvResume: { paddingVertical: 16 },
  enteteCv: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pillCv: { backgroundColor: C.blue, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3 },
  pillPdf: { backgroundColor: C.primaryDark, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 3 },
  barreCompletudeFond: { height: 8, borderRadius: 4, backgroundColor: C.field, overflow: 'hidden' },
  barreCompletudeValeur: { height: '100%', borderRadius: 4, backgroundColor: C.primary },
  cadrePointille: {
    borderWidth: 1.4,
    borderStyle: 'dashed',
    borderColor: '#B5C4D6',
    borderRadius: 14,
    backgroundColor: C.card,
    paddingHorizontal: 18,
    paddingVertical: 24,
    alignItems: 'center',
    gap: 16,
  },
  zonePdf: {
    width: '100%',
    minHeight: 54,
    borderRadius: 10,
    backgroundColor: C.field,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  carteFichier: {
    width: '100%',
    backgroundColor: C.field,
    borderRadius: 10,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badgePdf: { backgroundColor: C.danger, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5 },
  boutonRetirer: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entetePortfolio: { flexDirection: 'row', alignItems: 'baseline', marginTop: 26, marginBottom: 12 },
});
