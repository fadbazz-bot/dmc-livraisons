import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, MessageSquare, Send, Settings2, XCircle } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import type { CanalNotif, ParamsNotifications, StatutMessage, TypeMessageClient } from "@/types/chauffeur";

const STATUTS: Record<StatutMessage, { label: string; classe: string }> = {
  envoye: { label: "Envoyé", classe: "bg-green-100 text-green-800" },
  echec: { label: "Échec", classe: "bg-red-100 text-red-800" },
  non_configure: { label: "Service non configuré", classe: "bg-amber-100 text-amber-800" },
  sans_numero: { label: "Numéro manquant", classe: "bg-amber-100 text-amber-800" },
  simulation: { label: "Aperçu", classe: "bg-slate-100 text-slate-700" },
  ignore: { label: "Ignoré", classe: "bg-slate-100 text-slate-700" },
};
const CANAUX: { id: CanalNotif; label: string; aide: string }[] = [
  { id: "aucun", label: "Aucun (messages préparés, envoi manuel via WhatsApp)", aide: "Rien n'est envoyé automatiquement. Depuis la page Rendez-vous, un bouton ouvre WhatsApp avec le message prêt." },
  { id: "twilio_sms", label: "SMS via Twilio", aide: "Nécessite un compte Twilio et un numéro expéditeur capable d'envoyer vers le Sénégal." },
  { id: "twilio_whatsapp", label: "WhatsApp via Twilio", aide: "Nécessite un expéditeur WhatsApp Business approuvé par Twilio (ou le bac à sable pour tester)." },
  { id: "webhook", label: "Webhook (n8n, Make, Zapier, passerelle SMS locale…)", aide: "Le système envoie le message en JSON à votre adresse https : {to, message, type, expId, client}." },
];

export default function MessagesPage() {
  const { user } = useAuth();
  const [onglet, setOnglet] = useState<"journal" | "config">("journal");
  const { data: params } = useQuery({ queryKey: ["notif-params"], queryFn: () => api.flotteSuivi.paramsNotifications(user!.email), enabled: !!user });
  const { data, isLoading, error } = useQuery({ queryKey: ["notif-messages"], queryFn: () => api.flotteSuivi.messagesClient(user!.email), enabled: !!user, refetchInterval: 30000 });

  return (
    <FlotteLayout subtitle="Messages automatiques envoyés aux clients">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-ctl bg-slate-100 p-1 text-sm">
          {([["journal", "Messages envoyés"], ["config", "Réglages"]] as const).map(([id, l]) => (
            <button key={id} onClick={() => setOnglet(id)} className={cn("rounded-ctl px-3 py-1.5 font-medium", onglet === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}>{l}</button>
          ))}
        </div>
        {params && (
          <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", params.pret && params.auto ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800")}>
            {params.pret ? (params.auto ? "Envoi automatique actif" : "Service prêt, envoi automatique désactivé") : "Aucun service d'envoi configuré"}
          </span>
        )}
      </div>

      {onglet === "journal" && (
        <>
          <p className="mb-3 max-w-2xl text-sm text-slate-600">
            Le client reçoit un message quand son camion part, quand il est livré, et quand il choisit son créneau. Un même message n'est jamais renvoyé deux fois en 12 h.
          </p>
          {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
          {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error instanceof Error ? error.message : "Erreur"}</p>}
          {data && (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Date</th><th className="px-3 py-2">Client</th><th className="px-3 py-2">Message</th><th className="px-3 py-2">Statut</th>
                </tr></thead>
                <tbody>
                  {data.messages.map((m) => {
                    const st = STATUTS[m.statut] ?? STATUTS.ignore;
                    return (
                      <tr key={m.id} className="border-b border-slate-100 align-top">
                        <td className="whitespace-nowrap px-3 py-2 text-slate-600">{m.at ? new Date(m.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" }) : "—"}</td>
                        <td className="px-3 py-2"><div className="font-medium text-slate-900">{m.client}</div><div className="text-xs text-slate-500">{m.telephone || "sans numéro"}</div></td>
                        <td className="max-w-md px-3 py-2"><div className="text-xs font-semibold text-slate-500">{m.typeLabel} · par {m.par}</div><div className="text-slate-700">{m.message}</div>{m.erreur && <div className="text-xs text-red-700">{m.erreur}</div>}</td>
                        <td className="px-3 py-2"><span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", st.classe)}>{st.label}</span></td>
                      </tr>
                    );
                  })}
                  {data.messages.length === 0 && <tr><td colSpan={4} className="px-3 py-8 text-center text-slate-500"><MessageSquare className="mx-auto mb-2 h-6 w-6 text-slate-300" />Aucun message pour le moment.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {onglet === "config" && params && <Reglages p={params} />}
    </FlotteLayout>
  );
}

function Reglages({ p }: { p: ParamsNotifications }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [canal, setCanal] = useState<CanalNotif>(p.canal);
  const [auto, setAuto] = useState(p.auto);
  const [sid, setSid] = useState("");
  const [token, setToken] = useState("");
  const [expediteur, setExpediteur] = useState(p.expediteur);
  const [webhook, setWebhook] = useState("");
  const [modeles, setModeles] = useState<Record<string, string>>({ ...p.modeles });
  const [tel, setTel] = useState("");
  const aide = CANAUX.find((c) => c.id === canal)?.aide;
  const enreg = useMutation({
    mutationFn: () => api.flotteSuivi.majParamsNotifications({ acteurEmail: user!.email, canal, auto, twilioSid: sid.trim() || undefined, twilioToken: token.trim() || undefined, expediteur: expediteur.trim(), webhookUrl: webhook.trim() || undefined, modeles }),
    onSuccess: () => { toast.success("Réglages enregistrés"); setSid(""); setToken(""); setWebhook(""); void qc.invalidateQueries({ queryKey: ["notif-params"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"),
  });
  const test = useMutation({
    mutationFn: () => api.flotteSuivi.testerMessage(user!.email, tel),
    onSuccess: () => { toast.success("Message de test envoyé"); void qc.invalidateQueries({ queryKey: ["notif-messages"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur"),
  });
  if (!p.peutModifier) return <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Seul l'administrateur peut modifier ces réglages (ils contiennent des identifiants confidentiels).</p>;
  return (
    <div className="space-y-4">
      <section className="card space-y-3 p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Settings2 className="h-4 w-4" /> Service d'envoi</h2>
        <label className="block text-sm"><span className="mb-1 block text-slate-600">Canal</span>
          <select className="input w-full" value={canal} onChange={(e) => setCanal(e.target.value as CanalNotif)}>{CANAUX.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        </label>
        {aide && <p className="text-xs text-slate-500">{aide}</p>}
        {(canal === "twilio_sms" || canal === "twilio_whatsapp") && (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm"><span className="mb-1 block text-slate-600">Account SID {p.twilioConfigure && <CheckCircle2 className="inline h-3.5 w-3.5 text-green-600" />}</span><input className="input w-full" value={sid} onChange={(e) => setSid(e.target.value)} placeholder={p.twilioConfigure ? "déjà enregistré" : "ACxxxxxxxx"} autoComplete="off" /></label>
            <label className="block text-sm"><span className="mb-1 block text-slate-600">Auth Token</span><input className="input w-full" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={p.twilioConfigure ? "déjà enregistré" : ""} autoComplete="new-password" /></label>
            <label className="block text-sm"><span className="mb-1 block text-slate-600">Numéro expéditeur</span><input className="input w-full" value={expediteur} onChange={(e) => setExpediteur(e.target.value)} placeholder="+14155238886" /></label>
          </div>
        )}
        {canal === "webhook" && (
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Adresse du webhook (https) {p.webhookConfigure && <CheckCircle2 className="inline h-3.5 w-3.5 text-green-600" />}</span>
            <input className="input w-full" value={webhook} onChange={(e) => setWebhook(e.target.value)} placeholder={p.webhookConfigure ? "déjà enregistrée (laisser vide pour la conserver)" : "https://…"} autoComplete="off" /></label>
        )}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Envoyer automatiquement les messages (départ du camion, livraison, confirmation de rendez-vous)</label>
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="text-sm font-semibold text-slate-900">Textes des messages</h2>
        <p className="text-xs text-slate-500">Variables disponibles : {p.variables.join("  ")}</p>
        {(Object.keys(p.modelesDefaut) as TypeMessageClient[]).map((k) => (
          <label key={k} className="block text-sm"><span className="mb-1 flex items-center justify-between text-slate-600">{p.libelles[k] ?? k}
            {modeles[k] !== p.modelesDefaut[k] && <button type="button" className="text-xs text-brand-700 underline" onClick={() => setModeles({ ...modeles, [k]: p.modelesDefaut[k] })}>Texte d'origine</button>}</span>
            <textarea className="input w-full" rows={2} maxLength={480} value={modeles[k] ?? ""} onChange={(e) => setModeles({ ...modeles, [k]: e.target.value })} /></label>
        ))}
      </section>

      <div className="flex justify-end"><button className="btn-primary gap-2" onClick={() => enreg.mutate()} disabled={enreg.isPending}>{enreg.isPending ? "Enregistrement…" : "Enregistrer les réglages"}</button></div>

      <section className="card space-y-2 p-4">
        <h2 className="text-sm font-semibold text-slate-900">Tester l'envoi</h2>
        <p className="text-xs text-slate-500">Enregistrez d'abord les réglages, puis envoyez un message de test à votre propre numéro.</p>
        <div className="flex flex-wrap gap-2">
          <input className="input w-56" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="77 555 02 27" inputMode="tel" />
          <button className="btn-outline gap-2" onClick={() => test.mutate()} disabled={!tel.trim() || test.isPending}><Send className="h-4 w-4" /> {test.isPending ? "Envoi…" : "Envoyer un test"}</button>
        </div>
        {test.isError && <p className="flex items-center gap-1 text-xs text-red-700"><XCircle className="h-3.5 w-3.5" /> Le test a échoué : vérifiez les identifiants.</p>}
      </section>
    </div>
  );
}
