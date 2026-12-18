import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  ErreurApi,
  listerCandidatures,
  listerOffres,
  type CandidatureEtudiant,
  type OffreCatalogue,
} from './api';
import { useSession } from './session-context';

export type Preferences = {
  roles: string[];
  types: string[];
  lieux: string[];
  contrat: string;
  bureau: string;
};

const PREFERENCES_VIDES: Preferences = { roles: [], types: [], lieux: [], contrat: 'any', bureau: 'any' };
const MAX_SAUVEGARDES = 30;
const MAX_RECHERCHES = 8;
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

type Chargeur<T> = { liste: T[]; total: number; chargement: boolean; erreur: boolean; aPlus: boolean };

interface Donnees {
  readonly offres: Chargeur<OffreCatalogue> & {
    recharger: () => void;
    chargerPlus: () => void;
    memoriser: (offres: readonly OffreCatalogue[]) => void;
    trouver: (id: number) => OffreCatalogue | undefined;
  };
  readonly candidatures: { liste: CandidatureEtudiant[]; chargement: boolean; erreur: boolean; recharger: () => void };
  readonly sauvegardes: {
    ids: readonly number[];
    estSauvee: (id: number) => boolean;
    basculer: (offre: OffreCatalogue) => void;
  };
  readonly consultees: { liste: readonly OffreCatalogue[]; marquer: (offre: OffreCatalogue) => void };
  readonly recherches: {
    liste: readonly string[];
    ajouter: (terme: string) => void;
    retirer: (terme: string) => void;
    vider: () => void;
  };
  readonly preferences: { valeur: Preferences; enregistrer: (p: Preferences) => void; renseignees: boolean };
  readonly cv: { fichier: { uri: string; name: string } | null; definir: (f: { uri: string; name: string } | null) => void };
}

const Contexte = createContext<Donnees | null>(null);

export function useDonnees(): Donnees {
  const ctx = useContext(Contexte);
  if (!ctx) throw new Error('DonneesProvider manquant.');
  return ctx;
}

function lireJson<T>(texte: string | null, verifier: (valeur: unknown) => valeur is T, defaut: T): T {
  if (!texte) return defaut;
  try {
    const valeur: unknown = JSON.parse(texte);
    return verifier(valeur) ? valeur : defaut;
  } catch {
    return defaut;
  }
}

const sontEntiers = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => Number.isInteger(x) && x > 0);
const sontTextes = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const sontPreferences = (v: unknown): v is Preferences =>
  typeof v === 'object' && v !== null &&
  'roles' in v && sontTextes(v.roles) && 'types' in v && sontTextes(v.types) &&
  'lieux' in v && sontTextes(v.lieux) && 'contrat' in v && typeof v.contrat === 'string' &&
  'bureau' in v && typeof v.bureau === 'string';

function ecrire(cle: string, valeur: unknown) {
  void SecureStore.setItemAsync(cle, JSON.stringify(valeur), OPTIONS).catch(() => undefined);
}

/** À monter avec `key={identifiant utilisateur}` : l'état est ainsi réinitialisé à chaque changement de compte. */
export function DonneesProvider({ utilisateur, children }: { utilisateur: number; children: ReactNode }) {
  const { access, gererExpiration } = useSession();
  const cleSauvegardes = `pfe.sauvegardes.${utilisateur}`;
  const cleRecherches = `pfe.recherches.${utilisateur}`;
  const clePreferences = `pfe.preferences.${utilisateur}`;

  const [offres, setOffres] = useState<Chargeur<OffreCatalogue>>({ liste: [], total: 0, chargement: true, erreur: false, aPlus: false });
  const [pageOffres, setPageOffres] = useState(1);
  const [versionOffres, setVersionOffres] = useState(0);
  const [candidatures, setCandidatures] = useState({ liste: [] as CandidatureEtudiant[], chargement: true, erreur: false });
  const [versionCandidatures, setVersionCandidatures] = useState(0);
  const [ids, setIds] = useState<number[]>([]);
  const [consultees, setConsultees] = useState<OffreCatalogue[]>([]);
  const [recherches, setRecherches] = useState<string[]>([]);
  const [preferences, setPreferences] = useState<Preferences>(PREFERENCES_VIDES);
  const [preferencesLues, setPreferencesLues] = useState(false);
  const [cv, setCv] = useState<{ uri: string; name: string } | null>(null);
  const connues = useRef(new Map<number, OffreCatalogue>());

  useEffect(() => {
    let actif = true;
    void Promise.all([
      SecureStore.getItemAsync(cleSauvegardes, OPTIONS),
      SecureStore.getItemAsync(cleRecherches, OPTIONS),
      SecureStore.getItemAsync(clePreferences, OPTIONS),
    ]).then(([s, r, p]) => {
      if (!actif) return;
      setIds(lireJson(s, sontEntiers, []));
      setRecherches(lireJson(r, sontTextes, []));
      const lues = lireJson(p, sontPreferences, PREFERENCES_VIDES);
      setPreferences(lues);
      setPreferencesLues(p !== null && lues !== PREFERENCES_VIDES);
    }).catch(() => undefined);
    return () => { actif = false; };
  }, [cleSauvegardes, cleRecherches, clePreferences]);

  const memoriser = useCallback((liste: readonly OffreCatalogue[]) => {
    for (const offre of liste) connues.current.set(offre.id, offre);
  }, []);

  const trouver = useCallback((id: number) => connues.current.get(id), []);

  useEffect(() => {
    if (!access) return;
    let annule = false;
    listerOffres(access, { page: pageOffres }).then((page) => {
      if (annule) return;
      memoriser(page.results);
      setOffres((prec) => ({
        liste: pageOffres === 1 ? page.results : [
          ...prec.liste,
          ...page.results.filter((o) => !prec.liste.some((a) => a.id === o.id)),
        ],
        total: page.count,
        chargement: false,
        erreur: false,
        aPlus: Boolean(page.next),
      }));
    }).catch((cause: unknown) => {
      if (annule) return;
      if (cause instanceof ErreurApi && cause.statut === 401) { gererExpiration(); return; }
      setOffres((prec) => ({ ...prec, chargement: false, erreur: true }));
    });
    return () => { annule = true; };
  }, [access, pageOffres, versionOffres, memoriser, gererExpiration]);

  useEffect(() => {
    if (!access) return;
    let annule = false;
    listerCandidatures(access).then((page) => {
      if (!annule) setCandidatures({ liste: page.results, chargement: false, erreur: false });
    }).catch((cause: unknown) => {
      if (annule) return;
      if (cause instanceof ErreurApi && cause.statut === 401) { gererExpiration(); return; }
      setCandidatures((prec) => ({ ...prec, chargement: false, erreur: true }));
    });
    return () => { annule = true; };
  }, [access, versionCandidatures, gererExpiration]);

  const basculer = useCallback((offre: OffreCatalogue) => {
    connues.current.set(offre.id, offre);
    setIds((prec) => {
      const suivant = prec.includes(offre.id)
        ? prec.filter((id) => id !== offre.id)
        : [offre.id, ...prec].slice(0, MAX_SAUVEGARDES);
      ecrire(cleSauvegardes, suivant);
      return suivant;
    });
  }, [cleSauvegardes]);

  const marquer = useCallback((offre: OffreCatalogue) => {
    connues.current.set(offre.id, offre);
    setConsultees((prec) => [offre, ...prec.filter((o) => o.id !== offre.id)].slice(0, 10));
  }, []);

  const ajouter = useCallback((terme: string) => {
    const propre = terme.trim().slice(0, 100);
    if (!propre) return;
    setRecherches((prec) => {
      const suivant = [propre, ...prec.filter((t) => t.toLocaleLowerCase('fr') !== propre.toLocaleLowerCase('fr'))].slice(0, MAX_RECHERCHES);
      ecrire(cleRecherches, suivant);
      return suivant;
    });
  }, [cleRecherches]);

  const retirer = useCallback((terme: string) => {
    setRecherches((prec) => {
      const suivant = prec.filter((t) => t !== terme);
      ecrire(cleRecherches, suivant);
      return suivant;
    });
  }, [cleRecherches]);

  const vider = useCallback(() => {
    setRecherches([]);
    ecrire(cleRecherches, []);
  }, [cleRecherches]);

  const enregistrerPreferences = useCallback((p: Preferences) => {
    setPreferences(p);
    setPreferencesLues(true);
    ecrire(clePreferences, p);
  }, [clePreferences]);

  const valeur = useMemo<Donnees>(() => ({
    offres: {
      ...offres,
      recharger: () => {
        setOffres((prec) => ({ ...prec, chargement: true, erreur: false }));
        if (pageOffres === 1) setVersionOffres((v) => v + 1); else setPageOffres(1);
      },
      chargerPlus: () => {
        setOffres((prec) => ({ ...prec, chargement: true, erreur: false }));
        setPageOffres((p) => p + 1);
      },
      memoriser,
      trouver,
    },
    candidatures: {
      ...candidatures,
      recharger: () => {
        setCandidatures((prec) => ({ ...prec, chargement: true, erreur: false }));
        setVersionCandidatures((v) => v + 1);
      },
    },
    sauvegardes: { ids, estSauvee: (id) => ids.includes(id), basculer },
    consultees: { liste: consultees, marquer },
    recherches: { liste: recherches, ajouter, retirer, vider },
    preferences: { valeur: preferences, enregistrer: enregistrerPreferences, renseignees: preferencesLues },
    cv: { fichier: cv, definir: setCv },
  }), [offres, pageOffres, memoriser, trouver, candidatures, ids, basculer, consultees, marquer, recherches, ajouter, retirer, vider, preferences, enregistrerPreferences, preferencesLues, cv]);

  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}
