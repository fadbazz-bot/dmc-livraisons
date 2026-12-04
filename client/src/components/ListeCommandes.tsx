import { useState } from "react";
import { splitNumCmd } from "@/lib/commandes";
import { cn } from "@/lib/cn";

/**
 * Affiche le(s) N° de commande d'une livraison.
 * Une seule commande : le N° tel quel. Plusieurs : « 14 commandes » + les premières, le reste se déplie au clic.
 */
export function ListeCommandes({
  valeur,
  apercu = 2,
  className,
}: {
  valeur: string | null | undefined;
  /** Nombre de N° visibles avant « + N » */
  apercu?: number;
  className?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const liste = splitNumCmd(valeur);
  if (liste.length === 0) return <span className={className}>—</span>;
  if (liste.length === 1) return <span className={cn("num", className)}>{liste[0]}</span>;
  const visibles = ouvert ? liste : liste.slice(0, apercu);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-2 gap-y-1", className)}>
      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-700">{liste.length} commandes</span>
      {visibles.map((n) => (
        <span key={n} className="num">{n}</span>
      ))}
      {liste.length > apercu && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setOuvert((o) => !o); }}
          className="text-xs font-medium text-brand-700 hover:underline"
        >
          {ouvert ? "Réduire" : `+ ${liste.length - apercu}`}
        </button>
      )}
    </span>
  );
}
