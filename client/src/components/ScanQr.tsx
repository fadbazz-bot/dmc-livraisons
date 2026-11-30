import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Modal } from "@/components/Modal";

interface Props {
  titre: string;
  consigne?: string;
  /** Appelé une seule fois avec le texte du premier QR code lu. */
  onResult: (texte: string) => void;
  onClose: () => void;
}

/** Lecteur de QR code par la caméra arrière (jsQR). Fonctionne sur tous les navigateurs mobiles, sans service externe. */
export function ScanQr({ titre, consigne, onResult, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const termine = useRef(false);

  useEffect(() => {
    let flux: MediaStream | null = null;
    let raf = 0;
    let vivant = true;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    async function demarrer() {
      try {
        flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (!vivant || !video.current) { flux.getTracks().forEach((t) => t.stop()); return; }
        video.current.srcObject = flux;
        await video.current.play();
        const boucle = () => {
          const v = video.current;
          if (!vivant || !v || !ctx) return;
          if (v.readyState >= 2 && v.videoWidth > 0) {
            const l = Math.min(640, v.videoWidth);
            canvas.width = l;
            canvas.height = Math.round((v.videoHeight / v.videoWidth) * l);
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
            if (code?.data && !termine.current) {
              termine.current = true;
              onResult(code.data);
              return;
            }
          }
          raf = requestAnimationFrame(boucle);
        };
        raf = requestAnimationFrame(boucle);
      } catch {
        setErreur("Impossible d'ouvrir la caméra. Autorisez l'accès à la caméra dans le navigateur, puis réessayez.");
      }
    }
    void demarrer();
    return () => {
      vivant = false;
      cancelAnimationFrame(raf);
      flux?.getTracks().forEach((t) => t.stop());
    };
  }, [onResult]);

  return (
    <Modal open onClose={onClose} title={titre} size="md">
      {erreur ? (
        <p className="text-sm text-red-700">{erreur}</p>
      ) : (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded-lg bg-black">
            <video ref={video} className="aspect-square w-full object-cover" playsInline muted />
            <div className="pointer-events-none absolute inset-8 rounded-xl border-2 border-white/80" />
          </div>
          <p className="text-center text-xs text-slate-500">{consigne ?? "Placez le QR code du bon de livraison dans le cadre."}</p>
        </div>
      )}
    </Modal>
  );
}

/** Contenu du QR code d'un bon de livraison : « DMC1|<id expédition> » (aucun code de retrait). */
export const PREFIXE_QR_BON = "DMC1|";
export function lireQrBon(texte: string): string | null {
  return texte.startsWith(PREFIXE_QR_BON) ? texte.slice(PREFIXE_QR_BON.length).trim() || null : null;
}
