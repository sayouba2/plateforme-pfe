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
import { AppState } from 'react-native';

import { ErreurApi, ErreurConfiguration, type Profil } from './api';
import { useNav } from './nav';
import {
  changerMotDePasseSession,
  fermerSession,
  messageConnexion,
  modifierProfilSession,
  ouvrirSession,
  restaurerSession,
  verifierSession,
} from './session';

export type EtatSession = 'verification' | 'connecte' | 'deconnecte' | 'blocage';

interface SessionContexte {
  readonly etat: EtatSession;
  readonly profil: Profil | null;
  readonly access: string | null;
  readonly erreurBlocage: string;
  readonly messageExpiration: string;
  readonly connecter: (email: string, motDePasse: string) => Promise<string>;
  readonly deconnecter: () => Promise<string>;
  readonly modifierMotDePasse: (actuel: string, nouveau: string) => Promise<string>;
  readonly modifierProfil: (prenom: string, nom: string) => Promise<string>;
  readonly gererExpiration: () => void;
  readonly reessayer: () => void;
}

const Contexte = createContext<SessionContexte | null>(null);

export function useSession(): SessionContexte {
  const ctx = useContext(Contexte);
  if (!ctx) throw new Error('SessionProvider manquant.');
  return ctx;
}

const EXPIRATION = 'Votre session a expiré. Veuillez vous reconnecter.';

export function SessionProvider({ children, surResolution }: {
  children: ReactNode;
  /** Appelé une seule fois quand l'état initial (session restaurée ou non) est connu. */
  surResolution: (connecte: boolean) => void;
}) {
  const { reset } = useNav();
  const [etat, setEtat] = useState<EtatSession>('verification');
  const [profil, setProfil] = useState<Profil | null>(null);
  const [access, setAccess] = useState<string | null>(null);
  const [erreurBlocage, setErreurBlocage] = useState('');
  const [messageExpiration, setMessageExpiration] = useState('');
  const accessRef = useRef<string | null>(null);
  const verrou = useRef(false);
  const resolu = useRef(false);

  const synchroniser = useCallback((p: Profil | null, jeton: string | null) => {
    accessRef.current = jeton;
    setAccess(jeton);
    setProfil(p);
  }, []);

  const reprendre = useCallback(async () => {
    if (verrou.current) return;
    verrou.current = true;
    try {
      const enSession = accessRef.current !== null;
      const session = accessRef.current
        ? await verifierSession(accessRef.current)
        : await restaurerSession();
      synchroniser(session?.profil ?? null, session?.access ?? null);
      setMessageExpiration(enSession && !session ? EXPIRATION : '');
      setEtat(session ? 'connecte' : 'deconnecte');
      if (enSession && !session) reset('login');
      if (!resolu.current) {
        resolu.current = true;
        surResolution(Boolean(session));
      }
    } catch (cause) {
      synchroniser(null, null);
      setErreurBlocage(cause instanceof ErreurConfiguration
        ? cause.message
        : 'Votre session n’a pas pu être vérifiée. Réessayez dans un instant.');
      setEtat('blocage');
      resolu.current = false;
      reset('splash');
    } finally {
      verrou.current = false;
    }
  }, [synchroniser, reset, surResolution]);

  useEffect(() => {
    void reprendre();
    const abonnement = AppState.addEventListener('change', (etatApp) => {
      if (etatApp === 'active' && accessRef.current) void reprendre();
    });
    return () => abonnement.remove();
  }, [reprendre]);

  const gererExpiration = useCallback(() => {
    synchroniser(null, null);
    setMessageExpiration(EXPIRATION);
    setEtat('deconnecte');
    reset('login');
  }, [synchroniser, reset]);

  const connecter = useCallback(async (email: string, motDePasse: string) => {
    if (verrou.current) return '';
    const adresse = email.trim();
    if (!adresse || !motDePasse) return 'Saisissez votre adresse e-mail et votre mot de passe.';
    verrou.current = true;
    try {
      const session = await ouvrirSession(adresse, motDePasse);
      synchroniser(session.profil, session.access);
      setMessageExpiration('');
      setEtat('connecte');
      return '';
    } catch (cause) {
      return messageConnexion(cause);
    } finally {
      verrou.current = false;
    }
  }, [synchroniser]);

  const deconnecter = useCallback(async () => {
    if (verrou.current) return '';
    verrou.current = true;
    try {
      await fermerSession();
      synchroniser(null, null);
      setEtat('deconnecte');
      reset('login');
      return '';
    } catch {
      return 'La déconnexion n’a pas été confirmée. Réessayez.';
    } finally {
      verrou.current = false;
    }
  }, [synchroniser, reset]);

  const modifierProfil = useCallback(async (prenom: string, nom: string) => {
    if (verrou.current || !accessRef.current) return '';
    const p = prenom.trim();
    const n = nom.trim();
    if (!p || !n) return 'Le prénom et le nom sont obligatoires.';
    verrou.current = true;
    try {
      const misAJour = await modifierProfilSession(accessRef.current, p, n);
      synchroniser(misAJour, accessRef.current);
      return '';
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return EXPIRATION;
      }
      return 'Impossible de mettre à jour votre profil. Vérifiez votre saisie.';
    } finally {
      verrou.current = false;
    }
  }, [synchroniser, gererExpiration]);

  const modifierMotDePasse = useCallback(async (actuel: string, nouveau: string) => {
    if (verrou.current || !accessRef.current) return '';
    verrou.current = true;
    try {
      const nouvelAccess = await changerMotDePasseSession(accessRef.current, actuel, nouveau);
      synchroniser(profil, nouvelAccess);
      return '';
    } catch (cause) {
      if (cause instanceof ErreurApi && cause.statut === 422) {
        return 'Mot de passe actuel incorrect ou nouveau mot de passe trop faible.';
      }
      if (cause instanceof ErreurApi && cause.statut === 401) {
        gererExpiration();
        return EXPIRATION;
      }
      return 'La mise à jour du mot de passe a échoué.';
    } finally {
      verrou.current = false;
    }
  }, [synchroniser, gererExpiration, profil]);

  const valeur = useMemo<SessionContexte>(() => ({
    etat, profil, access, erreurBlocage, messageExpiration,
    connecter, deconnecter, modifierMotDePasse, modifierProfil, gererExpiration,
    reessayer: () => {
      setEtat('verification');
      void reprendre();
    },
  }), [etat, profil, access, erreurBlocage, messageExpiration, connecter, deconnecter, modifierMotDePasse, modifierProfil, gererExpiration, reprendre]);

  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}
