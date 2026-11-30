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
  type: "jalon" | "journee";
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
  fichiers: { id: string; fileId: string; type: "livraison_client" | "signature" | "echec_livraison"; at: string | null; acteurNom: string; url: string }[];
}

export interface ConfigGps {
  cle: string;
  chauffeurs: { id: string; nom: string; plaque: string; codeGps: string; email: string; actif: boolean }[];
}
