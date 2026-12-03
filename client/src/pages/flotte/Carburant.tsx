import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Fuel } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { BarreFiltres } from "@/components/FiltresPortee";
import { useAuth } from "@/lib/auth";
import { useFiltres } from "@/lib/useFiltres";
import { periodeDepuisPreset } from "@/lib/periode";
import { cn } from "@/lib/cn";

const dateFr = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
const nb = (v: number | null, s = "") => (v === null ? "—" : `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}${s}`);

export default function CarburantPage() {
  const { user } = useAuth();
  const f = useFiltres(periodeDepuisPreset("30"));
  const [seulement, setSeulement] = useState(true);
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-carburant", f.dateDebut, f.dateFin], queryFn: () => api.flotteSuivi.anomaliesCarburant(user!.email, f.dateDebut, f.dateFin), enabled: !!user });
  const liste = (data?.pleins ?? []).filter((p) => !seulement || p.flags.length > 0);

  return (
    <FlotteLayout subtitle="Pleins suspects : consommation, prix, kilométrage" rightSlot={<BarreFiltres f={f} />}>
      <p className="mb-4 max-w-3xl text-sm text-slate-600">
        La consommation de chaque plein est calculée entre deux pleins (litres ÷ km parcourus) et comparée à l'habitude du camion. Un plein est signalé s'il dépasse l'habitude de plus de <strong>{data?.seuilPct ?? 30} %</strong>,
        si des litres sont achetés sans kilomètres parcourus, si deux pleins ont lieu à moins de 6 h, ou si le prix du litre est inhabituel{data?.prixRefL ? ` (prix habituel : ${data.prixRefL} FCFA/L)` : ""}.
        Une alerte part au responsable dès l'enregistrement d'un plein suspect.
      </p>
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      {data && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {data.camions.map((c) => (
              <div key={c.plaque} className={cn("card p-3", c.anomalies > 0 && "border-amber-300")}>
                <div className="flex items-center justify-between"><span className="flex items-center gap-1.5 font-semibold text-slate-900"><Fuel className="h-4 w-4 text-slate-400" />{c.plaque}</span>
                  {c.anomalies > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{c.anomalies} à vérifier</span>}</div>
                <div className="mt-1 text-sm text-slate-600">{nb(c.consoMoy, " L/100 km")} · {nb(c.litres, " L")}</div>
                <div className="text-xs text-slate-500">{c.pleins} plein{c.pleins > 1 ? "s" : ""} · {nb(c.montant, " FCFA")}</div>
              </div>
            ))}
            {data.camions.length === 0 && <p className="text-sm text-slate-500">Aucun plein sur cette période.</p>}
          </div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-700"><AlertTriangle className="h-4 w-4 text-amber-600" /> {data.anomalies} plein{data.anomalies > 1 ? "s" : ""} à vérifier sur la période</h2>
            <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={seulement} onChange={(e) => setSeulement(e.target.checked)} /> Seulement les pleins suspects</label>
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2">Date</th><th className="px-3 py-2">Camion</th><th className="px-3 py-2">Litres</th><th className="px-3 py-2">Montant</th><th className="px-3 py-2">Km</th><th className="px-3 py-2">Consommation</th><th className="px-3 py-2">À vérifier</th>
              </tr></thead>
              <tbody>
                {liste.map((p) => (
                  <tr key={p.id} className={cn("border-b border-slate-100 align-top", p.flags.length > 0 && "bg-amber-50/50")}>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{dateFr(p.at)}</td>
                    <td className="px-3 py-2 font-medium">{p.plaque}<div className="text-xs font-normal text-slate-500">{p.chauffeur}</div></td>
                    <td className="px-3 py-2">{nb(p.litres, " L")}</td>
                    <td className="px-3 py-2">{nb(p.montant, " FCFA")}{p.prixL && <div className="text-xs text-slate-500">{p.prixL} FCFA/L</div>}</td>
                    <td className="px-3 py-2">{nb(p.km)}{p.kmDepuis !== null && <div className="text-xs text-slate-500">+{p.kmDepuis} km</div>}</td>
                    <td className="px-3 py-2">{p.conso === null ? "—" : <><span className={cn("font-semibold", p.flags.includes("conso_elevee") && "text-red-700")}>{p.conso} L/100</span>{p.refConso !== null && <div className="text-xs text-slate-500">habituel {p.refConso} ({p.ecartPct! > 0 ? "+" : ""}{p.ecartPct} %)</div>}</>}</td>
                    <td className="px-3 py-2">{p.flags.length ? <div className="flex flex-wrap gap-1">{p.flags.map((fl) => <span key={fl} className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">{data.libelles[fl]}</span>)}</div> : <span className="text-slate-300">—</span>}</td>
                  </tr>
                ))}
                {liste.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-500">Rien à signaler sur cette période.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </FlotteLayout>
  );
}
