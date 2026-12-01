import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, FileText, Link2Off, MapPin, Route as RouteIcon, ShieldAlert, PenLine, Star } from "lucide-react";
import { api, flotteSuivi } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { MapView, type MapLine, type MapMarker } from "@/components/flotte/MapView";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { decodePolyline } from "@/lib/polyline";
import { formatDistance, formatDuree } from "@/lib/geo";
import { cn } from "@/lib/cn";
import type { MissionResume } from "@/types/chauffeur";

const heure = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" }) : "—");
const aujourdhui = () => new Date().toISOString().slice(0, 10);

function Pastille({ ton, children }: { ton: "red" | "amber" | "green" | "slate"; children: React.ReactNode }) {
  const c = { red: "bg-red-100 text-red-800", amber: "bg-amber-100 text-amber-800", green: "bg-green-100 text-green-800", slate: "bg-slate-100 text-slate-600" }[ton];
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", c)}>{children}</span>;
}

export default function TrajetsFlottePage() {
  const { user } = useAuth();
  const [chauffeurId, setChauffeurId] = useState("");
  const [date, setDate] = useState(aujourdhui());
  const [preuve, setPreuve] = useState<string | null>(null);

  const { data: chauffeurs = [] } = useQuery({ queryKey: ["flotte-chauffeurs"], queryFn: () => api.flotteChauffeurs.list() });
  useEffect(() => {
    if (!chauffeurId && chauffeurs.length) setChauffeurId(chauffeurs.find((c) => c.actif)?.id ?? chauffeurs[0].id);
  }, [chauffeurs, chauffeurId]);

  const { data, isLoading, error } = useQuery({
    queryKey: ["flotte-trajet", chauffeurId, date],
    queryFn: () => flotteSuivi.trajet(user!.email, chauffeurId, date),
    enabled: !!user && !!chauffeurId,
  });

  const lignes = useMemo<MapLine[]>(() => (data && data.points.length > 1 ? [{ pts: data.points.map((p) => [p[0], p[1]] as [number, number]), color: "#1d4ed8" }] : []), [data]);
  const markers = useMemo<MapMarker[]>(() => {
    const out: MapMarker[] = [];
    (data?.missions ?? []).forEach((m, i) => {
      if (m.recup) out.push({ lat: m.recup.lat, lon: m.recup.lon, color: "#7c3aed", badge: "R", label: `Récupération ${m.client} · ${heure(m.tRecupere)}` });
      if (m.livraison) out.push({ lat: m.livraison.lat, lon: m.livraison.lon, color: m.statut === "echec" ? "#dc2626" : "#16a34a", badge: String(i + 1), label: `${m.client} · ${heure(m.tLivre ?? m.tEchec)}`, onClick: () => setPreuve(m.expId) });
    });
    return out;
  }, [data]);

  return (
    <FlotteLayout subtitle="Trajets réels, itinéraires et preuves de livraison">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="ch">Chauffeur</label>
          <select id="ch" className="input" value={chauffeurId} onChange={(e) => setChauffeurId(e.target.value)}>
            {chauffeurs.map((c) => <option key={c.id} value={c.id}>{c.nom} — {c.plaque}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="dt">Jour</label>
          <input id="dt" type="date" className="input" value={date} max={aujourdhui()} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      {error && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      {isLoading && <p className="text-sm text-slate-500">Chargement du trajet…</p>}

      {data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Journée" valeur={data.journee?.debut ? `${heure(data.journee.debut)} → ${data.journee.fin ? heure(data.journee.fin) : "en cours"}` : "Non démarrée"} />
            <Stat label="Distance GPS" valeur={data.nbPoints > 1 ? `${data.kmReel} km` : "—"} />
            <Stat label="Temps à l'arrêt" valeur={data.nbPoints > 1 ? formatDuree(data.arretMin) : "—"} />
            <Stat label="Livraisons" valeur={`${data.missions.filter((m) => m.statut === "livre").length} / ${data.missions.length}`} />
          </div>

          {data.nbPoints === 0 && (
            <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <AlertTriangle className="h-4 w-4" /> Aucune position GPS reçue ce jour-là pour ce chauffeur.
            </p>
          )}
          <MapView markers={markers} lines={lignes} fitKey={`${chauffeurId}${date}${data.nbPoints}`} className="h-[45vh] w-full rounded-lg border border-slate-200" />

          <div className="space-y-2">
            {data.missions.length === 0 && <p className="text-sm text-slate-500">Aucune livraison ce jour-là.</p>}
            {data.missions.map((m) => <LigneMission key={m.expId} m={m} onOuvrir={() => setPreuve(m.expId)} />)}
          </div>
        </div>
      )}
      {preuve && <PreuveModal expId={preuve} onClose={() => setPreuve(null)} />}
    </FlotteLayout>
  );
}

function Stat({ label, valeur }: { label: string; valeur: string }) {
  return (
    <div className="card p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-0.5 text-base font-semibold text-slate-900">{valeur}</div>
    </div>
  );
}

/** Détour : > 25 % de kilomètres de plus que le meilleur itinéraire. */
function detourTon(p: number | null): "green" | "amber" | "red" | "slate" {
  if (p === null) return "slate";
  return p <= 15 ? "green" : p <= 35 ? "amber" : "red";
}

function LigneMission({ m, onOuvrir }: { m: MissionResume; onOuvrir: () => void }) {
  return (
    <button type="button" onClick={onOuvrir} className="card block w-full p-3 text-left hover:shadow-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-medium text-slate-900">{m.client} <span className="text-xs font-normal text-slate-500">· {m.numCmd}</span></div>
        <div className="flex flex-wrap items-center gap-1.5">
          {m.statut === "livre" && <Pastille ton="green">Livré {heure(m.tLivre)}</Pastille>}
          {m.statut === "echec" && <Pastille ton="red">Non livré</Pastille>}
          {(m.statut === "recupere" || m.statut === "arrive") && <Pastille ton="amber">En cours</Pastille>}
          {m.horsZone && <Pastille ton="red">Hors zone</Pastille>}
          {m.pointAConfirmer && <Pastille ton="amber">Adresse à confirmer</Pastille>}
          {m.statut === "livre" && !m.signee && <Pastille ton="amber">Sans signature</Pastille>}
          {m.reserves && <Pastille ton="red">Réserve client</Pastille>}
        </div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-5">
        <span><Clock className="mr-1 inline h-3 w-3" />Récupéré {heure(m.tRecupere)}</span>
        <span><MapPin className="mr-1 inline h-3 w-3" />Arrivé {heure(m.tArrive)}</span>
        <span>Durée {formatDuree(m.dureeReelMin)}{m.dureeOptMin !== null && <span className="text-slate-400"> (idéal {formatDuree(m.dureeOptMin)})</span>}</span>
        <span>Distance {m.distReelKm !== null ? `${m.distReelKm} km` : "—"}{m.distOptKm !== null && <span className="text-slate-400"> (idéal {m.distOptKm} km)</span>}</span>
        <span>{m.detourPct !== null && <Pastille ton={detourTon(m.detourPct)}>{m.detourPct > 0 ? `+${m.detourPct} %` : `${m.detourPct} %`} vs meilleur itinéraire</Pastille>}</span>
      </div>
    </button>
  );
}

function PreuveModal({ expId, onClose }: { expId: string; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-preuve", expId], queryFn: () => flotteSuivi.preuve(user!.email, expId), enabled: !!user });

  const confirmer = useMutation({
    mutationFn: () => flotteSuivi.confirmerPoint({ acteurEmail: user!.email, clientId: data!.clientId!, lat: data!.mission!.livraison!.lat, lon: data!.mission!.livraison!.lon }),
    onSuccess: (r) => {
      toast.success("Adresse du client enregistrée" + (r.livraisonsMisesAJour ? ` (${r.livraisonsMisesAJour} livraison(s) mises à jour)` : ""));
      void qc.invalidateQueries({ queryKey: ["flotte-preuve"] });
      void qc.invalidateQueries({ queryKey: ["flotte-trajet"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });

  const m = data?.mission;
  const reel = useMemo(() => (data?.traceReel ? decodePolyline(data.traceReel) : []), [data]);
  const opt = useMemo(() => (data?.traceOpt ? decodePolyline(data.traceOpt) : []), [data]);
  const lignes: MapLine[] = [
    ...(opt.length > 1 ? [{ pts: opt, color: "#16a34a", dashed: true, weight: 5 }] : []),
    ...(reel.length > 1 ? [{ pts: reel, color: "#1d4ed8", weight: 4 }] : []),
  ];
  const markers: MapMarker[] = [
    ...(m?.recup ? [{ lat: m.recup.lat, lon: m.recup.lon, color: "#7c3aed", badge: "R", label: "Récupération" }] : []),
    ...(m?.livraison ? [{ lat: m.livraison.lat, lon: m.livraison.lon, color: m.statut === "echec" ? "#dc2626" : "#16a34a", badge: "L", label: "Livraison" }] : []),
    ...(data?.point ? [{ lat: data.point.lat, lon: data.point.lon, color: "#f59e0b", badge: "C", label: "Adresse du client", rayon: data.point.rayon }] : []),
  ];

  return (
    <Modal open onClose={onClose} title={data ? `${data.client} — ${data.numCmd}` : "Preuve de livraison"} size="lg">
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="text-sm text-red-700">{error instanceof Error ? error.message : "Erreur"}</p>}
      {data && m && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {m.horsZone && <Pastille ton="red">Livré hors de la zone du client</Pastille>}
            {m.pointAConfirmer && <Pastille ton="amber">Adresse du client jamais confirmée</Pastille>}
            {m.statut === "livre" && !m.signee && <Pastille ton="amber">Sans signature</Pastille>}
            {m.reserves && <Pastille ton="red">Réserve client</Pastille>}
            {m.distClientM !== null && <Pastille ton={m.horsZone ? "red" : "green"}>{formatDistance(m.distClientM)} de l'adresse du client</Pastille>}
          </div>
          {(m.commentaire || m.echecMotif) && <p className="rounded bg-slate-50 p-2 text-sm text-slate-700">{m.echecMotif || m.commentaire}</p>}
          {m.reserves && <p className="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-900"><strong>Réserve du client :</strong> {m.reserves}. Une non-conformité a été ouverte.</p>}
          {data.avis && (
            <p className="flex flex-wrap items-center gap-2 rounded bg-slate-50 p-2 text-sm text-slate-700">
              <span className="flex">{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn("h-4 w-4", n <= data.avis!.note ? "fill-amber-400 text-amber-400" : "text-slate-300")} />)}</span>
              Avis du client{data.avis.commentaire ? ` : « ${data.avis.commentaire} »` : ""}
            </p>
          )}

          <MapView markers={markers} lines={lignes} fitKey={expId + (data.traceReel ? "t" : "")} className="h-64 w-full rounded-lg border border-slate-200" />
          <div className="flex flex-wrap gap-4 text-xs text-slate-600">
            <span className="flex items-center gap-1.5"><span className="inline-block h-1 w-5 rounded bg-blue-700" /> Trajet réel {m.distReelKm !== null ? `· ${m.distReelKm} km` : ""}</span>
            <span className="flex items-center gap-1.5"><span className="inline-block h-0 w-5 border-t-2 border-dashed border-green-600" /> Meilleur itinéraire (Google Maps) {m.distOptKm !== null ? `· ${m.distOptKm} km · ${formatDuree(m.dureeOptMin)}` : ""}</span>
            {m.detourPct !== null && <span className="font-medium">Écart : {m.detourPct > 0 ? "+" : ""}{m.detourPct} % de distance · {m.arretMin ?? 0} min d'arrêt</span>}
          </div>

          <div className="grid gap-2 text-sm sm:grid-cols-3">
            <Etape titre="Récupéré" heure={heure(m.tRecupere)} />
            <Etape titre="Arrivé chez le client" heure={heure(m.tArrive)} />
            <Etape titre={m.statut === "echec" ? "Déclaré non livré" : "Livré"} heure={heure(m.tLivre ?? m.tEchec)} />
          </div>

          {data.fichiers.length > 0 ? (
            <div>
              <h4 className="mb-2 text-sm font-semibold text-slate-900">Photos et signature{m.signataire ? ` — signé par ${m.signataire}` : ""}</h4>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {data.fichiers.filter((f) => f.type !== "bl_pdf").map((f) => <Fichier key={f.id} fileId={f.fileId} type={f.type} />)}
              </div>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-slate-500"><ShieldAlert className="h-4 w-4" /> Aucune photo enregistrée.</p>
          )}

          {m.statut === "livre" && <ActionsBon expId={expId} blFileId={data.fichiers.find((f) => f.type === "bl_pdf")?.fileId ?? m.blFileId} />}

          {data.clientId && m.livraison && (m.pointAConfirmer || m.horsZone) && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p>{m.pointAConfirmer ? "L'adresse GPS de ce client n'est pas encore connue." : "La livraison a eu lieu loin de l'adresse enregistrée."} Si la position de livraison est la bonne, enregistrez-la comme adresse du client : les prochaines livraisons seront contrôlées par rapport à elle.</p>
              <button className="btn-primary mt-2 gap-2" onClick={() => confirmer.mutate()} disabled={confirmer.isPending}>
                <CheckCircle2 className="h-4 w-4" /> {confirmer.isPending ? "Enregistrement…" : "Confirmer cette position comme adresse du client"}
              </button>
            </div>
          )}
          {!data.clientId && m.pointAConfirmer && (
            <p className="text-xs text-slate-500">Ce client n'est pas dans la liste « Clients » des Référentiels : ajoutez-le pour enregistrer son adresse GPS.</p>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Bon de livraison PDF (preuve complète) + fermeture anticipée du lien de suivi du client. */
function ActionsBon({ expId, blFileId }: { expId: string; blFileId: string }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const ouvrir = useMutation({
    mutationFn: async () => {
      const fileId = blFileId || (await flotteSuivi.regenererBon(user!.email, expId, false)).fileId;
      const { dataUrl } = await flotteSuivi.fichier(user!.email, fileId);
      const bin = atob(dataUrl.split(",")[1] ?? "");
      const octets = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return URL.createObjectURL(new Blob([octets], { type: "application/pdf" }));
    },
    onSuccess: (url) => { window.open(url, "_blank", "noopener"); void qc.invalidateQueries({ queryKey: ["flotte-preuve", expId] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });
  const renvoyer = useMutation({
    mutationFn: () => flotteSuivi.regenererBon(user!.email, expId, true),
    onSuccess: () => toast.success("Bon de livraison renvoyé au commercial et au client"),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });
  const revoquer = useMutation({
    mutationFn: () => flotteSuivi.revoquerLien(user!.email, expId),
    onSuccess: () => toast.success("Lien de suivi du client désactivé"),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });
  return (
    <div className="flex flex-wrap gap-2">
      <button className="btn-outline gap-1.5" onClick={() => ouvrir.mutate()} disabled={ouvrir.isPending}>
        <FileText className="h-4 w-4" /> {ouvrir.isPending ? "Ouverture…" : "Bon de livraison (PDF)"}
      </button>
      <button className="btn-outline gap-1.5" onClick={() => renvoyer.mutate()} disabled={renvoyer.isPending}>
        {renvoyer.isPending ? "Envoi…" : "Renvoyer le bon par email"}
      </button>
      <button className="btn-outline gap-1.5" onClick={() => revoquer.mutate()} disabled={revoquer.isPending}>
        <Link2Off className="h-4 w-4" /> Désactiver le lien client
      </button>
    </div>
  );
}

function Etape({ titre, heure }: { titre: string; heure: string }) {
  return (
    <div className="rounded-lg border border-slate-200 p-2.5">
      <div className="text-xs text-slate-500"><RouteIcon className="mr-1 inline h-3 w-3" />{titre}</div>
      <div className="text-base font-semibold text-slate-900">{heure}</div>
    </div>
  );
}

function Fichier({ fileId, type }: { fileId: string; type: string }) {
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({
    queryKey: ["flotte-fichier", fileId],
    queryFn: () => flotteSuivi.fichier(user!.email, fileId),
    enabled: !!user,
    staleTime: Infinity,
  });
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
      {data ? (
        <a href={data.dataUrl} target="_blank" rel="noreferrer"><img src={data.dataUrl} alt={type} className="aspect-square w-full object-cover" /></a>
      ) : (
        <div className="flex aspect-square items-center justify-center p-2 text-center text-xs text-slate-400">{isLoading ? "Chargement…" : error ? "Image indisponible" : ""}</div>
      )}
      <div className="flex items-center gap-1 px-2 py-1 text-[11px] text-slate-500">
        {type === "signature" && <PenLine className="h-3 w-3" />}
        {type === "signature" ? "Signature" : type === "echec_livraison" ? "Justificatif" : type === "reserve_livraison" ? "Réserve du client" : type === "bl_signe" ? "BL signé par le client" : "Marchandise déchargée"}
      </div>
    </div>
  );
}
