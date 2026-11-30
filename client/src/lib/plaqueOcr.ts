/**
 * Lecture automatique d'une plaque d'immatriculation sur une photo (OCR dans le navigateur, Tesseract).
 * Chargé à la demande : la bibliothèque et ses données de langue ne sont téléchargées qu'au premier usage.
 * Le résultat est une SUGGESTION : l'agent doit toujours la vérifier avant de valider.
 */
export interface LecturePlaque {
  texte: string;
  confiance: number;
}

/** Garde les caractères d'une plaque (lettres, chiffres, tirets) en majuscules. */
function nettoyer(brut: string): string {
  return brut.toUpperCase().replace(/[^A-Z0-9 -]/g, " ").replace(/\s+/g, " ").trim();
}

/** Parmi les lignes lues, choisit celle qui ressemble le plus à une plaque (lettres ET chiffres, 5 à 12 caractères). */
function meilleureLigne(lignes: string[]): string {
  const candidates = lignes
    .map(nettoyer)
    .filter((l) => {
      const compact = l.replace(/[ -]/g, "");
      return compact.length >= 5 && compact.length <= 12 && /[A-Z]/.test(compact) && /\d/.test(compact);
    })
    .sort((a, b) => b.replace(/[ -]/g, "").length - a.replace(/[ -]/g, "").length);
  return candidates[0] ?? "";
}

export async function lirePlaque(photo: string): Promise<LecturePlaque | null> {
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    await worker.setParameters({
      tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789- ",
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    });
    const { data } = await worker.recognize(photo);
    const lignes = data.text.split("\n");
    const texte = meilleureLigne(lignes);
    return texte ? { texte, confiance: Math.round(data.confidence) } : null;
  } finally {
    await worker.terminate();
  }
}
