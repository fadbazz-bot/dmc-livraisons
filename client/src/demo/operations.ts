import type { AtelierReponse, InterventionAtelier, JourCharge, PlanificationAuto, PrevisionCharge, RetourMarchandise, RetoursReponse, StopTournee, TourneePlanifiee } from "@/types/chauffeur";
import { CLIENTS, SITE_DAKAR } from "./donnees";
import type { Etat } from "./etat";
import { distanceKm, jourDe } from "./outils";

/** Version « démonstration » du module opérations : mêmes règles que le serveur, sur les données fictives. */

export const TYPES_INTERVENTION: AtelierReponse["types"] = { entretien: "Entretien", reparation: "Réparation", pneus: "Pneus", controle_technique: "Visite technique", accident: "Remise en état après accident", autre: "Autre" };
export const TYPES_RETOUR: Record<string, string> = { reprise: "Reprise de marchandise", echange: "Échange", retour_stock: "Retour au stock" };
export const MOTIFS_RETOUR: Record<string, string> = { abime: "Marchandise abîmée", manquant: "Écart de quantité", erreur: "Erreur de commande", refus: "Refus du client", autre: "Autre motif" };
export const STATUTS_RETOUR: RetoursReponse["statuts"] = { a_planifier: "À planifier", planifie: "Planifié", recupere: "Récupéré", termine: "Clôturé", annule: "Annulé" };

const CAPACITE_PAR_CHAUFFEUR = 6, CIBLE = 6, MAX_STOPS = 10, COEF = 1.3;
const plusJ = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const jEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => Math.round(distanceKm(a, b) * COEF * 10) / 10;

export function plaquesEnAtelier(s: Etat, jour: string): Set<string> {
  return new Set(s.atelier.filter((i) => i.statut === "en_cours" && i.entree <= jour && (!i.sortiePrevue || i.sortiePrevue >= jour)).map((i) => i.plaque));
}

function point(s: Etat, clientRefId: string) {
  const cl = CLIENTS.find((c) => c.id === clientRefId);
  const p = s.pointsClients[clientRefId];
  return p ? { lat: p.lat, lon: p.lon, ok: true } : cl ? { lat: cl.lat, lon: cl.lon, ok: false } : { ...SITE_DAKAR, ok: false };
}

function ordonner(pts: { lat: number; lon: number }[]): number[] {
  const reste = pts.map((_, i) => i), ordre: number[] = [];
  let cur: { lat: number; lon: number } = SITE_DAKAR;
  while (reste.length) {
    let b = 0;
    reste.forEach((i, k) => { if (distanceKm(cur, pts[i]) < distanceKm(cur, pts[reste[b]])) b = k; });
    const i = reste.splice(b, 1)[0];
    ordre.push(i); cur = pts[i];
  }
  const long = (o: number[]) => o.reduce((a, i, k) => a + distanceKm(k ? pts[o[k - 1]] : SITE_DAKAR, pts[i]), 0) + (o.length ? distanceKm(pts[o[o.length - 1]], SITE_DAKAR) : 0);
  let mieux = true;
  while (mieux) {
    mieux = false;
    for (let i = 0; i < ordre.length - 1; i++) for (let j = i + 1; j < ordre.length; j++) {
      const t = ordre.slice(0, i).concat(ordre.slice(i, j + 1).reverse(), ordre.slice(j + 1));
      if (long(t) < long(ordre) - 1e-6) { ordre.splice(0, ordre.length, ...t); mieux = true; }
    }
  }
  return ordre;
}

export function planifDemo(s: Etat, date: string, reaffecter: boolean): PlanificationAuto {
  const avertissements: string[] = [];
  const enAtelier = plaquesEnAtelier(s, date);
  const dispo = s.chauffeurs.filter((c) => c.actif && !enAtelier.has(c.plaque));
  const du = s.exps.filter((e) => e.modeLivraison === "interne" && e.statut === "en_attente" && e.dateLivraisonPrevue === date);
  const fixes = du.filter((e) => e.chauffeurFlotteId && !reaffecter);
  const libres = du.filter((e) => !(e.chauffeurFlotteId && !reaffecter));
  enAtelier.forEach((p) => avertissements.push(`Le véhicule ${p} est à l'atelier : il n'est pas utilisé pour ce jour.`));
  const base: Omit<PlanificationAuto, "tournees" | "erreur"> = { date, reaffecter, aPlanifier: libres.length, deja: fixes.length, depot: { lat: SITE_DAKAR.lat, lon: SITE_DAKAR.lon, source: "defaut" }, avertissements, gain: null, kmTotal: 0, coefRoute: COEF };
  if (!dispo.length) return { ...base, tournees: [], erreur: "Aucun chauffeur disponible ce jour-là (tous absents ou véhicules à l'atelier)." };

  const tours: Record<string, { ch: (typeof dispo)[number]; stops: { e: (typeof du)[number]; nouveau: boolean }[] }> = {};
  const tour = (c: (typeof dispo)[number]) => (tours[c.id] ??= { ch: c, stops: [] });
  fixes.forEach((e) => { const c = dispo.find((x) => x.id === e.chauffeurFlotteId); if (c) tour(c).stops.push({ e, nouveau: false }); });
  if (libres.length) {
    const k = Math.min(dispo.length, Math.max(1, Math.ceil((libres.length + fixes.length) / CIBLE)));
    const pts = libres.map((e) => point(s, e.clientRefId));
    // graines : points les plus éloignés les uns des autres
    const graines = [0];
    while (graines.length < Math.min(k, libres.length)) {
      let best = -1, bd = -1;
      pts.forEach((p, i) => { if (graines.includes(i)) return; const d = Math.min(...graines.map((g) => distanceKm(p, pts[g]))); if (d > bd) { bd = d; best = i; } });
      graines.push(best);
    }
    // camions : d'abord ceux qui ont déjà des arrêts
    const camions = dispo.slice().sort((a, b) => (tours[b.id]?.stops.length ?? 0) - (tours[a.id]?.stops.length ?? 0)).slice(0, Math.max(graines.length, 1));
    const charge = camions.map((c) => tours[c.id]?.stops.length ?? 0);
    libres.map((e, i) => ({ e, i })).sort((a, b) => Number(b.e.urgent) - Number(a.e.urgent)).forEach(({ e, i }) => {
      let b = -1, bd = Infinity;
      graines.forEach((g, gi) => { if (charge[gi] >= MAX_STOPS) return; const d = distanceKm(pts[i], pts[g]); if (d < bd) { bd = d; b = gi; } });
      if (b < 0) b = charge.indexOf(Math.min(...charge));
      charge[b]++; tour(camions[b]).stops.push({ e, nouveau: true });
    });
  }
  const tournees: TourneePlanifiee[] = Object.values(tours).filter((t) => t.stops.length).map((t) => {
    const pts = t.stops.map((x) => point(s, x.e.clientRefId));
    const ordre = ordonner(pts);
    let prec: { lat: number; lon: number } = SITE_DAKAR, total = 0;
    const stops: StopTournee[] = ordre.map((idx, r) => {
      const x = t.stops[idx], p = pts[idx], d = km(prec, p);
      total += d; prec = p;
      const rdv = s.rdvs.find((v) => v.expId === x.e.id && v.date === date);
      return { rang: r + 1, expId: x.e.id, client: x.e.nomClient, numCmd: x.e.numCmdNav, creneau: rdv?.creneau ?? "", urgent: !!x.e.urgent, localise: p.ok, nouveau: x.nouveau, chauffeurActuel: x.e.chauffeurFlotteId ?? "", kmDepuisPrecedent: r ? d : km(SITE_DAKAR, p) };
    });
    total += km(prec, SITE_DAKAR);
    return { chauffeurId: t.ch.id, nom: t.ch.nom, plaque: t.ch.plaque, existantes: t.stops.filter((x) => !x.nouveau).length, nouvelles: t.stops.filter((x) => x.nouveau).length, kmEstime: Math.round(total * 10) / 10, stops };
  });
  const kmTotal = Math.round(tournees.reduce((a, t) => a + t.kmEstime, 0) * 10) / 10;
  let gain: PlanificationAuto["gain"] = null;
  if (reaffecter && du.some((e) => e.chauffeurFlotteId)) {
    const par: Record<string, typeof du> = {};
    du.filter((e) => e.chauffeurFlotteId).forEach((e) => (par[e.chauffeurFlotteId!] ??= []).push(e));
    const actuel = Object.values(par).reduce((a, l) => { const pts = l.map((e) => point(s, e.clientRefId)); let t = 0, p: { lat: number; lon: number } = SITE_DAKAR; pts.forEach((q) => { t += km(p, q); p = q; }); return a + t + km(p, SITE_DAKAR); }, 0);
    gain = { kmActuel: Math.round(actuel * 10) / 10, kmPropose: kmTotal };
  }
  return { ...base, tournees, erreur: "", kmTotal, gain };
}

export function appliquerPlanifDemo(s: Etat, date: string, reaffecter: boolean): { affectees: number; tournees: number } {
  const plan = planifDemo(s, date, reaffecter);
  let n = 0;
  plan.tournees.forEach((t) => t.stops.forEach((st) => {
    const e = s.exps.find((x) => x.id === st.expId)!;
    if (e.chauffeurFlotteId !== t.chauffeurId) {
      e.chauffeurFlotteId = t.chauffeurId; e.chauffeur = t.nom; e.plaqueFlotte = t.plaque; e.plaque = t.plaque; e.attributionValidee = true; n++;
    }
    s.rangs[e.id] = st.rang;
  }));
  return { affectees: n, tournees: plan.tournees.length };
}

export function previsionDemo(s: Etat, jours: number, aujourdhui: string): PrevisionCharge {
  const list: JourCharge[] = [];
  const recommandations: string[] = [];
  for (let k = 0; k < jours; k++) {
    const d = plusJ(aujourdhui, k);
    const exps = s.exps.filter((e) => e.modeLivraison === "interne" && e.dateLivraisonPrevue === d && !["sortie", "annule"].includes(e.statut));
    const enAt = plaquesEnAtelier(s, d);
    const nb = s.chauffeurs.filter((c) => c.actif && !enAt.has(c.plaque)).length;
    const capacite = nb * CAPACITE_PAR_CHAUFFEUR, prevues = exps.length;
    const ratio = capacite ? Math.round((prevues / capacite) * 100) : prevues ? 999 : 0;
    const statut: JourCharge["statut"] = !prevues ? "vide" : ratio <= 80 ? "ok" : ratio <= 100 ? "tendu" : "surcharge";
    const j: JourCharge = { date: d, prevues, nonAttribuees: exps.filter((e) => !e.chauffeurFlotteId).length, avecRdv: s.rdvs.filter((r) => r.date === d).length, chauffeursDispo: nb, capacite, ratioPct: ratio, statut, surplus: Math.max(0, prevues - capacite), libre: Math.max(0, capacite - prevues) };
    list.push(j);
    if (statut === "surcharge") recommandations.push(`Le ${d.split("-").reverse().join("/")} : ${j.surplus} livraison${j.surplus > 1 ? "s" : ""} de trop pour ${nb} chauffeur${nb > 1 ? "s" : ""}. Déplacez-en ou prévoyez un transporteur.`);
  }
  const libre = list.find((j) => j.statut === "ok" && j.libre >= 4);
  if (libre && recommandations.length) recommandations.push(`Le ${libre.date.split("-").reverse().join("/")} a de la place : ${libre.libre} livraisons possibles.`);
  return { jours: list, capaciteParChauffeur: CAPACITE_PAR_CHAUFFEUR, capaciteSource: "defaut", recommandations,
    sansDate: s.exps.filter((e) => e.modeLivraison === "interne" && !e.dateLivraisonPrevue && !["sortie", "annule"].includes(e.statut)).length, vehiculesAtelier: s.atelier.filter((i) => i.statut === "en_cours").length };
}

export function atelierVue(s: Etat, aujourdhui: string): AtelierReponse {
  const vue = (i: InterventionAtelier): InterventionAtelier => ({
    ...i, typeLabel: TYPES_INTERVENTION[i.type], enRetard: i.statut === "en_cours" && !!i.sortiePrevue && i.sortiePrevue < aujourdhui,
    joursImmobilise: jEntre(i.entree, i.sortie ?? aujourdhui),
  });
  const toutes = s.atelier.map(vue);
  const mois = aujourdhui.slice(0, 7);
  return {
    ouvertes: toutes.filter((i) => i.statut === "en_cours"), terminees: toutes.filter((i) => i.statut !== "en_cours").sort((a, b) => (b.sortie ?? "").localeCompare(a.sortie ?? "")),
    types: TYPES_INTERVENTION, plaques: Array.from(new Set(s.chauffeurs.map((c) => c.plaque))).sort(),
    resume: { enCours: toutes.filter((i) => i.statut === "en_cours").length, enRetard: toutes.filter((i) => i.enRetard).length, coutMois: toutes.filter((i) => i.statut === "termine" && (i.sortie ?? "").startsWith(mois)).reduce((a, i) => a + (i.coutReel ?? 0), 0) },
  };
}

export function retoursVue(s: Etat): RetoursReponse {
  const noms: Record<string, string> = {}; s.chauffeurs.forEach((c) => { noms[c.id] = c.nom; });
  const retours = s.retours.map((r) => ({ ...r, typeLabel: TYPES_RETOUR[r.type] ?? r.type, motifLabel: MOTIFS_RETOUR[r.motif] ?? r.motif, statutLabel: STATUTS_RETOUR[r.statut], chauffeur: noms[r.chauffeurId] ?? "" }));
  return { retours, ouverts: retours.filter((r) => ["a_planifier", "planifie", "recupere"].includes(r.statut)).length, types: TYPES_RETOUR, motifs: MOTIFS_RETOUR, statuts: STATUTS_RETOUR, chauffeurs: s.chauffeurs.filter((c) => c.actif).map((c) => ({ id: c.id, nom: c.nom })) };
}

export function operationsDemo(s: Pick<Etat, "chauffeurs">, now: number): { atelier: InterventionAtelier[]; retours: RetourMarchandise[] } {
  const jour = (n: number) => jourDe(now + n * 86400000);
  const base = { sortie: null, atelier: "Garage Central Dakar", coutReel: null, km: null, par: "Mamadou Diallo", enRetard: false, joursImmobilise: null, typeLabel: "" };
  const ch6 = s.chauffeurs.find((c) => c.id === "CH-06")?.plaque ?? "DK-2290-KL", ch3 = s.chauffeurs.find((c) => c.id === "CH-03")?.plaque ?? "DK-3105-EF";
  const atelier: InterventionAtelier[] = [
    { ...base, id: "ATL-1", plaque: ch6, type: "reparation", description: "Boîte de vitesses : remplacement de l'embrayage", entree: jour(-3), sortiePrevue: jour(3), statut: "en_cours", coutEstime: 480000 },
    { ...base, id: "ATL-2", plaque: ch3, type: "entretien", description: "Vidange + filtres + freins avant", entree: jour(-22), sortiePrevue: jour(-20), sortie: jour(-20), statut: "termine", coutEstime: 150000, coutReel: 165000, km: 84200 },
  ];
  const r0 = { fichier: "", noteFin: "", tRecupere: null, reclamationId: "", typeLabel: "", motifLabel: "", statutLabel: "", chauffeur: "" };
  const cl = (i: number) => CLIENTS[i];
  const retours: RetourMarchandise[] = [
    { ...r0, id: "RET-1", expId: "", client: cl(3).nom, numCmd: "", type: "reprise", motif: "abime", description: "2 colis de tôle galvanisée abîmés à la livraison, à reprendre", statut: "a_planifier", datePrevue: null, chauffeurId: "", origine: "manuel", par: "Mamadou Diallo", at: new Date(now - 3600000 * 20).toISOString(), telephone: "77 555 02 13" },
    { ...r0, id: "RET-2", expId: "", client: cl(5).nom, numCmd: "", type: "echange", motif: "erreur", description: "Cornières 40x40 livrées à la place de 50x50 : reprendre et échanger", statut: "planifie", datePrevue: jour(0), chauffeurId: "CH-01", origine: "manuel", par: "Mamadou Diallo", at: new Date(now - 3600000 * 30).toISOString(), telephone: "77 555 02 15" },
    { ...r0, id: "RET-3", expId: "", client: cl(9).nom, numCmd: "", type: "retour_stock", motif: "refus", description: "Palette de ciment refusée par le client", statut: "termine", datePrevue: jour(-6), chauffeurId: "CH-02", origine: "manuel", par: "Mamadou Diallo", at: new Date(now - 86400000 * 7).toISOString(), tRecupere: new Date(now - 86400000 * 6).toISOString(), noteFin: "Remise en stock, avoir établi.", telephone: "77 555 02 19" },
  ];
  return { atelier, retours };
}
