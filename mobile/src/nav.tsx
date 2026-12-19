import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { BackHandler } from 'react-native';

import type { CandidatureEtudiant, OffreCatalogue } from './api';

// Paramètres de chaque écran (undefined = aucun paramètre).
export type Routes = {
  splash: undefined;
  onboarding: undefined;
  login: undefined;
  register: undefined;
  forgot: undefined;
  verify: { canal: 'email' | 'phone'; cible: string };
  reset: undefined;
  resetDone: undefined;
  quizRoles: undefined;
  quizTypes: undefined;
  home: undefined;
  messages: undefined;
  saved: undefined;
  categories: undefined;
  search: { q?: string } | undefined;
  filters: { q?: string; location?: string } | undefined;
  results: { q: string; location?: string };
  job: { offre: OffreCatalogue };
  apply: { offre: OffreCatalogue };
  applySuccess: { offre: OffreCatalogue };
  applications: undefined;
  applicationDetail: { candidature: CandidatureEtudiant };
  assistant: undefined;
  companies: undefined;
  company: { nom: string };
  category: { secteur: string };
  profile: undefined;
  editProfile: undefined;
  resume: undefined;
  preferences: undefined;
  settings: undefined;
  changePassword: undefined;
  stage: undefined;
};

export type NomRoute = keyof Routes;
type Entree = { [K in NomRoute]: { name: K; params: Routes[K] } }[NomRoute];
type Args<K extends NomRoute> = undefined extends Routes[K] ? [params?: Routes[K]] : [params: Routes[K]];

export const ONGLETS: readonly NomRoute[] = ['home', 'messages', 'saved', 'categories'];

interface Navigation {
  readonly route: Entree;
  readonly profondeur: number;
  readonly push: <K extends NomRoute>(name: K, ...args: Args<K>) => void;
  readonly replace: <K extends NomRoute>(name: K, ...args: Args<K>) => void;
  readonly reset: <K extends NomRoute>(name: K, ...args: Args<K>) => void;
  readonly pop: () => void;
  readonly menuOuvert: boolean;
  readonly setMenuOuvert: (ouvert: boolean) => void;
}

const NavContext = createContext<Navigation | null>(null);

export function useNav(): Navigation {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('NavProvider manquant.');
  return nav;
}

function creerEntree<K extends NomRoute>(name: K, args: Args<K>): Entree {
  return { name, params: args[0] } as Entree;
}

export function NavProvider({ initial, children }: { initial: NomRoute; children: ReactNode }) {
  const [pile, setPile] = useState<Entree[]>([{ name: initial, params: undefined } as Entree]);
  const [menuOuvert, setMenuOuvert] = useState(false);

  const push = useCallback(<K extends NomRoute>(name: K, ...args: Args<K>) => {
    setPile((p) => [...p, creerEntree(name, args)]);
  }, []);
  const replace = useCallback(<K extends NomRoute>(name: K, ...args: Args<K>) => {
    setPile((p) => [...p.slice(0, -1), creerEntree(name, args)]);
  }, []);
  const reset = useCallback(<K extends NomRoute>(name: K, ...args: Args<K>) => {
    setMenuOuvert(false);
    setPile([creerEntree(name, args)]);
  }, []);
  const pop = useCallback(() => {
    setPile((p) => (p.length > 1 ? p.slice(0, -1) : p));
  }, []);

  const profondeur = pile.length;
  const route = pile[profondeur - 1] as Entree;

  useEffect(() => {
    const abonnement = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menuOuvert) {
        setMenuOuvert(false);
        return true;
      }
      if (profondeur > 1) {
        pop();
        return true;
      }
      if (route.name !== 'home' && ONGLETS.includes(route.name)) {
        setPile([{ name: 'home', params: undefined }]);
        return true;
      }
      return false;
    });
    return () => abonnement.remove();
  }, [menuOuvert, profondeur, pop, route.name]);

  const valeur = useMemo<Navigation>(
    () => ({ route, profondeur, push, replace, reset, pop, menuOuvert, setMenuOuvert }),
    [route, profondeur, push, replace, reset, pop, menuOuvert],
  );

  return <NavContext.Provider value={valeur}>{children}</NavContext.Provider>;
}

export type EcranProps<K extends NomRoute> = { params: Routes[K] };
export type Ecrans = { [K in NomRoute]: ComponentType<EcranProps<K>> };

export function Routeur({ ecrans }: { ecrans: Ecrans }) {
  const { route, profondeur } = useNav();
  const Ecran = ecrans[route.name] as ComponentType<{ params: unknown }>;
  return <Ecran key={`${profondeur}:${route.name}`} params={route.params} />;
}
