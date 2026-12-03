import { useState } from "react";
import { AlertTriangle, ClipboardCheck, Fuel, Loader2 } from "lucide-react";
import { Modal } from "@/components/Modal";
import { MultiPhotoCapture } from "@/components/MultiPhotoCapture";
import { useToast } from "@/components/Toast";
import { cn } from "@/lib/cn";
import { positionPrecise } from "@/lib/geo";
import { LIBELLES_PROPRETE, POINTS_CHECKLIST, type Checklist, type ControleVehiculeInput, type EtatVehicule, type NiveauCarburant, type PleinInput, type Proprete } from "@/types/chauffeur";

/** Nombre minimal de photos du camion (avant, arrière, côtés) : doit rester égal à CONTROLE_PHOTOS_ETAT_MIN du serveur. */
const PHOTOS_ETAT_MIN = 2;

const PROPRETES: { id: Proprete; classe: string }[] = [
  { id: "propre", classe: "border-green-600 bg-green-50 text-green-900" },
  { id: "correcte", classe: "border-amber-500 bg-amber-50 text-amber-900" },
  { id: "sale", classe: "border-red-600 bg-red-50 text-red-900" },
];

const CARBURANTS: { id: NiveauCarburant; label: string }[] = [
  { id: "plein", label: "Plein" },
  { id: "3/4", label: "3/4" },
  { id: "1/2", label: "1/2" },
  { id: "1/4", label: "1/4" },
  { id: "reserve", label: "Réserve" },
];

const ETATS: { id: EtatVehicule; label: string; classe: string }[] = [
  { id: "ok", label: "Rien à signaler", classe: "border-green-600 bg-green-50 text-green-900" },
  { id: "dommage", label: "Dommage / choc", classe: "border-amber-500 bg-amber-50 text-amber-900" },
  { id: "probleme", label: "Problème mécanique", classe: "border-red-600 bg-red-50 text-red-900" },
];

function nombre(s: string): number {
  return parseFloat(s.replace(/\s/g, "").replace(",", "."));
}

export function ModaleControleVehicule({ type, plaque, dernierKm, onClose, onPasser, onValider }: {
  type: "depart" | "retour";
  plaque: string;
  dernierKm: number;
  onClose: () => void;
  /** Permet de passer le contrôle (fin de journée pressée) ; le responsable verra qu'il manque. */
  onPasser?: () => void;
  onValider: (input: ControleVehiculeInput) => Promise<boolean>;
}) {
  const toast = useToast();
  const [km, setKm] = useState("");
  const [carburant, setCarburant] = useState<NiveauCarburant | null>(null);
  const [etat, setEtat] = useState<EtatVehicule>("ok");
  const [remarque, setRemarque] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [photosCompteur, setPhotosCompteur] = useState<string[]>([]);
  const [proprete, setProprete] = useState<Proprete | null>(null);
  const [checklist, setChecklist] = useState<Checklist>({});
  const [envoi, setEnvoi] = useState(false);

  const kmNum = nombre(km);
  const kmBas = dernierKm > 0 && isFinite(kmNum) && kmNum < dernierKm - 5;

  async function valider() {
    if (!isFinite(kmNum) || kmNum <= 0) { toast.error("Indiquez le kilométrage du compteur."); return; }
    if (!carburant) { toast.error("Indiquez le niveau de carburant."); return; }
    if (etat !== "ok" && remarque.trim().length < 5) { toast.error("Décrivez le dommage ou le problème."); return; }
    if (photosCompteur.length < 1) { toast.error("Photographiez le tableau de bord (compteur kilométrique)."); return; }
    if (photos.length < PHOTOS_ETAT_MIN) { toast.error(`Prenez au moins ${PHOTOS_ETAT_MIN} photos du camion (avant, arrière, côtés).`); return; }
    if (!proprete) { toast.error("Indiquez la propreté du camion."); return; }
    const koCl = POINTS_CHECKLIST.filter((p) => checklist[p.id] === false);
    if (type === "depart") {
      if (POINTS_CHECKLIST.some((p) => checklist[p.id] === undefined)) { toast.error("Répondez à tous les points de la check-list de sécurité."); return; }
      if (koCl.length && remarque.trim().length < 5) { toast.error("Précisez dans la remarque ce qui ne va pas sur la check-list."); return; }
    }
    setEnvoi(true);
    let position: { lat: number; lon: number } | undefined;
    try { const p = await positionPrecise(6000, 200); position = { lat: p.lat, lon: p.lon }; } catch { /* facultatif */ }
    const ok = await onValider({ type, km: Math.round(kmNum), carburant, etat, remarque: remarque.trim(), photos, photosCompteur, proprete, ...(type === "depart" ? { checklist } : {}), position });
    if (!ok) setEnvoi(false);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={type === "depart" ? `Contrôle du véhicule au départ — ${plaque}` : `Contrôle du véhicule au retour — ${plaque}`}
      size="md"
      footer={
        <>
          {onPasser ? (
            <button className="btn-outline" onClick={onPasser} disabled={envoi}>Passer</button>
          ) : (
            <button className="btn-outline" onClick={onClose} disabled={envoi}>Annuler</button>
          )}
          <button className="btn-primary gap-2" onClick={valider} disabled={envoi}>
            {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />} Valider le contrôle
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="label" htmlFor="km">Kilométrage du compteur</label>
          <input id="km" className="input w-full text-lg" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} placeholder={dernierKm > 0 ? `Dernier relevé : ${dernierKm} km` : "Ex. 125400"} />
          {kmBas && (
            <p className="mt-1 flex items-center gap-1 text-xs text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5" /> Inférieur au dernier relevé ({dernierKm} km). Vérifiez le chiffre : le responsable sera prévenu.
            </p>
          )}
        </div>
        <MultiPhotoCapture
          label="Photo du tableau de bord"
          hint="Compteur kilométrique bien lisible (contact mis). Elle prouve le kilométrage et l'heure."
          values={photosCompteur}
          onChange={setPhotosCompteur}
          required
          maxPhotos={2}
        />
        <div>
          <span className="label">Niveau de carburant</span>
          <div className="mt-1 grid grid-cols-5 gap-1.5">
            {CARBURANTS.map((c) => (
              <button key={c.id} type="button" onClick={() => setCarburant(c.id)} className={cn("rounded-ctl border py-2.5 text-sm font-medium", carburant === c.id ? "border-brand-700 bg-brand-50 text-brand-900" : "border-slate-200 text-slate-600")}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        {type === "depart" && (
          <div>
            <span className="label">Check-list de sécurité</span>
            <div className="mt-1 divide-y divide-slate-100 rounded-ctl border border-slate-200">
              {POINTS_CHECKLIST.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-sm text-slate-700">{p.label}</span>
                  <div className="flex shrink-0 gap-1">
                    <button type="button" onClick={() => setChecklist((c) => ({ ...c, [p.id]: true }))} className={cn("rounded-ctl border px-3 py-1.5 text-sm font-medium", checklist[p.id] === true ? "border-green-600 bg-green-50 text-green-900" : "border-slate-200 text-slate-500")}>OK</button>
                    <button type="button" onClick={() => setChecklist((c) => ({ ...c, [p.id]: false }))} className={cn("rounded-ctl border px-3 py-1.5 text-sm font-medium", checklist[p.id] === false ? "border-red-600 bg-red-50 text-red-900" : "border-slate-200 text-slate-500")}>À vérifier</button>
                  </div>
                </div>
              ))}
            </div>
            {POINTS_CHECKLIST.some((p) => checklist[p.id] === false) && etat === "ok" && (
              <textarea className="input mt-2 w-full" rows={2} value={remarque} onChange={(e) => setRemarque(e.target.value)} placeholder="Précisez ce qui ne va pas (le responsable sera prévenu)…" />
            )}
          </div>
        )}
        <div>
          <span className="label">État du véhicule</span>
          <div className="mt-1 grid gap-1.5">
            {ETATS.map((e) => (
              <button key={e.id} type="button" onClick={() => setEtat(e.id)} className={cn("rounded-ctl border px-3 py-2.5 text-left text-sm font-medium", etat === e.id ? e.classe : "border-slate-200 text-slate-600")}>
                {e.label}
              </button>
            ))}
          </div>
          {etat !== "ok" && (
            <textarea className="input mt-2 w-full" rows={2} value={remarque} onChange={(e) => setRemarque(e.target.value)} placeholder="Décrivez : où, quoi, depuis quand…" />
          )}
        </div>
        <div>
          <span className="label">Propreté du camion (cabine et benne)</span>
          <div className="mt-1 grid grid-cols-3 gap-1.5">
            {PROPRETES.map((p) => (
              <button key={p.id} type="button" onClick={() => setProprete(p.id)} className={cn("rounded-ctl border py-2.5 text-sm font-medium", proprete === p.id ? p.classe : "border-slate-200 text-slate-600")}>
                {LIBELLES_PROPRETE[p.id]}
              </button>
            ))}
          </div>
        </div>
        <MultiPhotoCapture
          label="Photos de l'état du camion"
          hint={`Avant, arrière et les deux côtés (au moins ${PHOTOS_ETAT_MIN}). Montrez aussi la propreté. Zoomez sur les dommages s'il y en a.`}
          values={photos}
          onChange={setPhotos}
          required
          maxPhotos={8}
        />
      </div>
    </Modal>
  );
}

export function ModalePlein({ plaque, dernierKm, onClose, onValider }: {
  plaque: string;
  dernierKm: number;
  onClose: () => void;
  onValider: (input: PleinInput) => Promise<boolean>;
}) {
  const toast = useToast();
  const [litres, setLitres] = useState("");
  const [montant, setMontant] = useState("");
  const [km, setKm] = useState("");
  const [envoi, setEnvoi] = useState(false);

  async function valider() {
    const l = nombre(litres), m = nombre(montant), k = nombre(km);
    if (!isFinite(l) || l <= 0 || l > 400) { toast.error("Indiquez le nombre de litres."); return; }
    if (!isFinite(m) || m < 0) { toast.error("Indiquez le montant payé (FCFA)."); return; }
    if (!isFinite(k) || k <= 0) { toast.error("Indiquez le kilométrage du compteur."); return; }
    setEnvoi(true);
    const ok = await onValider({ litres: l, montant: m, km: Math.round(k) });
    if (!ok) setEnvoi(false);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Plein de carburant — ${plaque}`}
      size="sm"
      footer={
        <>
          <button className="btn-outline" onClick={onClose} disabled={envoi}>Annuler</button>
          <button className="btn-primary gap-2" onClick={valider} disabled={envoi}>
            {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fuel className="h-4 w-4" />} Enregistrer
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="label" htmlFor="litres">Litres pris</label>
          <input id="litres" className="input w-full text-lg" inputMode="decimal" value={litres} onChange={(e) => setLitres(e.target.value)} placeholder="Ex. 42,5" />
        </div>
        <div>
          <label className="label" htmlFor="montant">Montant payé (FCFA)</label>
          <input id="montant" className="input w-full text-lg" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="Ex. 38000" />
        </div>
        <div>
          <label className="label" htmlFor="kmp">Kilométrage du compteur</label>
          <input id="kmp" className="input w-full text-lg" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} placeholder={dernierKm > 0 ? `Dernier relevé : ${dernierKm} km` : "Ex. 125400"} />
        </div>
      </div>
    </Modal>
  );
}
