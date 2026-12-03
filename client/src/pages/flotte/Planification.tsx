import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Info, MapPin, Route as RouteIcon, Sparkles, Truck } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { JourCharge, PlanificationAuto } from "@/types/chauffeur";

const dateFr = (iso: string) => iso.split("-").reverse().join("/");
const jourCourt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const demain = () => new Date(Date.now() + 86400000).toLocaleDateString("sv-SE", { timeZone: "Africa/Dakar" });
const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
const CRENEAU: Record<string, string> = { matin: "Matin", apres_midi: "Après-midi" };

const STATUT_CHARGE: Record<JourCharge["statut"], { label: string; barre: string; texte: string }> = {
  vide: { label: "Rien de prévu", barre: "bg-slate-200", texte: "text-slate-500" },
  ok: { label: "Confortable", barre: "bg-green-500", texte: "text-green-700" },
  tendu: { label: "Tendu", barre: "bg-amber-500", texte: "text-amber-700" },
  surcharge: { label: "Surcharge", barre: "bg-red-500", texte: "text-red-700" },
};

export default function PlanificationPage() {
  const { user } = useAuth();
  const [onglet, setOnglet] = useState<"tournees" | "charge">("tournees");
  const autorise = user?.role === "admin" || user?.role === "chef_flotte";
  return (
    <FlotteLayout subtitle="Répartir les livraisons entre les camions et anticiper la charge">
      <div className="mb-4 inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
        {([["tournees", "Tournées automatiques"], ["charge", "Prévision de charge"]] as const).map(([id, l]) => (
          <button key={id} onClick={() => setOnglet(id)} className={cn("rounded-ctl px-3 py-1.5 font-medium", onglet === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
        ))}
      </div>
      {onglet === "tournees" ? <Tournees peutAppliquer={autorise} /> : <Charge />}
    </FlotteLayout>
  );
}

function Tournees({ peutAppliquer }: { peutAppliquer: boolean }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [date, setDate] = useState(demain());
  const [reaffecter, setReaffecter] = useState(false);
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-planif", date, reaffecter], queryFn: () => api.flotteSuivi.planification(user!.email, date, reaffecter), enabled: !!user });
  const appliquer = useMutation({
    mutationFn: () => api.flotteSuivi.appliquerPlanification(user!.email, date, reaffecter),
    onSuccess: (r) => {
      toast.success(`${r.affectees} livraison${r.affectees > 1 ? "s attribuées" : " attribuée"} sur ${r.tournees} camion${r.tournees > 1 ? "s" : ""}`);
      for (const k of ["flotte-planif", "flotte-livraisons", "flotte-prevision"]) void qc.invalidateQueries({ queryKey: [k] });
    },
    onError: (e) => toast.error(msg(e)),
  });
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-slate-600">
        Le système regroupe les livraisons <strong>par zone géographique</strong>, mobilise le nombre de camions utile, écarte les véhicules à l'atelier, respecte les rendez-vous matin / après-midi des clients et propose un <strong>ordre de visite</strong> sans détour. Rien n'est enregistré tant que vous n'avez pas cliqué sur « Appliquer ».
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm"><span className="mb-1 block text-slate-600">Jour à planifier</span><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={reaffecter} onChange={(e) => setReaffecter(e.target.checked)} /> Tout replanifier (y compris les livraisons déjà attribuées non démarrées)</label>
      </div>
      {isLoading && <p className="text-sm text-slate-500">Calcul des tournées…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{msg(error)}</p>}
      {data && <Plan d={data} peutAppliquer={peutAppliquer} onAppliquer={() => appliquer.mutate()} pending={appliquer.isPending} />}
    </div>
  );
}

function Plan({ d, peutAppliquer, onAppliquer, pending }: { d: PlanificationAuto; peutAppliquer: boolean; onAppliquer: () => void; pending: boolean }) {
  const nouvelles = d.tournees.reduce((a, t) => a + t.stops.filter((s) => s.nouveau && s.chauffeurActuel !== t.chauffeurId).length, 0);
  return (
    <>
      {d.erreur && <p className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{d.erreur}</p>}
      {d.avertissements.map((a) => <p key={a} className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><Info className="mt-0.5 h-4 w-4 shrink-0" />{a}</p>)}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="card p-4"><div className="text-xs text-slate-500">À répartir</div><div className="text-2xl font-semibold">{d.aPlanifier}</div><div className="text-xs text-slate-500">{d.deja} déjà attribuée{d.deja > 1 ? "s" : ""}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Camions mobilisés</div><div className="text-2xl font-semibold">{d.tournees.length}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Distance totale estimée</div><div className="text-2xl font-semibold">{d.kmTotal.toLocaleString("fr-FR")} km</div><div className="text-xs text-slate-500">retour au dépôt compris</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Gain par rapport à l'existant</div>
          {d.gain ? <><div className={cn("text-2xl font-semibold", d.gain.kmActuel > d.gain.kmPropose ? "text-green-700" : "text-slate-900")}>{Math.round((d.gain.kmActuel - d.gain.kmPropose) * 10) / 10} km</div><div className="text-xs text-slate-500">{d.gain.kmActuel} → {d.gain.kmPropose} km</div></> : <div className="text-sm text-slate-400">Cochez « tout replanifier » pour comparer</div>}
        </div>
      </div>
      {d.tournees.length === 0 && !d.erreur && <p className="card p-8 text-center text-sm text-slate-500"><Truck className="mx-auto mb-2 h-6 w-6 text-slate-300" />Aucune livraison à planifier pour le {dateFr(d.date)}.</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {d.tournees.map((t) => (
          <section key={t.chauffeurId} className="card p-4">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div><h3 className="flex items-center gap-2 font-semibold text-slate-900"><Truck className="h-4 w-4 text-brand-700" />{t.nom}</h3><p className="text-xs text-slate-500">{t.plaque} · {t.stops.length} livraison{t.stops.length > 1 ? "s" : ""}{t.existantes ? ` (dont ${t.existantes} déjà attribuée${t.existantes > 1 ? "s" : ""})` : ""}</p></div>
              <span className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"><RouteIcon className="h-3 w-3" />{t.kmEstime} km</span>
            </div>
            <ol className="space-y-1">
              {t.stops.map((s) => (
                <li key={s.expId} className="flex items-center gap-2 text-sm">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white">{s.rang}</span>
                  <span className="min-w-0 flex-1 truncate"><span className="font-medium text-slate-900">{s.client}</span> <span className="text-slate-400">· {s.numCmd}</span></span>
                  {s.creneau && <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800">{CRENEAU[s.creneau]}</span>}
                  {s.urgent && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-800">Urgent</span>}
                  {!s.localise && <span title="Position du client inconnue" className="text-amber-600"><MapPin className="h-3.5 w-3.5" /></span>}
                  {s.kmDepuisPrecedent !== null && <span className="w-12 text-right text-xs text-slate-400">{s.kmDepuisPrecedent} km</span>}
                  {s.nouveau && s.chauffeurActuel !== t.chauffeurId && <span className="rounded bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-800">nouveau</span>}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <p className="text-xs text-slate-500">Distances estimées à vol d'oiseau × {d.coefRoute}. Dépôt : {d.depot.source === "reglage" ? "réglé manuellement" : d.depot.source === "historique" ? "déduit des chargements passés" : "position par défaut (Dakar), elle s'affinera avec l'historique"}.</p>
      {peutAppliquer && d.tournees.length > 0 && (
        <div className="sticky bottom-3 flex justify-end"><button className="btn-primary gap-2 shadow-lg" onClick={onAppliquer} disabled={pending}><Sparkles className="h-4 w-4" /> {pending ? "Application…" : `Appliquer cette planification (${nouvelles} attribution${nouvelles > 1 ? "s" : ""})`}</button></div>
      )}
    </>
  );
}

function Charge() {
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-prevision"], queryFn: () => api.flotteSuivi.prevision(user!.email, 14), enabled: !!user });
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-slate-600">Livraisons déjà planifiées pour les 14 prochains jours, comparées à ce que vos chauffeurs disponibles peuvent réalistement livrer. Les véhicules à l'atelier sont retirés de la capacité.</p>
      {isLoading && <p className="text-sm text-slate-500">Calcul…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{msg(error)}</p>}
      {data && (
        <>
          {data.recommandations.map((r) => <p key={r} className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{r}</p>)}
          {data.sansDate > 0 && <p className="flex gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700"><CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />{data.sansDate} livraison{data.sansDate > 1 ? "s" : ""} sans date prévue ni chauffeur ne sont pas comptées.</p>}
          <div className="card divide-y divide-slate-100">
            {data.jours.map((j) => {
              const st = STATUT_CHARGE[j.statut];
              return (
                <div key={j.date} className="flex items-center gap-3 p-3">
                  <div className="w-24 shrink-0 text-sm font-medium capitalize text-slate-900">{jourCourt(j.date)}</div>
                  <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100"><div className={cn("h-full rounded-full", st.barre)} style={{ width: `${Math.min(100, j.ratioPct)}%` }} /></div>
                  <div className="w-40 shrink-0 text-right text-sm"><span className="font-semibold text-slate-900">{j.prevues}</span> <span className="text-slate-500">/ {j.capacite}</span> <span className={cn("ml-1 text-xs font-semibold", st.texte)}>{st.label}</span></div>
                  <div className="hidden w-52 shrink-0 text-right text-xs text-slate-500 md:block">{j.chauffeursDispo} chauffeur{j.chauffeursDispo > 1 ? "s" : ""}{j.nonAttribuees ? ` · ${j.nonAttribuees} sans chauffeur` : ""}{j.avecRdv ? ` · ${j.avecRdv} rdv` : ""}</div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-slate-500">Capacité = {data.capaciteParChauffeur} livraisons par chauffeur et par jour ({data.capaciteSource === "historique" ? "déduit de vos 30 derniers jours" : "valeur par défaut, faute d'historique suffisant"}).{data.vehiculesAtelier > 0 ? ` ${data.vehiculesAtelier} véhicule${data.vehiculesAtelier > 1 ? "s" : ""} à l'atelier.` : ""}</p>
        </>
      )}
    </div>
  );
}
