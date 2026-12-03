import type { CoutsInterne, CoutsSousTraitance, DepenseFlotte, MetriquesPilotage, PilotageReponse } from "@/types/chauffeur";
import { jourDe } from "./outils";
import type { Etat } from "./etat";

/** Version « démonstration » du calcul de pilotage : mêmes règles que le serveur, sur les données fictives. */

export const CATEGORIES_DEP: Record<string, string> = {
  entretien: "Entretien", reparation: "Réparation", pneus: "Pneus", assurance: "Assurance", salaire: "Salaire / primes", amortissement: "Amortissement / location du camion",
  peage: "Péages", sous_traitance: "Sous-traitance (transporteur)", autre: "Autre dépense",
};
const GROUPE: Record<string, "entretien" | "fixes" | "autres"> = { entretien: "entretien", reparation: "entretien", pneus: "entretien", assurance: "fixes", salaire: "fixes", amortissement: "fixes", peage: "autres", autre: "autres", sous_traitance: "autres" };

const jr = (v: string | null | undefined) => (v ? jourDe(Date.parse(v)) : "");
const norm = (s: string) => String(s || "").trim().toUpperCase();
const arr1 = (x: number) => Math.round(x * 10) / 10;
const div = (a: number, b: number, nd = 1) => (b > 0 ? Math.round((a / b) * nd) / nd : null);
const jEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const plusJ = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function montantPeriode(d: DepenseFlotte, debut: string, fin: string): number {
  if (!d.mensuel) return d.date >= debut && d.date <= fin ? d.montant : 0;
  const a = d.date > debut ? d.date : debut;
  const b = d.dateFin && d.dateFin < fin ? d.dateFin : fin;
  if (a > b) return 0;
  let tot = 0;
  for (let t = Date.parse(`${a}T00:00:00Z`); t <= Date.parse(`${b}T00:00:00Z`); t += 86400000) {
    const dt = new Date(t);
    tot += d.montant / new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  }
  return tot;
}

function couts(s: Etat, debut: string, fin: string): CoutsInterne {
  const dans = (d: string) => d >= debut && d <= fin;
  const plaqueDe: Record<string, string> = {};
  s.chauffeurs.forEach((c) => { plaqueDe[c.id] = norm(c.plaque); });
  type L = { plaque: string; carburant: number; entretien: number; fixes: number; autres: number; generaux: number; km: number; livraisons: number; tonnes: number };
  const lignes: Record<string, L> = {};
  const get = (p: string) => (lignes[p] ??= { plaque: p, carburant: 0, entretien: 0, fixes: 0, autres: 0, generaux: 0, km: 0, livraisons: 0, tonnes: 0 });
  s.chauffeurs.forEach((c) => get(norm(c.plaque)));
  s.pleins.forEach((x) => { if (dans(x.date)) get(norm(x.plaque)).carburant += x.montant; });
  s.exps.forEach((e) => {
    const m = e.mission;
    if (e.modeLivraison !== "interne" || !m || m.statut !== "livre" || !m.tLivre || !dans(jr(m.tLivre))) return;
    const p = plaqueDe[e.chauffeurFlotteId ?? ""];
    if (p) { const l = get(p); l.livraisons++; l.km += m.distReelKm ?? 0; }
  });
  s.chargements.forEach((x) => { if (x.type === "interne" && dans(x.date)) get(norm(x.plaque)).tonnes += x.tonnageT; });
  let generaux = 0, fixesSaisis = false;
  const cats: Record<string, number> = {};
  s.depenses.forEach((d) => {
    if (d.cible === "sous_traitant") return;
    const m = montantPeriode(d, debut, fin);
    if (m <= 0) return;
    cats[d.categorie] = (cats[d.categorie] ?? 0) + m;
    if (GROUPE[d.categorie] === "fixes") fixesSaisis = true;
    if (d.cible === "general") { generaux += m; return; }
    const p = d.cible === "vehicule" ? norm(d.ref) : plaqueDe[d.ref];
    if (!p) { generaux += m; return; }
    get(p)[GROUPE[d.categorie] ?? "autres"] += m;
  });
  const vs = Object.values(lignes);
  const totLiv = vs.reduce((a, v) => a + v.livraisons, 0);
  vs.forEach((v) => { v.generaux = generaux > 0 && totLiv > 0 ? (generaux * v.livraisons) / totLiv : 0; });
  const garde = vs.map((v) => ({ ...v, total: v.carburant + v.entretien + v.fixes + v.autres + v.generaux })).filter((v) => v.total > 0 || v.livraisons > 0).map((v) => ({
    plaque: v.plaque, carburant: Math.round(v.carburant), entretien: Math.round(v.entretien), fixes: Math.round(v.fixes), autres: Math.round(v.autres), generaux: Math.round(v.generaux), total: Math.round(v.total),
    km: Math.round(v.km), livraisons: v.livraisons, tonnes: arr1(v.tonnes), coutLivraison: div(v.total, v.livraisons), coutTonne: div(v.total, v.tonnes), coutKm: div(v.total, v.km),
  })).sort((a, b) => b.total - a.total);
  const sum = (k: "total" | "carburant" | "entretien" | "fixes" | "autres" | "generaux" | "livraisons" | "km" | "tonnes") => garde.reduce((a, v) => a + v[k], 0);
  const total = sum("total"), liv = sum("livraisons"), t = sum("tonnes"), km = sum("km");
  return { vehicules: garde, total, carburant: sum("carburant"), entretien: sum("entretien"), fixes: sum("fixes"), autres: sum("autres"), generaux: sum("generaux"), livraisons: liv, tonnes: arr1(t), km,
    coutLivraison: div(total, liv), coutTonne: div(total, t), coutKm: div(total, km), fixesSaisis, categories: Object.entries(cats).map(([k, m]) => ({ categorie: k, label: CATEGORIES_DEP[k] ?? k, montant: Math.round(m) })) };
}

function sousTraitance(s: Etat, debut: string, fin: string): CoutsSousTraitance {
  const dans = (d: string) => d >= debut && d <= fin;
  const T: Record<string, { transporteur: string; voyages: number; tonnes: number; livraisons: number; cout: number }> = {};
  const get = (n: string) => (T[norm(n)] ??= { transporteur: n.trim(), voyages: 0, tonnes: 0, livraisons: 0, cout: 0 });
  s.chargements.forEach((x) => { if (x.type === "sous_traitant" && dans(x.date)) { const o = get(x.transporteur); o.voyages++; o.tonnes += x.tonnageT; o.livraisons += x.nbLivraisons ?? 0; } });
  s.depenses.forEach((d) => { if (d.cible === "sous_traitant") { const m = montantPeriode(d, debut, fin); if (m > 0) get(d.ref).cout += m; } });
  const liste = Object.values(T).map((o) => ({ transporteur: o.transporteur, voyages: o.voyages, tonnes: arr1(o.tonnes), livraisons: o.livraisons, cout: Math.round(o.cout),
    coutVoyage: div(o.cout, o.voyages), coutTonne: div(o.cout, o.tonnes), coutLivraison: div(o.cout, o.livraisons) })).sort((a, b) => b.cout - a.cout);
  const sum = (k: "cout" | "tonnes" | "livraisons" | "voyages") => liste.reduce((a, v) => a + v[k], 0);
  const cout = sum("cout"), ton = sum("tonnes"), liv = sum("livraisons"), voy = sum("voyages");
  return { transporteurs: liste, cout, tonnes: arr1(ton), livraisons: liv, voyages: voy, coutTonne: div(cout, ton), coutLivraison: div(cout, liv), coutVoyage: div(cout, voy),
    sansPrix: liste.filter((x) => x.voyages > 0 && x.cout === 0).map((x) => x.transporteur) };
}

function metriques(s: Etat, debut: string, fin: string): MetriquesPilotage {
  const dans = (d: string) => d >= debut && d <= fin;
  const ms = s.exps.filter((e) => e.modeLivraison === "interne" && e.mission).map((e) => ({ e, m: e.mission! }))
    .filter(({ m }) => dans(jr(m.tLivre ?? m.tEchec)));
  const liv = ms.filter(({ m }) => m.statut === "livre"), ech = ms.filter(({ m }) => m.statut === "echec");
  const avis = liv.map(({ e }) => s.avis[e.id]?.note).filter((n): n is number => typeof n === "number");
  const it = couts(s, debut, fin), st = sousTraitance(s, debut, fin);
  const cap = s.chargements.filter((x) => x.type === "interne" && dans(x.date) && (x.capaciteT ?? 0) > 0);
  return {
    livrees: liv.length, echecs: ech.length, reussitePct: div(liv.length * 100, liv.length + ech.length, 10), sansBl: liv.filter(({ m }) => !m.blFileId).length,
    avisMoyen: avis.length ? arr1(avis.reduce((a, n) => a + n, 0) / avis.length) : null, nbAvis: avis.length, km: it.km,
    litres: arr1(s.pleins.filter((x) => dans(x.date)).reduce((a, x) => a + x.litres, 0)), carburant: it.carburant, coutTotal: it.total, coutLivraison: it.coutLivraison, coutTonne: it.coutTonne, tonnes: it.tonnes,
    remplissagePct: cap.length ? arr1((cap.reduce((a, x) => a + x.tonnageT, 0) / cap.reduce((a, x) => a + (x.capaciteT ?? 0), 0)) * 100) : null,
    accidents: s.accidents.filter((a) => dans(a.date)).length, reclamations: s.reclamations.filter((r) => dans(jr(r.at))).length,
    nonConformites: s.ncs.filter((n) => dans(jr(n.creeLe))).length, sousTraitanceCout: st.cout, sousTraitanceTonnes: st.tonnes,
  };
}

export function pilotageDemo(s: Etat, dateDebut: string, dateFin: string): PilotageReponse {
  let debut = dateDebut, fin = dateFin;
  if (jEntre(debut, fin) + 1 > 92) debut = plusJ(fin, -91);
  const nb = jEntre(debut, fin) + 1;
  const finPrec = plusJ(debut, -1), debutPrec = plusJ(finPrec, -(nb - 1));
  const it = couts(s, debut, fin), st = sousTraitance(s, debut, fin);
  const serie = Array.from({ length: nb }, (_, i) => {
    const j = plusJ(debut, i);
    const mj = s.exps.filter((e) => e.mission && jr(e.mission.tLivre ?? e.mission.tEchec) === j);
    return { date: j, livrees: mj.filter((e) => e.mission!.statut === "livre").length, echecs: mj.filter((e) => e.mission!.statut === "echec").length,
      carburant: Math.round(s.pleins.filter((x) => x.date === j).reduce((a, x) => a + x.montant, 0)) };
  });
  const aTraiter: PilotageReponse["aTraiter"] = [
    { id: "docs", label: "Documents expirés", n: s.documents.filter((d) => d.statut === "expire").length, page: "#/flotte/documents", gravite: "rouge" as const },
    { id: "docs2", label: "Documents à renouveler sous 30 jours", n: s.documents.filter((d) => d.statut === "bientot").length, page: "#/flotte/documents", gravite: "orange" as const },
    { id: "rec", label: "Réclamations clients à traiter", n: s.reclamations.filter((r) => r.statut !== "resolue").length, page: "#/flotte/reclamations", gravite: "rouge" as const },
    { id: "nc", label: "Non-conformités ouvertes", n: s.ncs.filter((n) => n.statut !== "cloturee").length, page: "#/non-conformites", gravite: "orange" as const },
    { id: "acc", label: "Accidents déclarés (période)", n: s.accidents.filter((a) => a.date >= debut && a.date <= fin).length, page: "#/flotte/accidents", gravite: "rouge" as const },
  ].filter((x) => x.n > 0);
  const notes: string[] = [];
  const cmp = (a: number | null, b: number | null, unite: string) => {
    if (a === null || b === null || a <= 0) return null;
    const e = Math.round(((b - a) / a) * 100);
    return { interne: a, sousTraitant: b, ecartPct: e, texte: `Par ${unite}, le sous-traitant coûte ${e === 0 ? "autant que" : `${Math.abs(e)} % ${e > 0 ? "de plus que" : "de moins que"}`} votre flotte.` };
  };
  if (!it.fixesSaisis) notes.push("Les coûts de la flotte interne sont incomplets : aucun salaire, assurance ni amortissement n'est saisi, seuls le carburant et les dépenses enregistrées sont comptés. La flotte paraît donc moins chère qu'elle ne l'est.");
  if (st.sansPrix.length) notes.push(`Aucun prix n'est saisi pour : ${st.sansPrix.join(", ")}.`);
  if (st.voyages === 0) notes.push("Aucun voyage de sous-traitant enregistré sur la période.");
  if (it.tonnes <= 0) notes.push("Aucun tonnage enregistré pour la flotte interne sur la période.");
  return { debut, fin, debutPrec, finPrec, jours: nb, actuel: metriques(s, debut, fin), precedent: metriques(s, debutPrec, finPrec), serie, aTraiter, couts: it, sousTraitance: st,
    comparaison: { parTonne: cmp(it.coutTonne, st.coutTonne, "tonne"), parLivraison: cmp(it.coutLivraison, st.coutLivraison, "livraison"), notes }, genereLe: new Date().toISOString() };
}
