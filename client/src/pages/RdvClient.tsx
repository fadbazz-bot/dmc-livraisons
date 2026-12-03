import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { CalendarCheck, CheckCircle2, Loader2, Truck, XCircle } from "lucide-react";
import { api } from "@/api/appsScript";
import { cn } from "@/lib/cn";
import { Enveloppe } from "@/pages/SuiviClient";

/** Page PUBLIQUE de choix du créneau de livraison (adresse /#/rdv/<jeton>). */

const jourLong = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export default function RdvClientPage() {
  const [, params] = useRoute<{ token: string }>("/rdv/:token");
  const token = params?.token ?? "";
  const qc = useQueryClient();
  const [choix, setChoix] = useState<{ date: string; creneau: string } | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ["rdv-client", token], queryFn: () => api.suiviClient.rdv(token), enabled: !!token, retry: 1 });
  const valider = useMutation({
    mutationFn: () => api.suiviClient.choisirRdv(token, choix!.date, choix!.creneau),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rdv-client", token] }),
  });
  const S = ({ children }: { children: React.ReactNode }) => <Enveloppe sousTitre="Votre rendez-vous de livraison">{children}</Enveloppe>;

  if (isLoading) return <S><div className="rounded-2xl bg-white p-8 text-center text-slate-500 shadow-sm"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div></S>;
  if (error && !data) return <S><div className="rounded-2xl bg-white p-8 text-center shadow-sm"><p className="font-semibold text-slate-900">Impossible de charger la page pour le moment.</p><p className="mt-1 text-sm text-slate-600">Vérifiez votre connexion puis rouvrez ce lien.</p></div></S>;
  if (!data || !data.ok) {
    return <S><div className="rounded-2xl bg-white p-8 text-center shadow-sm"><XCircle className="mx-auto h-10 w-10 text-slate-400" />
      <p className="mt-3 text-lg font-semibold text-slate-900">{data?.motif === "expire" ? "Ce lien a expiré." : "Ce lien n'est pas valide."}</p>
      <p className="mt-1 text-sm text-slate-600">Pour fixer votre livraison, contactez votre commercial DMC.</p></div></S>;
  }
  if (data.deja) {
    return <S><div className="rounded-2xl bg-white p-8 text-center shadow-sm"><Truck className="mx-auto h-10 w-10 text-[#1a3a5c]" />
      <p className="mt-3 text-lg font-semibold text-slate-900">{data.deja === "livre" ? "Votre commande est déjà livrée." : "Votre livraison est en cours."}</p>
      <p className="mt-1 text-sm text-slate-600">Le rendez-vous ne peut plus être modifié.</p></div></S>;
  }
  if (valider.isSuccess) {
    const j = choix!;
    return <S><div className="rounded-2xl bg-white p-8 text-center shadow-sm"><CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
      <p className="mt-3 text-xl font-bold text-slate-900">Rendez-vous confirmé</p>
      <p className="mt-2 capitalize text-slate-700">{jourLong(j.date)}</p><p className="font-semibold text-slate-900">{data.creneaux?.[j.creneau]}</p>
      <p className="mt-3 text-sm text-slate-600">Vous recevrez un message dès que le chauffeur partira. Vous pouvez rouvrir ce lien pour changer de créneau.</p></div></S>;
  }
  return (
    <S>
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{data.client} · Commande {data.numCmd}</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Choisissez votre créneau de livraison</h1>
        {data.actuel && <p className="mt-2 rounded-xl bg-green-50 p-3 text-sm text-green-900"><CalendarCheck className="mr-1 inline h-4 w-4" />Rendez-vous actuel : <strong className="capitalize">{jourLong(data.actuel.date)}</strong>, {data.actuel.creneauLabel.toLowerCase()}. Vous pouvez le modifier ci-dessous.</p>}
      </section>
      <section className="space-y-2">
        {(data.jours ?? []).map((j) => (
          <div key={j.date} className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="mb-2 text-sm font-semibold capitalize text-slate-900">{jourLong(j.date)}</div>
            <div className="grid grid-cols-2 gap-2">
              {j.creneaux.map((c) => {
                const actif = choix?.date === j.date && choix.creneau === c.id;
                return (
                  <button key={c.id} type="button" disabled={!c.libre} onClick={() => setChoix({ date: j.date, creneau: c.id })} aria-pressed={actif}
                    className={cn("rounded-xl border-2 px-2 py-3 text-sm font-medium", actif ? "border-[#1a3a5c] bg-[#1a3a5c] text-white" : c.libre ? "border-slate-200 text-slate-800" : "border-slate-100 text-slate-300 line-through")}>
                    {c.label}{!c.libre && <div className="text-[10px] no-underline">Complet</div>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>
      <button type="button" className="w-full rounded-xl bg-[#1a3a5c] py-3.5 text-base font-semibold text-white disabled:opacity-50" disabled={!choix || valider.isPending} onClick={() => valider.mutate()}>
        {valider.isPending ? "Confirmation…" : choix ? `Confirmer le ${jourLong(choix.date)}` : "Sélectionnez un créneau"}
      </button>
      {valider.error && <p className="text-center text-sm text-red-700">{valider.error instanceof Error ? valider.error.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"}</p>}
    </S>
  );
}
