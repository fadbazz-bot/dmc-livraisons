import type { ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/cn";

type Ton = "neutre" | "rouge" | "orange" | "vert";

const TON: Record<Ton, string> = {
  neutre: "border-line bg-white text-slate-900",
  rouge: "border-red-300 bg-white text-red-800",
  orange: "border-amber-300 bg-white text-amber-900",
  vert: "border-line bg-white text-emerald-800",
};

/** Compteur cliquable : un chiffre, un libellé. Sert de filtre (onClick) ou de lien (href). */
export function Tuile({
  valeur, libelle, ton = "neutre", actif, onClick, href, sous,
}: { valeur: ReactNode; libelle: string; ton?: Ton; actif?: boolean; onClick?: () => void; href?: string; sous?: string }) {
  const classes = cn(
    "card flex min-h-[84px] flex-col justify-center px-4 py-3 text-left transition-colors hover:border-slate-400",
    TON[ton],
    actif && "ring-2 ring-brand-600 border-brand-600",
  );
  const contenu = (
    <>
      <span className="font-titre text-3xl font-bold leading-none tabular-nums">{valeur}</span>
      <span className="mt-1.5 text-sm font-medium text-slate-600">{libelle}</span>
      {sous && <span className="text-xs text-slate-500">{sous}</span>}
    </>
  );
  if (href) return <Link href={href} className={classes}>{contenu}</Link>;
  return <button type="button" onClick={onClick} aria-pressed={actif} className={classes}>{contenu}</button>;
}

export function RangeeTuiles({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>;
}
