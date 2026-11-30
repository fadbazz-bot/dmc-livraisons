import QRCode from "qrcode";
import { PREFIXE_QR_BON } from "@/components/ScanQr";

/** Image (data URL) du QR code d'un bon de livraison. */
export function qrBonLivraison(expId: string, taille = 160): Promise<string> {
  return QRCode.toDataURL(PREFIXE_QR_BON + expId, { width: taille, margin: 1, errorCorrectionLevel: "M" });
}
