import { useState } from "react";
import { Loader2, Route as RouteIcon } from "lucide-react";
import { api } from "@/api/appsScript";
import type { TourneeOptimale } from "@/types/chauffeur";

/** Ordre conseillé des livraisons restantes (Google Maps, sans trafic en direct : à titre indicatif). */
export function TourneeCard({ email }: { email: string }) {
  const [res, setRes] = useState<TourneeOptimale | null>(null);
  const [charge, setCharge] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function calculer() {
    setCharge(true);
    setErreur(null);
    try {
      setRes(await api.chauffeur.tournee(email));
    } catch (e) {
      setErreur(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
    } finally {
      setCharge(false);
    }
  }

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
          <RouteIcon className="h-4 w-4 text-slate-500" /> Ordre conseillé des livraisons
        </div>
        <button className="btn-outline" onClick={calculer} disabled={charge}>
          {charge ? <Loader2 className="h-4 w-4 animate-spin" /> : res ? "Recalculer" : "Calculer"}
        </button>
      </div>
      {erreur && <p className="mt-2 text-sm text-red-700">{erreur}</p>}
      {res?.message && <p className="mt-2 text-sm text-slate-600">{res.message}</p>}
      {res && !res.message && (
        <div className="mt-3 space-y-2">
          <ol className="space-y-1.5">
            {res.ordre.map((o, i) => (
              <li key={o.expId} className="flex items-center gap-3 text-sm">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-slate-900">{o.client}</span>
                {o.kmEtape != null && <span className="text-xs text-slate-500">{o.kmEtape} km · {o.minEtape} min</span>}
              </li>
            ))}
          </ol>
          {res.kmOptimal !== undefined && (
            <p className="rounded bg-green-50 p-2 text-xs text-green-900">
              Tournée : {res.kmOptimal} km, environ {res.minOptimal} min.
              {(res.gainKm ?? 0) > 0.5 && ` Cet ordre évite ${res.gainKm} km (${res.gainMin} min) par rapport à l'ordre actuel.`}
              {" "}Estimation sans trafic en direct.
            </p>
          )}
          {!!res.nonLocalisees && <p className="text-xs text-slate-500">{res.nonLocalisees} livraison(s) sans adresse GPS connue : placées en fin de liste.</p>}
        </div>
      )}
    </div>
  );
}
