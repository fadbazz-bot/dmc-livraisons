import type {
  ConformiteLivraison, EtatLivraison, Expedition, PrepareVeille, TypeMouvement, Utilisateur,
  ChauffeurFlotte, ClientLivraisonInterne, MotifRetard, MotifRetardFlotte, PhotoChargement,
} from "@/types/domain";
import type { Accident, AlerteFlotte, Chargement, Checklist, ControleVehicule, DepenseFlotte, DocumentFlotte, EtatVehicule, InterventionAtelier, JournalLigne, MessageClient, NiveauCarburant, ParamsNotifications, Proprete, RdvInfo, Reclamation, RetourMarchandise, Sauvegarde, StatutMission } from "@/types/chauffeur";
import type { NonConformite } from "@/api/appsScript";
import { CLE_ETAT_DEMO } from "./mode";
import { operationsDemo } from "./operations";
import { securiteDemo } from "./securite";
import {
  CHAUFFEURS, CLIENTS, MOTIFS_FLOTTE, MOTIFS_RETARD, SITE_DAKAR, SITE_DIAM, clientsReferentiel, telephoneClient, utilisateursDemo,
} from "./donnees";
import { J, MIN, chemin, distanceKm, iso, jourDe, longueurKm, ondulationPour, rng, type Pt } from "./outils";

/** Mission d'un chauffeur pour une livraison interne. */
export interface MissionD {
  statut: StatutMission;
  tRecupere: string | null;
  tArrive: string | null;
  tLivre: string | null;
  tEchec: string | null;
  echecMotif: string;
  recup: Pt | null;
  /** Point de départ du trajet vers ce client (le site, ou le client précédent de la tournée) */
  depart: Pt | null;
  livraison: Pt | null;
  signataire: string;
  signee: boolean;
  nbPhotos: number;
  reserves: string;
  blFileId: string;
  distReelKm: number | null;
  distOptKm: number | null;
  dureeReelMin: number | null;
  dureeOptMin: number | null;
  arretMin: number | null;
  detourPct: number | null;
  distClientM: number | null;
  horsZone: boolean;
  commentaire: string;
}

export interface ExpD extends Expedition {
  clientRefId: string;
  commercialNom: string;
  commentaireSuivi: string;
  etat: EtatLivraison;
  raisonNonLivre: string;
  problemeLivraison: string;
  prepareVeille: PrepareVeille;
  typeMouvement: TypeMouvement;
  attributionValidee: boolean;
  dateReelleSaisie: string | null;
  motifFlotte: string;
  plaqueFlotte: string;
  mission: MissionD | null;
  codeRetrait: string;
  showroomMode?: "pieton" | "vehicule";
}

export interface PleinD { chauffeurId: string; plaque: string; date: string; at: string; litres: number; montant: number; km: number }
export interface JourneeD { debut: string | null; fin: string | null; kmReel: number | null }
export interface VehiculeParam { libelle: string; intervalleKm: number | null; dernierEntretienKm: number | null; dernierEntretienDate: string | null; compteurKm: number; capaciteT: number | null }
export interface GpsD { lat: number; lon: number; at: string; batterie: number; coupe: boolean }

export interface AvisD { note: number; commentaire: string; at: string }
export interface RdvD extends RdvInfo { expId: string }

export interface Etat {
  v: 7;
  genereLe: number;
  jour: string;
  seq: number;
  utilisateurs: Utilisateur[];
  chauffeurs: ChauffeurFlotte[];
  clients: ClientLivraisonInterne[];
  motifsFlotte: MotifRetardFlotte[];
  motifs: MotifRetard[];
  pointsClients: Record<string, { lat: number; lon: number; rayon: number; confirmePar: string; confirmeLe: string } | null>;
  vehicules: Record<string, VehiculeParam>;
  exps: ExpD[];
  ncs: NonConformite[];
  journees: Record<string, JourneeD>;
  controles: ControleVehicule[];
  pleins: PleinD[];
  avis: Record<string, AvisD>;
  alertes: AlerteFlotte[];
  photos: Record<string, PhotoChargement[]>;
  gps: Record<string, GpsD | null>;
  liensRevoques: string[];
  chargements: Chargement[];
  accidents: Accident[];
  documents: DocumentFlotte[];
  rdvs: RdvD[];
  depenses: DepenseFlotte[];
  atelier: InterventionAtelier[];
  journal: JournalLigne[];
  sauvegardes: Sauvegarde[];
  push: { actif: boolean; topic: string; serveur: string; contenu: "minimal" | "complet"; types: string[] };
  retours: RetourMarchandise[];
  /** Ordre de visite conseillé (planification automatique) : expId → rang */
  rangs: Record<string, number>;
  reclamations: Reclamation[];
  messages: MessageClient[];
  notif: Pick<ParamsNotifications, "canal" | "auto" | "modeles">;
  /** Destinataires du rapport quotidien (vide = responsable des chauffeurs, coordinateur, administrateur) */
  rapportDest: string[];
}

const ZONES = [
  { zone: "Parc Dakar", site: "Dakar", poids: 24, resp: "U-RESP1" },
  { zone: "Dépôt Dakar", site: "Dakar", poids: 18, resp: "U-RESP2" },
  { zone: "Showroom Dakar", site: "Dakar", poids: 16, resp: "U-RESP3" },
  { zone: "Parc Diamniadio", site: "Diamniadio", poids: 16, resp: "U-RESP4" },
  { zone: "Dépôt Diamniadio", site: "Diamniadio", poids: 14, resp: "U-RESP5" },
  { zone: "Showroom Diamniadio", site: "Diamniadio", poids: 12, resp: "U-RESP6" },
];

const NOMS_CHAUFFEURS_CLIENTS = ["Ablaye Sow", "Mbaye Diagne", "Tamsir Ndour", "Samba Fall", "Yacine Diouf", "Ousseynou Lô", "Bocar Diallo", "Mor Thiam", "Pape Sène", "Assane Badiane"];
const LETTRES = "ABCDEFGHJKLMNPRSTUVWXYZ";

export const DEBUT_JOURNEE_TYPE = 7.5;

export function siteDeChauffeur(id: string): Pt {
  return CHAUFFEURS.find((c) => c.id === id)?.site === "Diamniadio" ? SITE_DIAM : SITE_DAKAR;
}

function plaqueAleatoire(r: ReturnType<typeof rng>): string {
  return `DK-${r.int(1000, 9999)}-${LETTRES[r.int(0, LETTRES.length - 1)]}${LETTRES[r.int(0, LETTRES.length - 1)]}`;
}

/** Construit toute la démo à partir de l'instant présent : les jours sont toujours « d'aujourd'hui ». */
export function construireEtat(now: number = Date.now()): Etat {
  const r = rng(20261201);
  const minuit = Math.floor(now / J) * J;
  // Les repères d'aujourd'hui sont ramenés à une heure de bureau si on ouvre la démo très tôt
  const ref = Math.max(now, minuit + 4 * 3600 * 1000);
  const utilisateurs = utilisateursDemo();
  const user = (id: string) => utilisateurs.find((u) => u.id === id)!;
  const commerciaux = ["U-COM1", "U-COM1", "U-COM2", "U-COM2", "U-COM3", "U-COM4"].map(user);
  let seq = 0;
  const exps: ExpD[] = [];

  const zoneAlea = () => {
    const total = ZONES.reduce((s, z) => s + z.poids, 0);
    let x = r.next() * total;
    for (const z of ZONES) { x -= z.poids; if (x <= 0) return z; }
    return ZONES[0];
  };

  function creer(o: {
    zone: string; clientIdx: number; commercial?: Utilisateur; mode: "interne" | "externe"; statut: Expedition["statut"];
    t0: number; entree?: number; saisie?: number; sortie?: number; prevue?: string; urgent?: boolean;
    plaque?: string; chauffeurNom?: string; chauffeurFlotteId?: string; photos?: number; motif?: string; valide?: boolean;
    extra?: Partial<ExpD>;
  }): ExpD {
    seq++;
    const z = ZONES.find((x) => x.zone === o.zone) ?? ZONES[0];
    const com = o.commercial ?? r.pick(commerciaux);
    const cli = CLIENTS[o.clientIdx];
    const resp = user(z.resp);
    const garde = z.zone.startsWith("Showroom") ? user(z.site === "Dakar" ? "U-SHW1" : "U-SHW2") : user(z.site === "Dakar" ? "U-GAR1" : "U-GAR2");
    const num = `CV26-${String(10400 + seq).padStart(5, "0")}`;
    const dureeService = o.entree && o.sortie ? Math.round((o.sortie - o.entree) / MIN) : null;
    const e: ExpD = {
      id: `EXP-${String(seq).padStart(4, "0")}`,
      cmdId: `CMD-${String(seq).padStart(4, "0")}`,
      numCmdNav: num,
      nomClient: cli.nom,
      commercialEmail: com.email,
      numExpedition: `${num}-1`,
      zone: z.zone,
      magasinLabel: z.zone,
      statut: o.statut,
      expParentId: null,
      t0: iso(o.t0),
      tEntreeSite: o.entree ? iso(o.entree) : null,
      tArriveeGuichet: null, t1: null, t2: null,
      tChargementFini: o.saisie ? iso(o.saisie) : null,
      tSortieSite: o.sortie ? iso(o.sortie) : null,
      responsableEmail: resp.email,
      chefPosteEmail: o.entree ? garde.email : null,
      nomActeurCommercial: com.nom,
      nomActeurGarde: o.entree ? garde.nom : "",
      nomActeurResponsable: o.saisie ? resp.nom : "",
      plaque: o.plaque ?? null,
      chauffeur: o.chauffeurNom ?? null,
      numeroChauffeur: o.chauffeurNom ? `77 555 3${r.int(0, 9)} ${r.int(10, 99)}` : null,
      numeroBL: o.saisie ? `BL-${10400 + seq}` : null,
      photoChargement: null,
      motifRetard: o.motif ?? null,
      commentaireRetard: o.motif ? "Justifié par le responsable du magasin." : null,
      validationControleur: o.motif && o.valide ? "validé" : null,
      controleurEmail: o.motif && o.valide ? user("U-COO1").email : null,
      commentaireControleur: o.motif && o.valide ? "Cause confirmée." : null,
      dureePreparation: o.saisie && o.sortie ? Math.round((o.sortie - o.saisie) / MIN) : null,
      dureeService,
      dureeAttente: o.entree ? Math.round((o.entree - o.t0) / MIN) : null,
      modeLivraison: o.mode,
      urgent: !!o.urgent,
      dateLivraisonPrevue: o.prevue ?? null,
      chauffeurFlotteId: o.chauffeurFlotteId ?? null,
      confirmeNav: false,
      nbPhotosChargement: o.photos ?? 0,
      dossierPhotosUrl: o.photos ? "https://drive.google.com/demo" : null,
      clientRefId: cli.id,
      commercialNom: com.nom,
      commentaireSuivi: "",
      etat: "en_attente",
      raisonNonLivre: "",
      problemeLivraison: "",
      prepareVeille: "",
      typeMouvement: "livraison",
      attributionValidee: false,
      dateReelleSaisie: null,
      motifFlotte: "",
      plaqueFlotte: "",
      mission: null,
      codeRetrait: String(r.int(1000, 9999)),
      ...o.extra,
    };
    exps.push(e);
    return e;
  }

  /** Mission déjà terminée (jours passés) ou en cours, selon `etape`. */
  function mission(e: ExpD, depart: Pt, o: {
    site?: Pt;
    tRecupere: number; etape: StatutMission; vitesse?: number; sansSignature?: boolean; horsZone?: boolean;
    reserve?: string; echecMotif?: string; arretAvantMin?: number; dwell?: number;
  }): MissionD {
    const cli = CLIENTS[Number(e.clientRefId.slice(4)) - 1];
    const dest: Pt = { lat: cli.lat, lon: cli.lon };
    const v = o.vitesse ?? r.int(24, 34);
    const detour = r.chance(0.18) ? r.int(26, 55) : r.int(-3, 14);
    const horsZone = !!o.horsZone;
    const jitter = horsZone ? 0.0022 : 0.00018;
    const liv: Pt = { lat: dest.lat + (r.next() - 0.5) * jitter, lon: dest.lon + (r.next() - 0.5) * jitter };
    // Les distances viennent de la géométrie réelle des tracés (même fonction que la carte) : tout reste cohérent
    const optKm = Math.round(longueurKm(chemin(depart, dest, 0.12, 1, 42)) * 1.1 * 10) / 10;
    const reelKm = Math.round(longueurKm(chemin(depart, liv, ondulationPour(detour), 1, 42)) * 1.1 * 10) / 10;
    const detourReel = optKm ? Math.round(((reelKm - optKm) / optKm) * 100) : 0;
    const dureeReel = Math.max(6, Math.round((reelKm / v) * 60));
    const dureeOpt = Math.max(5, Math.round((optKm / 36) * 60));
    const tRec = o.tRecupere;
    const tArr = tRec + dureeReel * MIN;
    const dwell = o.dwell ?? r.int(9, 24);
    const m: MissionD = {
      statut: o.etape,
      tRecupere: iso(tRec),
      tArrive: o.etape === "recupere" ? null : iso(tArr),
      tLivre: o.etape === "livre" ? iso(tArr + dwell * MIN) : null,
      tEchec: o.etape === "echec" ? iso(tArr + dwell * MIN) : null,
      echecMotif: o.etape === "echec" ? (o.echecMotif ?? "Client absent à l'adresse") : "",
      recup: o.site ?? depart,
      depart,
      livraison: o.etape === "livre" || o.etape === "echec" || o.etape === "arrive" ? liv : null,
      signataire: o.etape === "livre" ? cli.contact.replace(/^(M\.|Mme)\s*/, "") : "",
      signee: o.etape === "livre" && !o.sansSignature,
      nbPhotos: o.etape === "livre" ? r.int(2, 4) : o.etape === "echec" ? 1 : 0,
      reserves: o.reserve ?? "",
      blFileId: o.etape === "livre" ? `BL-${e.id}` : "",
      distReelKm: o.etape === "recupere" ? null : reelKm,
      distOptKm: optKm,
      dureeReelMin: o.etape === "recupere" ? null : dureeReel,
      dureeOptMin: dureeOpt,
      arretMin: o.etape === "livre" || o.etape === "echec" ? dwell + (o.arretAvantMin ?? r.int(0, 6)) : null,
      detourPct: o.etape === "recupere" ? null : detourReel,
      distClientM: o.etape === "livre" || o.etape === "echec" || o.etape === "arrive" ? Math.round(distanceKm(liv, dest) * 1000) : null,
      horsZone,
      commentaire: "",
    };
    e.mission = m;
    return m;
  }

  // ─── Jours passés : externes (retrait par le client) ───────────────────────────
  const ncs: NonConformite[] = [];
  for (let d = 13; d >= 1; d--) {
    const jour = minuit - d * J;
    const n = r.int(4, 7);
    for (let k = 0; k < n; k++) {
      const z = zoneAlea();
      const t0 = jour + (7.5 + r.next() * 7) * 3600 * 1000;
      const entree = t0 + r.int(12, 110) * MIN;
      const saisie = entree + r.int(2, 9) * MIN;
      const duree = r.chance(0.78) ? r.int(14, 29) : r.int(31, 52);
      const sortie = entree + duree * MIN;
      const retard = duree > 30;
      const motif = retard && r.chance(0.65) ? r.pick(MOTIFS_RETARD).libelle : undefined;
      const e = creer({
        zone: z.zone, clientIdx: r.int(0, CLIENTS.length - 1), mode: "externe",
        statut: retard && !motif ? "retard_a_justifier" : "sortie",
        t0, entree, saisie, sortie, plaque: plaqueAleatoire(r), chauffeurNom: r.pick(NOMS_CHAUFFEURS_CLIENTS),
        photos: r.int(2, 5), motif, valide: !!motif && r.chance(0.55),
      });
      e.etat = "livre";
    }
  }

  // ─── Jours passés : livraisons internes avec leurs missions ─────────────────────
  const actifs = CHAUFFEURS.filter((c) => c.id !== "CH-06");
  const clientsGroupe: number[] = [];
  for (let d = 13; d >= 1; d--) {
    const jour = minuit - d * J;
    for (const ch of actifs) {
      if (!r.chance(0.78)) continue;
      const n = r.int(2, 3);
      const depart = siteDeChauffeur(ch.id);
      let tSortie = jour + (7.6 + r.next() * 2.9) * 3600 * 1000;
      const loi10h = new Date(tSortie).getUTCHours() >= 10;
      let tCourant = tSortie - 3 * MIN;
      let position: Pt = depart;
      for (let k = 0; k < n; k++) {
        const idx = r.int(0, CLIENTS.length - 1);
        clientsGroupe.push(idx);
        const z = ZONES.find((x) => x.site === ch.site && !x.zone.startsWith("Showroom")) ?? ZONES[0];
        const zoneChoisie = r.chance(0.6) ? z.zone : r.pick(ZONES.filter((x) => x.site === ch.site)).zone;
        const prevue = jourDe(jour);
        const t0 = jour - J + (13 + r.next() * 4) * 3600 * 1000;
        const dureeSrv = r.chance(0.82) ? r.int(14, 29) : r.int(31, 46);
        const entree = tSortie - dureeSrv * MIN;
        const saisie = tSortie - Math.round(dureeSrv * 0.42) * MIN;
        const retardJour = r.chance(0.09);
        const e = creer({
          zone: zoneChoisie, clientIdx: idx, mode: "interne", statut: "sortie", t0, entree, saisie, sortie: tSortie,
          prevue, plaque: ch.plaque, chauffeurNom: ch.nom, chauffeurFlotteId: ch.id, photos: r.int(2, 4),
          extra: {
            attributionValidee: true, prepareVeille: r.chance(0.7) ? "PREPARER" : "NON PREPARER", urgent: r.chance(0.07),
            confirmeNav: r.chance(0.8), plaqueFlotte: ch.plaque,
          },
        });
        void loi10h;
        const issue = r.next();
        const etape: StatutMission = issue < 0.92 ? "livre" : "echec";
        const cli = CLIENTS[idx];
        const m = mission(e, position, {
          site: depart, tRecupere: tCourant, etape, horsZone: etape === "livre" && !cli.pointConnu ? false : etape === "livre" && r.chance(0.06),
          sansSignature: etape === "livre" && r.chance(0.07),
          reserve: etape === "livre" && r.chance(0.05) ? "Colis abîmé" : "",
          echecMotif: r.pick(["Client absent à l'adresse", "Accès chantier impossible", "Client a refusé la marchandise"]),
        });
        e.etat = etape === "livre" ? (r.chance(0.06) ? "partiel" : "livre") : "non_livre";
        e.raisonNonLivre = etape === "echec" ? m.echecMotif : "";
        if (retardJour && etape === "livre") {
          e.dateReelleSaisie = jourDe(jour + J);
          e.motifFlotte = r.pick(MOTIFS_FLOTTE).libelle;
          e.motifRetard = e.motifFlotte;
        }
        tCourant = Date.parse(m.tLivre ?? m.tEchec ?? m.tArrive!) ;
        position = m.livraison ?? { lat: CLIENTS[idx].lat, lon: CLIENTS[idx].lon };
        tSortie = tSortie; // tous les colis partent en même temps du site
      }
    }
  }

  // ─── Aujourd'hui : externes (retrait par le client) ────────────────────────────
  const ago = (min: number) => ref - min * MIN;
  const auj = (zone: string, clientIdx: number, o: Partial<Parameters<typeof creer>[0]> & { statut: Expedition["statut"]; t0Ago: number }) =>
    creer({ zone, clientIdx, mode: "externe", ...o, t0: ago(o.t0Ago) });

  auj("Parc Dakar", 0, { statut: "en_attente", t0Ago: 25, commercial: user("U-COM1") });
  auj("Parc Dakar", 3, { statut: "en_attente", t0Ago: 74, commercial: user("U-COM2") });
  auj("Dépôt Dakar", 11, { statut: "en_attente", t0Ago: 12, commercial: user("U-COM1") });
  auj("Showroom Dakar", 8, { statut: "en_attente", t0Ago: 18, commercial: user("U-COM3") });
  auj("Showroom Dakar", 16, { statut: "en_attente", t0Ago: 95, commercial: user("U-COM2") });
  auj("Parc Diamniadio", 4, { statut: "en_attente", t0Ago: 33, commercial: user("U-COM4") });
  auj("Dépôt Diamniadio", 12, { statut: "en_attente", t0Ago: 41, commercial: user("U-COM3") });
  auj("Parc Dakar", 18, { statut: "entree_site", t0Ago: 62, entree: ago(14), plaque: "DK-5530-MN", chauffeurNom: "Mor Thiam", commercial: user("U-COM1"), photos: 0 });
  auj("Parc Dakar", 9, { statut: "entree_site", t0Ago: 88, entree: ago(6), plaque: "DK-8814-PR", chauffeurNom: "Assane Badiane", commercial: user("U-COM2") });
  auj("Showroom Dakar", 12, { statut: "entree_site", t0Ago: 50, entree: ago(9), plaque: "", chauffeurNom: "", commercial: user("U-COM3"), extra: { showroomMode: "pieton" } });
  auj("Parc Dakar", 5, { statut: "en_chargement", t0Ago: 125, entree: ago(40), saisie: ago(33), plaque: "DK-1203-TU", chauffeurNom: "Tamsir Ndour", photos: 2, commercial: user("U-COM1") });
  auj("Dépôt Dakar", 19, { statut: "en_chargement", t0Ago: 112, entree: ago(27), saisie: ago(22), plaque: "DK-6677-VX", chauffeurNom: "Samba Fall", photos: 0, commercial: user("U-COM2") });
  auj("Showroom Dakar", 2, { statut: "en_chargement", t0Ago: 90, entree: ago(24), saisie: ago(20), plaque: "DK-3402-AB", chauffeurNom: "Yacine Diouf", photos: 1, commercial: user("U-COM3") });
  auj("Parc Diamniadio", 7, { statut: "en_chargement", t0Ago: 105, entree: ago(36), saisie: ago(29), plaque: "DK-9921-CD", chauffeurNom: "Bocar Diallo", photos: 3, commercial: user("U-COM4") });
  // Sorties du jour (une avec dépassement des 30 minutes, à justifier)
  auj("Parc Dakar", 6, { statut: "sortie", t0Ago: 260, entree: ago(205), saisie: ago(199), sortie: ago(182), plaque: "DK-4410-EF", chauffeurNom: "Ablaye Sow", photos: 3, commercial: user("U-COM1") });
  auj("Dépôt Dakar", 13, { statut: "sortie", t0Ago: 220, entree: ago(170), saisie: ago(163), sortie: ago(150), plaque: "DK-7035-GH", chauffeurNom: "Mbaye Diagne", photos: 2, commercial: user("U-COM2") });
  auj("Parc Dakar", 1, { statut: "retard_a_justifier", t0Ago: 240, entree: ago(160), saisie: ago(152), sortie: ago(117), plaque: "DK-2288-JK", chauffeurNom: "Ousseynou Lô", photos: 4, commercial: user("U-COM3") });
  auj("Parc Diamniadio", 15, { statut: "sortie", t0Ago: 200, entree: ago(140), saisie: ago(133), sortie: ago(118), plaque: "DK-5566-LM", chauffeurNom: "Pape Sène", photos: 2, commercial: user("U-COM4") });
  exps.filter((e) => e.statut === "sortie" || e.statut === "retard_a_justifier").slice(-4).forEach((e) => { e.etat = "livre"; });

  // ─── Aujourd'hui : livraisons internes (missions en cours) ───────────────────────
  const todayStr = jourDe(ref);
  const hier = jourDe(ref - J);
  const demain = jourDe(ref + J);
  const dans2 = jourDe(ref + 2 * J);
  const interne = (ch: (typeof CHAUFFEURS)[number] | null, zone: string, clientIdx: number, statut: Expedition["statut"], t0Ago: number, prevue: string, extra: Partial<Parameters<typeof creer>[0]> = {}) =>
    creer({
      zone, clientIdx, mode: "interne", statut, t0: ago(t0Ago), prevue,
      plaque: ch?.plaque, chauffeurNom: ch?.nom, chauffeurFlotteId: ch?.id,
      commercial: user(r.pick(["U-COM1", "U-COM2", "U-COM3"])),
      ...extra,
      extra: { attributionValidee: !!ch, plaqueFlotte: ch?.plaque ?? "", prepareVeille: "PREPARER", ...(extra.extra ?? {}) },
    });
  const c = (id: string) => CHAUFFEURS.find((x) => x.id === id)!;
  const sortieDe = (min: number) => ({ entree: ago(min + 24), saisie: ago(min + 11), sortie: ago(min) });

  // CH-01 Modou Mbaye — le compte chauffeur de la démo
  const a1 = interne(c("CH-01"), "Parc Dakar", 2, "sortie", 1500, todayStr, { ...sortieDe(215), photos: 3 });
  mission(a1, SITE_DAKAR, { tRecupere: ago(217), etape: "livre", vitesse: 28, dwell: 14 });
  a1.etat = "livre";
  interne(c("CH-01"), "Dépôt Dakar", 8, "en_chargement", 1480, todayStr, { entree: ago(52), saisie: ago(30), photos: 2, urgent: true });
  interne(c("CH-01"), "Parc Dakar", 17, "en_chargement", 1480, todayStr, { entree: ago(52), saisie: ago(30), photos: 2 });
  interne(c("CH-01"), "Dépôt Dakar", 5, "en_chargement", 1490, todayStr, { entree: ago(50), saisie: ago(28), photos: 2 });
  for (const e of exps.filter((x) => x.chauffeurFlotteId === "CH-01" && x.statut === "en_chargement")) {
    e.mission = null;
  }
  // CH-02 Alioune Cissé : en route vers un client, après un échec le matin
  const b1 = interne(c("CH-02"), "Parc Dakar", 7, "sortie", 1500, todayStr, { ...sortieDe(240), photos: 2 });
  mission(b1, SITE_DAKAR, { tRecupere: ago(242), etape: "echec", vitesse: 26, dwell: 12, echecMotif: "Client absent à l'adresse" });
  b1.etat = "non_livre"; b1.raisonNonLivre = "Client absent à l'adresse";
  const b2 = interne(c("CH-02"), "Dépôt Dakar", 3, "sortie", 1400, todayStr, { ...sortieDe(80), photos: 3 });
  mission(b2, SITE_DAKAR, { tRecupere: ago(14), etape: "recupere", vitesse: 30 });
  b2.etat = "recupere";
  // CH-03 Babacar Faye : sur place chez un client (batterie faible)
  const c1 = interne(c("CH-03"), "Parc Dakar", 9, "sortie", 1400, todayStr, { ...sortieDe(75), photos: 3 });
  mission(c1, SITE_DAKAR, { tRecupere: ago(60), etape: "arrive", vitesse: 30 });
  c1.etat = "recupere";
  // CH-04 Ibou Sy (Diamniadio) : une livraison faite, une en route
  const d1 = interne(c("CH-04"), "Parc Diamniadio", 4, "sortie", 1400, todayStr, { ...sortieDe(190), photos: 3 });
  mission(d1, SITE_DIAM, { tRecupere: ago(192), etape: "livre", vitesse: 30, dwell: 16 });
  d1.etat = "livre";
  const d2 = interne(c("CH-04"), "Dépôt Diamniadio", 10, "sortie", 1400, todayStr, { ...sortieDe(190), photos: 2 });
  mission(d2, SITE_DIAM, { tRecupere: ago(30), etape: "recupere", vitesse: 30 });
  d2.etat = "recupere";
  // CH-05 Omar Ndoye (Diamniadio) : GPS coupé
  const e5 = interne(c("CH-05"), "Parc Diamniadio", 14, "sortie", 1400, todayStr, { ...sortieDe(100), photos: 3 });
  mission(e5, SITE_DIAM, { tRecupere: ago(48), etape: "recupere", vitesse: 30 });
  e5.etat = "recupere";
  // CH-06 : journée non démarrée
  interne(c("CH-06"), "Dépôt Dakar", 18, "en_attente", 600, todayStr, { extra: { attributionValidee: true } });
  // En retard (prévues hier, jamais soldées)
  interne(c("CH-03"), "Parc Dakar", 15, "en_attente", 2000, hier, { extra: { attributionValidee: true } });
  interne(null, "Dépôt Diamniadio", 6, "en_attente", 2100, hier);
  // Planifiées demain / après-demain
  interne(c("CH-01"), "Parc Dakar", 0, "en_attente", 200, demain, { extra: { attributionValidee: true } });
  interne(c("CH-02"), "Showroom Dakar", 16, "en_attente", 190, demain, { extra: { attributionValidee: false } });
  interne(c("CH-04"), "Parc Diamniadio", 12, "en_attente", 150, demain, { extra: { attributionValidee: true } });
  interne(null, "Dépôt Dakar", 19, "en_attente", 140, demain, { urgent: true });
  interne(null, "Parc Dakar", 13, "en_attente", 60, dans2);
  interne(null, "Dépôt Diamniadio", 1, "en_attente", 45, dans2);
  interne(null, "Parc Dakar", 10, "en_attente", 30, dans2, { extra: { contactNom: "M. Gueye", contactTel: "77 410 22 18" } });
  // En attente de programmation : pas de date, le commercial les programmera quand le feu vert est donné
  const sansDate = null as unknown as string;
  interne(null, "Parc Dakar", 4, "en_attente", 95, sansDate, { extra: { attenteMotif: "transfert", attenteLibelle: "En attente de transfert", contactNom: "Mme Fall", contactTel: "78 300 41 07" } });
  interne(null, "Showroom Dakar", 7, "en_attente", 70, sansDate, { extra: { attenteMotif: "feu_vert", attenteLibelle: "En attente du feu vert du client", contactTel: "76 220 15 90" } });
  interne(null, "Dépôt Diamniadio", 11, "en_attente", 40, sansDate, { extra: { attenteMotif: "procuration", attenteLibelle: "En attente de procuration", contactNom: "M. Ba", contactTel: "77 118 63 52" } });

  // ─── Suivi : étiquettes de conformité, avis ─────────────────────────────────────
  const avis: Record<string, AvisD> = {};
  const commentairesAvis = ["Livraison rapide, merci.", "Chauffeur courtois et ponctuel.", "RAS", "Un peu d'attente mais tout est conforme.", "Marchandise bien protégée."];
  for (const e of exps) {
    if (e.mission?.statut === "livre" && r.chance(0.55)) {
      const x = r.next();
      const note = x < 0.6 ? 5 : x < 0.85 ? 4 : x < 0.93 ? 3 : x < 0.98 ? 2 : 1;
      avis[e.id] = { note, commentaire: note >= 4 ? (r.chance(0.5) ? r.pick(commentairesAvis) : "") : "Retard à la livraison.", at: e.mission.tLivre! };
    }
  }

  // ─── Non-conformités issues des dépassements du délai de service ───────────────────
  let nn = 0;
  const imput = (c: string) => ({ magasin: "Le magasin (responsable)", garde: "Poste de garde", showroom: "Agent showroom", commercial: "Commercial (instruction tardive ou incomplète)", client: "Client / chauffeur (arrivée tardive, trajet)", systeme: "Incident technique (application, Drive, réseau)", autre: "Autre cause indépendante du magasin" } as Record<string, string>)[c] ?? "";
  for (const e of exps.filter((x) => x.modeLivraison === "externe" && (x.dureeService ?? 0) > 30)) {
    nn++;
    const sortie = Date.parse(e.tSortieSite!);
    const ageJ = (ref - sortie) / J;
    const resp = utilisateurs.find((u) => u.email === e.responsableEmail)!;
    const detail = `Sortie après ${e.dureeService} min de service (limite : 30 min).`;
    const cree = sortie + 2 * MIN;
    let statut: NonConformite["statut"];
    let explication = "", expliquePar = "", expliqueLe: string | null = null, decision = "", decisionLe: string | null = null, commentaire = "";
    let imputation = "", action = "", echeance: string | null = null, actionFaite: string | null = null, cloture: string | null = null;
    const historique: NonConformite["historique"] = [{ at: iso(cree), par: "Système", texte: "Non-conformité ouverte automatiquement." }];
    if (e.motifRetard) {
      explication = `${e.motifRetard}. Le chargement a été retardé pour cette raison.`;
      expliquePar = resp.nom; expliqueLe = iso(cree + 25 * MIN);
      historique.push({ at: expliqueLe, par: resp.nom, texte: explication });
      if (e.validationControleur === "validé") {
        statut = ageJ > 6 ? "cloturee" : "action_en_cours";
        decision = "acceptee"; decisionLe = iso(cree + 3 * 3600000); commentaire = "Explication cohérente avec le journal.";
        imputation = e.motifRetard.startsWith("Client") ? "client" : "";
        historique.push({ at: decisionLe, par: "Aminata Kane", texte: "Explication acceptée." });
        if (statut === "action_en_cours") {
          action = "Prévoir un second chariot élévateur aux heures de pointe."; echeance = jourDe(ref + 5 * J);
          historique.push({ at: decisionLe, par: "Aminata Kane", texte: `Action demandée : ${action}` });
        } else {
          action = "Chariot supplémentaire mis à disposition."; echeance = jourDe(sortie + 4 * J); actionFaite = iso(sortie + 3 * J); cloture = iso(sortie + 3 * J + 3600000);
          historique.push({ at: actionFaite, par: resp.nom, texte: "Action réalisée." });
        }
      } else {
        statut = "expliquee";
      }
    } else {
      statut = "ouverte";
    }
    ncs.push({
      id: `NC-${String(nn).padStart(4, "0")}`, type: "RETARD", typeLabel: "Retard de livraison (> 30 min)", expId: e.id,
      numCmd: e.numCmdNav, client: e.nomClient, numExpedition: e.numExpedition, site: ZONES.find((z) => z.zone === e.zone)!.site, zone: e.zone,
      responsableEmail: e.responsableEmail ?? "", creeLe: iso(cree), detail, statut, origine: "auto",
      explication, expliquePar, expliqueLe, motifs: e.motifRetard ?? "", imputation, imputationLabel: imput(imputation),
      imputeA: "", imputeANom: "", controleurEmail: decision ? "aminata.kane@demo.dmc" : "", decision, decisionLe,
      controleurCommentaire: commentaire, action, actionEcheance: echeance, actionFaiteLe: actionFaite, clotureLe: cloture,
      limiteJustif: iso(cree + 24 * 3600000), enRetardJustif: statut === "ouverte" && ageJ > 1, enRetardAction: false, historique,
    });
  }
  // Un constat de terrain ouvert à la main
  nn++;
  ncs.push({
    id: `NC-${String(nn).padStart(4, "0")}`, type: "CONSTAT", typeLabel: "Constat terrain", expId: null, numCmd: "", client: "", numExpedition: "",
    site: "Dakar", zone: "Parc Dakar", responsableEmail: user("U-RESP1").email, creeLe: iso(ref - 5 * 3600000),
    detail: "Palettes mal rangées dans l'allée 3, risque pour le passage du chariot.", statut: "ouverte", origine: "manuel", explication: "", expliquePar: "",
    expliqueLe: null, motifs: "", imputation: "", imputationLabel: "", imputeA: "", imputeANom: "", controleurEmail: "", decision: "", decisionLe: null,
    controleurCommentaire: "", action: "", actionEcheance: null, actionFaiteLe: null, clotureLe: null, limiteJustif: iso(ref + 19 * 3600000),
    enRetardJustif: false, enRetardAction: false,
    historique: [{ at: iso(ref - 5 * 3600000), par: "Ousmane Thiam", texte: "Constat ouvert depuis le poste de garde." }],
  });
  // Réserves à la livraison
  for (const e of exps.filter((x) => x.mission?.reserves)) {
    nn++;
    ncs.push({
      id: `NC-${String(nn).padStart(4, "0")}`, type: "CONSTAT", typeLabel: "Réserve à la livraison", expId: e.id, numCmd: e.numCmdNav, client: e.nomClient,
      numExpedition: e.numExpedition, site: ZONES.find((z) => z.zone === e.zone)!.site, zone: e.zone, responsableEmail: e.responsableEmail ?? "",
      creeLe: e.mission!.tLivre!, detail: `Réserve du client à la livraison : ${e.mission!.reserves}.`, statut: "ouverte", origine: "chauffeur", explication: "", expliquePar: "",
      expliqueLe: null, motifs: "", imputation: "", imputationLabel: "", imputeA: "", imputeANom: "", controleurEmail: "", decision: "", decisionLe: null,
      controleurCommentaire: "", action: "", actionEcheance: null, actionFaiteLe: null, clotureLe: null, limiteJustif: iso(Date.parse(e.mission!.tLivre!) + 24 * 3600000),
      enRetardJustif: false, enRetardAction: false, historique: [{ at: e.mission!.tLivre!, par: e.chauffeur ?? "Chauffeur", texte: "Réserve déclarée par le client." }],
    });
  }

  // ─── Journées, GPS, contrôles, pleins ───────────────────────────────────────────────
  const journees: Record<string, JourneeD> = {};
  const gps: Record<string, GpsD | null> = {};
  for (const ch of CHAUFFEURS) {
    if (ch.id === "CH-06") { journees[ch.id] = { debut: null, fin: null, kmReel: null }; gps[ch.id] = null; continue; }
    journees[ch.id] = { debut: iso(ref - (270 + r.int(0, 25)) * MIN), fin: null, kmReel: null };
    gps[ch.id] = { lat: 0, lon: 0, at: iso(ref), batterie: r.int(46, 92), coupe: false };
  }
  gps["CH-03"]!.batterie = 14;
  gps["CH-05"] = { lat: 14.7005, lon: -17.1572, at: iso(ref - 19 * MIN), batterie: 63, coupe: true };

  const controles: ControleVehicule[] = [];
  const chargements: Chargement[] = [];
  const r2 = rng(20261202); // flux aléatoire séparé : ajouter ces données ne modifie pas le reste de la démo
  const CAPACITES: Record<string, number> = { "CH-01": 10, "CH-02": 6, "CH-03": 3, "CH-04": 10, "CH-05": 8, "CH-06": 3 };
  const pleins: PleinD[] = [];
  const vehicules: Etat["vehicules"] = {};
  CHAUFFEURS.forEach((ch, i) => {
    const base = 61000 + i * 17350;
    let km = base;
    let kmPlein = base;
    for (let d = 13; d >= 0; d--) {
      const jour = minuit - d * J;
      const roule = d === 0 ? ch.id !== "CH-06" : r.chance(0.78) && !(d % 7 === 6);
      if (!roule) continue;
      const parcouru = r.int(48, 118);
      const carb: NiveauCarburant[] = ["plein", "3/4", "1/2", "1/4"];
      const etat: EtatVehicule = r.chance(0.07) ? "dommage" : "ok";
      const propre = (): Proprete => { const x = r2.next(); return x < 0.58 ? "propre" : x < 0.9 ? "correcte" : "sale"; };
      const photosEtat = (cle: string) => Array.from({ length: r2.int(2, 4) }, (_, k) => `ETAT-${cle}-${k + 1}`);
      controles.push({
        id: `CTRL-${ch.id}-${d}-d`, chauffeur: ch.nom, plaque: ch.plaque, date: jourDe(jour), type: "depart", at: iso(jour + (7 + r.next()) * 3600000),
        km, carburant: carb[r.int(0, 3)], etat, remarque: etat === "dommage" ? "Rayure sur l'aile avant droite" : "", fichiers: photosEtat(`${ch.id}-${d}-d`), fichiersCompteur: [`CPT-${ch.id}-${d}-d`],
        proprete: d === 0 ? "correcte" : propre(), checklist: checklistDemo(ch.id, d), lat: siteDeChauffeur(ch.id).lat, lon: siteDeChauffeur(ch.id).lon,
      });
      km += parcouru;
      if (d > 0) {
        // Hier : un chauffeur a fini tard (heures supplémentaires) ; un camion est rentré sale
        const heureRetour = d === 1 && ch.id === "CH-02" ? 19.6 : d === 1 && ch.id === "CH-01" ? 18.4 : 16 + r.next();
        controles.push({
          id: `CTRL-${ch.id}-${d}-r`, chauffeur: ch.nom, plaque: ch.plaque, date: jourDe(jour), type: "retour", at: iso(jour + heureRetour * 3600000),
          km, carburant: carb[r.int(1, 3)], etat: "ok", remarque: "", fichiers: photosEtat(`${ch.id}-${d}-r`), fichiersCompteur: [`CPT-${ch.id}-${d}-r`],
          proprete: d === 1 && ch.id === "CH-04" ? "sale" : propre(), checklist: null, lat: siteDeChauffeur(ch.id).lat, lon: siteDeChauffeur(ch.id).lon,
        });
      }
      // Tonnage déclaré avant la tournée (camions pleins en général, quelques camions sous-remplis)
      {
        const cap = CAPACITES[ch.id];
        const taux = d === 0 && ch.id === "CH-02" ? 0.52 : d === 0 && ch.id === "CH-04" ? 0.97 : d === 3 && ch.id === "CH-05" ? 1.06 : r2.chance(0.2) ? 0.4 + r2.next() * 0.3 : 0.74 + r2.next() * 0.26;
        const t = Math.round(cap * taux * 10) / 10;
        chargements.push({
          id: `CHG-${ch.id}-${d}`, date: jourDe(jour), at: iso(jour + (7.3 + r2.next() * 0.5) * 3600000), type: "interne", chauffeur: ch.nom, plaque: ch.plaque, transporteur: "DMC",
          capaciteT: cap, tonnageT: t, tauxPct: Math.round((t / cap) * 1000) / 10, nbLivraisons: r2.int(2, 4), remarque: "", fichier: r2.chance(0.4) ? `TKT-${ch.id}-${d}` : "", par: ch.nom,
        });
      }
      if (r.chance(0.2) || (d === 0 && ch.id === "CH-02") || (d === 1 && ch.id === "CH-04")) {
        r.int(35, 70); // conserve l'enchaînement du flux aléatoire principal
        const depuis = Math.max(km - kmPlein, 1);
        let litres = Math.max(22, Math.round(depuis * (0.255 + r2.next() * 0.03)));
        if (d === 1 && ch.id === "CH-04") litres = Math.round(depuis * 0.5); // consommation anormale (démo)
        const at = jour + (8 + r2.next()) * 3600000;
        pleins.push({ chauffeurId: ch.id, plaque: ch.plaque, date: jourDe(jour), at: iso(at), litres, montant: litres * (d === 1 && ch.id === "CH-04" ? 755 : 755 + r2.int(-6, 6)), km });
        if (d === 0 && ch.id === "CH-02") pleins.push({ chauffeurId: ch.id, plaque: ch.plaque, date: jourDe(jour), at: iso(at + 2.5 * 3600000), litres: 30, montant: 30 * 755, km: km + 2 }); // 2e plein sans km (démo)
        kmPlein = km;
      }
    }
    vehicules[ch.plaque] = {
      libelle: ch.libelleVehicule,
      intervalleKm: 5000,
      dernierEntretienKm: ch.id === "CH-02" ? km - 4720 : ch.id === "CH-04" ? km - 5230 : km - 1200 - i * 410,
      dernierEntretienDate: jourDe(minuit - (20 + i * 17) * J),
      compteurKm: km,
      capaciteT: CAPACITES[ch.id],
    };
  });

  // Camions sous-traitants (saisis par le responsable des chauffeurs)
  const SOUS_TRAITANTS = [
    { transporteur: "Transports Sahel Logistique", plaque: "DK-8312-TS", cap: 20, chauffeur: "Ibrahima Ba" },
    { transporteur: "Baol Cargo Express", plaque: "TH-5521-BC", cap: 12, chauffeur: "Moussa Gueye" },
    { transporteur: "Casamance Fret", plaque: "ZG-1840-CF", cap: 25, chauffeur: "Landing Sané" },
  ];
  for (let d = 11; d >= 0; d--) {
    if (d % 7 === 6) continue;
    const nb = d === 0 ? 2 : r2.chance(0.55) ? 1 : 0;
    for (let k = 0; k < nb; k++) {
      const st = SOUS_TRAITANTS[d === 0 ? k : r2.int(0, 2)];
      const taux = d === 0 ? (k === 0 ? 0.86 : 0.54) : 0.45 + r2.next() * 0.55;
      const t = Math.round(st.cap * taux * 10) / 10;
      chargements.push({
        id: `CHG-ST-${d}-${k}`, date: jourDe(minuit - d * J), at: iso(minuit - d * J + (8 + k + r2.next()) * 3600000), type: "sous_traitant", chauffeur: st.chauffeur, plaque: st.plaque,
        transporteur: st.transporteur, capaciteT: st.cap, tonnageT: t, tauxPct: Math.round((t / st.cap) * 1000) / 10, nbLivraisons: r2.int(1, 3), remarque: "", fichier: "", par: "Mamadou Diallo",
      });
    }
  }
  chargements.sort((a, b) => b.at.localeCompare(a.at));

  // Accidents : un ancien clos, un récent à suivre
  const accidents: Accident[] = [
    {
      id: "ACC-0002", at: iso(minuit - J + 10.4 * 3600000), date: jourDe(minuit - J), chauffeur: "Ibou Sy", plaque: "DK-9042-GH", gravite: "materiel",
      description: "Choc à l'arrière avec un taxi au rond-point de Diamniadio. Pare-chocs enfoncé, feu arrière cassé. Pas de blessé.", blesses: false, tiers: true,
      tiersInfo: "Taxi DK-3344-TX, M. Sarr, 77 555 90 12, assurance Sunu", police: true, roulant: true, lat: 14.7261, lon: -17.1801, precisionM: 9, sourcePosition: "appareil",
      adresse: "Rond-point de Diamniadio, Route nationale 1, Diamniadio", fichiers: ["ACC-0002-1", "ACC-0002-2", "ACC-0002-3"], livraisonsEnCours: "Keur Massar Matériaux",
      statut: "en_cours", suite: "10:52 " + jourDe(minuit - J) + " — Mamadou Diallo : constat à l'amiable signé, envoyé à l'assurance. Garage à prévenir.",
    },
    {
      id: "ACC-0001", at: iso(minuit - 9 * J + 14.2 * 3600000), date: jourDe(minuit - 9 * J), chauffeur: "Omar Ndoye", plaque: "DK-6617-IJ", gravite: "leger",
      description: "Rétroviseur droit arraché en manœuvrant dans une rue étroite à Rufisque. Aucun tiers.", blesses: false, tiers: false, tiersInfo: "", police: false, roulant: true,
      lat: 14.7157, lon: -17.2733, precisionM: 14, sourcePosition: "appareil", adresse: "Rue Faidherbe, Rufisque", fichiers: ["ACC-0001-1", "ACC-0001-2"], livraisonsEnCours: "",
      statut: "clos", suite: "15:30 " + jourDe(minuit - 9 * J) + " — Mamadou Diallo : rétroviseur remplacé au garage (coût 45 000 FCFA).",
    },
  ];
  vehicules["DK-9042-GH"].dernierEntretienKm = vehicules["DK-9042-GH"].compteurKm - 5260; // entretien dépassé

  // ─── Alertes récentes ──────────────────────────────────────────────────────────────
  const alertes: AlerteFlotte[] = [
    { at: iso(ref - 19 * MIN), type: "GPS_COUPE", chauffeur: "Omar Ndoye", expId: "", titre: "Suivi GPS coupé — Omar Ndoye", texte: "Aucune position reçue depuis 19 min alors que la journée est en cours." },
    { at: iso(ref - 42 * MIN), type: "BATTERIE", chauffeur: "Babacar Faye", expId: "", titre: "Batterie faible — Babacar Faye", texte: "L'appareil de suivi est à 14 %. Demander au chauffeur de le brancher." },
    { at: iso(ref - 95 * MIN), type: "ARRET_PROLONGE", chauffeur: "Babacar Faye", expId: "", titre: "Arrêt prolongé — Babacar Faye", texte: "À l'arrêt depuis 27 min chez Cap Vert Menuiserie." },
    { at: iso(ref - 3 * 3600000), type: "JOURNEE_NON_DEMARREE", chauffeur: "Lamine Badji", expId: "", titre: "Journée non démarrée — Lamine Badji", texte: "Une livraison lui est attribuée aujourd'hui, mais sa journée n'a pas démarré." },
    { at: iso(ref - 4 * 3600000), type: "ENTRETIEN", chauffeur: "Ibou Sy", expId: "", titre: "Entretien dépassé — DK-9042-GH", texte: "Le véhicule a dépassé de 260 km l'intervalle d'entretien (5 000 km)." },
    { at: iso(ref - 26 * 3600000), type: "AVIS_NEGATIF", chauffeur: "Alioune Cissé", expId: "", titre: "Avis client négatif", texte: "Note 2/5 : « Retard à la livraison. »" },
  ];
  if (exps.some((e) => e.mission?.reserves)) {
    const re = exps.filter((e) => e.mission?.reserves).slice(-1)[0];
    alertes.push({ at: re.mission!.tLivre!, type: "RESERVE", chauffeur: re.chauffeur ?? "", expId: re.id, titre: `Réserve client — ${re.nomClient}`, texte: `Réserve déclarée à la livraison : ${re.mission!.reserves}.` });
  }
  alertes.sort((a, b) => b.at.localeCompare(a.at));

  const pointsClients: Etat["pointsClients"] = {};
  CLIENTS.forEach((cl) => {
    pointsClients[cl.id] = cl.pointConnu ? { lat: cl.lat, lon: cl.lon, rayon: 150, confirmePar: "Mamadou Diallo", confirmeLe: iso(minuit - 40 * J) } : null;
  });

  return {
    v: 7, genereLe: now, jour: jourDe(now), seq,
    utilisateurs, chauffeurs: CHAUFFEURS.map(({ prenom: _p, libelleVehicule: _l, ...c }) => c), clients: clientsReferentiel(),
    motifsFlotte: MOTIFS_FLOTTE.slice(), motifs: MOTIFS_RETARD.slice(), pointsClients, vehicules, exps, ncs, journees, controles, pleins,
    avis, alertes, photos: {}, gps, liensRevoques: [], chargements, accidents, documents: documentsDemo(now), rapportDest: [], ...relationClientDemo(exps, now), depenses: depensesDemo(chargements, now), ...operationsDemo({ chauffeurs: CHAUFFEURS }, now), rangs: {}, ...securiteDemo(now, { admin: utilisateurs.find((x) => x.role === "admin")?.nom ?? "Administrateur", chef: utilisateurs.find((x) => x.role === "chef_flotte")?.nom ?? "Mamadou Diallo", coord: utilisateurs.find((x) => x.role === "coordinateur")?.nom ?? "Coordinateur" }),
  };
}

// ─── Documents (assurance, visite technique, permis…) ─────────────────────────────────

function checklistDemo(chId: string, d: number): Checklist {
  const c: Checklist = { pneus: true, feux: true, freins: true, niveaux: true, retros: true, securite: true };
  if (chId === "CH-03" && d === 0) c.pneus = false;
  if (chId === "CH-05" && d === 2) c.feux = false;
  return c;
}

function documentsDemo(now: number): DocumentFlotte[] {
  const J_ = 86400000, jourD = (n: number) => new Date(now + n * J_).toLocaleDateString("sv-SE", { timeZone: "Africa/Dakar" });
  const jours = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${jourD(0)}T00:00:00Z`)) / J_);
  const vue = (id: string, cible: "vehicule" | "chauffeur", ref: string, nom: string, type: string, typeLabel: string, numero: string, dans: number, fichier = ""): DocumentFlotte => {
    const ech = jourD(dans), j = jours(ech);
    return { id, cible, ref, nom, libelleCible: "", type, typeLabel, numero, echeance: ech, jours: j, statut: j < 0 ? "expire" : j <= 30 ? "bientot" : "ok", fichier, note: "", par: "Mamadou Diallo", maj: new Date(now - 20 * J_).toISOString() };
  };
  const docs: DocumentFlotte[] = [];
  CHAUFFEURS.forEach((ch, i) => {
    const plan: [string, string, number][] = [["assurance", "Assurance", 120 + i * 37], ["visite_technique", "Visite technique", 90 + i * 29], ["carte_grise", "Carte grise", 900]];
    plan.forEach(([t, l, dans]) => {
      let dd = dans;
      if (ch.id === "CH-03" && t === "visite_technique") dd = -12;      // expirée
      if (ch.id === "CH-01" && t === "assurance") dd = 6;                // bientôt
      if (ch.id === "CH-05" && t === "visite_technique") dd = 21;        // bientôt
      if (ch.id === "CH-06" && t === "carte_grise") return;              // manquante
      docs.push(vue(`DOC-${ch.id}-${t}`, "vehicule", ch.plaque, ch.plaque, t, l, `${t === "assurance" ? "ASS" : t === "visite_technique" ? "VT" : "CG"}-${2026 + i}-${100 + i * 7}`, dd, `DOC-${ch.id}-${t}`));
    });
    if (ch.id !== "CH-04") docs.push(vue(`DOC-${ch.id}-permis`, "chauffeur", ch.id, ch.nom, "permis", "Permis de conduire", `SN-${7400 + i * 113}`, ch.id === "CH-02" ? 25 : 400 + i * 80, `DOC-${ch.id}-permis`));
  });
  return docs.sort((a, b) => (a.jours ?? 9999) - (b.jours ?? 9999));
}

// ─── Persistance ─────────────────────────────────────────────────────────────────

let enMemoire: Etat | null = null;

export function etat(): Etat {
  if (enMemoire) return enMemoire;
  try {
    const brut = localStorage.getItem(CLE_ETAT_DEMO);
    if (brut) {
      const e = JSON.parse(brut) as Etat;
      // Les dates de la démo sont relatives à aujourd'hui : un autre jour (ou 12 h plus tard), on repart à neuf
      if (e.v === 7 && e.jour === jourDe(Date.now()) && Date.now() - e.genereLe < 12 * 3600 * 1000) {
        enMemoire = e;
        return e;
      }
    }
  } catch {
    /* état illisible : on le reconstruit */
  }
  enMemoire = construireEtat();
  sauver();
  return enMemoire;
}

export function sauver(): void {
  if (!enMemoire) return;
  try {
    localStorage.setItem(CLE_ETAT_DEMO, JSON.stringify(enMemoire));
  } catch {
    /* quota plein : la démo continue en mémoire */
  }
}

export function reinitialiser(): void {
  enMemoire = construireEtat();
  sauver();
}

export function prochainId(prefixe: string): string {
  const e = etat();
  e.seq++;
  return `${prefixe}-${String(e.seq).padStart(4, "0")}`;
}

export type { Pt };
export { longueurKm, chemin };
export const etiquetteConformite = (c: ConformiteLivraison) => c;
export { telephoneClient };

// ─── Relation client (messages, rendez-vous, réclamations) ──────────────────────────────

export const MODELES_MESSAGES = {
  en_route: "Bonjour {client}, votre livraison DMC (commande {commande}) est en route avec {chauffeur}. Suivez-la en direct : {lien}",
  livre: "Bonjour {client}, votre commande DMC {commande} a été livrée. Merci de votre confiance ! Donnez-nous votre avis ou signalez un problème : {lien}",
  rdv: "Bonjour {client}, DMC vous propose de choisir votre créneau de livraison (commande {commande}) : {lien}",
  rdv_confirme: "Bonjour {client}, votre livraison DMC (commande {commande}) est confirmée le {date}, {creneau}. Nous vous préviendrons quand le chauffeur partira.",
};

function relationClientDemo(exps: ExpD[], now: number): Pick<Etat, "rdvs" | "reclamations" | "messages" | "notif"> {
  const internes = exps.filter((e) => e.modeLivraison === "interne");
  const livrees = internes.filter((e) => e.mission?.statut === "livre");
  const ouvertes = internes.filter((e) => !e.mission || e.mission.statut === "a_recuperer");
  const lendemain = jourDe(now + J);
  const rdvs: RdvD[] = ouvertes.slice(0, 3).map((e, i) => ({
    id: `RDV-${i + 1}`, expId: e.id, date: i < 2 ? lendemain : jourDe(now + 2 * J), creneau: i % 2 ? "apres_midi" : "matin",
    creneauLabel: i % 2 ? "Après-midi (14 h – 17 h)" : "Matin (8 h – 12 h)", source: "client",
  }));
  const reclamations: Reclamation[] = livrees.slice(0, 2).map((e, i) => ({
    id: `REC-${i + 1}`, at: iso(now - (i + 1) * 5 * 3600000), expId: e.id, client: e.nomClient,
    type: i ? "retard" : "manquant", typeLabel: i ? "Retard ou problème de rendez-vous" : "Marchandise manquante",
    description: i ? "Le camion est arrivé en fin de journée alors que nous attendions le matin." : "Il manque 2 colis sur les 14 annoncés sur le bon de livraison.",
    telephone: telephoneClient(Math.max(0, CLIENTS.findIndex((c) => c.id === e.clientRefId))), fichier: "", statut: i ? "en_cours" : "nouvelle", ncId: "",
    suite: i ? "Hier 16:10 — Mamadou Diallo : client rappelé, avoir proposé." : "", chauffeur: e.chauffeur ?? "",
  }));
  const messages: MessageClient[] = livrees.slice(0, 4).flatMap((e, i) => [{
    id: `MSG-${i}a`, at: iso(now - (i + 2) * 3600000 * 2), expId: e.id, client: e.nomClient, telephone: telephoneClient(Math.max(0, CLIENTS.findIndex((c) => c.id === e.clientRefId))), canal: "webhook",
    type: "en_route", typeLabel: "Livraison en route", message: MODELES_MESSAGES.en_route.replace("{client}", e.nomClient).replace("{commande}", e.numCmdNav).replace("{chauffeur}", (e.chauffeur ?? "").split(" ")[0]).replace("{lien}", "https://…/suivi/…"),
    statut: "envoye" as const, erreur: "", par: "automatique",
  }]);
  return { rdvs, reclamations, messages, notif: { canal: "aucun", auto: false, modeles: { ...MODELES_MESSAGES } } };
}

// ─── Dépenses (salaires, assurance, entretien, sous-traitance) ──────────────────────────

function depensesDemo(chargements: Chargement[], now: number): DepenseFlotte[] {
  const debut = jourDe(now - 14 * J);
  const out: DepenseFlotte[] = [];
  const ajouter = (o: Omit<DepenseFlotte, "id" | "refLabel" | "categorieLabel" | "par" | "dateFin" | "note"> & { note?: string }) =>
    out.push({ id: `DEP-${out.length + 1}`, refLabel: o.ref, categorieLabel: "", par: "Mamadou Diallo", dateFin: null, note: o.note ?? "", ...o });
  CHAUFFEURS.forEach((c, i) => {
    ajouter({ date: debut, cible: "chauffeur", ref: c.id, categorie: "salaire", montant: 185000 + i * 5000, mensuel: true, note: "Salaire + primes" });
    ajouter({ date: debut, cible: "vehicule", ref: c.plaque, categorie: "assurance", montant: 90000, mensuel: true, note: "Assurance du camion" });
    ajouter({ date: debut, cible: "vehicule", ref: c.plaque, categorie: "amortissement", montant: 350000, mensuel: true, note: "Amortissement" });
    if (i % 2 === 0) ajouter({ date: jourDe(now - (6 + i * 3) * J), cible: "vehicule", ref: c.plaque, categorie: "entretien", montant: 65000 + i * 4000, mensuel: false, note: "Vidange et filtres" });
  });
  ajouter({ date: debut, cible: "general", ref: "", categorie: "autre", montant: 150000, mensuel: true, note: "Parking, lavage, divers" });
  const prix: Record<string, number> = { "Transports Sahel Logistique": 24000, "Baol Cargo Express": 17000, "Casamance Fret": 21000 };
  chargements.filter((c) => c.type === "sous_traitant").forEach((c) => {
    ajouter({ date: c.date, cible: "sous_traitant", ref: c.transporteur, categorie: "sous_traitance", montant: Math.round((prix[c.transporteur] ?? 20000) * c.tonnageT), mensuel: false, note: `Voyage du ${c.date.split("-").reverse().join("/")}` });
  });
  out.forEach((d) => { d.categorieLabel = d.categorie; });
  return out;
}
