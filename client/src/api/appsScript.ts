/**
 * Client API qui parle à l'Apps Script Web App de DMC Livraisons.
 *
 * Architecture :
 *   - Lectures : GET sur l'URL Apps Script avec ?action=...&param=...
 *   - Écritures : POST avec Content-Type: text/plain (évite le preflight CORS)
 *     Le body est un JSON, parsé par handleRequest() côté serveur.
 *
 * Important — CORS :
 *   Apps Script Web Apps n'envoient pas de header `Access-Control-Allow-Origin`
 *   par défaut, mais autorisent les requêtes "simples" (pas de preflight).
 *   On évite donc Content-Type: application/json qui déclencherait un preflight.
 *   Le Code.gs doit être patché pour parser les bodies text/plain comme du JSON
 *   (voir CHANGELOG.md dans apps-script/).
 */

import type {
  AccidentInput,
  AccidentsReponse,
  AnomaliesCarburantReponse,
  ApercuSauvegarde,
  AtelierReponse,
  JournalFiltres,
  JournalReponse,
  ParamsPush,
  ParamsPushInput,
  SauvegardesReponse,
  DepenseInput,
  InterventionInput,
  PlanificationAuto,
  PrevisionCharge,
  RetourInput,
  RetoursReponse,
  DepensesReponse,
  MessageClient,
  PilotageReponse,
  ParamsNotifications,
  ParamsNotificationsInput,
  RdvClientReponse,
  RendezVousReponse,
  ReclamationsReponse,
  ResultatMessage,
  TypeMessageClient,
  DocumentInput,
  DocumentsReponse,
  ExportMensuel,
  AlerteFlotte,
  ChargementInput,
  ChargementsReponse,
  ParamsRapport,
  RapportQuotidien,
  ConfigGps,
  ControleVehicule,
  ControleVehiculeInput,
  EtatModuleChauffeur,
  EtatVehiculeChauffeur,
  FlotteLiveReponse,
  InitModuleChauffeur,
  KpiChauffeur,
  LienSuivi,
  PleinInput,
  SuiviClientReponse,
  TourneeOptimale,
  VehiculeFlotte,
  JourneeChauffeur,
  MissionsChauffeurReponse,
  PreuveLivraison,
  TrajetChauffeurReponse,
} from "@/types/chauffeur";
import type {
  AuthSession,
  ChauffeurFlotte,
  ClientLivraisonInterne,
  Commande,
  CreateCommandeInput,
  CreateCommandeResult,
  EtatLivraison,
  Expedition,
  Kpi,
  KpiFlotte,
  LivraisonFlotte,
  NiveauFlotte,
  PrepareVeille,
  TypeMouvement,
  MotifRetard,
  MotifRetardFlotte,
  PhotoChargement,
  Utilisateur,
} from "@/types/domain";

import { cleSession, demoActif } from "@/demo/mode";
import { filialeId, type ConfigFiliale } from "@/lib/filiale";

const APPS_SCRIPT_URL =
  import.meta.env.VITE_APPS_SCRIPT_URL ||
  "https://script.google.com/macros/s/AKfycbxJ7zAiWOGniCg1dSDRfwEtO8oJifKIMNSaLfPtsoU4C-XT-hJehAc3g-Jx37pWWSyc/exec";

// ─── Helpers HTTP ─────────────────────────────────────────────────────────────

class ApiError extends Error {
  constructor(public action: string, message: string) {
    super(`[${action}] ${message}`);
    this.name = "ApiError";
  }
}

// ─── Mode démo : aucune requête réseau, un faux serveur répond depuis le navigateur ───────────

/** Les liens de suivi « DEMO-… » restent lisibles même sur un autre appareil (la démo se reconstruit à l'identique). */
function versDemo(action: string, params: Record<string, unknown>): boolean {
  if (demoActif()) return true;
  return ["getSuiviClient", "avisClient", "getRdvClient", "choisirRdv", "reclamationClient"].includes(action) && String(params.token ?? "").startsWith("DEMO-");
}

async function appelerDemo<T>(action: string, params: Record<string, unknown>): Promise<T> {
  const { appelDemo } = await import("@/demo/serveur");
  try {
    return await appelDemo<T>(action, params);
  } catch (e) {
    throw new ApiError(action, e instanceof Error ? e.message : String(e));
  }
}

type Primitive = string | number | boolean | null | undefined;
type ParamValue = Primitive | object | Primitive[] | object[];

// ─── Session sécurisée ───────────────────────────────────────────────────────
// Le jeton signé émis à la connexion est joint à chaque appel ; le serveur en déduit l'identité.
const ACTIONS_SANS_JETON = new Set(["googleLogin", "pinLogin", "getFilialesPubliques", "getSitesFiliale", "getSuiviClient", "avisClient", "getRdvClient", "choisirRdv", "reclamationClient", "gps"]);

function jetonSession(): string | undefined {
  try {
    const raw = localStorage.getItem(cleSession());
    return raw ? (JSON.parse(raw) as { token?: string }).token : undefined;
  } catch {
    return undefined;
  }
}

/** Session expirée côté serveur : on prévient l'application, qui déconnecte l'utilisateur. */
export const EVENT_SESSION_EXPIREE = "dmc:session-expiree";

function ajouterJeton(action: string, params: Record<string, ParamValue>): Record<string, ParamValue> {
  // La filiale accompagne chaque appel (le serveur la déduit du jeton quand il y en a un)
  const avecFiliale = params.filiale !== undefined ? params : { ...params, filiale: filialeId() };
  if (ACTIONS_SANS_JETON.has(action)) return avecFiliale;
  const token = jetonSession();
  return token ? { ...avecFiliale, token } : avecFiliale;
}

function buildUrl(action: string, rawParams: Record<string, ParamValue> = {}): string {
  const params = ajouterJeton(action, rawParams);
  const url = new URL(APPS_SCRIPT_URL);
  for (const [k, v] of Object.entries(params)) {
    if (k === "action" || v === undefined || v === null) continue;
    if (typeof v === "object") {
      url.searchParams.set(k, JSON.stringify(v));
    } else {
      url.searchParams.set(k, String(v));
    }
  }
  url.searchParams.set("action", action);
  return url.toString();
}

async function parseResponse<T>(action: string, res: Response, jetonEnvoye?: string): Promise<T> {
  // Apps Script peut répondre du HTML quand il y a une erreur d'autorisation.
  // On lit en texte puis on essaie JSON pour donner un message clair.
  const text = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError(action, `Réponse non-JSON reçue (HTTP ${res.status}). Premiers caractères : ${text.slice(0, 120)}`);
  }
  if (typeof data === "object" && data !== null && "error" in data && (data as { error: string }).error) {
    const message = (data as { error: string }).error;
    // On ne déconnecte que si la requête refusée portait le jeton ACTUEL : une réponse tardive d'un appel parti
    // avant la (re)connexion ne doit pas fermer la nouvelle session.
    if (message.startsWith("SESSION_EXPIREE") && !ACTIONS_SANS_JETON.has(action) && jetonEnvoye === jetonSession()) {
      window.dispatchEvent(new CustomEvent(EVENT_SESSION_EXPIREE, { detail: message }));
    }
    throw new ApiError(action, message);
  }
  return data as T;
}

async function apiGet<T>(action: string, params: Record<string, ParamValue> = {}): Promise<T> {
  if (versDemo(action, params)) return appelerDemo<T>(action, params);
  const jeton = ACTIONS_SANS_JETON.has(action) ? undefined : jetonSession();
  const res = await fetch(buildUrl(action, params), {
    method: "GET",
    redirect: "follow",
  });
  return parseResponse<T>(action, res, jeton);
}

async function apiPost<T>(action: string, payload: Record<string, ParamValue> = {}): Promise<T> {
  if (versDemo(action, payload)) return appelerDemo<T>(action, payload);
  const jeton = ACTIONS_SANS_JETON.has(action) ? undefined : jetonSession();
  const res = await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    redirect: "follow",
    // text/plain pour éviter le preflight CORS (Apps Script gère mal OPTIONS)
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    // « action » en dernier : aucun champ du payload ne doit pouvoir écraser le nom de l'action serveur
    body: JSON.stringify({ ...ajouterJeton(action, payload), action }),
  });
  return parseResponse<T>(action, res, jeton);
}

/**
 * Variante POST en form-encoded pour les endpoints qui historiquement
 * attendent ce format (notamment googleLogin qui était appelé en
 * application/x-www-form-urlencoded depuis le frontend GitHub Pages).
 */
async function apiPostForm<T>(action: string, payload: Record<string, string> = {}): Promise<T> {
  if (versDemo(action, payload)) return appelerDemo<T>(action, payload);
  const body = new URLSearchParams();
  body.set("action", action);
  body.set("filiale", filialeId());
  for (const [k, v] of Object.entries(payload)) {
    body.set(k, v);
  }
  const res = await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: body.toString(),
  });
  return parseResponse<T>(action, res);
}

// ─── Filiales ────────────────────────────────────────────────────────────────

export interface FilialeAdmin {
  id: string;
  nom: string;
  principale: boolean;
  actif: boolean;
  emailAdmin: string;
  webhookDefini: boolean;
  ssId: string;
  ssUrl: string;
}
export const filiales = {
  /** Écran de connexion : identifiant et nom des filiales actives. */
  publiques: () => apiGet<{ id: string; nom: string }[]>("getFilialesPubliques"),
  /** Écran de connexion (code PIN) : sites de la filiale choisie. */
  sitesPublics: (filiale: string) => apiGet<{ ok: true; sites: string[] }>("getSitesFiliale", { filiale }),
  /** Sites et magasins de la filiale en cours. */
  config: (acteurEmail: string) => apiGet<ConfigFiliale & { ok: true; types: { zone: string; court: string }[] }>("getConfigFiliale", { acteurEmail }),
  definirMagasins: (magasins: { id?: string; label?: string; site: string; zone: string; email?: string }[]) =>
    apiPost<ConfigFiliale & { ok: true }>("setMagasinsFiliale", { magasins }),
  admin: () => apiGet<FilialeAdmin[]>("getFilialesAdmin"),
  creer: (input: { nom: string; emailAdmin?: string }) => apiPost<{ ok: true; id: string; nom: string; ssUrl: string }>("creerFiliale", input),
  modifier: (input: { id: string; nom?: string; webhook?: string; emailAdmin?: string; actif?: boolean }) => apiPost<{ ok: true }>("modifierFiliale", input),
  /** L'administrateur du groupe passe dans une autre filiale : nouvelle session. */
  basculer: (filiale: string) => apiPost<AuthSession>("basculerFiliale", { filiale: filiale }),
};

// ─── Auth ────────────────────────────────────────────────────────────────────

export const auth = {
  /** Login Google : envoie le credential JWT renvoyé par GIS */
  googleLogin: (credential: string) =>
    apiPostForm<AuthSession>("googleLogin", { credential }),
  /** Login PIN poste de garde */
  pinLogin: (site: string, pin: string) =>
    apiGet<AuthSession>("pinLogin", { site, pin }),
};

// ─── Commandes & expéditions ─────────────────────────────────────────────────

export interface VerifCommandes {
  ok: true;
  nums: string[];
  doublons: string[];
  invalides: string[];
  conflits: Array<{ numCmd: string; expId: string; zone: string; statut: string; client: string; commercial: string; creeLe: string }>;
}

export const commandes = {
  list: (filters?: { site?: string; zone?: string; statut?: string }) =>
    apiGet<Commande[]>("getCommandes", filters ?? {}),
  create: (input: CreateCommandeInput) =>
    apiPost<CreateCommandeResult>("createCommande", input as unknown as Record<string, ParamValue>),
  /** Contrôle anti-doublon avant création : ces N° sont-ils déjà programmés dans ces magasins ? */
  verifier: (numCmds: string[], zones: string[]) =>
    apiGet<VerifCommandes>("verifierCommandes", { numCmds, zones }),
};

export const expeditions = {
  list: (filters?: { cmdId?: string; zone?: string; statut?: string; acteurEmail?: string }) =>
    apiGet<Expedition[]>("getExpeditions", filters ?? {}),
  get: (id: string) => apiGet<Expedition>("getExpedition", { id }),
  add: (input: { cmdId: string; zone: string; commercialEmail: string; commercialNom?: string }) =>
    apiPost<{ ok: true; expId: string; zone: string }>("addExpedition", input),
};

// ─── Jalons v2 — actions terrain ─────────────────────────────────────────────

interface ActeurContext {
  acteurEmail: string;
  acteurNom: string;
}

export const jalons = {
  // ── Flux v3 (4 jalons) ────────────────────────────────────────────────────
  entreeSite: (
    expId: string,
    ctx: ActeurContext & {
      plaque: string;
      chauffeur: string;
      numeroChauffeur?: string;
      photoPlaqueUrl?: string;
      photoPermisUrl?: string;
    },
  ) => apiPost<{ ok: true; tEntreeSite: string }>("jalon_entree_site", { expId, ...ctx }),

  /**
   * Entrée Showroom — l'agent showroom autorise le client à entrer par la porte
   * du showroom. Pas de vehicule/chauffeur obligatoire : le client peut être
   * à pied ("pieton") ou en voiture ("vehicule", plaque requise dans ce cas).
   */
  entreeShowroom: (
    expId: string,
    ctx: ActeurContext & {
      modeArrivee: "pieton" | "vehicule";
      plaque?: string;
    },
  ) => apiPost<{ ok: true; tEntreeSite: string }>("jalon_entree_showroom", { expId, ...ctx }),

  /** Sortie showroom — l'agent showroom valide la sortie du client (pas de photo requise) */
  sortieShowroom: (expId: string, ctx: ActeurContext) =>
    apiPost<{ ok: true; tSortieSite: string; dureeMin: number; enRetard: boolean }>(
      "jalon_sortie_showroom",
      { expId, ...ctx },
    ),

  /** Responsable magasin confirme l’arrivée du client (photo de sa plaque) → chargement enclenché */
  /**
   * Saisie du code (v3). Si `commandesChargees` est fourni et ne couvre
   * qu'une partie des N° commande de l'expédition, un reliquat est créé
   * automatiquement côté backend pour les commandes restantes (nouveau code,
   * nouvelle instruction) — voir la réponse `reliquat`.
   */
  saisieCode: (
    expId: string,
    ctx: ActeurContext & {
      /** plaque = photo de la plaque au magasin ; pieton = client sans véhicule */
      preuve: "plaque" | "pieton";
      photoPlaqueMagasin?: string;
      plaqueConforme?: boolean;
      commentaire?: string;
      commandesChargees?: string[];
    },
  ) =>
    apiPost<{
      ok: true;
      tSaisieCode: string;
      preuve: string;
      plaqueConforme: boolean;
      reliquat: { id: string; numCmdNav: string; zone: string } | null;
    }>("jalon_saisie_code", { expId, ...ctx }),

  /**
   * Sortie site avec photos véhicule chargé (au moins 1, plusieurs autorisées).
   * `derogationMotif` : requis si les photos de chargement du livreur sont insuffisantes.
   */
  sortieSite: (
    expId: string,
    ctx: ActeurContext & { photosVehiculeUrls: string[]; derogationMotif?: string; commandesChargees?: string[] },
  ) =>
    apiPost<{
      ok: true;
      tSortieSite: string;
      dureeMin: number;
      enRetard: boolean;
      nbPhotos: number;
      reliquat?: { id: string; numCmdNav: string; zone: string } | null;
    }>(
      "jalon_sortie_site",
      { expId, ...ctx },
    ),

  // ── Flux v2 (rétrocompat — à supprimer quand toutes les anciennes commandes sont closes) ──
  arriveeGuichet: (expId: string, ctx: ActeurContext) =>
    apiPost<{ ok: true; tArriveeGuichet: string }>("jalon_arrivee_guichet", { expId, ...ctx }),
  t1: (expId: string, ctx: ActeurContext) =>
    apiPost<{ ok: true; t1: string }>("jalon_t1", { expId, ...ctx }),
  t2: (expId: string, ctx: ActeurContext & { numeroBL: string }) =>
    apiPost<{ ok: true; t2: string }>("jalon_t2", { expId, ...ctx }),
  chargementFini: (
    expId: string,
    ctx: ActeurContext & { codeRetraitSaisi: string; photoChargementUrl: string },
  ) => apiPost<{ ok: true; tChargementFini: string }>("jalon_chargement_fini", { expId, ...ctx }),
};

// ─── Retards & justifications ────────────────────────────────────────────────

export const retards = {
  aJustifier: (zone?: string) => apiGet<Expedition[]>("getRetardsAJustifier", zone ? { zone } : {}),
  aValider: (site?: string) => apiGet<Expedition[]>("getRetardsAValider", site ? { site } : {}),

  justifier: (input: { expId: string; motifRetard: string[]; commentaireRetard?: string; acteurEmail: string }) =>
    apiPost<{ ok: true }>("justifierRetard", input),

  valider: (input: { expId: string; controleurEmail: string; commentaire?: string }) =>
    apiPost<{ ok: true }>("validerJustif", input),

  contredire: (input: { expId: string; controleurEmail: string; commentaire: string }) =>
    apiPost<{ ok: true }>("contredireJustif", input),
};

// ─── Référentiels ────────────────────────────────────────────────────────────

export const referentiels = {
  utilisateurs: (filters?: { role?: string; zone?: string; site?: string }) =>
    apiGet<Utilisateur[]>("getUtilisateurs", filters ?? {}),

  tousUtilisateurs: () => apiGet<Utilisateur[]>("getAllUtilisateurs"),

  ajouterUser: (input: {
    email: string;
    nom: string;
    role: string;
    site?: string;
    zone?: string;
    pin?: string;
    superviseurFlotte?: boolean;
    niveauFlotte?: NiveauFlotte;
  }) => apiPost<{ ok: true }>("addUser", input),

  modifierUser: (input: {
    id: string;
    email?: string;
    nom?: string;
    role?: string;
    site?: string;
    zone?: string;
    actif?: boolean;
    pin?: string;
    superviseurFlotte?: boolean;
    niveauFlotte?: NiveauFlotte;
  }) => apiPost<{ ok: true }>("updateUser", input),

  /** Vues de la flotte interne accessibles au responsable des chauffeurs en visibilité simple (réglage admin). */
  vuesFlotteSimple: () =>
    apiGet<{ ok: true; vues: string[]; defaut: string[]; fixes: string[]; catalogue: string[] }>("getVuesFlotteSimple"),
  definirVuesFlotteSimple: (vues: string[]) => apiPost<{ ok: true; vues: string[] }>("setVuesFlotteSimple", { vues }),
  /** Niveau et vues du compte connecté (le menu s'en sert). */
  monAccesFlotte: (acteurEmail: string) =>
    apiGet<{ niveau: NiveauFlotte; vues: string[] | null; superviseurFlotte?: boolean }>("getMonAccesFlotte", { acteurEmail }),

  desactiverUser: (id: string) => apiPost<{ ok: true }>("deleteUser", { id }),
  supprimerUser: (id: string) => apiPost<{ ok: true }>("hardDeleteUser", { id }),

  motifs: () => apiGet<MotifRetard[]>("getMotifsRetard"),
  ajouterMotif: (libelle: string, categorie?: string) =>
    apiPost<{ ok: true }>("addMotifRetard", { libelle, categorie }),
  modifierMotif: (input: { id: string; libelle?: string; actif?: boolean }) =>
    apiPost<{ ok: true }>("updateMotifRetard", input),
  supprimerMotif: (id: string) => apiPost<{ ok: true }>("deleteMotifRetard", { id }),
};

// ─── KPI ─────────────────────────────────────────────────────────────────────

export const kpi = {
  get: (params: { dateDebut: string; dateFin: string; site?: string; zone?: string; magasin?: string; acteurEmail?: string }) =>
    apiGet<Kpi>("getKpi", params),
};

// ─── Médias ──────────────────────────────────────────────────────────────────

export interface Media {
  id: string;
  expId: string;
  type: string; // 'plaque' | 'permis' | 'chargement' | ...
  dataUrl: string;
  acteurEmail: string;
  timestamp: string;
}

export const medias = {
  list: (expId: string, type?: string) =>
    apiGet<Media[]>("getMedias", type ? { expId, type } : { expId }),
  add: (input: { expId: string; type: string; dataUrl: string; acteurEmail: string }) =>
    apiPost<{ ok: true; id: string }>("addMedia", input),
};

// ─── Non-conformités ─────────────────────────────────────────────────────────

export type NcStatut = "ouverte" | "expliquee" | "contestee" | "action_en_cours" | "cloturee";

export interface NcHistorique {
  at: string;
  par: string;
  texte: string;
}

export interface NonConformite {
  id: string;
  type: string;
  typeLabel: string;
  expId: string | null;
  numCmd: string;
  client: string;
  numExpedition: string;
  site: string;
  zone: string;
  responsableEmail: string;
  creeLe: string;
  detail: string;
  statut: NcStatut;
  origine: string;
  explication: string;
  expliquePar: string;
  expliqueLe: string | null;
  motifs: string;
  /** Cause réelle du retard quand elle n'est pas le magasin (renseignée après enquête). Vide = le magasin. */
  imputation: string;
  imputationLabel: string;
  /** Personne désignée comme responsable du blocage (poste de garde / agent showroom) */
  imputeA?: string;
  imputeANom?: string;
  controleurEmail: string;
  decision: string;
  decisionLe: string | null;
  controleurCommentaire: string;
  action: string;
  actionEcheance: string | null;
  actionFaiteLe: string | null;
  clotureLe: string | null;
  limiteJustif: string | null;
  enRetardJustif: boolean;
  enRetardAction: boolean;
  historique: NcHistorique[];
}

export interface NcListe {
  liste: NonConformite[];
  types: { code: string; label: string; actif: boolean }[];
  imputations?: Imputation[];
}

export interface AgentSortie {
  email: string;
  nom: string;
  role: string;
  site: string;
}

export interface LivraisonBloquee {
  expId: string;
  site: string;
  posteEmail: string;
  posteNom: string;
  numCmd: string;
  client: string;
  zone: string;
  statut: string;
  showroom: boolean;
  plaque: string;
  chauffeur: string;
  entreeAt: string | null;
  arriveeAt: string | null;
  photosAt: string | null;
  derniereActiviteAt: string | null;
  ageH: number;
  tentatives: { at: string; acteurNom: string; message: string }[];
  nbTentatives: number;
  erreursDrive: number;
  suggestionAt: string | null;
  suggestionSource: string;
  suggestionDureeMin: number;
}

export interface Imputation {
  code: string;
  label: string;
}

/** Une étape (tronçon) de la livraison : de l'événement précédent à celui-ci. */
export interface FriseSegment {
  code: "entree" | "magasin" | "photos" | "sortie";
  label: string;
  acteurRole: string;
  acteurNom: string;
  acteurEmail: string;
  debut: string;
  fin: string | null;
  dureeMin: number;
  enCours: boolean;
  /** Causes les plus plausibles d'un retard sur cette étape (codes d'imputation). */
  suggestions: string[];
  /** Étape qui ne compte pas dans les 30 minutes (avant l'arrivée du client sur place) */
  horsDelai?: boolean;
}

export interface FriseJalon {
  code: string;
  label: string;
  at: string;
  acteurNom: string;
  acteurEmail: string;
  detail: string;
}

export interface FriseEvenement {
  jalon: string;
  at: string;
  acteurNom: string;
  acteurEmail: string;
  commentaire: string;
}

export interface FriseLivraison {
  expId: string;
  numCmd: string;
  client: string;
  site: string;
  zone: string;
  numExpedition: string;
  plaque: string;
  chauffeur: string;
  statut: string;
  showroom: boolean;
  delaiMaxMin: number;
  totalMin: number | null;
  termine: boolean;
  depasseMin: number;
  plusLongue: string;
  /** Le client est-il entré sur le site ? Le chrono des 30 min démarre à ce moment-là. */
  clientSurPlace?: boolean;
  /** Attente entre l'annonce du commercial et l'arrivée du client (analyse, hors délai) */
  attenteClientMin?: number | null;
  jalons: FriseJalon[];
  segments: FriseSegment[];
  evenements?: FriseEvenement[];
  ncs?: { id: string; type: string; typeLabel: string; statut: NcStatut; imputation: string }[];
}

export type NcDecision = "acceptee" | "contestee" | "confirmee";

/** Coordination : corriger les erreurs de validation (rôle coordinateur / admin). */
export const coordination = {
  annuler: (input: { expId: string; acteurEmail: string; motif: string }) =>
    apiPost<{ ok: true }>("annulerEtapeExpedition", input),
  transferer: (input: { deExpId: string; versExpId: string; acteurEmail: string; motif: string }) =>
    apiPost<{ ok: true }>("transfererEntree", input),
  corriger: (input: { expId: string; acteurEmail: string; motif: string; plaque?: string; chauffeur?: string; telChauffeur?: string }) =>
    apiPost<{ ok: true; modifications: string[] }>("corrigerEntree", input),
};

export const nonConformites = {
  lister: (acteurEmail: string, depuis?: string) =>
    apiGet<NcListe>("getNonConformites", depuis ? { acteurEmail, depuis } : { acteurEmail }),
  justifier: (input: {
    id: string;
    acteurEmail: string;
    explication: string;
    motifs?: string[];
    /** Cause réelle si ce n'est pas le magasin (garde, showroom, commercial, client, autre) */
    imputation?: string;
  }) => apiPost<{ ok: true }>("justifierNonConformite", input),
  /** Précision du coordinateur (2e niveau d'explication), avec correction possible de la cause */
  preciser: (input: { id: string; acteurEmail: string; texte: string; imputation?: string }) =>
    apiPost<{ ok: true }>("preciserNonConformite", input),
  /** Frise détaillée d'une livraison (durée de chaque étape + journal) */
  frise: (acteurEmail: string, expId: string) =>
    apiGet<FriseLivraison>("getFriseExpedition", { acteurEmail, expId }),
  /** Livraisons entrées sur site mais jamais sorties (heures connues, tentatives refusées, heure proposée) */
  bloquees: (acteurEmail: string, seuilH?: number) =>
    apiGet<{ livraisons: LivraisonBloquee[]; delaiMaxMin: number; agents: AgentSortie[] }>(
      "getLivraisonsBloquees",
      seuilH ? { acteurEmail, seuilH } : { acteurEmail },
    ),
  /** Fixe l'heure de sortie réelle de livraisons restées bloquées (tracé) */
  regulariser: (input: {
    acteurEmail: string;
    items: { expId: string; sortieAt: string; imputation?: string; imputeA?: string }[];
    commentaire: string;
  }) =>
    apiPost<{ ok: true; traitees: { expId: string; numCmd: string; dureeMin: number | null; enRetard: boolean }[]; ignorees: { expId: string; raison: string }[] }>(
      "regulariserSorties",
      input,
    ),
  /** Frises des livraisons récentes (coordinateur / admin) */
  frises: (acteurEmail: string, depuis?: string) =>
    apiGet<{ liste: FriseLivraison[]; imputations: Imputation[] }>(
      "getFrisesLivraisons",
      depuis ? { acteurEmail, depuis } : { acteurEmail },
    ),
  decider: (input: {
    id: string;
    acteurEmail: string;
    decision: NcDecision;
    commentaire?: string;
    /** Action corrective demandée (champ distinct de « action », qui désigne l'action serveur). */
    actionCorrective?: string;
    echeance?: string;
    imputation?: string;
  }) => apiPost<{ ok: true }>("decisionNonConformite", input),
  terminerAction: (input: { id: string; acteurEmail: string; commentaire: string }) =>
    apiPost<{ ok: true }>("terminerActionNonConformite", input),
  creer: (input: {
    acteurEmail: string;
    detail: string;
    site: string;
    zone?: string;
    numCmd?: string;
    client?: string;
    photo?: string;
  }) => apiPost<{ ok: true; id: string }>("creerNonConformite", input),
};

// ─── Photos de chargement (Google Drive) ─────────────────────────────────────

export const photos = {
  /** Envoie UNE photo (data URL) → enregistrée dans le dossier Drive de l'expédition */
  add: (input: { expId: string; dataUrl: string; acteurEmail: string; acteurNom: string }) =>
    apiPost<{ ok: true; id: string; fileUrl: string; folderUrl: string; count: number }>(
      "addPhotoChargement",
      input,
    ),
  list: (expId: string) =>
    apiGet<{ expId: string; folderUrl: string | null; min: number; max: number; photos: PhotoChargement[] }>(
      "getPhotosChargement",
      { expId },
    ),
  remove: (input: { photoId: string; acteurEmail: string; acteurNom: string }) =>
    apiPost<{ ok: true; count: number }>("deletePhotoChargement", input),
  /** Le livreur a terminé : trace le jalon dans l'historique */
  terminer: (input: { expId: string; acteurEmail: string; acteurNom: string }) =>
    apiPost<{ ok: true; count: number; folderUrl: string }>("terminerPhotosChargement", input),
};

// ─── Administration : nettoyage des données ──────────────────────────────────

export interface DonneesOnglet {
  ok: true;
  table: string;
  headers: string[];
  /** Index de la colonne qui porte l'identifiant de ligne */
  idCol: number;
  rows: { id: string; cells: (string | number | boolean | null)[] }[];
  total: number;
  tronque: boolean;
}

export interface LotCorbeille {
  lot: string;
  supprimeLe: string;
  supprimePar: string;
  parOnglet: Record<string, number>;
  total: number;
  exemples: string[];
}

export interface RapportTempsService {
  ok: true;
  appliquer: boolean;
  expeditionsCorrigees: number;
  ncAnnulees: number;
  ncMisesAJour: number;
  ncDejaTranchees: number;
  exemples: { numCmd: string; zone: string; ancien: number; nouveau: number }[];
}

export const admin = {
  /** Recalcule les temps de service depuis l'entrée du client ; appliquer=false → aperçu seulement */
  recalculerTempsService: (acteurEmail: string, appliquer: boolean) =>
    apiPost<RapportTempsService>("adminRecalculerTempsService", { acteurEmail, appliquer }),
  compter: (acteurEmail: string) =>
    apiGet<{ ok: true; comptes: Record<string, number> }>("adminCompterDonnees", { acteurEmail }),
  /** Anciennes livraisons internes qui traînent (date prévue avant hier, jamais soldées) : combien, lesquelles, nettoyage auto actif ou non */
  nettoyageInternesEtat: (acteurEmail: string) =>
    apiGet<{ ok: true; hier: string; total: number; exemples: { id: string; numCmd: string; client: string; zone: string; datePrevue: string }[]; auto: boolean }>("nettoyageInternesEtat", { acteurEmail }),
  nettoyerInternes: (input: { acteurEmail: string; confirmation: string }) =>
    apiPost<{ ok: true; supprimees: number; hier: string; lot?: string }>("nettoyerLivraisonsInternes", input),
  nettoyageInternesAuto: (input: { acteurEmail: string; actif: boolean }) =>
    apiPost<{ ok: true; auto: boolean }>("setPurgeInternesAuto", input),
  lister: (acteurEmail: string, table: string) =>
    apiGet<DonneesOnglet>("adminListerDonnees", { acteurEmail, table }),
  supprimer: (input: { acteurEmail: string; table: string; ids: string[]; confirmation: string }) =>
    apiPost<{
      ok: true;
      lot: string;
      supprimees: number;
      parOnglet: Record<string, number>;
      drive: { misEnCorbeille: number; echecs: number };
    }>("adminSupprimerLignes", input),
  corbeille: (acteurEmail: string) =>
    apiGet<{ ok: true; lots: LotCorbeille[] }>("adminListerCorbeille", { acteurEmail }),
  restaurer: (input: { acteurEmail: string; lot: string }) =>
    apiPost<{ ok: true; restaurees: number; parOnglet: Record<string, number>; note: string }>("adminRestaurer", input),
  viderCorbeille: (input: { acteurEmail: string; lots?: string[]; all?: boolean; confirmation: string }) =>
    apiPost<{ ok: true; supprimees: number }>("adminViderCorbeille", input),
};

// ─── Utilitaires ─────────────────────────────────────────────────────────────

export const utils = {
  /** Test rapide que le backend est joignable et envoie un message Chat */
  testWebhook: () => apiGet<{ ok: true }>("testWebhook"),
  /** Calcule la date de livraison prévue selon les règles métier DMC */
  calculerDatePrevue: (timestamp?: string) =>
    apiGet<{ dateLivraisonPrevue: string }>("calculerDatePrevue", timestamp ? { timestamp } : {}),
};

// ─── Module flotte interne ───────────────────────────────────────────────────

/** Prestataire / livreur extérieur à DMC : choix proposé à l'attribution (pas de fiche dans les référentiels). */
export const CHAUFFEUR_EXTERNE_ID = "EXTERNE";
export const CHAUFFEUR_EXTERNE: ChauffeurFlotte = {
  id: CHAUFFEUR_EXTERNE_ID, nom: "Chauffeur / Livreur Externe", plaque: "", site: "", telephone: "", actif: true,
};

// ─── Module chauffeur : GPS, missions, preuves ───────────────────────────────

export const chauffeur = {
  missions: (acteurEmail: string) => apiGet<MissionsChauffeurReponse>("getMissionsChauffeur", { acteurEmail }),
  retourFait: (acteurEmail: string, id: string, photo?: string, commentaire?: string) => apiPost<{ ok: true }>("chauffeurRetourFait", { acteurEmail, id, photo, commentaire }),
  journee: (acteurEmail: string, action: "start" | "stop", position?: { lat: number; lon: number }) =>
    apiPost<{ ok: true; journee: JourneeChauffeur }>("chauffeurJournee", { acteurEmail, sens: action, position }),
  /** Envoie une étape (récupéré / arrivé / livré / non livré). `payload` contient l'action, la position, les photos… */
  jalon: (acteurEmail: string, payload: Record<string, unknown>) => {
    // Le champ « action » du payload (étape) est envoyé sous le nom « jalon » : « action » désigne l'action serveur.
    const { action: etape, ...reste } = payload;
    return apiPost<{ ok: true; resultats: { expId: string; dist?: number | null; horsZone?: boolean; pointAConfirmer?: boolean; doublon?: boolean }[] }>(
      "chauffeurJalon", { acteurEmail, jalon: etape, ...reste } as Record<string, ParamValue>);
  },
  controleVehicule: (acteurEmail: string, input: ControleVehiculeInput & { clientId?: string }) =>
    apiPost<{ ok: true; doublon?: boolean }>("chauffeurControleVehicule", { acteurEmail, ...input } as unknown as Record<string, ParamValue>),
  plein: (acteurEmail: string, input: PleinInput & { clientId?: string }) =>
    apiPost<{ ok: true; doublon?: boolean }>("chauffeurPlein", { acteurEmail, ...input } as unknown as Record<string, ParamValue>),
  etatVehicule: (acteurEmail: string) => apiGet<EtatVehiculeChauffeur>("getEtatVehiculeChauffeur", { acteurEmail }),
  chargement: (acteurEmail: string, input: ChargementInput & { clientId?: string; clientTs?: number }) =>
    apiPost<{ ok: true; doublon?: boolean; tauxPct?: number | null }>("chauffeurChargement", { acteurEmail, ...input } as unknown as Record<string, ParamValue>),
  accident: (acteurEmail: string, input: AccidentInput & { clientId?: string; clientTs?: number }) =>
    apiPost<{ ok: true; doublon?: boolean }>("chauffeurAccident", { acteurEmail, ...input } as unknown as Record<string, ParamValue>),
  tournee: (acteurEmail: string) => apiGet<TourneeOptimale>("getTourneeOptimale", { acteurEmail }),
  lienSuivi: (acteurEmail: string, expId: string) => apiGet<LienSuivi>("getLienSuivi", { acteurEmail, expId }),
};

/** Pages publiques (client final) : aucune connexion, accès par jeton expirable. */
export const suiviClient = {
  get: (token: string) => apiGet<SuiviClientReponse>("getSuiviClient", { token }),
  rdv: (token: string) => apiGet<RdvClientReponse>("getRdvClient", { token }),
  choisirRdv: (token: string, date: string, creneau: string) => apiPost<{ ok: true; date: string; creneau: string; creneauLabel: string }>("choisirRdv", { token, date, creneau }),
  reclamation: (input: { token: string; type: string; description: string; telephone?: string; photo?: string }) => apiPost<{ ok: true }>("reclamationClient", input),
  avis: (token: string, note: number, commentaire?: string) => apiPost<{ ok: true }>("avisClient", { token, note, commentaire }),
};

export const flotteSuivi = {
  live: (acteurEmail: string) => apiGet<FlotteLiveReponse>("getFlotteLive", { acteurEmail }),
  trajet: (acteurEmail: string, chauffeurId: string, date: string) =>
    apiGet<TrajetChauffeurReponse>("getTrajetChauffeur", { acteurEmail, chauffeurId, date }),
  preuve: (acteurEmail: string, expId: string) => apiGet<PreuveLivraison>("getPreuveLivraison", { acteurEmail, expId }),
  fichier: (acteurEmail: string, fileId: string) => apiGet<{ dataUrl: string }>("getPreuveFichier", { acteurEmail, fileId }),
  confirmerPoint: (input: { acteurEmail: string; clientId: string; lat: number; lon: number; rayon?: number }) =>
    apiPost<{ ok: true; livraisonsMisesAJour: number }>("confirmerPointClient", input),
  config: (acteurEmail: string) => apiGet<ConfigGps>("getConfigGps", { acteurEmail }),
  alertes: (acteurEmail: string) => apiGet<{ alertes: AlerteFlotte[] }>("getAlertesFlotte", { acteurEmail }),
  vehicules: (acteurEmail: string, dateDebut?: string, dateFin?: string) =>
    apiGet<{ dateDebut: string; dateFin: string; vehicules: VehiculeFlotte[] }>("getVehiculesFlotte", { acteurEmail, dateDebut, dateFin }),
  chargements: (acteurEmail: string, dateDebut?: string, dateFin?: string) =>
    apiGet<ChargementsReponse>("getChargements", { acteurEmail, dateDebut, dateFin }),
  ajouterChargement: (input: {
    acteurEmail: string; type: "interne" | "sous_traitant"; tonnage: number; date?: string; chauffeurId?: string; plaque?: string; transporteur?: string;
    chauffeurNom?: string; capaciteT?: number; nbLivraisons?: number; remarque?: string; photoTicket?: string;
  }) => apiPost<{ ok: true; id: string; tauxPct: number | null }>("flotteChargement", input as unknown as Record<string, ParamValue>),
  supprimerChargement: (acteurEmail: string, id: string) => apiPost<{ ok: true }>("supprimerChargement", { acteurEmail, id }),
  accidents: (acteurEmail: string, dateDebut?: string, dateFin?: string) =>
    apiGet<AccidentsReponse>("getAccidents", { acteurEmail, dateDebut, dateFin }),
  majAccident: (input: { acteurEmail: string; id: string; statut?: "ouvert" | "en_cours" | "clos"; note?: string }) => apiPost<{ ok: true }>("majAccident", input),
  rapportQuotidien: (acteurEmail: string, date?: string) => apiGet<RapportQuotidien>("getRapportQuotidien", { acteurEmail, date }),
  envoyerRapport: (acteurEmail: string, date?: string, moiSeulement?: boolean) =>
    apiPost<{ ok: true; destinataires: number }>("envoyerRapportQuotidien", { acteurEmail, date, moiSeulement }),
  paramsRapport: (acteurEmail: string) => apiGet<ParamsRapport>("getParamsRapport", { acteurEmail }),
  majParamsRapport: (acteurEmail: string, destinataires: string) => apiPost<{ ok: true; destinataires: string[] }>("setParamsRapport", { acteurEmail, destinataires }),
  journal: (acteurEmail: string, f: JournalFiltres) => apiGet<JournalReponse>("getJournalModifs", { acteurEmail, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }),
  sauvegardes: (acteurEmail: string) => apiGet<SauvegardesReponse>("getSauvegardes", { acteurEmail }),
  creerSauvegarde: (acteurEmail: string) => apiPost<{ ok: true; nom: string }>("creerSauvegarde", { acteurEmail }),
  apercuSauvegarde: (acteurEmail: string, id: string) => apiGet<ApercuSauvegarde>("getSauvegardeApercu", { acteurEmail, id }),
  restaurerSauvegarde: (acteurEmail: string, id: string, feuille: string, confirmation: string) => apiPost<{ ok: true; lignes: number; copieAvant: string }>("restaurerSauvegarde", { acteurEmail, id, feuille, confirmation }),
  paramsPush: (acteurEmail: string) => apiGet<ParamsPush>("getParamsPush", { acteurEmail }),
  setParamsPush: (input: ParamsPushInput) => apiPost<ParamsPush>("setParamsPush", input as unknown as Record<string, ParamValue>),
  testerPush: (acteurEmail: string) => apiPost<{ ok: true }>("testerPush", { acteurEmail }),
  atelier: (acteurEmail: string) => apiGet<AtelierReponse>("getAtelier", { acteurEmail }),
  majIntervention: (input: InterventionInput) => apiPost<{ ok: true; id: string }>("majIntervention", input as unknown as Record<string, ParamValue>),
  cloreIntervention: (input: { acteurEmail: string; id: string; sortie?: string; coutReel?: number; km?: number; creerDepense?: boolean; annuler?: boolean }) => apiPost<{ ok: true; depenseCreee?: boolean }>("cloreIntervention", input),
  prevision: (acteurEmail: string, jours = 14) => apiGet<PrevisionCharge>("getPrevisionCharge", { acteurEmail, jours }),
  planification: (acteurEmail: string, date: string, reaffecter: boolean) => apiGet<PlanificationAuto>("getPlanificationAuto", { acteurEmail, date, reaffecter }),
  appliquerPlanification: (acteurEmail: string, date: string, reaffecter: boolean) => apiPost<{ ok: true; affectees: number; tournees: number }>("appliquerPlanification", { acteurEmail, date, reaffecter }),
  retours: (acteurEmail: string) => apiGet<RetoursReponse>("getRetours", { acteurEmail }),
  creerRetour: (input: RetourInput) => apiPost<{ ok: true; id: string }>("creerRetour", input as unknown as Record<string, ParamValue>),
  planifierRetour: (acteurEmail: string, id: string, chauffeurId: string, date: string) => apiPost<{ ok: true }>("planifierRetour", { acteurEmail, id, chauffeurId, date }),
  statutRetour: (acteurEmail: string, id: string, statut: "termine" | "annule", note?: string) => apiPost<{ ok: true }>("majStatutRetour", { acteurEmail, id, statut, note }),
  pilotage: (acteurEmail: string, dateDebut: string, dateFin: string) => apiGet<PilotageReponse>("getPilotage", { acteurEmail, dateDebut, dateFin }),
  depenses: (acteurEmail: string) => apiGet<DepensesReponse>("getDepensesFlotte", { acteurEmail }),
  majDepense: (input: DepenseInput) => apiPost<{ ok: true; id: string }>("majDepenseFlotte", input as unknown as Record<string, ParamValue>),
  supprimerDepense: (acteurEmail: string, id: string) => apiPost<{ ok: true }>("supprimerDepenseFlotte", { acteurEmail, id }),
  paramsNotifications: (acteurEmail: string) => apiGet<ParamsNotifications>("getParamsNotifications", { acteurEmail }),
  majParamsNotifications: (input: ParamsNotificationsInput) => apiPost<ParamsNotifications>("setParamsNotifications", input as unknown as Record<string, ParamValue>),
  messagesClient: (acteurEmail: string) => apiGet<{ messages: MessageClient[] }>("getNotificationsClient", { acteurEmail }),
  envoyerMessage: (acteurEmail: string, expId: string, type: TypeMessageClient) => apiPost<ResultatMessage>("envoyerNotificationClient", { acteurEmail, expId, type }),
  testerMessage: (acteurEmail: string, telephone: string) => apiPost<{ ok: true }>("envoyerNotificationTest", { acteurEmail, telephone }),
  rendezVous: (acteurEmail: string) => apiGet<RendezVousReponse>("getRendezVous", { acteurEmail }),
  lienRdv: (acteurEmail: string, expId: string) => apiPost<{ lien: string; message: string; telephone: string; lienWhatsApp: string }>("creerLienRdv", { acteurEmail, expId }),
  envoyerLienRdv: (acteurEmail: string, expId: string) => apiPost<ResultatMessage>("creerLienRdv", { acteurEmail, expId, envoyer: true }),
  annulerRdv: (acteurEmail: string, id: string) => apiPost<{ ok: true }>("annulerRdv", { acteurEmail, id }),
  reclamations: (acteurEmail: string) => apiGet<ReclamationsReponse>("getReclamations", { acteurEmail }),
  majReclamation: (input: { acteurEmail: string; id: string; statut?: "nouvelle" | "en_cours" | "resolue"; note?: string }) => apiPost<{ ok: true }>("majReclamation", input),
  documents: (acteurEmail: string) => apiGet<DocumentsReponse>("getDocumentsFlotte", { acteurEmail }),
  majDocument: (input: DocumentInput) => apiPost<{ ok: true; id: string }>("majDocumentFlotte", input as unknown as Record<string, ParamValue>),
  supprimerDocument: (acteurEmail: string, id: string) => apiPost<{ ok: true }>("supprimerDocumentFlotte", { acteurEmail, id }),
  anomaliesCarburant: (acteurEmail: string, dateDebut?: string, dateFin?: string) =>
    apiGet<AnomaliesCarburantReponse>("getAnomaliesCarburant", { acteurEmail, dateDebut, dateFin }),
  exportMensuel: (acteurEmail: string, mois: string) => apiGet<ExportMensuel>("getExportMensuel", { acteurEmail, mois }),
  majVehicule: (input: { acteurEmail: string; plaque: string; libelle?: string; intervalleKm?: number; dernierEntretienKm?: number; dernierEntretienDate?: string; capaciteT?: number }) =>
    apiPost<{ ok: true }>("updateVehiculeFlotte", input),
  controles: (acteurEmail: string, dateDebut?: string, dateFin?: string, plaque?: string) =>
    apiGet<{ controles: ControleVehicule[] }>("getControlesVehicules", { acteurEmail, dateDebut, dateFin, plaque }),
  kpiChauffeurs: (acteurEmail: string, dateDebut?: string, dateFin?: string) =>
    apiGet<{ dateDebut: string; dateFin: string; chauffeurs: KpiChauffeur[] }>("getKpiChauffeurs", { acteurEmail, dateDebut, dateFin }),
  regenererBon: (acteurEmail: string, expId: string, envoyer = false) =>
    apiPost<{ ok: true; fileId: string }>("regenererBonLivraison", { acteurEmail, expId, envoyer }),
  revoquerLien: (acteurEmail: string, expId: string) => apiPost<{ ok: true; liensRevoques: number }>("revoquerLienSuivi", { acteurEmail, expId }),
  etatModule: (acteurEmail: string) => apiGet<EtatModuleChauffeur>("getEtatModuleChauffeur", { acteurEmail }),
  initialiserModule: (acteurEmail: string) => apiPost<InitModuleChauffeur>("initialiserModuleChauffeur", { acteurEmail }),
};

export const flotteChauffeurs = {
  /** `actifsOnly` = liste destinée à l'attribution : on y ajoute le choix « Chauffeur / Livreur Externe ». */
  list: (actifsOnly = false) =>
    apiGet<ChauffeurFlotte[]>("getChauffeursFlotte", actifsOnly ? { actifsOnly: "true" } : {}).then((l) =>
      actifsOnly && !l.some((c) => c.id === CHAUFFEUR_EXTERNE_ID) ? [...l, CHAUFFEUR_EXTERNE] : l,
    ),
  add: (input: { nom: string; plaque: string; site?: string; telephone?: string; email?: string }) =>
    apiPost<{ ok: true }>("addChauffeurFlotte", input),
  update: (input: { id: string; nom?: string; plaque?: string; site?: string; telephone?: string; actif?: boolean; email?: string }) =>
    apiPost<{ ok: true }>("updateChauffeurFlotte", input),
  delete: (id: string) => apiPost<{ ok: true }>("deleteChauffeurFlotte", { id }),
};

export const flotteClients = {
  list: (actifsOnly = false) =>
    apiGet<ClientLivraisonInterne[]>("getClientsInterne", actifsOnly ? { actifsOnly: "true" } : {}),
  add: (input: Partial<ClientLivraisonInterne>) =>
    apiPost<{ ok: true }>("addClientInterne", input as Record<string, ParamValue>),
  update: (input: Partial<ClientLivraisonInterne> & { id: string }) =>
    apiPost<{ ok: true }>("updateClientInterne", input as Record<string, ParamValue>),
  delete: (id: string) => apiPost<{ ok: true }>("deleteClientInterne", { id }),
  /** Vérifie qu'un client est dans la whitelist livraison interne (par nom) */
  verifier: (nomClient: string) =>
    apiGet<{ autorise: boolean; exception: boolean; raison: string }>("verifierClientAutorise", { nomClient }),
};

export const flotteMotifs = {
  list: () => apiGet<MotifRetardFlotte[]>("getMotifsFlotte"),
  add: (libelle: string, categorie?: string) =>
    apiPost<{ ok: true }>("addMotifFlotte", { libelle, categorie }),
  update: (input: { id: string; libelle?: string; categorie?: string; actif?: boolean }) =>
    apiPost<{ ok: true }>("updateMotifFlotte", input),
  delete: (id: string) => apiPost<{ ok: true }>("deleteMotifFlotte", { id }),
};

/** Livraisons flotte interne — vue responsable chauffeurs / superviseur */
export const flotteLivraisons = {
  list: (filters: {
    dateDebut?: string;
    dateFin?: string;
    chauffeurId?: string;
    statut?: string;
    conformite?: "ok" | "non_conforme";
    etat?: EtatLivraison;
    site?: string;
    magasin?: string;
    /** true : toutes les livraisons pas encore soldées, quelle que soit la date d'inscription */
    enAttente?: boolean;
  } = {}) => apiGet<LivraisonFlotte[]>("getLivraisonsFlotte", filters as Record<string, ParamValue>),

  updateSuivi: (input: {
    expId: string;
    motifRetard?: string;
    commentaire?: string;
    etat?: EtatLivraison;
    raisonNonLivre?: string;
    problemeLivraison?: string;
    /** AAAA-MM-JJ, saisie par le responsable des chauffeurs ("" pour effacer) */
    dateReelle?: string;
    prepareVeille?: PrepareVeille;
    typeMouvement?: TypeMouvement;
  }) => apiPost<{ ok: true }>("updateSuiviLivraison", input),

  /**
   * chauffeurId : affecte (""  = retire → A ATTRIBUER ; remet la validation à non validée).
   * valider     : valide / déverrouille l'attribution.
   */
  assignChauffeur: (input: { expId: string; chauffeurId?: string; plaque?: string; valider?: boolean }) =>
    apiPost<{ ok: true; chauffeurNom: string; plaque: string }>("assignChauffeurLivraison", input),

  /** Change la date prévue (planning glisser-déposer). Remet l'attribution à « non validée ». */
  replanifier: (input: { expId: string; date: string; acteurEmail?: string; acteurNom?: string }) =>
    apiPost<{ ok: true; inchange?: boolean }>("replanifierLivraison", input),

  /**
   * Programme une livraison « en attente » (transfert, procurage, feu vert du client levé).
   * Sans date : règle habituelle (J+1 / J+2) ; urgent : le jour même.
   */
  programmer: (input: { expId: string; date?: string; urgent?: boolean }) =>
    apiPost<{ ok: true; date: string; urgent: boolean }>("programmerLivraison", input),

  kpi: (filters: { dateDebut: string; dateFin: string; site?: string; magasin?: string }) =>
    apiGet<KpiFlotte>("getKpiFlotte", filters),

  /**
   * Import NAV — confirme les livraisons effectivement facturées.
   * Chaque ligne doit contenir au minimum numCmdNav. Optionnel : depot, dateLivraison.
   */
  importNav: (lignes: Array<{ numCmdNav: string; depot?: string; dateLivraison?: string }>) =>
    apiPost<{
      ok: true;
      totalLignes: number;
      matchs: number;
      dejaConfirmes: number;
      nonTrouves: number;
      nonTrouvesDetails: Array<{ ligne: unknown; raison: string }>;
      details: Array<{ expId: string; numCmdNav: string; zone: string }>;
    }>("importNavConfirmation", { lignes }),

  /** Démo : injecte 12 commandes flotte interne de démonstration */
  seedDemo: (force = false) =>
    apiGet<{ ok: boolean; created?: number; error?: string; message?: string }>(
      "seedFlotteDemo",
      force ? { force: "true" } : {},
    ),

  /** Démo : supprime toutes les données préfixées DEMO- */
  clearDemo: () =>
    apiGet<{ ok: true; commandesSupprimees: number; expeditionsSupprimees: number }>(
      "clearFlotteDemo",
    ),
};

// Export par défaut groupé pour usage type `api.commandes.list()`
export const api = {
  auth,
  commandes,
  expeditions,
  jalons,
  retards,
  referentiels,
  kpi,
  medias,
  photos,
  nonConformites,
  coordination,
  admin,
  utils,
  // Module flotte interne
  flotteChauffeurs,
  chauffeur,
  flotteSuivi,
  suiviClient,
  flotteClients,
  flotteMotifs,
  flotteLivraisons,
  filiales,
};

export { ApiError };
export default api;
