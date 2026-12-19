import {
  initializeSslPinning,
  isSslPinningAvailable,
} from 'react-native-ssl-public-key-pinning';

type Methode = 'GET' | 'POST' | 'PATCH';

const ROUTE_AUTORISEE =
  /^\/(?:auth\/mobile\/(?:register\/student|login|refresh|logout|me|profile|password)|student\/(?:profile|offers\/recommendations)|offers(?:\/[1-9]\d*(?:\/apply)?)?(?:\?[^#]*)?|applications(?:\/[1-9]\d*(?:\/withdraw)?)?(?:\?[^#]*)?|my-stages(?:\?[^#]*)?|stages\/[1-9]\d*\/(?:reports|evaluation)|assistant\/query)$/;

export type Jetons = { access: string; refresh: string };
export type Profil = { id: number; email: string; first_name: string; last_name: string; role: 'etudiant' };

export type OffreCatalogue = {
  id: number;
  title: string;
  description: string;
  skills: string;
  location: string;
  start_date: string;
  application_deadline: string;
  company_name: string;
  company_sector: string;
  company_city: string;
};

export type StatutCandidature =
  | 'soumise'
  | 'preselectionnee'
  | 'entretien'
  | 'acceptee'
  | 'refusee'
  | 'retiree';

export type EtapeCandidature = {
  id: number;
  ancien_statut: string;
  nouveau_statut: StatutCandidature;
  note: string;
  cree_le: string;
};

export type CandidatureEtudiant = {
  id: number;
  offer_id: number;
  offer_title: string;
  offer_location: string;
  company_name: string;
  statut: StatutCandidature;
  message_motivation: string;
  cv_nom_original: string;
  cv_taille: number;
  soumise_le: string;
  historique_etapes?: EtapeCandidature[];
};

export type ProfilAcademiqueEtudiant = {
  filiere: string;
  niveau: string;
  telephone: string;
  ville: string;
  competences: string;
  bio: string;
  disponibilite: string;
  url_portfolio: string;
  completude: number;
};

export type SuggestionOffre = {
  offer_id: number;
  offer_title: string;
  company_name: string;
  location: string;
  start_date: string;
  score: number;
  raison: string;
  competences_cles: string[];
};

export type ResultatSuggestionsOffres = {
  recommandations: SuggestionOffre[];
  avertissement: string;
  indicatif: boolean;
};

export type StatutStage = 'en_cours' | 'termine' | 'evalue';
export type TypeRapport = 'avancement' | 'final';

export type StageEtudiant = {
  id: number;
  statut: StatutStage;
  date_debut: string;
  company_name: string;
  offer_title: string;
  offer_location: string;
  convention_statut: string;
  encadrant_nom: string | null;
};

export type CommentaireRapport = {
  id: number;
  auteur_nom: string;
  auteur_role: string;
  contenu: string;
  cree_le: string;
};

export type RapportStage = {
  id: number;
  stage_id: number;
  type_rapport: TypeRapport;
  titre: string;
  fichier_nom_original: string;
  fichier_taille: number;
  depose_le: string;
  commentaires: CommentaireRapport[];
};

export type EvaluationEtudiant = {
  stage_id: number;
  stage_statut: StatutStage;
  note_academique: string;
  appreciation_academique: string;
  note_entreprise: string;
  appreciation_entreprise: string;
  finalisee_le: string;
};

export type SourceAssistant = {
  fragment_id: number;
  document_id: number;
  document_titre: string;
  extrait: string;
};

export type ReponseAssistant = {
  reponse: string;
  sans_source: boolean;
  sources: SourceAssistant[];
  avertissement: string;
  indicatif: boolean;
  modele_version: string;
  prompt_version: string;
};

export type PageReponse<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

export class ErreurApi extends Error {
  constructor(readonly statut: number, readonly code?: string) {
    super('La requête a été refusée.');
  }
}

export class ErreurConfiguration extends Error {
  constructor() {
    super('La connexion sécurisée n’est pas configurée dans cette version de l’application.');
  }
}

function configurationApi() {
  const origine: string | undefined = process.env.EXPO_PUBLIC_API_URL;
  const configurationPins: string | undefined = process.env.EXPO_PUBLIC_API_SPKI_PINS;
  const valeur = origine?.trim();
  const empreintes = [...new Set(configurationPins?.split(',').map((empreinte) => empreinte.trim()))];
  if (!valeur || empreintes.length < 2 ||
      empreintes.some((empreinte) => !/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(empreinte))) {
    throw new ErreurConfiguration();
  }

  try {
    const url = new URL(valeur);
    const chemin = url.pathname.replace(/\/$/, '');
    if (url.protocol !== 'https:' || url.username || url.password || /[?#]/.test(valeur) ||
        (chemin !== '' && chemin !== '/api/v1') ||
        !/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z][a-z\d-]*$/i.test(url.hostname)) {
      throw new ErreurConfiguration();
    }
    return { base: url.origin + '/api/v1', hote: url.hostname, empreintes };
  } catch {
    throw new ErreurConfiguration();
  }
}

let transport: Promise<string> | undefined;

export function preparerTransport(): Promise<string> {
  transport ??= (async () => {
    const { base, hote, empreintes } = configurationApi();
    try {
      if (!isSslPinningAvailable()) throw new ErreurConfiguration();
      await initializeSslPinning({ [hote]: { publicKeyHashes: empreintes } });
    } catch {
      throw new ErreurConfiguration();
    }
    return base;
  })();
  return transport;
}

function extraireCodeErreur(texte: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(texte);
    if (typeof parsed === 'object' && parsed !== null && 'code' in parsed && typeof parsed.code === 'string') {
      return parsed.code;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function requete(
  route: string,
  corps?: Record<string, string> | FormData,
  access?: string,
  methode?: Methode,
): Promise<unknown> {
  if (!ROUTE_AUTORISEE.test(route)) {
    throw new ErreurApi(0);
  }
  const url = (await preparerTransport()) + route;
  const estFormData = typeof FormData !== 'undefined' && corps instanceof FormData;
  const verbe: Methode = methode ?? (corps ? 'POST' : 'GET');

  // Le fetch global d’Expo SDK 57 emploie un autre transport natif.
  // XMLHttpRequest passe par le client React Native auquel le pinning est appliqué.
  return new Promise((resolve, reject) => {
    const demande = new XMLHttpRequest();
    const refuser = () => reject(new ErreurApi(0));
    demande.open(verbe, url);
    demande.timeout = 20000;
    demande.withCredentials = false;
    demande.setRequestHeader('Accept', 'application/json');
    demande.setRequestHeader('Cache-Control', 'no-store');
    if (access) demande.setRequestHeader('Authorization', 'Bearer ' + access);
    if (corps && !estFormData) demande.setRequestHeader('Content-Type', 'application/json');

    demande.onerror = demande.ontimeout = demande.onabort = refuser;
    demande.onload = () => {
      if (demande.responseURL !== url) return refuser();
      if (demande.status < 200 || demande.status >= 300) {
        reject(new ErreurApi(demande.status, extraireCodeErreur(demande.responseText)));
        return;
      }
      if (demande.status === 204) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(demande.responseText));
      } catch {
        refuser();
      }
    };
    if (estFormData) {
      demande.send(corps);
    } else {
      demande.send(corps ? JSON.stringify(corps) : null);
    }
  });
}

function verifierJetons(reponse: unknown): Jetons {
  if (typeof reponse === 'object' && reponse !== null && 'access' in reponse && 'refresh' in reponse &&
      typeof reponse.access === 'string' && typeof reponse.refresh === 'string' &&
      /^[\w.-]+$/.test(reponse.access) && /^[\w.-]+$/.test(reponse.refresh)) {
    return { access: reponse.access, refresh: reponse.refresh };
  }
  throw new ErreurApi(0);
}

export async function connexion(email: string, password: string) {
  return verifierJetons(await requete('/auth/mobile/login', { email, password }));
}

export async function inscrireEtudiant({ email, first_name, last_name, password }: {
  email: string;
  first_name: string;
  last_name: string;
  password: string;
}): Promise<void> {
  const reponse = await requete('/auth/mobile/register/student', { email, first_name, last_name, password });
  if (typeof reponse !== 'object' || reponse === null || !('detail' in reponse) || typeof reponse.detail !== 'string') {
    throw new ErreurApi(0);
  }
}

export async function renouvellement(refresh: string) {
  return verifierJetons(await requete('/auth/mobile/refresh', { refresh }));
}

export async function deconnexion(refresh: string) {
  await requete('/auth/mobile/logout', { refresh });
}

function verifierProfil(reponse: unknown): Profil {
  if (typeof reponse === 'object' && reponse !== null &&
      'id' in reponse && typeof reponse.id === 'number' &&
      'email' in reponse && typeof reponse.email === 'string' &&
      'first_name' in reponse && typeof reponse.first_name === 'string' &&
      'last_name' in reponse && typeof reponse.last_name === 'string' &&
      'role' in reponse && typeof reponse.role === 'string') {
    if (reponse.role !== 'etudiant') throw new ErreurApi(403);
    return {
      id: reponse.id,
      email: reponse.email,
      first_name: reponse.first_name,
      last_name: reponse.last_name,
      role: 'etudiant',
    };
  }
  throw new ErreurApi(0);
}

export async function profil(access: string): Promise<Profil> {
  return verifierProfil(await requete('/auth/mobile/me', undefined, access, 'GET'));
}

export async function mettreAJourProfil(
  access: string,
  first_name: string,
  last_name: string,
): Promise<Profil> {
  // Liste blanche stricte (ETU-02 / AS-ETU02) : seuls prénom et nom sont transmis.
  return verifierProfil(
    await requete(
      '/auth/mobile/profile',
      { first_name: first_name.trim(), last_name: last_name.trim() },
      access,
      'PATCH',
    ),
  );
}

export async function changerMotDePasse(
  access: string,
  current_password: string,
  new_password: string,
): Promise<Jetons> {
  return verifierJetons(
    await requete(
      '/auth/mobile/password',
      { current_password, new_password },
      access,
      'POST',
    ),
  );
}

function verifierPage<T>(reponse: unknown): PageReponse<T> {
  if (
    typeof reponse === 'object' &&
    reponse !== null &&
    'count' in reponse &&
    typeof reponse.count === 'number' &&
    'results' in reponse &&
    Array.isArray(reponse.results)
  ) {
    return {
      count: reponse.count,
      next: 'next' in reponse && typeof reponse.next === 'string' ? reponse.next : null,
      previous: 'previous' in reponse && typeof reponse.previous === 'string' ? reponse.previous : null,
      results: reponse.results as T[],
    };
  }
  throw new ErreurApi(0);
}

export async function listerOffres(
  access: string,
  options: { q?: string; location?: string; page?: number } = {},
): Promise<PageReponse<OffreCatalogue>> {
  const params = new URLSearchParams();
  if (options.q?.trim()) params.set('q', options.q.trim().slice(0, 100));
  if (options.location?.trim()) params.set('location', options.location.trim().slice(0, 100));
  if (options.page && options.page > 1) params.set('page', String(options.page));
  const suffixe = params.toString() ? `?${params.toString()}` : '';
  return verifierPage<OffreCatalogue>(await requete(`/offers${suffixe}`, undefined, access, 'GET'));
}

export async function consulterOffre(access: string, offreId: number): Promise<OffreCatalogue> {
  const reponse = await requete(`/offers/${offreId}`, undefined, access, 'GET');
  if (typeof reponse === 'object' && reponse !== null && 'id' in reponse && 'title' in reponse) {
    return reponse as OffreCatalogue;
  }
  throw new ErreurApi(0);
}

export async function postulerOffre(
  access: string,
  offreId: number,
  cv: { uri: string; name: string },
  messageMotivation: string,
): Promise<CandidatureEtudiant> {
  const form = new FormData();
  // React Native FormData accepte { uri, name, type } pour envoyer un fichier PDF natif.
  form.append('cv', {
    uri: cv.uri,
    name: cv.name,
    type: 'application/pdf',
  } as unknown as Blob);
  if (messageMotivation.trim()) {
    form.append('message_motivation', messageMotivation.trim().slice(0, 2000));
  }
  const reponse = await requete(`/offers/${offreId}/apply`, form, access, 'POST');
  if (typeof reponse === 'object' && reponse !== null && 'id' in reponse) {
    return reponse as CandidatureEtudiant;
  }
  throw new ErreurApi(0);
}

export async function listerCandidatures(
  access: string,
  page = 1,
): Promise<PageReponse<CandidatureEtudiant>> {
  const suffixe = page > 1 ? `?page=${page}` : '';
  return verifierPage<CandidatureEtudiant>(
    await requete(`/applications${suffixe}`, undefined, access, 'GET'),
  );
}

export async function retirerCandidature(
  access: string,
  candidatureId: number,
): Promise<CandidatureEtudiant> {
  const reponse = await requete(`/applications/${candidatureId}/withdraw`, {}, access, 'POST');
  if (typeof reponse === 'object' && reponse !== null && 'id' in reponse) {
    return reponse as CandidatureEtudiant;
  }
  throw new ErreurApi(0);
}

export async function listerMesStages(access: string): Promise<PageReponse<StageEtudiant>> {
  return verifierPage<StageEtudiant>(await requete('/my-stages', undefined, access, 'GET'));
}

export async function listerRapportsStage(
  access: string,
  stageId: number,
): Promise<RapportStage[]> {
  const reponse = await requete(`/stages/${stageId}/reports`, undefined, access, 'GET');
  if (Array.isArray(reponse)) {
    return reponse as RapportStage[];
  }
  throw new ErreurApi(0);
}

export async function deposerRapportStage(
  access: string,
  stageId: number,
  typeRapport: TypeRapport,
  fichier: { uri: string; name: string },
  titre: string,
): Promise<RapportStage> {
  const form = new FormData();
  form.append('type_rapport', typeRapport);
  form.append('fichier', {
    uri: fichier.uri,
    name: fichier.name,
    type: 'application/pdf',
  } as unknown as Blob);
  if (titre.trim()) {
    form.append('titre', titre.trim().slice(0, 150));
  }
  const reponse = await requete(`/stages/${stageId}/reports`, form, access, 'POST');
  if (typeof reponse === 'object' && reponse !== null && 'id' in reponse) {
    return reponse as RapportStage;
  }
  throw new ErreurApi(0);
}

export async function consulterEvaluationStage(
  access: string,
  stageId: number,
): Promise<EvaluationEtudiant> {
  const reponse = await requete(`/stages/${stageId}/evaluation`, undefined, access, 'GET');
  if (typeof reponse === 'object' && reponse !== null && 'stage_id' in reponse) {
    return reponse as EvaluationEtudiant;
  }
  throw new ErreurApi(0);
}

export async function interrogerAssistant(
  access: string,
  question: string,
): Promise<ReponseAssistant> {
  const reponse = await requete(
    '/assistant/query',
    { question: question.trim().slice(0, 500) },
    access,
    'POST',
  );
  if (typeof reponse === 'object' && reponse !== null && 'reponse' in reponse) {
    return reponse as ReponseAssistant;
  }
  throw new ErreurApi(0);
}

export async function consulterProfilAcademique(
  access: string,
): Promise<ProfilAcademiqueEtudiant> {
  const reponse = await requete('/student/profile', undefined, access, 'GET');
  if (typeof reponse === 'object' && reponse !== null && 'completude' in reponse) {
    return reponse as ProfilAcademiqueEtudiant;
  }
  throw new ErreurApi(0);
}

export async function mettreAJourProfilAcademique(
  access: string,
  donnees: Partial<Omit<ProfilAcademiqueEtudiant, 'completude'>>,
): Promise<ProfilAcademiqueEtudiant> {
  const corps: Record<string, string> = {};
  if (donnees.filiere !== undefined) corps.filiere = donnees.filiere.trim();
  if (donnees.niveau !== undefined) corps.niveau = donnees.niveau.trim();
  if (donnees.telephone !== undefined) corps.telephone = donnees.telephone.trim();
  if (donnees.ville !== undefined) corps.ville = donnees.ville.trim();
  if (donnees.competences !== undefined) corps.competences = donnees.competences.trim();
  if (donnees.bio !== undefined) corps.bio = donnees.bio.trim();
  if (donnees.disponibilite !== undefined) corps.disponibilite = donnees.disponibilite.trim();
  if (donnees.url_portfolio !== undefined) corps.url_portfolio = donnees.url_portfolio.trim();
  const reponse = await requete('/student/profile', corps, access, 'PATCH');
  if (typeof reponse === 'object' && reponse !== null && 'completude' in reponse) {
    return reponse as ProfilAcademiqueEtudiant;
  }
  throw new ErreurApi(0);
}

export async function obtenirSuggestionsOffres(
  access: string,
): Promise<ResultatSuggestionsOffres> {
  const reponse = await requete('/student/offers/recommendations', {}, access, 'POST');
  if (typeof reponse === 'object' && reponse !== null && 'recommandations' in reponse) {
    return reponse as ResultatSuggestionsOffres;
  }
  throw new ErreurApi(0);
}
