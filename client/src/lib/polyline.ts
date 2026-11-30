/** Décodage des « polylines » Google (précision 5) → [[lat, lon], …]. */
export function decodePolyline(s: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0, lat = 0, lon = 0;
  while (i < s.length) {
    for (const axe of [0, 1]) {
      let r = 0, sh = 0, b: number;
      do {
        b = s.charCodeAt(i++) - 63;
        r |= (b & 0x1f) << sh;
        sh += 5;
      } while (b >= 0x20 && i < s.length + 1);
      const d = r & 1 ? ~(r >> 1) : r >> 1;
      if (axe === 0) lat += d; else lon += d;
    }
    out.push([lat / 1e5, lon / 1e5]);
  }
  return out;
}
