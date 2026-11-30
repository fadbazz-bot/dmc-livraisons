import { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";

interface Props {
  /** PNG en data URL, ou null tant que rien n'est signé */
  onChange: (dataUrl: string | null) => void;
}

/** Zone de signature au doigt (comme sur un terminal de livraison). */
export function SignaturePad({ onChange }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dessin = useRef<{ actif: boolean; longueur: number; x: number; y: number }>({ actif: false, longueur: 0, x: 0, y: 0 });
  const [vide, setVide] = useState(true);

  function reset() {
    const c = ref.current!;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "#0f172a";
    g.lineWidth = 3;
    g.lineCap = "round";
    g.lineJoin = "round";
    dessin.current.longueur = 0;
    setVide(true);
    onChange(null);
  }

  useEffect(() => {
    const c = ref.current!;
    c.width = 640;
    c.height = 260;
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pos(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  }
  function debut(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    const p = pos(e);
    dessin.current = { ...dessin.current, actif: true, x: p.x, y: p.y };
    const g = ref.current!.getContext("2d")!;
    g.beginPath();
    g.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
    g.fillStyle = "#0f172a";
    g.fill();
  }
  function trace(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!dessin.current.actif) return;
    e.preventDefault();
    const p = pos(e);
    const g = ref.current!.getContext("2d")!;
    g.beginPath();
    g.moveTo(dessin.current.x, dessin.current.y);
    g.lineTo(p.x, p.y);
    g.stroke();
    dessin.current.longueur += Math.hypot(p.x - dessin.current.x, p.y - dessin.current.y);
    dessin.current.x = p.x;
    dessin.current.y = p.y;
  }
  function fin() {
    if (!dessin.current.actif) return;
    dessin.current.actif = false;
    // Un simple point ne vaut pas signature
    if (dessin.current.longueur > 80) {
      setVide(false);
      onChange(ref.current!.toDataURL("image/png"));
    }
  }

  return (
    <div>
      <div className="relative overflow-hidden rounded-lg border-2 border-dashed border-slate-300 bg-white">
        <canvas
          ref={ref}
          className="block w-full touch-none"
          style={{ aspectRatio: "640 / 260" }}
          onPointerDown={debut}
          onPointerMove={trace}
          onPointerUp={fin}
          onPointerCancel={fin}
          onPointerLeave={fin}
        />
        {vide && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">
            Le client signe ici avec le doigt
          </span>
        )}
      </div>
      <button type="button" onClick={reset} className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800">
        <Eraser className="h-3.5 w-3.5" /> Effacer la signature
      </button>
    </div>
  );
}
