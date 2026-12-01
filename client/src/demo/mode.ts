/**
 * Mode démo : l'application tourne entièrement dans le navigateur, avec des données fictives.
 * Aucun appel n'est envoyé au vrai serveur : le classeur Google, les e-mails et Google Chat ne sont jamais touchés.
 * Le drapeau est gardé dans le navigateur ; la session et le cache de la démo ont leurs propres clés,
 * ce qui les isole totalement des vraies sessions.
 */

const CLE_DRAPEAU = "dmc.demo.actif";
/** Une démo oubliée s'éteint toute seule au bout de 12 h (retour à l'application réelle). */
const DUREE_MAX_MS = 12 * 3600 * 1000;

export const CLE_SESSION_DEMO = "dmc.demo.session";
export const CLE_SESSION_REELLE = "dmc.session.v2";
export const PREFIXE_CACHE_DEMO = "dmc.demo.cache.";
export const PREFIXE_CACHE_REEL = "dmc.cache.v1.";
export const CLE_ETAT_DEMO = "dmc.demo.etat.v1";

export function demoActif(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const brut = localStorage.getItem(CLE_DRAPEAU);
    if (!brut) return false;
    const debut = Number(brut);
    if (!debut || Date.now() - debut > DUREE_MAX_MS) {
      localStorage.removeItem(CLE_DRAPEAU);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function activerDemo(): void {
  try {
    localStorage.setItem(CLE_DRAPEAU, String(Date.now()));
  } catch {
    /* stockage indisponible : la démo ne pourra pas démarrer */
  }
}

/** Éteint la démo et efface tout ce qui lui appartient (session, cache, état). */
export function desactiverDemo(): void {
  try {
    localStorage.removeItem(CLE_DRAPEAU);
    localStorage.removeItem(CLE_SESSION_DEMO);
    localStorage.removeItem(CLE_ETAT_DEMO);
    Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIXE_CACHE_DEMO))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* sans effet */
  }
}

/** Clé de stockage de la session selon le mode. */
export function cleSession(): string {
  return demoActif() ? CLE_SESSION_DEMO : CLE_SESSION_REELLE;
}
