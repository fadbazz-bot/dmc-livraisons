import { PackageCheck, PackageX } from "lucide-react";
import { cn } from "@/lib/cn";

interface Props {
  /** Toutes les commandes de la livraison */
  commandes: string[];
  /** Commandes cochées */
  selection: Set<string>;
  onChange: (s: Set<string>) => void;
  /** « Commandes effectivement chargées sur ce véhicule » */
  titre: string;
  /** Message affiché quand certaines commandes sont décochées */
  avertissement?: (nbDecochees: number) => string;
}

/**
 * Liste de cases à cocher : quelles commandes de la livraison sont concernées par cette validation
 * (chargées au magasin, sorties au poste de garde, livrées chez le client).
 * Affichée seulement quand la livraison regroupe plusieurs commandes.
 */
export function ChoixCommandes({ commandes, selection, onChange, titre, avertissement }: Props) {
  const tout = selection.size === commandes.length;
  const nbDecochees = commandes.length - selection.size;
  function basculer(c: string) {
    const next = new Set(selection);
    if (next.has(c)) next.delete(c);
    else next.add(c);
    onChange(next);
  }
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label className="label mb-0">{titre}</label>
        <button
          type="button"
          onClick={() => onChange(tout ? new Set() : new Set(commandes))}
          className="text-xs font-medium text-brand-700 hover:underline"
        >
          {tout ? "Tout décocher" : "Tout sélectionner"}
        </button>
      </div>
      <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
        {commandes.map((c) => {
          const coche = selection.has(c);
          return (
            <label
              key={c}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm transition-colors",
                coche ? "bg-emerald-50" : "bg-white hover:bg-slate-50",
              )}
            >
              <input
                type="checkbox"
                checked={coche}
                onChange={() => basculer(c)}
                className="h-4 w-4 rounded border-slate-300 text-brand-900 focus:ring-brand-400"
              />
              <span className="num flex-1 font-mono">{c}</span>
              {coche ? (
                <PackageCheck className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <PackageX className="h-4 w-4 shrink-0 text-slate-300" />
              )}
            </label>
          );
        })}
      </div>
      {nbDecochees > 0 && avertissement && (
        <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-700">
          {avertissement(nbDecochees)}
        </p>
      )}
    </div>
  );
}
