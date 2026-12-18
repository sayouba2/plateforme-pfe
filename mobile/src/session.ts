import * as SecureStore from 'expo-secure-store';

import {
  changerMotDePasse,
  connexion,
  deconnexion,
  ErreurApi,
  ErreurConfiguration,
  mettreAJourProfil,
  preparerTransport,
  profil,
  renouvellement,
  type Jetons,
  type Profil,
} from './api';

const identifiant = 'pfe.session.refresh';
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export type Session = { access: string; profil: Awaited<ReturnType<typeof profil>> };

function estRefus(erreur: unknown) {
  return erreur instanceof ErreurApi && (erreur.statut === 401 || erreur.statut === 403);
}

async function conserverRefresh(jetons: Jetons) {
  try {
    await SecureStore.setItemAsync(identifiant, jetons.refresh, options);
  } catch (erreur) {
    await deconnexion(jetons.refresh).catch(() => undefined);
    throw erreur;
  }
}

export async function ouvrirSession(email: string, motDePasse: string): Promise<Session> {
  const jetons = await connexion(email, motDePasse);
  let utilisateur;
  try {
    utilisateur = await profil(jetons.access);
  } catch (erreur) {
    await deconnexion(jetons.refresh).catch(() => undefined);
    throw erreur;
  }
  await conserverRefresh(jetons);
  return { access: jetons.access, profil: utilisateur };
}

export async function restaurerSession(): Promise<Session | null> {
  await preparerTransport();
  const refresh = await SecureStore.getItemAsync(identifiant, options);
  if (!refresh) return null;

  try {
    const jetons = await renouvellement(refresh);
    await conserverRefresh(jetons);
    return { access: jetons.access, profil: await profil(jetons.access) };
  } catch (erreur) {
    if (!estRefus(erreur)) throw erreur;
    await SecureStore.deleteItemAsync(identifiant, options);
    return null;
  }
}

export async function verifierSession(access: string): Promise<Session | null> {
  try {
    return { access, profil: await profil(access) };
  } catch (erreur) {
    if (!estRefus(erreur)) throw erreur;
    return restaurerSession();
  }
}

export async function fermerSession(): Promise<void> {
  const refresh = await SecureStore.getItemAsync(identifiant, options);
  if (refresh) {
    try {
      await deconnexion(refresh);
    } catch (erreur) {
      if (!estRefus(erreur)) throw erreur;
    }
  }
  await SecureStore.deleteItemAsync(identifiant, options);
}

export async function modifierProfilSession(
  access: string,
  firstName: string,
  lastName: string,
): Promise<Profil> {
  return mettreAJourProfil(access, firstName, lastName);
}

export async function changerMotDePasseSession(
  access: string,
  currentPassword: string,
  newPassword: string,
): Promise<string> {
  const jetons = await changerMotDePasse(access, currentPassword, newPassword);
  await conserverRefresh(jetons);
  return jetons.access;
}

export function messageConnexion(erreur: unknown): string {
  if (erreur instanceof ErreurConfiguration) return erreur.message;
  if (erreur instanceof ErreurApi) {
    if (erreur.statut === 401) return 'Adresse e-mail ou mot de passe incorrect.';
    if (erreur.statut === 403) return 'Ce compte est inactif ou n’a pas accès à l’espace étudiant.';
    if (erreur.statut === 429) return 'Trop de tentatives. Réessayez plus tard.';
    if (erreur.statut === 422) return 'Vérifiez l’adresse e-mail et le mot de passe saisis.';
  }
  return 'La connexion a échoué. Réessayez dans un instant.';
}
