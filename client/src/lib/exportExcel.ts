import type { ExportMensuel } from "@/types/chauffeur";

type Ligne = Record<string, string | number | null>;

const COL_CHAUFFEURS: Record<string, string> = {
  nom: "Chauffeur", plaque: "Camion", joursTravailles: "Jours travaillés", heures: "Heures", heuresSup: "Heures sup.", kmGps: "Km (GPS)", prevues: "Livraisons prévues", livrees: "Livrées",
  echecs: "Échecs", reserves: "Avec réserve", sansBl: "Sans BL", tonnageT: "Tonnage (t)", tauxRemplissagePct: "Remplissage (%)", litres: "Carburant (L)", carburantFcfa: "Carburant (FCFA)",
  anomaliesCarburant: "Anomalies carburant", controlesDepart: "Contrôles départ", controlesRetour: "Contrôles retour", camionSale: "Camion sale", checklistKo: "Check-list à vérifier", accidents: "Accidents",
};
const COL_VEHICULES: Record<string, string> = {
  plaque: "Camion", libelle: "Désignation", capaciteT: "Charge utile (t)", chauffeurs: "Chauffeur(s)", kmGps: "Km (GPS)", kmCompteur: "Km (compteur)", litres: "Carburant (L)", montant: "Carburant (FCFA)",
  consoL100: "L/100 km", coutKm: "FCFA/km", entretien: "Entretien", controles: "Contrôles", anomalies: "Anomalies signalées",
};
const COL_ST: Record<string, string> = { transporteur: "Transporteur", voyages: "Voyages", tonnageT: "Tonnage (t)", tauxRemplissagePct: "Remplissage (%)", camions: "Camions" };
const COL_CARB: Record<string, string> = { date: "Date", plaque: "Camion", chauffeur: "Chauffeur", litres: "Litres", montant: "Montant (FCFA)", km: "Km", conso: "L/100 km", refConso: "Référence L/100 km", anomalies: "Anomalie(s)" };

function feuille(XLSX: typeof import("xlsx"), lignes: Ligne[], colonnes: Record<string, string>) {
  const cles = Object.keys(colonnes);
  const data = lignes.map((l) => Object.fromEntries(cles.map((k) => [colonnes[k], l[k] ?? ""])));
  const ws = XLSX.utils.json_to_sheet(data, { header: cles.map((k) => colonnes[k]) });
  ws["!cols"] = cles.map((k) => ({ wch: Math.max(colonnes[k].length + 2, ...lignes.map((l) => String(l[k] ?? "").length + 2), 8) }));
  return ws;
}

export const nomMois = (mois: string) => new Date(`${mois}-01T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

/** Construit le classeur Excel du mois (chargé à la demande pour ne pas alourdir l'application). */
export async function telechargerExportMensuel(d: ExportMensuel): Promise<void> {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const s = d.synthese;
  const synth: [string, string | number][] = [
    ["Période", nomMois(d.mois)], ["Livraisons effectuées", s.livrees], ["Livraisons impossibles", s.echecs], ["Livraisons avec réserve", s.reserves], ["Km parcourus (GPS)", s.km],
    ["Heures supplémentaires", s.heuresSup], ["Tonnage chargé (t)", s.tonnageT], ["Taux de remplissage moyen (%)", s.tauxRemplissagePct ?? "—"], ["Carburant (L)", s.litres], ["Carburant (FCFA)", s.carburantFcfa],
    ["Anomalies carburant", s.anomaliesCarburant], ["Accidents", s.accidents],
  ];
  XLSX.utils.book_append_sheet(wb, Object.assign(XLSX.utils.aoa_to_sheet([["DMC Livraisons — synthèse mensuelle"], [], ...synth]), { "!cols": [{ wch: 34 }, { wch: 22 }] }), "Synthèse");
  XLSX.utils.book_append_sheet(wb, feuille(XLSX, d.chauffeurs, COL_CHAUFFEURS), "Chauffeurs");
  XLSX.utils.book_append_sheet(wb, feuille(XLSX, d.vehicules, COL_VEHICULES), "Véhicules");
  XLSX.utils.book_append_sheet(wb, feuille(XLSX, d.chargements.map((c) => ({
    date: c.date, plaque: c.plaque, type: c.type === "interne" ? "DMC" : "Sous-traitant", transporteur: c.transporteur, chauffeur: c.chauffeur, capaciteT: c.capaciteT, tonnageT: c.tonnageT, tauxPct: c.tauxPct, nbLivraisons: c.nbLivraisons,
  })), { date: "Date", plaque: "Camion", type: "Type", transporteur: "Transporteur", chauffeur: "Chauffeur", capaciteT: "Capacité (t)", tonnageT: "Chargé (t)", tauxPct: "Remplissage (%)", nbLivraisons: "Livraisons" }), "Chargements");
  XLSX.utils.book_append_sheet(wb, feuille(XLSX, d.sousTraitants, COL_ST), "Sous-traitants");
  XLSX.utils.book_append_sheet(wb, feuille(XLSX, d.anomaliesCarburant, COL_CARB), "Carburant à vérifier");
  XLSX.utils.book_append_sheet(wb, feuille(XLSX, d.accidents.map((a) => ({
    date: a.date, plaque: a.plaque, chauffeur: a.chauffeur, gravite: a.gravite, description: a.description, adresse: a.adresse, statut: a.statut,
  })), { date: "Date", plaque: "Camion", chauffeur: "Chauffeur", gravite: "Gravité", description: "Description", adresse: "Lieu", statut: "Statut" }), "Accidents");
  XLSX.writeFile(wb, `DMC_Flotte_${d.mois}.xlsx`);
}
