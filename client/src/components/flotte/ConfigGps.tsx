import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Satellite } from "lucide-react";
import { flotteSuivi } from "@/api/appsScript";
import { useAuth } from "@/lib/auth";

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
  const url = `${APPS_SCRIPT_URL}?action=gps&key=${data.cle}`;
  return (
    <div className="space-y-4">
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
