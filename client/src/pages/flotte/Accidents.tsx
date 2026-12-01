import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, MapPin, ShieldAlert, Siren, Truck } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { BarreFiltres } from "@/components/FiltresPortee";
import { PhotoFlotte } from "@/components/flotte/PhotoFlotte";
import { useToast } from "@/components/Toast";
import { useFiltres } from "@/lib/useFiltres";
import { periodeDepuisPreset } from "@/lib/periode";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { LIBELLES_GRAVITE, type Accident } from "@/types/chauffeur";

const dateFr = (iso: string) => new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
const STATUTS = { ouvert: "Ouvert", en_cours: "En cours de traitement", clos: "Clos" } as const;
const CLASSE_GRAVITE = { leger: "bg-amber-100 text-amber-800", materiel: "bg-orange-100 text-orange-800", corporel: "bg-red-100 text-red-800" } as const;

export default function AccidentsPage() {
  const { user } = useAuth();
  const f = useFiltres(periodeDepuisPreset("90"));
  const { data, isLoading, error } = useQuery({
    queryKey: ["flotte-accidents", f.dateDebut, f.dateFin],
    queryFn: () => api.flotteSuivi.accidents(user!.email, f.dateDebut, f.dateFin),
    enabled: !!user,
  });
  return (
    <FlotteLayout subtitle="Accidents déclarés par les chauffeurs (photos et position GPS)" rightSlot={<BarreFiltres f={f} />}>
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      {data && (
        <>
          <div className={cn("mb-4 flex items-center gap-3 rounded-lg border p-3 text-sm", data.ouverts > 0 ? "border-red-200 bg-red-50 text-red-900" : "border-green-200 bg-green-50 text-green-900")}>
            <Siren className="h-5 w-5 shrink-0" />
            {data.ouverts > 0 ? <span><strong>{data.ouverts} accident{data.ouverts > 1 ? "s" : ""} à suivre</strong> sur la période.</span> : <span>Aucun accident en cours de traitement. {data.accidents.length > 0 ? `${data.accidents.length} accident(s) clos sur la période.` : "Aucun accident déclaré sur la période."}</span>}
          </div>
          <div className="space-y-3">{data.accidents.map((a) => <CarteAccident key={a.id} a={a} />)}</div>
        </>
      )}
      <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
        Le chauffeur déclare l'accident depuis son téléphone (bouton rouge de l'application). Vous êtes prévenu tout de suite par Google Chat et par email, avec la position et les photos. Si le camion est immobilisé, les livraisons en cours sont listées pour être réaffectées.
      </p>
    </FlotteLayout>
  );
}

function CarteAccident({ a }: { a: Accident }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [statut, setStatut] = useState(a.statut);
  const m = useMutation({
    mutationFn: () => api.flotteSuivi.majAccident({ acteurEmail: user!.email, id: a.id, statut, note: note.trim() || undefined }),
    onSuccess: () => { toast.success("Suivi enregistré"); setNote(""); void qc.invalidateQueries({ queryKey: ["flotte-accidents"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });
  const carte = a.lat !== null && a.lon !== null ? `https://www.google.com/maps?q=${a.lat},${a.lon}` : null;
  return (
    <div className={cn("card p-4", a.statut !== "clos" && "border-red-200")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-semibold text-slate-900">{a.plaque}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", CLASSE_GRAVITE[a.gravite])}>{LIBELLES_GRAVITE[a.gravite]}</span>
            {!a.roulant && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">Camion immobilisé</span>}
            {a.blesses && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">Blessé(s)</span>}
          </div>
          <div className="text-xs text-slate-500">{a.chauffeur} · {dateFr(a.at)}</div>
        </div>
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", a.statut === "clos" ? "bg-green-100 text-green-800" : a.statut === "en_cours" ? "bg-blue-100 text-blue-800" : "bg-red-100 text-red-800")}>{STATUTS[a.statut]}</span>
      </div>
      <p className="mt-2 text-sm text-slate-800">{a.description}</p>
      <div className="mt-2 grid gap-1 text-sm text-slate-600 sm:grid-cols-2">
        <div className="flex items-start gap-1.5"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <span>{a.adresse || (a.lat !== null ? `${a.lat?.toFixed(5)}, ${a.lon?.toFixed(5)}` : "Position inconnue")}
            {a.precisionM !== null && <span className="text-xs text-slate-400"> (±{a.precisionM} m)</span>}
            {a.sourcePosition && a.sourcePosition !== "appareil" && <span className="text-xs text-amber-700"> · {a.sourcePosition}</span>}
            {carte && <> <a href={carte} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-brand-700 underline">Ouvrir la carte <ExternalLink className="h-3 w-3" /></a></>}
          </span>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {a.tiers && <span><ShieldAlert className="mr-1 inline h-4 w-4 text-slate-400" />Tiers : {a.tiersInfo || "à préciser"}</span>}
          {a.police && <span>Police / constat sur place</span>}
        </div>
        {a.livraisonsEnCours && <div className="flex items-start gap-1.5 text-amber-800 sm:col-span-2"><Truck className="mt-0.5 h-4 w-4 shrink-0" /> Livraisons en cours à réaffecter : {a.livraisonsEnCours}</div>}
      </div>
      {a.fichiers.length > 0 && <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">{a.fichiers.map((id, i) => <PhotoFlotte key={id} fileId={id} alt={`Photo ${i + 1}`} />)}</div>}
      {a.suite && <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-2 font-sans text-xs text-slate-700">{a.suite}</pre>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select className="input w-auto py-1.5 text-sm" value={statut} onChange={(e) => setStatut(e.target.value as Accident["statut"])} aria-label="Statut">
          {(Object.keys(STATUTS) as (keyof typeof STATUTS)[]).map((s) => <option key={s} value={s}>{STATUTS[s]}</option>)}
        </select>
        <input className="input min-w-[12rem] flex-1 py-1.5 text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Suite donnée : constat envoyé à l'assurance, garage, réaffectation…" />
        <button className="btn-outline" disabled={m.isPending || (statut === a.statut && !note.trim())} onClick={() => m.mutate()}>Enregistrer</button>
      </div>
    </div>
  );
}
