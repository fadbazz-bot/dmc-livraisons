/**
 * Plusieurs N° de commande (CV-MC…) par demande : stockés « A / B / C ».
 * Mêmes règles que le serveur (Code.gs : cmdNormaliser_, cmdCle_) — le serveur reste l'autorité.
 */

/** Découpe « CV-MC123 / CV-MC456 » en tableau de N° propres. */
export function splitNumCmd(str: string | null | undefined): string[] {
  return String(str ?? "")
    .split(/[/,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Clé de comparaison : majuscules, lettres et chiffres seulement (CV-MC123 = CVMC123). */
export function cleCmd(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Met un N° en forme : majuscules, sans espace. */
export function formaterCmd(s: string): string {
  return s.toUpperCase().replace(/\s+/g, "");
}

export type ResultatAjout = { ok: true; liste: string[] } | { ok: false; erreur: string };

/** Ajoute un ou plusieurs N° (collés en vrac, séparés par / , ; ou retour ligne) à la liste, en refusant les doublons. */
export function ajouterCmd(liste: string[], saisie: string): ResultatAjout {
  const nouveaux = splitNumCmd(saisie).map(formaterCmd);
  if (nouveaux.length === 0) return { ok: false, erreur: "Saisis un numéro de commande." };
  const cles = new Set(liste.map(cleCmd));
  const out = [...liste];
  for (const n of nouveaux) {
    if (cleCmd(n).length < 4) return { ok: false, erreur: `« ${n} » n'est pas un numéro de commande valide.` };
    if (cles.has(cleCmd(n))) return { ok: false, erreur: `${n} est déjà dans la liste.` };
    cles.add(cleCmd(n));
    out.push(n);
  }
  return { ok: true, liste: out };
}
