import type { ApercuSauvegarde, JournalLigne, JournalReponse, ParamsPush, Sauvegarde, SauvegardesReponse } from "@/types/chauffeur";
import type { Etat } from "./etat";
import { iso, jourDe } from "./outils";

/** Version « démonstration » du module sécurité : journal, sauvegardes (simulées), réglages d'alertes téléphone. */

export const JOURNAL_LIBELLES: Record<string, string> = {
  addUser: "Utilisateur créé", updateUser: "Utilisateur modifié", deleteUser: "Utilisateur désactivé", updateChauffeurFlotte: "Chauffeur modifié", updateVehiculeFlotte: "Véhicule modifié",
  majDepenseFlotte: "Dépense enregistrée", supprimerDepenseFlotte: "Dépense supprimée", majIntervention: "Intervention atelier enregistrée", cloreIntervention: "Intervention atelier clôturée",
  appliquerPlanification: "Planification appliquée", creerRetour: "Retour créé", planifierRetour: "Retour planifié", majStatutRetour: "Retour clôturé ou annulé", majReclamation: "Réclamation traitée",
  annulerRdv: "Rendez-vous annulé", setParamsNotifications: "Réglages des messages clients", setParamsRapport: "Destinataires du rapport", setParamsPush: "Réglages des alertes téléphone",
  majDocumentFlotte: "Document de flotte modifié", majAccident: "Accident mis à jour", creerSauvegarde: "Sauvegarde manuelle", restaurerSauvegarde: "Restauration d'une feuille",
  replanifierLivraison: "Livraison replanifiée", updateSuiviLivraison: "Suivi de livraison modifié",
};
const SECRET = /token|pin|pass|mdp|secret|photo|signature|fichier|base64|image|twilio|webhook|topic|cle$|key$|^data/i;
const NOMS_ROLE: Record<string, string> = { admin: "admin", chef_flotte: "chef_flotte", coordinateur: "coordinateur" };

export function journaliserDemo(s: Etat, action: string, p: Record<string, unknown>, now: number) {
  const libelle = JOURNAL_LIBELLES[action];
  if (!libelle) return;
  const u = s.utilisateurs.find((x) => x.email.toLowerCase() === String(p.acteurEmail ?? "").toLowerCase());
  const cle = ["id", "expId", "plaque", "chauffeurId", "email", "numCmd", "nom", "feuille"].find((k) => p[k]);
  const detail = Object.entries(p).filter(([k, v]) => !["action", "acteurEmail", "acteurNom"].includes(k) && !SECRET.test(k) && v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k} = ${String(typeof v === "object" ? JSON.stringify(v) : v).slice(0, 90)}`).join(" ; ").slice(0, 400);
  s.journal.unshift({ at: iso(now), email: u?.email ?? String(p.acteurEmail ?? ""), nom: u?.nom ?? "", role: NOMS_ROLE[u?.role ?? ""] ?? u?.role ?? "", action, libelle, cible: cle ? String(p[cle]).slice(0, 80) : "", detail });
  if (s.journal.length > 500) s.journal.length = 500;
}

export function journalDemo(s: Etat, p: Record<string, string>): JournalReponse {
  const q = (p.q ?? "").toLowerCase();
  const lignes = s.journal.filter((l) => {
    const jour = jourDe(Date.parse(l.at));
    return (!p.dateDebut || jour >= p.dateDebut) && (!p.dateFin || jour <= p.dateFin) && (!p.email || l.email.toLowerCase() === p.email.toLowerCase()) && (!p.filtreAction || l.action === p.filtreAction)
      && (!q || `${l.libelle} ${l.cible} ${l.detail} ${l.nom}`.toLowerCase().includes(q));
  }).slice(0, 500);
  const users = new Map<string, string>(); const actions = new Map<string, string>();
  s.journal.forEach((l) => { users.set(l.email.toLowerCase(), l.nom || l.email); actions.set(l.action, l.libelle); });
  return { lignes, total: s.journal.length, tronque: false, utilisateurs: Array.from(users, ([email, nom]) => ({ email, nom })), actions: Array.from(actions, ([action, libelle]) => ({ action, libelle })) };
}

export function securiteDemo(now: number, noms: { admin: string; chef: string; coord: string }): { journal: JournalLigne[]; sauvegardes: Sauvegarde[]; push: Etat["push"] } {
  const h = (n: number) => iso(now - n * 3600000);
  const l = (n: number, nom: string, email: string, role: string, action: string, cible: string, detail: string): JournalLigne => ({ at: h(n), email, nom, role, action, libelle: JOURNAL_LIBELLES[action], cible, detail });
  const journal: JournalLigne[] = [
    l(2, noms.chef, "mamadou.diallo@demo.dmc", "chef_flotte", "majIntervention", "DK-2290-KL", "plaque = DK-2290-KL ; type = reparation ; description = Boîte de vitesses : remplacement de l'embrayage ; coutEstime = 480000"),
    l(5, noms.chef, "mamadou.diallo@demo.dmc", "chef_flotte", "planifierRetour", "RET-2", "id = RET-2 ; chauffeurId = CH-01"),
    l(26, noms.coord, "coordinateur@demo.dmc", "coordinateur", "appliquerPlanification", "", "date = demain ; reaffecter = false"),
    l(30, noms.chef, "mamadou.diallo@demo.dmc", "chef_flotte", "majDepenseFlotte", "DEP-31", "cible = vehicule ; ref = DK-3105-EF ; categorie = pneus ; montant = 210000"),
    l(52, noms.admin, "admin@demo.dmc", "admin", "updateUser", "agent.showroom@demo.dmc", "email = agent.showroom@demo.dmc ; role = agent_showroom ; actif = true"),
    l(75, noms.admin, "admin@demo.dmc", "admin", "setParamsNotifications", "", "canal = webhook ; auto = true"),
    l(100, noms.chef, "mamadou.diallo@demo.dmc", "chef_flotte", "majReclamation", "REC-1", "id = REC-1 ; statut = en_cours ; suite = Appel du client prévu"),
  ];
  const sauvegardes: Sauvegarde[] = Array.from({ length: 14 }, (_, i) => {
    const jour = jourDe(now - (i + (new Date(now).getUTCHours() >= 2 ? 0 : 1)) * 86400000);
    return { id: `BAK-${jour}`, nom: `DMC Livraisons — sauvegarde ${jour}`, type: "auto" as const, at: `${jour}T02:00:07.000Z`, url: "#" };
  });
  sauvegardes.splice(2, 0, { id: "BAK-M1", nom: `DMC Livraisons — copie manuelle ${jourDe(now - 3 * 86400000)} 16h20`, type: "manuelle", at: iso(now - 3 * 86400000), url: "#" });
  sauvegardes.sort((a, b) => b.at.localeCompare(a.at));
  return { journal, sauvegardes, push: { actif: false, topic: "", serveur: "https://ntfy.sh", contenu: "minimal", types: ["ACCIDENT", "GPS_COUPE", "VEHICULE", "DOCUMENT", "RECLAMATION", "ATELIER", "RESERVE", "SURCHARGE", "CARBURANT"] } };
}

export function sauvegardesDemo(s: Etat): SauvegardesReponse {
  return { sauvegardes: s.sauvegardes.slice(0, 60), garder: 14, quotidienneActive: true, derniereAuto: s.sauvegardes.find((x) => x.type === "auto")?.at ?? null };
}
export function apercuDemo(s: Etat, id: string): ApercuSauvegarde {
  const sauvegarde = s.sauvegardes.find((x) => x.id === id);
  if (!sauvegarde) throw new Error("Cette sauvegarde est introuvable (elle a peut-être été supprimée)");
  const n = (v: number, d: number) => Math.max(0, v - d);
  return { sauvegarde, feuilles: [
    { nom: "EXPEDITIONS", lignesSauvegarde: n(s.exps.length, 2), lignesActuelles: s.exps.length },
    { nom: "SUIVI_LIVRAISON_INTERNE", lignesSauvegarde: n(s.exps.length, 3), lignesActuelles: s.exps.length },
    { nom: "DEPENSES_FLOTTE", lignesSauvegarde: n(s.depenses.length, 1), lignesActuelles: s.depenses.length },
    { nom: "CLIENTS_LIVRAISON_INTERNE", lignesSauvegarde: s.clients.length, lignesActuelles: s.clients.length },
    { nom: "UTILISATEURS", lignesSauvegarde: s.utilisateurs.length, lignesActuelles: s.utilisateurs.length },
  ] };
}

const TYPES_PUSH: Record<string, string> = { GPS_COUPE: "GPS coupé", ARRET_PROLONGE: "Arrêt prolongé", TRAJET_LONG: "Trajet trop long", HORS_ZONE: "Hors zone", BATTERIE: "Batterie faible", JOURNEE_NON_DEMARREE: "Journée non démarrée",
  VEHICULE: "Problème véhicule", ENTRETIEN: "Entretien à prévoir", RESERVE: "Réserve client", AVIS_NEGATIF: "Avis négatif", KM_INCOHERENT: "Kilométrage incohérent", ACCIDENT: "Accident", SURCHARGE: "Surcharge",
  PROPRETE: "Propreté", KM_ECART: "Écart de kilométrage", DOCUMENT: "Document à renouveler", CARBURANT: "Carburant suspect", CHECKLIST: "Check-list départ", RDV: "Rendez-vous client", RECLAMATION: "Réclamation client",
  ATELIER: "Atelier", RETOUR: "Retour de marchandise" };
export function pushDemo(s: Etat, admin: boolean): ParamsPush {
  const p = s.push;
  return { actif: p.actif, configure: !!p.topic, serveur: p.serveur, topic: admin ? p.topic : p.topic ? `${p.topic.slice(0, 4)}…` : "", contenu: p.contenu, types: p.types,
    typesDisponibles: Object.entries(TYPES_PUSH).map(([type, libelle]) => ({ type, libelle })), peutModifier: admin };
}
export const TYPES_PUSH_VALIDES = Object.keys(TYPES_PUSH);
