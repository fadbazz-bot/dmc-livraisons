import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Battery, Gauge, MapPin, Truck } from "lucide-react";
import { flotteSuivi } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { MapView, type MapMarker } from "@/components/flotte/MapView";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { AlerteFlotte, ChauffeurLive, TypeAlerte } from "@/types/chauffeur";

function etat(c: ChauffeurLive): { ton: string; texte: string; couleur: string } {
  const actif = !!c.journee?.actif;
  if (!actif) return { ton: "slate", texte: c.journee?.fin ? "Journée terminée" : "Hors journée", couleur: "#94a3b8" };
  if (c.silencieux) return { ton: "red", texte: "Suivi GPS coupé", couleur: "#dc2626" };
  if (c.enCours.length) return { ton: "blue", texte: "En livraison", couleur: "#1d4ed8" };
  return { ton: "green", texte: "Disponible", couleur: "#16a34a" };
}

function ilYa(min: number | null | undefined): string {
  if (min === null || min === undefined) return "jamais";
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  return `il y a ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

const ICONE_ALERTE: Record<TypeAlerte, string> = {
  GPS_COUPE: "📡", ARRET_PROLONGE: "⏸️", TRAJET_LONG: "🐢", HORS_ZONE: "📍", BATTERIE: "🔋", JOURNEE_NON_DEMARREE: "⏰",
  VEHICULE: "🚧", ENTRETIEN: "🔧", RESERVE: "⚠️", AVIS_NEGATIF: "😟", KM_INCOHERENT: "🔢",
  ACCIDENT: "🚨", SURCHARGE: "⚖️", PROPRETE: "🧽", KM_ECART: "🧮", DOCUMENT: "📄", CARBURANT: "🛢️", CHECKLIST: "🧰", RDV: "📅", RECLAMATION: "📣", ATELIER: "🔧", RETOUR: "↩️",
};

function PanneauAlertes({ alertes }: { alertes: AlerteFlotte[] }) {
  const auj = new Date().toLocaleDateString("fr-FR", { timeZone: "Africa/Dakar" });
  const du = (a: AlerteFlotte) => new Date(a.at).toLocaleDateString("fr-FR", { timeZone: "Africa/Dakar" });
  const heure = (a: AlerteFlotte) => new Date(a.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
  return (
    <div className="card p-3">
      <h3 className="mb-2 text-sm font-semibold text-slate-900">Alertes récentes</h3>
      {alertes.length === 0 ? (
        <p className="text-xs text-slate-500">Aucune alerte. Elles sont aussi envoyées par Google Chat et par email.</p>
      ) : (
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {alertes.slice(0, 15).map((a, i) => (
            <li key={i} className="flex gap-2 text-xs">
              <span aria-hidden>{ICONE_ALERTE[a.type] ?? "🔔"}</span>
              <div className="min-w-0">
                <div className="font-medium text-slate-900">{a.titre}</div>
                <div className="text-slate-600">{a.texte}</div>
                <div className="text-slate-400">{du(a) === auj ? `Aujourd'hui ${heure(a)}` : `${du(a)} ${heure(a)}`}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function CarteFlottePage() {
  const { user } = useAuth();
  const [choisi, setChoisi] = useState<string | null>(null);
  const { data, isLoading, error, dataUpdatedAt } = useQuery({
    queryKey: ["flotte-live"],
    queryFn: () => flotteSuivi.live(user!.email),
    enabled: !!user,
    refetchInterval: 30000,
  });

  const alertes = useQuery({
    queryKey: ["flotte-alertes"],
    queryFn: () => flotteSuivi.alertes(user!.email),
    enabled: !!user,
    refetchInterval: 60000,
  });

  const markers = useMemo<MapMarker[]>(
    () =>
      (data?.chauffeurs ?? [])
        .filter((c) => c.position)
        .map((c) => ({
          lat: c.position!.lat,
          lon: c.position!.lon,
          color: etat(c).couleur,
          badge: c.nom.trim().charAt(0).toUpperCase(),
          label: `${c.nom} · ${c.plaque} · ${ilYa(c.position!.ageMin)}`,
          onClick: () => setChoisi(c.id),
        })),
    [data],
  );

  const liste = data?.chauffeurs ?? [];
  const nbSilence = liste.filter((c) => c.silencieux).length;

  return (
    <FlotteLayout subtitle="Position des chauffeurs en direct">
      {error && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      {nbSilence > 0 && (
        <p className="mb-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle className="h-4 w-4" /> {nbSilence} chauffeur{nbSilence > 1 ? "s" : ""} en journée sans position depuis plus de {data?.silenceMin} min.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <MapView
          markers={markers}
          fitKey={`${markers.length}`}
          className="h-[55vh] w-full rounded-lg border border-slate-200 lg:h-[calc(100vh-220px)]"
        />
        <div className="space-y-2">
          <PanneauAlertes alertes={alertes.data?.alertes ?? []} />
          {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
          {liste.map((c) => {
            const e = etat(c);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setChoisi(c.id)}
                className={cn("card w-full p-3 text-left transition-shadow hover:shadow-md", choisi === c.id && "ring-2 ring-brand-300")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium text-slate-900"><Truck className="h-4 w-4 text-slate-400" />{c.nom}</span>
                  <span className="rounded-full px-2 py-0.5 text-[11px] font-medium text-white" style={{ background: e.couleur }}>{e.texte}</span>
                </div>
                <div className="mt-1 text-xs text-slate-500">{c.plaque} · {c.site || "—"} · {c.jour.livrees} livrée{c.jour.livrees > 1 ? "s" : ""}{c.jour.echecs ? ` · ${c.jour.echecs} échec(s)` : ""}</div>
                {c.position ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{ilYa(c.position.ageMin)}</span>
                    {c.position.vitesseKmh !== null && <span className="flex items-center gap-1"><Gauge className="h-3 w-3" />{Math.round(c.position.vitesseKmh)} km/h</span>}
                    {c.position.batterie !== null && <span className={cn("flex items-center gap-1", c.position.batterie <= 20 && "text-red-600")}><Battery className="h-3 w-3" />{Math.round(c.position.batterie)} %</span>}
                  </div>
                ) : (
                  <div className="mt-1.5 text-xs text-slate-400">Aucune position reçue aujourd'hui</div>
                )}
                {c.enCours.length > 0 && (
                  <div className="mt-1.5 text-xs text-blue-700">
                    {c.enCours.map((m) => `${m.client} (${m.statut === "arrive" ? "sur place" : "en route"})`).join(" · ")}
                  </div>
                )}
              </button>
            );
          })}
          {data && <p className="text-right text-[11px] text-slate-400">Actualisé à {new Date(dataUpdatedAt).toLocaleTimeString("fr-FR")}</p>}
        </div>
      </div>
    </FlotteLayout>
  );
}
