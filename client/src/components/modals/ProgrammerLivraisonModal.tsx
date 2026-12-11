import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Hourglass, Siren } from "lucide-react";
import { api } from "@/api/appsScript";
import type { Expedition } from "@/types/domain";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { calculerDatePrevueLocale, formatDateLisible } from "@/lib/flotte";
import { cn } from "@/lib/cn";

type Choix = "auto" | "jour_meme" | "date";

/**
 * Programmer une livraison interne qui était « en attente » (transfert, procuration, feu vert du client).
 * Une fois programmée, elle entre dans le planning du responsable des chauffeurs comme n'importe quelle livraison.
 */
export function ProgrammerLivraisonModal({ exp, onClose }: { exp: Expedition; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [choix, setChoix] = useState<Choix>("auto");
  const demain = calculerDatePrevueLocale();
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(demain);

  const m = useMutation({
    mutationFn: () =>
      api.flotteLivraisons.programmer({
        expId: exp.id,
        urgent: choix === "jour_meme" ? true : undefined,
        date: choix === "date" ? date : undefined,
      }),
    onSuccess: (r) => {
      toast.success(`Livraison programmée : ${formatDateLisible(r.date)}`);
      qc.invalidateQueries({ queryKey: ["expeditions"] });
      qc.invalidateQueries({ queryKey: ["flotte-livraisons"] });
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Programmation impossible"),
  });

  const options: { value: Choix; titre: string; desc: string; icon: React.ReactNode }[] = [
    { value: "auto", titre: "Date habituelle", desc: `Avant 16 h : lendemain ouvrable, après : surlendemain (aujourd'hui ce serait le ${formatDateLisible(demain)}).`, icon: <CalendarClock className="h-5 w-5" /> },
    { value: "jour_meme", titre: "Le jour même (urgent)", desc: "Livraison aujourd'hui : le responsable des chauffeurs est alerté.", icon: <Siren className="h-5 w-5" /> },
    { value: "date", titre: "Choisir une date", desc: "Une date précise convenue avec le client.", icon: <CalendarClock className="h-5 w-5" /> },
  ];

  return (
    <Modal
      open
      onClose={onClose}
      title="Programmer la livraison"
      description={`${exp.nomClient || "Client"} · ${exp.attenteLibelle || "en attente de programmation"}`}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose} disabled={m.isPending}>Annuler</button>
          <button type="button" className="btn-primary" onClick={() => m.mutate()} disabled={m.isPending || (choix === "date" && !date)}>
            {m.isPending ? "Programmation…" : "Programmer"}
          </button>
        </>
      }
    >
      <div className="space-y-2">
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Hourglass className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Tant qu'elle n'est pas programmée, cette livraison n'a pas de date et n'apparaît pas dans les journées du responsable des chauffeurs.
        </p>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => setChoix(o.value)}
            aria-pressed={choix === o.value}
            className={cn(
              "flex w-full items-start gap-3 rounded-lg border-2 px-3 py-2.5 text-left transition-all",
              choix === o.value ? (o.value === "jour_meme" ? "border-red-500 bg-red-50" : "border-brand-700 bg-brand-50") : "border-slate-200 bg-white hover:border-slate-300",
            )}
          >
            <span className="mt-0.5 shrink-0 text-slate-500">{o.icon}</span>
            <span>
              <span className="block text-sm font-semibold text-slate-900">{o.titre}</span>
              <span className="block text-xs text-slate-500">{o.desc}</span>
            </span>
          </button>
        ))}
        {choix === "date" && (
          <input type="date" min={aujourdhui} value={date} onChange={(e) => setDate(e.target.value)} className="input w-44" aria-label="Date de livraison" />
        )}
      </div>
    </Modal>
  );
}
