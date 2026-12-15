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
  /** Ordre de visite conseillé par la planification automatique (1 = premier) */
  rang?: number | null;
  expId: string;
  numCmd: string;
  client: string;
  adresse: string;
  contact: string;
  telephone: string;
  commentaireClient: string;
  /** Précision donnée par le commercial pour cette livraison (ex. camion 12 m) */
  commentaireLivraison?: string;
  /** Le contact/téléphone ci-dessus a été donné par le commercial pour cette livraison */
  contactDonneParCommercial?: boolean;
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
  retours?: RetourMarchandise[];
  params: { rayonDefautM: number; photosMin: number; photosMax: number; silenceMin: number; blObligatoire?: boolean };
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
  type: "jalon" | "journee" | "controle" | "plein" | "chargement" | "accident";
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
  fichiers: { id: string; fileId: string; type: "livraison_client" | "bl_signe" | "signature" | "echec_livraison" | "reserve_livraison" | "bl_pdf"; at: string | null; acteurNom: string; url: string }[];
}

export interface ConfigGps {
  cle: string;
  /** Filiale de la clé ; parametreFiliale (ex. « filiale=abj ») est à ajouter à l'adresse du suiveur hors filiale principale */
  filiale?: string;
  parametreFiliale?: string;
  chauffeurs: { id: string; nom: string; plaque: string; codeGps: string; email: string; actif: boolean }[];
}

// ─── Module chauffeur II : alertes, véhicules, tournée, suivi client, notation ──

export type TypeAlerte =
  | "GPS_COUPE" | "ARRET_PROLONGE" | "TRAJET_LONG" | "HORS_ZONE" | "BATTERIE" | "JOURNEE_NON_DEMARREE"
  | "VEHICULE" | "ENTRETIEN" | "RESERVE" | "AVIS_NEGATIF" | "KM_INCOHERENT"
  | "ACCIDENT" | "SURCHARGE" | "PROPRETE" | "KM_ECART" | "DOCUMENT" | "CARBURANT" | "CHECKLIST" | "RDV" | "RECLAMATION" | "ATELIER" | "RETOUR";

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
export type Proprete = "propre" | "correcte" | "sale";
export const LIBELLES_PROPRETE: Record<Proprete, string> = { propre: "Propre", correcte: "Correcte", sale: "Sale" };
/** Points de la check-list de sécurité au départ (mêmes identifiants que CHECKLIST_ITEMS du serveur). */
export const POINTS_CHECKLIST = [
  { id: "pneus", label: "Pneus (état, pression)" },
  { id: "feux", label: "Feux et clignotants" },
  { id: "freins", label: "Freins" },
  { id: "niveaux", label: "Niveaux (huile, eau, liquide de frein)" },
  { id: "retros", label: "Rétroviseurs et pare-brise" },
  { id: "securite", label: "Équipements de sécurité (extincteur, triangle, gilet)" },
] as const;
export type Checklist = Record<string, boolean>;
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
  /** Charge utile du camion (tonnes), saisie dans Véhicules ; null = non renseignée */
  capaciteT: number | null;
  chargements: number;
  tonnageJourT: number;
  nbLivraisonsJour: number;
}

export interface ControleVehiculeInput {
  type: "depart" | "retour";
  km: number;
  carburant: NiveauCarburant;
  etat: EtatVehicule;
  remarque: string;
  /** Tableau de bord (compteur) : preuve du kilométrage et de l'heure */
  photosCompteur: string[];
  /** État du camion : avant, arrière, côtés */
  photos: string[];
  proprete: Proprete;
  /** Check-list de sécurité (départ uniquement) : true = conforme */
  checklist?: Checklist;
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
  capaciteT: number | null;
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
  fichiersCompteur: string[];
  proprete: Proprete | "";
  checklist: Checklist | null;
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
  reclamation?: { possible: boolean; nb: number; max: number; types: Record<string, string> };
}

// ─── Tonnage / remplissage, accidents, rapport quotidien ─────────────────────

export interface ChargementInput {
  /** Tonnes chargées (ex. 8,5) */
  tonnage: number;
  remarque?: string;
  /** Photo du ticket de pesée ou du chargement (facultatif) */
  photoTicket?: string;
  position?: { lat: number; lon: number };
}

export interface Chargement {
  id: string;
  date: string;
  at: string;
  type: "interne" | "sous_traitant";
  chauffeur: string;
  plaque: string;
  transporteur: string;
  capaciteT: number | null;
  tonnageT: number;
  tauxPct: number | null;
  nbLivraisons: number | null;
  remarque: string;
  fichier: string;
  par: string;
}

export interface ResumeChargements {
  nb: number;
  tonnageT: number;
  tauxPct: number | null;
  sousRemplis: number;
  surcharges: number;
}

export interface ChargementsReponse {
  dateDebut: string;
  dateFin: string;
  chargements: Chargement[];
  resume: { total: ResumeChargements; interne: ResumeChargements; sousTraitant: ResumeChargements; ciblePct: number };
  sousTraitants: { plaque: string; transporteur: string; capaciteT: number | null; chauffeur: string }[];
}

export type GraviteAccident = "leger" | "materiel" | "corporel";
export const LIBELLES_GRAVITE: Record<GraviteAccident, string> = {
  leger: "Léger (sans dégât important)",
  materiel: "Dégâts matériels",
  corporel: "Avec blessé(s)",
};

export interface AccidentInput {
  gravite: GraviteAccident;
  description: string;
  photos: string[];
  blesses: boolean;
  tiers: boolean;
  tiersInfo?: string;
  police: boolean;
  /** false = le camion ne peut plus rouler */
  roulant: boolean;
  position?: { lat: number; lon: number; accuracy?: number };
}

export interface Accident {
  id: string;
  at: string;
  date: string;
  chauffeur: string;
  plaque: string;
  gravite: GraviteAccident;
  description: string;
  blesses: boolean;
  tiers: boolean;
  tiersInfo: string;
  police: boolean;
  roulant: boolean;
  lat: number | null;
  lon: number | null;
  precisionM: number | null;
  sourcePosition: string;
  adresse: string;
  fichiers: string[];
  livraisonsEnCours: string;
  statut: "ouvert" | "en_cours" | "clos";
  suite: string;
}

export interface AccidentsReponse {
  dateDebut: string;
  dateFin: string;
  accidents: Accident[];
  ouverts: number;
}

export interface ControleResume {
  fait: boolean;
  heure?: string;
  km?: number;
  carburant?: NiveauCarburant;
  etat?: EtatVehicule;
  proprete?: Proprete | "";
  photosCompteur?: number;
  photosEtat?: number;
}

export interface LigneRapportChauffeur {
  id: string;
  nom: string;
  plaque: string;
  journee: { debut: string | null; fin: string | null; finEstimee: boolean; dureeH: number | null; heuresSup: number };
  kmGps: number | null;
  kmCompteur: number | null;
  controleDepart: ControleResume;
  controleRetour: ControleResume;
  prevues: number;
  livrees: number;
  echecs: number;
  reserves: number;
  sansBl: number;
  tonnageT: number;
  capaciteT: number | null;
  tauxPct: number | null;
  accidents: number;
}

export interface IncidentRapport {
  type: string;
  heure: string;
  chauffeur: string;
  titre: string;
  detail: string;
}

export interface RapportQuotidien {
  date: string;
  activite: boolean;
  resume: {
    prevues: number; livrees: number; echecs: number; restantes: number;
    tauxReussitePct: number | null; ponctualitePct: number | null; chauffeursActifs: number;
    km: number; heuresSup: number; controlesManquants: number;
    tonnageT: number; tauxRemplissagePct: number | null; sousRemplis: number; surcharges: number; accidents: number;
  };
  chauffeurs: LigneRapportChauffeur[];
  sousTraitants: Chargement[];
  restantes: { expId: string; client: string; chauffeur: string }[];
  incidents: IncidentRapport[];
  ciblePct: number;
  journeeNormaleH: number;
}

export interface ParamsRapport {
  destinataires: string[];
  personnalise: boolean;
  heure: number;
  journeeNormaleH: number;
  ciblePct: number;
}

// ─── Lot 1 : documents, carburant, export mensuel ────────────────────────────

export type CibleDocument = "vehicule" | "chauffeur";
export type StatutDocument = "ok" | "bientot" | "expire" | "inconnu";

export interface DocumentFlotte {
  id: string;
  cible: CibleDocument;
  ref: string;
  nom: string;
  libelleCible: string;
  type: string;
  typeLabel: string;
  numero: string;
  echeance: string | null;
  jours: number | null;
  statut: StatutDocument;
  fichier: string;
  note: string;
  par: string;
  maj: string | null;
}

export interface DocumentManquant { cible: CibleDocument; ref: string; nom: string; type: string; typeLabel: string }

export interface DocumentsReponse {
  documents: DocumentFlotte[];
  manquants: DocumentManquant[];
  resume: { total: number; expires: number; bientot: number; manquants: number };
  cibles: { vehicules: { ref: string; libelle: string }[]; chauffeurs: { ref: string; libelle: string }[] };
  types: Record<CibleDocument, Record<string, string>>;
  requis: Record<CibleDocument, string[]>;
}

export interface DocumentInput {
  acteurEmail: string;
  id?: string;
  cible: CibleDocument;
  ref: string;
  type: string;
  echeance: string;
  numero?: string;
  note?: string;
  photo?: string;
}

export type FlagCarburant = "conso_elevee" | "km_stagnant" | "double_plein" | "prix_anormal";

export interface PleinAnalyse {
  id: string;
  ts: number;
  at: string;
  date: string;
  plaque: string;
  chauffeur: string;
  litres: number;
  montant: number;
  km: number;
  kmDepuis: number | null;
  conso: number | null;
  refConso: number | null;
  ecartPct: number | null;
  prixL: number | null;
  remarque: string;
  flags: FlagCarburant[];
}

export interface AnomaliesCarburantReponse {
  dateDebut: string;
  dateFin: string;
  prixRefL: number | null;
  seuilPct: number;
  libelles: Record<FlagCarburant, string>;
  camions: { plaque: string; pleins: number; litres: number; montant: number; anomalies: number; consoMoy: number | null }[];
  pleins: PleinAnalyse[];
  anomalies: number;
}

export interface ExportMensuel {
  mois: string;
  debut: string;
  fin: string;
  synthese: { livrees: number; echecs: number; reserves: number; km: number; heuresSup: number; litres: number; carburantFcfa: number; tonnageT: number; tauxRemplissagePct: number | null; accidents: number; anomaliesCarburant: number };
  chauffeurs: Record<string, string | number | null>[];
  vehicules: Record<string, string | number | null>[];
  chargements: Chargement[];
  sousTraitants: Record<string, string | number | null>[];
  accidents: Accident[];
  anomaliesCarburant: Record<string, string | number | null>[];
}

// ─── Lot 2 : relation client ─────────────────────────────────────────────────

export type CanalNotif = "aucun" | "twilio_sms" | "twilio_whatsapp" | "webhook";
export type TypeMessageClient = "en_route" | "livre" | "rdv" | "rdv_confirme";
export type StatutMessage = "envoye" | "echec" | "non_configure" | "sans_numero" | "simulation" | "ignore";

export interface ParamsNotifications {
  canal: CanalNotif;
  auto: boolean;
  pret: boolean;
  twilioConfigure: boolean;
  expediteur: string;
  webhookConfigure: boolean;
  modeles: Record<TypeMessageClient, string>;
  modelesDefaut: Record<TypeMessageClient, string>;
  libelles: Record<string, string>;
  variables: string[];
  peutModifier: boolean;
}

export interface ParamsNotificationsInput {
  acteurEmail: string;
  canal?: CanalNotif;
  auto?: boolean;
  twilioSid?: string;
  twilioToken?: string;
  expediteur?: string;
  webhookUrl?: string;
  modeles?: Record<string, string>;
}

export interface MessageClient {
  id: string;
  at: string | null;
  expId: string;
  client: string;
  telephone: string;
  canal: string;
  type: string;
  typeLabel: string;
  message: string;
  statut: StatutMessage;
  erreur: string;
  par: string;
}

export interface ResultatMessage {
  statut: StatutMessage;
  message: string;
  telephone: string;
  erreur?: string;
  lien: string;
  lienWhatsApp: string;
}

export interface RdvInfo { id: string; date: string; creneau: string; creneauLabel: string; source: string }

export interface RdvClientReponse {
  ok: boolean;
  motif?: "invalide" | "expire" | "revoque";
  client?: string;
  numCmd?: string;
  deja?: "en_cours" | "livre" | null;
  actuel?: RdvInfo | null;
  creneaux?: Record<string, string>;
  jours?: { date: string; creneaux: { id: string; label: string; libre: boolean }[] }[];
}

export interface LigneRdv {
  expId: string;
  client: string;
  numCmd: string;
  telephone: string;
  datePrevue: string | null;
  chauffeur: string;
  rdv: RdvInfo | null;
}

export interface RendezVousReponse { aPlanifier: LigneRdv[]; pris: LigneRdv[]; creneaux: Record<string, string>; capacite: number }

export interface Reclamation {
  id: string;
  at: string | null;
  expId: string;
  client: string;
  type: string;
  typeLabel: string;
  description: string;
  telephone: string;
  fichier: string;
  statut: "nouvelle" | "en_cours" | "resolue";
  ncId: string;
  suite: string;
  chauffeur: string;
}

export interface ReclamationsReponse { reclamations: Reclamation[]; ouvertes: number; types: Record<string, string> }

// ─── Lot 3 : pilotage (coûts, interne contre sous-traitants, tableau de bord direction) ───

export type CibleDepense = "vehicule" | "chauffeur" | "sous_traitant" | "general";

export interface DepenseFlotte {
  id: string;
  date: string;
  dateFin: string | null;
  cible: CibleDepense;
  ref: string;
  refLabel: string;
  categorie: string;
  categorieLabel: string;
  montant: number;
  mensuel: boolean;
  note: string;
  par: string;
}

export interface DepensesReponse {
  depenses: DepenseFlotte[];
  categories: Record<string, string>;
  cibles: Record<CibleDepense, string>;
  refs: Record<"vehicule" | "chauffeur" | "sous_traitant", { ref: string; libelle: string }[]>;
}

export interface DepenseInput {
  acteurEmail: string;
  id?: string;
  cible: CibleDepense;
  ref?: string;
  categorie: string;
  montant: number;
  date: string;
  mensuel: boolean;
  dateFin?: string;
  note?: string;
}

export interface MetriquesPilotage {
  livrees: number;
  echecs: number;
  reussitePct: number | null;
  sansBl: number;
  avisMoyen: number | null;
  nbAvis: number;
  km: number;
  litres: number;
  carburant: number;
  coutTotal: number;
  coutLivraison: number | null;
  coutTonne: number | null;
  tonnes: number;
  remplissagePct: number | null;
  accidents: number;
  reclamations: number;
  nonConformites: number;
  sousTraitanceCout: number;
  sousTraitanceTonnes: number;
}

export interface CoutVehicule {
  plaque: string;
  carburant: number;
  entretien: number;
  fixes: number;
  autres: number;
  generaux: number;
  total: number;
  km: number;
  livraisons: number;
  tonnes: number;
  coutLivraison: number | null;
  coutTonne: number | null;
  coutKm: number | null;
}

export interface CoutsInterne {
  vehicules: CoutVehicule[];
  total: number;
  carburant: number;
  entretien: number;
  fixes: number;
  autres: number;
  generaux: number;
  livraisons: number;
  tonnes: number;
  km: number;
  coutLivraison: number | null;
  coutTonne: number | null;
  coutKm: number | null;
  fixesSaisis: boolean;
  categories: { categorie: string; label: string; montant: number }[];
}

export interface CoutTransporteur {
  transporteur: string;
  voyages: number;
  tonnes: number;
  livraisons: number;
  cout: number;
  coutVoyage: number | null;
  coutTonne: number | null;
  coutLivraison: number | null;
}

export interface CoutsSousTraitance {
  transporteurs: CoutTransporteur[];
  cout: number;
  tonnes: number;
  livraisons: number;
  voyages: number;
  coutTonne: number | null;
  coutLivraison: number | null;
  coutVoyage: number | null;
  sansPrix: string[];
}

export interface ComparaisonCout { interne: number; sousTraitant: number; ecartPct: number; texte: string }

export interface PilotageReponse {
  debut: string;
  fin: string;
  debutPrec: string;
  finPrec: string;
  jours: number;
  actuel: MetriquesPilotage;
  precedent: MetriquesPilotage;
  serie: { date: string; livrees: number; echecs: number; carburant: number }[];
  aTraiter: { id: string; label: string; n: number; page: string; gravite: "rouge" | "orange" }[];
  couts: CoutsInterne;
  sousTraitance: CoutsSousTraitance;
  comparaison: { parTonne: ComparaisonCout | null; parLivraison: ComparaisonCout | null; notes: string[] };
  genereLe: string;
}

// ─── Lot 4 : opérations (tournées, prévision, atelier, retours) ───────────────────────────

export interface StopTournee { rang: number; expId: string; client: string; numCmd: string; creneau: string; urgent: boolean; localise: boolean; nouveau: boolean; chauffeurActuel: string; kmDepuisPrecedent: number | null }
export interface TourneePlanifiee { chauffeurId: string; nom: string; plaque: string; existantes: number; nouvelles: number; kmEstime: number; stops: StopTournee[] }
export interface PlanificationAuto {
  date: string;
  reaffecter: boolean;
  erreur: string;
  tournees: TourneePlanifiee[];
  aPlanifier: number;
  deja: number;
  depot: { lat: number; lon: number; source: "reglage" | "historique" | "defaut" };
  avertissements: string[];
  gain: { kmActuel: number; kmPropose: number } | null;
  kmTotal: number;
  coefRoute: number;
}
export interface JourCharge { date: string; prevues: number; nonAttribuees: number; avecRdv: number; chauffeursDispo: number; capacite: number; ratioPct: number; statut: "ok" | "tendu" | "surcharge" | "vide"; surplus: number; libre: number }
export interface PrevisionCharge { jours: JourCharge[]; capaciteParChauffeur: number; capaciteSource: "historique" | "defaut"; recommandations: string[]; sansDate: number; vehiculesAtelier: number }

export type TypeIntervention = "entretien" | "reparation" | "pneus" | "controle_technique" | "accident" | "autre";
export interface InterventionAtelier {
  id: string; plaque: string; type: TypeIntervention; typeLabel: string; description: string; entree: string; sortiePrevue: string | null; sortie: string | null;
  statut: "en_cours" | "termine" | "annule"; atelier: string; coutEstime: number | null; coutReel: number | null; km: number | null; par: string; enRetard: boolean; joursImmobilise: number | null;
}
export interface AtelierReponse { ouvertes: InterventionAtelier[]; terminees: InterventionAtelier[]; types: Record<TypeIntervention, string>; plaques: string[]; resume: { enCours: number; enRetard: number; coutMois: number } }
export interface InterventionInput { acteurEmail: string; id?: string; plaque: string; type: TypeIntervention; description: string; entree: string; sortiePrevue?: string; atelier?: string; coutEstime?: number }

export type StatutRetour = "a_planifier" | "planifie" | "recupere" | "termine" | "annule";
export interface RetourMarchandise {
  id: string; expId: string; client: string; numCmd: string; type: string; typeLabel: string; motif: string; motifLabel: string; description: string; statut: StatutRetour; statutLabel: string;
  datePrevue: string | null; chauffeurId: string; chauffeur: string; origine: string; reclamationId: string; par: string; at: string | null; tRecupere: string | null; fichier: string; noteFin: string; telephone: string;
}
export interface RetoursReponse { retours: RetourMarchandise[]; ouverts: number; types: Record<string, string>; motifs: Record<string, string>; statuts: Record<StatutRetour, string>; chauffeurs: { id: string; nom: string }[] }
export interface RetourInput { acteurEmail: string; type: string; motif: string; description: string; expId?: string; client?: string; reclamationId?: string }

// ─── Lot 5 : sécurité (journal, sauvegardes, alertes téléphone) ───────────────────────────

export interface JournalLigne { at: string; email: string; nom: string; role: string; action: string; libelle: string; cible: string; detail: string }
export interface JournalReponse { lignes: JournalLigne[]; total: number; tronque: boolean; utilisateurs: { email: string; nom: string }[]; actions: { action: string; libelle: string }[] }
export interface JournalFiltres { dateDebut?: string; dateFin?: string; email?: string; filtreAction?: string; q?: string }

export interface Sauvegarde { id: string; nom: string; type: "auto" | "manuelle" | "avant_restauration"; at: string; url: string }
export interface SauvegardesReponse { sauvegardes: Sauvegarde[]; garder: number; quotidienneActive: boolean; derniereAuto: string | null }
export interface ApercuSauvegarde { sauvegarde: Sauvegarde; feuilles: { nom: string; lignesSauvegarde: number; lignesActuelles: number | null }[] }

export interface ParamsPush {
  actif: boolean; configure: boolean; serveur: string; topic: string; contenu: "minimal" | "complet"; types: string[];
  typesDisponibles: { type: string; libelle: string }[]; peutModifier: boolean;
}
export interface ParamsPushInput { acteurEmail: string; generer?: boolean; topic?: string; serveur?: string; contenu?: "minimal" | "complet"; types?: string[]; actif?: boolean }
