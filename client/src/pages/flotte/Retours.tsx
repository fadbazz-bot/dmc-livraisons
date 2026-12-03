import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone, Plus, Undo2 } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { Modal } from "@/components/Modal";
import { PhotoFlotte } from "@/components/flotte/PhotoFlotte";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { RetourMarchandise, RetoursReponse, StatutRetour } from "@/types/chauffeur";

const dateFr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Africa/Dakar" });
const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
const COULEUR: Record<StatutRetour, string> = { a_planifier: "bg-red-100 text-red-800", planifie: "bg-blue-100 text-blue-800", recupere: "bg-amber-100 text-amber-800", termine: "bg-green-100 text-green-800", annule: "bg-slate-100 text-slate-600" };

export default function RetoursPage() {
  const { user } = useAuth();
  const [filtre, setFiltre] = useState<"ouverts" | "tous">("ouverts");
  const [nouveau, setNouveau] = useState(false);
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-retours"], queryFn: () => api.flotteSuivi.retours(user!.email), enabled: !!user, refetchInterval: 60000 });
  const peut = user?.role === "admin" || user?.role === "chef_flotte";
  const liste = (data?.retours ?? []).filter((r) => filtre === "tous" || ["a_planifier", "planifie", "recupere"].includes(r.statut));
  return (
    <FlotteLayout subtitle="Marchandise à reprendre ou à échanger chez les clients">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-slate-600">Enregistrez un retour, une reprise ou un échange, planifiez-le sur un chauffeur : il apparaît dans <strong>son application</strong> et il confirme la récupération (avec photo). Vous clôturez ensuite (avoir, réintégration en stock…).</p>
        {peut && <button className="btn-primary gap-2" onClick={() => setNouveau(true)}><Plus className="h-4 w-4" /> Nouveau retour</button>}
      </div>
      <div className="mb-4 inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
        {([["ouverts", `En cours (${data?.ouverts ?? 0})`], ["tous", "Tous"]] as const).map(([id, l]) => (
          <button key={id} onClick={() => setFiltre(id)} className={cn("rounded-ctl px-3 py-1.5 font-medium", filtre === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
        ))}
      </div>
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{msg(error)}</p>}
      <div className="space-y-3">
        {data && liste.map((r) => <Carte key={r.id} r={r} data={data} peut={peut} />)}
        {data && liste.length === 0 && <p className="card p-8 text-center text-sm text-slate-500"><Undo2 className="mx-auto mb-2 h-6 w-6 text-slate-300" />Aucun retour dans cette vue.</p>}
      </div>
      {nouveau && data && <ModaleNouveau data={data} onClose={() => setNouveau(false)} />}
    </FlotteLayout>
  );
}

function Carte({ r, data, peut }: { r: RetourMarchandise; data: RetoursReponse; peut: boolean }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [chauffeur, setChauffeur] = useState(r.chauffeurId);
  const [date, setDate] = useState(r.datePrevue ?? aujourdhui());
  const [note, setNote] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["flotte-retours"] });
  const planifier = useMutation({ mutationFn: () => api.flotteSuivi.planifierRetour(user!.email, r.id, chauffeur, date), onSuccess: () => { toast.success("Retour planifié"); void refresh(); }, onError: (e) => toast.error(msg(e)) });
  const statut = useMutation({ mutationFn: (s: "termine" | "annule") => api.flotteSuivi.statutRetour(user!.email, r.id, s, note.trim() || undefined), onSuccess: () => { toast.success("Retour mis à jour"); void refresh(); }, onError: (e) => toast.error(msg(e)) });
  return (
    <article className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><div className="font-semibold text-slate-900">{r.client} <span className="font-normal text-slate-500">· {r.typeLabel}</span></div>
          <div className="text-xs text-slate-500">{r.motifLabel}{r.numCmd ? ` · commande ${r.numCmd}` : ""}{r.origine === "reclamation" ? " · issu d'une réclamation" : ""} · créé par {r.par}</div></div>
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", COULEUR[r.statut])}>{r.statutLabel}{r.datePrevue && r.statut === "planifie" ? ` · ${dateFr(r.datePrevue)}` : ""}</span>
      </div>
      <p className="mt-2 text-sm text-slate-800">{r.description}</p>
      {r.telephone && <a href={`tel:${r.telephone}`} className="mt-1 inline-flex items-center gap-1 text-sm text-brand-700 underline"><Phone className="h-3.5 w-3.5" />{r.telephone}</a>}
      {r.chauffeur && <p className="mt-1 text-xs text-slate-500">Chauffeur : {r.chauffeur}</p>}
      {r.fichier && <div className="mt-2 w-40"><PhotoFlotte fileId={r.fichier} alt="Marchandise récupérée" legende={`Retour — ${r.client}`} /></div>}
      {r.noteFin && <p className="mt-1 rounded bg-slate-50 p-2 text-xs text-slate-600">{r.noteFin}</p>}
      {peut && (r.statut === "a_planifier" || r.statut === "planifie") && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className="input" value={chauffeur} onChange={(e) => setChauffeur(e.target.value)} aria-label="Chauffeur"><option value="">— Chauffeur —</option>{data.chauffeurs.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}</select>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
          <button className="btn-primary" disabled={!chauffeur || planifier.isPending} onClick={() => planifier.mutate()}>{r.statut === "planifie" ? "Replanifier" : "Planifier"}</button>
          <button className="btn-ghost text-red-700" onClick={() => { if (window.confirm("Annuler ce retour ?")) statut.mutate("annule"); }}>Annuler</button>
        </div>
      )}
      {peut && r.statut === "recupere" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input className="input min-w-0 flex-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Suite donnée (avoir établi, remis en stock…)" maxLength={300} />
          <button className="btn-primary" disabled={statut.isPending} onClick={() => statut.mutate("termine")}>Clôturer</button>
        </div>
      )}
    </article>
  );
}

function ModaleNouveau({ data, onClose }: { data: RetoursReponse; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [type, setType] = useState("reprise");
  const [motif, setMotif] = useState("abime");
  const [description, setDescription] = useState("");
  const [client, setClient] = useState("");
  const m = useMutation({
    mutationFn: () => api.flotteSuivi.creerRetour({ acteurEmail: user!.email, type, motif, description: description.trim(), client: client.trim() }),
    onSuccess: () => { toast.success("Retour enregistré"); void qc.invalidateQueries({ queryKey: ["flotte-retours"] }); onClose(); },
    onError: (e) => toast.error(msg(e)),
  });
  return (
    <Modal open onClose={onClose} title="Nouveau retour / reprise" size="md"
      footer={<><button className="btn-outline" onClick={onClose}>Annuler</button><button className="btn-primary" onClick={() => m.mutate()} disabled={m.isPending}>{m.isPending ? "Enregistrement…" : "Enregistrer"}</button></>}>
      <div className="space-y-3">
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Client</span><input id="rt-client" className="input w-full" value={client} onChange={(e) => setClient(e.target.value)} placeholder="Nom du client" /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Type</span><select id="rt-type" className="input w-full" value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(data.types).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Motif</span><select id="rt-motif" className="input w-full" value={motif} onChange={(e) => setMotif(e.target.value)}>{Object.entries(data.motifs).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Marchandise concernée</span><textarea id="rt-desc" className="input w-full" rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Références, quantités, état…" /></label>
      </div>
    </Modal>
  );
}
