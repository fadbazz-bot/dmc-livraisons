import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, EVENT_SESSION_EXPIREE } from "@/api/appsScript";
import type { AuthSession } from "@/types/domain";
import { activerDemo, cleSession, demoActif, desactiverDemo } from "@/demo/mode";
import { sessionDemo } from "@/demo/comptes";
import { queryClient } from "@/lib/queryClient";
import { CONFIG_DMC_DEFAUT, FILIALE_PRINCIPALE, appliquerConfigFiliale, configEnCache, configPretePour, memoriserConfig, type ConfigFiliale } from "@/lib/filiale";

interface AuthContextValue {
  user: AuthSession | null;
  loading: boolean;
  error: string | null;
  loginWithGoogle: (credential: string) => Promise<AuthSession>;
  loginWithPin: (site: string, pin: string) => Promise<AuthSession>;
  logout: () => void;
  /** Mode démo : données fictives, aucun contact avec le vrai serveur */
  demo: boolean;
  entrerDemo: (cle: string) => void;
  changerCompteDemo: (cle: string) => void;
  quitterDemo: () => void;
  /** Sites et magasins de la filiale de la session sont chargés (l'application attend sinon) */
  configPrete: boolean;
  configErreur: string | null;
  rechargerConfig: () => void;
  /** Administrateur du groupe : ouvre une session dans une autre filiale */
  changerFiliale: (id: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readPersistedSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(cleSession());
    if (!raw) return null;
    const s = JSON.parse(raw) as AuthSession;
    // Le rôle « contrôleur » a été fusionné dans « coordinateur » (anciennes sessions déjà ouvertes)
    if ((s.role as string) === "controleur") s.role = "coordinateur";
    return s;
  } catch {
    return null;
  }
}

function writePersistedSession(session: AuthSession | null): void {
  if (typeof window === "undefined") return;
  if (session) {
    localStorage.setItem(cleSession(), JSON.stringify(session));
  } else {
    localStorage.removeItem(cleSession());
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthSession | null>(() => readPersistedSession());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState<boolean>(() => demoActif());
  const [configPrete, setConfigPrete] = useState<boolean>(() => {
    const s = readPersistedSession();
    return !s || demoActif() || configPretePour(s.filiale ?? FILIALE_PRINCIPALE);
  });
  const [configErreur, setConfigErreur] = useState<string | null>(null);
  const [rechargement, setRechargement] = useState(0);

  // Re-synchronise localStorage à chaque changement
  useEffect(() => {
    writePersistedSession(user);
  }, [user]);

  const loginWithGoogle = useCallback(async (credential: string) => {
    setLoading(true);
    setError(null);
    try {
      const session = await api.auth.googleLogin(credential);
      // Enregistré AVANT l'affichage de l'écran suivant : ses premiers appels doivent déjà porter le jeton
      writePersistedSession(session);
      setUser(session);
      return session;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  const loginWithPin = useCallback(async (site: string, pin: string) => {
    setLoading(true);
    setError(null);
    try {
      const session = await api.auth.pinLogin(site, pin);
      writePersistedSession(session);
      setUser(session);
      return session;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(() => {
    writePersistedSession(null);
    setUser(null);
    setError(null);
    // Désinscrit l'auto-select Google Sign-In si actif
    window.google?.accounts.id.disableAutoSelect();
  }, []);

  /** Ouvre la démo sur un compte fictif. La vraie session (autre clé de stockage) n'est jamais touchée. */
  const ouvrirCompteDemo = useCallback((cle: string) => {
    const session = sessionDemo(cle);
    queryClient.clear();
    writePersistedSession(session);
    setUser(session);
    setError(null);
    window.location.hash = "#/";
  }, []);

  const entrerDemo = useCallback((cle: string) => {
    activerDemo();
    setDemo(true);
    ouvrirCompteDemo(cle);
  }, [ouvrirCompteDemo]);

  const changerCompteDemo = useCallback((cle: string) => ouvrirCompteDemo(cle), [ouvrirCompteDemo]);

  const quitterDemo = useCallback(() => {
    desactiverDemo();
    try { indexedDB.deleteDatabase("dmc-chauffeur-demo"); } catch { /* sans effet */ }
    queryClient.clear();
    setDemo(false);
    setUser(readPersistedSession());
    setError(null);
    window.location.hash = "#/";
  }, []);

  // Sites et magasins de la filiale de la session : cache d'abord (affichage immédiat), serveur ensuite.
  useEffect(() => {
    if (!user) return;
    const id = demo ? FILIALE_PRINCIPALE : user.filiale || FILIALE_PRINCIPALE;
    const cache = configEnCache(id);
    if (cache) appliquerConfigFiliale(cache);
    else if (id === FILIALE_PRINCIPALE) appliquerConfigFiliale(CONFIG_DMC_DEFAUT);
    setConfigPrete(id === FILIALE_PRINCIPALE || !!cache);
    setConfigErreur(null);
    let annule = false;
    api.filiales.config(user.email).then((c) => {
      if (annule) return;
      const cfg: ConfigFiliale = { id: c.id, nom: c.nom, principale: c.principale, sites: c.sites, magasins: c.magasins, adminGroupe: c.adminGroupe };
      if (!demo) memoriserConfig(cfg);
      appliquerConfigFiliale(cfg);
      setConfigPrete(true);
      setUser((u) => (u && u.email === user.email && (u.filialeNom !== c.nom || u.adminGroupe !== c.adminGroupe) ? { ...u, filiale: c.id, filialeNom: c.nom, adminGroupe: c.adminGroupe } : u));
    }).catch((e) => {
      if (annule) return;
      if (!cache && id !== FILIALE_PRINCIPALE) setConfigErreur(e instanceof Error ? e.message : String(e));
    });
    return () => { annule = true; };
  }, [user?.email, user?.filiale, demo, rechargement]);

  const rechargerConfig = useCallback(() => setRechargement((n) => n + 1), []);

  const changerFiliale = useCallback(async (id: string) => {
    const session = await api.filiales.basculer(id);
    queryClient.clear();
    writePersistedSession(session);
    setUser(session);
    window.location.hash = "#/";
  }, []);

  // Responsable des chauffeurs : le niveau de visibilité et les vues autorisées peuvent avoir été changés par l'admin
  // depuis la dernière connexion. On les relit à chaque ouverture (et on garde la dernière valeur connue en attendant).
  useEffect(() => {
    if (!user || (user.role !== "chef_flotte" && user.role !== "commercial")) return;
    let annule = false;
    api.referentiels.monAccesFlotte(user.email).then((a) => {
      if (annule) return;
      setUser((u) => {
        if (!u || u.email !== user.email) return u;
        const sup = !!a.superviseurFlotte;
        const memes = u.niveauFlotte === a.niveau && JSON.stringify(u.vuesFlotte ?? null) === JSON.stringify(a.vues) && !!u.superviseurFlotte === sup;
        return memes ? u : { ...u, niveauFlotte: a.niveau, vuesFlotte: a.vues, superviseurFlotte: sup };
      });
    }).catch(() => { /* hors ligne : on garde la dernière valeur connue ; le serveur refuse de toute façon ce qui n'est pas permis */ });
    return () => { annule = true; };
  }, [user?.email, user?.role]);

  // Session expirée ou sans jeton (ex. connexion ouverte avant la mise en place des sessions sécurisées)
  useEffect(() => {
    const surExpiration = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      const raison = /\(([^)]+)\)\s*$/.exec(detail ?? "")?.[1];
      writePersistedSession(null);
      setUser(null);
      setError(`Votre session a expiré. Reconnectez-vous.${raison ? ` (${raison})` : ""}`);
      window.google?.accounts.id.disableAutoSelect();
    };
    window.addEventListener(EVENT_SESSION_EXPIREE, surExpiration);
    return () => window.removeEventListener(EVENT_SESSION_EXPIREE, surExpiration);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, error, loginWithGoogle, loginWithPin, logout, demo, entrerDemo, changerCompteDemo, quitterDemo, configPrete, configErreur, rechargerConfig, changerFiliale }),
    [user, loading, error, loginWithGoogle, loginWithPin, logout, demo, entrerDemo, changerCompteDemo, quitterDemo, configPrete, configErreur, rechargerConfig, changerFiliale],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé dans un AuthProvider");
  return ctx;
}
