import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Camera, Check, Footprints, TriangleAlert } from "lucide-react";
import { api } from "@/api/appsScript";
import type { Expedition } from "@/types/domain";
import { Modal } from "@/components/Modal";
import { ExpInfoBlock } from "@/components/modals/ExpInfoBlock";
import { PhotoCapture } from "@/components/PhotoCapture";
import { ChoixCommandes } from "@/components/ChoixCommandes";
import { splitNumCmd } from "@/lib/commandes";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/Toast";
import { cn } from "@/lib/cn";

interface Props {
  exp: Expedition;
  open: boolean;
  onClose: () => void;
}

type Preuve = "plaque" | "pieton";

/**
 * Action côté responsable magasin :
 * le client est arrivé chez lui → il le confirme par une PREUVE, et le chargement est enclenché.
 *   - plaque : photo de la plaque du véhicule (comparée à celle saisie au poste de garde) ;
 *   - pieton : client venu sans véhicule (uniquement si aucune plaque n'a été enregistrée à l'entrée).
 *
 * Chargement partiel : si la demande regroupe plusieurs N° commande NAV et que
 * le véhicule ne peut pas tout emporter, le responsable décoche les commandes
 * qui restent au magasin. Un reliquat (nouvelle attente) est
 * créé automatiquement pour elles — pas besoin que le commercial recrée une
 * demande.
 */
export function SaisieCodeModal({ exp, open, onClose }: Props) {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const sansVehicule = !exp.plaque;
  const [preuve, setPreuve] = useState<Preuve>(sansVehicule ? "pieton" : "plaque");
  const [photoPlaque, setPhotoPlaque] = useState<string | null>(null);
  const [plaqueDiff, setPlaqueDiff] = useState(false);
  const [commentaire, setCommentaire] = useState("");

  const commandes = useMemo(() => splitNumCmd(exp.numCmdNav), [exp.numCmdNav]);
  const isMultiple = commandes.length > 1;
  const [selected, setSelected] = useState<Set<string>>(() => new Set(commandes));

  const toutSelectionne = selected.size === commandes.length;

  const m = useMutation({
    mutationFn: () => {
      if (!user) throw new Error("Session expirée");
      return api.jalons.saisieCode(exp.id, {
        acteurEmail: user.email,
        acteurNom: user.nom,
        preuve,
        photoPlaqueMagasin: preuve === "plaque" ? (photoPlaque ?? undefined) : undefined,
        plaqueConforme: preuve === "plaque" ? !plaqueDiff : undefined,
        commentaire: plaqueDiff ? commentaire.trim() : undefined,
        // On ne transmet la sélection que si elle a du sens (plusieurs
        // commandes ET pas toutes sélectionnées) — sinon comportement normal.
        commandesChargees: isMultiple ? Array.from(selected) : undefined,
      });
    },
    onSuccess: (res) => {
      if (res.reliquat) {
        toast.success(
          `Chargement partiel validé — reste à livrer : ${res.reliquat.numCmdNav} (nouvelle demande créée)`,
        );
      } else {
        toast.success(
          res.plaqueConforme === false
            ? "Chargement enclenché — plaque différente signalée"
            : "Arrivée confirmée — le chargement est enclenché",
        );
      }
      qc.invalidateQueries({ queryKey: ["expeditions"] });
      resetForm();
      onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur inconnue"),
  });

  function resetForm() {
    setPhotoPlaque(null);
    setPlaqueDiff(false);
    setCommentaire("");
    setSelected(new Set(commandes));
  }

  const preuveOk =
    preuve === "pieton" ||
    (preuve === "plaque" && !!photoPlaque && (!plaqueDiff || commentaire.trim().length >= 3));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!preuveOk) {
      toast.error("Prends la photo de la plaque (et précise la différence si elle ne correspond pas).");
      return;
    }
    if (isMultiple && selected.size === 0) {
      toast.error("Sélectionne au moins une commande chargée sur ce véhicule.");
      return;
    }
    m.mutate();
  }

  function handleClose() {
    resetForm();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Client arrivé au magasin"
      description="Confirme que le client est bien là : le chargement démarre."
      size={isMultiple ? "lg" : "md"}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={handleClose} disabled={m.isPending}>
            Annuler
          </button>
          <button
            type="submit"
            form="form-saisie-code"
            className="btn-primary gap-2"
            disabled={m.isPending || !preuveOk || (isMultiple && selected.size === 0)}
          >
            <Check className="h-4 w-4" />
            {m.isPending
              ? "Validation…"
              : toutSelectionne
                ? "Confirmer et enclencher"
                : `Valider (${selected.size}/${commandes.length}) et créer le reliquat`}
          </button>
        </>
      }
    >
      <form id="form-saisie-code" onSubmit={onSubmit} className="space-y-4">
        <ExpInfoBlock exp={exp} />

        {isMultiple && (
          <ChoixCommandes
            commandes={commandes}
            selection={selected}
            onChange={setSelected}
            titre="Commandes effectivement chargées sur ce véhicule"
            avertissement={(n) => `${n} commande(s) resteront au magasin : une nouvelle attente sera créée automatiquement et le commercial en sera notifié.`}
          />
        )}

        {/* Preuve d'arrivée */}
        <div>
          <div className="mb-1.5 text-sm font-medium text-slate-700">Preuve d'arrivée</div>
          <div className="grid grid-cols-2 gap-1 rounded-ctl bg-slate-100 p-1 text-sm">
            {([
              ["plaque", "Plaque", Camera, sansVehicule],
              ["pieton", "Client à pied", Footprints, !sansVehicule],
            ] as const).map(([k, label, Icon, off]) => (
              <button
                key={k}
                type="button"
                disabled={off}
                onClick={() => setPreuve(k)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md px-2 py-2 font-medium transition-colors disabled:opacity-40",
                  preuve === k ? "bg-white text-brand-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {preuve === "plaque" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-slate-50 px-3.5 py-2.5 text-sm">
              <span className="text-slate-500">Plaque notée au poste de garde</span>
              <span className="num text-base font-semibold text-slate-900">{exp.plaque}</span>
            </div>
            <PhotoCapture
              label="Photo de la plaque du véhicule"
              hint="La plaque doit être lisible. L'heure est enregistrée par le serveur."
              value={photoPlaque}
              onChange={setPhotoPlaque}
              maxDimension={1280}
              quality={0.8}
              required
            />
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={plaqueDiff}
                onChange={(e) => setPlaqueDiff(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand-900 focus:ring-brand-400"
              />
              La plaque ne correspond pas à celle du poste de garde
            </label>
            {plaqueDiff && (
              <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
                <div className="flex items-start gap-2 text-sm text-amber-900">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Tu peux continuer, mais l'écart sera signalé dans Chat et dans l'historique.</span>
                </div>
                <input
                  className="input"
                  value={commentaire}
                  onChange={(e) => setCommentaire(e.target.value)}
                  placeholder="Que s'est-il passé ? (autre véhicule, plaque mal saisie…)"
                />
              </div>
            )}
          </div>
        )}

        {preuve === "pieton" && (
          <p className="rounded-lg border border-line bg-slate-50 px-3.5 py-3 text-sm text-slate-600">
            Client venu sans véhicule : aucune plaque n'a été enregistrée à l'entrée, aucune photo n'est
            demandée. L'heure de son entrée vaut heure d'arrivée.
          </p>
        )}
      </form>
    </Modal>
  );
}
