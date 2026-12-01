import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Scale, Trash2, Truck } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { BarreFiltres } from "@/components/FiltresPortee";
import { Modal } from "@/components/Modal";
import { MultiPhotoCapture } from "@/components/MultiPhotoCapture";
import { PhotoFlotte } from "@/components/flotte/PhotoFlotte";
import { useToast } from "@/components/Toast";
import { useFiltres } from "@/lib/useFiltres";
import { periodeDepuisPreset } from "@/lib/periode";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { Chargement, ResumeChargements } from "@/types/chauffeur";

const dateFr = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
const nombre = (s: string) => parseFloat(s.replace(/\s/g, "").replace(",", "."));
const tonnes = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} t`;

/** Barre de remplissage : vert à partir de la cible, ambre en dessous, rouge en surcharge. */
function BarreTaux({ taux, cible }: { taux: number | null; cible: number }) {
  if (taux === null) return <span className="text-xs text-slate-400">capacité inconnue</span>;
  const couleur = taux > 100 ? "bg-red-500" : taux >= cible ? "bg-green-500" : "bg-amber-500";
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100"><div className={cn("h-full", couleur)} style={{ width: `${Math.min(100, taux)}%` }} /></div>
      <span className={cn("text-sm font-semibold", taux > 100 ? "text-red-700" : taux >= cible ? "text-green-700" : "text-amber-700")}>{taux} %</span>
    </div>
  );
}

function Tuile({ titre, r, cible }: { titre: string; r: ResumeChargements; cible: number }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{titre}</div>
      <div className="mt-1 flex items-baseline gap-3">
        <span className="text-2xl font-semibold text-slate-900">{tonnes(r.tonnageT)}</span>
        <span className="text-sm text-slate-500">{r.nb} chargement{r.nb > 1 ? "s" : ""}</span>
      </div>
      <div className="mt-2"><BarreTaux taux={r.tauxPct} cible={cible} /></div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {r.sousRemplis > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">{r.sousRemplis} sous-rempli{r.sousRemplis > 1 ? "s" : ""}</span>}
        {r.surcharges > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">{r.surcharges} surcharge{r.surcharges > 1 ? "s" : ""}</span>}
        {r.sousRemplis === 0 && r.surcharges === 0 && r.nb > 0 && <span className="text-slate-500">Rien à signaler</span>}
      </div>
    </div>
  );
}

export default function ChargementsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const f = useFiltres(periodeDepuisPreset("30"));
  const [ajout, setAjout] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ["flotte-chargements", f.dateDebut, f.dateFin],
    queryFn: () => api.flotteSuivi.chargements(user!.email, f.dateDebut, f.dateFin),
    enabled: !!user,
  });
  const peutSupprimer = user?.role === "admin" || user?.role === "chef_flotte";
  const suppr = useMutation({
    mutationFn: (id: string) => api.flotteSuivi.supprimerChargement(user!.email, id),
    onSuccess: () => { toast.success("Chargement supprimé"); void qc.invalidateQueries({ queryKey: ["flotte-chargements"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });
  const cible = data?.resume.ciblePct ?? 80;

  return (
    <FlotteLayout subtitle="Tonnage chargé et taux de remplissage des camions" rightSlot={<BarreFiltres f={f} />}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-slate-600">
          Taux de remplissage = tonnage chargé ÷ charge utile du camion. Objectif : <strong>{cible} % ou plus</strong> (camion plein). Les chauffeurs DMC déclarent leur tonnage dans l'application avant la tournée ;
          les camions <strong>sous-traitants</strong> se saisissent ici.
        </p>
        <button className="btn-primary gap-2" onClick={() => setAjout(true)}><Plus className="h-4 w-4" /> Ajouter un chargement</button>
      </div>

      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      {data && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Tuile titre="Tous les camions" r={data.resume.total} cible={cible} />
            <Tuile titre="Camions DMC" r={data.resume.interne} cible={cible} />
            <Tuile titre="Sous-traitants" r={data.resume.sousTraitant} cible={cible} />
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Date</th><th className="px-3 py-2">Camion</th><th className="px-3 py-2">Chargé</th><th className="px-3 py-2">Capacité</th>
                  <th className="px-3 py-2">Remplissage</th><th className="px-3 py-2">Livr.</th><th className="px-3 py-2">Ticket</th><th />
                </tr>
              </thead>
              <tbody>
                {data.chargements.map((c) => <Ligne key={c.id} c={c} cible={cible} peutSupprimer={peutSupprimer} onSuppr={() => { if (window.confirm(`Supprimer ce chargement (${c.plaque}, ${tonnes(c.tonnageT)}) ?`)) suppr.mutate(c.id); }} />)}
                {data.chargements.length === 0 && <tr><td colSpan={8} className="px-3 py-8 text-center text-slate-500">Aucun chargement sur cette période.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
      {ajout && <ModaleAjout suggestions={data?.sousTraitants ?? []} onClose={() => setAjout(false)} />}
    </FlotteLayout>
  );
}

function Ligne({ c, cible, peutSupprimer, onSuppr }: { c: Chargement; cible: number; peutSupprimer: boolean; onSuppr: () => void }) {
  const [photo, setPhoto] = useState(false);
  return (
    <>
      <tr className="border-b border-slate-100 align-top">
        <td className="whitespace-nowrap px-3 py-2 text-slate-600">{dateFr(c.at)}</td>
        <td className="px-3 py-2">
          <div className="flex items-center gap-1.5 font-medium text-slate-900"><Truck className="h-3.5 w-3.5 text-slate-400" /> {c.plaque}
            <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] font-semibold", c.type === "interne" ? "bg-brand-50 text-brand-800" : "bg-violet-100 text-violet-800")}>{c.type === "interne" ? "DMC" : "Sous-traitant"}</span>
          </div>
          <div className="text-xs text-slate-500">{c.type === "sous_traitant" ? `${c.transporteur}${c.chauffeur ? ` · ${c.chauffeur}` : ""}` : c.chauffeur}</div>
        </td>
        <td className="px-3 py-2 font-medium">{tonnes(c.tonnageT)}</td>
        <td className="px-3 py-2 text-slate-600">{c.capaciteT ? tonnes(c.capaciteT) : "—"}</td>
        <td className="px-3 py-2"><BarreTaux taux={c.tauxPct} cible={cible} /></td>
        <td className="px-3 py-2 text-slate-600">{c.nbLivraisons ?? "—"}</td>
        <td className="px-3 py-2">{c.fichier ? <button className="text-xs text-brand-700 underline" onClick={() => setPhoto((p) => !p)}>{photo ? "Masquer" : "Voir"}</button> : <span className="text-slate-300">—</span>}</td>
        <td className="px-3 py-2 text-right">{peutSupprimer && <button className="btn-ghost p-1.5 text-slate-400 hover:text-red-600" onClick={onSuppr} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button>}</td>
      </tr>
      {photo && c.fichier && <tr><td colSpan={8} className="px-3 pb-3"><div className="w-40"><PhotoFlotte fileId={c.fichier} alt="Ticket de pesée" legende={c.remarque || "Ticket de pesée"} /></div></td></tr>}
    </>
  );
}

function ModaleAjout({ suggestions, onClose }: { suggestions: { plaque: string; transporteur: string; capaciteT: number | null; chauffeur: string }[]; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const chauffeurs = useQuery({ queryKey: ["flotte-chauffeurs-actifs"], queryFn: () => api.flotteChauffeurs.list(false), staleTime: 300000 });
  const [type, setType] = useState<"sous_traitant" | "interne">("sous_traitant");
  const [plaque, setPlaque] = useState("");
  const [transporteur, setTransporteur] = useState("");
  const [capacite, setCapacite] = useState("");
  const [chauffeurNom, setChauffeurNom] = useState("");
  const [chauffeurId, setChauffeurId] = useState("");
  const [tonnage, setTonnage] = useState("");
  const [nbLiv, setNbLiv] = useState("");
  const [remarque, setRemarque] = useState("");
  const [ticket, setTicket] = useState<string[]>([]);
  const [date, setDate] = useState(new Date().toLocaleDateString("sv-SE", { timeZone: "Africa/Dakar" }));
  const cap = nombre(capacite);
  const t = nombre(tonnage);
  const taux = type === "sous_traitant" && isFinite(cap) && cap > 0 && isFinite(t) && t > 0 ? Math.round((t / cap) * 1000) / 10 : null;

  function choisirPlaque(v: string) {
    setPlaque(v);
    const s = suggestions.find((x) => x.plaque === v.trim().toUpperCase());
    if (s) { setTransporteur(s.transporteur); if (s.capaciteT) setCapacite(String(s.capaciteT)); if (s.chauffeur) setChauffeurNom(s.chauffeur); }
  }

  const m = useMutation({
    mutationFn: () => api.flotteSuivi.ajouterChargement({
      acteurEmail: user!.email, type, tonnage: t, date,
      ...(type === "sous_traitant"
        ? { plaque: plaque.trim().toUpperCase(), transporteur: transporteur.trim(), capaciteT: cap, chauffeurNom: chauffeurNom.trim(), nbLivraisons: nbLiv ? Number(nbLiv) : undefined }
        : { chauffeurId }),
      remarque: remarque.trim() || undefined, photoTicket: ticket[0],
    }),
    onSuccess: (r) => { toast.success(r.tauxPct !== null ? `Chargement enregistré — remplissage ${r.tauxPct} %` : "Chargement enregistré"); void qc.invalidateQueries({ queryKey: ["flotte-chargements"] }); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"),
  });

  function valider() {
    if (!isFinite(t) || t <= 0) { toast.error("Indiquez le tonnage chargé (en tonnes)."); return; }
    if (type === "sous_traitant") {
      if (!plaque.trim()) { toast.error("Indiquez la plaque du camion."); return; }
      if (!transporteur.trim()) { toast.error("Indiquez le transporteur."); return; }
      if (!isFinite(cap) || cap <= 0) { toast.error("Indiquez la capacité du camion (charge utile, en tonnes)."); return; }
    } else if (!chauffeurId) { toast.error("Choisissez le chauffeur."); return; }
    m.mutate();
  }

  return (
    <Modal open onClose={onClose} title="Ajouter un chargement" size="md"
      footer={<><button className="btn-outline" onClick={onClose}>Annuler</button><button className="btn-primary gap-2" onClick={valider} disabled={m.isPending}><Scale className="h-4 w-4" /> {m.isPending ? "Enregistrement…" : "Enregistrer"}</button></>}>
      <div className="space-y-3">
        <div className="inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
          {([["sous_traitant", "Camion sous-traitant"], ["interne", "Camion DMC"]] as const).map(([id, l]) => (
            <button key={id} onClick={() => setType(id)} className={cn("rounded-ctl px-3 py-1.5 font-medium", type === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
          ))}
        </div>
        {type === "sous_traitant" ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="ch-pl">Plaque</label>
                <input id="ch-pl" className="input w-full uppercase" list="plaques-st" value={plaque} onChange={(e) => choisirPlaque(e.target.value)} placeholder="Ex. AB-123-CD" />
                <datalist id="plaques-st">{suggestions.map((s) => <option key={s.plaque} value={s.plaque}>{s.transporteur}</option>)}</datalist>
              </div>
              <div><label className="label" htmlFor="ch-tr">Transporteur</label><input id="ch-tr" className="input w-full" value={transporteur} onChange={(e) => setTransporteur(e.target.value)} placeholder="Société sous-traitante" /></div>
              <div><label className="label" htmlFor="ch-cap">Capacité du camion (t)</label><input id="ch-cap" className="input w-full" inputMode="decimal" value={capacite} onChange={(e) => setCapacite(e.target.value)} placeholder="Ex. 20" /></div>
              <div><label className="label" htmlFor="ch-chn">Chauffeur (facultatif)</label><input id="ch-chn" className="input w-full" value={chauffeurNom} onChange={(e) => setChauffeurNom(e.target.value)} /></div>
            </div>
          </>
        ) : (
          <div>
            <label className="label" htmlFor="ch-id">Chauffeur DMC</label>
            <select id="ch-id" className="input w-full" value={chauffeurId} onChange={(e) => setChauffeurId(e.target.value)}>
              <option value="">— choisir —</option>
              {chauffeurs.data?.map((c) => <option key={c.id} value={c.id}>{c.nom} — {c.plaque}</option>)}
            </select>
            <p className="mt-1 text-xs text-slate-500">La capacité est celle enregistrée pour ce camion (page Véhicules).</p>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-1">
            <label className="label" htmlFor="ch-t">Tonnage chargé (t)</label>
            <input id="ch-t" className="input w-full text-lg" inputMode="decimal" value={tonnage} onChange={(e) => setTonnage(e.target.value)} placeholder="Ex. 14" />
            {taux !== null && <p className={cn("mt-1 text-sm font-medium", taux > 100 ? "text-red-700" : taux >= 80 ? "text-green-700" : "text-amber-700")}>{taux > 100 ? `Surcharge : ${taux} %` : `Remplissage : ${taux} %`}</p>}
          </div>
          <div><label className="label" htmlFor="ch-d">Date</label><input id="ch-d" type="date" className="input w-full" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          {type === "sous_traitant" && <div><label className="label" htmlFor="ch-n">Livraisons (facultatif)</label><input id="ch-n" className="input w-full" inputMode="numeric" value={nbLiv} onChange={(e) => setNbLiv(e.target.value)} /></div>}
        </div>
        <MultiPhotoCapture label="Ticket de pesée ou photo (facultatif)" values={ticket} onChange={setTicket} maxPhotos={1} />
        <div><label className="label" htmlFor="ch-r">Remarque</label><input id="ch-r" className="input w-full" value={remarque} onChange={(e) => setRemarque(e.target.value)} /></div>
      </div>
    </Modal>
  );
}
