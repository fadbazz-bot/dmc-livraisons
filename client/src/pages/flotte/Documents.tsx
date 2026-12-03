import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileCheck2, Pencil, Plus, Trash2, Truck, User } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { Modal } from "@/components/Modal";
import { MultiPhotoCapture } from "@/components/MultiPhotoCapture";
import { PhotoFlotte } from "@/components/flotte/PhotoFlotte";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { CibleDocument, DocumentFlotte, DocumentsReponse } from "@/types/chauffeur";

const dateFr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");

function Badge({ d }: { d: DocumentFlotte }) {
  if (d.jours === null) return <span className="text-slate-400">—</span>;
  if (d.statut === "expire") return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">Expiré depuis {Math.abs(d.jours)} j</span>;
  if (d.statut === "bientot") return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{d.jours === 0 ? "Expire aujourd'hui" : `Dans ${d.jours} j`}</span>;
  return <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">Valide ({d.jours} j)</span>;
}

export default function DocumentsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [filtre, setFiltre] = useState<"tous" | "alertes" | CibleDocument>("tous");
  const [edit, setEdit] = useState<{ doc?: DocumentFlotte; prefill?: { cible: CibleDocument; ref: string; type: string } } | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-documents"], queryFn: () => api.flotteSuivi.documents(user!.email), enabled: !!user });
  const peutEditer = user?.role === "admin" || user?.role === "chef_flotte";
  const suppr = useMutation({
    mutationFn: (id: string) => api.flotteSuivi.supprimerDocument(user!.email, id),
    onSuccess: () => { toast.success("Document supprimé"); void qc.invalidateQueries({ queryKey: ["flotte-documents"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });
  const liste = (data?.documents ?? []).filter((d) => filtre === "tous" || (filtre === "alertes" ? d.statut === "expire" || d.statut === "bientot" : d.cible === filtre));

  return (
    <FlotteLayout subtitle="Assurance, visite technique, permis : échéances et alertes">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-slate-600">
          Chaque document a une date d'échéance. Une alerte (Chat + email) part <strong>30, 15, 7, 3 et 1 jour avant</strong>, le jour même, puis chaque lundi tant qu'il est expiré.
        </p>
        {peutEditer && <button className="btn-primary gap-2" onClick={() => setEdit({})}><Plus className="h-4 w-4" /> Ajouter un document</button>}
      </div>
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      {data && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            {([["Documents", data.resume.total, "text-slate-900"], ["Expirés", data.resume.expires, data.resume.expires ? "text-red-700" : "text-slate-900"],
              ["À renouveler sous 30 j", data.resume.bientot, data.resume.bientot ? "text-amber-700" : "text-slate-900"], ["Manquants", data.resume.manquants, data.resume.manquants ? "text-amber-700" : "text-slate-900"]] as const).map(([l, v, c]) => (
              <div key={l} className="card p-4 text-center"><div className={cn("text-2xl font-semibold", c)}>{v}</div><div className="text-xs text-slate-500">{l}</div></div>
            ))}
          </div>
          {data.manquants.length > 0 && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-900"><AlertTriangle className="h-4 w-4" /> Documents obligatoires non enregistrés ({data.manquants.length})</div>
              <div className="flex flex-wrap gap-2">
                {data.manquants.map((m) => (
                  <button key={`${m.ref}-${m.type}`} disabled={!peutEditer} onClick={() => setEdit({ prefill: { cible: m.cible, ref: m.ref, type: m.type } })}
                    className="rounded-full border border-amber-300 bg-white px-2.5 py-1 text-xs text-amber-900 hover:bg-amber-100">{m.nom} · {m.typeLabel}</button>
                ))}
              </div>
            </div>
          )}
          <div className="mb-3 inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
            {([["tous", "Tous"], ["alertes", "À traiter"], ["vehicule", "Véhicules"], ["chauffeur", "Chauffeurs"]] as const).map(([id, l]) => (
              <button key={id} onClick={() => setFiltre(id)} className={cn("rounded-ctl px-3 py-1.5 font-medium", filtre === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
            ))}
          </div>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2">Concerné</th><th className="px-3 py-2">Document</th><th className="px-3 py-2">N°</th><th className="px-3 py-2">Échéance</th><th className="px-3 py-2">Statut</th><th className="px-3 py-2">Scan</th><th />
              </tr></thead>
              <tbody>
                {liste.map((d) => <Ligne key={d.id} d={d} peutEditer={peutEditer} onEdit={() => setEdit({ doc: d })} onSuppr={() => { if (window.confirm(`Supprimer « ${d.typeLabel} — ${d.nom} » ?`)) suppr.mutate(d.id); }} />)}
                {liste.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-500">Aucun document dans cette vue.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
      {edit && data && <ModaleDoc data={data} doc={edit.doc} prefill={edit.prefill} onClose={() => setEdit(null)} />}
    </FlotteLayout>
  );
}

function Ligne({ d, peutEditer, onEdit, onSuppr }: { d: DocumentFlotte; peutEditer: boolean; onEdit: () => void; onSuppr: () => void }) {
  const [photo, setPhoto] = useState(false);
  return (
    <>
      <tr className="border-b border-slate-100 align-top">
        <td className="px-3 py-2"><div className="flex items-center gap-1.5 font-medium text-slate-900">{d.cible === "vehicule" ? <Truck className="h-3.5 w-3.5 text-slate-400" /> : <User className="h-3.5 w-3.5 text-slate-400" />}{d.nom}</div>
          {d.libelleCible && <div className="text-xs text-slate-500">{d.libelleCible}</div>}</td>
        <td className="px-3 py-2">{d.typeLabel}{d.note && <div className="text-xs text-slate-500">{d.note}</div>}</td>
        <td className="px-3 py-2 text-slate-600">{d.numero || "—"}</td>
        <td className="whitespace-nowrap px-3 py-2">{dateFr(d.echeance)}</td>
        <td className="px-3 py-2"><Badge d={d} /></td>
        <td className="px-3 py-2">{d.fichier ? <button className="text-xs text-brand-700 underline" onClick={() => setPhoto((p) => !p)}>{photo ? "Masquer" : "Voir"}</button> : <span className="text-slate-300">—</span>}</td>
        <td className="whitespace-nowrap px-3 py-2 text-right">{peutEditer && <>
          <button className="btn-ghost p-1.5 text-slate-400 hover:text-brand-700" onClick={onEdit} aria-label="Modifier"><Pencil className="h-4 w-4" /></button>
          <button className="btn-ghost p-1.5 text-slate-400 hover:text-red-600" onClick={onSuppr} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button></>}</td>
      </tr>
      {photo && d.fichier && <tr><td colSpan={7} className="px-3 pb-3"><div className="w-48"><PhotoFlotte fileId={d.fichier} alt={d.typeLabel} legende={`${d.typeLabel} — ${d.nom}`} /></div></td></tr>}
    </>
  );
}

function ModaleDoc({ data, doc, prefill, onClose }: { data: DocumentsReponse; doc?: DocumentFlotte; prefill?: { cible: CibleDocument; ref: string; type: string }; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [cible, setCible] = useState<CibleDocument>(doc?.cible ?? prefill?.cible ?? "vehicule");
  const [ref, setRef] = useState(doc?.ref ?? prefill?.ref ?? "");
  const [type, setType] = useState(doc?.type ?? prefill?.type ?? "assurance");
  const [echeance, setEcheance] = useState(doc?.echeance ?? "");
  const [numero, setNumero] = useState(doc?.numero ?? "");
  const [note, setNote] = useState(doc?.note ?? "");
  const [photo, setPhoto] = useState<string[]>([]);
  const types = data.types[cible];
  const m = useMutation({
    mutationFn: () => api.flotteSuivi.majDocument({ acteurEmail: user!.email, id: doc?.id, cible, ref, type, echeance, numero: numero.trim() || undefined, note: note.trim() || undefined, photo: photo[0] }),
    onSuccess: () => { toast.success("Document enregistré"); void qc.invalidateQueries({ queryKey: ["flotte-documents"] }); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"),
  });
  function changerCible(c: CibleDocument) { setCible(c); setRef(""); setType(Object.keys(data.types[c])[0]); }
  function valider() {
    if (!ref) { toast.error(cible === "vehicule" ? "Choisissez le véhicule." : "Choisissez le chauffeur."); return; }
    if (!echeance) { toast.error("Indiquez la date d'échéance."); return; }
    m.mutate();
  }
  return (
    <Modal open onClose={onClose} title={doc ? "Modifier le document" : "Ajouter un document"} size="md"
      footer={<><button className="btn-outline" onClick={onClose}>Annuler</button><button className="btn-primary gap-2" onClick={valider} disabled={m.isPending}><FileCheck2 className="h-4 w-4" /> {m.isPending ? "Enregistrement…" : "Enregistrer"}</button></>}>
      <div className="space-y-3">
        {!doc && (
          <div className="inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
            {([["vehicule", "Véhicule"], ["chauffeur", "Chauffeur"]] as const).map(([id, l]) => (
              <button key={id} onClick={() => changerCible(id)} className={cn("rounded-ctl px-3 py-1.5 font-medium", cible === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
            ))}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="dc-ref">{cible === "vehicule" ? "Véhicule" : "Chauffeur"}</label>
            <select id="dc-ref" className="input w-full" value={ref} onChange={(e) => setRef(e.target.value)} disabled={!!doc}>
              <option value="">— choisir —</option>
              {(cible === "vehicule" ? data.cibles.vehicules : data.cibles.chauffeurs).map((c) => <option key={c.ref} value={c.ref}>{c.libelle}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="dc-type">Document</label>
            <select id="dc-type" className="input w-full" value={type} onChange={(e) => setType(e.target.value)} disabled={!!doc}>
              {Object.entries(types).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
            </select>
          </div>
          <div><label className="label" htmlFor="dc-ech">Date d'échéance</label><input id="dc-ech" type="date" className="input w-full" value={echeance} onChange={(e) => setEcheance(e.target.value)} /></div>
          <div><label className="label" htmlFor="dc-num">Numéro (facultatif)</label><input id="dc-num" className="input w-full" value={numero} onChange={(e) => setNumero(e.target.value)} /></div>
        </div>
        <div><label className="label" htmlFor="dc-note">Remarque (facultatif)</label><input id="dc-note" className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. assureur, garage…" /></div>
        <MultiPhotoCapture label={doc?.fichier ? "Remplacer la photo du document (facultatif)" : "Photo ou scan du document (facultatif)"} values={photo} onChange={setPhoto} maxPhotos={1} />
      </div>
    </Modal>
  );
}
