import { useCallback, useEffect, useState } from 'react';

import { ErreurApi } from './api';
import { useSession } from './session-context';

type Resultat<T> = { charger: unknown; version: number; donnees: T | null; erreur: boolean };

/**
 * Charge une ressource avec le jeton courant. `charger` doit être mémoïsé (useCallback) :
 * un nouveau `charger` relance la requête. Une réponse 401 ferme la session.
 */
export function useChargeur<T>(charger: (access: string) => Promise<T>) {
  const { access, gererExpiration } = useSession();
  const [version, setVersion] = useState(0);
  const [resultat, setResultat] = useState<Resultat<T> | null>(null);

  useEffect(() => {
    if (!access) return;
    let annule = false;
    charger(access).then((donnees) => {
      if (!annule) setResultat({ charger, version, donnees, erreur: false });
    }).catch((cause: unknown) => {
      if (annule) return;
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return;
      }
      setResultat({ charger, version, donnees: null, erreur: true });
    });
    return () => { annule = true; };
  }, [access, charger, version, gererExpiration]);

  const recharger = useCallback(() => setVersion((v) => v + 1), []);
  const courant = resultat?.charger === charger && resultat.version === version;
  return {
    donnees: courant ? resultat.donnees : (resultat?.donnees ?? null),
    chargement: !courant,
    erreur: courant ? resultat.erreur : false,
    recharger,
  };
}
