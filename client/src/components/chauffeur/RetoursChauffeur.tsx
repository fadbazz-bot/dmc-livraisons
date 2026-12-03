import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PackageCheck, Phone, Undo2 } from "lucide-react";
import { api } from "@/api/appsScript";
import { Modal } from "@/components/Modal";
import { MultiPhotoCapture } from "@/components/MultiPhotoCapture";
import { useToast } from "@/components/Toast";
import type { RetourMarchandise } from "@/types/chauffeur";

/** Carte « Retours à récupérer » de l'application du chauffeur. */
export function RetoursChauffeur({ email, retours }: { email: string; retours: RetourMarchandise[] }) {
  const [choix, setChoix] = useState<RetourMarchandise | null>(null);
  if (!retours.length) return null;
  return (
    <section className="card border-amber-300 bg-amber-50 p-4">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-950"><Undo2 className="h-4 w-4" /> À récupérer chez des clients ({retours.length})</h2>
      <div className="space-y-2">
        {retours.map((r) => (
          <div key={r.id} className="rounded-ctl bg-white p-3 text-sm shadow-sm">
            <div className="font-semibold text-slate-900">{r.client}</div>
            <div className="text-xs text-slate-500">{r.typeLabel} · {r.motifLabel}{r.datePrevue ? ` · prévu le ${r.datePrevue.split("-").reverse().join("/")}` : ""}</div>
            <p className="mt-1 text-slate-800">{r.description}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {r.telephone && <a href={`tel:${r.telephone}`} className="btn-outline gap-1.5 text-sm"><Phone className="h-4 w-4" /> Appeler</a>}
              <button className="btn-primary gap-1.5 text-sm" onClick={() => setChoix(r)}><PackageCheck className="h-4 w-4" /> J'ai récupéré</button>
            </div>
          </div>
        ))}
      </div>
      {choix && <ModaleRecupere email={email} r={choix} onClose={() => setChoix(null)} />}
    </section>
  );
}

function ModaleRecupere({ email, r, onClose }: { email: string; r: RetourMarchandise; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [photos, setPhotos] = useState<string[]>([]);
  const [commentaire, setCommentaire] = useState("");
  const m = useMutation({
    mutationFn: () => api.chauffeur.retourFait(email, r.id, photos[0], commentaire.trim() || undefined),
    onSuccess: () => { toast.success("Récupération enregistrée"); void qc.invalidateQueries({ queryKey: ["chauffeur-missions"] }); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"),
  });
  return (
    <Modal open onClose={onClose} title={`Récupéré chez ${r.client}`} size="md"
      footer={<><button className="btn-outline" onClick={onClose}>Annuler</button><button className="btn-primary" onClick={() => m.mutate()} disabled={m.isPending}>{m.isPending ? "Envoi…" : "Confirmer"}</button></>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-700">{r.description}</p>
        <MultiPhotoCapture label="Photo de la marchandise récupérée" hint="Facultative mais recommandée : elle protège DMC en cas de litige." values={photos} onChange={setPhotos} maxPhotos={1} />
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Remarque (facultatif)</span><input className="input w-full" maxLength={300} value={commentaire} onChange={(e) => setCommentaire(e.target.value)} placeholder="Ex. 2 colis sur 3 repris" /></label>
      </div>
    </Modal>
  );
}
