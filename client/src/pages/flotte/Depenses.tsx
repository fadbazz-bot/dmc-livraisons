import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import type { CibleDepense, DepenseFlotte, DepensesReponse } from "@/types/chauffeur";

const dateFr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Africa/Dakar" });
const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");

export default function DepensesPage() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<{ dep?: DepenseFlotte } | null>(null);
  const autorise = user?.role === "admin" || user?.role === "chef_flotte";
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-depenses"], queryFn: () => api.flotteSuivi.depenses(user!.email), enabled: !!user && autorise });
  const suppr = useMutation({
    mutationFn: (id: string) => api.flotteSuivi.supprimerDepense(user!.email, id),
    onSuccess: () => { toast.success("Dépense supprimée"); void qc.invalidateQueries({ queryKey: ["flotte-depenses"] }); void qc.invalidateQueries({ queryKey: ["flotte-pilotage"] }); },
    onError: (e) => toast.error(msg(e)),
  });
  return (
    <FlotteLayout subtitle="Salaires, assurance, entretien, sous-traitance : la base du coût réel">
      {!autorise ? <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Réservé à l'administrateur et au responsable des chauffeurs.</p> : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-2xl text-sm text-slate-600">
              Le carburant est déjà compté automatiquement. Saisissez ici le reste : <strong>salaires, assurance, amortissement</strong> (en dépense <em>mensuelle</em>, proratisée au jour), les réparations, les péages et ce que vous payez aux <strong>transporteurs sous-traitants</strong>.
            </p>
            <button className="btn-primary gap-2" onClick={() => setEdit({})}><Plus className="h-4 w-4" /> Ajouter une dépense</button>
          </div>
          {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
          {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{msg(error)}</p>}
          {data && (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-3 py-2">Date</th><th className="px-3 py-2">Concerne</th><th className="px-3 py-2">Catégorie</th><th className="px-3 py-2 text-right">Montant</th><th className="px-3 py-2">Rythme</th><th className="px-3 py-2">Note</th><th /></tr></thead>
                <tbody>
                  {data.depenses.map((d) => (
                    <tr key={d.id} className="border-b border-slate-100">
                      <td className="whitespace-nowrap px-3 py-2">{dateFr(d.date)}</td>
                      <td className="px-3 py-2"><div className="font-medium text-slate-900">{d.refLabel}</div><div className="text-xs text-slate-500">{data.cibles[d.cible]}</div></td>
                      <td className="px-3 py-2">{d.categorieLabel}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">{d.montant.toLocaleString("fr-FR")} F</td>
                      <td className="px-3 py-2 text-slate-600">{d.mensuel ? `Chaque mois${d.dateFin ? ` jusqu'au ${dateFr(d.dateFin)}` : ""}` : "Une fois"}</td>
                      <td className="px-3 py-2 text-slate-500">{d.note}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <button className="btn-ghost p-1.5 text-slate-400 hover:text-brand-700" onClick={() => setEdit({ dep: d })} aria-label="Modifier"><Pencil className="h-4 w-4" /></button>
                        <button className="btn-ghost p-1.5 text-slate-400 hover:text-red-600" aria-label="Supprimer" onClick={() => { if (window.confirm(`Supprimer cette dépense (${d.categorieLabel}, ${d.montant.toLocaleString("fr-FR")} F) ?`)) suppr.mutate(d.id); }}><Trash2 className="h-4 w-4" /></button>
                      </td>
                    </tr>
                  ))}
                  {data.depenses.length === 0 && <tr><td colSpan={7} className="px-3 py-10 text-center text-slate-500"><Wallet className="mx-auto mb-2 h-6 w-6 text-slate-300" />Aucune dépense saisie pour le moment.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          {edit && data && <Modale data={data} dep={edit.dep} onClose={() => setEdit(null)} />}
        </>
      )}
    </FlotteLayout>
  );
}

function Modale({ data, dep, onClose }: { data: DepensesReponse; dep?: DepenseFlotte; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [cible, setCible] = useState<CibleDepense>(dep?.cible ?? "vehicule");
  const [ref, setRef] = useState(dep?.ref ?? "");
  const [categorie, setCategorie] = useState(dep?.categorie ?? "entretien");
  const [montant, setMontant] = useState(dep ? String(dep.montant) : "");
  const [date, setDate] = useState(dep?.date ?? aujourdhui());
  const [mensuel, setMensuel] = useState(dep?.mensuel ?? false);
  const [dateFin, setDateFin] = useState(dep?.dateFin ?? "");
  const [note, setNote] = useState(dep?.note ?? "");
  const categories = Object.entries(data.categories).filter(([k]) => (cible === "sous_traitant") === (k === "sous_traitance"));
  const m = useMutation({
    mutationFn: () => api.flotteSuivi.majDepense({ acteurEmail: user!.email, id: dep?.id, cible, ref: ref.trim(), categorie, montant: Number(montant.replace(/\s/g, "").replace(",", ".")), date, mensuel, dateFin: mensuel && dateFin ? dateFin : undefined, note: note.trim() || undefined }),
    onSuccess: () => { toast.success("Dépense enregistrée"); void qc.invalidateQueries({ queryKey: ["flotte-depenses"] }); void qc.invalidateQueries({ queryKey: ["flotte-pilotage"] }); onClose(); },
    onError: (e) => toast.error(msg(e)),
  });
  function changerCible(c: CibleDepense) {
    setCible(c); setRef("");
    setCategorie(c === "sous_traitant" ? "sous_traitance" : categorie === "sous_traitance" ? "entretien" : categorie);
  }
  const refs = cible === "general" ? [] : data.refs[cible];
  return (
    <Modal open onClose={onClose} title={dep ? "Modifier la dépense" : "Ajouter une dépense"} size="md"
      footer={<><button className="btn-outline" onClick={onClose}>Annuler</button><button className="btn-primary" onClick={() => m.mutate()} disabled={m.isPending}>{m.isPending ? "Enregistrement…" : "Enregistrer"}</button></>}>
      <div className="space-y-3">
        <label className="block text-sm"><span className="mb-1 block text-slate-600">La dépense concerne</span>
          <select id="dp-cible" className="input w-full" value={cible} onChange={(e) => changerCible(e.target.value as CibleDepense)}>{Object.entries(data.cibles).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {cible !== "general" && (
          <label className="block text-sm"><span className="mb-1 block text-slate-600">{cible === "vehicule" ? "Véhicule" : cible === "chauffeur" ? "Chauffeur" : "Transporteur"}</span>
            {cible === "sous_traitant" ? (
              <><input id="dp-ref" className="input w-full" list="dp-transp" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Nom exact du transporteur" /><datalist id="dp-transp">{refs.map((r) => <option key={r.ref} value={r.ref} />)}</datalist></>
            ) : (
              <select id="dp-ref" className="input w-full" value={ref} onChange={(e) => setRef(e.target.value)}><option value="">— Choisir —</option>{refs.map((r) => <option key={r.ref} value={r.ref}>{r.libelle}</option>)}</select>
            )}
          </label>
        )}
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Catégorie</span>
          <select id="dp-cat" className="input w-full" value={categorie} onChange={(e) => setCategorie(e.target.value)}>{categories.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Montant (FCFA)</span><input id="dp-montant" className="input w-full" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="150 000" /></label>
          <label className="block text-sm"><span className="mb-1 block text-slate-600">{mensuel ? "À partir du" : "Date"}</span><input id="dp-date" className="input w-full" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input id="dp-mensuel" type="checkbox" checked={mensuel} onChange={(e) => setMensuel(e.target.checked)} /> Dépense mensuelle (salaire, assurance… répartie sur les jours du mois)</label>
        {mensuel && <label className="block text-sm"><span className="mb-1 block text-slate-600">Jusqu'au (facultatif)</span><input className="input w-full" type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} /></label>}
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Note (facultatif)</span><input className="input w-full" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
    </Modal>
  );
}
