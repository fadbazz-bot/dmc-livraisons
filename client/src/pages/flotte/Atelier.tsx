import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Plus, Wrench } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { AtelierReponse, InterventionAtelier, TypeIntervention } from "@/types/chauffeur";

const dateFr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");
const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Africa/Dakar" });
const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");

export default function AtelierPage() {
  const { user } = useAuth();
  const [modal, setModal] = useState<"nouvelle" | InterventionAtelier | null>(null);
  const [clore, setClore] = useState<InterventionAtelier | null>(null);
  const peut = user?.role === "admin" || user?.role === "chef_flotte";
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-atelier"], queryFn: () => api.flotteSuivi.atelier(user!.email), enabled: !!user });
  return (
    <FlotteLayout subtitle="Véhicules immobilisés, réparations et entretiens">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-slate-600">Un véhicule déclaré à l'atelier <strong>n'est plus proposé dans les tournées</strong> tant qu'il n'est pas sorti. À la clôture, le coût est ajouté automatiquement aux dépenses et le compteur d'entretien est remis à jour.</p>
        {peut && <button className="btn-primary gap-2" onClick={() => setModal("nouvelle")}><Plus className="h-4 w-4" /> Mettre un véhicule à l'atelier</button>}
      </div>
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{msg(error)}</p>}
      {data && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card p-4 text-center"><div className="text-2xl font-semibold">{data.resume.enCours}</div><div className="text-xs text-slate-500">À l'atelier</div></div>
            <div className="card p-4 text-center"><div className={cn("text-2xl font-semibold", data.resume.enRetard ? "text-red-700" : "")}>{data.resume.enRetard}</div><div className="text-xs text-slate-500">Sortie en retard</div></div>
            <div className="card p-4 text-center"><div className="text-2xl font-semibold">{data.resume.coutMois.toLocaleString("fr-FR")} F</div><div className="text-xs text-slate-500">Coût des interventions ce mois</div></div>
          </div>
          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-900">En cours</h2>
            <div className="space-y-2">
              {data.ouvertes.map((i) => (
                <article key={i.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-semibold text-slate-900"><Wrench className="h-4 w-4 text-brand-700" />{i.plaque}<span className="font-normal text-slate-500">· {i.typeLabel}</span>
                      {i.enRetard && <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800"><AlertTriangle className="h-3 w-3" />Sortie en retard</span>}</div>
                    <p className="text-sm text-slate-700">{i.description}</p>
                    <p className="text-xs text-slate-500">Entré le {dateFr(i.entree)} · sortie prévue {dateFr(i.sortiePrevue)} · {i.joursImmobilise} j d'immobilisation{i.atelier ? ` · ${i.atelier}` : ""}{i.coutEstime ? ` · estimé ${i.coutEstime.toLocaleString("fr-FR")} F` : ""}</p>
                  </div>
                  {peut && <div className="flex gap-2"><button className="btn-outline" onClick={() => setModal(i)}>Modifier</button><button className="btn-primary gap-1.5" onClick={() => setClore(i)}><CheckCircle2 className="h-4 w-4" />Sorti de l'atelier</button></div>}
                </article>
              ))}
              {data.ouvertes.length === 0 && <p className="card p-6 text-center text-sm text-slate-500">Aucun véhicule à l'atelier.</p>}
            </div>
          </section>
          {data.terminees.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Historique</h2>
              <div className="card overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-3 py-2">Véhicule</th><th className="px-3 py-2">Intervention</th><th className="px-3 py-2">Entrée</th><th className="px-3 py-2">Sortie</th><th className="px-3 py-2 text-right">Jours</th><th className="px-3 py-2 text-right">Coût</th></tr></thead>
                <tbody>{data.terminees.map((i) => <tr key={i.id} className="border-b border-slate-100"><td className="px-3 py-2 font-medium">{i.plaque}</td><td className="px-3 py-2">{i.typeLabel}<div className="text-xs text-slate-500">{i.description}{i.statut === "annule" ? " (annulée)" : ""}</div></td><td className="px-3 py-2">{dateFr(i.entree)}</td><td className="px-3 py-2">{dateFr(i.sortie)}</td><td className="px-3 py-2 text-right">{i.joursImmobilise ?? "—"}</td><td className="px-3 py-2 text-right">{i.coutReel ? `${i.coutReel.toLocaleString("fr-FR")} F` : "—"}</td></tr>)}</tbody>
              </table></div>
            </section>
          )}
          {modal && <ModaleIntervention data={data} existante={modal === "nouvelle" ? undefined : modal} onClose={() => setModal(null)} />}
          {clore && <ModaleSortie i={clore} onClose={() => setClore(null)} />}
        </div>
      )}
    </FlotteLayout>
  );
}

function ModaleIntervention({ data, existante, onClose }: { data: AtelierReponse; existante?: InterventionAtelier; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [plaque, setPlaque] = useState(existante?.plaque ?? "");
  const [type, setType] = useState<TypeIntervention>(existante?.type ?? "reparation");
  const [description, setDescription] = useState(existante?.description ?? "");
  const [entree, setEntree] = useState(existante?.entree ?? aujourdhui());
  const [sortiePrevue, setSortiePrevue] = useState(existante?.sortiePrevue ?? "");
  const [atelier, setAtelier] = useState(existante?.atelier ?? "");
  const [cout, setCout] = useState(existante?.coutEstime ? String(existante.coutEstime) : "");
  const m = useMutation({
    mutationFn: () => api.flotteSuivi.majIntervention({ acteurEmail: user!.email, id: existante?.id, plaque, type, description: description.trim(), entree, sortiePrevue: sortiePrevue || undefined, atelier: atelier.trim() || undefined, coutEstime: cout ? Number(cout.replace(/\s/g, "")) : undefined }),
    onSuccess: () => { toast.success("Intervention enregistrée"); for (const k of ["flotte-atelier", "flotte-prevision", "flotte-planif"]) void qc.invalidateQueries({ queryKey: [k] }); onClose(); },
    onError: (e) => toast.error(msg(e)),
  });
  return (
    <Modal open onClose={onClose} title={existante ? "Modifier l'intervention" : "Mettre un véhicule à l'atelier"} size="md"
      footer={<><button className="btn-outline" onClick={onClose}>Annuler</button><button className="btn-primary" onClick={() => m.mutate()} disabled={m.isPending}>{m.isPending ? "Enregistrement…" : "Enregistrer"}</button></>}>
      <div className="space-y-3">
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Véhicule</span><select id="at-plaque" className="input w-full" value={plaque} onChange={(e) => setPlaque(e.target.value)} disabled={!!existante}><option value="">— Choisir —</option>{data.plaques.map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Type d'intervention</span><select id="at-type" className="input w-full" value={type} onChange={(e) => setType(e.target.value as TypeIntervention)}>{Object.entries(data.types).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Description</span><input id="at-desc" className="input w-full" maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex. boîte de vitesses, vidange + freins avant" /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Entrée</span><input type="date" className="input w-full" value={entree} onChange={(e) => setEntree(e.target.value)} /></label>
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Sortie prévue</span><input type="date" className="input w-full" value={sortiePrevue} onChange={(e) => setSortiePrevue(e.target.value)} /></label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Garage / atelier</span><input className="input w-full" value={atelier} onChange={(e) => setAtelier(e.target.value)} /></label>
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Coût estimé (FCFA)</span><input className="input w-full" inputMode="numeric" value={cout} onChange={(e) => setCout(e.target.value)} /></label>
        </div>
      </div>
    </Modal>
  );
}

function ModaleSortie({ i, onClose }: { i: InterventionAtelier; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [sortie, setSortie] = useState(aujourdhui());
  const [cout, setCout] = useState(i.coutEstime ? String(i.coutEstime) : "");
  const [km, setKm] = useState("");
  const m = useMutation({
    mutationFn: (annuler: boolean) => api.flotteSuivi.cloreIntervention({ acteurEmail: user!.email, id: i.id, annuler, sortie, coutReel: cout ? Number(cout.replace(/\s/g, "")) : undefined, km: km ? Number(km) : undefined }),
    onSuccess: (r) => { toast.success(r.depenseCreee ? "Véhicule sorti, coût ajouté aux dépenses" : "Véhicule sorti de l'atelier"); for (const k of ["flotte-atelier", "flotte-prevision", "flotte-planif", "flotte-depenses", "flotte-pilotage"]) void qc.invalidateQueries({ queryKey: [k] }); onClose(); },
    onError: (e) => toast.error(msg(e)),
  });
  return (
    <Modal open onClose={onClose} title={`Sortie de l'atelier — ${i.plaque}`} size="md"
      footer={<><button className="btn-ghost text-red-700" onClick={() => { if (window.confirm("Annuler cette intervention (le véhicule redevient disponible, aucun coût enregistré) ?")) m.mutate(true); }}>Annuler l'intervention</button><button className="btn-primary" onClick={() => m.mutate(false)} disabled={m.isPending}>{m.isPending ? "Enregistrement…" : "Confirmer la sortie"}</button></>}>
      <div className="space-y-3">
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Date de sortie</span><input type="date" className="input w-full" value={sortie} onChange={(e) => setSortie(e.target.value)} /></label>
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Coût réel facturé (FCFA)</span><input id="at-cout" className="input w-full" inputMode="numeric" value={cout} onChange={(e) => setCout(e.target.value)} placeholder="Ajouté automatiquement aux dépenses" /></label>
        {i.type === "entretien" && <label className="block text-sm"><span className="mb-1 block text-slate-600">Kilométrage du compteur à la sortie</span><input className="input w-full" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} placeholder="Remet à zéro le compteur d'entretien" /></label>}
      </div>
    </Modal>
  );
}
