import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { Camera, CheckCircle2, Clock, Loader2, MapPinned, PackageCheck, Star, Truck, XCircle } from "lucide-react";
import { api } from "@/api/appsScript";
import { MapView, type MapMarker } from "@/components/flotte/MapView";
import { cn } from "@/lib/cn";
import { compressImage } from "@/lib/imageCompress";
import type { StatutMission, SuiviClientReponse } from "@/types/chauffeur";

/**
 * Page PUBLIQUE de suivi pour le client final (adresse /#/suivi/<jeton>).
 * Aucune connexion : le jeton aléatoire du lien donne accès à cette seule livraison, pendant sa durée de validité.
 * Elle ne reçoit du serveur que : nom du client, n° de commande, prénom du chauffeur, plaque, position du véhicule, heures.
 */

const heure = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" }) : "";

const ETAPES: { id: string; label: string; icone: typeof Truck }[] = [
  { id: "recupere", label: "Chargée", icone: PackageCheck },
  { id: "route", label: "En route", icone: Truck },
  { id: "arrive", label: "Arrivée", icone: MapPinned },
  { id: "livre", label: "Livrée", icone: CheckCircle2 },
];

function rangEtape(statut: StatutMission | undefined): number {
  switch (statut) {
    case "recupere": return 1;
    case "arrive": return 2;
    case "livre": return 3;
    default: return 0;
  }
}

export function Enveloppe({ children, sousTitre = "Suivi de votre livraison" }: { children: React.ReactNode; sousTitre?: string }) {
  const demo = window.location.hash.includes("/DEMO-");
  return (
    <div className="min-h-screen bg-slate-100">
      {demo && <div className="bg-amber-100 px-4 py-1.5 text-center text-xs font-semibold text-amber-950">Page de démonstration — données fictives</div>}
      <header className="bg-[#1a3a5c] px-5 pb-10 pt-6 text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <div>
            <div className="text-xl font-bold tracking-tight">DMC Sénégal</div>
            <div className="text-sm text-white/70">{sousTitre}</div>
          </div>
          <Truck className="h-8 w-8 text-white/60" aria-hidden />
        </div>
      </header>
      <main className="mx-auto -mt-6 max-w-xl space-y-3 px-4 pb-10">{children}</main>
      <footer className="px-4 pb-8 text-center text-xs text-slate-500">
        Ce lien est personnel et expire automatiquement. Une question ? Contactez votre commercial DMC.
      </footer>
    </div>
  );
}

function LienInvalide({ motif }: { motif?: string }) {
  const texte =
    motif === "expire" ? "Ce lien de suivi a expiré." :
    motif === "revoque" ? "Ce lien de suivi n'est plus actif." :
    "Ce lien de suivi n'est pas valide.";
  return (
    <Enveloppe>
      <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
        <XCircle className="mx-auto h-10 w-10 text-slate-400" />
        <p className="mt-3 text-lg font-semibold text-slate-900">{texte}</p>
        <p className="mt-1 text-sm text-slate-600">Pour connaître l'état de votre livraison, contactez votre commercial DMC.</p>
      </div>
    </Enveloppe>
  );
}

export default function SuiviClientPage() {
  const [, params] = useRoute<{ token: string }>("/suivi/:token");
  const token = params?.token ?? "";
  const [maintenant, setMaintenant] = useState(Date.now());

  const { data, isLoading, error } = useQuery({
    queryKey: ["suivi-client", token],
    queryFn: () => api.suiviClient.get(token),
    enabled: !!token,
    refetchInterval: (q) => {
      const s = q.state.data?.statut;
      return s === "livre" || s === "echec" ? 60000 : 15000;
    },
    retry: 1,
  });

  useEffect(() => {
    const t = setInterval(() => setMaintenant(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  if (isLoading) {
    return (
      <Enveloppe>
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm text-slate-500">
          <Loader2 className="mx-auto h-6 w-6 animate-spin" />
          <p className="mt-2 text-sm">Chargement de votre livraison…</p>
        </div>
      </Enveloppe>
    );
  }
  if (error && !data) {
    return (
      <Enveloppe>
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
          <p className="font-semibold text-slate-900">Impossible de charger le suivi pour le moment.</p>
          <p className="mt-1 text-sm text-slate-600">Vérifiez votre connexion puis rouvrez ce lien.</p>
        </div>
      </Enveloppe>
    );
  }
  if (!data || !data.ok) return <LienInvalide motif={data?.motif} />;
  return <Suivi s={data} token={token} maintenant={maintenant} />;
}

function Suivi({ s, token, maintenant }: { s: SuiviClientReponse; token: string; maintenant: number }) {
  const rang = rangEtape(s.statut);
  const echec = s.statut === "echec";
  const livre = s.statut === "livre";
  const enRoute = s.statut === "recupere";

  const arriveeEstimee = s.eta ? new Date(maintenant + s.eta.minutes * 60000) : null;
  const titre = echec ? "Livraison non effectuée"
    : livre ? "Votre commande est livrée"
    : s.statut === "arrive" ? "Votre chauffeur est arrivé"
    : s.position ? "Votre livraison est en route"
    : "Votre commande a été chargée";

  const markers = useMemo<MapMarker[]>(() => {
    const out: MapMarker[] = [];
    if (s.destination) out.push({ lat: s.destination.lat, lon: s.destination.lon, color: "#f59e0b", badge: "★", label: "Votre adresse" });
    if (s.position && !livre && !echec) out.push({ lat: s.position.lat, lon: s.position.lon, color: "#1a3a5c", badge: "🚚", label: "Votre livraison" });
    return out;
  }, [s.destination, s.position, livre, echec]);

  return (
    <Enveloppe>
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {s.client} · Commande {s.numCmd}
        </p>
        <h1 className={cn("mt-1 text-2xl font-bold", echec ? "text-red-700" : livre ? "text-green-700" : "text-slate-900")}>{titre}</h1>

        {enRoute && s.eta && arriveeEstimee && (
          <div className="mt-3 flex items-center gap-3 rounded-xl bg-blue-50 p-3 text-blue-900">
            <Clock className="h-6 w-6 shrink-0" />
            <div>
              <div className="text-lg font-semibold">Arrivée vers {heure(arriveeEstimee.toISOString())}</div>
              <div className="text-sm">dans environ {s.eta.minutes} min · {s.eta.km} km</div>
            </div>
          </div>
        )}
        {enRoute && !s.position && (
          <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">La position du véhicule n'est pas disponible pour le moment. Elle réapparaîtra dès que possible.</p>
        )}
        {livre && <p className="mt-2 text-sm text-slate-600">Livrée à {heure(s.etapes?.livre)}. Merci de votre confiance.</p>}
        {echec && <p className="mt-2 text-sm text-slate-600">{s.echecMotif}</p>}

        {!echec && (
          <ol className="mt-5 grid grid-cols-4 gap-1" aria-label="Étapes de la livraison">
            {ETAPES.map((e, i) => {
              const fait = i <= rang && !(i === 0 && rang === 0 && false);
              const actuel = i === rang;
              const Ic = e.icone;
              return (
                <li key={e.id} className="text-center">
                  <div className={cn("mx-auto flex h-10 w-10 items-center justify-center rounded-full border-2",
                    fait ? "border-[#1a3a5c] bg-[#1a3a5c] text-white" : "border-slate-200 bg-white text-slate-400",
                    actuel && !livre && "ring-4 ring-blue-100")}>
                    <Ic className="h-5 w-5" />
                  </div>
                  <div className={cn("mt-1 text-[11px] font-medium", fait ? "text-slate-900" : "text-slate-400")}>{e.label}</div>
                  <div className="text-[10px] text-slate-500">
                    {i === 0 ? heure(s.etapes?.recupere) : i === 2 ? heure(s.etapes?.arrive) : i === 3 ? heure(s.etapes?.livre) : ""}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {!livre && !echec && s.position && (
        <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
          <MapView markers={markers} fitKey={`${s.statut}-${s.destination ? 1 : 0}`} className="h-72 w-full" />
          <div className="flex items-center justify-between px-4 py-2 text-xs text-slate-500">
            <span>{s.position.ageSec > 120 ? `Position vue il y a ${Math.round(s.position.ageSec / 60)} min` : "Position en direct"}</span>
            <span>Mise à jour automatique</span>
          </div>
        </section>
      )}

      {s.chauffeur?.prenom && (
        <section className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-lg font-bold text-[#1a3a5c]">
            {s.chauffeur.prenom.slice(0, 1).toUpperCase()}
          </div>
          <div className="text-sm">
            <div className="font-semibold text-slate-900">Votre chauffeur : {s.chauffeur.prenom}</div>
            {s.chauffeur.plaque && <div className="text-slate-500">Véhicule {s.chauffeur.plaque}</div>}
          </div>
        </section>
      )}

      {livre && <Avis token={token} dejaNote={s.avis?.note ?? null} />}
      {livre && s.reclamation?.possible && <Reclamation token={token} info={s.reclamation} />}
    </Enveloppe>
  );
}

function Avis({ token, dejaNote }: { token: string; dejaNote: number | null }) {
  const qc = useQueryClient();
  const [note, setNote] = useState(0);
  const [commentaire, setCommentaire] = useState("");
  const envoyer = useMutation({
    mutationFn: () => api.suiviClient.avis(token, note, commentaire.trim() || undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["suivi-client", token] }),
  });

  if (dejaNote || envoyer.isSuccess) {
    return (
      <section className="rounded-2xl bg-white p-5 text-center shadow-sm">
        <CheckCircle2 className="mx-auto h-8 w-8 text-green-600" />
        <p className="mt-2 font-semibold text-slate-900">Merci pour votre avis !</p>
      </section>
    );
  }
  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Comment s'est passée votre livraison ?</h2>
      <div className="mt-3 flex justify-center gap-1" role="radiogroup" aria-label="Note sur 5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={note === n} aria-label={`${n} sur 5`} onClick={() => setNote(n)} className="p-1">
            <Star className={cn("h-9 w-9", n <= note ? "fill-amber-400 text-amber-400" : "text-slate-300")} />
          </button>
        ))}
      </div>
      {note > 0 && (
        <>
          <textarea
            className="mt-3 w-full rounded-xl border border-slate-200 p-3 text-sm"
            rows={2}
            maxLength={400}
            value={commentaire}
            onChange={(e) => setCommentaire(e.target.value)}
            placeholder={note <= 3 ? "Que s'est-il passé ? (facultatif)" : "Un commentaire ? (facultatif)"}
          />
          <button
            type="button"
            className="mt-3 w-full rounded-xl bg-[#1a3a5c] py-3 font-semibold text-white disabled:opacity-60"
            onClick={() => envoyer.mutate()}
            disabled={envoyer.isPending}
          >
            {envoyer.isPending ? "Envoi…" : "Envoyer mon avis"}
          </button>
          {envoyer.error && <p className="mt-2 text-sm text-red-700">{envoyer.error instanceof Error ? envoyer.error.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"}</p>}
        </>
      )}
    </section>
  );
}

function Reclamation({ token, info }: { token: string; info: NonNullable<SuiviClientReponse["reclamation"]> }) {
  const qc = useQueryClient();
  const [ouvert, setOuvert] = useState(false);
  const [type, setType] = useState("");
  const [description, setDescription] = useState("");
  const [telephone, setTelephone] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const envoyer = useMutation({
    mutationFn: () => api.suiviClient.reclamation({ token, type, description: description.trim(), telephone: telephone.trim() || undefined, photo: photo ?? undefined }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["suivi-client", token] }),
  });
  if (envoyer.isSuccess) {
    return (
      <section className="rounded-2xl bg-white p-5 text-center shadow-sm">
        <CheckCircle2 className="mx-auto h-8 w-8 text-green-600" />
        <p className="mt-2 font-semibold text-slate-900">Votre signalement a bien été transmis.</p>
        <p className="mt-1 text-sm text-slate-600">Notre équipe vous recontactera rapidement.</p>
      </section>
    );
  }
  if (info.nb >= info.max) return <p className="rounded-2xl bg-white p-4 text-center text-sm text-slate-600 shadow-sm">Vos signalements ont été transmis : notre équipe vous contactera.</p>;
  if (!ouvert) {
    return (
      <button type="button" onClick={() => setOuvert(true)} className="w-full rounded-2xl border border-slate-300 bg-white py-3 text-sm font-semibold text-slate-700 shadow-sm">
        Un problème avec cette livraison ? Le signaler
      </button>
    );
  }
  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Signaler un problème</h2>
      <div className="mt-3 grid gap-2">
        {Object.entries(info.types).map(([id, l]) => (
          <button key={id} type="button" aria-pressed={type === id} onClick={() => setType(id)}
            className={cn("rounded-xl border-2 px-3 py-2.5 text-left text-sm", type === id ? "border-[#1a3a5c] bg-slate-50 font-semibold" : "border-slate-200")}>{l}</button>
        ))}
      </div>
      <textarea className="mt-3 w-full rounded-xl border border-slate-200 p-3 text-sm" rows={3} maxLength={600} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Décrivez le problème…" />
      <input className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm" inputMode="tel" value={telephone} onChange={(e) => setTelephone(e.target.value)} placeholder="Votre numéro pour vous rappeler (facultatif)" />
      <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-600">
        <Camera className="h-5 w-5" /> {photo ? "Photo ajoutée ✓" : "Ajouter une photo (facultatif)"}
        <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhoto(await compressImage(f)); }} />
      </label>
      <button type="button" className="mt-3 w-full rounded-xl bg-[#1a3a5c] py-3 font-semibold text-white disabled:opacity-60" disabled={!type || description.trim().length < 5 || envoyer.isPending} onClick={() => envoyer.mutate()}>
        {envoyer.isPending ? "Envoi…" : "Envoyer mon signalement"}
      </button>
      {envoyer.error && <p className="mt-2 text-sm text-red-700">{envoyer.error instanceof Error ? envoyer.error.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"}</p>}
    </section>
  );
}
