/**
 * Cache simple persisté dans localStorage, indexé par clé arbitraire.
 *
 * Pourquoi : Apps Script étant lent (~500 ms - 2 s par requête), on veut
 * afficher *quelque chose* immédiatement au démarrage de la page,
 * puis rafraîchir en arrière-plan. Cela rend l'app perçue "instantanée"
 * dès la deuxième visite, et améliore drastiquement l'UX terrain.
 *
 * Stratégie : à chaque succès de query React, on persiste le résultat ici.
 * Au mount, on l'hydrate via le paramètre `initialData` de useQuery.
 */

import { PREFIXE_CACHE_DEMO, PREFIXE_CACHE_REEL, demoActif } from "@/demo/mode";
import { FILIALE_PRINCIPALE, filialeId } from "@/lib/filiale";

/** La démo a son propre cache : elle ne lit ni n'écrase jamais celui de la vraie application. */
/** Chaque filiale a son propre cache : on ne montre jamais les données d'une filiale dans une autre. */
const prefixe = () => {
  const f = filialeId();
  return (demoActif() ? PREFIXE_CACHE_DEMO : PREFIXE_CACHE_REEL) + (f === FILIALE_PRINCIPALE ? "" : f + ":");
};

interface Envelope<T> {
  v: T;
  ts: number;
}

export function cacheGet<T>(key: string, maxAgeMs = 24 * 3600 * 1000): T | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(prefixe() + key);
    if (!raw) return undefined;
    const env = JSON.parse(raw) as Envelope<T>;
    if (Date.now() - env.ts > maxAgeMs) return undefined;
    return env.v;
  } catch {
    return undefined;
  }
}

export function cacheSet<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    const env: Envelope<T> = { v: value, ts: Date.now() };
    localStorage.setItem(prefixe() + key, JSON.stringify(env));
  } catch {
    // Quota plein ou JSON cyclique — on ignore, c'est juste un cache
  }
}

export function cacheClear(key?: string): void {
  if (typeof window === "undefined") return;
  if (key) {
    localStorage.removeItem(prefixe() + key);
    return;
  }
  Object.keys(localStorage)
    .filter((k) => k.startsWith(prefixe()))
    .forEach((k) => localStorage.removeItem(k));
}

/**
 * Helper pour useQuery : retourne initialData + onSuccess qui persiste.
 *
 * Usage :
 *   const { data } = useQuery({
 *     queryKey: ["expeditions"],
 *     queryFn: () => api.expeditions.list(),
 *     ...persistedCache("expeditions"),
 *   });
 */
export function persistedCache<T>(key: string, maxAgeMs = 24 * 3600 * 1000) {
  const initialData = cacheGet<T>(key, maxAgeMs);
  return {
    initialData,
    // Important : si on a initialData récente, on évite un refetch immédiat
    initialDataUpdatedAt: initialData !== undefined ? cacheTs(key) : undefined,
  };
}

function cacheTs(key: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = localStorage.getItem(prefixe() + key);
    if (!raw) return 0;
    return (JSON.parse(raw) as Envelope<unknown>).ts;
  } catch {
    return 0;
  }
}
