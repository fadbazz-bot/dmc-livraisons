/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Faux serveur de la démo : répond aux mêmes « actions » que l'Apps Script, mais à partir de données fictives
 * gardées dans le navigateur. Aucune requête réseau n'est envoyée.
 */
import type {
  ChauffeurFlotte, Expedition, KpiFlotte, LivraisonFlotte, StatutExpedition, Kpi, Utilisateur,
} from "@/types/domain";
import type {
  FlotteLiveReponse, KpiChauffeur, MissionResume, MissionsChauffeurReponse, PreuveLivraison, StatutMission, SuiviClientReponse,
  TrajetChauffeurReponse, VehiculeFlotte, LienSuivi, TourneeOptimale, RapportQuotidien, LigneRapportChauffeur, IncidentRapport, ControleResume,
  Chargement, ResumeChargements, Accident, DocumentFlotte, DocumentsReponse, PleinAnalyse, FlagCarburant, AnomaliesCarburantReponse, ExportMensuel, Checklist,
} from "@/types/chauffeur";
import { LIBELLES_RESERVE } from "@/types/chauffeur";
import type { FriseLivraison, NonConformite } from "@/api/appsScript";
import { calculerDatePrevueLocale } from "@/lib/flotte";
import { FLOTTE_SOUS_MENU, VUES_FLOTTE_SIMPLE_DEFAUT } from "@/lib/nav";
import { categorieZone, siteDeZone } from "@/lib/portee";
import { MAGASINS_DMC } from "@/types/magasins";
import { CHAUFFEURS, CLIENTS, SITE_DAKAR, SITE_DIAM, telephoneClient } from "./donnees";
import { CATEGORIES_DEP, pilotageDemo } from "./pilotage";
import { JOURNAL_LIBELLES, apercuDemo, journalDemo, journaliserDemo, pushDemo, sauvegardesDemo, TYPES_PUSH_VALIDES } from "./securite";
import { MOTIFS_RETOUR, TYPES_RETOUR, appliquerPlanifDemo, atelierVue, planifDemo, previsionDemo, retoursVue } from "./operations";
import { MODELES_MESSAGES, etat, prochainId, reinitialiser, sauver, siteDeChauffeur, type ExpD, type MissionD } from "./etat";
import { J, MIN, chemin, distanceKm, encoderPolyline, iso, imagePhoto, imageSignature, jourDe, longueurKm, ondulationPour, pdfDataUrl, pointSur, type Pt } from "./outils";

// ─── Utilitaires ───────────────────────────────────────────────────────────────

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));
const arrondi = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const moyenne = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const mediane = (l: number[]) => {
  if (!l.length) return null;
  const t = [...l].sort((a, b) => a - b);
  return t.length % 2 ? t[(t.length - 1) / 2] : (t[t.length / 2 - 1] + t[t.length / 2]) / 2;
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const hhmm = (t: string | null) => (t ? new Date(t).toISOString().slice(11, 16) : "");

/** Photos réellement prises pendant la démo : gardées en mémoire seulement (trop lourdes pour le stockage). */
const fichiersMemoire = new Map<string, string>();

function utilisateurParEmail(email: string | undefined): Utilisateur | undefined {
  return etat().utilisateurs.find((u) => u.email.toLowerCase() === String(email || "").toLowerCase());
}
function chauffeurParEmail(email: string | undefined): ChauffeurFlotte | undefined {
  return etat().chauffeurs.find((c) => (c.email || "").toLowerCase() === String(email || "").toLowerCase());
}
/** Démo : mêmes règles que le serveur — un N° de commande ne peut pas être programmé deux fois dans le même magasin. */
function conflitsCmd(s: { exps: ExpD[] }, nums: string[], zones: string[]) {
  const cle = (x: string) => String(x).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const voulues = new Map(nums.map((n) => [cle(n), n]));
  const zs = new Set(zones.map((z) => String(z).trim().toLowerCase()));
  const out: Array<{ numCmd: string; expId: string; zone: string; statut: string; client: string; commercial: string; creeLe: string }> = [];
  s.exps.forEach((e) => {
    if (["annulee", "annule", "supprimee"].includes(String(e.statut).toLowerCase())) return;
    if (!zs.has(String(e.zone).trim().toLowerCase())) return;
    String(e.numCmdNav || "").split(/[/,;]/).forEach((n) => {
      const v = voulues.get(cle(n));
      if (v) out.push({ numCmd: v, expId: e.id, zone: e.zone, statut: e.statut, client: e.nomClient, commercial: e.nomActeurCommercial || "", creeLe: String(e.t0 ?? "").slice(0, 10) });
    });
  });
  return out;
}

function expParId(id: string): ExpD {
  const e = etat().exps.find((x) => x.id === id);
  if (!e) throw new Error("Expédition introuvable");
  return e;
}
function pointClient(e: ExpD): Pt {
  const c = CLIENTS.find((x) => x.id === e.clientRefId);
  return c ? { lat: c.lat, lon: c.lon } : SITE_DAKAR;
}
function clientDe(e: ExpD) {
  return CLIENTS.find((x) => x.id === e.clientRefId);
}
function pointConnu(e: ExpD): boolean {
  return !!etat().pointsClients[e.clientRefId];
}
function internes(): ExpD[] {
  return etat().exps.filter((e) => e.modeLivraison === "interne");
}
function missionsDe(chId: string): ExpD[] {
  return internes().filter((e) => e.chauffeurFlotteId === chId);
}
const CRENEAUX_RDV: Record<string, string> = { matin: "Matin (8 h – 12 h)", apres_midi: "Après-midi (14 h – 17 h)" };
const TYPES_RECLAMATION: Record<string, string> = { manquant: "Marchandise manquante", abime: "Marchandise abîmée", retard: "Retard ou problème de rendez-vous", chauffeur: "Comportement du chauffeur", autre: "Autre problème" };
function paramsNotif() {
  const n = etat().notif;
  return { ok: true, canal: n.canal, auto: n.auto, pret: n.canal !== "aucun", twilioConfigure: false, expediteur: "", webhookConfigure: false, modeles: n.modeles, modelesDefaut: MODELES_MESSAGES,
    libelles: { en_route: "Livraison en route", livre: "Livraison effectuée", rdv: "Proposition de rendez-vous", rdv_confirme: "Rendez-vous confirmé" },
    variables: ["{client}", "{commande}", "{chauffeur}", "{lien}", "{date}", "{creneau}"], peutModifier: true };
}
function aujourdhui(): string {
  return jourDe(Date.now());
}
function dansPeriode(j: string | null | undefined, d?: string, f?: string): boolean {
  const x = String(j || "").slice(0, 10);
  if (!x) return false;
  if (d && x < d) return false;
  if (f && x > f) return false;
  return true;
}
function visiblePour(email: string | undefined, e: { zone: string }): boolean {
  const u = utilisateurParEmail(email);
  if (!u) return true;
  const site = siteDeZone(e.zone);
  switch (u.role) {
    case "responsable": return categorieZone(e.zone) === categorieZone(u.zone) && (!u.site || site === u.site);
    case "coordinateur": return !u.site || site === u.site;
    case "chef_poste": return categorieZone(e.zone) !== "showroom" && (!u.site || site === u.site);
    case "agent_showroom": return categorieZone(e.zone) === "showroom" && (!u.site || site === u.site);
    default: return true;
  }
}

// ─── Position des chauffeurs (calculée à partir de l'heure : la carte « bouge » toute seule) ──────

const cacheChemins = new Map<string, Pt[]>();
function cheminMission(depart: Pt, dest: Pt, ondulation = 1): Pt[] {
  const cle = `${depart.lat.toFixed(4)},${depart.lon.toFixed(4)}>${dest.lat.toFixed(4)},${dest.lon.toFixed(4)}@${ondulation}`;
  let c = cacheChemins.get(cle);
  if (!c) { c = chemin(depart, dest, ondulation, 1, 42); cacheChemins.set(cle, c); }
  return c;
}

const VITESSE_MOY = 28;

function avancement(m: MissionD, e: ExpD, now: number): { p: number; dureeMin: number; reste: number } {
  const dureeMin = Math.max(6, ((m.distOptKm ?? 8) / VITESSE_MOY) * 60);
  const ecoule = (now - Date.parse(m.tRecupere ?? iso(now))) / MIN;
  const p = Math.max(0, Math.min(0.98, ecoule / dureeMin));
  void e;
  return { p, dureeMin, reste: Math.max(1, Math.ceil(dureeMin * (1 - p))) };
}

interface PositionLive { lat: number; lon: number; at: string; ageMin: number; vitesseKmh: number | null; batterie: number | null; precisionM: number }

function positionLive(chId: string, now = Date.now()): PositionLive | null {
  const s = etat();
  const g = s.gps[chId];
  const j = s.journees[chId];
  if (!g || !j || !j.debut) return null;
  if (g.coupe) return { lat: g.lat, lon: g.lon, at: g.at, ageMin: Math.max(1, Math.round((now - Date.parse(g.at)) / MIN)), vitesseKmh: null, batterie: g.batterie, precisionM: 12 };
  const depart = siteDeChauffeur(chId);
  const miss = missionsDe(chId).filter((e) => e.mission && jourDe(Date.parse(e.mission.tRecupere ?? "")) === jourDe(now));
  const enRoute = miss.find((e) => e.mission!.statut === "recupere");
  const surPlace = miss.find((e) => e.mission!.statut === "arrive");
  let pt: Pt = depart, v: number | null = 0;
  if (enRoute) {
    const m = enRoute.mission!;
    const { p } = avancement(m, enRoute, now);
    pt = pointSur(cheminMission(m.depart ?? m.recup ?? depart, m.livraison ?? pointClient(enRoute), ondulationPour(m.detourPct)), p);
    v = Math.round(VITESSE_MOY + 7 * Math.sin(now / 40000));
  } else if (surPlace) {
    pt = surPlace.mission!.livraison ?? pointClient(surPlace);
  } else {
    const faites = miss.filter((e) => e.mission!.tLivre || e.mission!.tEchec).sort((a, b) => Date.parse(b.mission!.tLivre ?? b.mission!.tEchec!) - Date.parse(a.mission!.tLivre ?? a.mission!.tEchec!));
    if (faites[0]) pt = faites[0].mission!.livraison ?? pointClient(faites[0]);
  }
  return { lat: pt.lat, lon: pt.lon, at: iso(now), ageMin: 0, vitesseKmh: v, batterie: g.batterie, precisionM: 8 };
}

// ─── Trajets ───────────────────────────────────────────────────────────────────────

type PointTrajet = [number, number, number, number | null];
const cacheTrajets = new Map<string, { points: PointTrajet[]; kmReel: number; arretMin: number }>();

function trajetDuJour(chId: string, date: string, now = Date.now()): { points: PointTrajet[]; kmReel: number; arretMin: number } {
  const cle = `${chId}|${date}`;
  const passe = date < jourDe(now);
  if (passe) { const c = cacheTrajets.get(cle); if (c) return c; }
  const miss = missionsDe(chId)
    .filter((e) => e.mission?.tRecupere && jourDe(Date.parse(e.mission.tRecupere)) === date)
    .sort((a, b) => Date.parse(a.mission!.tRecupere!) - Date.parse(b.mission!.tRecupere!));
  const points: PointTrajet[] = [];
  if (!miss.length) return { points, kmReel: 0, arretMin: 0 };
  const depart = siteDeChauffeur(chId);
  const PAS = 75000;
  let arretMs = 0;
  const poser = (lat: number, lon: number, t: number, v: number | null) => points.push([Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6, t, v]);
  const stationner = (p: Pt, de: number, a: number) => {
    for (let t = de; t <= a; t += PAS * 2) poser(p.lat + (Math.random() - 0.5) * 0.00004, p.lon + (Math.random() - 0.5) * 0.00004, t, 0);
    arretMs += Math.max(0, a - de);
  };
  const rouler = (path: Pt[], de: number, a: number) => {
    const n = Math.max(2, Math.round((a - de) / PAS));
    let prec: PointTrajet | null = null;
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const eased = f * f * (3 - 2 * f) * 0.35 + f * 0.65;
      const q = pointSur(path, eased);
      const t = de + (a - de) * f;
      const v = prec ? Math.round((distanceKm({ lat: prec[0], lon: prec[1] }, q) / ((t - prec[2]) / 3600000)) * 10) / 10 : 0;
      const pt: PointTrajet = [Math.round(q.lat * 1e6) / 1e6, Math.round(q.lon * 1e6) / 1e6, Math.round(t), Math.min(70, v)];
      points.push(pt);
      prec = pt;
    }
  };
  let pos: Pt = depart;
  const t1 = Date.parse(miss[0].mission!.tRecupere!);
  stationner(depart, t1 - 9 * MIN, t1);
  let fini = true;
  for (const e of miss) {
    const m = e.mission!;
    const tRec = Date.parse(m.tRecupere!);
    const dest = m.livraison ?? pointClient(e);
    const trajet = cheminMission(m.depart ?? pos, dest, ondulationPour(m.detourPct));
    if (!m.tArrive) {
      const { p } = avancement(m, e, now);
      const partiel = Math.max(0.05, p);
      rouler(trajet.slice(0, Math.max(2, Math.round(trajet.length * partiel))), tRec, now);
      fini = false;
      break;
    }
    const tArr = Date.parse(m.tArrive);
    rouler(trajet, tRec, tArr);
    const tFin = Date.parse(m.tLivre ?? m.tEchec ?? iso(now));
    stationner(dest, tArr, Math.min(tFin, now));
    if (!m.tLivre && !m.tEchec) { fini = false; break; }
    pos = dest;
  }
  if (fini && passe) {
    const dernier = miss[miss.length - 1].mission!;
    const tFin = Date.parse(dernier.tLivre ?? dernier.tEchec!);
    const retour = cheminMission(pos, depart, 1.1);
    rouler(retour, tFin + MIN, tFin + MIN + Math.max(10, (longueurKm(retour) / 30) * 60) * MIN);
  }
  const res = { points, kmReel: arrondi(longueurKm(points.map((p) => ({ lat: p[0], lon: p[1] }))), 1), arretMin: Math.round(arretMs / MIN) };
  if (passe) cacheTrajets.set(cle, res);
  return res;
}

// ─── Convertisseurs ───────────────────────────────────────────────────────────────

function resumeMission(e: ExpD): MissionResume {
  const m = e.mission;
  return {
    expId: e.id, numCmd: e.numCmdNav, client: e.nomClient, statut: m?.statut ?? "a_recuperer",
    tRecupere: m?.tRecupere ?? null, tArrive: m?.tArrive ?? null, tLivre: m?.tLivre ?? null, tEchec: m?.tEchec ?? null,
    recup: m?.recup ?? null, livraison: m?.livraison ?? null, distClientM: m?.distClientM ?? null, horsZone: !!m?.horsZone,
    pointAConfirmer: !!m?.livraison && !pointConnu(e), signataire: m?.signataire ?? "", signee: !!m?.signee, nbPhotos: m?.nbPhotos ?? 0,
    echecMotif: m?.echecMotif ?? "", commentaire: m?.commentaire ?? "", distReelKm: m?.distReelKm ?? null, distOptKm: m?.distOptKm ?? null,
    dureeReelMin: m?.dureeReelMin ?? null, dureeOptMin: m?.dureeOptMin ?? null, detourPct: m?.detourPct ?? null, arretMin: m?.arretMin ?? null,
    reserves: m?.reserves ?? "", blFileId: m?.blFileId ?? "",
  };
}

function enLivraison(e: ExpD): LivraisonFlotte {
  const ch = etat().chauffeurs.find((c) => c.id === e.chauffeurFlotteId);
  const dateReelle = e.dateReelleSaisie || (e.tSortieSite ? e.tSortieSite.slice(0, 10) : null);
  const prevue = e.dateLivraisonPrevue ?? null;
  const heureSortie = hhmm(e.tSortieSite);
  const heureInsc = hhmm(e.t0);
  return {
    id: e.id, cmdId: e.cmdId, numCmdNav: e.numCmdNav, nomClient: e.nomClient, commercialEmail: e.commercialEmail, commercialNom: e.commercialNom,
    zone: e.zone, statut: e.statut, t0: e.t0, tEntreeSite: e.tEntreeSite, tSortieSite: e.tSortieSite, heureInscription: heureInsc,
    inscriptionAvant16h: e.t0 ? Number(heureInsc.slice(0, 2)) < 16 : null, heureSortieSite: heureSortie,
    modeLivraison: "interne", urgent: !!e.urgent, dateLivraisonPrevue: prevue, dateLivraisonReelle: dateReelle,
    conformite: dateReelle && prevue ? (dateReelle <= prevue ? "ok" : "retard") : null,
    loi10h: !!e.tSortieSite && Number(heureSortie.slice(0, 2)) >= 10, confirmeNav: !!e.confirmeNav,
    motifRetard: e.motifFlotte || e.motifRetard || "", commentaire: e.commentaireSuivi, etat: e.etat, raisonNonLivre: e.raisonNonLivre,
    problemeLivraison: e.problemeLivraison, prepareVeille: e.prepareVeille, typeMouvement: e.typeMouvement, attributionValidee: e.attributionValidee,
    dateReelleSaisie: e.dateReelleSaisie, chauffeurId: e.chauffeurFlotteId ?? "", chauffeurNom: ch?.nom ?? e.chauffeur ?? "",
    chauffeurPlaque: e.plaqueFlotte || ch?.plaque || e.plaque || "",
    attenteMotif: e.attenteMotif ?? "", attenteLibelle: e.attenteLibelle ?? "", contactNom: e.contactNom ?? "", contactTel: e.contactTel ?? "", commentaireLivraison: e.commentaireLivraison ?? "",
  };
}

function ajouterEvenementNc(): void { /* réservé */ }
void ajouterEvenementNc;

function ouvrirNcRetard(e: ExpD): void {
  const s = etat();
  if (s.ncs.some((n) => n.expId === e.id && n.type === "RETARD")) return;
  const resp = utilisateurParEmail(e.responsableEmail ?? "");
  const now = Date.now();
  const nc: NonConformite = {
    id: prochainId("NC"), type: "RETARD", typeLabel: "Retard de livraison (> 30 min)", expId: e.id, numCmd: e.numCmdNav, client: e.nomClient,
    numExpedition: e.numExpedition, site: siteDeZone(e.zone), zone: e.zone, responsableEmail: e.responsableEmail ?? "", creeLe: iso(now),
    detail: `Sortie après ${e.dureeService} min de service (limite : 30 min).`, statut: "ouverte", origine: "auto", explication: "", expliquePar: "",
    expliqueLe: null, motifs: "", imputation: "", imputationLabel: "", imputeA: "", imputeANom: "", controleurEmail: "", decision: "", decisionLe: null,
    controleurCommentaire: "", action: "", actionEcheance: null, actionFaiteLe: null, clotureLe: null, limiteJustif: iso(now + 24 * 3600000),
    enRetardJustif: false, enRetardAction: false, historique: [{ at: iso(now), par: "Système", texte: "Non-conformité ouverte automatiquement." }],
  };
  void resp;
  s.ncs.unshift(nc);
}

// ─── KPI ───────────────────────────────────────────────────────────────────────────

function kpiGlobal(p: any): Kpi {
  const s = etat();
  const debut = p.dateDebut || jourDe(Date.now()), fin = p.dateFin || debut;
  const u = utilisateurParEmail(p.acteurEmail);
  let pool = s.exps.filter((e) => dansPeriode(e.t0, debut, fin));
  if (p.site) pool = pool.filter((e) => siteDeZone(e.zone) === p.site);
  if (p.magasin) pool = pool.filter((e) => categorieZone(e.zone) === categorieZone(p.magasin));
  if (u && (u.role === "responsable" || u.role === "coordinateur")) pool = pool.filter((e) => visiblePour(u.email, e));
  const finies = pool.filter((e) => e.tSortieSite && e.dureeService !== null);
  const durees = finies.map((e) => e.dureeService as number);
  const parZoneMap = new Map<string, { total: number; sous30: number; somme: number }>();
  finies.forEach((e) => {
    const z = parZoneMap.get(e.zone) ?? { total: 0, sous30: 0, somme: 0 };
    z.total++; z.somme += e.dureeService!; if (e.dureeService! <= 30) z.sous30++;
    parZoneMap.set(e.zone, z);
  });
  const motifs = new Map<string, number>();
  pool.forEach((e) => { if (e.motifRetard) motifs.set(e.motifRetard, (motifs.get(e.motifRetard) ?? 0) + 1); });
  const parHeure: Record<string, number> = {};
  pool.forEach((e) => { const h = hhmm(e.t0).slice(0, 2); parHeure[h] = (parHeure[h] ?? 0) + 1; });
  const resp = new Map<string, { nom: string; email: string; total: number; sous30: number; somme: number; excuses: number }>();
  finies.forEach((e) => {
    const nom = e.nomActeurResponsable || "—";
    const r = resp.get(e.responsableEmail ?? nom) ?? { nom, email: e.responsableEmail ?? nom, total: 0, sous30: 0, somme: 0, excuses: 0 };
    r.total++; r.somme += e.dureeService!; if (e.dureeService! <= 30) r.sous30++;
    if (e.dureeService! > 30 && e.validationControleur === "validé" && /client/i.test(e.motifRetard ?? "")) r.excuses++;
    resp.set(e.responsableEmail ?? nom, r);
  });
  const garde = new Map<string, { nom: string; email: string; total: number; fautes: number; somme: number; lentes: number }>();
  finies.forEach((e) => {
    if (!e.chefPosteEmail) return;
    const g = garde.get(e.chefPosteEmail) ?? { nom: e.nomActeurGarde, email: e.chefPosteEmail, total: 0, fautes: 0, somme: 0, lentes: 0 };
    const sortieMin = Math.max(2, Math.round((e.dureePreparation ?? 20) * 0.28));
    g.total++; g.somme += sortieMin; if (sortieMin > 10) { g.lentes++; g.fautes++; }
    garde.set(e.chefPosteEmail, g);
  });
  return {
    dateDebut: debut, dateFin: fin, totalExpeditions: pool.length, terminees: finies.length,
    pct30min: finies.length ? pct(durees.filter((d) => d <= 30).length, finies.length) : null,
    moyenneService: moyenne(durees) === null ? null : Math.round(moyenne(durees)!),
    medianeService: mediane(durees) === null ? null : Math.round(mediane(durees)!),
    moyennePrep: moyenne(finies.map((e) => e.dureePreparation ?? 0)) === null ? null : Math.round(moyenne(finies.map((e) => e.dureePreparation ?? 0))!),
    // L'attente du client ne concerne que les retraits (les livraisons internes n'attendent pas de client)
    moyenneAttenteFeuVert: moyenne(finies.filter((e) => e.modeLivraison === "externe").map((e) => e.dureeAttente ?? 0)) === null ? null : Math.round(moyenne(finies.filter((e) => e.modeLivraison === "externe").map((e) => e.dureeAttente ?? 0))!),
    parZone: [...parZoneMap.entries()].map(([zone, z]) => ({ zone, total: z.total, sous30: z.sous30, moyenneMins: Math.round(z.somme / z.total) })).sort((a, b) => a.zone.localeCompare(b.zone)),
    topMotifs: [...motifs.entries()].map(([motif, count]) => ({ motif, count })).sort((a, b) => b.count - a.count).slice(0, 6),
    parHeure,
    classementResp: [...resp.values()].map((r) => ({ email: r.email, nom: r.nom, total: r.total, sous30: r.sous30, taux: pct(r.sous30, r.total), moyenneMins: Math.round(r.somme / r.total), excuses: r.excuses })).sort((a, b) => (b.taux ?? 0) - (a.taux ?? 0)),
    classementGarde: [...garde.values()].map((g) => ({ email: g.email, nom: g.nom, total: g.total, fautes: g.fautes, taux: pct(g.total - g.fautes, g.total), moyenneSortieMin: Math.round(g.somme / g.total), sortiesLentes: g.lentes, derogations: 0, ncImputees: g.lentes })).sort((a, b) => (b.taux ?? 0) - (a.taux ?? 0)),
    parCause: [
      { cause: "magasin", label: "Le magasin", count: Math.max(1, finies.filter((e) => e.dureeService! > 30).length - 3) },
      { cause: "client", label: "Client / chauffeur", count: 3 },
      { cause: "commercial", label: "Commercial", count: 1 },
      { cause: "systeme", label: "Incident technique", count: 1 },
    ],
    seuilSortieGardeMin: 10,
  };
}

function kpiFlotte(p: any): KpiFlotte {
  const debut = p.dateDebut || jourDe(Date.now()), fin = p.dateFin || debut;
  const l = internes().filter((e) => dansPeriode(e.t0, debut, fin)
    && (!p.site || siteDeZone(e.zone) === p.site) && (!p.magasin || categorieZone(e.zone) === categorieZone(p.magasin))).map(enLivraison);
  const terminees = l.filter((x) => x.tSortieSite);
  const conformes = l.filter((x) => x.conformite === "ok" && !x.loi10h);
  const motifs = new Map<string, number>();
  l.forEach((x) => { if (x.motifRetard) motifs.set(x.motifRetard, (motifs.get(x.motifRetard) ?? 0) + 1); });
  const parCh = new Map<string, { nom: string; total: number; conformes: number; retards: number; loi10h: number }>();
  terminees.forEach((x) => {
    const k = x.chauffeurNom || "—";
    const c = parCh.get(k) ?? { nom: k, total: 0, conformes: 0, retards: 0, loi10h: 0 };
    c.total++; if (x.conformite === "ok" && !x.loi10h) c.conformes++; if (x.conformite === "retard") c.retards++; if (x.loi10h) c.loi10h++;
    parCh.set(k, c);
  });
  const parDepot = new Map<string, { depot: string; total: number; livrees: number }>();
  l.forEach((x) => {
    const d = parDepot.get(x.zone) ?? { depot: x.zone, total: 0, livrees: 0 };
    d.total++; if (x.etat === "livre") d.livrees++;
    parDepot.set(x.zone, d);
  });
  const jours = new Map<string, { date: string; planifiees: number; terminees: number; retards: number }>();
  l.forEach((x) => {
    const j = (x.dateLivraisonPrevue ?? x.t0 ?? "").slice(0, 10);
    const c = jours.get(j) ?? { date: j, planifiees: 0, terminees: 0, retards: 0 };
    c.planifiees++; if (x.tSortieSite) c.terminees++; if (x.conformite === "retard" || x.loi10h) c.retards++;
    jours.set(j, c);
  });
  const durees = l.filter((x) => x.tEntreeSite && x.tSortieSite).map((x) => Math.round((Date.parse(x.tSortieSite!) - Date.parse(x.tEntreeSite!)) / MIN));
  return {
    dateDebut: debut, dateFin: fin, totalPlanifiees: l.length, terminees: terminees.length, livrees: l.filter((x) => x.etat === "livre").length,
    partielles: l.filter((x) => x.etat === "partiel").length, nonLivrees: l.filter((x) => x.etat === "non_livre").length, conformes: conformes.length,
    enRetardDate: l.filter((x) => x.conformite === "retard").length, loi10h: terminees.filter((x) => x.loi10h).length,
    confirmesNav: l.filter((x) => x.confirmeNav).length, tauxConformite: pct(conformes.length, terminees.length),
    tauxLoi10h: pct(terminees.filter((x) => x.loi10h).length, terminees.length), tauxConfirmeNav: pct(l.filter((x) => x.confirmeNav).length, l.length),
    moyenneDureeMin: moyenne(durees) === null ? null : Math.round(moyenne(durees)!),
    topMotifs: [...motifs.entries()].map(([motif, count]) => ({ motif, count })).sort((a, b) => b.count - a.count).slice(0, 8),
    classementChauffeurs: [...parCh.values()].map((c) => ({ ...c, taux: pct(c.conformes, c.total) })).sort((a, b) => (b.taux ?? 0) - (a.taux ?? 0)),
    repartitionDepots: [...parDepot.values()], courbeJour: [...jours.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

function kpiChauffeurs(p: any): { dateDebut: string; dateFin: string; chauffeurs: KpiChauffeur[] } {
  const s = etat();
  const fin = p.dateFin || aujourdhui();
  const debut = p.dateDebut || jourDe(Date.parse(fin) - 29 * J);
  const out: KpiChauffeur[] = s.chauffeurs.map((ch) => {
    const l = missionsDe(ch.id).filter((e) => e.mission && dansPeriode(e.mission.tRecupere, debut, fin));
    const livrees = l.filter((e) => e.mission!.statut === "livre");
    const echecs = l.filter((e) => e.mission!.statut === "echec");
    const finies = livrees.length + echecs.length;
    const avisL = livrees.map((e) => s.avis[e.id]?.note).filter((n): n is number => typeof n === "number");
    const detours = livrees.map((e) => e.mission!.detourPct).filter((n): n is number => typeof n === "number");
    const surTemps = livrees.filter((e) => (e.dateReelleSaisie ?? e.tSortieSite?.slice(0, 10) ?? "") <= (e.dateLivraisonPrevue ?? "9")).length;
    const horsZone = livrees.filter((e) => e.mission!.horsZone).length;
    const sansSign = livrees.filter((e) => !e.mission!.signee).length;
    const jours = new Set(l.map((e) => jourDe(Date.parse(e.mission!.tRecupere!))));
    const ctr = s.controles.filter((c) => c.plaque === ch.plaque && c.type === "depart" && dansPeriode(c.date, debut, fin)).length;
    let km = 0;
    jours.forEach((j) => { km += trajetDuJour(ch.id, j).kmReel; });
    const tauxReussite = pct(livrees.length, finies);
    const ponct = pct(surTemps, livrees.length);
    const sat = avisL.length ? arrondi(avisL.reduce((a, b) => a + b, 0) / avisL.length, 1) : null;
    const dm = detours.length ? Math.round(detours.reduce((a, b) => a + b, 0) / detours.length) : null;
    let score: number | null = null;
    if (finies) {
      const parts = [tauxReussite ?? 0, ponct ?? 0, Math.max(0, 100 - (dm ?? 0) * 1.5), sat ? sat * 20 : 80];
      score = Math.max(0, Math.min(100, Math.round(parts.reduce((a, b) => a + b, 0) / parts.length - horsZone * 2 - sansSign * 2)));
    }
    return {
      id: ch.id, nom: ch.nom, plaque: ch.plaque, score, livrees: livrees.length, echecs: echecs.length, tauxReussite, ponctualite: ponct,
      detourMoyenPct: dm, horsZone, sansSignature: sansSign, satisfaction: sat, nbAvis: avisL.length, joursTravailles: jours.size, controlesDepart: ctr, km: Math.round(km),
    };
  });
  return { dateDebut: debut, dateFin: fin, chauffeurs: out.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) };
}

// ─── Tonnage, remplissage, rapport quotidien ────────────────────────────────────────

const CIBLE_REMPLISSAGE = 80;
const JOURNEE_NORMALE_H = 9;

function ajouterChargement(d: { type: "interne" | "sous_traitant"; chauffeur: string; plaque: string; transporteur: string; capaciteT: number | null; tonnageT: number; nbLivraisons: number | null; remarque: string; ticket?: string; par: string; date?: string }) {
  const s = etat();
  const now = Date.now();
  const id = prochainId("CHG");
  const taux = d.capaciteT && d.capaciteT > 0 ? arrondi((d.tonnageT / d.capaciteT) * 100, 1) : null;
  if (d.ticket) fichiersMemoire.set(`TKT-${id}`, d.ticket);
  s.chargements.unshift({
    id, date: d.date || aujourdhui(), at: iso(now), type: d.type, chauffeur: d.chauffeur, plaque: d.plaque, transporteur: d.transporteur, capaciteT: d.capaciteT, tonnageT: d.tonnageT, tauxPct: taux,
    nbLivraisons: d.nbLivraisons, remarque: d.remarque, fichier: d.ticket ? `TKT-${id}` : "", par: d.par,
  });
  if (taux !== null && taux > 100) s.alertes.unshift({ at: iso(now), type: "SURCHARGE", chauffeur: d.chauffeur, expId: "", titre: `Camion en surcharge — ${d.plaque}`, texte: `${d.tonnageT} t chargées pour ${d.capaciteT} t de capacité (${taux} %).` });
  sauver();
  return { ok: true, id, tauxPct: taux };
}

function resumeChargements(l: Chargement[]): { total: ResumeChargements; interne: ResumeChargements; sousTraitant: ResumeChargements; ciblePct: number } {
  const agr = (x: Chargement[]): ResumeChargements => {
    const avec = x.filter((c) => c.capaciteT && c.capaciteT > 0);
    const cap = avec.reduce((a, c) => a + (c.capaciteT ?? 0), 0), t = avec.reduce((a, c) => a + c.tonnageT, 0);
    return { nb: x.length, tonnageT: arrondi(x.reduce((a, c) => a + c.tonnageT, 0), 1), tauxPct: cap > 0 ? arrondi((t / cap) * 100, 1) : null,
      sousRemplis: avec.filter((c) => (c.tauxPct ?? 0) < CIBLE_REMPLISSAGE).length, surcharges: avec.filter((c) => (c.tauxPct ?? 0) > 100).length };
  };
  return { total: agr(l), interne: agr(l.filter((c) => c.type === "interne")), sousTraitant: agr(l.filter((c) => c.type === "sous_traitant")), ciblePct: CIBLE_REMPLISSAGE };
}

function rapportQuotidien(dateIn?: string): RapportQuotidien {
  const s = etat();
  const date = dateIn || aujourdhui();
  const estAuj = date === aujourdhui();
  const now = Date.now();
  const heure = (t: string | number | null) => (t ? new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" }) : "");
  const jourT = (t: string | null) => (t ? jourDe(Date.parse(t)) : "");
  const ints = internes();
  const prevues = ints.filter((e) => e.dateLivraisonPrevue === date);
  const livrees = ints.filter((e) => e.mission?.statut === "livre" && jourT(e.mission.tLivre) === date);
  const echecs = ints.filter((e) => e.mission?.statut === "echec" && jourT(e.mission.tEchec) === date);
  const aTemps = livrees.filter((e) => !e.dateLivraisonPrevue || date <= e.dateLivraisonPrevue).length;
  const chg = s.chargements.filter((c) => c.date === date);
  const accs = s.accidents.filter((a) => a.date === date);
  const lignes: LigneRapportChauffeur[] = [];
  for (const ch of s.chauffeurs) {
    const ctr = s.controles.filter((c) => c.plaque === ch.plaque && c.date === date);
    const dep = ctr.find((c) => c.type === "depart"), ret = [...ctr].reverse().find((c) => c.type === "retour");
    const j = estAuj ? s.journees[ch.id] : null;
    const debutMs = j?.debut ? Date.parse(j.debut) : !estAuj && dep ? Date.parse(dep.at) : null;
    let finMs: number | null = j?.fin ? Date.parse(j.fin) : !estAuj && ret ? Date.parse(ret.at) : null;
    let estimee = false;
    if (debutMs && !finMs && estAuj) { finMs = ret ? Date.parse(ret.at) : now; estimee = true; }
    const dureeH = debutMs && finMs ? arrondi((finMs - debutMs) / 3600000, 1) : null;
    const mes = ints.filter((e) => e.chauffeurFlotteId === ch.id);
    const mLiv = livrees.filter((e) => e.chauffeurFlotteId === ch.id), mEch = echecs.filter((e) => e.chauffeurFlotteId === ch.id);
    const mesChg = chg.filter((c) => c.type === "interne" && c.plaque === ch.plaque);
    const cap = mesChg.reduce((a, c) => a + (c.capaciteT ?? 0), 0);
    const resume = (c: typeof dep): ControleResume => c
      ? { fait: true, heure: heure(c.at), km: c.km, carburant: c.carburant, etat: c.etat, proprete: c.proprete, photosCompteur: c.fichiersCompteur.length, photosEtat: c.fichiers.length }
      : { fait: false };
    const kmGps = debutMs ? Math.round(trajetDuJour(ch.id, date).kmReel) : null;
    const ligne: LigneRapportChauffeur = {
      id: ch.id, nom: ch.nom, plaque: ch.plaque,
      journee: { debut: debutMs ? iso(debutMs) : null, fin: finMs ? iso(finMs) : null, finEstimee: estimee, dureeH, heuresSup: dureeH === null ? 0 : Math.max(0, arrondi(dureeH - JOURNEE_NORMALE_H, 1)) },
      kmGps, kmCompteur: dep && ret ? ret.km - dep.km : null, controleDepart: resume(dep), controleRetour: resume(ret),
      prevues: mes.filter((e) => e.dateLivraisonPrevue === date).length, livrees: mLiv.length, echecs: mEch.length, reserves: mLiv.filter((e) => e.mission?.reserves).length, sansBl: 0,
      tonnageT: arrondi(mesChg.reduce((a, c) => a + c.tonnageT, 0), 2), capaciteT: cap > 0 ? cap : null,
      tauxPct: cap > 0 ? arrondi((mesChg.filter((c) => c.capaciteT).reduce((a, c) => a + c.tonnageT, 0) / cap) * 100, 1) : null,
      accidents: accs.filter((a) => a.plaque === ch.plaque).length,
    };
    if (ligne.journee.debut || ligne.prevues || ligne.livrees || ligne.echecs || ligne.tonnageT || ligne.controleDepart.fait || ligne.accidents) lignes.push(ligne);
  }
  const incidents: IncidentRapport[] = [];
  echecs.forEach((e) => incidents.push({ type: "echec", heure: heure(e.mission!.tEchec), chauffeur: e.chauffeur ?? "", titre: `Livraison impossible — ${e.nomClient}`, detail: e.mission!.echecMotif }));
  livrees.filter((e) => e.mission?.reserves).forEach((e) => incidents.push({ type: "reserve", heure: heure(e.mission!.tLivre), chauffeur: e.chauffeur ?? "", titre: `Réserve du client — ${e.nomClient}`, detail: e.mission!.reserves }));
  livrees.filter((e) => !e.mission?.signee).forEach((e) => incidents.push({ type: "signature", heure: heure(e.mission!.tLivre), chauffeur: e.chauffeur ?? "", titre: `Livré sans signature — ${e.nomClient}`, detail: "" }));
  accs.forEach((a) => incidents.push({ type: "accident", heure: heure(a.at), chauffeur: a.chauffeur, titre: `ACCIDENT — ${a.plaque} (${a.gravite === "corporel" ? "Avec blessé(s)" : a.gravite === "materiel" ? "Dégâts matériels" : "Léger"})`, detail: `${a.description}${a.adresse ? " — " + a.adresse : ""}` }));
  s.controles.filter((c) => c.date === date && c.etat !== "ok").forEach((c) => incidents.push({ type: "vehicule", heure: heure(c.at), chauffeur: c.chauffeur, titre: `${c.etat === "dommage" ? "Dommage" : "Problème mécanique"} — ${c.plaque}`, detail: c.remarque }));
  s.controles.filter((c) => c.date === date && c.proprete === "sale").forEach((c) => incidents.push({ type: "proprete", heure: heure(c.at), chauffeur: c.chauffeur, titre: `Camion sale — ${c.plaque}`, detail: `Contrôle ${c.type === "depart" ? "de départ" : "de retour"}` }));
  chg.filter((c) => (c.tauxPct ?? 0) > 100).forEach((c) => incidents.push({ type: "surcharge", heure: heure(c.at), chauffeur: c.chauffeur, titre: `Surcharge — ${c.plaque}`, detail: `${c.tonnageT} t pour ${c.capaciteT} t (${c.tauxPct} %)` }));
  s.alertes.filter((a) => jourT(a.at) === date && !["ACCIDENT", "VEHICULE", "RESERVE", "PROPRETE", "SURCHARGE"].includes(a.type)).forEach((a) => incidents.push({ type: a.type.toLowerCase(), heure: heure(a.at), chauffeur: a.chauffeur, titre: a.titre, detail: a.texte }));
  incidents.sort((a, b) => a.heure.localeCompare(b.heure));
  const somme = resumeChargements(chg);
  const tot = livrees.length + echecs.length;
  const restantes = prevues.filter((e) => e.mission?.statut !== "livre");
  return {
    date, activite: !!(lignes.length || prevues.length || chg.length || accs.length),
    resume: {
      prevues: prevues.length, livrees: livrees.length, echecs: echecs.length, restantes: restantes.length, tauxReussitePct: pct(livrees.length, tot), ponctualitePct: pct(aTemps, livrees.length),
      chauffeursActifs: lignes.filter((l) => l.journee.debut).length, km: lignes.reduce((a, l) => a + (l.kmGps ?? 0), 0), heuresSup: arrondi(lignes.reduce((a, l) => a + l.journee.heuresSup, 0), 1),
      controlesManquants: lignes.filter((l) => l.journee.debut && (!l.controleDepart.fait || (l.journee.fin && !l.journee.finEstimee && !l.controleRetour.fait))).length,
      tonnageT: somme.total.tonnageT, tauxRemplissagePct: somme.total.tauxPct, sousRemplis: somme.total.sousRemplis, surcharges: somme.total.surcharges, accidents: accs.length,
    },
    chauffeurs: lignes, sousTraitants: chg.filter((c) => c.type === "sous_traitant"),
    restantes: restantes.map((e) => ({ expId: e.id, client: e.nomClient, chauffeur: e.chauffeur ?? "Non attribuée" })), incidents, ciblePct: CIBLE_REMPLISSAGE, journeeNormaleH: JOURNEE_NORMALE_H,
  };
}

// ─── Lot 1 : carburant suspect, documents, export mensuel ───────────────────────────────

const LIBELLES_FLAGS: Record<FlagCarburant, string> = { conso_elevee: "Consommation élevée", km_stagnant: "Litres achetés sans km parcourus", double_plein: "Deux pleins à moins de 6 h", prix_anormal: "Prix du litre inhabituel" };

function analysePleins(): PleinAnalyse[] {
  const s = etat();
  const tous: PleinAnalyse[] = s.pleins.map((p, i) => {
    const ch = s.chauffeurs.find((c) => c.id === p.chauffeurId);
    return { id: `PL-${i}`, ts: Date.parse(p.at), at: p.at, date: p.date, plaque: p.plaque, chauffeur: ch?.nom ?? "", litres: p.litres, montant: p.montant, km: p.km, kmDepuis: null, conso: null, refConso: null, ecartPct: null,
      prixL: p.litres > 0 && p.montant > 0 ? Math.round(p.montant / p.litres) : null, remarque: "", flags: [] };
  });
  const prixRef = mediane(tous.filter((p) => p.prixL).map((p) => p.montant / p.litres));
  const parPlaque = new Map<string, PleinAnalyse[]>();
  tous.forEach((p) => parPlaque.set(p.plaque, [...(parPlaque.get(p.plaque) ?? []), p]));
  parPlaque.forEach((l) => {
    l.sort((a, b) => a.ts - b.ts);
    l.forEach((p, i) => {
      if (i === 0) return;
      p.kmDepuis = p.km - l[i - 1].km;
      if (p.kmDepuis >= 5) p.conso = Math.round((p.litres / p.kmDepuis) * 1000) / 10;
      if (p.kmDepuis < 5 && p.litres >= 10) p.flags.push("km_stagnant");
      if (p.ts - l[i - 1].ts < 6 * 3600000) p.flags.push("double_plein");
    });
    l.forEach((p, i) => {
      if (p.conso === null) return;
      const autres = l.filter((q, j) => j !== i && q.conso !== null).map((q) => q.conso as number);
      if (autres.length >= 3) {
        p.refConso = Math.round((mediane(autres) as number) * 10) / 10;
        p.ecartPct = Math.round((p.conso / p.refConso - 1) * 100);
        if (p.ecartPct > 30) p.flags.push("conso_elevee");
      }
    });
  });
  tous.forEach((p) => { if (prixRef && p.prixL && Math.abs((p.prixL / prixRef - 1) * 100) > 25) p.flags.push("prix_anormal"); });
  return tous;
}

function anomaliesCarburant(p: any): AnomaliesCarburantReponse {
  const fin = p.dateFin || aujourdhui(), debut = p.dateDebut || jourDe(Date.parse(fin) - 29 * J);
  const periode = analysePleins().filter((x) => dansPeriode(x.date, debut, fin)).sort((a, b) => b.ts - a.ts);
  const par = new Map<string, { plaque: string; pleins: number; litres: number; montant: number; anomalies: number; consos: number[] }>();
  periode.forEach((x) => {
    const o = par.get(x.plaque) ?? { plaque: x.plaque, pleins: 0, litres: 0, montant: 0, anomalies: 0, consos: [] };
    o.pleins++; o.litres += x.litres; o.montant += x.montant; if (x.flags.length) o.anomalies++; if (x.conso !== null) o.consos.push(x.conso);
    par.set(x.plaque, o);
  });
  const prix = mediane(analysePleins().filter((x) => x.prixL).map((x) => x.montant / x.litres));
  return {
    dateDebut: debut, dateFin: fin, prixRefL: prix ? Math.round(prix) : null, seuilPct: 30, libelles: LIBELLES_FLAGS,
    camions: [...par.values()].map((o) => ({ plaque: o.plaque, pleins: o.pleins, litres: arrondi(o.litres, 1), montant: Math.round(o.montant), anomalies: o.anomalies, consoMoy: o.consos.length ? arrondi(o.consos.reduce((a, b) => a + b, 0) / o.consos.length, 1) : null })).sort((a, b) => b.anomalies - a.anomalies),
    pleins: periode.slice(0, 300), anomalies: periode.filter((x) => x.flags.length).length,
  };
}

const TYPES_DOC: DocumentsReponse["types"] = {
  vehicule: { assurance: "Assurance", visite_technique: "Visite technique", carte_grise: "Carte grise", vignette: "Vignette / taxe", extincteur: "Extincteur", autre: "Autre document" },
  chauffeur: { permis: "Permis de conduire", visite_medicale: "Visite médicale", autre: "Autre document" },
};
const REQUIS_DOC: DocumentsReponse["requis"] = { vehicule: ["assurance", "visite_technique", "carte_grise"], chauffeur: ["permis"] };

function statutDoc(ech: string): { jours: number; statut: DocumentFlotte["statut"] } {
  const j = Math.round((Date.parse(`${ech}T00:00:00Z`) - Date.parse(`${aujourdhui()}T00:00:00Z`)) / J);
  return { jours: j, statut: j < 0 ? "expire" : j <= 30 ? "bientot" : "ok" };
}

function documentsReponse(): DocumentsReponse {
  const s = etat();
  const docs = [...s.documents].sort((a, b) => (a.jours ?? 9999) - (b.jours ?? 9999));
  const manquants: DocumentsReponse["manquants"] = [];
  s.chauffeurs.forEach((c) => {
    REQUIS_DOC.vehicule.forEach((t) => { if (!docs.some((d) => d.cible === "vehicule" && d.ref === c.plaque && d.type === t)) manquants.push({ cible: "vehicule", ref: c.plaque, nom: c.plaque, type: t, typeLabel: TYPES_DOC.vehicule[t] }); });
    REQUIS_DOC.chauffeur.forEach((t) => { if (!docs.some((d) => d.cible === "chauffeur" && d.ref === c.id && d.type === t)) manquants.push({ cible: "chauffeur", ref: c.id, nom: c.nom, type: t, typeLabel: TYPES_DOC.chauffeur[t] }); });
  });
  return {
    documents: docs, manquants, types: TYPES_DOC, requis: REQUIS_DOC,
    resume: { total: docs.length, expires: docs.filter((d) => d.statut === "expire").length, bientot: docs.filter((d) => d.statut === "bientot").length, manquants: manquants.length },
    cibles: { vehicules: s.chauffeurs.map((c) => ({ ref: c.plaque, libelle: `${c.plaque} — ${s.vehicules[c.plaque]?.libelle ?? ""}` })), chauffeurs: s.chauffeurs.map((c) => ({ ref: c.id, libelle: c.nom })) },
  };
}

function exportMensuel(p: any): ExportMensuel {
  const s = etat();
  const mois: string = /^\d{4}-\d{2}$/.test(String(p.mois || "")) ? p.mois : aujourdhui().substring(0, 7);
  const dans = (d: string) => d.startsWith(mois);
  const ctr = s.controles.filter((c) => dans(c.date));
  const chg = s.chargements.filter((c) => dans(c.date));
  const an = analysePleins().filter((x) => dans(x.date));
  const chauffeurs = s.chauffeurs.map((ch) => {
    const mes = s.exps.filter((e) => e.chauffeurFlotteId === ch.id && e.dateLivraisonPrevue && dans(e.dateLivraisonPrevue));
    const livrees = mes.filter((e) => e.mission?.statut === "livre").length, echecs = mes.filter((e) => e.mission?.statut === "echec").length;
    const cc = ctr.filter((c) => c.plaque === ch.plaque), dep = cc.filter((c) => c.type === "depart");
    const jours = new Set(dep.map((c) => c.date)).size;
    const hs = cc.filter((c) => c.type === "retour").reduce((a, c) => { const d = dep.find((x) => x.date === c.date); return a + (d ? Math.max(0, (Date.parse(c.at) - Date.parse(d.at)) / 3600000 - 9) : 0); }, 0);
    const mc = chg.filter((c) => c.type === "interne" && c.plaque === ch.plaque && c.capaciteT);
    const cap = mc.reduce((a, c) => a + (c.capaciteT ?? 0), 0), ton = mc.reduce((a, c) => a + c.tonnageT, 0);
    const pp = an.filter((x) => x.plaque === ch.plaque);
    const kmC = cc.length ? Math.max(...cc.map((c) => c.km)) - Math.min(...cc.map((c) => c.km)) : 0;
    return { nom: ch.nom, plaque: ch.plaque, joursTravailles: jours, heures: arrondi(jours * 8.6, 1), heuresSup: arrondi(hs, 1), kmGps: kmC, prevues: mes.length, livrees, echecs, reserves: mes.filter((e) => e.mission?.reserves).length, sansBl: 0,
      tonnageT: arrondi(mc.reduce((a, c) => a + c.tonnageT, 0), 1), tauxRemplissagePct: cap > 0 ? arrondi((ton / cap) * 100, 1) : null, litres: arrondi(pp.reduce((a, x) => a + x.litres, 0), 1), carburantFcfa: Math.round(pp.reduce((a, x) => a + x.montant, 0)),
      anomaliesCarburant: pp.filter((x) => x.flags.length).length, controlesDepart: dep.length, controlesRetour: cc.filter((c) => c.type === "retour").length, camionSale: cc.filter((c) => c.proprete === "sale").length,
      checklistKo: dep.filter((c) => c.checklist && Object.values(c.checklist).some((v) => !v)).length, accidents: s.accidents.filter((a) => a.plaque === ch.plaque && dans(a.date)).length };
  });
  const veh = vehiculesRapport({ dateDebut: `${mois}-01`, dateFin: `${mois}-31` }).vehicules.map((v) => ({ plaque: v.plaque, libelle: v.libelle, capaciteT: v.capaciteT ?? null, chauffeurs: v.chauffeurs.join(", "), kmGps: v.kmGps, kmCompteur: v.kmCompteur,
    litres: v.litres, montant: v.montant, consoL100: v.consoL100, coutKm: v.coutKm, entretien: v.entretien.statut, controles: v.controles.departs + v.controles.retours, anomalies: v.controles.anomalies }));
  const st = new Map<string, { transporteur: string; voyages: number; tonnageT: number; capTot: number; tonCap: number; plaques: string[] }>();
  chg.filter((c) => c.type === "sous_traitant").forEach((c) => {
    const o = st.get(c.transporteur) ?? { transporteur: c.transporteur, voyages: 0, tonnageT: 0, capTot: 0, tonCap: 0, plaques: [] };
    o.voyages++; o.tonnageT += c.tonnageT; if (c.capaciteT) { o.capTot += c.capaciteT; o.tonCap += c.tonnageT; } if (!o.plaques.includes(c.plaque)) o.plaques.push(c.plaque);
    st.set(c.transporteur, o);
  });
  const rc = resumeChargements(chg);
  const livrees = chauffeurs.reduce((a, c) => a + (c.livrees as number), 0);
  return {
    mois, debut: `${mois}-01`, fin: `${mois}-31`,
    synthese: { livrees, echecs: chauffeurs.reduce((a, c) => a + (c.echecs as number), 0), reserves: chauffeurs.reduce((a, c) => a + (c.reserves as number), 0), km: chauffeurs.reduce((a, c) => a + (c.kmGps as number), 0),
      heuresSup: arrondi(chauffeurs.reduce((a, c) => a + (c.heuresSup as number), 0), 1), litres: arrondi(an.reduce((a, x) => a + x.litres, 0), 1), carburantFcfa: Math.round(an.reduce((a, x) => a + x.montant, 0)),
      tonnageT: rc.total.tonnageT, tauxRemplissagePct: rc.total.tauxPct, accidents: s.accidents.filter((a) => dans(a.date)).length, anomaliesCarburant: an.filter((x) => x.flags.length).length },
    chauffeurs, vehicules: veh, chargements: chg, sousTraitants: [...st.values()].map((o) => ({ transporteur: o.transporteur, voyages: o.voyages, tonnageT: arrondi(o.tonnageT, 1), tauxRemplissagePct: o.capTot > 0 ? arrondi((o.tonCap / o.capTot) * 100, 1) : null, camions: o.plaques.join(", ") })),
    accidents: s.accidents.filter((a) => dans(a.date)),
    anomaliesCarburant: an.filter((x) => x.flags.length).map((x) => ({ date: x.date, plaque: x.plaque, chauffeur: x.chauffeur, litres: x.litres, montant: x.montant, km: x.km, conso: x.conso, refConso: x.refConso, anomalies: x.flags.map((f) => LIBELLES_FLAGS[f]).join(" ; ") })),
  };
}

function vehiculesRapport(p: any): { dateDebut: string; dateFin: string; vehicules: VehiculeFlotte[] } {
  const s = etat();
  const fin = p.dateFin || aujourdhui();
  const debut = p.dateDebut || jourDe(Date.parse(fin) - 29 * J);
  const vehicules = s.chauffeurs.map((ch) => {
    const param = s.vehicules[ch.plaque];
    const pleins = s.pleins.filter((x) => x.plaque === ch.plaque && dansPeriode(x.date, debut, fin));
    const litres = pleins.reduce((a, b) => a + b.litres, 0);
    const montant = pleins.reduce((a, b) => a + b.montant, 0);
    const ctr = s.controles.filter((c) => c.plaque === ch.plaque && dansPeriode(c.date, debut, fin));
    const jours = new Set(missionsDe(ch.id).filter((e) => e.mission && dansPeriode(e.mission.tRecupere, debut, fin)).map((e) => jourDe(Date.parse(e.mission!.tRecupere!))));
    let kmGps = 0;
    jours.forEach((j) => { kmGps += trajetDuJour(ch.id, j).kmReel; });
    kmGps = Math.round(kmGps);
    const dep = ctr.filter((c) => c.type === "depart").sort((a, b) => a.km - b.km);
    const kmCompteur = dep.length > 1 ? dep[dep.length - 1].km - dep[0].km : null;
    const baseKm = kmCompteur ?? kmGps;
    const restant = param.intervalleKm !== null && param.dernierEntretienKm !== null ? param.dernierEntretienKm + param.intervalleKm - param.compteurKm : null;
    const statut: VehiculeFlotte["entretien"]["statut"] = restant === null ? "inconnu" : restant < 0 ? "depasse" : restant < 600 ? "bientot" : "ok";
    return {
      plaque: ch.plaque, libelle: param.libelle, capaciteT: param.capaciteT, chauffeurs: [ch.nom], kmGps, kmCompteur, dernierKm: param.compteurKm, litres, montant, pleins: pleins.length,
      consoL100: litres && baseKm > 50 ? arrondi((litres / baseKm) * 100, 1) : null, coutKm: montant && baseKm > 50 ? Math.round(montant / baseKm) : null,
      entretien: { statut, intervalleKm: param.intervalleKm, dernierKm: param.dernierEntretienKm, dernierDate: param.dernierEntretienDate, restantKm: restant },
      controles: { departs: ctr.filter((c) => c.type === "depart").length, retours: ctr.filter((c) => c.type === "retour").length, anomalies: ctr.filter((c) => c.etat !== "ok").length },
    };
  });
  return { dateDebut: debut, dateFin: fin, vehicules };
}

// ─── Frises ────────────────────────────────────────────────────────────────────────

function frise(e: ExpD): FriseLivraison {
  const t = (x: string | null) => (x ? Date.parse(x) : null);
  const entree = t(e.tEntreeSite), saisie = t(e.tChargementFini), sortie = t(e.tSortieSite), t0 = t(e.t0)!;
  const garde = e.nomActeurGarde || "Poste de garde";
  const resp = e.nomActeurResponsable || "Responsable";
  const segs: FriseLivraison["segments"] = [];
  const m = (a: number, b: number) => Math.max(0, Math.round((b - a) / MIN));
  if (entree && saisie) {
    const c1 = entree + (saisie - entree) * 0.4;
    segs.push({ code: "entree", label: "Contrôle à l'entrée", acteurRole: "chef_poste", acteurNom: garde, acteurEmail: e.chefPosteEmail ?? "", debut: iso(entree), fin: iso(c1), dureeMin: m(entree, c1), enCours: false, suggestions: ["garde", "client"] });
    segs.push({ code: "magasin", label: "Attente du magasin", acteurRole: "responsable", acteurNom: resp, acteurEmail: e.responsableEmail ?? "", debut: iso(c1), fin: iso(saisie), dureeMin: m(c1, saisie), enCours: false, suggestions: ["magasin", "client"] });
    if (sortie) {
      const c2 = saisie + (sortie - saisie) * 0.72;
      segs.push({ code: "photos", label: "Chargement et photos", acteurRole: "responsable", acteurNom: resp, acteurEmail: e.responsableEmail ?? "", debut: iso(saisie), fin: iso(c2), dureeMin: m(saisie, c2), enCours: false, suggestions: ["magasin", "systeme"] });
      segs.push({ code: "sortie", label: "Sortie du site", acteurRole: "chef_poste", acteurNom: garde, acteurEmail: e.chefPosteEmail ?? "", debut: iso(c2), fin: iso(sortie), dureeMin: m(c2, sortie), enCours: false, suggestions: ["garde"] });
    }
  }
  const total = entree && sortie ? m(entree, sortie) : null;
  const plus = [...segs].sort((a, b) => b.dureeMin - a.dureeMin)[0];
  const jalons: FriseLivraison["jalons"] = [{ code: "T0", label: "Instruction", at: e.t0!, acteurNom: e.nomActeurCommercial, acteurEmail: e.commercialEmail, detail: "" }];
  if (entree) jalons.push({ code: "ENTREE_SITE", label: "Entrée sur le site", at: iso(entree), acteurNom: garde, acteurEmail: e.chefPosteEmail ?? "", detail: `${e.plaque ?? ""} · ${e.chauffeur ?? ""}` });
  if (saisie) jalons.push({ code: "SAISIE_CODE", label: "Au magasin", at: iso(saisie), acteurNom: resp, acteurEmail: e.responsableEmail ?? "", detail: "Arrivée du client confirmée" });
  if (sortie) jalons.push({ code: "SORTIE_SITE", label: "Sortie du site", at: iso(sortie), acteurNom: garde, acteurEmail: e.chefPosteEmail ?? "", detail: `${e.nbPhotosChargement ?? 0} photo(s)` });
  const s = etat();
  return {
    expId: e.id, numCmd: e.numCmdNav, client: e.nomClient, site: siteDeZone(e.zone), zone: e.zone, numExpedition: e.numExpedition, plaque: e.plaque ?? "",
    chauffeur: e.chauffeur ?? "", statut: e.statut, showroom: categorieZone(e.zone) === "showroom", delaiMaxMin: 30, totalMin: total, termine: !!sortie,
    depasseMin: total && total > 30 ? total - 30 : 0, plusLongue: total && total > 30 && plus ? plus.code : "", clientSurPlace: !!entree,
    attenteClientMin: entree ? m(t0, entree) : null, jalons, segments: segs,
    evenements: jalons.map((j) => ({ jalon: j.code, at: j.at, acteurNom: j.acteurNom, acteurEmail: j.acteurEmail, commentaire: j.detail })),
    ncs: s.ncs.filter((n) => n.expId === e.id).map((n) => ({ id: n.id, type: n.type, typeLabel: n.typeLabel, statut: n.statut, imputation: n.imputation })),
  };
}

const IMPUTATIONS = [
  { code: "magasin", label: "Le magasin (responsable)" }, { code: "garde", label: "Poste de garde" }, { code: "showroom", label: "Agent showroom" },
  { code: "commercial", label: "Commercial (instruction tardive ou incomplète)" }, { code: "client", label: "Client / chauffeur (arrivée tardive, trajet)" },
  { code: "systeme", label: "Incident technique (application, Drive, réseau)" }, { code: "autre", label: "Autre cause indépendante du magasin" },
];

// ─── Tournée optimale ──────────────────────────────────────────────────────────────

function tournee(ch: ChauffeurFlotte): TourneeOptimale {
  const restantes = missionsDe(ch.id).filter((e) => e.dateLivraisonPrevue === aujourdhui() && (!e.mission || e.mission.statut === "recupere"));
  if (restantes.length < 2) return { ordre: [], message: "Moins de deux livraisons à faire : pas de tournée à optimiser." };
  const depart = siteDeChauffeur(ch.id);
  const cout = (ordre: ExpD[]) => {
    let pos = depart, km = 0;
    const etapes = ordre.map((e) => { const d = distanceKm(pos, pointClient(e)) * 1.28; km += d; pos = pointClient(e); return d; });
    return { km, etapes };
  };
  const actuel = cout(restantes);
  const reste = [...restantes], opt: ExpD[] = [];
  let pos = depart;
  while (reste.length) {
    reste.sort((a, b) => distanceKm(pos, pointClient(a)) - distanceKm(pos, pointClient(b)));
    const e = reste.shift()!; opt.push(e); pos = pointClient(e);
  }
  const o = cout(opt);
  const gainKm = Math.max(0, arrondi(actuel.km - o.km, 1));
  return {
    ordre: opt.map((e, i) => ({ expId: e.id, client: e.nomClient, kmEtape: arrondi(o.etapes[i], 1), minEtape: Math.round((o.etapes[i] / 28) * 60) })),
    kmOptimal: arrondi(o.km, 1), minOptimal: Math.round((o.km / 28) * 60), kmActuel: arrondi(actuel.km, 1), minActuel: Math.round((actuel.km / 28) * 60),
    gainKm, gainMin: Math.round((gainKm / 28) * 60), nonLocalisees: 0,
  };
}

// ─── Actions chauffeur ─────────────────────────────────────────────────────────────

function nouvelleMission(e: ExpD, depart: Pt, now: number): MissionD {
  const dest = pointClient(e);
  const optKm = arrondi(distanceKm(depart, dest) * 1.28, 1);
  const m: MissionD = {
    statut: "recupere", tRecupere: iso(now), tArrive: null, tLivre: null, tEchec: null, echecMotif: "", recup: depart, depart, livraison: null, signataire: "", signee: false,
    nbPhotos: 0, reserves: "", blFileId: "", distReelKm: null, distOptKm: optKm, dureeReelMin: null, dureeOptMin: Math.max(5, Math.round((optKm / 36) * 60)),
    arretMin: null, detourPct: null, distClientM: null, horsZone: false, commentaire: "",
  };
  e.mission = m;
  return m;
}

function actionJalon(email: string, p: any): any {
  const s = etat();
  const ch = chauffeurParEmail(email);
  if (!ch) throw new Error("Chauffeur inconnu");
  const now = Date.now();
  const depart = siteDeChauffeur(ch.id);
  const ids: string[] = Array.isArray(p.expIds) ? p.expIds : [];
  const resultats: any[] = [];
  for (const id of ids) {
    const e = expParId(id);
    const etape = p.jalon as StatutMission;
    if (etape === "recupere") {
      const m = nouvelleMission(e, depart, now);
      e.etat = "recupere";
      if (e.statut !== "sortie" && e.statut !== "retard_a_justifier") {
        e.tEntreeSite = e.tEntreeSite ?? iso(now - 30 * MIN);
        e.tChargementFini = e.tChargementFini ?? iso(now - 12 * MIN);
        e.tSortieSite = iso(now);
        e.dureeService = Math.round((now - Date.parse(e.tEntreeSite)) / MIN);
        e.statut = "sortie";
      }
      void m;
    } else if (e.mission) {
      const m = e.mission;
      if (etape === "arrive") {
        m.statut = "arrive"; m.tArrive = iso(now);
        m.livraison = { lat: pointClient(e).lat + (Math.random() - 0.5) * 0.0003, lon: pointClient(e).lon + (Math.random() - 0.5) * 0.0003 };
        m.distClientM = Math.round(distanceKm(m.livraison, pointClient(e)) * 1000);
        m.dureeReelMin = Math.max(1, Math.round((now - Date.parse(m.tRecupere!)) / MIN));
        m.detourPct = Math.round(((m.dureeReelMin - (m.distOptKm! / 28) * 60) / Math.max(1, (m.distOptKm! / 28) * 60)) * 100);
        m.distReelKm = arrondi(m.distOptKm! * (1 + Math.max(0, m.detourPct) / 100), 1);
      } else if (etape === "livre") {
        m.statut = "livre"; m.tLivre = iso(now);
        if (!m.tArrive) { m.tArrive = iso(now - 6 * MIN); m.livraison = pointClient(e); m.distClientM = 12; }
        const photos: string[] = Array.isArray(p.photos) ? p.photos : [];
        m.nbPhotos = Math.max(1, photos.length);
        photos.forEach((d, i) => fichiersMemoire.set(`LIV-${e.id}-${i + 1}`, d));
        (Array.isArray(p.photosBl) ? p.photosBl : []).forEach((d: string) => fichiersMemoire.set(`BLS-${e.id}`, d));
        m.signee = !!p.signature;
        if (p.signature) fichiersMemoire.set(`SIG-${e.id}`, p.signature);
        m.signataire = String(p.signataire || "").trim();
        m.commentaire = String(p.commentaire || "");
        m.arretMin = Math.max(1, Math.round((now - Date.parse(m.tArrive)) / MIN));
        m.blFileId = `BL-${e.id}`;
        m.horsZone = false;
        e.etat = "livre";
        if (p.reserve) {
          const lib = (LIBELLES_RESERVE as Record<string, string>)[p.reserve.type] ?? "Réserve";
          m.reserves = p.reserve.description ? `${lib} — ${p.reserve.description}` : lib;
          (Array.isArray(p.photosReserve) ? p.photosReserve : []).forEach((d: string, i: number) => fichiersMemoire.set(`RES-${e.id}-${i + 1}`, d));
          s.ncs.unshift({
            id: prochainId("NC"), type: "CONSTAT", typeLabel: "Réserve à la livraison", expId: e.id, numCmd: e.numCmdNav, client: e.nomClient, numExpedition: e.numExpedition,
            site: siteDeZone(e.zone), zone: e.zone, responsableEmail: e.responsableEmail ?? "", creeLe: iso(now), detail: `Réserve du client à la livraison : ${m.reserves}.`,
            statut: "ouverte", origine: "chauffeur", explication: "", expliquePar: "", expliqueLe: null, motifs: "", imputation: "", imputationLabel: "", imputeA: "", imputeANom: "",
            controleurEmail: "", decision: "", decisionLe: null, controleurCommentaire: "", action: "", actionEcheance: null, actionFaiteLe: null, clotureLe: null,
            limiteJustif: iso(now + 24 * 3600000), enRetardJustif: false, enRetardAction: false, historique: [{ at: iso(now), par: ch.nom, texte: "Réserve déclarée par le client." }],
          });
          s.alertes.unshift({ at: iso(now), type: "RESERVE", chauffeur: ch.nom, expId: e.id, titre: `Réserve client — ${e.nomClient}`, texte: `Réserve déclarée à la livraison : ${m.reserves}.` });
        }
      } else if (etape === "echec") {
        m.statut = "echec"; m.tEchec = iso(now); m.echecMotif = String(p.motif || "Livraison impossible");
        if (!m.tArrive) { m.tArrive = iso(now - 4 * MIN); m.livraison = pointClient(e); m.distClientM = 15; }
        m.nbPhotos = Math.max(1, Array.isArray(p.photos) ? p.photos.length : 1);
        e.etat = "non_livre"; e.raisonNonLivre = m.echecMotif;
        (Array.isArray(p.photos) ? p.photos : []).forEach((d: string, i: number) => fichiersMemoire.set(`ECH-${e.id}-${i + 1}`, d));
      }
    }
    resultats.push({ expId: id, dist: e.mission?.distClientM ?? null, horsZone: false });
  }
  sauver();
  return { ok: true, resultats };
}

// ─── Routeur ───────────────────────────────────────────────────────────────────────

function motifsFlotteListe() { return etat().motifsFlotte; }

function vuesSimpleDemo(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem("dmc-demo-vues-simple") || "null");
    if (Array.isArray(v) && v.length) return v;
  } catch { /* valeur par défaut */ }
  return VUES_FLOTTE_SIMPLE_DEFAUT;
}

async function traiter(action: string, p: any): Promise<any> {
  const s = etat();
  const now = Date.now();
  const u = utilisateurParEmail(p.acteurEmail);
  switch (action) {
    // ── Connexion ───────────────────────────────────────────────────────────
    case "googleLogin":
    case "pinLogin":
      throw new Error("La démo se lance depuis le bouton « Mode démo » de la page de connexion.");

    // ── Commandes et expéditions ────────────────────────────────────────────
    case "getExpeditions": {
      let l = s.exps.filter((e) => visiblePour(p.acteurEmail, e));
      if (p.cmdId) l = l.filter((e) => e.cmdId === p.cmdId);
      if (p.zone) l = l.filter((e) => e.zone === p.zone);
      if (p.statut) l = l.filter((e) => e.statut === p.statut);
      return l.slice().sort((a, b) => String(b.t0).localeCompare(String(a.t0)));
    }
    case "getExpedition": return expParId(p.id);
    case "getCommandes": return [];
    case "verifierCommandes": {
      const nums = Array.isArray(p.numCmds) ? p.numCmds : [];
      const zones: string[] = Array.isArray(p.zones) ? p.zones : [];
      return { ok: true, nums, doublons: [], invalides: [], conflits: conflitsCmd(s, nums, zones) };
    }
    case "createCommande": {
      const liste = String(p.numCmdNav || "").split(/[/,;\n]/).map((x) => x.trim().toUpperCase().replace(/\s+/g, "")).filter(Boolean);
      const conflitsDemo = conflitsCmd(s, liste, (p.expeditions ?? []).map((x: any) => x.magasinLabel || x.zone));
      if (conflitsDemo.length) throw new Error(`Commande déjà programmée : ${conflitsDemo[0].numCmd} est déjà prévue pour ${conflitsDemo[0].zone}. Une même commande ne peut pas être livrée deux fois dans le même magasin.`);
      const cmdId = prochainId("CMD");
      const cli = CLIENTS.find((c) => c.nom.toLowerCase() === String(p.nomClient || "").toLowerCase());
      const interne = p.modeLivraison === "interne";
      const LIBELLES_ATTENTE: Record<string, string> = { transfert: "En attente de transfert", procuration: "En attente de procurage", feu_vert: "En attente du feu vert du client" };
      const attente = interne && p.attenteMotif && LIBELLES_ATTENTE[p.attenteMotif] ? String(p.attenteMotif) : "";
      if (p.attenteMotif && !attente) throw new Error("Motif d'attente inconnu.");
      const urgentFinal = !!p.urgent && !attente;
      const contactTel = interne ? String(p.contactTel ?? "").trim() : "";
      if (interne && contactTel && contactTel.replace(/\D/g, "").length < 8) throw new Error("Le numéro de téléphone du contact est incomplet (8 chiffres au moins), ou laissez-le vide.");
      const commentaireLivraison = interne ? String(p.commentaireLivraison ?? "").trim().slice(0, 300) : "";
      const contactNom = interne ? String(p.contactNom ?? "").trim() : "";
      const prevue = interne && !attente ? (urgentFinal ? aujourdhui() : calculerDatePrevueLocale(new Date())) : null;
      const out: any[] = [];
      (p.expeditions ?? []).forEach((x: any, i: number) => {
        const id = prochainId("EXP");
        const zone = x.magasinLabel || x.zone;
        const resp = s.utilisateurs.find((r) => r.role === "responsable" && categorieZone(r.zone) === categorieZone(zone) && r.site === siteDeZone(zone));
        const e: ExpD = {
          id, cmdId, numCmdNav: p.numCmdNav, nomClient: p.nomClient || "Client comptoir", commercialEmail: p.commercialEmail, numExpedition: `${p.numCmdNav}-${i + 1}`,
          zone, magasinLabel: zone, statut: "en_attente", expParentId: null, t0: iso(now), tEntreeSite: null, tArriveeGuichet: null, t1: null, t2: null, tChargementFini: null, tSortieSite: null,
          responsableEmail: resp?.email ?? x.magasinEmail ?? null, chefPosteEmail: null, nomActeurCommercial: p.commercialNom || u?.nom || "", nomActeurGarde: "", nomActeurResponsable: "",
          plaque: null, chauffeur: null, numeroChauffeur: null, numeroBL: null, photoChargement: null, motifRetard: null, commentaireRetard: null, validationControleur: null,
          controleurEmail: null, commentaireControleur: null, dureePreparation: null, dureeService: null, dureeAttente: null, modeLivraison: interne ? "interne" : "externe",
          urgent: urgentFinal, dateLivraisonPrevue: prevue, chauffeurFlotteId: null, confirmeNav: false,
          attenteMotif: attente as ExpD["attenteMotif"], attenteLibelle: attente ? LIBELLES_ATTENTE[attente] : "", contactNom, contactTel, commentaireLivraison, nbPhotosChargement: 0, dossierPhotosUrl: null,
          clientRefId: cli?.id ?? "", commercialNom: p.commercialNom || u?.nom || "", commentaireSuivi: "", etat: "en_attente", raisonNonLivre: "", problemeLivraison: "",
          prepareVeille: "", typeMouvement: "livraison", attributionValidee: false, dateReelleSaisie: null, motifFlotte: "", plaqueFlotte: "", mission: null,
          codeRetrait: String(Math.floor(1000 + Math.random() * 9000)),
        };
        s.exps.unshift(e);
        out.push({ id, numExpedition: e.numExpedition, zone, magasinLabel: zone, magasinEmail: x.magasinEmail ?? "", magasinNom: x.magasinNom ?? resp?.nom ?? "", modeLivraison: e.modeLivraison, dateLivraisonPrevue: prevue, urgent: urgentFinal, attenteMotif: e.attenteMotif, attenteLibelle: e.attenteLibelle, contactNom, contactTel, commentaireLivraison });
      });
      sauver();
      return { ok: true, cmdId, expeditions: out };
    }
    case "addExpedition": return { ok: true, expId: prochainId("EXP"), zone: p.zone };

    // ── Jalons du poste de garde / showroom / responsable ───────────────────
    case "jalon_entree_site":
    case "jalon_entree_showroom": {
      const e = expParId(p.expId);
      e.statut = "entree_site"; e.tEntreeSite = iso(now);
      e.dureeAttente = Math.round((now - Date.parse(e.t0!)) / MIN);
      e.plaque = p.plaque ?? e.plaque; e.chauffeur = p.chauffeur ?? e.chauffeur; e.numeroChauffeur = p.numeroChauffeur ?? e.numeroChauffeur;
      if (p.modeArrivee) e.showroomMode = p.modeArrivee;
      e.chefPosteEmail = u?.email ?? e.chefPosteEmail; e.nomActeurGarde = p.acteurNom ?? u?.nom ?? "";
      sauver();
      return { ok: true, tEntreeSite: e.tEntreeSite };
    }
    case "jalon_saisie_code": {
      const e = expParId(p.expId);
      e.statut = "en_chargement"; e.tChargementFini = iso(now); e.numeroBL = `BL-${Math.floor(10000 + Math.random() * 89999)}`;
      e.nomActeurResponsable = p.acteurNom ?? u?.nom ?? ""; e.responsableEmail = u?.email ?? e.responsableEmail;
      sauver();
      return { ok: true, tSaisieCode: e.tChargementFini, preuve: p.preuve, plaqueConforme: true, reliquat: null };
    }
    case "jalon_sortie_site":
    case "jalon_sortie_showroom": {
      const e = expParId(p.expId);
      const debut = Date.parse(e.tEntreeSite ?? e.t0!);
      const dureeMin = Math.max(1, Math.round((now - debut) / MIN));
      if (Array.isArray(p.commandesChargees) && p.commandesChargees.length > 0) e.numCmdNav = p.commandesChargees.join(" / ");
      e.tSortieSite = iso(now); e.dureeService = dureeMin;
      e.dureePreparation = e.tChargementFini ? Math.round((now - Date.parse(e.tChargementFini)) / MIN) : null;
      const enRetard = dureeMin > 30;
      e.statut = enRetard ? "retard_a_justifier" : "sortie";
      if (e.modeLivraison === "externe") e.etat = "livre";
      e.chefPosteEmail = u?.email ?? e.chefPosteEmail; e.nomActeurGarde = p.acteurNom ?? u?.nom ?? e.nomActeurGarde;
      if (enRetard) ouvrirNcRetard(e);
      sauver();
      return { ok: true, tSortieSite: e.tSortieSite, dureeMin, enRetard, nbPhotos: (p.photosVehiculeUrls ?? []).length };
    }
    case "jalon_arrivee_guichet": case "jalon_t1": case "jalon_t2": case "jalon_chargement_fini": return { ok: true };

    // ── Retards et non-conformités ──────────────────────────────────────────
    case "getRetardsAJustifier": return s.exps.filter((e) => e.statut === "retard_a_justifier");
    case "getRetardsAValider": return [];
    case "justifierRetard": case "validerJustif": case "contredireJustif": return { ok: true };
    case "getNonConformites": {
      const liste = s.ncs.filter((n) => !u || u.role === "admin" || visiblePour(u.email, { zone: n.zone }));
      return {
        liste: liste.sort((a, b) => b.creeLe.localeCompare(a.creeLe)),
        types: [
          { code: "RETARD", label: "Retard de livraison (> 30 min)", actif: true }, { code: "PLAQUE", label: "Plaque différente de l'entrée", actif: true },
          { code: "SORTIE_SANS_PHOTOS", label: "Sortie sans photos de chargement", actif: true }, { code: "CONSTAT", label: "Constat terrain", actif: true },
        ],
        imputations: IMPUTATIONS,
      };
    }
    case "justifierNonConformite": {
      const n = s.ncs.find((x) => x.id === p.id);
      if (!n) throw new Error("Non-conformité introuvable");
      n.statut = "expliquee"; n.explication = p.explication; n.expliquePar = u?.nom ?? ""; n.expliqueLe = iso(now);
      n.motifs = (p.motifs ?? []).join(", ");
      if (p.imputation) { n.imputation = p.imputation; n.imputationLabel = IMPUTATIONS.find((i) => i.code === p.imputation)?.label ?? ""; }
      n.historique.push({ at: iso(now), par: u?.nom ?? "", texte: p.explication });
      sauver();
      return { ok: true };
    }
    case "preciserNonConformite": {
      const n = s.ncs.find((x) => x.id === p.id);
      if (n) {
        n.historique.push({ at: iso(now), par: u?.nom ?? "", texte: `Précision : ${p.texte}` });
        if (p.imputation) { n.imputation = p.imputation; n.imputationLabel = IMPUTATIONS.find((i) => i.code === p.imputation)?.label ?? ""; }
      }
      sauver();
      return { ok: true };
    }
    case "decisionNonConformite": {
      const n = s.ncs.find((x) => x.id === p.id);
      if (!n) throw new Error("Non-conformité introuvable");
      n.decision = p.decision; n.decisionLe = iso(now); n.controleurEmail = u?.email ?? ""; n.controleurCommentaire = p.commentaire ?? "";
      if (p.imputation) { n.imputation = p.imputation; n.imputationLabel = IMPUTATIONS.find((i) => i.code === p.imputation)?.label ?? ""; }
      if (p.decision === "acceptee") { n.statut = "cloturee"; n.clotureLe = iso(now); }
      else if (p.decision === "confirmee") { n.statut = "action_en_cours"; n.action = p.actionCorrective ?? ""; n.actionEcheance = p.echeance ?? null; }
      else n.statut = "contestee";
      n.historique.push({ at: iso(now), par: u?.nom ?? "", texte: p.decision === "acceptee" ? "Explication acceptée." : p.decision === "confirmee" ? `Non-conformité confirmée. Action demandée : ${p.actionCorrective ?? ""}` : "Explication contestée." });
      sauver();
      return { ok: true };
    }
    case "terminerActionNonConformite": {
      const n = s.ncs.find((x) => x.id === p.id);
      if (n) { n.statut = "cloturee"; n.actionFaiteLe = iso(now); n.clotureLe = iso(now); n.historique.push({ at: iso(now), par: u?.nom ?? "", texte: `Action réalisée : ${p.commentaire}` }); }
      sauver();
      return { ok: true };
    }
    case "creerNonConformite": {
      const id = prochainId("NC");
      s.ncs.unshift({
        id, type: "CONSTAT", typeLabel: "Constat terrain", expId: null, numCmd: p.numCmd ?? "", client: p.client ?? "", numExpedition: "", site: p.site, zone: p.zone ?? "",
        responsableEmail: "", creeLe: iso(now), detail: p.detail, statut: "ouverte", origine: "manuel", explication: "", expliquePar: "", expliqueLe: null, motifs: "", imputation: "",
        imputationLabel: "", imputeA: "", imputeANom: "", controleurEmail: "", decision: "", decisionLe: null, controleurCommentaire: "", action: "", actionEcheance: null,
        actionFaiteLe: null, clotureLe: null, limiteJustif: iso(now + 24 * 3600000), enRetardJustif: false, enRetardAction: false, historique: [{ at: iso(now), par: u?.nom ?? "", texte: "Constat ouvert." }],
      });
      sauver();
      return { ok: true, id };
    }
    case "getFriseExpedition": return frise(expParId(p.expId));
    case "getFrisesLivraisons": {
      const depuis = p.depuis ?? jourDe(now - 14 * J);
      const liste = s.exps.filter((e) => e.modeLivraison === "externe" && e.tSortieSite && dansPeriode(e.t0, depuis)).sort((a, b) => b.t0!.localeCompare(a.t0!)).slice(0, 80).map(frise);
      return { liste, imputations: IMPUTATIONS };
    }
    case "getLivraisonsBloquees": return {
      livraisons: [], delaiMaxMin: 30,
      agents: s.utilisateurs.filter((x) => x.role === "chef_poste" || x.role === "agent_showroom").map((x) => ({ email: x.email, nom: x.nom, role: x.role, site: x.site })),
    };
    case "regulariserSorties": return { ok: true, traitees: [], ignorees: [] };
    case "annulerEtapeExpedition": case "transfererEntree": return { ok: true };
    case "corrigerEntree": return { ok: true, modifications: ["Plaque", "Chauffeur"].filter((_, i) => i === 0 ? !!p.plaque : !!p.chauffeur) };

    // ── Photos et médias ────────────────────────────────────────────────────
    case "getMedias": {
      const e = s.exps.find((x) => x.id === p.expId);
      if (!e || !e.tEntreeSite) return [];
      const base = { expId: e.id, acteurEmail: e.chefPosteEmail ?? "", timestamp: e.tEntreeSite };
      const l = [
        { id: `M-${e.id}-plaque`, ...base, type: "plaque", dataUrl: imagePhoto(`Plaque ${e.plaque || ""}`, "#334155", "Photo fictive — démonstration") },
        { id: `M-${e.id}-permis`, ...base, type: "permis", dataUrl: imagePhoto("Permis de conduire", "#475569", "Photo fictive — démonstration") },
      ];
      return p.type ? l.filter((m) => m.type === p.type) : l;
    }
    case "addMedia": return { ok: true, id: prochainId("M") };
    case "addPhotoChargement": {
      const e = expParId(p.expId);
      const l = (s.photos[e.id] ??= []);
      const id = `PH-${e.id}-${l.length + 1}`;
      fichiersMemoire.set(id, p.dataUrl);
      l.push({ id, type: "chargement", fileUrl: imagePhoto("Chargement du véhicule", "#1a3a5c"), nom: `photo-${l.length + 1}.jpg`, acteurNom: p.acteurNom ?? "", timestamp: iso(now) });
      e.nbPhotosChargement = l.length; e.dossierPhotosUrl = "https://drive.google.com/demo";
      sauver();
      return { ok: true, id, fileUrl: fichiersMemoire.get(id) ?? "", folderUrl: "https://drive.google.com/demo", count: l.length };
    }
    case "getPhotosChargement": {
      const e = expParId(p.expId);
      const l = (s.photos[e.id] ?? []).map((x) => ({ ...x, fileUrl: fichiersMemoire.get(x.id) ?? x.fileUrl }));
      const n = e.nbPhotosChargement ?? 0;
      while (l.length < n) l.push({ id: `PH-${e.id}-${l.length + 1}`, type: "chargement", fileUrl: imagePhoto(`Chargement ${l.length + 1}`, "#1a3a5c"), nom: `photo-${l.length + 1}.jpg`, acteurNom: e.nomActeurResponsable, timestamp: e.tChargementFini ?? iso(now) });
      return { expId: e.id, folderUrl: n ? "https://drive.google.com/demo" : null, min: 1, max: 15, photos: l };
    }
    case "deletePhotoChargement": {
      for (const e of s.exps) { const l = s.photos[e.id]; const i = l?.findIndex((x) => x.id === p.photoId) ?? -1; if (l && i >= 0) { l.splice(i, 1); e.nbPhotosChargement = Math.max(0, (e.nbPhotosChargement ?? 1) - 1); sauver(); return { ok: true, count: l.length }; } }
      return { ok: true, count: 0 };
    }
    case "terminerPhotosChargement": { const e = expParId(p.expId); return { ok: true, count: e.nbPhotosChargement ?? 0, folderUrl: "https://drive.google.com/demo" }; }

    // ── Référentiels ────────────────────────────────────────────────────────
    case "getUtilisateurs": return s.utilisateurs.filter((x) => x.actif !== false && (!p.role || x.role === p.role) && (!p.site || x.site === p.site) && (!p.zone || x.zone === p.zone));
    case "getAllUtilisateurs": return s.utilisateurs;
    case "getMonAccesFlotte": {
      const niveau = u?.niveauFlotte === "simple" ? "simple" : "complet";
      return { niveau, vues: niveau === "simple" ? vuesSimpleDemo() : null, superviseurFlotte: !!u?.superviseurFlotte };
    }
    case "getVuesFlotteSimple": return { ok: true, vues: vuesSimpleDemo(), defaut: VUES_FLOTTE_SIMPLE_DEFAUT, fixes: ["/flotte/attribuer", "/flotte/planning"], catalogue: FLOTTE_SOUS_MENU.map((c) => c.to).filter((t) => t !== "/flotte/securite") };
    case "setVuesFlotteSimple": {
      const l = Array.from(new Set<string>(["/flotte/attribuer", "/flotte/planning", ...(Array.isArray(p.vues) ? p.vues.map(String) : [])]));
      try { localStorage.setItem("dmc-demo-vues-simple", JSON.stringify(l)); } catch { /* démo : sans stockage on garde la valeur par défaut */ }
      return { ok: true, vues: l };
    }
    case "addUser": s.utilisateurs.push({ id: prochainId("U"), email: p.email, nom: p.nom, role: p.role, site: p.site ?? "", zone: p.zone ?? "", actif: true, pin: p.pin, superviseurFlotte: !!p.superviseurFlotte, ...(p.role === "chef_flotte" ? { niveauFlotte: p.niveauFlotte === "simple" ? "simple" : "complet" } : {}) }); sauver(); return { ok: true };
    case "updateUser": { const x = s.utilisateurs.find((y) => y.id === p.id); if (x) Object.assign(x, Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "id" && v !== undefined))); sauver(); return { ok: true }; }
    case "deleteUser": { const x = s.utilisateurs.find((y) => y.id === p.id); if (x) x.actif = false; sauver(); return { ok: true }; }
    case "hardDeleteUser": s.utilisateurs = s.utilisateurs.filter((y) => y.id !== p.id); sauver(); return { ok: true };
    case "getMotifsRetard": return s.motifs;
    case "addMotifRetard": s.motifs.push({ id: prochainId("MR"), libelle: p.libelle, categorie: p.categorie ?? "organisation" }); sauver(); return { ok: true };
    case "updateMotifRetard": { const x = s.motifs.find((y) => y.id === p.id); if (x && p.libelle) x.libelle = p.libelle; sauver(); return { ok: true }; }
    case "deleteMotifRetard": s.motifs = s.motifs.filter((y) => y.id !== p.id); sauver(); return { ok: true };
    case "getKpi": return kpiGlobal(p);

    // ── Flotte : référentiels ───────────────────────────────────────────────
    case "getChauffeursFlotte": return s.chauffeurs.filter((c) => !(p.actifsOnly === true || p.actifsOnly === "true") || c.actif);
    case "addChauffeurFlotte": s.chauffeurs.push({ id: prochainId("CH"), nom: p.nom, plaque: p.plaque, site: p.site ?? "", telephone: p.telephone ?? "", actif: true, email: p.email, codeGps: `DMC${String(s.chauffeurs.length + 1).padStart(3, "0")}` }); sauver(); return { ok: true };
    case "updateChauffeurFlotte": { const x = s.chauffeurs.find((y) => y.id === p.id); if (x) Object.assign(x, Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "id" && v !== undefined))); sauver(); return { ok: true }; }
    case "deleteChauffeurFlotte": s.chauffeurs = s.chauffeurs.filter((y) => y.id !== p.id); sauver(); return { ok: true };
    case "getClientsInterne": return s.clients.filter((c) => !(p.actifsOnly === true || p.actifsOnly === "true") || c.actif);
    case "addClientInterne": s.clients.push({ id: prochainId("CLI"), codeClient: p.codeClient ?? "", nomClient: p.nomClient ?? "", codeCommercial: p.codeCommercial ?? "", autorise: p.autorise ?? true, autoriseException: !!p.autoriseException, lieuLivraison: p.lieuLivraison ?? "", contact: p.contact ?? "", telephone: p.telephone ?? "", email: p.email ?? "", demandeDecharg: !!p.demandeDecharg, demandeLivraison: true, commentaire: p.commentaire ?? "", actif: true }); sauver(); return { ok: true };
    case "updateClientInterne": { const x = s.clients.find((y) => y.id === p.id); if (x) Object.assign(x, Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "id" && v !== undefined))); sauver(); return { ok: true }; }
    case "deleteClientInterne": s.clients = s.clients.filter((y) => y.id !== p.id); sauver(); return { ok: true };
    case "verifierClientAutorise": {
      const c = s.clients.find((x) => x.nomClient.toLowerCase() === String(p.nomClient || "").toLowerCase());
      if (!c) return { autorise: false, exception: false, raison: "Client absent de la liste des livraisons internes autorisées." };
      return { autorise: c.autorise || c.autoriseException, exception: c.autoriseException, raison: c.autoriseException ? "Autorisé à titre d'exception." : c.autorise ? "" : "Client non autorisé." };
    }
    case "getMotifsFlotte": return motifsFlotteListe();
    case "addMotifFlotte": s.motifsFlotte.push({ id: prochainId("MF"), libelle: p.libelle, categorie: p.categorie ?? "transport" }); sauver(); return { ok: true };
    case "updateMotifFlotte": { const x = s.motifsFlotte.find((y) => y.id === p.id); if (x) Object.assign(x, Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== "id" && v !== undefined))); sauver(); return { ok: true }; }
    case "deleteMotifFlotte": s.motifsFlotte = s.motifsFlotte.filter((y) => y.id !== p.id); sauver(); return { ok: true };

    // ── Flotte : livraisons ─────────────────────────────────────────────────
    case "getLivraisonsFlotte": {
      const toutes = p.enAttente === true || p.enAttente === "true";
      let l = internes();
      if (toutes) l = l.filter((e) => e.etat === "en_attente" || e.etat === "recupere" || !e.tSortieSite);
      else if (p.dateDebut && p.dateFin) l = l.filter((e) => dansPeriode(e.t0, p.dateDebut, p.dateFin));
      if (p.site) l = l.filter((e) => siteDeZone(e.zone) === p.site);
      if (p.magasin) l = l.filter((e) => categorieZone(e.zone) === categorieZone(p.magasin));
      if (p.chauffeurId) l = l.filter((e) => e.chauffeurFlotteId === p.chauffeurId);
      if (p.statut) l = l.filter((e) => e.statut === p.statut);
      let r = l.map(enLivraison);
      if (p.etat) r = r.filter((x) => x.etat === p.etat);
      if (p.conformite === "ok") r = r.filter((x) => x.conformite === "ok" && !x.loi10h);
      if (p.conformite === "non_conforme") r = r.filter((x) => x.conformite === "retard" || x.loi10h);
      return r;
    }
    case "updateSuiviLivraison": {
      const e = expParId(p.expId);
      if (p.motifRetard !== undefined) { e.motifFlotte = p.motifRetard; e.motifRetard = p.motifRetard || null; }
      if (p.commentaire !== undefined) e.commentaireSuivi = p.commentaire;
      if (p.etat !== undefined) e.etat = p.etat;
      if (p.raisonNonLivre !== undefined) e.raisonNonLivre = p.raisonNonLivre;
      if (p.problemeLivraison !== undefined) e.problemeLivraison = p.problemeLivraison;
      if (p.dateReelle !== undefined) e.dateReelleSaisie = p.dateReelle || null;
      if (p.prepareVeille !== undefined) e.prepareVeille = p.prepareVeille;
      if (p.typeMouvement !== undefined) e.typeMouvement = p.typeMouvement;
      sauver();
      return { ok: true };
    }
    case "assignChauffeurLivraison": {
      const e = expParId(p.expId);
      if (e.attenteMotif && p.chauffeurId) throw new Error("Cette livraison est en attente de programmation : programme-la d'abord (donne-lui une date).");
      if (p.chauffeurId !== undefined) {
        const ch = s.chauffeurs.find((c) => c.id === p.chauffeurId);
        e.chauffeurFlotteId = ch?.id ?? null; e.chauffeur = ch?.nom ?? null; e.plaqueFlotte = ch?.plaque ?? ""; e.plaque = ch?.plaque ?? e.plaque;
        if (!ch) e.attributionValidee = false;
      }
      if (p.plaque) e.plaqueFlotte = p.plaque;
      if (p.valider !== undefined) e.attributionValidee = !!p.valider;
      sauver();
      const ch = s.chauffeurs.find((c) => c.id === e.chauffeurFlotteId);
      return { ok: true, chauffeurNom: ch?.nom ?? e.chauffeur ?? "", plaque: e.plaqueFlotte };
    }
    case "replanifierLivraison": {
      const e = expParId(p.expId);
      if (e.dateLivraisonPrevue === p.date && !e.attenteMotif) return { ok: true, inchange: true };
      e.dateLivraisonPrevue = p.date; e.attributionValidee = false; e.attenteMotif = ""; e.attenteLibelle = "";
      sauver();
      return { ok: true };
    }
    // ── Filiales (démonstration : une seule filiale, les modifications ne sont pas conservées) ──
    case "getFilialesPubliques": return [{ id: "dmc", nom: "DMC Sénégal" }];
    case "getSitesFiliale": return { ok: true, sites: ["Dakar", "Diamniadio"] };
    case "getConfigFiliale":
      return { ok: true, id: "dmc", nom: "DMC Sénégal", principale: true, sites: ["Dakar", "Diamniadio"], magasins: MAGASINS_DMC,
        types: [{ zone: "Parc Acier", court: "Parc" }, { zone: "Showroom", court: "Showroom" }, { zone: "Dépôt Quincaillerie", court: "Dépôt" }, { zone: "SAV", court: "Atelier SAV" }],
        adminGroupe: true };
    case "getFilialesAdmin": return [{ id: "dmc", nom: "DMC Sénégal", principale: true, actif: true, emailAdmin: "", webhookDefini: false, ssId: "", ssUrl: "" }];
    case "setMagasinsFiliale": case "creerFiliale": case "modifierFiliale": case "basculerFiliale":
      throw new Error("Non disponible en mode démonstration : les filiales se gèrent sur la vraie plateforme.");
    case "programmerLivraison": {
      const e = expParId(p.expId);
      if (!e.attenteMotif) throw new Error("Cette livraison est déjà programmée.");
      const date = p.date ? String(p.date) : p.urgent ? aujourdhui() : calculerDatePrevueLocale(new Date());
      e.dateLivraisonPrevue = date; e.urgent = !!p.urgent || date === aujourdhui() && !!p.urgent; e.attenteMotif = ""; e.attenteLibelle = ""; e.attributionValidee = false;
      sauver();
      return { ok: true, date, urgent: !!e.urgent };
    }
    case "getKpiFlotte": return kpiFlotte(p);
    case "importNavConfirmation": {
      const lignes: any[] = p.lignes ?? [];
      const details: any[] = [], nonTrouves: any[] = [];
      let deja = 0;
      lignes.forEach((l) => {
        const e = s.exps.find((x) => x.numCmdNav.toLowerCase() === String(l.numCmdNav).toLowerCase());
        if (!e) { nonTrouves.push({ ligne: l, raison: "Commande introuvable" }); return; }
        if (e.confirmeNav) { deja++; return; }
        e.confirmeNav = true; details.push({ expId: e.id, numCmdNav: e.numCmdNav, zone: e.zone });
      });
      sauver();
      return { ok: true, totalLignes: lignes.length, matchs: details.length, dejaConfirmes: deja, nonTrouves: nonTrouves.length, nonTrouvesDetails: nonTrouves, details };
    }
    case "seedFlotteDemo": return { ok: true, created: 0, message: "Données de démonstration déjà en place." };
    case "clearFlotteDemo": return { ok: true, commandesSupprimees: 0, expeditionsSupprimees: 0 };
    case "calculerDatePrevue": return { dateLivraisonPrevue: calculerDatePrevueLocale(p.timestamp ? new Date(p.timestamp) : new Date()) };
    case "testWebhook": return { ok: true };

    // ── Module chauffeur ────────────────────────────────────────────────────
    case "getMissionsChauffeur": {
      const ch = chauffeurParEmail(p.acteurEmail);
      if (!ch) throw new Error("Aucun chauffeur ne correspond à ce compte.");
      const j = s.journees[ch.id];
      const pos = positionLive(ch.id);
      const missions = missionsDe(ch.id).filter((e) => e.dateLivraisonPrevue === aujourdhui()).map((e) => {
        const cli = clientDe(e);
        const pt = s.pointsClients[e.clientRefId];
        const m = e.mission;
        return {
          expId: e.id, numCmd: e.numCmdNav, client: e.nomClient, adresse: cli?.lieu ?? "", contact: e.contactNom || (cli?.contact ?? ""), telephone: e.contactTel || (cli ? telephoneClient(CLIENTS.indexOf(cli)) : ""), contactDonneParCommercial: !!e.contactTel,
          commentaireClient: s.clients.find((c) => c.id === e.clientRefId)?.commentaire ?? "", commentaireLivraison: e.commentaireLivraison ?? "", demandeDecharge: !!s.clients.find((c) => c.id === e.clientRefId)?.demandeDecharg,
          datePrevue: e.dateLivraisonPrevue ?? "", urgent: !!e.urgent, typeMouvement: e.typeMouvement, commentaire: e.commentaireSuivi, etat: e.etat,
          statut: (m?.statut ?? "a_recuperer") as StatutMission, point: pt ?? null, pointConnu: !!pt, tRecupere: m?.tRecupere ?? null, tArrive: m?.tArrive ?? null,
          tLivre: m?.tLivre ?? null, tEchec: m?.tEchec ?? null, echecMotif: m?.echecMotif ?? "",
        };
      }).sort((a, b) => (s.rangs[a.expId] ?? 99) - (s.rangs[b.expId] ?? 99) || Number(b.urgent) - Number(a.urgent) || a.client.localeCompare(b.client))
        .map((m) => ({ ...m, rang: s.rangs[m.expId] ?? null }));
      const rep: MissionsChauffeurReponse = {
        chauffeur: { id: ch.id, nom: ch.nom, plaque: ch.plaque, codeGps: ch.codeGps ?? "" },
        journee: j?.debut ? { debut: j.debut, fin: j.fin, actif: !j.fin, kmReel: j.kmReel } : null,
        gps: pos ? { dernierPointAt: pos.at, ageMin: pos.ageMin, precisionM: pos.precisionM, batterie: pos.batterie } : null,
        missions, retours: retoursVue(s).retours.filter((r) => r.chauffeurId === ch.id && r.statut === "planifie" && (r.datePrevue ?? "") <= aujourdhui()),
        params: { rayonDefautM: 150, photosMin: 1, photosMax: 8, silenceMin: 10, blObligatoire: true },
      };
      return rep;
    }
    case "chauffeurJournee": {
      const ch = chauffeurParEmail(p.acteurEmail);
      if (!ch) throw new Error("Chauffeur inconnu");
      if (p.sens === "start") {
        s.journees[ch.id] = { debut: iso(now), fin: null, kmReel: null };
        const site = siteDeChauffeur(ch.id);
        s.gps[ch.id] = { lat: site.lat, lon: site.lon, at: iso(now), batterie: 88, coupe: false };
      } else {
        const j = s.journees[ch.id] ?? { debut: iso(now), fin: null, kmReel: null };
        j.fin = iso(now); j.kmReel = Math.round(trajetDuJour(ch.id, aujourdhui()).kmReel); s.journees[ch.id] = j;
      }
      sauver();
      const j = s.journees[ch.id];
      return { ok: true, journee: { debut: j.debut, fin: j.fin, actif: !j.fin, kmReel: j.kmReel } };
    }
    case "chauffeurJalon": return actionJalon(p.acteurEmail, p);
    case "chauffeurControleVehicule": {
      const ch = chauffeurParEmail(p.acteurEmail);
      if (!ch) throw new Error("Chauffeur inconnu");
      const id = prochainId("CTRL");
      const cpt: string[] = p.photosCompteur ?? [], etatPh: string[] = p.photos ?? [];
      if (!cpt.length) throw new Error("Photographiez le tableau de bord (compteur kilométrique)");
      if (etatPh.length < 2) throw new Error("Prenez au moins 2 photos du camion (avant, arrière, côtés)");
      if (!p.proprete) throw new Error("Indiquez la propreté du camion");
      const POINTS = ["pneus", "feux", "freins", "niveaux", "retros", "securite"];
      let koCl: string[] = [];
      if (p.type === "depart") {
        if (!p.checklist) throw new Error("Remplissez la check-list de sécurité avant le départ");
        if (POINTS.some((k) => typeof p.checklist[k] !== "boolean")) throw new Error("Répondez à tous les points de la check-list");
        koCl = POINTS.filter((k) => !p.checklist[k]);
        if (koCl.length && String(p.remarque || "").trim().length < 5) throw new Error("Précisez dans la remarque ce qui ne va pas");
      }
      cpt.forEach((d, i) => fichiersMemoire.set(`CPT-${id}-${i}`, d));
      etatPh.forEach((d, i) => fichiersMemoire.set(`ETAT-${id}-${i}`, d));
      s.controles.push({ id, chauffeur: ch.nom, plaque: ch.plaque, date: aujourdhui(), type: p.type, at: iso(now), km: Number(p.km), carburant: p.carburant, etat: p.etat, remarque: p.remarque ?? "",
        fichiers: etatPh.map((_, i) => `ETAT-${id}-${i}`), fichiersCompteur: cpt.map((_, i) => `CPT-${id}-${i}`), proprete: p.proprete, checklist: p.type === "depart" ? (p.checklist ?? null) : null, lat: p.position?.lat ?? null, lon: p.position?.lon ?? null });
      s.vehicules[ch.plaque].compteurKm = Math.max(s.vehicules[ch.plaque].compteurKm, Number(p.km));
      if (p.etat !== "ok") s.alertes.unshift({ at: iso(now), type: "VEHICULE", chauffeur: ch.nom, expId: "", titre: `Anomalie véhicule — ${ch.plaque}`, texte: p.remarque || "Anomalie signalée au contrôle." });
      if (koCl.length) s.alertes.unshift({ at: iso(now), type: "CHECKLIST", chauffeur: ch.nom, expId: "", titre: `Check-list de départ : points à vérifier — ${ch.plaque}`, texte: `${ch.nom} signale : ${koCl.join(", ")} — ${p.remarque}` });
      if (p.proprete === "sale") s.alertes.unshift({ at: iso(now), type: "PROPRETE", chauffeur: ch.nom, expId: "", titre: `Camion sale — ${ch.plaque}`, texte: `${ch.nom} a déclaré le camion sale lors du contrôle.` });
      sauver();
      return { ok: true, id };
    }
    case "chauffeurChargement": {
      const ch = chauffeurParEmail(p.acteurEmail);
      if (!ch) throw new Error("Chauffeur inconnu");
      const t = Number(String(p.tonnage).replace(",", "."));
      if (!isFinite(t) || t <= 0 || t > 100) throw new Error("Indiquez le tonnage chargé, en tonnes (ex. 8,5)");
      return ajouterChargement({ type: "interne", chauffeur: ch.nom, plaque: ch.plaque, transporteur: "DMC", capaciteT: s.vehicules[ch.plaque].capaciteT, tonnageT: arrondi(t, 2),
        nbLivraisons: missionsDe(ch.id).filter((e) => e.dateLivraisonPrevue === aujourdhui()).length, remarque: p.remarque ?? "", ticket: p.photoTicket, par: ch.nom });
    }
    case "flotteChargement": {
      const t = Number(String(p.tonnage).replace(",", "."));
      if (!isFinite(t) || t <= 0 || t > 100) throw new Error("Indiquez le tonnage chargé, en tonnes");
      if (p.type === "sous_traitant") {
        const cap = Number(String(p.capaciteT).replace(",", "."));
        if (!String(p.plaque || "").trim()) throw new Error("Indiquez la plaque du camion");
        if (!String(p.transporteur || "").trim()) throw new Error("Indiquez le transporteur (société sous-traitante)");
        if (!isFinite(cap) || cap <= 0) throw new Error("Indiquez la capacité du camion (charge utile, en tonnes)");
        return ajouterChargement({ type: "sous_traitant", chauffeur: p.chauffeurNom ?? "", plaque: String(p.plaque).toUpperCase(), transporteur: p.transporteur, capaciteT: cap, tonnageT: arrondi(t, 2),
          nbLivraisons: p.nbLivraisons ?? null, remarque: p.remarque ?? "", ticket: p.photoTicket, par: u?.nom ?? "", date: p.date });
      }
      const ch = s.chauffeurs.find((c) => c.id === p.chauffeurId);
      if (!ch) throw new Error("Chauffeur introuvable");
      return ajouterChargement({ type: "interne", chauffeur: ch.nom, plaque: ch.plaque, transporteur: "DMC", capaciteT: s.vehicules[ch.plaque].capaciteT, tonnageT: arrondi(t, 2),
        nbLivraisons: missionsDe(ch.id).filter((e) => e.dateLivraisonPrevue === (p.date || aujourdhui())).length, remarque: p.remarque ?? "", ticket: p.photoTicket, par: u?.nom ?? "", date: p.date });
    }
    case "getChargements": {
      const fin = p.dateFin || aujourdhui(), debut = p.dateDebut || jourDe(Date.parse(fin) - 29 * J);
      const liste = s.chargements.filter((c) => dansPeriode(c.date, debut, fin)).sort((a, b) => b.at.localeCompare(a.at));
      const sug = new Map<string, { plaque: string; transporteur: string; capaciteT: number | null; chauffeur: string }>();
      s.chargements.filter((c) => c.type === "sous_traitant").forEach((c) => sug.set(c.plaque, { plaque: c.plaque, transporteur: c.transporteur, capaciteT: c.capaciteT, chauffeur: c.chauffeur }));
      return { dateDebut: debut, dateFin: fin, chargements: liste, resume: resumeChargements(liste), sousTraitants: [...sug.values()] };
    }
    case "supprimerChargement": { s.chargements = s.chargements.filter((c) => c.id !== p.id); sauver(); return { ok: true }; }
    case "chauffeurAccident": {
      const ch = chauffeurParEmail(p.acteurEmail);
      if (!ch) throw new Error("Chauffeur inconnu");
      if (String(p.description || "").trim().length < 5) throw new Error("Décrivez ce qui s'est passé");
      const photos: string[] = p.photos ?? [];
      if (photos.length < 1) throw new Error("Prenez au moins 1 photo (dégâts, lieu, véhicules concernés)");
      const id = prochainId("ACC");
      photos.forEach((d, i) => fichiersMemoire.set(`${id}-${i + 1}`, d));
      const pos = p.position;
      const encours = missionsDe(ch.id).filter((e) => e.mission && (e.mission.statut === "recupere" || e.mission.statut === "arrive")).map((e) => e.nomClient);
      const a: Accident = {
        id, at: iso(now), date: aujourdhui(), chauffeur: ch.nom, plaque: ch.plaque, gravite: p.gravite, description: String(p.description).trim(), blesses: !!p.blesses || p.gravite === "corporel",
        tiers: !!p.tiers, tiersInfo: p.tiersInfo ?? "", police: !!p.police, roulant: p.roulant !== false, lat: pos?.lat ?? null, lon: pos?.lon ?? null, precisionM: pos?.accuracy ? Math.round(pos.accuracy) : null,
        sourcePosition: pos ? "appareil" : "suivi GPS (dernière position)", adresse: pos ? "Avenue Cheikh Anta Diop, Dakar (adresse fictive de démonstration)" : "", fichiers: photos.map((_, i) => `${id}-${i + 1}`),
        livraisonsEnCours: encours.join(" | "), statut: "ouvert", suite: "",
      };
      s.accidents.unshift(a);
      s.alertes.unshift({ at: iso(now), type: "ACCIDENT", chauffeur: ch.nom, expId: "", titre: `ACCIDENT — ${ch.plaque} (${ch.nom})`, texte: `${a.description}${a.roulant ? "" : " — VÉHICULE IMMOBILISÉ"}` });
      sauver();
      return { ok: true, id };
    }
    case "getAccidents": {
      const fin = p.dateFin || aujourdhui(), debut = p.dateDebut || jourDe(Date.parse(fin) - 89 * J);
      const l = s.accidents.filter((a) => dansPeriode(a.date, debut, fin)).sort((a, b) => b.at.localeCompare(a.at));
      return { dateDebut: debut, dateFin: fin, accidents: l, ouverts: l.filter((a) => a.statut !== "clos").length };
    }
    case "majAccident": {
      const a = s.accidents.find((x) => x.id === p.id);
      if (!a) throw new Error("Accident introuvable");
      if (["ouvert", "en_cours", "clos"].includes(p.statut)) a.statut = p.statut;
      const note = String(p.note || "").trim();
      if (note) a.suite = (a.suite ? a.suite + "\n" : "") + `${hhmm(iso(now))} ${aujourdhui()} — ${u?.nom ?? ""} : ${note}`;
      sauver();
      return { ok: true };
    }
    case "getDocumentsFlotte": return documentsReponse();
    case "majDocumentFlotte": {
      const cible = p.cible as "vehicule" | "chauffeur";
      if (!TYPES_DOC[cible]) throw new Error("Indiquez s'il s'agit d'un véhicule ou d'un chauffeur");
      if (!p.ref) throw new Error(cible === "vehicule" ? "Choisissez le véhicule" : "Choisissez le chauffeur");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.echeance || ""))) throw new Error("Indiquez la date d'échéance du document");
      const nom = cible === "vehicule" ? String(p.ref) : s.chauffeurs.find((c) => c.id === p.ref)?.nom ?? "";
      const st = statutDoc(p.echeance);
      const id = p.id || prochainId("DOC");
      if (p.photo) fichiersMemoire.set(`DOC-${id}`, p.photo);
      const ex = s.documents.find((d) => d.id === id);
      const doc: DocumentFlotte = { id, cible, ref: p.ref, nom, libelleCible: "", type: p.type, typeLabel: TYPES_DOC[cible][p.type] ?? p.type, numero: p.numero ?? "", echeance: p.echeance, ...st,
        fichier: p.photo ? `DOC-${id}` : ex?.fichier ?? "", note: p.note ?? "", par: u?.nom ?? "", maj: iso(now) };
      s.documents = ex ? s.documents.map((d) => (d.id === id ? doc : d)) : [...s.documents, doc];
      sauver();
      return { ok: true, id };
    }
    case "supprimerDocumentFlotte": { s.documents = s.documents.filter((d) => d.id !== p.id); sauver(); return { ok: true }; }
    case "getAnomaliesCarburant": return anomaliesCarburant(p);
    case "getExportMensuel": return exportMensuel(p);
    case "getRapportQuotidien": return rapportQuotidien(p.date);
    case "envoyerRapportQuotidien": return { ok: true, destinataires: p.moiSeulement ? 1 : Math.max(1, s.rapportDest.length || 3) };
    case "getParamsRapport": return { destinataires: s.rapportDest.length ? s.rapportDest : ["mamadou.diallo@demo.dmc", "aminata.kane@demo.dmc", "administrateur@demo.dmc"], personnalise: s.rapportDest.length > 0, heure: 19, journeeNormaleH: 9, ciblePct: 80 };
    case "setParamsRapport": {
      const l = String(p.destinataires || "").split(/[,;\s]+/).filter(Boolean);
      const mauvais = l.find((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
      if (mauvais) throw new Error(`Adresse email invalide : ${mauvais}`);
      s.rapportDest = l; sauver();
      return { ok: true, destinataires: l };
    }
    case "chauffeurPlein": {
      const ch = chauffeurParEmail(p.acteurEmail);
      if (!ch) throw new Error("Chauffeur inconnu");
      s.pleins.push({ chauffeurId: ch.id, plaque: ch.plaque, date: aujourdhui(), at: iso(now), litres: Number(p.litres), montant: Number(p.montant), km: Number(p.km) });
      const nouveau = analysePleins().find((x) => x.plaque === ch.plaque && x.at === iso(now) && x.flags.length);
      if (nouveau) s.alertes.unshift({ at: iso(now), type: "CARBURANT", chauffeur: ch.nom, expId: "", titre: `Carburant à vérifier — ${ch.plaque}`, texte: `${ch.nom} : plein de ${nouveau.litres} L à ${nouveau.km} km. ${nouveau.flags.map((f) => LIBELLES_FLAGS[f]).join(", ")}.` });
      sauver();
      return { ok: true };
    }
    case "getEtatVehiculeChauffeur": {
      const ch = chauffeurParEmail(p.acteurEmail);
      if (!ch) throw new Error("Chauffeur inconnu");
      const ctr = s.controles.filter((c) => c.plaque === ch.plaque && c.date === aujourdhui());
      const chg = s.chargements.filter((c) => c.type === "interne" && c.plaque === ch.plaque && c.date === aujourdhui());
      return { plaque: ch.plaque, dernierKm: s.vehicules[ch.plaque].compteurKm, departFait: ctr.some((c) => c.type === "depart"), retourFait: ctr.some((c) => c.type === "retour"),
        capaciteT: s.vehicules[ch.plaque].capaciteT, chargements: chg.length, tonnageJourT: arrondi(chg.reduce((a, c) => a + c.tonnageT, 0), 2),
        nbLivraisonsJour: missionsDe(ch.id).filter((e) => e.dateLivraisonPrevue === aujourdhui()).length };
    }
    case "getTourneeOptimale": { const ch = chauffeurParEmail(p.acteurEmail); if (!ch) throw new Error("Chauffeur inconnu"); return tournee(ch); }
    case "getLienSuivi": {
      const e = expParId(p.expId);
      const cli = clientDe(e);
      const url = `${window.location.href.split("#")[0]}#/suivi/DEMO-${e.id}`;
      const lien: LienSuivi = {
        url, expireLe: iso(now + 14 * 3600000), telephone: cli ? telephoneClient(CLIENTS.indexOf(cli)) : "", client: e.nomClient,
        message: `Bonjour, votre commande DMC ${e.numCmdNav} est en route. Suivez votre livraison en direct : ${url}`,
      };
      return lien;
    }

    // ── Flotte : suivi, preuves, véhicules ─────────────────────────────────
    case "getFlotteLive": {
      const rep: FlotteLiveReponse = {
        silenceMin: 10, at: iso(now),
        chauffeurs: s.chauffeurs.filter((c) => c.actif).map((c) => {
          const j = s.journees[c.id];
          const pos = positionLive(c.id, now);
          const miss = missionsDe(c.id).filter((e) => e.dateLivraisonPrevue === aujourdhui() && e.mission);
          return {
            id: c.id, nom: c.nom, plaque: c.plaque, site: c.site, codeGps: c.codeGps ?? "", email: c.email ?? "",
            journee: j?.debut ? { debut: j.debut, fin: j.fin, actif: !j.fin, kmReel: j.kmReel } : null,
            position: pos ? { lat: pos.lat, lon: pos.lon, at: pos.at, ageMin: pos.ageMin, precisionM: pos.precisionM, vitesseKmh: pos.vitesseKmh, batterie: pos.batterie } : null,
            silencieux: !!j?.debut && !j.fin && (!pos || pos.ageMin > 10),
            enCours: miss.filter((e) => e.mission!.statut === "recupere" || e.mission!.statut === "arrive").map((e) => ({ expId: e.id, numCmd: e.numCmdNav, client: e.nomClient, statut: e.mission!.statut })),
            jour: { livrees: miss.filter((e) => e.mission!.statut === "livre").length, echecs: miss.filter((e) => e.mission!.statut === "echec").length },
          };
        }),
      };
      return rep;
    }
    case "getTrajetChauffeur": {
      const ch = s.chauffeurs.find((c) => c.id === p.chauffeurId);
      if (!ch) throw new Error("Chauffeur introuvable");
      const t = trajetDuJour(ch.id, p.date, now);
      const j = p.date === aujourdhui() ? s.journees[ch.id] : null;
      const miss = missionsDe(ch.id).filter((e) => e.mission?.tRecupere && jourDe(Date.parse(e.mission.tRecupere)) === p.date).sort((a, b) => a.mission!.tRecupere!.localeCompare(b.mission!.tRecupere!));
      const premier = miss[0]?.mission?.tRecupere, dernier = miss.length ? (miss[miss.length - 1].mission!.tLivre ?? miss[miss.length - 1].mission!.tEchec) : null;
      const rep: TrajetChauffeurReponse = {
        chauffeur: { id: ch.id, nom: ch.nom, plaque: ch.plaque }, date: p.date,
        journee: j?.debut ? { debut: j.debut, fin: j.fin, actif: !j.fin, kmReel: j.kmReel } : premier ? { debut: iso(Date.parse(premier) - 12 * MIN), fin: dernier ? iso(Date.parse(dernier) + 25 * MIN) : null, actif: false, kmReel: Math.round(t.kmReel) } : null,
        kmReel: t.kmReel, arretMin: t.arretMin, nbPoints: t.points.length, points: t.points, missions: miss.map(resumeMission),
      };
      return rep;
    }
    case "getPreuveLivraison": {
      const e = expParId(p.expId);
      const m = e.mission;
      const rep: PreuveLivraison = {
        expId: e.id, numCmd: e.numCmdNav, client: e.nomClient, clientId: e.clientRefId || null, adresse: clientDe(e)?.lieu ?? "",
        point: s.pointsClients[e.clientRefId] ?? null, mission: m ? resumeMission(e) : null, traceReel: "", traceOpt: "",
        avis: s.avis[e.id] ? { note: s.avis[e.id].note, commentaire: s.avis[e.id].commentaire, at: s.avis[e.id].at } : null, fichiers: [],
      };
      if (m && m.recup && (m.livraison ?? m.tArrive)) {
        const dest = m.livraison ?? pointClient(e);
        rep.traceReel = encoderPolyline(cheminMission(m.depart ?? m.recup, dest, ondulationPour(m.detourPct)));
        rep.traceOpt = encoderPolyline(cheminMission(m.depart ?? m.recup, pointClient(e), 0.12));
      }
      if (m) {
        const at = m.tLivre ?? m.tEchec ?? null;
        for (let i = 1; i <= m.nbPhotos; i++) rep.fichiers.push({ id: `F-${e.id}-${i}`, fileId: m.statut === "echec" ? `ECH-${e.id}-${i}` : `LIV-${e.id}-${i}`, type: m.statut === "echec" ? "echec_livraison" : "livraison_client", at, acteurNom: e.chauffeur ?? "", url: "" });
        if (m.statut === "livre") rep.fichiers.push({ id: `F-${e.id}-bls`, fileId: `BLS-${e.id}`, type: "bl_signe", at, acteurNom: e.chauffeur ?? "", url: "" });
        if (m.signee) rep.fichiers.push({ id: `F-${e.id}-sig`, fileId: `SIG-${e.id}`, type: "signature", at, acteurNom: m.signataire, url: "" });
        if (m.reserves) rep.fichiers.push({ id: `F-${e.id}-res`, fileId: `RES-${e.id}-1`, type: "reserve_livraison", at, acteurNom: e.chauffeur ?? "", url: "" });
        if (m.blFileId) rep.fichiers.push({ id: `F-${e.id}-bl`, fileId: m.blFileId, type: "bl_pdf", at, acteurNom: "Système", url: "" });
      }
      return rep;
    }
    case "getPreuveFichier": {
      const id: string = p.fileId;
      const lu = fichiersMemoire.get(id);
      if (lu) return { dataUrl: lu };
      if (id.startsWith("SIG-")) return { dataUrl: imageSignature(expParId(id.slice(4)).mission?.signataire || "Client") };
      if (id.startsWith("BL-")) {
        const e = expParId(id.slice(3));
        const m = e.mission;
        return { dataUrl: pdfDataUrl([
          "DMC SENEGAL - BON DE LIVRAISON", `Commande : ${e.numCmdNav}`, `Client : ${e.nomClient}`, `Adresse : ${clientDe(e)?.lieu ?? ""}`,
          `Chauffeur : ${e.chauffeur ?? ""}  -  Vehicule : ${e.plaqueFlotte || e.plaque || ""}`, `Livre le : ${m?.tLivre ? new Date(m.tLivre).toLocaleString("fr-FR") : ""}`,
          `Signataire : ${m?.signataire || "(non renseigne)"}`, m?.reserves ? `Reserve : ${m.reserves}` : "Aucune reserve", "", "Document de demonstration - donnees fictives.",
        ]) };
      }
      const TITRES: [string, string, string][] = [
        ["RES-", "Réserve du client", "#9a3412"], ["ECH-", "Justificatif (échec)", "#1a3a5c"], ["CTRL-", "Contrôle du véhicule", "#1a3a5c"],
        ["CPT-", "Tableau de bord — compteur", "#334155"], ["ETAT-", "État du camion", "#1a3a5c"], ["ACC-", "Photo de l'accident", "#7f1d1d"],
        ["TKT-", "Ticket de pesée", "#4d7c0f"], ["DOC-", "Document scanné", "#475569"], ["BLS-", "BL signé par le client", "#0f766e"],
      ];
      const t = TITRES.find(([pre]) => id.startsWith(pre));
      return { dataUrl: imagePhoto(t ? t[1] : "Marchandise déchargée", t ? t[2] : "#1a3a5c") };
    }
    case "regenererBonLivraison": return { ok: true, fileId: `BL-${p.expId}` };
    case "revoquerLienSuivi": if (!s.liensRevoques.includes(p.expId)) s.liensRevoques.push(p.expId); sauver(); return { ok: true, liensRevoques: 1 };
    case "confirmerPointClient": {
      s.pointsClients[p.clientId] = { lat: p.lat, lon: p.lon, rayon: p.rayon ?? 150, confirmePar: u?.nom ?? "", confirmeLe: iso(now) };
      const n = s.exps.filter((e) => e.clientRefId === p.clientId && e.mission?.livraison).length;
      sauver();
      return { ok: true, livraisonsMisesAJour: n };
    }
    case "getConfigGps": return { cle: "demo-cle-fictive", chauffeurs: s.chauffeurs.map((c) => ({ id: c.id, nom: c.nom, plaque: c.plaque, codeGps: c.codeGps ?? "", email: c.email ?? "", actif: c.actif })) };
    case "getAlertesFlotte": return { alertes: s.alertes };
    case "getVehiculesFlotte": return vehiculesRapport(p);
    case "updateVehiculeFlotte": {
      const v = s.vehicules[p.plaque];
      if (v) {
        if (p.libelle !== undefined) v.libelle = p.libelle;
        if (p.intervalleKm !== undefined) v.intervalleKm = p.intervalleKm;
        if (p.dernierEntretienKm !== undefined) v.dernierEntretienKm = p.dernierEntretienKm;
        if (p.dernierEntretienDate !== undefined) v.dernierEntretienDate = p.dernierEntretienDate;
        if (p.capaciteT !== undefined) v.capaciteT = Number(p.capaciteT) || null;
      }
      sauver();
      return { ok: true };
    }
    case "getControlesVehicules": return { controles: s.controles.filter((c) => dansPeriode(c.date, p.dateDebut, p.dateFin) && (!p.plaque || c.plaque === p.plaque)).sort((a, b) => b.at.localeCompare(a.at)) };
    case "getKpiChauffeurs": return kpiChauffeurs(p);
    case "getEtatModuleChauffeur": return { declencheurs: ["surveillerChauffeurs", "rapportHebdo", "rapportQuotidien", "verifierEcheances", "sauvegardeQuotidienne", "verifierEntretiens"].map((nom) => ({ nom, actif: true })) };
    case "initialiserModuleChauffeur": return {
      declencheurs: ["surveillerChauffeurs", "rapportHebdo", "rapportQuotidien", "verifierEcheances", "sauvegardeQuotidienne", "verifierEntretiens"].map((nom) => ({ nom, actif: true })),
      maps: { ok: true, message: "Google Maps disponible (démonstration)." }, declencheursInstalles: [], erreurDeclencheurs: "", tracesUrl: "",
    };

    // ── Page publique du client ────────────────────────────────────────────
    case "getSuiviClient": {
      const expId = String(p.token || "").replace(/^DEMO-/, "");
      const e = s.exps.find((x) => x.id === expId && x.modeLivraison === "interne");
      if (!e) return { ok: false, motif: "invalide" } satisfies SuiviClientReponse;
      if (s.liensRevoques.includes(e.id)) return { ok: false, motif: "revoque" } satisfies SuiviClientReponse;
      const m = e.mission;
      const ch = s.chauffeurs.find((c) => c.id === e.chauffeurFlotteId);
      const dest = pointClient(e);
      const rep: SuiviClientReponse = {
        ok: true, client: e.nomClient, numCmd: e.numCmdNav, statut: (m?.statut ?? "a_recuperer") as StatutMission,
        etapes: { recupere: m?.tRecupere ?? null, arrive: m?.tArrive ?? null, livre: m?.tLivre ?? null, echec: m?.tEchec ?? null },
        chauffeur: ch ? { prenom: ch.nom.split(" ")[0], plaque: ch.plaque } : undefined, position: null, destination: dest, eta: null,
        echecMotif: m?.echecMotif, avis: s.avis[e.id] ? { note: s.avis[e.id].note } : null, expireLe: iso(now + 14 * 3600000),
        reclamation: { possible: m?.statut === "livre", nb: s.reclamations.filter((r) => r.expId === e.id).length, max: 3, types: TYPES_RECLAMATION },
      };
      if (m?.statut === "recupere" && ch) {
        const { p: prog, reste } = avancement(m, e, now);
        const pt = pointSur(cheminMission(m.depart ?? m.recup ?? siteDeChauffeur(ch.id), dest, ondulationPour(m.detourPct)), prog);
        rep.position = { lat: pt.lat, lon: pt.lon, ageSec: 5 };
        rep.eta = { minutes: reste, km: arrondi((m.distOptKm ?? 5) * (1 - prog), 1) };
      } else if (m?.statut === "arrive") {
        rep.position = { lat: (m.livraison ?? dest).lat, lon: (m.livraison ?? dest).lon, ageSec: 8 };
      }
      return rep;
    }
    case "avisClient": {
      const expId = String(p.token || "").replace(/^DEMO-/, "");
      s.avis[expId] = { note: Number(p.note), commentaire: p.commentaire ?? "", at: iso(now) };
      if (Number(p.note) <= 2) {
        const e = s.exps.find((x) => x.id === expId);
        s.alertes.unshift({ at: iso(now), type: "AVIS_NEGATIF", chauffeur: e?.chauffeur ?? "", expId, titre: "Avis client négatif", texte: `Note ${p.note}/5 : « ${p.commentaire ?? ""} »` });
      }
      sauver();
      return { ok: true };
    }

    case "getRdvClient": {
      const e = s.exps.find((x) => x.id === String(p.token || "").replace(/^DEMO-/, "") && x.modeLivraison === "interne");
      if (!e) return { ok: false, motif: "invalide" };
      const m = e.mission;
      const act = s.rdvs.find((r) => r.expId === e.id);
      const base = { ok: true, client: e.nomClient, numCmd: e.numCmdNav, actuel: act ? { id: act.id, date: act.date, creneau: act.creneau, creneauLabel: act.creneauLabel, source: act.source } : null, creneaux: CRENEAUX_RDV };
      if (m && ["recupere", "arrive", "livre"].includes(m.statut)) return { ...base, deja: m.statut === "livre" ? "livre" : "en_cours", jours: [] };
      const jours: string[] = [];
      for (let i = 1; jours.length < 7 && i < 21; i++) { const d = jourDe(now + i * J); if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 0) jours.push(d); }
      return { ...base, deja: null, jours: jours.map((d) => ({ date: d, creneaux: Object.keys(CRENEAUX_RDV).map((c) => ({ id: c, label: CRENEAUX_RDV[c], libre: s.rdvs.filter((r) => r.expId !== e.id && r.date === d && r.creneau === c).length < 8 })) })) };
    }
    case "choisirRdv": {
      const e = s.exps.find((x) => x.id === String(p.token || "").replace(/^DEMO-/, ""));
      if (!e) throw new Error("Lien invalide");
      if (!CRENEAUX_RDV[p.creneau]) throw new Error("Créneau inconnu");
      s.rdvs = s.rdvs.filter((r) => r.expId !== e.id);
      s.rdvs.push({ id: prochainId("RDV"), expId: e.id, date: p.date, creneau: p.creneau, creneauLabel: CRENEAUX_RDV[p.creneau], source: "client" });
      e.dateLivraisonPrevue = p.date;
      s.alertes.unshift({ at: iso(now), type: "RDV", chauffeur: e.chauffeur ?? "", expId: e.id, titre: `Rendez-vous de livraison — ${e.nomClient}`, texte: `${e.nomClient} a choisi le ${String(p.date).split("-").reverse().join("/")}, ${CRENEAUX_RDV[p.creneau]}.` });
      sauver();
      return { ok: true, date: p.date, creneau: p.creneau, creneauLabel: CRENEAUX_RDV[p.creneau] };
    }
    case "reclamationClient": {
      const e = s.exps.find((x) => x.id === String(p.token || "").replace(/^DEMO-/, ""));
      if (!e || e.mission?.statut !== "livre") throw new Error("Vous pourrez signaler un problème une fois la livraison effectuée");
      if (!TYPES_RECLAMATION[p.type]) throw new Error("Choisissez le type de problème");
      if (String(p.description || "").trim().length < 5) throw new Error("Décrivez le problème en quelques mots");
      if (s.reclamations.filter((r) => r.expId === e.id).length >= 3) throw new Error("Vous avez déjà signalé plusieurs problèmes : notre équipe vous contactera.");
      s.reclamations.unshift({ id: prochainId("REC"), at: iso(now), expId: e.id, client: e.nomClient, type: p.type, typeLabel: TYPES_RECLAMATION[p.type], description: String(p.description).trim(),
        telephone: p.telephone ?? "", fichier: "", statut: "nouvelle", ncId: "", suite: "", chauffeur: e.chauffeur ?? "" });
      s.alertes.unshift({ at: iso(now), type: "RECLAMATION", chauffeur: e.chauffeur ?? "", expId: e.id, titre: `Réclamation client — ${e.nomClient}`, texte: `${TYPES_RECLAMATION[p.type]} : « ${p.description} »` });
      sauver();
      return { ok: true };
    }

    // ── Pilotage ───────────────────────────────────────────────────────────
    case "getPilotage": {
      if (!["admin", "chef_flotte"].includes(u?.role ?? "")) throw new Error("Tableau de bord réservé à l'administrateur et au responsable des chauffeurs");
      return pilotageDemo(s, p.dateDebut, p.dateFin);
    }
    case "getDepensesFlotte": {
      const noms: Record<string, string> = {}; s.chauffeurs.forEach((c) => { noms[c.id] = c.nom; });
      const transp = Array.from(new Set(s.chargements.filter((c) => c.type === "sous_traitant").map((c) => c.transporteur))).sort();
      return { ok: true, categories: CATEGORIES_DEP, cibles: { vehicule: "Un véhicule", chauffeur: "Un chauffeur", sous_traitant: "Un transporteur sous-traitant", general: "Frais généraux de la flotte" },
        depenses: s.depenses.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 400).map((d) => ({ ...d, categorieLabel: CATEGORIES_DEP[d.categorie] ?? d.categorie, refLabel: d.cible === "chauffeur" ? noms[d.ref] ?? d.ref : d.cible === "general" ? "Flotte" : d.ref })),
        refs: { vehicule: Array.from(new Set(s.chauffeurs.map((c) => c.plaque))).map((x) => ({ ref: x, libelle: x })), chauffeur: s.chauffeurs.map((c) => ({ ref: c.id, libelle: c.nom })), sous_traitant: transp.map((t) => ({ ref: t, libelle: t })) } };
    }
    case "majDepenseFlotte": {
      if (!["admin", "chef_flotte"].includes(u?.role ?? "")) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
      if (!(Number(p.montant) > 0)) throw new Error("Indiquez un montant en FCFA, supérieur à zéro");
      if ((p.categorie === "sous_traitance") !== (p.cible === "sous_traitant")) throw new Error("La catégorie « Sous-traitance » va avec « Un transporteur sous-traitant » (et inversement)");
      if (p.cible !== "general" && !String(p.ref || "").trim()) throw new Error(p.cible === "vehicule" ? "Choisissez le véhicule" : p.cible === "chauffeur" ? "Choisissez le chauffeur" : "Indiquez le transporteur");
      const d = { id: p.id ?? prochainId("DEP"), date: p.date, dateFin: p.mensuel && p.dateFin ? p.dateFin : null, cible: p.cible, ref: p.cible === "general" ? "" : String(p.ref).trim(), refLabel: "", categorie: p.categorie, categorieLabel: "",
        montant: Math.round(Number(p.montant)), mensuel: p.mensuel === true || p.mensuel === "true", note: p.note ?? "", par: u?.nom ?? "" };
      const i = s.depenses.findIndex((x) => x.id === d.id);
      if (i >= 0) s.depenses[i] = d; else s.depenses.push(d);
      sauver();
      return { ok: true, id: d.id };
    }
    case "supprimerDepenseFlotte": { s.depenses = s.depenses.filter((d) => d.id !== p.id); sauver(); return { ok: true }; }

    // ── Sécurité : journal, sauvegardes, alertes téléphone ─────────────────
    case "getJournalModifs": if (u?.role !== "admin") throw new Error("Réservé à l'administrateur"); return journalDemo(s, p);
    case "getSauvegardes": if (u?.role !== "admin") throw new Error("Réservé à l'administrateur"); return sauvegardesDemo(s);
    case "creerSauvegarde": {
      if (u?.role !== "admin") throw new Error("Réservé à l'administrateur");
      const j = new Date(now).toLocaleString("sv-SE", { timeZone: "Africa/Dakar" }).slice(0, 16).replace(":", "h");
      s.sauvegardes.unshift({ id: prochainId("BAK"), nom: `DMC Livraisons — copie manuelle ${j}`, type: "manuelle", at: iso(now), url: "#" });
      sauver();
      return { ok: true, nom: s.sauvegardes[0].nom };
    }
    case "getSauvegardeApercu": if (u?.role !== "admin") throw new Error("Réservé à l'administrateur"); return apercuDemo(s, p.id);
    case "restaurerSauvegarde": {
      if (u?.role !== "admin") throw new Error("Réservé à l'administrateur");
      if (p.confirmation !== "RESTAURER") throw new Error("Tapez RESTAURER pour confirmer");
      const ap = apercuDemo(s, p.id);
      const f = ap.feuilles.find((x) => x.nom === p.feuille);
      if (!f) throw new Error("Cette feuille ne peut pas être restaurée depuis l'application");
      const nom = `DMC Livraisons — avant restauration ${new Date(now).toLocaleString("sv-SE", { timeZone: "Africa/Dakar" }).slice(0, 16).replace(":", "h")} (${f.nom})`;
      s.sauvegardes.unshift({ id: prochainId("BAK"), nom, type: "avant_restauration", at: iso(now), url: "#" });
      sauver();
      return { ok: true, feuille: f.nom, lignes: f.lignesSauvegarde, copieAvant: nom };
    }
    case "getParamsPush": if (!["admin", "chef_flotte"].includes(u?.role ?? "")) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs"); return pushDemo(s, u?.role === "admin");
    case "setParamsPush": {
      if (u?.role !== "admin") throw new Error("Réservé à l'administrateur");
      if (p.generer) s.push.topic = `dmc-${Array.from({ length: 22 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("")}`;
      if (p.serveur) { if (!/^https:\/\/[^\s/]+$/.test(String(p.serveur).trim().replace(/\/+$/, ""))) throw new Error("L'adresse du serveur doit commencer par https:// (ex. https://ntfy.sh)"); s.push.serveur = String(p.serveur).trim().replace(/\/+$/, ""); }
      if (p.contenu) s.push.contenu = p.contenu === "complet" ? "complet" : "minimal";
      if (Array.isArray(p.types)) s.push.types = p.types.filter((t: string) => TYPES_PUSH_VALIDES.includes(t));
      if (p.actif !== undefined) { if (p.actif && !s.push.topic) throw new Error("Créez d'abord un sujet (bouton « Générer un sujet »)"); s.push.actif = !!p.actif; }
      sauver();
      return pushDemo(s, true);
    }
    case "testerPush": {
      if (u?.role !== "admin") throw new Error("Réservé à l'administrateur");
      if (!s.push.topic) throw new Error("Créez d'abord un sujet");
      return { ok: true };
    }

    // ── Opérations : atelier, tournées, prévision, retours ─────────────────
    case "getAtelier": return atelierVue(s, aujourdhui());
    case "majIntervention": {
      if (!["admin", "chef_flotte"].includes(u?.role ?? "")) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
      if (!p.plaque) throw new Error("Choisissez le véhicule");
      if (!String(p.description || "").trim()) throw new Error("Décrivez l'intervention");
      const ex = p.id ? s.atelier.find((i) => i.id === p.id) : undefined;
      if (!ex && s.atelier.some((i) => i.plaque === p.plaque && i.statut === "en_cours")) throw new Error(`Le véhicule ${p.plaque} est déjà à l'atelier`);
      const i = { ...(ex ?? { id: prochainId("ATL"), sortie: null, coutReel: null, km: null, statut: "en_cours" as const, enRetard: false, joursImmobilise: null, typeLabel: "" }), plaque: p.plaque, type: p.type, description: String(p.description).trim(), entree: p.entree || aujourdhui(), sortiePrevue: p.sortiePrevue || null, atelier: p.atelier ?? "", coutEstime: p.coutEstime ? Number(p.coutEstime) : null, par: u?.nom ?? "" };
      if (ex) Object.assign(ex, i); else s.atelier.unshift(i);
      sauver();
      return { ok: true, id: i.id };
    }
    case "cloreIntervention": {
      if (!["admin", "chef_flotte"].includes(u?.role ?? "")) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
      const i = s.atelier.find((x) => x.id === p.id);
      if (!i) throw new Error("Intervention introuvable");
      if (p.annuler) { i.statut = "annule"; i.sortie = aujourdhui(); sauver(); return { ok: true }; }
      i.statut = "termine"; i.sortie = p.sortie || aujourdhui(); i.coutReel = p.coutReel ? Number(p.coutReel) : null; i.km = p.km ? Number(p.km) : null;
      let depenseCreee = false;
      if (i.coutReel && p.creerDepense !== false) {
        const cat = i.type === "controle_technique" || i.type === "accident" || i.type === "autre" ? "reparation" : i.type;
        s.depenses.push({ id: prochainId("DEP"), date: i.sortie ?? aujourdhui(), dateFin: null, cible: "vehicule", ref: i.plaque, refLabel: i.plaque, categorie: cat, categorieLabel: CATEGORIES_DEP[cat] ?? cat, montant: i.coutReel, mensuel: false, note: `Atelier — ${i.description}`, par: u?.nom ?? "" });
        depenseCreee = true;
      }
      if (i.type === "entretien" && i.km && s.vehicules[i.plaque]) { s.vehicules[i.plaque].dernierEntretienKm = i.km; s.vehicules[i.plaque].dernierEntretienDate = i.sortie; }
      sauver();
      return { ok: true, depenseCreee };
    }
    case "getPrevisionCharge": return previsionDemo(s, Math.min(31, Math.max(1, Number(p.jours) || 14)), aujourdhui());
    case "getPlanificationAuto": {
      if (!["admin", "chef_flotte", "coordinateur"].includes(u?.role ?? "")) throw new Error("Réservé à l'administrateur, au coordinateur ou au responsable des chauffeurs");
      return planifDemo(s, p.date, p.reaffecter === true || p.reaffecter === "true");
    }
    case "appliquerPlanification": {
      if (!["admin", "chef_flotte", "coordinateur"].includes(u?.role ?? "")) throw new Error("Réservé à l'administrateur, au coordinateur ou au responsable des chauffeurs");
      const r = appliquerPlanifDemo(s, p.date, p.reaffecter === true || p.reaffecter === "true");
      sauver();
      return { ok: true, ...r };
    }
    case "getRetours": return retoursVue(s);
    case "creerRetour": {
      if (!String(p.description || "").trim()) throw new Error("Décrivez la marchandise concernée");
      if (!String(p.client || "").trim()) throw new Error("Indiquez le client");
      if (!TYPES_RETOUR[p.type] || !MOTIFS_RETOUR[p.motif]) throw new Error("Type ou motif invalide");
      const cli = CLIENTS.find((c) => c.nom.toLowerCase() === String(p.client).trim().toLowerCase());
      const id = prochainId("RET");
      s.retours.unshift({ id, expId: p.expId ?? "", client: String(p.client).trim(), numCmd: "", type: p.type, typeLabel: "", motif: p.motif, motifLabel: "", description: String(p.description).trim(), statut: "a_planifier", statutLabel: "", datePrevue: null, chauffeurId: "", chauffeur: "", origine: p.reclamationId ? "reclamation" : "manuel", reclamationId: p.reclamationId ?? "", par: u?.nom ?? "", at: iso(Date.now()), tRecupere: null, fichier: "", noteFin: "", telephone: cli ? telephoneClient(CLIENTS.indexOf(cli)) : "" });
      sauver();
      return { ok: true, id };
    }
    case "planifierRetour": {
      const r = s.retours.find((x) => x.id === p.id);
      if (!r) throw new Error("Retour introuvable");
      if (!s.chauffeurs.some((c) => c.id === p.chauffeurId)) throw new Error("Choisissez un chauffeur");
      r.chauffeurId = p.chauffeurId; r.datePrevue = p.date; r.statut = "planifie";
      sauver();
      return { ok: true };
    }
    case "majStatutRetour": {
      const r = s.retours.find((x) => x.id === p.id);
      if (!r) throw new Error("Retour introuvable");
      r.statut = p.statut; if (p.note) r.noteFin = String(p.note);
      sauver();
      return { ok: true };
    }
    case "chauffeurRetourFait": {
      const ch = chauffeurParEmail(p.acteurEmail);
      const r = s.retours.find((x) => x.id === p.id && x.chauffeurId === ch?.id);
      if (!r) throw new Error("Ce retour ne vous est pas attribué");
      r.statut = "recupere"; r.tRecupere = iso(Date.now()); if (p.commentaire) r.noteFin = String(p.commentaire);
      if (p.photo) { const f = `DEMO-RET-${r.id}`; fichiersMemoire.set(f, p.photo); r.fichier = f; }
      s.alertes.unshift({ at: iso(Date.now()), type: "RETOUR", chauffeur: ch?.nom ?? "", expId: "", titre: `Retour récupéré — ${r.client}`, texte: r.description });
      sauver();
      return { ok: true };
    }

    // ── Relation client (côté responsable) ─────────────────────────────────
    case "getParamsNotifications": return paramsNotif();
    case "setParamsNotifications": {
      if (u?.role !== "admin") throw new Error("Réservé à l'administrateur");
      if (p.canal) s.notif.canal = p.canal;
      if (p.auto !== undefined) s.notif.auto = p.auto === true || p.auto === "true";
      if (p.modeles) s.notif.modeles = { ...MODELES_MESSAGES, ...p.modeles };
      sauver();
      return paramsNotif();
    }
    case "getNotificationsClient": return { ok: true, messages: s.messages.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))) };
    case "envoyerNotificationTest": throw new Error("Démonstration : aucun message réel n'est envoyé");
    case "envoyerNotificationClient":
    case "creerLienRdv": {
      const e = expParId(p.expId);
      const type = action === "creerLienRdv" ? "rdv" : p.type;
      const cli = clientDe(e);
      const tel = cli ? telephoneClient(CLIENTS.indexOf(cli)) : "";
      const lien = type === "rdv" ? `${window.location.href.split("#")[0]}#/rdv/DEMO-${e.id}` : `${window.location.href.split("#")[0]}#/suivi/DEMO-${e.id}`;
      const message = (s.notif.modeles[type as keyof typeof s.notif.modeles] ?? "").replace("{client}", e.nomClient).replace("{commande}", e.numCmdNav).replace("{chauffeur}", (e.chauffeur ?? "").split(" ")[0]).replace("{lien}", lien);
      const e164 = "+221" + tel.replace(/\D/g, "").slice(-9);
      const wa = `https://wa.me/${e164.slice(1)}?text=${encodeURIComponent(message)}`;
      if (action === "creerLienRdv" && !(p.envoyer === true || p.envoyer === "true")) return { ok: true, lien, message, telephone: e164, lienWhatsApp: wa };
      const pret = s.notif.canal !== "aucun";
      const statut = pret ? "envoye" : "non_configure";
      s.messages.unshift({ id: prochainId("MSG"), at: iso(now), expId: e.id, client: e.nomClient, telephone: e164, canal: s.notif.canal, type, typeLabel: type === "rdv" ? "Proposition de rendez-vous" : type === "livre" ? "Livraison effectuée" : "Livraison en route", message, statut, erreur: "", par: u?.nom ?? "" });
      sauver();
      return { ok: true, statut, message, telephone: e164, lien, lienWhatsApp: wa };
    }
    case "getRendezVous": {
      const noms: Record<string, string> = {}; s.chauffeurs.forEach((c) => { noms[c.id] = c.nom; });
      const ouvertes = internes().filter((e) => !e.mission || e.mission.statut === "a_recuperer");
      const vue = (e: ExpD) => { const r = s.rdvs.find((x) => x.expId === e.id); const cli = clientDe(e);
        return { expId: e.id, client: e.nomClient, numCmd: e.numCmdNav, telephone: cli ? telephoneClient(CLIENTS.indexOf(cli)) : "", datePrevue: e.dateLivraisonPrevue ?? null, chauffeur: noms[e.chauffeurFlotteId ?? ""] ?? "",
          rdv: r ? { id: r.id, date: r.date, creneau: r.creneau, creneauLabel: r.creneauLabel, source: r.source } : null }; };
      return { ok: true, aPlanifier: ouvertes.filter((e) => !s.rdvs.some((r) => r.expId === e.id)).slice(0, 40).map(vue),
        pris: ouvertes.filter((e) => s.rdvs.some((r) => r.expId === e.id)).map(vue).sort((a, b) => (a.rdv!.date + a.rdv!.creneau).localeCompare(b.rdv!.date + b.rdv!.creneau)), creneaux: CRENEAUX_RDV, capacite: 8 };
    }
    case "annulerRdv": { s.rdvs = s.rdvs.filter((r) => r.id !== p.id); sauver(); return { ok: true }; }
    case "getReclamations": return { ok: true, reclamations: s.reclamations, ouvertes: s.reclamations.filter((r) => r.statut !== "resolue").length, types: TYPES_RECLAMATION };
    case "majReclamation": {
      const r = s.reclamations.find((x) => x.id === p.id);
      if (!r) throw new Error("Réclamation introuvable");
      if (p.statut) r.statut = p.statut;
      if (p.note) r.suite = (r.suite ? r.suite + "\n" : "") + `Aujourd'hui — ${u?.nom ?? ""} : ${p.note}`;
      sauver();
      return { ok: true };
    }

    // ── Administration ──────────────────────────────────────────────────────
    case "nettoyageInternesEtat": return { ok: true, hier: new Date(Date.now() - 86400000).toISOString().slice(0, 10), total: 0, exemples: [], auto: true };
    case "nettoyerLivraisonsInternes": return { ok: true, supprimees: 0, hier: new Date(Date.now() - 86400000).toISOString().slice(0, 10) };
    case "setPurgeInternesAuto": return { ok: true, auto: p.actif === true || p.actif === "true" };
    case "adminCompterDonnees": return { ok: true, comptes: {
      EXPEDITIONS: s.exps.length, COMMANDES: new Set(s.exps.map((e) => e.cmdId)).size, NON_CONFORMITES: s.ncs.length, UTILISATEURS: s.utilisateurs.length,
      FLOTTE_CHAUFFEURS: s.chauffeurs.length, CLIENTS_LIVRAISON_INTERNE: s.clients.length, MOTIFS_RETARD: s.motifs.length, MOTIFS_RETARD_FLOTTE: s.motifsFlotte.length, CORBEILLE: 0,
    } };
    case "adminListerDonnees": {
      const tables: Record<string, { headers: string[]; rows: (string | number | boolean | null)[][] }> = {
        EXPEDITIONS: { headers: ["id", "numCmdNav", "nomClient", "zone", "statut", "t0"], rows: s.exps.slice(0, 200).map((e) => [e.id, e.numCmdNav, e.nomClient, e.zone, e.statut, e.t0]) },
        UTILISATEURS: { headers: ["id", "nom", "email", "role", "site", "zone", "actif"], rows: s.utilisateurs.map((x) => [x.id, x.nom, x.email, x.role, x.site, x.zone, x.actif ?? true]) },
        NON_CONFORMITES: { headers: ["id", "type", "client", "zone", "statut", "creeLe"], rows: s.ncs.map((n) => [n.id, n.type, n.client, n.zone, n.statut, n.creeLe]) },
        FLOTTE_CHAUFFEURS: { headers: ["id", "nom", "plaque", "site", "actif"], rows: s.chauffeurs.map((c) => [c.id, c.nom, c.plaque, c.site, c.actif]) },
      };
      const t = tables[p.table] ?? { headers: ["id"], rows: [] };
      return { ok: true, table: p.table, headers: t.headers, idCol: 0, rows: t.rows.map((cells) => ({ id: String(cells[0]), cells })), total: t.rows.length, tronque: false };
    }
    case "adminListerCorbeille": return { ok: true, lots: [] };
    case "adminSupprimerLignes": return { ok: true, lot: "LOT-DEMO", supprimees: 0, parOnglet: {}, drive: { misEnCorbeille: 0, echecs: 0 }, note: "Suppression désactivée en démonstration." };
    case "adminRestaurer": return { ok: true, restaurees: 0, parOnglet: {}, note: "" };
    case "adminViderCorbeille": return { ok: true, supprimees: 0 };
    case "adminRecalculerTempsService": return { ok: true, appliquer: !!p.appliquer, expeditionsCorrigees: 0, ncAnnulees: 0, ncMisesAJour: 0, ncDejaTranchees: 0, exemples: [] };
    default:
      return { ok: true };
  }
}

export async function appelDemo<T>(action: string, params: Record<string, unknown>): Promise<T> {
  await attendre(90 + Math.random() * 120);
  const copie = JSON.parse(JSON.stringify(params ?? {}));
  const res = await traiter(action, copie);
  if (JOURNAL_LIBELLES[action]) { journaliserDemo(etat(), action, copie, Date.now()); sauver(); }
  // Copie profonde : l'application ne doit jamais modifier l'état de la démo par accident
  return JSON.parse(JSON.stringify(res)) as T;
}

export function reinitialiserDemo(): void {
  cacheChemins.clear();
  cacheTrajets.clear();
  fichiersMemoire.clear();
  reinitialiser();
}

export { SITE_DAKAR, SITE_DIAM };
