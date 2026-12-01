/** Petits outils de la démo : nombres pseudo-aléatoires stables, géométrie, polylines, images factices. */

export const J = 86400000;
export const MIN = 60000;

/** Générateur pseudo-aléatoire à graine : la démo est identique à chaque ouverture. */
export function rng(graine: number) {
  let a = graine >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** entier dans [a, b] */
    int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)),
    pick: <T,>(l: readonly T[]): T => l[Math.floor(next() * l.length)],
    /** vrai avec la probabilité p */
    chance: (p: number) => next() < p,
  };
}

export const iso = (t: number) => new Date(t).toISOString();
export const jourDe = (t: number) => new Date(t).toISOString().slice(0, 10);
export const minutesEntre = (a: string | null | undefined, b: string | null | undefined): number | null => {
  if (!a || !b) return null;
  return Math.round((Date.parse(b) - Date.parse(a)) / MIN);
};

export interface Pt { lat: number; lon: number }

export function distanceKm(a: Pt, b: Pt): number {
  const R = 6371, rad = Math.PI / 180;
  const dLa = (b.lat - a.lat) * rad, dLo = (b.lon - a.lon) * rad;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Chemin « routier » plausible entre deux points : droite + ondulation latérale (stable pour un même couple),
 * donne des trajets qui ressemblent à de vraies routes plutôt qu'à des lignes droites.
 */
export function chemin(a: Pt, b: Pt, ondulation = 1, graine = 1, n = 28): Pt[] {
  const r = rng(Math.floor(Math.abs(a.lat * 1e4 + b.lon * 1e4)) + graine);
  const dLat = b.lat - a.lat, dLon = b.lon - a.lon;
  const norme = Math.hypot(dLat, dLon) || 1e-9;
  const nLat = -dLon / norme, nLon = dLat / norme;
  const amp = norme * 0.09 * ondulation;
  const ph1 = r.next() * 6.28, ph2 = r.next() * 6.28;
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const off = (Math.sin(t * Math.PI * 2 + ph1) * 0.6 + Math.sin(t * Math.PI * 5 + ph2) * 0.25) * amp * Math.sin(t * Math.PI);
    pts.push({ lat: a.lat + dLat * t + nLat * off, lon: a.lon + dLon * t + nLon * off });
  }
  return pts;
}

/** Amplitude des détours d'un trajet : un détour de 45 % donne un chemin nettement plus sinueux que le meilleur itinéraire. */
export const ondulationPour = (detourPct: number | null | undefined): number => 0.5 + Math.max(0, detourPct ?? 0) / 14;

export function longueurKm(pts: Pt[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += distanceKm(pts[i - 1], pts[i]);
  return s;
}

/** Point situé à la fraction p (0–1) de la longueur d'un chemin. */
export function pointSur(pts: Pt[], p: number): Pt {
  if (pts.length === 0) return { lat: 0, lon: 0 };
  if (p <= 0) return pts[0];
  if (p >= 1) return pts[pts.length - 1];
  const total = longueurKm(pts);
  let cible = total * p, cumul = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = distanceKm(pts[i - 1], pts[i]);
    if (cumul + seg >= cible) {
      const f = seg ? (cible - cumul) / seg : 0;
      return { lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * f, lon: pts[i - 1].lon + (pts[i].lon - pts[i - 1].lon) * f };
    }
    cumul += seg;
  }
  return pts[pts.length - 1];
}

/** Encodage « polyline » Google (précision 5), lu par lib/polyline.ts. */
export function encoderPolyline(pts: Pt[]): string {
  let out = "", pLat = 0, pLon = 0;
  const enc = (v: number) => {
    let n = v < 0 ? ~(v << 1) : v << 1, s = "";
    while (n >= 0x20) { s += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>= 5; }
    return s + String.fromCharCode(n + 63);
  };
  for (const p of pts) {
    const la = Math.round(p.lat * 1e5), lo = Math.round(p.lon * 1e5);
    out += enc(la - pLat) + enc(lo - pLon);
    pLat = la; pLon = lo;
  }
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Fausse photo (image SVG) : un aplat coloré avec un pictogramme et un libellé « DÉMO ». */
export function imagePhoto(titre: string, couleur = "#1a3a5c", sous = "Photo fictive — démonstration"): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${couleur}"/><stop offset="1" stop-color="#0f172a"/></linearGradient></defs>
<rect width="480" height="480" fill="url(#g)"/>
<g opacity=".18" fill="#fff"><rect x="40" y="300" width="400" height="14"/><rect x="70" y="250" width="150" height="50"/><rect x="230" y="230" width="170" height="70"/><circle cx="120" cy="330" r="26"/><circle cx="340" cy="330" r="26"/></g>
<text x="240" y="170" text-anchor="middle" font-family="Arial,sans-serif" font-size="30" font-weight="700" fill="#fff">${esc(titre)}</text>
<text x="240" y="205" text-anchor="middle" font-family="Arial,sans-serif" font-size="17" fill="#cbd5e1">${esc(sous)}</text>
</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

export function imageSignature(nom: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480">
<rect width="480" height="480" fill="#fff"/>
<path d="M60 300 C 100 190, 140 190, 150 290 S 210 350, 240 250 S 300 170, 330 270 S 390 330, 430 220" fill="none" stroke="#1e3a8a" stroke-width="5" stroke-linecap="round"/>
<path d="M70 360 L 420 350" stroke="#94a3b8" stroke-width="2"/>
<text x="240" y="410" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" fill="#475569">${esc(nom)}</text>
<text x="240" y="445" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" fill="#94a3b8">Signature fictive — démonstration</text>
</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

/** PDF minimal valide (une page de texte) renvoyé en data URL base64 : sert de « bon de livraison » de démonstration. */
export function pdfDataUrl(lignes: string[]): string {
  const echappe = (s: string) => s.replace(/[\\()]/g, "\\$&").replace(/[^\x20-\x7e]/g, (c) => {
    const m: Record<string, string> = { é: "e", è: "e", ê: "e", à: "a", â: "a", ô: "o", î: "i", ï: "i", ç: "c", ù: "u", û: "u", É: "E", È: "E", À: "A", "’": "'", "–": "-", "—": "-", "·": "-", "→": "->", "≤": "<=", "°": " " };
    return m[c] ?? "";
  });
  let flux = "BT /F1 18 Tf 50 790 Td ";
  lignes.forEach((l, i) => {
    flux += (i === 0 ? "" : "0 -22 Td ") + (i === 0 ? "" : "/F1 11 Tf ") + `(${echappe(l)}) Tj `;
  });
  flux += "ET";
  const objets = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const pos: number[] = [];
  objets.forEach((o, i) => { pos.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n` + pos.map((p) => String(p).padStart(10, "0") + " 00000 n \n").join("");
  pdf += `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return "data:application/pdf;base64," + btoa(pdf);
}
