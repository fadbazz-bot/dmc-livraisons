import type { ChauffeurFlotte, ClientLivraisonInterne, MotifRetard, MotifRetardFlotte, Utilisateur } from "@/types/domain";
import { COMPTES_DEMO } from "./comptes";

/** Données de référence fictives de la démo (aucun nom réel de client ou d'employé). */

export const SITE_DAKAR = { lat: 14.7392, lon: -17.4467 };
export const SITE_DIAM = { lat: 14.72, lon: -17.19 };

export interface ClientDemo {
  id: string;
  nom: string;
  lieu: string;
  lat: number;
  lon: number;
  contact: string;
  /** Adresse GPS pas encore confirmée par DMC */
  pointConnu: boolean;
}

const CLIENTS_BRUTS: [string, string, number, number, string, boolean][] = [
  ["Baobab Construction", "Almadies, Dakar", 14.7447, -17.5256, "M. Cheikh Gaye", true],
  ["Teranga Métal", "Rufisque", 14.7167, -17.2733, "Mme Ndeye Sarr", true],
  ["Atlantique Travaux", "Plateau, Dakar", 14.6708, -17.438, "M. Lamine Dione", true],
  ["Sahel Charpente", "Pikine", 14.7549, -17.39, "M. Abdou Mendy", true],
  ["Kayor Industries", "Sébikotane", 14.7478, -17.1397, "Mme Marème Tine", true],
  ["Casamance Habitat", "Mermoz, Dakar", 14.7043, -17.4747, "M. Jean Diatta", true],
  ["Niayes Agro-Équipements", "Keur Massar", 14.7843, -17.3182, "M. Samba Kâ", true],
  ["Lac Rose Immobilier", "Lac Rose", 14.838, -17.232, "Mme Coumba Wade", false],
  ["Pointe Sarène Hôtels", "Ngor, Dakar", 14.7516, -17.5109, "M. Alassane Seck", true],
  ["Cap Vert Menuiserie", "Guédiawaye", 14.7692, -17.405, "M. Modou Lô", true],
  ["Saloum Logistique", "Bargny", 14.6987, -17.2288, "Mme Fatim Sylla", true],
  ["Joal Pêche Équipements", "Yoff, Dakar", 14.7553, -17.4668, "M. Pathé Niang", true],
  ["Thiès Fer & Béton", "Diamniadio", 14.7189, -17.1856, "M. Ibra Camara", true],
  ["Mbour Résidences", "Parcelles Assainies", 14.76, -17.444, "Mme Astou Ba", true],
  ["Rufisque Plomberie", "Rufisque Est", 14.715, -17.265, "M. Daouda Thiaw", false],
  ["Keur Massar Matériaux", "Keur Massar", 14.79, -17.3, "M. Oumar Badji", true],
  ["Almadies Design", "Almadies, Dakar", 14.747, -17.519, "Mme Rokhaya Fall", true],
  ["Ouakam Électricité", "Ouakam, Dakar", 14.7239, -17.4906, "M. Serigne Mbacké", true],
  ["Yoff Soudure", "Yoff, Dakar", 14.748, -17.475, "M. Malick Gning", true],
  ["Ndiaye & Frères Quincaillerie", "Médina, Dakar", 14.68, -17.45, "M. Tidiane Ndiaye", true],
];

export const CLIENTS: ClientDemo[] = CLIENTS_BRUTS.map(([nom, lieu, lat, lon, contact, pointConnu], i) => ({
  id: `CLI-${String(i + 1).padStart(2, "0")}`, nom, lieu, lat, lon, contact, pointConnu,
}));

export function telephoneClient(i: number): string {
  return `77 555 02 ${String(10 + i).padStart(2, "0")}`;
}

export function clientsReferentiel(): ClientLivraisonInterne[] {
  return CLIENTS.map((c, i) => ({
    id: c.id,
    codeClient: `C${String(1000 + i * 7)}`,
    nomClient: c.nom,
    codeCommercial: i % 3 === 0 ? "AWN" : i % 3 === 1 ? "CHF" : "MAS",
    autorise: i !== 14,
    autoriseException: i === 14,
    lieuLivraison: c.lieu,
    contact: c.contact,
    telephone: telephoneClient(i),
    email: `contact${i + 1}@client-demo.sn`,
    demandeDecharg: i % 4 === 0,
    demandeLivraison: true,
    commentaire: i === 7 ? "Accès par la piste, appeler avant d'arriver" : i === 0 ? "Livrer avant 16 h" : "",
    actif: true,
  }));
}

export interface ChauffeurDemo extends ChauffeurFlotte {
  prenom: string;
  libelleVehicule: string;
}

export const CHAUFFEURS: ChauffeurDemo[] = [
  { id: "CH-01", nom: "Modou Mbaye", prenom: "Modou", plaque: "DK-4521-AB", site: "Dakar", telephone: "77 555 11 01", actif: true, email: "modou.mbaye@demo.dmc", codeGps: "DMC001", libelleVehicule: "Camion plateau 10 T" },
  { id: "CH-02", nom: "Alioune Cissé", prenom: "Alioune", plaque: "DK-7788-CD", site: "Dakar", telephone: "77 555 11 02", actif: true, email: "alioune.cisse@demo.dmc", codeGps: "DMC002", libelleVehicule: "Camion grue 6 T" },
  { id: "CH-03", nom: "Babacar Faye", prenom: "Babacar", plaque: "DK-3105-EF", site: "Dakar", telephone: "77 555 11 03", actif: true, email: "babacar.faye@demo.dmc", codeGps: "DMC003", libelleVehicule: "Camionnette 3 T" },
  { id: "CH-04", nom: "Ibou Sy", prenom: "Ibou", plaque: "DK-9042-GH", site: "Diamniadio", telephone: "77 555 11 04", actif: true, email: "ibou.sy@demo.dmc", codeGps: "DMC004", libelleVehicule: "Camion plateau 10 T" },
  { id: "CH-05", nom: "Omar Ndoye", prenom: "Omar", plaque: "DK-6617-IJ", site: "Diamniadio", telephone: "77 555 11 05", actif: true, email: "omar.ndoye@demo.dmc", codeGps: "DMC005", libelleVehicule: "Camion benne 8 T" },
  { id: "CH-06", nom: "Lamine Badji", prenom: "Lamine", plaque: "DK-2290-KL", site: "Dakar", telephone: "77 555 11 06", actif: true, email: "lamine.badji@demo.dmc", codeGps: "DMC006", libelleVehicule: "Camionnette 3 T" },
];

export const MOTIFS_FLOTTE: MotifRetardFlotte[] = [
  { id: "MF-1", libelle: "Camion en panne", categorie: "transport" },
  { id: "MF-2", libelle: "Embouteillages exceptionnels", categorie: "transport" },
  { id: "MF-3", libelle: "Client absent à l'adresse", categorie: "client" },
  { id: "MF-4", libelle: "Marchandise non prête", categorie: "stock" },
  { id: "MF-5", libelle: "Accès chantier impossible", categorie: "client" },
  { id: "MF-6", libelle: "Commande reçue trop tard", categorie: "organisation" },
];

export const MOTIFS_RETARD: MotifRetard[] = [
  { id: "MR-1", libelle: "Client arrivé en retard", categorie: "client" },
  { id: "MR-2", libelle: "Rupture partielle de stock", categorie: "stock" },
  { id: "MR-3", libelle: "Chariot élévateur indisponible", categorie: "organisation" },
  { id: "MR-4", libelle: "Chargement complexe (colis longs)", categorie: "organisation" },
  { id: "MR-5", libelle: "Attente du bon de commande", categorie: "client" },
  { id: "MR-6", libelle: "Problème de pont-bascule", categorie: "transport" },
];

/** Utilisateurs de la démo : les 8 comptes de connexion + le reste d'une équipe réaliste. */
export function utilisateursDemo(): Utilisateur[] {
  const base: Utilisateur[] = COMPTES_DEMO.map((c) => ({ ...c.utilisateur }));
  const mk = (id: string, nom: string, role: Utilisateur["role"], site: string, zone: string, extra: Partial<Utilisateur> = {}): Utilisateur => ({
    id, nom, role, site, zone, actif: true,
    email: `${nom.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]+/g, ".")}@demo.dmc`,
    ...extra,
  });
  return [
    ...base,
    mk("U-COM2", "Cheikh Fall", "commercial", "Dakar", ""),
    mk("U-COM3", "Mariama Sow", "commercial", "Diamniadio", "", { superviseurFlotte: true }),
    mk("U-COM4", "Daouda Kébé", "commercial", "Diamniadio", ""),
    mk("U-RESP2", "Fatou Sarr", "responsable", "Dakar", "Dépôt Quincaillerie"),
    mk("U-RESP3", "Moussa Ba", "responsable", "Dakar", "Showroom"),
    mk("U-RESP4", "Seydou Gueye", "responsable", "Diamniadio", "Parc Acier"),
    mk("U-RESP5", "Khady Mbow", "responsable", "Diamniadio", "Dépôt Quincaillerie"),
    mk("U-RESP6", "Aïssatou Ndao", "responsable", "Diamniadio", "Showroom"),
    mk("U-GAR2", "Cheikhou Sène", "chef_poste", "Diamniadio", ""),
    mk("U-SHW2", "Bineta Cissokho", "agent_showroom", "Diamniadio", "Showroom"),
    mk("U-COO2", "Boubacar Sy", "coordinateur", "Diamniadio", ""),
    ...CHAUFFEURS.slice(1).map((c, i) => mk(`U-CHF${i + 2}`, c.nom, "chauffeur", c.site, "")),
  ];
}
