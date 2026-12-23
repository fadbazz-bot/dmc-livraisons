import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, BatteryLow, Camera, CheckCircle2, CloudOff, Clock, MapPin, Navigation, PackageCheck,
  Phone, PlayCircle, StopCircle, Truck, XCircle, Satellite, Loader2, ClipboardCheck, Fuel, ScanLine, Share2, Scale, Siren,
} from "lucide-react";
import { api, ApiError } from "@/api/appsScript";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/Toast";
import { PageHeader } from "@/components/PageHeader";
import { Modal } from "@/components/Modal";
import { MultiPhotoCapture } from "@/components/MultiPhotoCapture";
import { ChoixCommandes } from "@/components/ChoixCommandes";
import { splitNumCmd } from "@/lib/commandes";
import { SignaturePad } from "@/components/SignaturePad";
import { ScanQr, lireQrBon } from "@/components/ScanQr";
import { ModaleControleVehicule, ModalePlein } from "@/components/chauffeur/ModalesVehicule";
import { ModaleAccident, ModaleChargement } from "@/components/chauffeur/ModalesTerrain";
import { TourneeCard } from "@/components/chauffeur/TourneeCard";
import { RetoursChauffeur } from "@/components/chauffeur/RetoursChauffeur";
import { distanceM, formatDistance, positionPrecise } from "@/lib/geo";
import { demoActif } from "@/demo/mode";
import { ajouterFile, effacerRefus, estErreurReseau, lireFile, lireRefus, viderFile, type Refus } from "@/lib/chauffeurQueue";
import { LIBELLES_RESERVE, type AccidentInput, type ActionChauffeur, type ChargementInput, type ControleVehiculeInput, type EtapeChauffeur, type MissionChauffeur, type PleinInput, type StatutMission, type TypeReserve } from "@/types/chauffeur";
import { cn } from "@/lib/cn";

const STATUT_APRES: Record<EtapeChauffeur, StatutMission> = { recupere: "recupere", arrive: "arrive", livre: "livre", echec: "echec" };

function heure(iso: string | null): string {
  return iso ? new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" }) : "";
}

/** Numéro au format international pour WhatsApp (Sénégal par défaut : +221). */
function numeroWhatsapp(tel: string): string | null {
  let n = (tel || "").replace(/[^\d]/g, "");
  if (n.startsWith("00")) n = n.slice(2);
  if (n.length === 9 && n.startsWith("7")) n = "221" + n;
  return n.length >= 10 && n.length <= 15 ? n : null;
}

function nouvelId(): string {
  return (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).slice(0, 36);
}

export default function ChauffeurPage() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const email = user?.email ?? "";

  const [file, setFile] = useState<ActionChauffeur[]>([]);
  const [refus, setRefus] = useState<Refus[]>([]);
  const [enLigne, setEnLigne] = useState(navigator.onLine);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [livraison, setLivraison] = useState<MissionChauffeur | null>(null);
  const [echec, setEchec] = useState<MissionChauffeur | null>(null);
  const [controle, setControle] = useState<{ type: "depart" | "retour"; apresStop?: boolean } | null>(null);
  const [plein, setPlein] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [accident, setAccident] = useState(false);
  const [scanPour, setScanPour] = useState<MissionChauffeur | null>(null);
  const [bonsScannes, setBonsScannes] = useState<Set<string>>(new Set());
  const [ouverte, setOuverte] = useState<string | null>(null);

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["chauffeur-missions", email],
    queryFn: () => api.chauffeur.missions(email),
    enabled: !!email,
    refetchInterval: 60000,
  });

  const { data: vehicule } = useQuery({
    queryKey: ["chauffeur-vehicule", email],
    queryFn: () => api.chauffeur.etatVehicule(email),
    enabled: !!email,
    refetchInterval: 300000,
  });

  const rafraichirFile = useCallback(async () => {
    setFile(await lireFile());
    setRefus(await lireRefus());
  }, []);

  const envoyerAction = useCallback(
    (a: ActionChauffeur) => {
      if (a.type === "journee") return api.chauffeur.journee(email, a.payload.action as "start" | "stop", a.payload.position as { lat: number; lon: number } | undefined);
      if (a.type === "controle") return api.chauffeur.controleVehicule(email, { ...(a.payload as unknown as ControleVehiculeInput), clientId: a.clientId });
      if (a.type === "plein") return api.chauffeur.plein(email, { ...(a.payload as unknown as PleinInput), clientId: a.clientId });
      if (a.type === "chargement") return api.chauffeur.chargement(email, { ...(a.payload as unknown as ChargementInput), clientId: a.clientId });
      if (a.type === "accident") return api.chauffeur.accident(email, { ...(a.payload as unknown as AccidentInput), clientId: a.clientId, clientTs: a.clientTs });
      return api.chauffeur.jalon(email, { ...a.payload, clientId: a.clientId, clientTs: a.clientTs });
    },
    [email],
  );

  const vider = useCallback(async () => {
    const r = await viderFile(envoyerAction);
    await rafraichirFile();
    if (r.envoyees > 0) {
      await qc.invalidateQueries({ queryKey: ["chauffeur-missions"] });
      await qc.invalidateQueries({ queryKey: ["chauffeur-vehicule"] });
    }
    return r;
  }, [envoyerAction, qc, rafraichirFile]);

  // File d'attente : à l'ouverture, au retour du réseau, et toutes les 30 s tant qu'il reste des actions
  useEffect(() => {
    void rafraichirFile().then(() => vider());
    const on = () => { setEnLigne(true); void vider(); };
    const off = () => setEnLigne(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const t = setInterval(() => { void vider(); }, 30000);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); clearInterval(t); };
  }, [vider, rafraichirFile]);

  /** Envoie une action ; si le réseau est coupé (ou la file non vide), la garde sur l'appareil et l'enverra plus tard. */
  async function executer(a: ActionChauffeur): Promise<"envoye" | "en_attente"> {
    const attente = await lireFile();
    if (attente.length === 0 && navigator.onLine) {
      try {
        await envoyerAction(a);
        await qc.invalidateQueries({ queryKey: ["chauffeur-missions"] });
        await qc.invalidateQueries({ queryKey: ["chauffeur-vehicule"] });
        return "envoye";
      } catch (e) {
        if (!estErreurReseau(e)) throw e; // refus du serveur : on le montre tout de suite
      }
    }
    await ajouterFile(a);
    await rafraichirFile();
    void vider();
    return "en_attente";
  }

  async function agir(libelle: string, etape: EtapeChauffeur, expIds: string[], extra: Record<string, unknown> = {}, cle = expIds.join()) {
    setOccupe(cle + etape);
    try {
      const position = await positionPrecise();
      const r = await executer({
        clientId: nouvelId(), clientTs: Date.now(), type: "jalon", libelle,
        payload: { action: etape, expIds, position, ...(etape === "recupere" ? { bonsScannes: expIds.filter((id) => bonsScannes.has(id)) } : {}), ...extra },
      });
      toast.success(r === "envoye" ? "Enregistré" : "Enregistré sur l'appareil — envoi dès que le réseau revient");
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
      return false;
    } finally {
      setOccupe(null);
    }
  }

  async function journee(action: "start" | "stop") {
    setOccupe("journee");
    try {
      let position: { lat: number; lon: number } | undefined;
      try { const p = await positionPrecise(8000, 100); position = { lat: p.lat, lon: p.lon }; } catch { /* la journée peut démarrer sans position */ }
      await executer({ clientId: nouvelId(), clientTs: Date.now(), type: "journee", libelle: action === "start" ? "Début de journée" : "Fin de journée", payload: { action, position } });
      toast.success(action === "start" ? "Bonne journée !" : "Journée terminée, merci");
      if (action === "start" && vehicule && !vehicule.departFait) setControle({ type: "depart" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
    } finally {
      setOccupe(null);
    }
  }

  /** Fin de journée : propose d'abord le contrôle du véhicule au retour (qu'on peut passer). */
  function terminerJournee() {
    if (vehicule && !vehicule.retourFait && !file.some((a) => a.type === "controle" && a.payload.type === "retour")) setControle({ type: "retour", apresStop: true });
    else void journee("stop");
  }

  async function enregistrerControle(input: ControleVehiculeInput) {
    const apresStop = controle?.apresStop;
    try {
      const r = await executer({ clientId: nouvelId(), clientTs: Date.now(), type: "controle", libelle: input.type === "depart" ? "Contrôle départ" : "Contrôle retour", payload: input as unknown as Record<string, unknown> });
      toast.success(r === "envoye" ? "Contrôle enregistré" : "Contrôle gardé sur l'appareil — envoi dès que le réseau revient");
      setControle(null);
      if (apresStop) void journee("stop");
      // Contrôle de départ fait : on enchaîne sur le tonnage chargé, avant de partir en tournée
      else if (input.type === "depart" && vehicule && vehicule.chargements === 0 && vehicule.nbLivraisonsJour > 0) setChargement(true);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
      return false;
    }
  }

  async function enregistrerPlein(input: PleinInput) {
    try {
      const r = await executer({ clientId: nouvelId(), clientTs: Date.now(), type: "plein", libelle: "Plein de carburant", payload: input as unknown as Record<string, unknown> });
      toast.success(r === "envoye" ? "Plein enregistré" : "Plein gardé sur l'appareil — envoi dès que le réseau revient");
      setPlein(false);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
      return false;
    }
  }

  async function enregistrerChargement(input: ChargementInput) {
    try {
      const r = await executer({ clientId: nouvelId(), clientTs: Date.now(), type: "chargement", libelle: "Tonnage chargé", payload: input as unknown as Record<string, unknown> });
      toast.success(r === "envoye" ? "Chargement enregistré" : "Chargement gardé sur l'appareil — envoi dès que le réseau revient");
      setChargement(false);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
      return false;
    }
  }

  async function enregistrerAccident(input: AccidentInput) {
    try {
      const r = await executer({ clientId: nouvelId(), clientTs: Date.now(), type: "accident", libelle: "Déclaration d'accident", payload: input as unknown as Record<string, unknown> });
      toast.success(r === "envoye" ? "Accident déclaré : le responsable est prévenu" : "Déclaration gardée sur l'appareil — envoi dès que le réseau revient");
      setAccident(false);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
      return false;
    }
  }

  async function partagerLien(m: MissionChauffeur) {
    setOccupe("lien" + m.expId);
    try {
      const l = await api.chauffeur.lienSuivi(email, m.expId);
      const num = numeroWhatsapp(l.telephone || m.telephone);
      if (num) {
        window.open(`https://wa.me/${num}?text=${encodeURIComponent(l.message)}`, "_blank", "noopener");
      } else if (navigator.share) {
        await navigator.share({ text: l.message });
      } else {
        await navigator.clipboard.writeText(l.message);
        toast.success("Lien copié : collez-le dans un message au client.");
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
    } finally {
      setOccupe(null);
    }
  }

  // Statut affiché = statut serveur, puis actions encore dans la file appliquées dans l'ordre
  const statutDe = useMemo(() => {
    const m = new Map<string, StatutMission>();
    (data?.missions ?? []).forEach((x) => m.set(x.expId, x.statut));
    file.filter((a) => a.type === "jalon").forEach((a) => {
      const et = a.payload.action as EtapeChauffeur;
      (a.payload.expIds as string[]).forEach((id) => m.set(id, STATUT_APRES[et]));
    });
    return m;
  }, [data, file]);
  const journeeEnAttente = file.filter((a) => a.type === "journee").pop()?.payload.action as "start" | "stop" | undefined;
  const journeeActive = journeeEnAttente ? journeeEnAttente === "start" : !!data?.journee?.actif;

  const missions = data?.missions ?? [];
  const aRecuperer = missions.filter((m) => statutDe.get(m.expId) === "a_recuperer");
  const gps = data?.gps;
  const silenceMin = data?.params.silenceMin ?? 10;
  const gpsCoupe = journeeActive && (!gps || gps.ageMin > silenceMin);
  // Écran « Ma journée » : la livraison en cours d'abord, puis les suivantes, puis les terminées
  const estFini = (m: MissionChauffeur) => ["livre", "echec"].includes(statutDe.get(m.expId) ?? m.statut);
  const priorite = (m: MissionChauffeur) => ({ arrive: 0, recupere: 1, a_recuperer: 2 } as Record<string, number>)[statutDe.get(m.expId) ?? m.statut] ?? 3;
  const aFaire = missions.map((m, i) => ({ m, i })).filter(({ m }) => !estFini(m)).sort((a, b) => priorite(a.m) - priorite(b.m) || a.i - b.i).map(({ m }) => m);
  const terminees = missions.filter(estFini);
  const prochaine = aFaire[0];
  const suivantes = aFaire.slice(1);
  const prenom = (data?.chauffeur.nom ?? "").split(/\s+/)[0];

  const carteMission = (m: MissionChauffeur, miseEnAvant = false) => (
          <CarteMission
            key={m.expId}
            miseEnAvant={miseEnAvant}
            m={m}
            statut={statutDe.get(m.expId) ?? m.statut}
            journeeActive={journeeActive}
            occupe={occupe}
            bonScanne={bonsScannes.has(m.expId)}
            onScanBon={() => setScanPour(m)}
            onLien={() => partagerLien(m)}
            onRecupere={() => agir(`Récupéré ${m.client}`, "recupere", [m.expId])}
            onArrive={async () => {
              if (m.point && !demoActif()) {
                // Prévient avant d'envoyer : le serveur refusera de toute façon si on est trop loin
                try {
                  const p = await positionPrecise(10000);
                  const d = distanceM(p, m.point);
                  if (d > m.point.rayon + Math.min(p.accuracy, 100)) {
                    toast.error(`Vous êtes à ${formatDistance(d)} de l'adresse du client. Rapprochez-vous pour valider l'arrivée.`);
                    return;
                  }
                } catch { /* la vérification serveur fera foi */ }
              }
              await agir(`Arrivé chez ${m.client}`, "arrive", [m.expId]);
            }}
            onLivre={() => setLivraison(m)}
            onEchec={() => setEchec(m)}
          />
  );

  if (error) {
    return (
      <div className="p-6">
        <div className="card p-6 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" />
          <p className="mt-2 font-medium text-slate-900">{error instanceof Error ? error.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"}</p>
          <button className="btn-outline mt-4" onClick={() => refetch()}>Réessayer</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={data ? `Bonjour ${prenom}` : "Mes livraisons"}
        subtitle={data ? `${data.chauffeur.plaque} · ${new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Dakar" })}` : undefined}
        actions={
          <>
            {journeeActive && (gpsCoupe ? <span className="badge-danger">GPS coupé</span> : gps ? <span className="badge-success">GPS actif</span> : null)}
            <button className="btn-outline" onClick={() => refetch()} disabled={isFetching} aria-label="Actualiser">
              {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Actualiser"}
            </button>
          </>
        }
      />
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
        {/* État de l'appareil */}
        {!enLigne && (
          <Bandeau ton="amber" icone={<CloudOff className="h-4 w-4" />}>
            Pas de réseau. Vos actions sont gardées sur l'appareil, avec leur position et leur heure, et seront envoyées au retour du réseau.
          </Bandeau>
        )}
        {file.length > 0 && (
          <Bandeau ton="blue" icone={<Clock className="h-4 w-4" />}>
            {file.length} action{file.length > 1 ? "s" : ""} en attente d'envoi : {file.map((a) => a.libelle).join(", ")}.
            <button className="ml-2 underline" onClick={() => void vider()}>Envoyer maintenant</button>
          </Bandeau>
        )}
        {refus.map((r) => (
          <Bandeau key={r.id} ton="red" icone={<XCircle className="h-4 w-4" />}>
            <strong>{r.libelle} refusé :</strong> {r.message}
            <button className="ml-2 underline" onClick={() => void effacerRefus(r.id).then(rafraichirFile)}>OK</button>
          </Bandeau>
        ))}
        {gpsCoupe && (
          <Bandeau ton="red" icone={<Satellite className="h-4 w-4" />}>
            <strong>Suivi GPS coupé.</strong> {gps ? `Dernière position il y a ${gps.ageMin} min.` : "Aucune position reçue aujourd'hui."} Ouvrez l'application <strong>Traccar Client</strong> et vérifiez qu'elle est démarrée.
          </Bandeau>
        )}
        {gps && gps.batterie !== null && gps.batterie <= 20 && (
          <Bandeau ton="amber" icone={<BatteryLow className="h-4 w-4" />}>Batterie à {Math.round(gps.batterie)} % : branchez l'appareil, sinon le suivi s'arrêtera.</Bandeau>
        )}

        {/* Progression du jour */}
        {missions.length > 0 && (
          <div className="card p-3.5">
            <div className="flex items-center justify-between gap-2 text-sm">
              <strong className="text-slate-900">
                {terminees.length} livraison{terminees.length > 1 ? "s" : ""} faite{terminees.length > 1 ? "s" : ""} sur {missions.length}
              </strong>
              {journeeActive && data?.journee?.debut && <span className="text-slate-500">Départ {heure(data.journee.debut)}</span>}
            </div>
            <div className="mt-2 flex gap-1.5" aria-hidden>
              {[...terminees, ...aFaire].map((m) => (
                <i key={m.expId} className={cn("h-2 flex-1 rounded-full", estFini(m) ? "bg-ok" : m === prochaine ? "bg-action" : "bg-slate-200")} />
              ))}
            </div>
          </div>
        )}

        {!journeeActive && (
          <>
        {/* Journée */}
        <div className="card flex items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <Truck className="h-4 w-4 text-slate-500" />
              {journeeActive ? "Journée en cours" : data?.journee?.fin ? "Journée terminée" : "Journée non démarrée"}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {journeeActive && data?.journee?.debut && `Démarrée à ${heure(data.journee.debut)} · `}
              {data?.journee?.fin && data.journee.kmReel !== null && `${data.journee.kmReel} km parcourus · `}
              {gps ? `GPS : position reçue il y a ${gps.ageMin} min` : "GPS : aucune position reçue"}
            </p>
          </div>
          {journeeActive ? (
            <button className="btn-outline gap-2" disabled={occupe === "journee"} onClick={terminerJournee}>
              <StopCircle className="h-4 w-4" /> Terminer
            </button>
          ) : (
            <button className="btn-primary gap-2" disabled={occupe === "journee"} onClick={() => journee("start")}>
              <PlayCircle className="h-4 w-4" /> Démarrer ma journée
            </button>
          )}
        </div>

          </>
        )}

        {data?.retours && data.retours.length > 0 && <RetoursChauffeur email={email} retours={data.retours} />}

        {isLoading && <p className="py-8 text-center text-sm text-slate-500">Chargement…</p>}
        {data && missions.length === 0 && (
          <div className="card p-8 text-center text-sm text-slate-500">Aucune livraison ne vous est attribuée pour aujourd'hui.</div>
        )}

        {journeeActive && aRecuperer.length >= 2 && (
          <button
            className="btn-primary w-full gap-2"
            disabled={!!occupe}
            onClick={() => agir(`Récupéré (${aRecuperer.length})`, "recupere", aRecuperer.map((m) => m.expId), {}, "tous")}
          >
            <PackageCheck className="h-4 w-4" /> J'ai tout récupéré ({aRecuperer.length} livraisons)
          </button>
        )}

        {prochaine && (
          <section aria-label="Prochaine livraison" className="space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-600">{statutDe.get(prochaine.expId) === "arrive" ? "Vous êtes sur place" : "Prochaine livraison"}</h2>
            {carteMission(prochaine, true)}
          </section>
        )}

        {suivantes.length > 0 && (
          <section aria-label="Ensuite" className="space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-600">Ensuite</h2>
            <div className="space-y-2">
              {suivantes.map((m) =>
                ouverte === m.expId ? (
                  carteMission(m)
                ) : (
                  <button key={m.expId} type="button" onClick={() => setOuverte(m.expId)} className="card flex w-full items-center gap-3 p-3.5 text-left" aria-label={`Voir la livraison ${m.client}`}>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-700">{m.rang ?? aFaire.indexOf(m) + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-slate-900">{m.client}</span>
                      <span className="block truncate text-sm text-slate-500">{m.adresse || `Commande ${m.numCmd}`}</span>
                    </span>
                    {m.urgent && <span className="badge-danger">Urgent</span>}
                  </button>
                ),
              )}
            </div>
          </section>
        )}

        {terminees.length > 0 && (
          <details className="card p-3.5">
            <summary className="cursor-pointer text-sm font-semibold text-slate-600">Livraisons terminées ({terminees.length})</summary>
            <div className="mt-3 space-y-2">{terminees.map((m) => carteMission(m))}</div>
          </details>
        )}

        {journeeActive && (
          <>
        {/* Journée */}
        <div className="card flex items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <Truck className="h-4 w-4 text-slate-500" />
              {journeeActive ? "Journée en cours" : data?.journee?.fin ? "Journée terminée" : "Journée non démarrée"}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {journeeActive && data?.journee?.debut && `Démarrée à ${heure(data.journee.debut)} · `}
              {data?.journee?.fin && data.journee.kmReel !== null && `${data.journee.kmReel} km parcourus · `}
              {gps ? `GPS : position reçue il y a ${gps.ageMin} min` : "GPS : aucune position reçue"}
            </p>
          </div>
          {journeeActive ? (
            <button className="btn-outline gap-2" disabled={occupe === "journee"} onClick={terminerJournee}>
              <StopCircle className="h-4 w-4" /> Terminer
            </button>
          ) : (
            <button className="btn-primary gap-2" disabled={occupe === "journee"} onClick={() => journee("start")}>
              <PlayCircle className="h-4 w-4" /> Démarrer ma journée
            </button>
          )}
        </div>

          </>
        )}

        <section aria-label="Mon camion" className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-600">Mon camion</h2>
        {journeeActive && vehicule && (
          <div className="grid grid-cols-2 gap-2">
            <button
              className={cn("card col-span-2 flex items-center justify-center gap-2 p-3 text-sm font-medium", vehicule.chargements === 0 && vehicule.nbLivraisonsJour > 0 ? "border-amber-300 bg-amber-50 text-amber-900" : "text-slate-700")}
              onClick={() => setChargement(true)}
            >
              <Scale className="h-4 w-4" />
              {vehicule.chargements === 0 ? "Déclarer le tonnage chargé" : `Tonnage déclaré : ${vehicule.tonnageJourT} t${vehicule.capaciteT ? ` (${Math.round((vehicule.tonnageJourT / (vehicule.capaciteT * vehicule.chargements)) * 100)} %)` : ""} — ajouter`}
            </button>
            <button
              className={cn("card flex items-center justify-center gap-2 p-3 text-sm font-medium", !vehicule.departFait ? "border-amber-300 bg-amber-50 text-amber-900" : "text-slate-700")}
              onClick={() => setControle({ type: vehicule.departFait && !vehicule.retourFait ? "retour" : "depart" })}
            >
              <ClipboardCheck className="h-4 w-4" />
              {!vehicule.departFait ? "Contrôle du véhicule (départ)" : vehicule.retourFait ? "Contrôles faits" : "Contrôle de retour"}
            </button>
            <button className="card flex items-center justify-center gap-2 p-3 text-sm font-medium text-slate-700" onClick={() => setPlein(true)}>
              <Fuel className="h-4 w-4" /> J'ai fait le plein
            </button>
          </div>
        )}
        {journeeActive && missions.filter((m) => ["a_recuperer", "recupere"].includes(statutDe.get(m.expId) ?? m.statut)).length >= 2 && <TourneeCard email={email} />}

        <button
          className="flex w-full items-center justify-center gap-2 rounded-ctl border border-red-300 bg-white p-3 text-sm font-semibold text-red-700 hover:bg-red-50"
          onClick={() => setAccident(true)}
        >
          <Siren className="h-4 w-4" /> Déclarer un accident
        </button>
        </section>
      </div>

      {chargement && vehicule && (
        <ModaleChargement
          plaque={vehicule.plaque}
          capaciteT={vehicule.capaciteT}
          nbLivraisons={vehicule.nbLivraisonsJour}
          tonnageDejaT={vehicule.tonnageJourT}
          onClose={() => setChargement(false)}
          onValider={enregistrerChargement}
        />
      )}
      {accident && <ModaleAccident plaque={vehicule?.plaque ?? data?.chauffeur.plaque ?? ""} onClose={() => setAccident(false)} onValider={enregistrerAccident} />}

      {livraison && (
        <ModaleLivraison
          m={livraison}
          blObligatoire={data?.params.blObligatoire ?? true}
          photosMin={data?.params.photosMin ?? 1}
          photosMax={data?.params.photosMax ?? 8}
          onClose={() => setLivraison(null)}
          onValider={async (extra) => {
            const ok = await agir(`Livré ${livraison.client}`, "livre", [livraison.expId], extra);
            if (ok) setLivraison(null);
            return ok;
          }}
        />
      )}
      {controle && vehicule && (
        <ModaleControleVehicule
          type={controle.type}
          plaque={vehicule.plaque}
          dernierKm={vehicule.dernierKm}
          onClose={() => setControle(null)}
          onPasser={controle.type === "depart" || controle.apresStop ? () => { const a = controle.apresStop; setControle(null); if (a) void journee("stop"); } : undefined}
          onValider={enregistrerControle}
        />
      )}
      {plein && vehicule && <ModalePlein plaque={vehicule.plaque} dernierKm={vehicule.dernierKm} onClose={() => setPlein(false)} onValider={enregistrerPlein} />}
      {scanPour && (
        <ScanQr
          titre={`Vérifier le bon — ${scanPour.client}`}
          consigne="Scannez le QR code imprimé sur le bon de livraison remis au poste de garde."
          onClose={() => setScanPour(null)}
          onResult={(texte) => {
            const m = scanPour;
            setScanPour(null);
            const id = lireQrBon(texte);
            if (id === m.expId) { setBonsScannes((s) => new Set(s).add(m.expId)); toast.success("Bon conforme : c'est la bonne commande."); }
            else if (id) toast.error(`Ce bon ne correspond pas à ${m.client}. Vérifiez la marchandise avant de partir.`);
            else toast.error("Ce QR code n'est pas un bon de livraison DMC.");
          }}
        />
      )}
      {echec && (
        <ModaleEchec
          m={echec}
          onClose={() => setEchec(null)}
          onValider={async (extra) => {
            const ok = await agir(`Non livré ${echec.client}`, "echec", [echec.expId], extra);
            if (ok) setEchec(null);
            return ok;
          }}
        />
      )}
    </div>
  );
}

function Bandeau({ ton, icone, children }: { ton: "amber" | "red" | "blue"; icone: React.ReactNode; children: React.ReactNode }) {
  const c = { amber: "border-amber-200 bg-amber-50 text-amber-900", red: "border-red-200 bg-red-50 text-red-900", blue: "border-blue-200 bg-blue-50 text-blue-900" }[ton];
  return (
    <div className={cn("flex items-start gap-2 rounded-ctl border p-3 text-sm", c)}>
      <span className="mt-0.5 shrink-0">{icone}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const ETAPES: { id: StatutMission; label: string }[] = [
  { id: "a_recuperer", label: "Récupéré" },
  { id: "recupere", label: "En route" },
  { id: "arrive", label: "Sur place" },
  { id: "livre", label: "Livré" },
];

function CarteMission(props: {
  m: MissionChauffeur; statut: StatutMission; journeeActive: boolean; occupe: string | null;
  onRecupere: () => void; onArrive: () => void; onLivre: () => void; onEchec: () => void;
  bonScanne: boolean; onScanBon: () => void; onLien: () => void; miseEnAvant?: boolean;
}) {
  const { m, statut, journeeActive, occupe } = props;
  const termine = statut === "livre" || statut === "echec";
  const rang = { a_recuperer: 0, recupere: 1, arrive: 2, livre: 4, echec: 4 }[statut];
  const occupee = !!occupe;
  const itineraire = m.point
    ? `https://www.google.com/maps/dir/?api=1&destination=${m.point.lat},${m.point.lon}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(m.adresse || m.client)}&travelmode=driving`;
  return (
    <div className={cn("card p-4", termine && "opacity-80", props.miseEnAvant && !termine && "border-2 border-brand-700 p-5")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={cn("truncate font-semibold text-slate-900", props.miseEnAvant && !termine ? "text-2xl" : "text-base")}>{m.client}</h3>
            {m.rang && statut !== "livre" && statut !== "echec" && <span className="rounded-full bg-brand-700 px-2 py-0.5 text-xs font-semibold text-white" title="Ordre de visite conseillé">N° {m.rang}</span>}
            {m.urgent && <span className="badge-danger">Urgent</span>}
            {statut === "livre" && <span className="badge-success">Livré {heure(m.tLivre)}</span>}
            {statut === "echec" && <span className="badge-danger">Non livré</span>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">Commande {m.numCmd}{m.typeMouvement && m.typeMouvement !== "livraison" ? ` · ${m.typeMouvement}` : ""}</p>
        </div>
      </div>

      {!termine && (
        <div className="mt-3 grid grid-cols-4 gap-1" aria-hidden>
          {ETAPES.map((e, i) => (
            <div key={e.id} className="text-center">
              <div className={cn("h-1.5 rounded-full", (i === 0 || i === 1 ? rang >= 1 : i === 2 ? rang >= 2 : rang >= 4) ? "bg-brand-700" : "bg-slate-200")} />
              <span className="mt-1 block text-[10px] text-slate-500">{e.label}</span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 space-y-1.5 text-sm text-slate-700">
        {(m.adresse || !m.pointConnu) && (
          <p className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>{m.adresse || "Adresse non renseignée"}</span>
          </p>
        )}
        {m.contact && <p className="pl-6 text-slate-600">{m.contact}</p>}
        {m.telephone && (
          <a href={`tel:${m.telephone.replace(/\s+/g, "")}`} className="flex items-center gap-2 text-brand-700">
            <Phone className="h-4 w-4" /> {m.telephone}
            {m.contactDonneParCommercial && <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-800">Contact de la livraison</span>}
          </a>
        )}
        {m.commentaireLivraison && <p className="rounded bg-amber-50 p-2 text-xs font-medium text-amber-900">{m.commentaireLivraison}</p>}
        {m.commentaireClient && <p className="rounded bg-slate-50 p-2 text-xs text-slate-600">{m.commentaireClient}</p>}
        {m.commentaire && <p className="rounded bg-slate-50 p-2 text-xs text-slate-600">{m.commentaire}</p>}
        {!m.pointConnu && !termine && (
          <p className="rounded bg-amber-50 p-2 text-xs text-amber-800">
            Première livraison chez ce client : sa position sera enregistrée à votre arrivée et confirmée par le responsable.
          </p>
        )}
        {statut === "echec" && m.echecMotif && <p className="rounded bg-red-50 p-2 text-xs text-red-800">{m.echecMotif}</p>}
      </div>

      {!termine && (
        <div className="mt-4 space-y-2">
          {statut === "a_recuperer" && (
            <>
              {props.bonScanne ? (
                <p className="flex items-center gap-2 rounded bg-green-50 p-2 text-xs text-green-800"><CheckCircle2 className="h-4 w-4" /> Bon de livraison vérifié : c'est la bonne commande.</p>
              ) : (
                <button className="btn-outline w-full gap-2" disabled={occupee} onClick={props.onScanBon}>
                  <ScanLine className="h-4 w-4" /> Scanner le bon (vérifier la commande)
                </button>
              )}
              <button className="btn-primary btn-lg gap-2" disabled={occupee || !journeeActive} onClick={props.onRecupere}>
                {occupe ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />} J'ai récupéré la marchandise
              </button>
            </>
          )}
          {(statut === "recupere" || statut === "arrive") && (
            <button className="btn-outline w-full gap-2" disabled={occupee} onClick={props.onLien}>
              {occupe === "lien" + m.expId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />} Envoyer le lien de suivi au client
            </button>
          )}
          {statut === "recupere" && (
            <>
              <a href={itineraire} target="_blank" rel="noreferrer" className="btn-outline w-full gap-2">
                <Navigation className="h-4 w-4" /> Itinéraire
              </a>
              <button className="btn-primary btn-lg gap-2" disabled={occupee} onClick={props.onArrive}>
                {occupe ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />} Je suis arrivé chez le client
              </button>
            </>
          )}
          {statut === "arrive" && (
            <>
              <button className="btn-primary btn-lg gap-2" disabled={occupee} onClick={props.onLivre}>
                <CheckCircle2 className="h-4 w-4" /> Livraison effectuée
              </button>
              <button className="btn-outline w-full gap-2" disabled={occupee} onClick={props.onEchec}>
                <XCircle className="h-4 w-4" /> Impossible de livrer
              </button>
            </>
          )}
          {statut === "recupere" && (
            <button className="w-full text-center text-xs text-slate-500 underline" disabled={occupee} onClick={props.onEchec}>Livraison impossible</button>
          )}
          {statut === "a_recuperer" && !journeeActive && <p className="text-center text-xs text-slate-500">Démarrez votre journée pour commencer.</p>}
        </div>
      )}
    </div>
  );
}

function ModaleLivraison({ m, photosMin, photosMax, blObligatoire, onClose, onValider }: {
  m: MissionChauffeur; photosMin: number; photosMax: number; blObligatoire: boolean; onClose: () => void;
  onValider: (extra: Record<string, unknown>) => Promise<boolean>;
}) {
  const toast = useToast();
  const [photos, setPhotos] = useState<string[]>([]);
  const [photosBl, setPhotosBl] = useState<string[]>([]);
  const [signature, setSignature] = useState<string | null>(null);
  const [signataire, setSignataire] = useState("");
  const [commentaire, setCommentaire] = useState("");
  const [horsZoneMotif, setHorsZoneMotif] = useState("");
  const [horsZone, setHorsZone] = useState<{ d: number } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [avecReserve, setAvecReserve] = useState(false);
  const [typeReserve, setTypeReserve] = useState<TypeReserve>("colis_abime");
  const [descReserve, setDescReserve] = useState("");
  const [photosReserve, setPhotosReserve] = useState<string[]>([]);
  // Plusieurs commandes dans la livraison : on coche celles réellement livrées
  const commandes = useMemo(() => splitNumCmd(m.numCmd), [m.numCmd]);
  const plusieurs = commandes.length > 1;
  const [livrees, setLivrees] = useState<Set<string>>(() => new Set(commandes));
  const [motifPartiel, setMotifPartiel] = useState("");
  const [resteALivrer, setResteALivrer] = useState(false);   // livraison partielle : une partie de la marchandise reste à livrer
  const partiel = plusieurs && livrees.size < commandes.length;

  // Dès l'ouverture : sommes-nous bien chez le client ?
  useEffect(() => {
    if (!m.point || demoActif()) return; // démo : position fictive, on ne contrôle pas la proximité
    let vivant = true;
    positionPrecise(10000).then((p) => {
      const d = distanceM(p, m.point!);
      if (vivant && d > m.point!.rayon + Math.min(p.accuracy, 100)) setHorsZone({ d });
    }).catch(() => undefined);
    return () => { vivant = false; };
  }, [m.point]);

  async function valider() {
    if (plusieurs && livrees.size === 0) { toast.error("Cochez au moins une commande livrée (sinon utilisez « Livraison impossible »)."); return; }
    if (partiel && motifPartiel.trim().length < 5) { toast.error("Expliquez pourquoi certaines commandes n'ont pas été livrées."); return; }
    if (resteALivrer && !partiel && motifPartiel.trim().length < 5) { toast.error("Indiquez ce qui reste à livrer (quantités, références…)."); return; }
    if (photos.length < photosMin) { toast.error(`Prenez au moins ${photosMin} photo de la marchandise déchargée.`); return; }
    if (blObligatoire && photosBl.length < 1) { toast.error("Photographiez le bon de livraison signé par le client."); return; }
    if (horsZone && horsZoneMotif.trim().length < 5) { toast.error("Vous êtes loin de l'adresse du client : expliquez pourquoi."); return; }
    if (avecReserve && descReserve.trim().length < 5) { toast.error("Décrivez la réserve : colis concernés, quantité…"); return; }
    if (avecReserve && photosReserve.length < 1) { toast.error("Prenez une photo de la réserve (colis abîmé, manque…)."); return; }
    setEnvoi(true);
    const ok = await onValider({
      ...(plusieurs ? { commandesLivrees: Array.from(livrees) } : {}),
      ...(partiel || resteALivrer ? { motifPartiel: motifPartiel.trim() } : {}),
      ...(resteALivrer ? { livraisonPartielle: true } : {}),
      photos, photosBl, signature: signature ?? undefined, signataire: signataire.trim(), commentaire: commentaire.trim(), horsZoneMotif: horsZoneMotif.trim() || undefined,
      ...(avecReserve ? { reserve: { type: typeReserve, description: descReserve.trim() }, photosReserve } : {}),
    });
    if (!ok) setEnvoi(false);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Livraison — ${m.client}`}
      size="md"
      footer={
        <>
          <button className="btn-outline" onClick={onClose} disabled={envoi}>Annuler</button>
          <button className="btn-primary gap-2" onClick={valider} disabled={envoi}>
            {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Valider la livraison
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {horsZone && (
          <Bandeau ton="amber" icone={<AlertTriangle className="h-4 w-4" />}>
            Vous êtes à <strong>{formatDistance(horsZone.d)}</strong> de l'adresse enregistrée. Si la livraison se fait vraiment ici, expliquez pourquoi : le responsable sera prévenu.
            <textarea className="input mt-2 w-full" rows={2} value={horsZoneMotif} onChange={(e) => setHorsZoneMotif(e.target.value)} placeholder="Ex. : le client a demandé de décharger sur son autre site" />
          </Bandeau>
        )}
        {plusieurs && (
          <div className="space-y-2">
            <ChoixCommandes
              commandes={commandes}
              selection={livrees}
              onChange={setLivrees}
              titre="Commandes livrées à ce client"
              avertissement={(n) => `${n} commande(s) non livrée(s) : vous les rapportez, le responsable est prévenu et le commercial pourra les reprogrammer.`}
            />
            {partiel && (
              <input
                className="input w-full"
                value={motifPartiel}
                onChange={(e) => setMotifPartiel(e.target.value)}
                placeholder="Pourquoi certaines commandes ne sont pas livrées ? (obligatoire)"
              />
            )}
          </div>
        )}
        <div className="rounded-ctl border border-amber-300 bg-amber-50/50 p-3">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-900">
            <input type="checkbox" checked={resteALivrer} onChange={(e) => setResteALivrer(e.target.checked)} className="h-4 w-4" />
            Livraison partielle : une partie reste à livrer
          </label>
          {resteALivrer && !partiel && (
            <>
              <input
                className="input mt-2 w-full"
                value={motifPartiel}
                onChange={(e) => setMotifPartiel(e.target.value)}
                placeholder="Ce qui reste à livrer (quantités, références…) — obligatoire"
              />
              <p className="mt-1 text-xs text-slate-600">Le reste pourra être reprogrammé avec le même N° de commande.</p>
            </>
          )}
        </div>
        <MultiPhotoCapture
          label="Photos de la marchandise déchargée"
          hint="Marchandise posée au sol, chez le client. Prenez du recul pour tout montrer."
          values={photos}
          onChange={setPhotos}
          required
          maxPhotos={photosMax}
        />
        <MultiPhotoCapture
          label="Photo du bon de livraison signé"
          hint="Le BL papier signé et tamponné par le client, bien lisible et à plat."
          values={photosBl}
          onChange={setPhotosBl}
          required={blObligatoire}
          maxPhotos={3}
        />
        <div className="rounded-ctl border border-slate-200 p-3">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-900">
            <input type="checkbox" checked={avecReserve} onChange={(e) => setAvecReserve(e.target.checked)} className="h-4 w-4" />
            Le client émet une réserve (colis abîmé, manquant…)
          </label>
          {avecReserve && (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-2">
                {(Object.keys(LIBELLES_RESERVE) as TypeReserve[]).map((t) => (
                  <button key={t} type="button" onClick={() => setTypeReserve(t)} className={cn("rounded-full border px-3 py-1.5 text-sm", typeReserve === t ? "border-amber-600 bg-amber-50 text-amber-900" : "border-slate-200 text-slate-600")}>{LIBELLES_RESERVE[t]}</button>
                ))}
              </div>
              <textarea className="input w-full" rows={2} value={descReserve} onChange={(e) => setDescReserve(e.target.value)} placeholder="Quels colis, combien, quel dommage ?" />
              <MultiPhotoCapture label="Photos de la réserve" hint="Montrez le dommage ou le manque de près." values={photosReserve} onChange={setPhotosReserve} required maxPhotos={4} />
              <p className="text-xs text-slate-500">Une non-conformité sera ouverte et le responsable prévenu. Faites signer le client malgré la réserve.</p>
            </div>
          )}
        </div>
        <div>
          <label className="label">Signature du client {m.demandeDecharge && <span className="text-red-500">(décharge demandée)</span>}</label>
          <SignaturePad onChange={setSignature} />
          <input className="input mt-2 w-full" value={signataire} onChange={(e) => setSignataire(e.target.value)} placeholder="Nom de la personne qui signe" />
          {!signature && <p className="mt-1 text-xs text-slate-500">Sans signature, la livraison sera enregistrée « sans signature » et signalée au responsable.</p>}
        </div>
        <div>
          <label className="label">Remarque (facultatif)</label>
          <textarea className="input w-full" rows={2} value={commentaire} onChange={(e) => setCommentaire(e.target.value)} />
        </div>
        <p className="flex items-center gap-1.5 text-xs text-slate-500"><Camera className="h-3.5 w-3.5" /> Votre position GPS est vérifiée au moment de la validation.</p>
      </div>
    </Modal>
  );
}

function ModaleEchec({ m, onClose, onValider }: { m: MissionChauffeur; onClose: () => void; onValider: (extra: Record<string, unknown>) => Promise<boolean> }) {
  const toast = useToast();
  const [motif, setMotif] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const MOTIFS = ["Client absent", "Adresse introuvable", "Accès impossible / porte fermée", "Client refuse la marchandise", "Marchandise non conforme"];
  async function valider() {
    if (motif.trim().length < 5) { toast.error("Indiquez la raison."); return; }
    if (!photos.length) { toast.error("Prenez une photo (porte fermée, adresse…)."); return; }
    setEnvoi(true);
    const ok = await onValider({ motif: motif.trim(), photos });
    if (!ok) setEnvoi(false);
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Livraison impossible — ${m.client}`}
      size="md"
      footer={
        <>
          <button className="btn-outline" onClick={onClose} disabled={envoi}>Annuler</button>
          <button className="btn-primary" onClick={valider} disabled={envoi}>{envoi ? "Envoi…" : "Déclarer non livré"}</button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {MOTIFS.map((x) => (
            <button key={x} type="button" onClick={() => setMotif(x)} className={cn("rounded-full border px-3 py-1.5 text-sm", motif === x ? "border-brand-700 bg-brand-50 text-brand-900" : "border-slate-200 text-slate-600")}>{x}</button>
          ))}
        </div>
        <textarea className="input w-full" rows={3} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Raison (précisez si besoin)" />
        <MultiPhotoCapture label="Photo justificative" values={photos} onChange={setPhotos} required maxPhotos={3} />
      </div>
    </Modal>
  );
}

// Les erreurs d'API sont déjà des messages lisibles ; ApiError sert aussi à les distinguer des erreurs réseau (voir chauffeurQueue)
void ApiError;
