import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Mail, Send } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { ControleResume, LigneRapportChauffeur } from "@/types/chauffeur";

const hh = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" }) : "");
const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Africa/Dakar" });
const PROPRETE: Record<string, string> = { propre: "Propre", correcte: "Correcte", sale: "Sale" };

function Tuile({ titre, valeur, sous, alerte }: { titre: string; valeur: string; sous?: string; alerte?: boolean }) {
  return (
    <div className={cn("card p-3 text-center", alerte && "border-red-200 bg-red-50")}>
      <div className={cn("text-2xl font-semibold", alerte ? "text-red-700" : "text-slate-900")}>{valeur}</div>
      <div className="text-xs text-slate-500">{titre}</div>
      {sous && <div className="text-[11px] text-slate-400">{sous}</div>}
    </div>
  );
}

function Controle({ c }: { c: ControleResume }) {
  if (!c.fait) return <span className="text-red-700">non fait</span>;
  return (
    <span>
      {c.heure} · {c.km?.toLocaleString("fr-FR")} km
      {c.proprete && <span className={cn("ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold", c.proprete === "sale" ? "bg-red-100 text-red-800" : c.proprete === "propre" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800")}>{PROPRETE[c.proprete]}</span>}
      {c.etat && c.etat !== "ok" && <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">{c.etat === "dommage" ? "dommage" : "problème"}</span>}
    </span>
  );
}

function Ligne({ l }: { l: LigneRapportChauffeur }) {
  const j = l.journee;
  return (
    <tr className="border-b border-slate-100 align-top">
      <td className="px-3 py-2"><div className="font-medium text-slate-900">{l.nom}</div><div className="text-xs text-slate-500">{l.plaque}</div></td>
      <td className="px-3 py-2 text-slate-700">
        {j.debut ? <>{hh(j.debut)} → {j.fin ? `${hh(j.fin)}${j.finEstimee ? "*" : ""}` : "en cours"}{j.dureeH !== null && <div className="text-xs text-slate-500">{j.dureeH} h{j.heuresSup > 0 && <b className="ml-1 text-amber-700">(+{j.heuresSup} h sup.)</b>}</div>}</> : <span className="text-red-700">non démarrée</span>}
      </td>
      <td className="px-3 py-2">{l.livrees}/{l.livrees + l.echecs}{l.reserves > 0 && <div className="text-xs text-amber-700">{l.reserves} réserve(s)</div>}{l.sansBl > 0 && <div className="text-xs text-red-700">{l.sansBl} sans BL</div>}</td>
      <td className="px-3 py-2 text-slate-700">{l.kmGps === null ? "—" : `${l.kmGps} km GPS`}{l.kmCompteur !== null && <div className="text-xs text-slate-500">{l.kmCompteur} km compteur</div>}</td>
      <td className="px-3 py-2 text-xs"><Controle c={l.controleDepart} /></td>
      <td className="px-3 py-2 text-xs"><Controle c={l.controleRetour} /></td>
      <td className="px-3 py-2">{l.tonnageT ? <>{l.tonnageT} t{l.tauxPct !== null && <div className={cn("text-xs font-semibold", l.tauxPct > 100 ? "text-red-700" : l.tauxPct >= 80 ? "text-green-700" : "text-amber-700")}>{l.tauxPct} %</div>}</> : <span className="text-slate-300">—</span>}</td>
    </tr>
  );
}

export default function RapportJourPage() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(aujourdhui());
  const peutParametrer = user?.role === "admin" || user?.role === "chef_flotte";
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-rapport", date], queryFn: () => api.flotteSuivi.rapportQuotidien(user!.email, date), enabled: !!user });
  const params = useQuery({ queryKey: ["flotte-rapport-params"], queryFn: () => api.flotteSuivi.paramsRapport(user!.email), enabled: !!user });
  const [dest, setDest] = useState("");
  useEffect(() => { if (params.data) setDest(params.data.destinataires.join(", ")); }, [params.data]);

  const envoyer = useMutation({
    mutationFn: (moiSeulement: boolean) => api.flotteSuivi.envoyerRapport(user!.email, date, moiSeulement),
    onSuccess: (r) => toast.success(`Rapport envoyé à ${r.destinataires} destinataire${r.destinataires > 1 ? "s" : ""}`),
    onError: (e) => toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"),
  });
  const enregistrer = useMutation({
    mutationFn: () => api.flotteSuivi.majParamsRapport(user!.email, dest),
    onSuccess: () => { toast.success("Destinataires enregistrés"); void qc.invalidateQueries({ queryKey: ["flotte-rapport-params"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"),
  });
  const r = data?.resume;

  return (
    <FlotteLayout
      subtitle="Rapport quotidien d'activité de livraison"
      rightSlot={<input type="date" className="input w-auto py-1.5 text-sm" value={date} max={aujourdhui()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date du rapport" />}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-slate-600">
          Ce rapport est envoyé automatiquement chaque soir à <strong>{params.data?.heure ?? 19} h</strong> au responsable logistique (les jours sans activité sont ignorés). Vous pouvez le consulter ou l'envoyer à tout moment.
        </p>
        <div className="flex gap-2">
          <button className="btn-outline gap-2" disabled={envoyer.isPending} onClick={() => envoyer.mutate(true)}><Mail className="h-4 w-4" /> M'envoyer ce rapport</button>
          <button className="btn-primary gap-2" disabled={envoyer.isPending} onClick={() => { if (window.confirm(`Envoyer le rapport du ${date.split("-").reverse().join("/")} à : ${params.data?.destinataires.join(", ") || "—"} ?`)) envoyer.mutate(false); }}><Send className="h-4 w-4" /> Envoyer à tous</button>
        </div>
      </div>

      {isLoading && <p className="text-sm text-slate-500">Calcul du rapport…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      {data && r && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tuile titre="Livrées" valeur={`${r.livrees} / ${r.prevues}`} sous="prévues ce jour" />
            <Tuile titre="Échecs" valeur={String(r.echecs)} alerte={r.echecs > 0} />
            <Tuile titre="Réussite" valeur={r.tauxReussitePct === null ? "—" : `${r.tauxReussitePct} %`} />
            <Tuile titre="Ponctualité" valeur={r.ponctualitePct === null ? "—" : `${r.ponctualitePct} %`} />
            <Tuile titre="Km parcourus" valeur={String(r.km)} sous={`${r.chauffeursActifs} chauffeur(s)`} />
            <Tuile titre="Heures sup." valeur={`${r.heuresSup} h`} sous={`au-delà de ${data.journeeNormaleH} h`} alerte={r.heuresSup > 0} />
            <Tuile titre="Tonnage chargé" valeur={`${r.tonnageT} t`} sous={r.sousRemplis ? `${r.sousRemplis} sous-rempli(s)` : undefined} />
            <Tuile titre="Remplissage" valeur={r.tauxRemplissagePct === null ? "—" : `${r.tauxRemplissagePct} %`} sous={`cible ${data.ciblePct} %`} alerte={r.surcharges > 0} />
          </div>

          <section>
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
              {data.incidents.length ? <AlertTriangle className="h-4 w-4 text-amber-600" /> : <CheckCircle2 className="h-4 w-4 text-green-600" />} Incidents ({data.incidents.length})
            </h2>
            {data.incidents.length === 0 ? <p className="text-sm text-green-700">Aucun incident signalé ce jour.</p> : (
              <ul className="card divide-y divide-slate-100">
                {data.incidents.map((i, k) => (
                  <li key={k} className="flex gap-3 px-3 py-2 text-sm">
                    <span className="w-12 shrink-0 text-xs text-slate-500">{i.heure}</span>
                    <div className="min-w-0"><div className={cn("font-medium", i.type === "accident" ? "text-red-700" : "text-slate-900")}>{i.titre}</div>{(i.chauffeur || i.detail) && <div className="text-xs text-slate-500">{[i.chauffeur, i.detail].filter(Boolean).join(" — ")}</div>}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Chauffeurs et camions</h2>
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Chauffeur</th><th className="px-3 py-2">Journée</th><th className="px-3 py-2">Livraisons</th><th className="px-3 py-2">Km</th><th className="px-3 py-2">Départ</th><th className="px-3 py-2">Retour</th><th className="px-3 py-2">Charge</th>
                </tr></thead>
                <tbody>
                  {data.chauffeurs.map((l) => <Ligne key={l.id} l={l} />)}
                  {data.chauffeurs.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">Aucune activité ce jour.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="mt-1 text-xs text-slate-400">* fin de journée estimée : le chauffeur n'a pas terminé sa journée dans l'application.</p>
          </section>

          {data.sousTraitants.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Camions sous-traitants</h2>
              <ul className="card divide-y divide-slate-100 text-sm">
                {data.sousTraitants.map((c) => <li key={c.id} className="flex flex-wrap justify-between gap-2 px-3 py-2"><span><b>{c.transporteur}</b> · {c.plaque}</span><span>{c.tonnageT} t / {c.capaciteT ?? "?"} t {c.tauxPct !== null && <b className={c.tauxPct >= data.ciblePct ? "text-green-700" : "text-amber-700"}>({c.tauxPct} %)</b>}</span></li>)}
              </ul>
            </section>
          )}

          {data.restantes.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Livraisons prévues non effectuées ({data.restantes.length})</h2>
              <ul className="card divide-y divide-slate-100 text-sm">{data.restantes.map((x) => <li key={x.expId} className="flex justify-between gap-2 px-3 py-2"><span>{x.client}</span><span className="text-slate-500">{x.chauffeur}</span></li>)}</ul>
            </section>
          )}
        </div>
      )}

      <section className="mt-6 card p-4">
        <h2 className="text-sm font-semibold text-slate-900">Destinataires du rapport quotidien</h2>
        <p className="mt-1 text-xs text-slate-500">
          {params.data?.personnalise ? "Liste personnalisée." : "Par défaut : le responsable des chauffeurs, le coordinateur et l'administrateur."} Séparez les adresses par une virgule.
          Les accidents sont envoyés à la même liste, immédiatement.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <input className="input min-w-[16rem] flex-1 text-sm" value={dest} onChange={(e) => setDest(e.target.value)} disabled={!peutParametrer} placeholder="responsable.logistique@entreprise.com, direction@entreprise.com" />
          {peutParametrer && <button className="btn-outline" disabled={enregistrer.isPending} onClick={() => enregistrer.mutate()}>Enregistrer</button>}
        </div>
      </section>
    </FlotteLayout>
  );
}
