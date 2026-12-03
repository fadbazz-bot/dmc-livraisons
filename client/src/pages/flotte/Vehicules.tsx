import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ClipboardCheck, Fuel, Pencil, Wrench } from "lucide-react";
import { PhotoFlotte } from "@/components/flotte/PhotoFlotte";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { BarreFiltres } from "@/components/FiltresPortee";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { useFiltres } from "@/lib/useFiltres";
import { periodeDepuisPreset } from "@/lib/periode";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { POINTS_CHECKLIST, type ControleVehicule, type VehiculeFlotte } from "@/types/chauffeur";

const fcfa = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} FCFA`;
const dateFr = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
const CARB: Record<string, string> = { plein: "Plein", "3/4": "3/4", "1/2": "1/2", "1/4": "1/4", reserve: "Réserve" };

export default function VehiculesPage() {
  const { user } = useAuth();
  const f = useFiltres(periodeDepuisPreset("30"));
  const [onglet, setOnglet] = useState<"vehicules" | "controles">("vehicules");
  const [edition, setEdition] = useState<VehiculeFlotte | null>(null);

  const veh = useQuery({
    queryKey: ["flotte-vehicules", f.dateDebut, f.dateFin],
    queryFn: () => api.flotteSuivi.vehicules(user!.email, f.dateDebut, f.dateFin),
    enabled: !!user,
  });
  const ctl = useQuery({
    queryKey: ["flotte-controles", f.dateDebut, f.dateFin],
    queryFn: () => api.flotteSuivi.controles(user!.email, f.dateDebut, f.dateFin),
    enabled: !!user && onglet === "controles",
  });
  const peutModifier = user?.role === "admin" || user?.role === "chef_flotte";

  return (
    <FlotteLayout subtitle="Véhicules : kilométrage, carburant, entretien" rightSlot={<BarreFiltres f={f} />}>
      <div className="mb-4 inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
        {([["vehicules", "Véhicules", Fuel], ["controles", "Contrôles départ / retour", ClipboardCheck]] as const).map(([id, label, Ic]) => (
          <button key={id} onClick={() => setOnglet(id)} className={cn("flex items-center gap-1.5 rounded-ctl px-3 py-1.5 font-medium", onglet === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>
            <Ic className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {onglet === "vehicules" && (
        <>
          {veh.isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
          {veh.error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{veh.error instanceof Error ? veh.error.message : "Erreur"}</p>}
          <div className="grid gap-3 lg:grid-cols-2">
            {veh.data?.vehicules.map((v) => <CarteVehicule key={v.plaque} v={v} peutModifier={peutModifier} onEdit={() => setEdition(v)} />)}
          </div>
          {veh.data && veh.data.vehicules.length === 0 && <p className="text-sm text-slate-500">Aucun véhicule : ajoutez des chauffeurs avec leur plaque dans les Référentiels.</p>}
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            Les kilomètres viennent du compteur (relevés de départ, retour et pleins saisis par le chauffeur) ; à défaut, de la trace GPS. Consommation = litres ÷ km × 100 ; coût au km = montant des pleins ÷ km.
            Ces chiffres ne sont fiables qu'à partir de deux relevés de compteur sur la période.
          </p>
        </>
      )}

      {onglet === "controles" && (
        <div className="space-y-2">
          {ctl.isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
          {ctl.data?.controles.length === 0 && <p className="text-sm text-slate-500">Aucun contrôle sur cette période.</p>}
          {ctl.data?.controles.map((c) => <LigneControle key={c.id} c={c} />)}
        </div>
      )}

      {edition && <ModaleEntretien v={edition} onClose={() => setEdition(null)} />}
    </FlotteLayout>
  );
}

function CarteVehicule({ v, peutModifier, onEdit }: { v: VehiculeFlotte; peutModifier: boolean; onEdit: () => void }) {
  const e = v.entretien;
  const kmPeriode = v.kmCompteur ?? (v.kmGps || null);
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-lg font-semibold tracking-wide text-slate-900">{v.plaque}</div>
          <div className="text-xs text-slate-500">{v.chauffeurs.join(", ") || "Aucun chauffeur"}{v.libelle ? ` · ${v.libelle}` : ""}{v.capaciteT ? ` · ${v.capaciteT} t` : " · capacité non renseignée"}</div>
        </div>
        {peutModifier && <button className="btn-outline gap-1.5" onClick={onEdit}><Pencil className="h-3.5 w-3.5" /> Modifier</button>}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
        <Item l="Kilométrage compteur" v={v.dernierKm ? `${v.dernierKm.toLocaleString("fr-FR")} km` : "—"} />
        <Item l="Km sur la période" v={kmPeriode ? `${kmPeriode} km${v.kmCompteur === null ? " (GPS)" : ""}` : "—"} />
        <Item l="Pleins" v={v.pleins ? `${v.pleins} · ${v.litres} L` : "—"} />
        <Item l="Carburant payé" v={v.montant ? fcfa(v.montant) : "—"} />
        <Item l="Consommation" v={v.consoL100 !== null ? `${v.consoL100} L/100 km` : "—"} />
        <Item l="Coût au km" v={v.coutKm !== null ? `${v.coutKm} FCFA/km` : "—"} />
      </dl>
      <div className={cn("mt-3 flex items-center gap-2 rounded-lg p-2 text-sm",
        e.statut === "depasse" ? "bg-red-50 text-red-800" : e.statut === "bientot" ? "bg-amber-50 text-amber-800" : e.statut === "ok" ? "bg-green-50 text-green-800" : "bg-slate-50 text-slate-500")}>
        <Wrench className="h-4 w-4 shrink-0" />
        {e.statut === "inconnu" && "Entretien non paramétré"}
        {e.statut === "ok" && `Prochain entretien dans ${e.restantKm} km`}
        {e.statut === "bientot" && `Entretien à prévoir : dans ${e.restantKm} km`}
        {e.statut === "depasse" && `Entretien dépassé de ${Math.abs(e.restantKm ?? 0)} km`}
      </div>
      {v.controles.anomalies > 0 && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-800"><AlertTriangle className="h-3.5 w-3.5" /> {v.controles.anomalies} contrôle(s) avec dommage ou problème signalé</p>
      )}
    </div>
  );
}

function Item({ l, v }: { l: string; v: string }) {
  return <div><dt className="text-xs text-slate-500">{l}</dt><dd className="font-medium text-slate-900">{v}</dd></div>;
}

function LigneControle({ c }: { c: ControleVehicule }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <div className={cn("card p-3", c.etat !== "ok" && "border-amber-300")}>
      <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOuvert((o) => !o)}>
        <div className="font-medium text-slate-900">{c.plaque} <span className="text-xs font-normal text-slate-500">· {c.chauffeur} · {c.type === "depart" ? "Départ" : "Retour"} · {dateFr(c.at)}</span></div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-600">{c.km.toLocaleString("fr-FR")} km · carburant {CARB[c.carburant] ?? c.carburant}</span>
          {c.proprete && <span className={cn("rounded-full px-2 py-0.5 font-medium", c.proprete === "sale" ? "bg-red-100 text-red-800" : c.proprete === "propre" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800")}>{c.proprete === "sale" ? "Sale" : c.proprete === "propre" ? "Propre" : "Correcte"}</span>}
          {c.checklist && (POINTS_CHECKLIST.filter((x) => c.checklist![x.id] === false).length > 0
            ? <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">Check-list : {POINTS_CHECKLIST.filter((x) => c.checklist![x.id] === false).map((x) => x.label.split(" (")[0].toLowerCase()).join(", ")} à vérifier</span>
            : <span className="rounded-full bg-green-100 px-2 py-0.5 font-medium text-green-800">Check-list OK</span>)}
          {c.etat !== "ok" && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">{c.etat === "dommage" ? "Dommage" : "Problème"}</span>}
        </div>
      </button>
      {c.remarque && <p className="mt-1 text-sm text-slate-700">{c.remarque}</p>}
      {ouvert && (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(c.fichiersCompteur ?? []).map((id) => <PhotoFlotte key={id} fileId={id} alt="Tableau de bord" legende="Tableau de bord" />)}
          {c.fichiers.map((id) => <PhotoFlotte key={id} fileId={id} alt="État du camion" legende="État du camion" />)}
        </div>
      )}
    </div>
  );
}

function ModaleEntretien({ v, onClose }: { v: VehiculeFlotte; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [libelle, setLibelle] = useState(v.libelle);
  const [intervalle, setIntervalle] = useState(v.entretien.intervalleKm ? String(v.entretien.intervalleKm) : "");
  const [dernierKm, setDernierKm] = useState(v.entretien.dernierKm ? String(v.entretien.dernierKm) : "");
  const [dernierDate, setDernierDate] = useState(v.entretien.dernierDate ?? "");
  const [capacite, setCapacite] = useState(v.capaciteT ? String(v.capaciteT) : "");

  const m = useMutation({
    mutationFn: () => api.flotteSuivi.majVehicule({
      acteurEmail: user!.email, plaque: v.plaque, libelle: libelle.trim(),
      intervalleKm: Number(intervalle) || 0, dernierEntretienKm: Number(dernierKm) || 0, dernierEntretienDate: dernierDate,
      capaciteT: parseFloat(capacite.replace(",", ".")) || 0,
    }),
    onSuccess: () => { toast.success("Entretien enregistré"); void qc.invalidateQueries({ queryKey: ["flotte-vehicules"] }); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });

  return (
    <Modal open onClose={onClose} title={`Camion — ${v.plaque}`} size="sm"
      footer={<><button className="btn-outline" onClick={onClose}>Annuler</button><button className="btn-primary" onClick={() => m.mutate()} disabled={m.isPending}>{m.isPending ? "Enregistrement…" : "Enregistrer"}</button></>}>
      <div className="space-y-3">
        <div><label className="label" htmlFor="lib">Description du véhicule</label><input id="lib" className="input w-full" value={libelle} onChange={(e) => setLibelle(e.target.value)} placeholder="Ex. Camion 3,5 t Isuzu" /></div>
        <div><label className="label" htmlFor="cap">Charge utile du camion (tonnes)</label><input id="cap" className="input w-full" inputMode="decimal" value={capacite} onChange={(e) => setCapacite(e.target.value)} placeholder="Ex. 10" /><p className="mt-1 text-xs text-slate-500">Sert à calculer le taux de remplissage (tonnage chargé ÷ charge utile).</p></div>
        <div><label className="label" htmlFor="int">Entretien tous les (km)</label><input id="int" className="input w-full" inputMode="numeric" value={intervalle} onChange={(e) => setIntervalle(e.target.value)} placeholder="Ex. 10000" /></div>
        <div><label className="label" htmlFor="dk">Compteur au dernier entretien (km)</label><input id="dk" className="input w-full" inputMode="numeric" value={dernierKm} onChange={(e) => setDernierKm(e.target.value)} /></div>
        <div><label className="label" htmlFor="dd">Date du dernier entretien</label><input id="dd" type="date" className="input w-full" value={dernierDate} onChange={(e) => setDernierDate(e.target.value)} /></div>
        <p className="text-xs text-slate-500">Une alerte est envoyée au responsable (Google Chat + email) {" "}500 km avant l'échéance, puis si elle est dépassée.</p>
      </div>
    </Modal>
  );
}
