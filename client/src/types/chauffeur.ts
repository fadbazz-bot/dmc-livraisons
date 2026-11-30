/** Module chauffeur : suivi GPS, missions et preuves de livraison. Calqué sur Code.gs (section « MODULE CHAUFFEUR »). */

export type StatutMission = "a_recuperer" | "recupere" | "arrive" | "livre" | "echec";

export interface PointClient {
  lat: number;
  lon: number;
  rayon: number;
  confirmePar: string;
  confirmeLe: string;
}

export interface MissionChauffeur {
  expId: string;
  numCmd: string;
  client: string;
  adresse: string;
  contact: string;
  telephone: string;
  commentaireClient: string;
  demandeDecharge: boolean;
  datePrevue: string;
  urgent: boolean;
  typeMouvement: string;
  commentaire: string;
  etat: string;
  statut: StatutMission;
  point: PointClient | null;
  pointConnu: boolean;
  tRecupere: string | null;
  tArrive: string | null;
  tLivre: string | null;
  tEchec: string | null;
  echecMotif: string;
}

export interface JourneeChauffeur {
  debut: string | null;
  fin: string | null;
  actif: boolean;
  kmReel: number | null;
}

export interface MissionsChauffeurReponse {
  chauffeur: { id: string; nom: string; plaque: string; codeGps: string };
  journee: JourneeChauffeur | null;
  gps: { dernierPointAt: string; ageMin: number; precisionM: number | null; batterie: number | null } | null;
  missions: MissionChauffeur[];
  params: { rayonDefautM: number; photosMin: number; photosMax: number; silenceMin: number };
}

/** Position relevée sur l'appareil au moment du clic. */
export interface PositionAppareil {
  lat: number;
  lon: number;
  accuracy: number;
  /** Instant (ms) où le GPS a mesuré cette position */
  fixTs: number;
}

export type EtapeChauffeur = "recupere" | "arrive" | "livre" | "echec";

export interface ActionChauffeur {
  /** Identifiant unique : une action rejouée (réseau coupé) n'est jamais comptée deux fois */
  clientId: string;
  /** Heure réelle du clic sur l'appareil (ms) */
  clientTs: number;
  type: "jalon" | "journee" | "controle" | "plein";
  payload: Record<string, unknown>;
  /** Pour l'affichage de la file d'attente */
  libelle: string;
}

export interface MissionResume {
  expId: string;
  numCmd: string;
  client: string;
  statut: StatutMission;
  tRecupere: string | null;
  tArrive: string | null;
  tLivre: string | null;
  tEchec: string | null;
  recup: { lat: number; lon: number } | null;
  livraison: { lat: number; lon: number } | null;
  distClientM: number | null;
  horsZone: boolean;
  pointAConfirmer: boolean;
  signataire: string;
  signee: boolean;
  nbPhotos: number;
  echecMotif: string;
  commentaire: string;
  distReelKm: number | null;
  distOptKm: number | null;
  dureeReelMin: number | null;
  dureeOptMin: number | null;
  detourPct: number | null;
  arretMin: number | null;
  reserves: string;
  blFileId: string;
}

export interface ChauffeurLive {
  id: string;
  nom: string;
  plaque: string;
  site: string;
  codeGps: string;
  email: string;
  journee: JourneeChauffeur | null;
  position: { lat: number; lon: number; at: string; ageMin: number; precisionM: number | null; vitesseKmh: number | null; batterie: number | null } | null;
  silencieux: boolean;
  enCours: { expId: string; numCmd: string; client: string; statut: StatutMission }[];
  jour: { livrees: number; echecs: number };
}

export interface FlotteLiveReponse {
  chauffeurs: ChauffeurLive[];
  silenceMin: number;
  at: string;
}

export interface TrajetChauffeurReponse {
  chauffeur: { id: string; nom: string; plaque: string };
  date: string;
  journee: JourneeChauffeur | null;
  kmReel: number;
  arretMin: number;
  nbPoints: number;
  /** [lat, lon, ms, km/h] */
  points: [number, number, number, number | null][];
  missions: MissionResume[];
}

export interface PreuveLivraison {
  expId: string;
  numCmd: string;
  client: string;
  clientId: string | null;
  adresse: string;
  point: PointClient | null;
  mission: MissionResume | null;
  traceReel: string;
  traceOpt: string;
  avis: { note: number; commentaire: string; at: string | null } | null;
  fichiers: { id: string; fileId: string; type: "livraison_client" | "signature" | "echec_livraison" | "reserve_livraison" | "bl_pdf"; at: string | null; acteurNom: string; url: string }[];
}

export interface ConfigGps {
  cle: string;
  chauffeurs: { id: string; nom: string; plaque: string; codeGps: string; email: string; actif: boolean }[];
}

// ─── Module chauffeur II : alertes, véhicules, tournée, suivi client, notation ──

export type TypeAlerte =
  | "GPS_COUPE" | "ARRET_PROLONGE" | "TRAJET_LONG" | "HORS_ZONE" | "BATTERIE" | "JOURNEE_NON_DEMARREE"
  | "VEHICULE" | "ENTRETIEN" | "RESERVE" | "AVIS_NEGATIF" | "KM_INCOHERENT";

export interface AlerteFlotte {
  at: string;
  type: TypeAlerte;
  chauffeur: string;
  expId: string;
  titre: string;
  texte: string;
}

export type NiveauCarburant = "plein" | "3/4" | "1/2" | "1/4" | "reserve";
export type EtatVehicule = "ok" | "dommage" | "probleme";
export type TypeReserve = "colis_abime" | "manquant" | "refus_partiel" | "autre";

export const LIBELLES_RESERVE: Record<TypeReserve, string> = {
  colis_abime: "Colis abîmé",
  manquant: "Marchandise manquante",
  refus_partiel: "Refus partiel du client",
  autre: "Autre réserve",
};

export interface EtatVehiculeChauffeur {
  plaque: string;
  dernierKm: number;
  departFait: boolean;
  retourFait: boolean;
}

export interface ControleVehiculeInput {
  type: "depart" | "retour";
  km: number;
  carburant: NiveauCarburant;
  etat: EtatVehicule;
  remarque: string;
  photos: string[];
  position?: { lat: number; lon: number };
}

export interface PleinInput {
  litres: number;
  montant: number;
  km: number;
  remarque?: string;
}

export interface TourneeOptimale {
  ordre: { expId: string; client: string; kmEtape?: number | null; minEtape?: number | null }[];
  kmOptimal?: number;
  minOptimal?: number;
  kmActuel?: number;
  minActuel?: number;
  gainKm?: number;
  gainMin?: number;
  nonLocalisees?: number;
  message?: string;
}

export interface LienSuivi {
  url: string;
  expireLe: string;
  telephone: string;
  client: string;
  message: string;
}

export interface VehiculeFlotte {
  plaque: string;
  libelle: string;
  chauffeurs: string[];
  kmGps: number;
  kmCompteur: number | null;
  dernierKm: number | null;
  litres: number;
  montant: number;
  pleins: number;
  consoL100: number | null;
  coutKm: number | null;
  entretien: {
    statut: "inconnu" | "ok" | "bientot" | "depasse";
    intervalleKm: number | null;
    dernierKm: number | null;
    dernierDate: string | null;
    restantKm: number | null;
  };
  controles: { departs: number; retours: number; anomalies: number };
}

export interface ControleVehicule {
  id: string;
  chauffeur: string;
  plaque: string;
  date: string;
  type: "depart" | "retour";
  at: string;
  km: number;
  carburant: NiveauCarburant;
  etat: EtatVehicule;
  remarque: string;
  fichiers: string[];
  lat: number | null;
  lon: number | null;
}

export interface KpiChauffeur {
  id: string;
  nom: string;
  plaque: string;
  score: number | null;
  livrees: number;
  echecs: number;
  tauxReussite: number | null;
  ponctualite: number | null;
  detourMoyenPct: number | null;
  horsZone: number;
  sansSignature: number;
  satisfaction: number | null;
  nbAvis: number;
  joursTravailles: number;
  controlesDepart: number;
  km: number;
}

export interface EtatModuleChauffeur {
  declencheurs: { nom: string; actif: boolean }[];
}

export interface InitModuleChauffeur extends EtatModuleChauffeur {
  maps: { ok: boolean; message: string };
  declencheursInstalles: string[];
  erreurDeclencheurs: string;
  tracesUrl: string;
}

/** Réponse PUBLIQUE de la page de suivi du client (aucune donnée interne). */
export interface SuiviClientReponse {
  ok: boolean;
  motif?: "invalide" | "expire" | "revoque";
  client?: string;
  numCmd?: string;
  statut?: StatutMission;
  etapes?: { recupere: string | null; arrive: string | null; livre: string | null; echec: string | null };
  chauffeur?: { prenom: string; plaque: string };
  position?: { lat: number; lon: number; ageSec: number } | null;
  destination?: { lat: number; lon: number } | null;
  eta?: { minutes: number; km: number } | null;
  echecMotif?: string;
  avis?: { note: number } | null;
  expireLe?: string;
}
