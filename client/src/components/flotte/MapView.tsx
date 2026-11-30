import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapMarker {
  lat: number;
  lon: number;
  label?: string;
  color?: string;
  /** Texte court dans la pastille (initiale, numéro…) */
  badge?: string;
  onClick?: () => void;
  /** Cercle de tolérance autour du point (mètres) */
  rayon?: number;
}
export interface MapLine {
  pts: [number, number][];
  color: string;
  dashed?: boolean;
  weight?: number;
}

interface Props {
  markers?: MapMarker[];
  lines?: MapLine[];
  /** Change quand il faut recadrer la carte sur le contenu */
  fitKey?: string;
  className?: string;
}

/** Carte OpenStreetMap (Leaflet) : points, traits, cercles. */
export function MapView({ markers = [], lines = [], fitKey, className }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const couche = useRef<L.LayerGroup | null>(null);
  const dernierFit = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: true }).setView([14.72, -17.45], 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap",
    }).addTo(map.current);
    couche.current = L.layerGroup().addTo(map.current);
    setTimeout(() => map.current?.invalidateSize(), 100);
    return () => { map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current, g = couche.current;
    if (!m || !g) return;
    g.clearLayers();
    const bornes: [number, number][] = [];
    lines.forEach((l) => {
      if (l.pts.length < 2) return;
      L.polyline(l.pts, { color: l.color, weight: l.weight ?? 4, opacity: 0.85, dashArray: l.dashed ? "8 8" : undefined }).addTo(g);
      bornes.push(...l.pts);
    });
    markers.forEach((mk) => {
      const c = mk.color ?? "#1d4ed8";
      const icone = L.divIcon({
        className: "",
        iconSize: [30, 30],
        iconAnchor: [15, 15],
        html: `<div style="width:30px;height:30px;border-radius:50%;background:${c};border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);color:#fff;font:600 12px/24px system-ui;text-align:center">${(mk.badge ?? "").replace(/[<>&]/g, "")}</div>`,
      });
      const marker = L.marker([mk.lat, mk.lon], { icon: icone }).addTo(g);
      if (mk.label) marker.bindTooltip(mk.label, { direction: "top", offset: [0, -14] });
      if (mk.onClick) marker.on("click", mk.onClick);
      if (mk.rayon) L.circle([mk.lat, mk.lon], { radius: mk.rayon, color: c, weight: 1, fillOpacity: 0.08 }).addTo(g);
      bornes.push([mk.lat, mk.lon]);
    });
    if (bornes.length && dernierFit.current !== fitKey) {
      dernierFit.current = fitKey;
      m.fitBounds(L.latLngBounds(bornes), { padding: [40, 40], maxZoom: 16 });
    }
  }, [markers, lines, fitKey]);

  return <div ref={el} className={className ?? "h-96 w-full rounded-lg border border-slate-200"} />;
}
