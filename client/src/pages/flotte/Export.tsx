import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Loader2 } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { nomMois, telechargerExportMensuel } from "@/lib/exportExcel";

const moisCourant = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Africa/Dakar" }).substring(0, 7);
const n = (v: number | null | undefined, suffixe = "") => (v === null || v === undefined ? "—" : `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}${suffixe}`);

export default function ExportPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [mois, setMois] = useState(moisCourant());
  const [export_, setExport] = useState(false);
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-export", mois], queryFn: () => api.flotteSuivi.exportMensuel(user!.email, mois), enabled: !!user && /^\d{4}-\d{2}$/.test(mois), staleTime: 60000 });

  async function telecharger() {
    if (!data) return;
    setExport(true);
    try { await telechargerExportMensuel(data); toast.success("Fichier Excel téléchargé"); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Impossible de créer le fichier"); }
    finally { setExport(false); }
  }

  return (
    <FlotteLayout subtitle="Export Excel mensuel pour la direction">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="ex-m">Mois</label><input id="ex-m" type="month" className="input" value={mois} max={moisCourant()} onChange={(e) => setMois(e.target.value)} /></div>
        <button className="btn-primary gap-2" onClick={telecharger} disabled={!data || export_}>
          {export_ ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Télécharger le fichier Excel
        </button>
        <p className="max-w-xl text-sm text-slate-600">Un classeur avec une feuille par sujet : synthèse, chauffeurs, véhicules, chargements, sous-traitants, carburant à vérifier et accidents.</p>
      </div>
      {isLoading && <p className="text-sm text-slate-500">Calcul du mois…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      {data && (
        <>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700"><FileSpreadsheet className="h-4 w-4" /> Aperçu — {nomMois(data.mois)}</h2>
          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            {([["Livrées", n(data.synthese.livrees)], ["Impossibles", n(data.synthese.echecs)], ["Km parcourus", n(data.synthese.km)], ["Heures sup.", n(data.synthese.heuresSup, " h")],
              ["Tonnage", n(data.synthese.tonnageT, " t")], ["Remplissage", n(data.synthese.tauxRemplissagePct, " %")], ["Carburant", n(data.synthese.carburantFcfa, " FCFA")], ["Accidents", n(data.synthese.accidents)]] as const).map(([l, v]) => (
              <div key={l} className="card p-3 text-center"><div className="text-xl font-semibold text-slate-900">{v}</div><div className="text-xs text-slate-500">{l}</div></div>
            ))}
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2">Chauffeur</th><th className="px-3 py-2">Jours</th><th className="px-3 py-2">Heures sup.</th><th className="px-3 py-2">Km</th><th className="px-3 py-2">Livrées</th><th className="px-3 py-2">Échecs</th>
                <th className="px-3 py-2">Remplissage</th><th className="px-3 py-2">Carburant</th><th className="px-3 py-2">Accidents</th>
              </tr></thead>
              <tbody>
                {data.chauffeurs.map((c) => (
                  <tr key={String(c.nom)} className="border-b border-slate-100">
                    <td className="px-3 py-2 font-medium">{c.nom}<div className="text-xs text-slate-500">{c.plaque}</div></td>
                    <td className="px-3 py-2">{n(c.joursTravailles as number)}</td><td className="px-3 py-2">{n(c.heuresSup as number, " h")}</td><td className="px-3 py-2">{n(c.kmGps as number)}</td>
                    <td className="px-3 py-2">{n(c.livrees as number)}</td><td className="px-3 py-2">{n(c.echecs as number)}</td><td className="px-3 py-2">{n(c.tauxRemplissagePct as number | null, " %")}</td>
                    <td className="px-3 py-2">{n(c.litres as number, " L")}</td><td className="px-3 py-2">{n(c.accidents as number)}</td>
                  </tr>
                ))}
                {data.chauffeurs.length === 0 && <tr><td colSpan={9} className="px-3 py-8 text-center text-slate-500">Aucune donnée pour ce mois.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </FlotteLayout>
  );
}
