import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Archive, BellRing, DatabaseBackup, History, Info, Loader2, RotateCcw, Smartphone } from "lucide-react";
import { api } from "@/api/appsScript";
import { FlotteLayout } from "@/components/FlotteLayout";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { activerNotifNavigateur, desactiverNotifNavigateur, notifNavigateurActive, notifNavigateurPossible } from "@/lib/notifNavigateur";
import type { ParamsPush, Sauvegarde } from "@/types/chauffeur";

const msg = (e: unknown) => (e instanceof Error ? e.message.replace(/^\[[^\]]+\]\s*/, "") : "Erreur");
const quand = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Africa/Dakar", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const TYPE_SAUV: Record<Sauvegarde["type"], { label: string; classe: string }> = {
  auto: { label: "Automatique (nuit)", classe: "bg-slate-100 text-slate-700" },
  manuelle: { label: "Manuelle", classe: "bg-blue-100 text-blue-800" },
  avant_restauration: { label: "Avant une restauration", classe: "bg-amber-100 text-amber-800" },
};

export default function SecuritePage() {
  const { user } = useAuth();
  const [onglet, setOnglet] = useState<"journal" | "sauvegardes" | "alertes">("journal");
  const admin = user?.role === "admin";
  return (
    <FlotteLayout subtitle="Qui a modifié quoi, sauvegardes et alertes sur téléphone">
      <div className="mb-4 inline-flex flex-wrap rounded-ctl bg-slate-100 p-1 text-sm">
        {([["journal", "Journal des modifications", History], ["sauvegardes", "Sauvegardes", DatabaseBackup], ["alertes", "Alertes sur téléphone", BellRing]] as const).map(([id, l, Icon]) => (
          <button key={id} onClick={() => setOnglet(id)} className={cn("inline-flex items-center gap-1.5 rounded-ctl px-3 py-1.5 font-medium", onglet === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}><Icon className="h-4 w-4" />{l}</button>
        ))}
      </div>
      {onglet === "alertes" ? <Alertes /> : !admin ? <p className="card p-6 text-sm text-slate-600">Cette rubrique est réservée à l'administrateur.</p> : onglet === "journal" ? <Journal /> : <Sauvegardes />}
    </FlotteLayout>
  );
}

// ── Journal ─────────────────────────────────────────────────────────────────────────────

function Journal() {
  const { user } = useAuth();
  const [f, setF] = useState({ dateDebut: "", dateFin: "", email: "", filtreAction: "", q: "" });
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-journal", f], queryFn: () => api.flotteSuivi.journal(user!.email, f), enabled: !!user });
  const maj = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <div className="space-y-3">
      <p className="max-w-3xl text-sm text-slate-600">Chaque modification importante (utilisateurs, dépenses, planification, atelier, réglages, sauvegardes…) est enregistrée avec son auteur, l'heure et les valeurs saisies. Les mots de passe, codes, photos et clés d'accès ne sont jamais conservés. Les consultations ne sont pas journalisées.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-slate-600">Du<input type="date" className="input mt-1 block" value={f.dateDebut} onChange={(e) => maj("dateDebut", e.target.value)} /></label>
        <label className="text-xs text-slate-600">Au<input type="date" className="input mt-1 block" value={f.dateFin} onChange={(e) => maj("dateFin", e.target.value)} /></label>
        <label className="text-xs text-slate-600">Personne<select className="input mt-1 block" value={f.email} onChange={(e) => maj("email", e.target.value)}><option value="">Toutes</option>{data?.utilisateurs.map((u) => <option key={u.email} value={u.email}>{u.nom || u.email}</option>)}</select></label>
        <label className="text-xs text-slate-600">Action<select className="input mt-1 block" value={f.filtreAction} onChange={(e) => maj("filtreAction", e.target.value)}><option value="">Toutes</option>{data?.actions.map((a) => <option key={a.action} value={a.action}>{a.libelle}</option>)}</select></label>
        <label className="min-w-[10rem] flex-1 text-xs text-slate-600">Recherche<input className="input mt-1 block w-full" placeholder="client, plaque, numéro…" value={f.q} onChange={(e) => maj("q", e.target.value)} /></label>
      </div>
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{msg(error)}</p>}
      {data && (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-3 py-2">Quand</th><th className="px-3 py-2">Qui</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Sur</th><th className="px-3 py-2">Détail</th></tr></thead>
            <tbody>
              {data.lignes.map((l, i) => (
                <tr key={`${l.at}-${i}`} className="border-b border-slate-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600">{quand(l.at)}</td>
                  <td className="px-3 py-2">{l.nom || l.email}<div className="text-xs text-slate-500">{l.role}</div></td>
                  <td className="px-3 py-2 font-medium text-slate-900">{l.libelle}</td>
                  <td className="px-3 py-2">{l.cible}</td>
                  <td className="max-w-md px-3 py-2 text-xs text-slate-600 break-words">{l.detail}</td>
                </tr>
              ))}
              {data.lignes.length === 0 && <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-500">Aucune modification pour ces critères.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {data && <p className="text-xs text-slate-500">{data.lignes.length} ligne{data.lignes.length > 1 ? "s" : ""} affichée{data.lignes.length > 1 ? "s" : ""} (500 maximum) sur {data.total.toLocaleString("fr-FR")} enregistrées{data.tronque ? " ; la recherche porte sur les 4 000 plus récentes" : ""}.</p>}
    </div>
  );
}

// ── Sauvegardes ─────────────────────────────────────────────────────────────────────────

function Sauvegardes() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [ouverte, setOuverte] = useState<Sauvegarde | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-sauvegardes"], queryFn: () => api.flotteSuivi.sauvegardes(user!.email), enabled: !!user });
  const creer = useMutation({
    mutationFn: () => api.flotteSuivi.creerSauvegarde(user!.email),
    onSuccess: () => { toast.success("Copie de sauvegarde créée"); void qc.invalidateQueries({ queryKey: ["flotte-sauvegardes"] }); },
    onError: (e) => toast.error(msg(e)),
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-slate-600">Une copie complète du classeur est faite <strong>chaque nuit</strong> dans Google Drive ({data?.garder ?? 14} dernières conservées). Vous pouvez en faire une à tout moment, ou <strong>restaurer une feuille</strong> à partir d'une copie. Avant toute restauration, une copie de l'état actuel est faite : on peut donc revenir en arrière.</p>
        <button className="btn-primary gap-2" onClick={() => creer.mutate()} disabled={creer.isPending}>{creer.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />} Faire une copie maintenant</button>
      </div>
      {data && !data.quotidienneActive && <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />La sauvegarde de nuit n'est pas programmée. Cliquez sur « Initialiser le module » (Flotte › Référentiels › Suivi GPS) pour l'installer.</p>}
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{msg(error)}</p>}
      {data && (
        <div className="card divide-y divide-slate-100">
          {data.sauvegardes.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div><div className="text-sm font-medium text-slate-900">{quand(s.at)}</div><div className="mt-0.5 text-xs"><span className={cn("rounded-full px-2 py-0.5 font-semibold", TYPE_SAUV[s.type].classe)}>{TYPE_SAUV[s.type].label}</span> <span className="text-slate-500">{s.nom.replace("DMC Livraisons — ", "")}</span></div></div>
              <button className="btn-outline gap-1.5" onClick={() => setOuverte(s)}><RotateCcw className="h-4 w-4" /> Restaurer une feuille…</button>
            </div>
          ))}
          {data.sauvegardes.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Aucune copie pour l'instant.</p>}
        </div>
      )}
      {ouverte && <ModaleRestauration s={ouverte} onClose={() => setOuverte(null)} />}
    </div>
  );
}

function ModaleRestauration({ s, onClose }: { s: Sauvegarde; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [feuille, setFeuille] = useState("");
  const [conf, setConf] = useState("");
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-sauv-apercu", s.id], queryFn: () => api.flotteSuivi.apercuSauvegarde(user!.email, s.id), enabled: !!user });
  const m = useMutation({
    mutationFn: () => api.flotteSuivi.restaurerSauvegarde(user!.email, s.id, feuille, conf),
    onSuccess: (r) => { toast.success(`Feuille « ${feuille} » restaurée (${r.lignes} lignes). Copie d'avant : ${r.copieAvant.replace("DMC Livraisons — ", "")}`); void qc.invalidateQueries(); onClose(); },
    onError: (e) => toast.error(msg(e)),
  });
  const f = data?.feuilles.find((x) => x.nom === feuille);
  return (
    <Modal open onClose={onClose} title={`Restaurer depuis la copie du ${quand(s.at)}`} size="md"
      footer={<><button className="btn-outline" onClick={onClose}>Annuler</button><button className="btn-primary" disabled={!feuille || conf !== "RESTAURER" || m.isPending} onClick={() => m.mutate()}>{m.isPending ? "Restauration…" : "Restaurer cette feuille"}</button></>}>
      <div className="space-y-3 text-sm">
        {isLoading && <p className="text-slate-500">Lecture de la copie (quelques secondes)…</p>}
        {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">{msg(error)}</p>}
        {data && (
          <>
            <label className="block"><span className="mb-1 block text-slate-600">Feuille à restaurer</span>
              <select id="sv-feuille" className="input w-full" value={feuille} onChange={(e) => setFeuille(e.target.value)}>
                <option value="">— Choisir —</option>
                {data.feuilles.map((x) => <option key={x.nom} value={x.nom}>{x.nom} ({x.lignesSauvegarde} lignes dans la copie, {x.lignesActuelles ?? "absente"} aujourd'hui)</option>)}
              </select></label>
            {f && (
              <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900"><Info className="mt-0.5 h-4 w-4 shrink-0" />
                Les {f.lignesActuelles ?? 0} lignes actuelles de « {f.nom} » seront remplacées par les {f.lignesSauvegarde} de la copie. Tout ce qui a été saisi dans cette feuille depuis la copie sera perdu (récupérable via la copie « avant restauration »).{f.nom === "UTILISATEURS" ? " Attention : cela remet aussi les comptes et codes PIN tels qu'ils étaient." : ""}</p>
            )}
            <label className="block"><span className="mb-1 block text-slate-600">Pour confirmer, tapez <strong>RESTAURER</strong></span><input id="sv-conf" className="input w-full" value={conf} onChange={(e) => setConf(e.target.value)} autoComplete="off" /></label>
          </>
        )}
      </div>
    </Modal>
  );
}

// ── Alertes sur téléphone ───────────────────────────────────────────────────────────────

function Alertes() {
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({ queryKey: ["flotte-push"], queryFn: () => api.flotteSuivi.paramsPush(user!.email), enabled: !!user });
  return (
    <div className="space-y-4">
      <NavigateurCarte />
      {isLoading && <p className="text-sm text-slate-500">Chargement…</p>}
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{msg(error)}</p>}
      {data && <PushCarte d={data} />}
    </div>
  );
}

function NavigateurCarte() {
  const toast = useToast();
  const [actif, setActif] = useState(notifNavigateurActive());
  const basculer = async () => {
    if (actif) { desactiverNotifNavigateur(); setActif(false); return; }
    const r = await activerNotifNavigateur();
    if (r === "ok") { setActif(true); toast.success("Notifications activées sur cet appareil"); }
    else toast.error(r === "refuse" ? "Autorisation refusée : autorisez les notifications pour ce site dans le navigateur" : "Ce navigateur ne gère pas les notifications");
  };
  return (
    <section className="card p-4">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900"><Smartphone className="h-4 w-4 text-brand-700" />Notifications de ce navigateur</h2>
      <p className="mb-3 max-w-3xl text-sm text-slate-600">Une notification s'affiche sur cet appareil à chaque nouvelle alerte flotte. <strong>Limite :</strong> cela ne marche que tant que l'application est ouverte (onglet ou application installée, même en arrière-plan sur ordinateur). Application fermée, utilisez les alertes ntfy ci-dessous.</p>
      {notifNavigateurPossible() ? <button className={actif ? "btn-outline" : "btn-primary"} onClick={() => void basculer()}>{actif ? "Désactiver sur cet appareil" : "Activer sur cet appareil"}</button> : <p className="text-sm text-amber-800">Ce navigateur ne gère pas les notifications.</p>}
    </section>
  );
}

function PushCarte({ d }: { d: ParamsPush }) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [serveur, setServeur] = useState(d.serveur);
  const [contenu, setContenu] = useState(d.contenu);
  const [types, setTypes] = useState<string[]>(d.types);
  const maj = useMutation({
    mutationFn: (p: Partial<Parameters<typeof api.flotteSuivi.setParamsPush>[0]>) => api.flotteSuivi.setParamsPush({ acteurEmail: user!.email, ...p }),
    onSuccess: (r) => { qc.setQueryData(["flotte-push"], r); toast.success("Réglages enregistrés"); },
    onError: (e) => toast.error(msg(e)),
  });
  const tester = useMutation({ mutationFn: () => api.flotteSuivi.testerPush(user!.email), onSuccess: () => toast.success("Message de test envoyé : regardez votre téléphone"), onError: (e) => toast.error(msg(e)) });
  const bascule = (t: string) => setTypes((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]));
  return (
    <section className="card space-y-4 p-4">
      <div>
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900"><BellRing className="h-4 w-4 text-brand-700" />Alertes sur les téléphones, même application fermée (ntfy)</h2>
        <p className="max-w-3xl text-sm text-slate-600">Les vraies notifications « application fermée » demandent un serveur dédié que Google Apps Script ne peut pas être. <strong>ntfy</strong> (gratuit, application iPhone / Android) joue ce rôle : chaque téléphone installe l'application ntfy, s'abonne au <em>sujet secret</em> ci-dessous, et reçoit les alertes de la flotte. Toute personne qui connaît le sujet peut les lire : ne le partagez qu'avec les responsables.</p>
      </div>
      {!d.peutModifier && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Seul l'administrateur peut modifier ces réglages. Sujet actuel : {d.configure ? "défini" : "non défini"} · alertes {d.actif ? "actives" : "désactivées"}.</p>}
      {d.peutModifier && (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[16rem] flex-1 text-sm"><span className="mb-1 block text-slate-600">Sujet secret (à saisir dans l'application ntfy)</span><input readOnly className="input w-full font-mono" value={d.topic} placeholder="Aucun sujet pour l'instant" onFocus={(e) => e.currentTarget.select()} /></label>
            <button className="btn-outline" onClick={() => { if (!d.configure || window.confirm("Générer un nouveau sujet ? Les téléphones déjà abonnés ne recevront plus rien tant qu'ils ne s'abonnent pas au nouveau.")) maj.mutate({ generer: true }); }}>{d.configure ? "Changer de sujet" : "Générer un sujet"}</button>
          </div>
          <label className="block text-sm"><span className="mb-1 block text-slate-600">Serveur ntfy (laisser par défaut sauf si vous hébergez le vôtre)</span><input className="input w-full max-w-md" value={serveur} onChange={(e) => setServeur(e.target.value)} onBlur={() => serveur !== d.serveur && maj.mutate({ serveur })} /></label>
          <fieldset className="text-sm"><legend className="mb-1 text-slate-600">Contenu des messages</legend>
            <label className="mr-4 inline-flex items-center gap-2"><input type="radio" name="contenu" checked={contenu === "minimal"} onChange={() => { setContenu("minimal"); maj.mutate({ contenu: "minimal" }); }} />Minimal (recommandé) : « Nouvelle alerte » + type, sans nom de client ni de chauffeur</label>
            <label className="inline-flex items-center gap-2"><input type="radio" name="contenu" checked={contenu === "complet"} onChange={() => { setContenu("complet"); maj.mutate({ contenu: "complet" }); }} />Complet : titre et détail (transitent par le serveur ntfy)</label></fieldset>
          <fieldset className="text-sm"><legend className="mb-1 text-slate-600">Alertes envoyées</legend>
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{d.typesDisponibles.map((t) => <label key={t.type} className="inline-flex items-center gap-2"><input type="checkbox" checked={types.includes(t.type)} onChange={() => bascule(t.type)} />{t.libelle}</label>)}</div>
            <button className="btn-outline mt-2" onClick={() => maj.mutate({ types })} disabled={maj.isPending}>Enregistrer la sélection</button></fieldset>
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            <button className={d.actif ? "btn-outline" : "btn-primary"} disabled={!d.configure || maj.isPending} onClick={() => maj.mutate({ actif: !d.actif })}>{d.actif ? "Désactiver les alertes téléphone" : "Activer les alertes téléphone"}</button>
            <button className="btn-outline" disabled={!d.configure || tester.isPending} onClick={() => tester.mutate()}>Envoyer un message de test</button>
          </div>
        </>
      )}
    </section>
  );
}
