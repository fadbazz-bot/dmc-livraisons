import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, Copy, Satellite, Settings2, XCircle } from "lucide-react";
import { flotteSuivi } from "@/api/appsScript";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/Toast";

const APPS_SCRIPT_URL =
  import.meta.env.VITE_APPS_SCRIPT_URL ||
  "https://script.google.com/macros/s/AKfycbxJ7zAiWOGniCg1dSDRfwEtO8oJifKIMNSaLfPtsoU4C-XT-hJehAc3g-Jx37pWWSyc/exec";

function Copier({ texte }: { texte: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className="btn-outline gap-1.5 !px-2 !py-1 text-xs"
      onClick={() => { void navigator.clipboard.writeText(texte); setOk(true); setTimeout(() => setOk(false), 1500); }}
    >
      {ok ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {ok ? "Copié" : "Copier"}
    </button>
  );
}

/** Réglages à saisir dans l'application Traccar Client de chaque téléphone / tablette de chauffeur. */
const NOMS_DECLENCHEURS: Record<string, string> = {
  surveillerChauffeurs: "Alertes automatiques (toutes les 5 min)",
  rapportHebdo: "Rapport hebdomadaire (lundi 7 h)",
  sauvegardeQuotidienne: "Sauvegarde quotidienne du classeur (2 h)",
  gpsNettoyer: "Nettoyage des anciennes traces GPS (3 h)",
};

/** Met en route le module : feuilles, autorisation Google Maps, tâches automatiques (alertes, rapport, sauvegarde). */
function InitialisationModule() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const etat = useQuery({ queryKey: ["flotte-module-etat"], queryFn: () => flotteSuivi.etatModule(user!.email), enabled: !!user });
  const init = useMutation({
    mutationFn: () => flotteSuivi.initialiserModule(user!.email),
    onSuccess: (r) => {
      qc.setQueryData(["flotte-module-etat"], { declencheurs: r.declencheurs });
      if (r.erreurDeclencheurs) toast.error(`Tâches automatiques non installées : ${r.erreurDeclencheurs}`);
      else if (!r.maps.ok) toast.error(`Google Maps non autorisé : ${r.maps.message}`);
      else toast.success("Module initialisé");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });
  const tout = etat.data?.declencheurs.every((d) => d.actif) ?? false;
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-slate-900"><Settings2 className="h-4 w-4" /> Tâches automatiques</div>
        <button className="btn-primary" onClick={() => init.mutate()} disabled={init.isPending}>{init.isPending ? "Initialisation…" : tout ? "Réinstaller" : "Initialiser le module"}</button>
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {etat.data?.declencheurs.map((d) => (
          <li key={d.nom} className="flex items-center gap-2">
            {d.actif ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : <XCircle className="h-4 w-4 text-slate-300" />}
            <span className={d.actif ? "text-slate-800" : "text-slate-500"}>{NOMS_DECLENCHEURS[d.nom] ?? d.nom}</span>
          </li>
        ))}
        {etat.isLoading && <li className="text-slate-500">Vérification…</li>}
        {etat.error && <li className="text-red-700">{etat.error instanceof Error ? etat.error.message : "Erreur"}</li>}
      </ul>
      {init.data && (
        <p className={"mt-3 rounded p-2 text-xs " + (init.data.maps.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800")}>
          Google Maps : {init.data.maps.ok ? "autorisé et fonctionnel" : `non disponible — ${init.data.maps.message}`}
        </p>
      )}
      <p className="mt-2 text-xs text-slate-500">À faire une fois après chaque mise à jour importante du serveur. Les alertes partent par Google Chat et par email au responsable des chauffeurs.</p>
    </div>
  );
}

export function ConfigGpsTab() {
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({
    queryKey: ["flotte-gps-config"],
    queryFn: () => flotteSuivi.config(user!.email),
    enabled: !!user,
  });
  if (isLoading) return <p className="py-8 text-center text-sm text-slate-500">Chargement…</p>;
  if (error || !data) {
    return <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{error instanceof Error ? error.message : "Indisponible"}</p>;
  }
  const url = `${APPS_SCRIPT_URL}?action=gps&key=${data.cle}${data.parametreFiliale ? `&${data.parametreFiliale}` : ""}`;
  return (
    <div className="space-y-4">
      <InitialisationModule />
      <div className="card p-4">
        <div className="flex items-center gap-2 font-semibold text-slate-900"><Satellite className="h-4 w-4" /> Suivi GPS en arrière-plan</div>
        <p className="mt-1 text-sm text-slate-600">
          Chaque téléphone ou tablette utilise l'application gratuite <strong>Traccar Client</strong> (Android et iPhone). Elle envoie la position
          même écran verrouillé. Dans l'application, renseignez :
        </p>
        <ol className="mt-3 space-y-3 text-sm text-slate-700">
          <li>
            <div className="font-medium">1. Identifiant de l'appareil (Device identifier)</div>
            <div className="text-slate-500">Le code du chauffeur dans le tableau ci-dessous (ex. C001).</div>
          </li>
          <li>
            <div className="font-medium">2. URL du serveur (Server URL)</div>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded bg-slate-100 px-2 py-1.5 text-xs">{url}</code>
              <Copier texte={url} />
            </div>
          </li>
          <li>
            <div className="font-medium">3. Fréquence</div>
            <div className="text-slate-500">Intervalle 30 secondes, distance 50 mètres, précision « Haute ». Mettre l'application en démarrage automatique et désactiver l'économie de batterie pour Traccar.</div>
          </li>
        </ol>
        <p className="mt-3 rounded bg-slate-50 p-2 text-xs text-slate-500">
          Cette URL contient la clé secrète du suivi : ne la partagez pas en dehors de la flotte.
        </p>
      </div>
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr><th className="px-4 py-2">Chauffeur</th><th className="px-4 py-2">Plaque</th><th className="px-4 py-2">Identifiant Traccar</th><th className="px-4 py-2">Compte app</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.chauffeurs.map((c) => (
              <tr key={c.id} className={c.actif ? "" : "opacity-50"}>
                <td className="px-4 py-2 font-medium text-slate-900">{c.nom}</td>
                <td className="px-4 py-2 text-slate-600">{c.plaque}</td>
                <td className="px-4 py-2"><span className="font-mono text-base font-semibold">{c.codeGps}</span></td>
                <td className="px-4 py-2 text-xs text-slate-500">{c.email || <span className="text-amber-700">non rattaché</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
