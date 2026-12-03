import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/appsScript";
import { useAuth } from "@/lib/auth";

const CLE_ACTIF = "dmc.notif.navigateur";
const CLE_VU = "dmc.notif.vu";

export const notifNavigateurPossible = () => typeof window !== "undefined" && "Notification" in window;
export const notifNavigateurActive = () => notifNavigateurPossible() && Notification.permission === "granted" && localStorage.getItem(CLE_ACTIF) === "1";

export async function activerNotifNavigateur(): Promise<"ok" | "refuse" | "indisponible"> {
  if (!notifNavigateurPossible()) return "indisponible";
  const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (p !== "granted") return "refuse";
  localStorage.setItem(CLE_ACTIF, "1");
  localStorage.setItem(CLE_VU, new Date().toISOString());
  return "ok";
}
export function desactiverNotifNavigateur() { localStorage.removeItem(CLE_ACTIF); }

/**
 * Notifications du navigateur : une alerte flotte nouvelle déclenche une notification sur CET appareil.
 * Ne fonctionne que tant que l'application est ouverte (onglet ou application installée), pas quand elle est fermée.
 */
export function useNotifNavigateur(actif: boolean) {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ["flotte-alertes"],
    queryFn: () => api.flotteSuivi.alertes(user!.email),
    enabled: !!user && actif,
    refetchInterval: 60000,
  });
  useEffect(() => {
    if (!actif || !data || !notifNavigateurActive()) return;
    const vu = localStorage.getItem(CLE_VU) ?? "";
    const nouvelles = data.alertes.filter((a) => a.at > vu).sort((a, b) => a.at.localeCompare(b.at));
    if (!nouvelles.length) return;
    localStorage.setItem(CLE_VU, nouvelles[nouvelles.length - 1].at);
    nouvelles.slice(-5).forEach((a) => {
      try { new Notification(a.titre, { body: a.texte, tag: `${a.type}-${a.at}` }); } catch { /* certains mobiles exigent un service worker : on ignore */ }
    });
  }, [data, actif]);
}
