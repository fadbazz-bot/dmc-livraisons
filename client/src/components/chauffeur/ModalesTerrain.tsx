import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, MapPin, Phone, Scale, Siren } from "lucide-react";
import { Modal } from "@/components/Modal";
import { MultiPhotoCapture } from "@/components/MultiPhotoCapture";
import { useToast } from "@/components/Toast";
import { cn } from "@/lib/cn";
import { positionPrecise } from "@/lib/geo";
import { LIBELLES_GRAVITE, type AccidentInput, type ChargementInput, type GraviteAccident } from "@/types/chauffeur";

function nombre(s: string): number {
  return parseFloat(s.replace(/\s/g, "").replace(",", "."));
}

/** Couleur du taux de remplissage : vert = camion bien rempli, ambre = sous-rempli, rouge = surcharge. */
export function classeTaux(taux: number | null, cible = 80): string {
  if (taux === null) return "text-slate-500";
  if (taux > 100) return "text-red-700";
  if (taux >= cible) return "text-green-700";
  return "text-amber-700";
}

export function ModaleChargement({ plaque, capaciteT, nbLivraisons, tonnageDejaT, onClose, onValider }: {
  plaque: string;
  capaciteT: number | null;
  nbLivraisons: number;
  tonnageDejaT: number;
  onClose: () => void;
  onValider: (input: ChargementInput) => Promise<boolean>;
}) {
  const toast = useToast();
  const [tonnage, setTonnage] = useState("");
  const [remarque, setRemarque] = useState("");
  const [ticket, setTicket] = useState<string[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const t = nombre(tonnage);
  const taux = capaciteT && isFinite(t) && t > 0 ? Math.round((t / capaciteT) * 1000) / 10 : null;

  async function valider() {
    if (!isFinite(t) || t <= 0 || t > 100) { toast.error("Indiquez le tonnage chargé, en tonnes (ex. 8,5)."); return; }
    if (taux !== null && taux > 100 && !window.confirm(`${t} t pour un camion de ${capaciteT} t : c'est une surcharge. Confirmer ce tonnage ?`)) return;
    setEnvoi(true);
    let position: { lat: number; lon: number } | undefined;
    try { const p = await positionPrecise(5000, 200); position = { lat: p.lat, lon: p.lon }; } catch { /* facultatif */ }
    const ok = await onValider({ tonnage: Math.round(t * 100) / 100, remarque: remarque.trim() || undefined, photoTicket: ticket[0], position });
    if (!ok) setEnvoi(false);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Chargement du camion — ${plaque}`}
      size="sm"
      footer={
        <>
          <button className="btn-outline" onClick={onClose} disabled={envoi}>Annuler</button>
          <button className="btn-primary gap-2" onClick={valider} disabled={envoi}>
            {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scale className="h-4 w-4" />} Enregistrer
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          À remplir <strong>avant de partir en tournée</strong> : poids total de la marchandise chargée dans le camion ({nbLivraisons} livraison{nbLivraisons > 1 ? "s" : ""} aujourd'hui).
          {tonnageDejaT > 0 && <> Déjà déclaré aujourd'hui : <strong>{tonnageDejaT} t</strong>.</>}
        </p>
        <div>
          <label className="label" htmlFor="tonnage">Tonnage chargé (tonnes)</label>
          <input id="tonnage" className="input w-full text-lg" inputMode="decimal" value={tonnage} onChange={(e) => setTonnage(e.target.value)} placeholder="Ex. 8,5" autoFocus />
          {capaciteT ? (
            <p className={cn("mt-1 text-sm font-medium", classeTaux(taux))}>
              {taux === null ? `Capacité du camion : ${capaciteT} t` : taux > 100 ? `Surcharge : ${taux} % de la capacité (${capaciteT} t)` : `Remplissage : ${taux} % de la capacité (${capaciteT} t)`}
            </p>
          ) : (
            <p className="mt-1 text-xs text-amber-700">La capacité de ce camion n'est pas encore enregistrée : le taux de remplissage ne sera calculé qu'après sa saisie par le responsable.</p>
          )}
        </div>
        <MultiPhotoCapture label="Ticket de pesée ou photo du chargement (facultatif)" values={ticket} onChange={setTicket} maxPhotos={1} />
        <div>
          <label className="label" htmlFor="remq">Remarque (facultatif)</label>
          <input id="remq" className="input w-full" value={remarque} onChange={(e) => setRemarque(e.target.value)} placeholder="Ex. : tubes + cornières, 2 palettes" />
        </div>
      </div>
    </Modal>
  );
}

const GRAVITES: { id: GraviteAccident; classe: string }[] = [
  { id: "leger", classe: "border-amber-500 bg-amber-50 text-amber-900" },
  { id: "materiel", classe: "border-orange-600 bg-orange-50 text-orange-900" },
  { id: "corporel", classe: "border-red-600 bg-red-50 text-red-900" },
];

export function ModaleAccident({ plaque, onClose, onValider }: {
  plaque: string;
  onClose: () => void;
  onValider: (input: AccidentInput) => Promise<boolean>;
}) {
  const toast = useToast();
  const [gravite, setGravite] = useState<GraviteAccident>("materiel");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [tiers, setTiers] = useState(false);
  const [tiersInfo, setTiersInfo] = useState("");
  const [blesses, setBlesses] = useState(false);
  const [police, setPolice] = useState(false);
  const [roulant, setRoulant] = useState(true);
  const [envoi, setEnvoi] = useState(false);
  const [gps, setGps] = useState<{ lat: number; lon: number; accuracy: number } | "recherche" | "absente">("recherche");
  const gpsRef = useRef(gps);
  gpsRef.current = gps;

  // La position est relevée dès l'ouverture : elle correspond au lieu de l'accident, pas au moment où on finit le formulaire
  useEffect(() => {
    let vivant = true;
    positionPrecise(12000, 60).then((p) => { if (vivant) setGps({ lat: p.lat, lon: p.lon, accuracy: p.accuracy }); }).catch(() => { if (vivant) setGps("absente"); });
    return () => { vivant = false; };
  }, []);

  async function valider() {
    if (description.trim().length < 5) { toast.error("Décrivez ce qui s'est passé."); return; }
    if (photos.length < 1) { toast.error("Prenez au moins une photo (dégâts, lieu, véhicules)."); return; }
    setEnvoi(true);
    const g = gpsRef.current;
    const ok = await onValider({
      gravite, description: description.trim(), photos, blesses: blesses || gravite === "corporel", tiers, tiersInfo: tiers ? tiersInfo.trim() : undefined, police, roulant,
      position: typeof g === "object" ? { lat: g.lat, lon: g.lon, accuracy: g.accuracy } : undefined,
    });
    if (!ok) setEnvoi(false);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Déclarer un accident — ${plaque}`}
      size="md"
      footer={
        <>
          <button className="btn-outline" onClick={onClose} disabled={envoi}>Annuler</button>
          <button className="inline-flex items-center justify-center gap-2 rounded-ctl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60" onClick={valider} disabled={envoi}>
            {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Siren className="h-4 w-4" />} Envoyer la déclaration
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-ctl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-semibold">Si quelqu'un est blessé, appelez d'abord les secours.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <a href="tel:1515" className="inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-white px-3 py-1 font-medium"><Phone className="h-3.5 w-3.5" /> SAMU 1515</a>
            <a href="tel:18" className="inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-white px-3 py-1 font-medium"><Phone className="h-3.5 w-3.5" /> Pompiers 18</a>
            <a href="tel:17" className="inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-white px-3 py-1 font-medium"><Phone className="h-3.5 w-3.5" /> Police 17</a>
          </div>
        </div>
        <div className={cn("flex items-center gap-2 rounded-ctl border px-3 py-2 text-sm", typeof gps === "object" ? "border-green-300 bg-green-50 text-green-900" : gps === "absente" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 text-slate-600")}>
          {gps === "recherche" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
          {typeof gps === "object" ? `Position GPS relevée (précision ${Math.round(gps.accuracy)} m)` : gps === "absente" ? "Position GPS indisponible : la dernière position du suivi sera utilisée." : "Recherche de la position GPS…"}
        </div>
        <div>
          <span className="label">Gravité</span>
          <div className="mt-1 grid gap-1.5">
            {GRAVITES.map((g) => (
              <button key={g.id} type="button" onClick={() => setGravite(g.id)} className={cn("rounded-ctl border px-3 py-2.5 text-left text-sm font-medium", gravite === g.id ? g.classe : "border-slate-200 text-slate-600")}>
                {LIBELLES_GRAVITE[g.id]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="acc-desc">Que s'est-il passé ?</label>
          <textarea id="acc-desc" className="input w-full" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Où, comment, quels dégâts…" />
        </div>
        <MultiPhotoCapture label="Photos" hint="Dégâts sur votre camion, sur l'autre véhicule, vue d'ensemble du lieu, plaque du tiers." values={photos} onChange={setPhotos} required maxPhotos={10} />
        <div className="space-y-2 rounded-ctl border border-slate-200 p-3 text-sm">
          <label className="flex items-center gap-2 font-medium text-slate-900"><input type="checkbox" className="h-4 w-4" checked={roulant === false} onChange={(e) => setRoulant(!e.target.checked)} /> Le camion ne peut plus rouler</label>
          <label className="flex items-center gap-2 font-medium text-slate-900"><input type="checkbox" className="h-4 w-4" checked={blesses || gravite === "corporel"} disabled={gravite === "corporel"} onChange={(e) => setBlesses(e.target.checked)} /> Il y a des blessés</label>
          <label className="flex items-center gap-2 font-medium text-slate-900"><input type="checkbox" className="h-4 w-4" checked={police} onChange={(e) => setPolice(e.target.checked)} /> Police / gendarmerie sur place (constat)</label>
          <label className="flex items-center gap-2 font-medium text-slate-900"><input type="checkbox" className="h-4 w-4" checked={tiers} onChange={(e) => setTiers(e.target.checked)} /> Un autre véhicule ou une personne est impliqué</label>
          {tiers && <input className="input w-full" value={tiersInfo} onChange={(e) => setTiersInfo(e.target.value)} placeholder="Nom, téléphone, plaque, assurance du tiers" />}
        </div>
        <p className="flex items-start gap-1.5 text-xs text-slate-500"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Le responsable des chauffeurs est prévenu immédiatement (Chat et email) avec la photo et la position. Sans réseau, la déclaration part dès qu'il revient.</p>
      </div>
    </Modal>
  );
}
