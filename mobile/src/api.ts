import {
  initializeSslPinning,
  isSslPinningAvailable,
} from 'react-native-ssl-public-key-pinning';

type Route =
  | '/auth/mobile/login'
  | '/auth/mobile/refresh'
  | '/auth/mobile/logout'
  | '/auth/mobile/me'
  | '/auth/mobile/profile'
  | '/auth/mobile/password';

type Methode = 'GET' | 'POST' | 'PATCH';

export type Jetons = { access: string; refresh: string };
export type Profil = { id: number; email: string; first_name: string; last_name: string; role: 'etudiant' };

export class ErreurApi extends Error {
  constructor(readonly statut: number) {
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

async function requete(
  route: Route,
  corps?: Record<string, string>,
  access?: string,
  methode?: Methode,
): Promise<unknown> {
  const url = (await preparerTransport()) + route;
  const verbe: Methode = methode ?? (corps ? 'POST' : 'GET');

  // Le fetch global d’Expo SDK 57 emploie un autre transport natif.
  // XMLHttpRequest passe par le client React Native auquel le pinning est appliqué.
  return new Promise((resolve, reject) => {
    const demande = new XMLHttpRequest();
    const refuser = () => reject(new ErreurApi(0));
    demande.open(verbe, url);
    demande.timeout = 12000;
    demande.withCredentials = false;
    demande.setRequestHeader('Accept', 'application/json');
    demande.setRequestHeader('Cache-Control', 'no-store');
    if (access) demande.setRequestHeader('Authorization', 'Bearer ' + access);
    if (corps) demande.setRequestHeader('Content-Type', 'application/json');

    demande.onerror = demande.ontimeout = demande.onabort = refuser;
    demande.onload = () => {
      if (demande.responseURL !== url) return refuser();
      if (demande.status < 200 || demande.status >= 300) {
        reject(new ErreurApi(demande.status));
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
    demande.send(corps ? JSON.stringify(corps) : null);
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
