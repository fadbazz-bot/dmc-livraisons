import { FlaskConical } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { COMPTES_DEMO } from "@/demo/comptes";
import { cn } from "@/lib/cn";

/** Choix du profil de démonstration (page de connexion). Aucune donnée réelle : tout est fictif et reste dans le navigateur. */
export function DemoPicker({ ouvert }: { ouvert: boolean }) {
  const { entrerDemo, demo } = useAuth();
  return (
    <section className={cn("mt-8 rounded-ctl border border-amber-300 bg-amber-50 p-4", ouvert && "ring-1 ring-amber-400")} aria-labelledby="demo-titre">
      <h2 id="demo-titre" className="flex items-center gap-2 text-sm font-semibold text-amber-950">
        <FlaskConical className="h-4 w-4" aria-hidden /> Mode démo
      </h2>
      <p className="mt-1 text-xs text-amber-900">
        {demo
          ? "Choisis un profil pour continuer la présentation."
          : "Pour présenter l'application : données fictives, sans connexion et sans aucun lien avec les vraies données."}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {COMPTES_DEMO.map((c) => (
          <button
            key={c.cle}
            type="button"
            onClick={() => entrerDemo(c.cle)}
            title={c.description}
            className="rounded-md border border-amber-300 bg-white px-2.5 py-2 text-left transition-colors hover:border-amber-500 hover:bg-amber-100"
          >
            <span className="block text-[13px] font-semibold text-slate-900">{c.libelle}</span>
            <span className="block truncate text-[11px] text-slate-500">{c.utilisateur.nom}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
