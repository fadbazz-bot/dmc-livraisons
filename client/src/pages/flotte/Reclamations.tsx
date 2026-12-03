import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Megaphone, Phone } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { PhotoFlotte } from "@/components/flotte/PhotoFlotte";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { Reclamation } from "@/types/chauffeur";

const STATUTS = { nouvelle: ["Nouvelle", "bg-red-100 text-red-800"], en_cours: ["En cours", "bg-amber-100 text-amber-800"], resolue: ["Résolue", "bg-green-100 text-green-800"] } as const;

export default function ReclamationsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [filtre, setFiltre] = useState<"ouvertes" | "toutes">("ouvertes");
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-reclamations"], queryFn: () => api.flotteSuivi.reclamations(user!.email), enabled: !!user, refetchInterval: 60000 });
  const liste = (data?.reclamations ?? []).filter((r) => filtre === "toutes" || r.statut !== "resolue");
  const maj = useMutation({
    mutationFn: (v: { id: string; statut?: "nouvelle" | "en_cours" | "resolue"; note?: string }) => api.flotteSuivi.majReclamation({ acteurEmail: user!.email, ...v }),
    onSuccess: () => { toast.success("Réclamation mise à jour"); void qc.invalidateQueries({ queryKey: ["flotte-reclamations"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"),
  });
  return (
    <FlotteLayout subtitle="Problèmes signalés par les clients après livraison">
      <p className="mb-3 max-w-2xl text-sm text-slate-600">
        Le client signale un problème depuis son lien de suivi (jusqu'à 72 h après la livraison). Une <strong>non-conformité « Réclamation du client »</strong> est créée automatiquement et le responsable est alerté.
      </p>
      <div className="mb-4 inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
        {([["ouvertes", `À traiter (${data?.ouvertes ?? 0})`], ["toutes", "Toutes"]] as const).map(([id, l]) => (
          <button key={id} onClick={() => setFiltre(id)} className={cn("rounded-ctl px-3 py-1.5 font-medium", filtre === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
        ))}
      </div>
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      <div className="space-y-3">
        {liste.map((r) => <Carte key={r.id} r={r} onMaj={(v) => maj.mutate({ id: r.id, ...v })} pending={maj.isPending} />)}
        {data && liste.length === 0 && <p className="card p-6 text-center text-sm text-slate-500"><Megaphone className="mx-auto mb-2 h-6 w-6 text-slate-300" />Aucune réclamation à traiter.</p>}
      </div>
    </FlotteLayout>
  );
}

function Carte({ r, onMaj, pending }: { r: Reclamation; onMaj: (v: { statut?: "nouvelle" | "en_cours" | "resolue"; note?: string }) => void; pending: boolean }) {
  const [note, setNote] = useState("");
  const [l, c] = STATUTS[r.statut] ?? STATUTS.nouvelle;
  return (
    <article className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-semibold text-slate-900">{r.client} <span className="font-normal text-slate-500">· {r.typeLabel}</span></div>
          <div className="text-xs text-slate-500">{r.at ? new Date(r.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Dakar" }) : ""}{r.chauffeur ? ` · chauffeur ${r.chauffeur}` : ""}</div>
        </div>
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", c)}>{l}</span>
      </div>
      <p className="mt-2 text-sm text-slate-800">{r.description}</p>
      {r.telephone && <a href={`tel:${r.telephone}`} className="mt-1 inline-flex items-center gap-1 text-sm text-brand-700 underline"><Phone className="h-3.5 w-3.5" /> {r.telephone}</a>}
      {r.fichier && <div className="mt-2 w-40"><PhotoFlotte fileId={r.fichier} alt="Photo du client" legende={`Réclamation — ${r.client}`} /></div>}
      {r.suite && <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-2 font-sans text-xs text-slate-600">{r.suite}</pre>}
      {r.statut !== "resolue" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input className="input min-w-0 flex-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note de suivi (ex. client rappelé, avoir proposé)…" maxLength={400} />
          <button className="btn-outline" disabled={pending} onClick={() => { onMaj({ statut: "en_cours", note: note.trim() || undefined }); setNote(""); }}>{r.statut === "nouvelle" ? "Prendre en charge" : "Ajouter la note"}</button>
          <button className="btn-primary" disabled={pending} onClick={() => { onMaj({ statut: "resolue", note: note.trim() || undefined }); setNote(""); }}>Marquer résolue</button>
        </div>
      )}
    </article>
  );
}
