import type { AuthSession, Utilisateur } from "@/types/domain";

/** Comptes de la démo — tous fictifs. Un compte par rôle pour passer d'un écran à l'autre pendant la présentation. */
export interface CompteDemo {
  cle: string;
  libelle: string;
  description: string;
  utilisateur: Utilisateur;
}

const u = (id: string, nom: string, role: Utilisateur["role"], site: string, zone: string, extra: Partial<Utilisateur> = {}): Utilisateur => ({
  id, nom, role, site, zone, actif: true,
  email: `${nom.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "")}@demo.dmc`,
  ...extra,
});

export const COMPTES_DEMO: CompteDemo[] = [
  { cle: "admin", libelle: "Administrateur", description: "Tout voir : KPI, flotte, utilisateurs, réglages",
    utilisateur: u("U-ADM", "Administrateur Démo", "admin", "", "") },
  { cle: "commercial", libelle: "Commercial", description: "Crée les demandes de livraison et suit ses commandes",
    utilisateur: u("U-COM1", "Awa Ndiaye", "commercial", "Dakar", "") },
  { cle: "garde", libelle: "Poste de garde", description: "Contrôle les entrées et valide les sorties du site",
    utilisateur: u("U-GAR1", "Ousmane Thiam", "chef_poste", "Dakar", "", { pinAuth: true } as Partial<Utilisateur>) },
  { cle: "showroom", libelle: "Agent showroom", description: "Autorise les clients à entrer au showroom",
    utilisateur: u("U-SHW1", "Pape Samb", "agent_showroom", "Dakar", "Showroom") },
  { cle: "responsable", libelle: "Responsable magasin", description: "Confirme l'arrivée du client et lance le chargement",
    utilisateur: u("U-RESP1", "Ibrahima Diop", "responsable", "Dakar", "Parc Acier") },
  { cle: "coordinateur", libelle: "Coordinateur", description: "Aide les agents et corrige les erreurs du terrain",
    utilisateur: u("U-COO1", "Aminata Kane", "coordinateur", "Dakar", "") },
  { cle: "flotte", libelle: "Responsable chauffeurs", description: "Planning, carte en direct, preuves, véhicules",
    utilisateur: u("U-FLO", "Mamadou Diallo", "chef_flotte", "", "") },
  { cle: "flotte_simple", libelle: "Responsable chauffeurs (vue simple)", description: "Attribue les chauffeurs au Kanban et voit le planning, rien d'autre",
    utilisateur: u("U-FLO2", "Cheikh Sarr", "chef_flotte", "", "", { niveauFlotte: "simple" }) },
  { cle: "chauffeur", libelle: "Chauffeur", description: "Application mobile : missions, GPS, signature client",
    utilisateur: u("U-CHF1", "Modou Mbaye", "chauffeur", "Dakar", "") },
];

export function compteParCle(cle: string): CompteDemo {
  return COMPTES_DEMO.find((c) => c.cle === cle) ?? COMPTES_DEMO[0];
}

/** Session ouverte pour un compte de démo (jeton factice : jamais envoyé nulle part). */
export function sessionDemo(cle: string): AuthSession {
  return { ...compteParCle(cle).utilisateur, token: "DEMO", pinAuth: cle === "garde" || cle === "showroom" || cle === "chauffeur" };
}

export function cleDepuisSession(email: string): string {
  return COMPTES_DEMO.find((c) => c.utilisateur.email === email)?.cle ?? "admin";
}
