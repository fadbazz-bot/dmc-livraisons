/**
 * Magasins de la filiale en cours (DMC Sénégal par défaut). La liste est remplacée sur place au chargement de la
 * configuration d'une autre filiale (voir lib/filiale.ts) : les écrans la relisent à chaque affichage.
 * Liste de départ : les magasins DMC.
 * Chacun correspond à une combinaison Site × Zone et a un email dédié
 * qui reçoit la notification de nouvelle commande.
 */

export interface Magasin {
  id: string;
  label: string;
  site: string;
  zone: MagasinZone;
  email: string;
}

export const MAGASINS_DMC: Magasin[] = [
  // 6 magasins historiques
  { id: "parc_dakar",      label: "Parc Dakar",          site: "Dakar",      zone: "Parc Acier",          email: "livraison.parc.dkr@dmcsen.com" },
  { id: "parc_diam",       label: "Parc Diamniadio",     site: "Diamniadio", zone: "Parc Acier",          email: "livraison.parc.diamniadio@dmcsen.com" },
  { id: "showroom_dakar",  label: "Showroom Dakar",      site: "Dakar",      zone: "Showroom",            email: "comptoir.dkr@dmcsen.com" },
  { id: "showroom_diam",   label: "Showroom Diamniadio", site: "Diamniadio", zone: "Showroom",            email: "comptoir.diam@dmcsen.com" },
  { id: "depot_dakar",     label: "Dépôt Dakar",         site: "Dakar",      zone: "Dépôt Quincaillerie", email: "depot_quincaillerie_mco1@dmcsen.com" },
  { id: "depot_diam",      label: "Dépôt Diamniadio",    site: "Diamniadio", zone: "Dépôt Quincaillerie", email: "depot.diamniadio@dmcsen.com" },
  // 2 ateliers SAV ajoutés (issus de l'XLSX historique)
  { id: "atelier_sav_diam", label: "Atelier SAV Diamniadio", site: "Diamniadio", zone: "SAV", email: "sav@dmcsen.com" },
  { id: "atelier_sav_col",  label: "Atelier SAV Colobane",   site: "Dakar",      zone: "SAV", email: "technicien@dmcsen.com" },
];

export type MagasinSite = string;
export type MagasinZone = "Parc Acier" | "Showroom" | "Dépôt Quincaillerie" | "SAV";

export const MAGASINS: Magasin[] = MAGASINS_DMC.map((m) => ({ ...m }));

export function magasinsForSite(site: MagasinSite): Magasin[] {
  return MAGASINS.filter((m) => m.site === site);
}

export function findMagasin(id: string): Magasin | undefined {
  return MAGASINS.find((m) => m.id === id);
}
