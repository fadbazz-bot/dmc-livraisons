import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, Info, Wallet } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { MetriquesPilotage, PilotageReponse } from "@/types/chauffeur";

const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Africa/Dakar" });
const moinsJours = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const dateFr = (iso: string) => iso.split("-").reverse().join("/");
const nb = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? "—" : v.toLocaleString("fr-FR", { maximumFractionDigits: d }));
const fcfa = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} F`);

const PERIODES = [["7", "7 jours"], ["30", "30 jours"], ["92", "3 mois"]] as const;

/** Évolution par rapport à la période précédente. `bon` dit si une hausse est une bonne nouvelle. */
function Evolution({ a, b, bon }: { a: number | null; b: number | null; bon: "hausse" | "baisse" | "neutre" }) {
  if (a === null || b === null || (a === 0 && b === 0)) return <span className="text-xs text-slate-400">—</span>;
  if (b === 0) return <span className="text-xs text-slate-500">nouveau</span>;
  const p = Math.round(((a - b) / Math.abs(b)) * 100);
  if (p === 0) return <span className="inline-flex items-center gap-0.5 text-xs text-slate-500"><ArrowRight className="h-3 w-3" /> stable</span>;
  const bonne = bon === "neutre" ? null : (p > 0) === (bon === "hausse");
  const Ic = p > 0 ? ArrowUpRight : ArrowDownRight;
  return <span className={cn("inline-flex items-center gap-0.5 text-xs font-semibold", bonne === null ? "text-slate-500" : bonne ? "text-green-700" : "text-red-700")}><Ic className="h-3 w-3" /> {p > 0 ? "+" : ""}{p} %</span>;
}

function Carte({ label, valeur, sous, evo }: { label: string; valeur: string; sous?: string; evo?: React.ReactNode }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-900">{valeur}</div>
      <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-slate-500"><span>{sous}</span>{evo}</div>
    </div>
  );
}

export default function PilotagePage() {
  const { user } = useAuth();
  const [preset, setPreset] = useState<"7" | "30" | "92">("30");
  const [onglet, setOnglet] = useState<"synthese" | "couts" | "comparaison">("synthese");
  const fin = aujourdhui();
  const debut = moinsJours(fin, Number(preset) - 1);
  const autorise = user?.role === "admin" || user?.role === "chef_flotte";
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-pilotage", debut, fin], queryFn: () => api.flotteSuivi.pilotage(user!.email, debut, fin), enabled: !!user && autorise });

  return (
    <FlotteLayout subtitle="Tableau de bord direction : activité, coûts et sous-traitance">
      {!autorise ? <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Ce tableau de bord est réservé à l'administrateur et au responsable des chauffeurs.</p> : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
              {([["synthese", "Synthèse"], ["couts", "Coûts par véhicule"], ["comparaison", "Interne ou sous-traitant ?"]] as const).map(([id, l]) => (
                <button key={id} onClick={() => setOnglet(id)} className={cn("rounded-ctl px-3 py-1.5 font-medium", onglet === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Link href="/flotte/depenses" className="btn-outline gap-2 text-sm"><Wallet className="h-4 w-4" /> Saisir des dépenses</Link>
              <select className="input w-32" value={preset} onChange={(e) => setPreset(e.target.value as "7" | "30" | "92")} aria-label="Période">{PERIODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </div>
          </div>
          {data && <p className="mb-3 text-xs text-slate-500">Du {dateFr(data.debut)} au {dateFr(data.fin)} · comparé au {dateFr(data.debutPrec)} – {dateFr(data.finPrec)}</p>}
          {isLoading && <p className="text-sm text-slate-500">Calcul en cours…</p>}
          {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
          {data && onglet === "synthese" && <Synthese d={data} />}
          {data && onglet === "couts" && <Couts d={data} />}
          {data && onglet === "comparaison" && <Comparaison d={data} />}
        </>
      )}
    </FlotteLayout>
  );
}

function Synthese({ d }: { d: PilotageReponse }) {
  const a = d.actuel, p = d.precedent;
  const e = (k: keyof MetriquesPilotage, bon: "hausse" | "baisse" | "neutre") => <Evolution a={a[k] as number | null} b={p[k] as number | null} bon={bon} />;
  return (
    <div className="space-y-4">
      <section className="card p-5" aria-label="Bilan de la période">
        <p className="text-sm text-slate-500">Du {d.debut.slice(8, 10)}/{d.debut.slice(5, 7)} au {d.fin.slice(8, 10)}/{d.fin.slice(5, 7)}</p>
        <h2 className="mt-1 max-w-3xl text-2xl font-bold leading-snug text-slate-900">
          {nb(a.livrees)} livraison{a.livrees > 1 ? "s" : ""} pour {fcfa(a.coutTotal)}
          {a.coutLivraison ? ` : ${fcfa(a.coutLivraison)} par livraison.` : "."}
        </h2>
        {a.coutLivraison && p.coutLivraison ? (
          <p className="mt-2 text-slate-600">
            {Math.abs(a.coutLivraison - p.coutLivraison) < p.coutLivraison * 0.01
              ? "C'est stable par rapport à la période précédente."
              : a.coutLivraison > p.coutLivraison
                ? `C'est ${nb(((a.coutLivraison - p.coutLivraison) / p.coutLivraison) * 100, 0)} % de plus que sur la période précédente.`
                : `C'est ${nb(((p.coutLivraison - a.coutLivraison) / p.coutLivraison) * 100, 0)} % de moins que sur la période précédente.`}
          </p>
        ) : null}
      </section>
      {d.aTraiter.length > 0 && (
        <section className="card p-4">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900"><AlertTriangle className="h-4 w-4 text-amber-600" /> À traiter</h2>
          <div className="flex flex-wrap gap-2">
            {d.aTraiter.map((x) => (
              <a key={x.id} href={x.page} className={cn("rounded-full border px-3 py-1 text-sm", x.gravite === "rouge" ? "border-red-200 bg-red-50 text-red-900" : "border-amber-200 bg-amber-50 text-amber-900")}><strong>{x.n}</strong> {x.label}</a>
            ))}
          </div>
        </section>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Carte label="Livraisons effectuées" valeur={nb(a.livrees)} sous={`${a.echecs} échec${a.echecs > 1 ? "s" : ""}`} evo={e("livrees", "hausse")} />
        <Carte label="Taux de réussite" valeur={a.reussitePct === null ? "—" : `${nb(a.reussitePct, 1)} %`} evo={e("reussitePct", "hausse")} />
        <Carte label="Satisfaction clients" valeur={a.avisMoyen === null ? "—" : `${nb(a.avisMoyen, 1)} / 5`} sous={`${a.nbAvis} avis`} evo={e("avisMoyen", "hausse")} />
        <Carte label="Réclamations" valeur={nb(a.reclamations)} sous={`${a.nonConformites} non-conformité${a.nonConformites > 1 ? "s" : ""}`} evo={e("reclamations", "baisse")} />
        <Carte label="Coût total flotte interne" valeur={fcfa(a.coutTotal)} sous={`dont carburant ${fcfa(a.carburant)}`} evo={e("coutTotal", "neutre")} />
        <Carte label="Coût par livraison" valeur={fcfa(a.coutLivraison)} evo={e("coutLivraison", "baisse")} />
        <Carte label="Coût par tonne" valeur={fcfa(a.coutTonne)} sous={`${nb(a.tonnes, 1)} t transportées`} evo={e("coutTonne", "baisse")} />
        <Carte label="Remplissage des camions" valeur={a.remplissagePct === null ? "—" : `${nb(a.remplissagePct, 1)} %`} evo={e("remplissagePct", "hausse")} />
        <Carte label="Kilomètres (GPS)" valeur={`${nb(a.km)} km`} sous={`${nb(a.litres, 0)} L de carburant`} evo={e("km", "neutre")} />
        <Carte label="Accidents" valeur={nb(a.accidents)} evo={e("accidents", "baisse")} />
        <Carte label="Livraisons sans bon signé" valeur={nb(a.sansBl)} evo={e("sansBl", "baisse")} />
        <Carte label="Sous-traitance" valeur={fcfa(a.sousTraitanceCout)} sous={`${nb(a.sousTraitanceTonnes, 1)} t`} evo={e("sousTraitanceCout", "neutre")} />
      </div>
      <section className="card p-4">
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Livraisons par jour et carburant</h2>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={d.serie.map((s) => ({ ...s, jour: s.date.slice(8) + "/" + s.date.slice(5, 7) }))} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="jour" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
              <YAxis yAxisId="g" allowDecimals={false} tick={{ fontSize: 11 }} />
              <YAxis yAxisId="d" orientation="right" tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${Math.round(v / 1000)} k`} />
              <Tooltip formatter={(v: number, n: string) => (n === "Carburant (F)" ? fcfa(v) : v)} />
              <Legend />
              <Bar yAxisId="g" dataKey="livrees" name="Livrées" fill="#1a3a5c" radius={[3, 3, 0, 0]} />
              <Bar yAxisId="g" dataKey="echecs" name="Échecs" fill="#dc2626" radius={[3, 3, 0, 0]} />
              <Line yAxisId="d" dataKey="carburant" name="Carburant (F)" stroke="#f59e0b" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}

function Couts({ d }: { d: PilotageReponse }) {
  const c = d.couts;
  return (
    <div className="space-y-4">
      {!c.fixesSaisis && <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><Info className="mt-0.5 h-4 w-4 shrink-0" /><span>Aucun salaire, assurance ni amortissement n'est saisi : les coûts ci-dessous ne comptent que le carburant et les dépenses enregistrées. <Link href="/flotte/depenses" className="underline">Saisir les dépenses mensuelles</Link> pour obtenir le vrai coût.</span></p>}
      <div className="grid gap-3 sm:grid-cols-4">
        <Carte label="Coût total" valeur={fcfa(c.total)} />
        <Carte label="Par livraison" valeur={fcfa(c.coutLivraison)} sous={`${c.livraisons} livraisons`} />
        <Carte label="Par tonne" valeur={fcfa(c.coutTonne)} sous={`${nb(c.tonnes, 1)} t`} />
        <Carte label="Par kilomètre" valeur={fcfa(c.coutKm)} sous={`${nb(c.km)} km`} />
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2">Véhicule</th><th className="px-3 py-2 text-right">Carburant</th><th className="px-3 py-2 text-right">Entretien</th><th className="px-3 py-2 text-right">Salaires, assurance</th><th className="px-3 py-2 text-right">Autres</th><th className="px-3 py-2 text-right">Frais généraux</th>
            <th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2 text-right">Livraisons</th><th className="px-3 py-2 text-right">F / livraison</th><th className="px-3 py-2 text-right">F / tonne</th><th className="px-3 py-2 text-right">F / km</th>
          </tr></thead>
          <tbody>
            {c.vehicules.map((v) => (
              <tr key={v.plaque} className="border-b border-slate-100">
                <td className="px-3 py-2 font-medium text-slate-900">{v.plaque}</td>
                <td className="px-3 py-2 text-right">{nb(v.carburant)}</td><td className="px-3 py-2 text-right">{nb(v.entretien)}</td><td className="px-3 py-2 text-right">{nb(v.fixes)}</td><td className="px-3 py-2 text-right">{nb(v.autres)}</td><td className="px-3 py-2 text-right">{nb(v.generaux)}</td>
                <td className="px-3 py-2 text-right font-semibold">{nb(v.total)}</td><td className="px-3 py-2 text-right">{v.livraisons}</td>
                <td className="px-3 py-2 text-right">{nb(v.coutLivraison)}</td><td className="px-3 py-2 text-right">{nb(v.coutTonne)}</td><td className="px-3 py-2 text-right">{nb(v.coutKm)}</td>
              </tr>
            ))}
            {c.vehicules.length === 0 && <tr><td colSpan={11} className="px-3 py-8 text-center text-slate-500">Aucune donnée de coût sur cette période.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Les dépenses mensuelles sont proratisées au jour. Les frais généraux sont répartis entre véhicules au prorata de leurs livraisons.</p>
    </div>
  );
}

function Comparaison({ d }: { d: PilotageReponse }) {
  const { comparaison: cp, sousTraitance: st, couts: it } = d;
  return (
    <div className="space-y-4">
      {cp.notes.map((n) => <p key={n} className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><Info className="mt-0.5 h-4 w-4 shrink-0" />{n}</p>)}
      {(cp.parTonne || cp.parLivraison) && (
        <section className="card space-y-1 p-4">
          {[cp.parTonne, cp.parLivraison].filter(Boolean).map((x) => <p key={x!.texte} className="text-sm font-medium text-slate-900">{x!.texte}</p>)}
        </section>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="card p-4"><h2 className="text-sm font-semibold text-slate-900">Flotte DMC</h2>
          <dl className="mt-2 space-y-1 text-sm"><Ligne l="Coût total" v={fcfa(it.total)} /><Ligne l="Tonnes" v={nb(it.tonnes, 1)} /><Ligne l="Livraisons" v={nb(it.livraisons)} /><Ligne l="F / tonne" v={fcfa(it.coutTonne)} /><Ligne l="F / livraison" v={fcfa(it.coutLivraison)} /></dl></div>
        <div className="card p-4"><h2 className="text-sm font-semibold text-slate-900">Sous-traitants</h2>
          <dl className="mt-2 space-y-1 text-sm"><Ligne l="Coût total" v={fcfa(st.cout)} /><Ligne l="Tonnes" v={nb(st.tonnes, 1)} /><Ligne l="Voyages" v={nb(st.voyages)} /><Ligne l="F / tonne" v={fcfa(st.coutTonne)} /><Ligne l="F / voyage" v={fcfa(st.coutVoyage)} /></dl></div>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-3 py-2">Transporteur</th><th className="px-3 py-2 text-right">Voyages</th><th className="px-3 py-2 text-right">Tonnes</th><th className="px-3 py-2 text-right">Coût</th><th className="px-3 py-2 text-right">F / tonne</th><th className="px-3 py-2 text-right">F / voyage</th></tr></thead>
          <tbody>
            {st.transporteurs.map((t) => <tr key={t.transporteur} className="border-b border-slate-100"><td className="px-3 py-2 font-medium text-slate-900">{t.transporteur}</td><td className="px-3 py-2 text-right">{t.voyages}</td><td className="px-3 py-2 text-right">{nb(t.tonnes, 1)}</td><td className="px-3 py-2 text-right">{nb(t.cout)}</td><td className="px-3 py-2 text-right">{nb(t.coutTonne)}</td><td className="px-3 py-2 text-right">{nb(t.coutVoyage)}</td></tr>)}
            {st.transporteurs.length === 0 && <tr><td colSpan={6} className="px-3 py-8 text-center text-slate-500">Aucun sous-traitant sur cette période.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
const Ligne = ({ l, v }: { l: string; v: string }) => <div className="flex justify-between"><dt className="text-slate-500">{l}</dt><dd className="font-medium text-slate-900">{v}</dd></div>;
