import { useState } from "react";
import { FlaskConical, LogOut, RotateCcw } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { COMPTES_DEMO, cleDepuisSession } from "@/demo/comptes";
import { queryClient } from "@/lib/queryClient";

/**
 * Bandeau du mode démo : rappelle que les données sont fictives, permet de changer de profil en un clic
 * (pour montrer chaque écran pendant la présentation), de remettre la démo à zéro et d'en sortir.
 */
export function DemoBanner() {
  const { user, demo, changerCompteDemo, quitterDemo } = useAuth();
  const [occupe, setOccupe] = useState(false);
  if (!demo || !user) return null;
  const cle = cleDepuisSession(user.email);

  async function reinitialiser() {
    if (!window.confirm("Remettre la démo à zéro ? Les saisies faites pendant la démo seront effacées.")) return;
    setOccupe(true);
    try {
      const { reinitialiserDemo } = await import("@/demo/serveur");
      reinitialiserDemo();
      queryClient.clear();
      changerCompteDemo(cle);
    } finally {
      setOccupe(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-amber-300 bg-amber-100 px-3 py-1.5 text-amber-950 sm:px-4" role="status">
      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
        <FlaskConical className="h-4 w-4" aria-hidden /> Mode démo
      </span>
      <span className="hidden text-xs md:inline">Données fictives : rien n'est enregistré dans la vraie application.</span>
      <div className="ml-auto flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs">
          <span className="hidden sm:inline">Voir en tant que</span>
          <select
            value={cle}
            onChange={(e) => changerCompteDemo(e.target.value)}
            className="rounded-md border border-amber-400 bg-white px-2 py-1 text-xs font-medium text-slate-900"
            aria-label="Changer de profil de démonstration"
          >
            {COMPTES_DEMO.map((c) => (
              <option key={c.cle} value={c.cle}>{c.libelle} — {c.utilisateur.nom}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={reinitialiser} disabled={occupe} className="flex items-center gap-1 rounded-md border border-amber-400 bg-white px-2 py-1 text-xs font-medium hover:bg-amber-50" title="Remettre la démo à zéro">
          <RotateCcw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Réinitialiser</span>
        </button>
        <button type="button" onClick={quitterDemo} className="flex items-center gap-1 rounded-md bg-amber-900 px-2 py-1 text-xs font-medium text-white hover:bg-amber-950">
          <LogOut className="h-3.5 w-3.5" /> Quitter
        </button>
      </div>
    </div>
  );
}
