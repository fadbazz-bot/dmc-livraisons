import type { MagasinZone } from "@/types/magasins";

/**
 * Portée des données selon le rôle : ce que chacun a le droit de filtrer.
 *  - admin, commercial, chef de flotte : tous les sites, tous les magasins
 *  - coordinateur : son site (tous les magasins de ce site)
 *  - responsable : son site et son type de magasin (parc, dépôt, showroom, SAV)
 */

export const ZONES_MAGASIN: MagasinZone[] = ["Parc Acier", "Dépôt Quincaillerie", "Showroom", "SAV"];
/** Sites de la filiale en cours (modifié sur place au chargement d'une autre filiale : lib/filiale.ts). */
export const SITES: string[] = ["Dakar", "Diamniadio"];
/** Filiale principale (DMC Sénégal) : conserve la règle historique « Diamniadio sinon Dakar ». */
export const etatSites = { principale: true };

export type CategorieZone = "parc" | "depot" | "showroom" | "sav" | "autre";

export function categorieZone(zone: string | null | undefined): CategorieZone {
  const z = String(zone || "").toLowerCase();
  if (z.includes("parc")) return "parc";
  if (z.includes("dépôt") || z.includes("depot")) return "depot";
  if (z.includes("showroom")) return "showroom";
  if (z.includes("sav")) return "sav";
  return "autre";
}

/** Site d'un magasin : le site dont le nom figure dans le nom du magasin (le plus long d'abord). */
export function siteDeZone(zone: string | null | undefined): string {
  const z = String(zone || "").toLowerCase();
  for (const s of [...SITES].sort((a, b) => b.length - a.length)) if (z.includes(s.toLowerCase())) return s;
  if (etatSites.principale) return z.includes("diamniadio") ? "Diamniadio" : "Dakar";
  return SITES[0] ?? "";
}

export interface Portee {
  siteFixe: string | null;
  zoneFixe: MagasinZone | null;
}

/** Sites d'un compte : « Diamniadio, Thiès » donne deux sites (vue sur plusieurs sites) ; vide = tous les sites. */
export function sitesDe(site?: string | null): string[] {
  return String(site || "").split(/[,;/+&]|\s+et\s+/i).map((x) => x.trim()).filter(Boolean);
}
/** Vrai si le compte n'est limité à aucun site, ou si ce site fait partie des siens. */
export function siteAutorise(siteCompte: string | null | undefined, site: string): boolean {
  const l = sitesDe(siteCompte).map((x) => x.toLowerCase());
  return !l.length || l.includes(String(site || "").trim().toLowerCase());
}

export function porteeDe(user: { role?: string; site?: string; zone?: string } | null | undefined): Portee {
  if (!user) return { siteFixe: null, zoneFixe: null };
  if (user.role === "coordinateur") return { siteFixe: sitesDe(user.site).length === 1 ? sitesDe(user.site)[0] : null, zoneFixe: null };
  if (user.role === "responsable") {
    const cat = categorieZone(user.zone);
    const zoneFixe = ZONES_MAGASIN.find((z) => categorieZone(z) === cat) ?? null;
    return { siteFixe: sitesDe(user.site).length === 1 ? sitesDe(user.site)[0] : null, zoneFixe: cat === "autre" ? null : zoneFixe };
  }
  return { siteFixe: null, zoneFixe: null };
}

/** Une zone d'expédition correspond-elle au magasin choisi (même type de magasin) ? */
export function memeMagasin(zoneExp: string | null | undefined, zoneChoisie: string): boolean {
  return !zoneChoisie || categorieZone(zoneExp) === categorieZone(zoneChoisie);
}
