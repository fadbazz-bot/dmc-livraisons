import type { PositionAppareil } from "@/types/chauffeur";
import { demoActif } from "@/demo/mode";

/** Distance entre deux points GPS, en mètres. */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLa = (b.lat - a.lat) * rad, dLo = (b.lon - a.lon) * rad;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(m: number | null | undefined): string {
  if (m === null || m === undefined || !isFinite(m)) return "—";
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export function formatDuree(min: number | null | undefined): string {
  if (min === null || min === undefined || !isFinite(min)) return "—";
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return `${h} h ${String(m).padStart(2, "0")}`;
}

function messageErreur(e: GeolocationPositionError): string {
  if (e.code === e.PERMISSION_DENIED) return "Localisation refusée : autorisez la position pour ce site dans les réglages du navigateur.";
  if (e.code === e.POSITION_UNAVAILABLE) return "Position indisponible : activez le GPS de l'appareil et sortez à l'air libre.";
  return "Le GPS n'a pas répondu à temps : réessayez en extérieur.";
}

/**
 * Relève la position la plus précise possible (jusqu'à `maxMs`) : on écoute le GPS et on garde
 * la meilleure mesure, en s'arrêtant dès qu'elle est assez précise.
 */
export function positionPrecise(maxMs = 15000, cible = 40): Promise<PositionAppareil> {
  // Démo : position fictive immédiate (pas de demande d'autorisation, fonctionne en intérieur)
  if (demoActif()) return Promise.resolve({ lat: 14.7392, lon: -17.4467, accuracy: 8, fixTs: Date.now() });
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Cet appareil ne permet pas la localisation."));
      return;
    }
    let meilleure: GeolocationPosition | null = null;
    let fini = false;
    let lastErr: GeolocationPositionError | null = null;
    const terminer = () => {
      if (fini) return;
      fini = true;
      navigator.geolocation.clearWatch(id);
      clearTimeout(timer);
      if (meilleure) {
        resolve({
          lat: meilleure.coords.latitude,
          lon: meilleure.coords.longitude,
          accuracy: meilleure.coords.accuracy,
          fixTs: meilleure.timestamp,
        });
      } else {
        reject(new Error(lastErr ? messageErreur(lastErr) : "Position GPS introuvable : réessayez en extérieur."));
      }
    };
    const id = navigator.geolocation.watchPosition(
      (p) => {
        if (!meilleure || p.coords.accuracy < meilleure.coords.accuracy) meilleure = p;
        if (meilleure.coords.accuracy <= cible) terminer();
      },
      (e) => {
        lastErr = e;
        if (e.code === e.PERMISSION_DENIED) terminer();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: maxMs },
    );
    const timer = setTimeout(terminer, maxMs);
  });
}
