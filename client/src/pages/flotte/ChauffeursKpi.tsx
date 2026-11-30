import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { BarreFiltres } from "@/components/FiltresPortee";
import { useFiltres } from "@/lib/useFiltres";
import { periodeDepuisPreset } from "@/lib/periode";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { KpiChauffeur } from "@/types/chauffeur";

function ton(score: number | null): string {
  if (score === null) return "bg-slate-100 text-slate-500";
  return score >= 80 ? "bg-green-100 text-green-800" : score >= 60 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800";
}
const pct = (v: number | null) => (v === null ? "—" : `${v} %`);

export default function ChauffeursKpiPage() {
  const { user } = useAuth();
  const f = useFiltres(periodeDepuisPreset("30"));
  const { data, isLoading, error } = useQuery({
    queryKey: ["kpi-chauffeurs", f.dateDebut, f.dateFin],
    queryFn: () => api.flotteSuivi.kpiChauffeurs(user!.email, f.dateDebut, f.dateFin),
    enabled: !!user,
  });

  return (
    <FlotteLayout subtitle="Notation des chauffeurs" rightSlot={<BarreFiltres f={f} />}>
      {isLoading && <div className="card p-6 text-center text-sm text-slate-500">Chargement…</div>}
      {error && <div className="card border-red-200 bg-red-50 p-6 text-sm text-red-700">{error instanceof Error ? error.message : "Erreur"}</div>}
      {data && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.chauffeurs.map((c) => <CarteChauffeur key={c.id} c={c} />)}
          </div>
          {data.chauffeurs.length === 0 && <p className="text-sm text-slate-500">Aucun chauffeur.</p>}

          <div className="card overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">Chauffeur</th>
                  <th className="px-3 py-2 text-center">Score</th>
                  <th className="px-3 py-2 text-center">Livrées</th>
                  <th className="px-3 py-2 text-center">Réussite</th>
                  <th className="px-3 py-2 text-center">À l'heure</th>
                  <th className="px-3 py-2 text-center">Détour moyen</th>
                  <th className="px-3 py-2 text-center">Hors zone</th>
                  <th className="px-3 py-2 text-center">Sans signature</th>
                  <th className="px-3 py-2 text-center">Satisfaction</th>
                  <th className="px-3 py-2 text-center">Km GPS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.chauffeurs.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">{c.nom}<div className="text-xs font-normal text-slate-500">{c.plaque}</div></td>
                    <td className="px-3 py-2 text-center"><span className={cn("rounded-full px-2 py-0.5 font-semibold", ton(c.score))}>{c.score ?? "—"}</span></td>
                    <td className="px-3 py-2 text-center">{c.livrees}/{c.livrees + c.echecs}</td>
                    <td className="px-3 py-2 text-center">{pct(c.tauxReussite)}</td>
                    <td className="px-3 py-2 text-center">{pct(c.ponctualite)}</td>
                    <td className="px-3 py-2 text-center">{c.detourMoyenPct === null ? "—" : `${c.detourMoyenPct > 0 ? "+" : ""}${c.detourMoyenPct} %`}</td>
                    <td className="px-3 py-2 text-center">{c.horsZone || "—"}</td>
                    <td className="px-3 py-2 text-center">{c.sansSignature || "—"}</td>
                    <td className="px-3 py-2 text-center">{c.satisfaction === null ? "—" : <>{c.satisfaction} <Star className="mb-0.5 inline h-3 w-3 fill-amber-400 text-amber-400" /> <span className="text-xs text-slate-400">({c.nbAvis})</span></>}</td>
                    <td className="px-3 py-2 text-center">{c.km || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            <strong>Comment est calculé le score (sur 100) :</strong> 30 pts taux de livraisons réussies · 25 pts livraisons faites à la date prévue · 20 pts détour par rapport au meilleur itinéraire (sans pénalité jusqu'à +10 %) ·
            15 pts livraisons faites dans la zone du client et signées · 10 pts contrôle du véhicule au départ chaque jour travaillé. La satisfaction des clients est affichée à part et n'entre pas dans le score.
            Le score n'apparaît qu'à partir d'une livraison terminée sur la période. Il aide à repérer qui accompagner : il ne remplace pas l'avis du responsable.
          </p>
        </div>
      )}
    </FlotteLayout>
  );
}

function CarteChauffeur({ c }: { c: KpiChauffeur }) {
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-semibold text-slate-900">{c.nom}</div>
          <div className="text-xs text-slate-500">{c.plaque} · {c.joursTravailles} jour(s) travaillé(s)</div>
        </div>
        <div className={cn("flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-full", ton(c.score))}>
          <span className="text-xl font-bold leading-none">{c.score ?? "—"}</span>
          <span className="text-[9px] uppercase">/ 100</span>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
        <div><dt className="text-slate-500">Livrées</dt><dd className="text-base font-semibold text-slate-900">{c.livrees}</dd></div>
        <div><dt className="text-slate-500">À l'heure</dt><dd className="text-base font-semibold text-slate-900">{pct(c.ponctualite)}</dd></div>
        <div><dt className="text-slate-500">Avis clients</dt><dd className="text-base font-semibold text-slate-900">{c.satisfaction ?? "—"}</dd></div>
      </dl>
    </div>
  );
}
