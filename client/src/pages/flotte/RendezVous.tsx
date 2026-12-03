import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Copy, MessageCircle, Send, X } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { LigneRdv, ResultatMessage } from "@/types/chauffeur";

const dateFr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");
const jourSemaine = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", timeZone: "UTC" });

export default function RendezVousPage() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [onglet, setOnglet] = useState<"planifier" | "pris">("planifier");
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-rdv"], queryFn: () => api.flotteSuivi.rendezVous(user!.email), enabled: !!user, refetchInterval: 60000 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["flotte-rdv"] }); void qc.invalidateQueries({ queryKey: ["notif-messages"] }); };
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");

  const envoyer = useMutation({
    mutationFn: (l: LigneRdv) => api.flotteSuivi.envoyerLienRdv(user!.email, l.expId),
    onSuccess: (r: ResultatMessage) => {
      if (r.statut === "envoye") toast.success("Lien de rendez-vous envoyé au client");
      else if (r.statut === "sans_numero") toast.error("Ce client n'a pas de numéro de téléphone valide.");
      else if (r.statut === "non_configure") toast.error("Aucun service d'envoi configuré : utilisez WhatsApp ou copiez le lien.");
      else toast.error(r.erreur || "L'envoi a échoué");
      refresh();
    },
    onError: fail,
  });
  const lien = useMutation({
    mutationFn: ({ l, mode }: { l: LigneRdv; mode: "copier" | "whatsapp" }) => api.flotteSuivi.lienRdv(user!.email, l.expId).then((r) => ({ r, mode })),
    onSuccess: async ({ r, mode }) => {
      if (mode === "whatsapp") {
        if (r.lienWhatsApp) window.open(r.lienWhatsApp, "_blank", "noopener");
        else toast.error("Ce client n'a pas de numéro de téléphone valide.");
      } else {
        try { await navigator.clipboard.writeText(r.message); toast.success("Message copié, collez-le dans la messagerie de votre choix"); } catch { toast.error(r.lien); }
      }
    },
    onError: fail,
  });
  const annuler = useMutation({ mutationFn: (id: string) => api.flotteSuivi.annulerRdv(user!.email, id), onSuccess: () => { toast.success("Rendez-vous annulé"); refresh(); }, onError: fail });

  const parJour = new Map<string, LigneRdv[]>();
  (data?.pris ?? []).forEach((l) => { const k = l.rdv!.date; parJour.set(k, [...(parJour.get(k) ?? []), l]); });

  return (
    <FlotteLayout subtitle="Créneaux de livraison choisis par les clients">
      <p className="mb-3 max-w-2xl text-sm text-slate-600">
        Envoyez au client un lien : il choisit lui-même le jour et le créneau (matin ou après-midi, {data?.capacite ?? 8} livraisons maximum par créneau). La date de livraison prévue est mise à jour automatiquement.
      </p>
      <div className="mb-4 inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
        {([["planifier", `À planifier (${data?.aPlanifier.length ?? 0})`], ["pris", `Rendez-vous pris (${data?.pris.length ?? 0})`]] as const).map(([id, l]) => (
          <button key={id} onClick={() => setOnglet(id)} className={cn("rounded-ctl px-3 py-1.5 font-medium", onglet === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
        ))}
      </div>
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
      {data && onglet === "planifier" && (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-3 py-2">Client</th><th className="px-3 py-2">Commande</th><th className="px-3 py-2">Livraison prévue</th><th className="px-3 py-2">Téléphone</th><th className="px-3 py-2 text-right">Proposer un créneau</th></tr></thead>
            <tbody>
              {data.aPlanifier.map((l) => (
                <tr key={l.expId} className="border-b border-slate-100">
                  <td className="px-3 py-2 font-medium text-slate-900">{l.client}</td>
                  <td className="px-3 py-2 text-slate-600">{l.numCmd}</td>
                  <td className="px-3 py-2">{dateFr(l.datePrevue)}</td>
                  <td className="px-3 py-2 text-slate-600">{l.telephone || <span className="text-amber-700">manquant</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <button className="btn-ghost gap-1 px-2 py-1 text-xs" onClick={() => envoyer.mutate(l)} disabled={envoyer.isPending} title="Envoyer le lien par le service configuré"><Send className="h-3.5 w-3.5" /> Envoyer</button>
                    <button className="btn-ghost gap-1 px-2 py-1 text-xs" onClick={() => lien.mutate({ l, mode: "whatsapp" })} title="Ouvrir WhatsApp avec le message prêt"><MessageCircle className="h-3.5 w-3.5" /> WhatsApp</button>
                    <button className="btn-ghost gap-1 px-2 py-1 text-xs" onClick={() => lien.mutate({ l, mode: "copier" })} title="Copier le message"><Copy className="h-3.5 w-3.5" /> Copier</button>
                  </td>
                </tr>
              ))}
              {data.aPlanifier.length === 0 && <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-500">Toutes les livraisons ouvertes ont un rendez-vous.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {data && onglet === "pris" && (
        <div className="space-y-3">
          {[...parJour.entries()].map(([jour, lignes]) => (
            <section key={jour} className="card p-4">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold capitalize text-slate-900"><CalendarCheck className="h-4 w-4 text-brand-700" /> {jourSemaine(jour)} {dateFr(jour)} <span className="font-normal normal-case text-slate-500">· {lignes.length} livraison{lignes.length > 1 ? "s" : ""}</span></h2>
              {(Object.keys(data.creneaux)).map((c) => {
                const l = lignes.filter((x) => x.rdv!.creneau === c);
                if (!l.length) return null;
                return (
                  <div key={c} className="mb-2"><div className="text-xs font-semibold text-slate-500">{data.creneaux[c]} — {l.length}/{data.capacite}</div>
                    {l.map((x) => (
                      <div key={x.expId} className="flex items-center justify-between border-b border-slate-100 py-1.5 text-sm last:border-0">
                        <span><span className="font-medium text-slate-900">{x.client}</span> <span className="text-slate-500">· {x.numCmd}{x.chauffeur ? ` · ${x.chauffeur}` : ""}</span></span>
                        <button className="btn-ghost p-1.5 text-slate-400 hover:text-red-600" aria-label="Annuler le rendez-vous" onClick={() => { if (window.confirm(`Annuler le rendez-vous de ${x.client} ?`)) annuler.mutate(x.rdv!.id); }}><X className="h-4 w-4" /></button>
                      </div>
                    ))}
                  </div>
                );
              })}
            </section>
          ))}
          {parJour.size === 0 && <p className="card p-6 text-center text-sm text-slate-500">Aucun rendez-vous choisi par un client pour le moment.</p>}
        </div>
      )}
    </FlotteLayout>
  );
}
