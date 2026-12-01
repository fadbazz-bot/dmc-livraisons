/**
 * File d'attente hors ligne du chauffeur (IndexedDB).
 * Chaque clic (récupéré, arrivé, livré…) est gardé sur l'appareil avec sa position et son heure réelle,
 * puis envoyé dès que le réseau revient — sans jamais être envoyé deux fois (clientId).
 */
import type { ActionChauffeur } from "@/types/chauffeur";
import { ApiError } from "@/api/appsScript";

import { demoActif } from "@/demo/mode";

/** La file hors ligne de la démo est séparée : une action de démonstration ne part jamais vers le vrai serveur. */
const nomBase = () => (demoActif() ? "dmc-chauffeur-demo" : "dmc-chauffeur");
const FILE = "file";
const REFUS = "refus";

export interface Refus {
  id: string;
  libelle: string;
  message: string;
  at: number;
}

function ouvrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(nomBase(), 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(FILE)) db.createObjectStore(FILE, { keyPath: "clientId" });
      if (!db.objectStoreNames.contains(REFUS)) db.createObjectStore(REFUS, { keyPath: "id" });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await ouvrir();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = f(t.objectStore(store));
    t.oncomplete = () => { db.close(); resolve(req.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export async function lireFile(): Promise<ActionChauffeur[]> {
  const l = await tx<ActionChauffeur[]>(FILE, "readonly", (s) => s.getAll());
  return l.sort((a, b) => a.clientTs - b.clientTs);
}
export const ajouterFile = (a: ActionChauffeur) => tx(FILE, "readwrite", (s) => s.put(a));
const retirerFile = (id: string) => tx(FILE, "readwrite", (s) => s.delete(id));
export const lireRefus = () => tx<Refus[]>(REFUS, "readonly", (s) => s.getAll());
export const effacerRefus = (id: string) => tx(REFUS, "readwrite", (s) => s.delete(id));
const ajouterRefus = (r: Refus) => tx(REFUS, "readwrite", (s) => s.put(r));

/** Une erreur « réseau » (ou réponse illisible d'Apps Script) se réessaie ; une réponse métier est définitive. */
export function estErreurReseau(e: unknown): boolean {
  if (e instanceof ApiError) return /Réponse non-JSON/.test(e.message);
  return true;
}

let enCours = false;

/** Envoie la file dans l'ordre. S'arrête au premier échec réseau. Retourne le nombre d'actions envoyées. */
export async function viderFile(envoyer: (a: ActionChauffeur) => Promise<unknown>): Promise<{ envoyees: number; restantes: number }> {
  if (enCours) return { envoyees: 0, restantes: (await lireFile()).length };
  enCours = true;
  let envoyees = 0;
  try {
    for (const a of await lireFile()) {
      try {
        await envoyer(a);
        await retirerFile(a.clientId);
        envoyees++;
      } catch (e) {
        if (estErreurReseau(e)) break;
        await ajouterRefus({
          id: a.clientId,
          libelle: a.libelle,
          message: (e instanceof Error ? e.message : String(e)).replace(/^\[[^\]]+\]\s*/, ""),
          at: Date.now(),
        });
        await retirerFile(a.clientId);
      }
    }
  } finally {
    enCours = false;
  }
  return { envoyees, restantes: (await lireFile()).length };
}
