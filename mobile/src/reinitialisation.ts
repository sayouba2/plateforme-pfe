import { MESSAGE_INDISPONIBLE } from './indisponible';

/**
 * Réinitialisation du mot de passe : l'API mobile ne propose pas encore ces routes
 * (ROUTE_AUTORISEE dans api.ts ne les contient pas). En production, chaque appel est refusé.
 * En développement (`__DEV__`), un parcours simulé permet de relire les écrans de la maquette ;
 * le code de vérification simulé est 1234. Rien n'est jamais envoyé au serveur.
 */
export class ErreurIndisponible extends Error {
  constructor() {
    super(MESSAGE_INDISPONIBLE);
  }
}

const SIMULATION = __DEV__;
const CODE_SIMULE = '1234';

export async function envoyerCode(): Promise<void> {
  if (!SIMULATION) throw new ErreurIndisponible();
}

export async function verifierCode(code: string): Promise<boolean> {
  if (!SIMULATION) throw new ErreurIndisponible();
  return code === CODE_SIMULE;
}

export async function reinitialiserMotDePasse(): Promise<void> {
  if (!SIMULATION) throw new ErreurIndisponible();
}
