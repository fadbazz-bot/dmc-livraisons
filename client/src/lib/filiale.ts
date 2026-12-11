/**
 * Filiales : même application, un classeur Google par filiale.
 * - La filiale en cours est portée par la session (jeton signé) ; avant connexion, elle vient du choix fait sur
 *   l'écran de connexion ou du lien (?f=…). Sans rien de tout cela : DMC Sénégal, la filiale principale.
 * - Les sites et magasins de la filiale en cours remplacent sur place MAGASINS et SITES : les écrans les relisent
 *   à chaque affichage, sans avoir à passer la configuration partout.
 */
import { MAGASINS, MAGASINS_DMC, type Magasin } from "@/types/magasins";
import { SITES, etatSites } from "@/lib/portee";
import { cleSession } from "@/demo/mode";

export const FILIALE_PRINCIPALE = "dmc";
const CLE_CHOIX = "dmc.filiale.choix";
const CLE_CONFIG = "dmc.filiale.config.";

export interface ConfigFiliale {
  id: string;
  nom: string;
  principale: boolean;
  sites: string[];
  magasins: Magasin[];
  adminGroupe?: boolean;
}

const norm = (id: unknown) => String(id ?? "").trim().toLowerCase();

/** Filiale demandée par le lien (?f=abc), avant ou après le « # ». */
function filialeDuLien(): string {
  try {
    const m = /[?&]f=([^&#]+)/.exec(window.location.search + "&" + window.location.hash);
    return m ? norm(decodeURIComponent(m[1])) : "";
  } catch {
    return "";
  }
}

/** Les pages publiques (suivi client, rendez-vous) suivent toujours le lien reçu, pas la session de l'appareil. */
function pagePublique(): boolean {
  return /^#\/(suivi|rdv)\//.test(window.location.hash);
}

export function filialeId(): string {
  if (typeof window === "undefined") return FILIALE_PRINCIPALE;
  const lien = filialeDuLien();
  if (pagePublique() && lien) return lien;
  try {
    const raw = localStorage.getItem(cleSession());
    const f = raw ? norm((JSON.parse(raw) as { filiale?: string }).filiale) : "";
    if (f) return f;
    return norm(localStorage.getItem(CLE_CHOIX)) || lien || FILIALE_PRINCIPALE;
  } catch {
    return lien || FILIALE_PRINCIPALE;
  }
}

/** Choix de l'écran de connexion (avant d'avoir une session). */
export function choisirFilialeConnexion(id: string): void {
  try { localStorage.setItem(CLE_CHOIX, norm(id) || FILIALE_PRINCIPALE); } catch { /* sans stockage : filiale principale */ }
}
export function filialeChoisieConnexion(): string {
  try { return norm(localStorage.getItem(CLE_CHOIX)) || filialeDuLien() || FILIALE_PRINCIPALE; } catch { return FILIALE_PRINCIPALE; }
}

// ─── Configuration (sites, magasins) ─────────────────────────────────────────────────────

export const CONFIG_DMC_DEFAUT: ConfigFiliale = {
  id: FILIALE_PRINCIPALE, nom: "DMC Sénégal", principale: true, sites: ["Dakar", "Diamniadio"], magasins: MAGASINS_DMC,
};

let configActive: ConfigFiliale = CONFIG_DMC_DEFAUT;
const abonnes = new Set<() => void>();

export function configFilialeActive(): ConfigFiliale {
  return configActive;
}
export function abonnerConfigFiliale(f: () => void): () => void {
  abonnes.add(f);
  return () => { abonnes.delete(f); };
}

/** Applique la configuration d'une filiale : remplace sur place les sites et magasins utilisés par tous les écrans. */
export function appliquerConfigFiliale(c: ConfigFiliale): void {
  configActive = c;
  SITES.splice(0, SITES.length, ...c.sites);
  MAGASINS.splice(0, MAGASINS.length, ...c.magasins.map((m) => ({ ...m })));
  etatSites.principale = c.principale;
  abonnes.forEach((f) => f());
}

export function configEnCache(id: string): ConfigFiliale | null {
  try {
    const raw = localStorage.getItem(CLE_CONFIG + norm(id));
    return raw ? (JSON.parse(raw) as ConfigFiliale) : null;
  } catch {
    return null;
  }
}
export function memoriserConfig(c: ConfigFiliale): void {
  try { localStorage.setItem(CLE_CONFIG + c.id, JSON.stringify(c)); } catch { /* cache facultatif */ }
}

/** Au démarrage : DMC est prêt tout de suite ; une autre filiale attend sa configuration (cache ou serveur). */
export function configPretePour(id: string): boolean {
  if (norm(id) === FILIALE_PRINCIPALE) return true;
  return !!configEnCache(id);
}
