import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  PackagePlus,
  ShoppingBag,
  Building2,
  Hash,
  CheckCircle2,
  Check,
  AlertCircle,
  Truck,
  Globe,
  CalendarClock,
  Siren,
  Hourglass,
  XCircle,
  Database,
  History,
  Plus,
  X,
} from "lucide-react";
import { api } from "@/api/appsScript";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/Toast";
import { Modal } from "@/components/Modal";
import { MAGASINS, findMagasin, type Magasin } from "@/types/magasins";
import { SITES } from "@/lib/portee";
import { MOTIFS_ATTENTE, type CreateCommandeInput, type CreateCommandeResult, type ModeLivraison, type MotifAttente } from "@/types/domain";
import { cn } from "@/lib/cn";
import { calculerDatePrevueLocale, formatDateLisible } from "@/lib/flotte";
import { ajouterCmd, cleCmd } from "@/lib/commandes";

const CLIENT_HISTORY_KEY = "dmc.client_history.v1";
const MAX_CLIENT_HISTORY = 40;

/**
 * Nouvelle demande de préparation — flux v3.
 *
 * Le commercial coche directement les magasins concernés parmi les 6 (Dakar +
 * Diamniadio). Une coche = une expédition créée (toutes les commandes de la demande y sont rattachées).
 * Le "site" de la commande est dérivé : si tous les magasins cochés sont sur
 * le même site, c'est ce site ; sinon "Mixte" (mais on garde le site du
 * premier coché pour la rétrocompat avec Code.gs qui exige un site).
 */
export default function NouvelleDemandePage() {
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();

  const [modeLivraison, setModeLivraison] = useState<ModeLivraison>("externe");
  // Livraison interne : quand ? « auto » = règle habituelle (J+1 / J+2), « jour_meme » = urgent, ou un motif d'attente (non programmée)
  const [planif, setPlanif] = useState<"auto" | "jour_meme" | MotifAttente>("auto");
  const urgent = planif === "jour_meme";
  const attenteMotif: MotifAttente | undefined = planif === "auto" || planif === "jour_meme" ? undefined : planif;
  const [contactNom, setContactNom] = useState("");   // contact du client sur place (livraison interne)
  const [contactTel, setContactTel] = useState("");
  const [commentaireLivraison, setCommentaireLivraison] = useState("");   // précision pour la livraison interne (ex. camion 6 m / 12 m)
  const [commandes, setCommandes] = useState<string[]>([]); // N° de commande à livrer (un ou plusieurs)
  const [saisieCmd, setSaisieCmd] = useState("");
  const [erreurCmd, setErreurCmd] = useState("");
  const [client, setClient] = useState("");
  const [clientHistory, setClientHistory] = useState<string[]>([]);
  const [selectedMagIds, setSelectedMagIds] = useState<Set<string>>(new Set());
  const [created, setCreated] = useState<{ res: CreateCommandeResult; commandes: string[] } | null>(null);

  // Date prévue calculée auto si mode interne (preview client-side)
  const datePrevue = useMemo(
    () => (modeLivraison === "interne" && !attenteMotif ? (urgent ? new Date().toISOString().slice(0, 10) : calculerDatePrevueLocale()) : null),
    [modeLivraison, urgent, attenteMotif],
  );

  // Vérification que le client est dans la whitelist livraison interne
  // (déclenchée uniquement si mode interne + nom client renseigné)
  const clientTrimmed = client.trim();
  const { data: clientVerif, isLoading: verifying } = useQuery({
    queryKey: ["client-verif", clientTrimmed],
    queryFn: () => api.flotteClients.verifier(clientTrimmed),
    enabled: modeLivraison === "interne" && clientTrimmed.length >= 2,
    staleTime: 5 * 60 * 1000,
  });

  // Lire l'historique des clients au mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(CLIENT_HISTORY_KEY);
      if (raw) setClientHistory(JSON.parse(raw));
    } catch {}
  }, []);

  const selectedMagasins = useMemo(
    () => MAGASINS.filter((m) => selectedMagIds.has(m.id)),
    [selectedMagIds],
  );

  // Site dérivé : le premier site touché (pour respecter le contrat Code.gs)
  const derivedSite = useMemo(() => {
    if (selectedMagasins.length === 0) return "";
    const sites = new Set(selectedMagasins.map((m) => m.site));
    if (sites.size === 1) return [...sites][0];
    return selectedMagasins[0].site; // mixed → on prend le premier
  }, [selectedMagasins]);

  // Anti-doublon : une même commande ne peut pas être programmée deux fois dans le même magasin.
  // Contrôle en direct dès qu'on a des commandes ET des magasins (le serveur re-vérifie à la création).
  const zonesChoisies = useMemo(() => selectedMagasins.map((mg) => mg.label), [selectedMagasins]);
  const { data: verif, isFetching: verifCmdEnCours } = useQuery({
    queryKey: ["verif-commandes", commandes.join("|"), zonesChoisies.join("|")],
    queryFn: () => api.commandes.verifier(commandes, zonesChoisies),
    enabled: commandes.length > 0 && zonesChoisies.length > 0,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const conflits = verif?.conflits ?? [];
  const clesEnConflit = useMemo(() => new Set(conflits.map((c) => cleCmd(c.numCmd))), [conflits]);

  function ajouterCommande() {
    const r = ajouterCmd(commandes, saisieCmd);
    if (!r.ok) {
      setErreurCmd(r.erreur);
      return;
    }
    setCommandes(r.liste);
    setSaisieCmd("");
    setErreurCmd("");
  }

  const hasMixedSites = useMemo(
    () => new Set(selectedMagasins.map((m) => m.site)).size > 1,
    [selectedMagasins],
  );

  const m = useMutation({
    mutationFn: (payload: CreateCommandeInput) => api.commandes.create(payload),
    onSuccess: (res, variables) => {
      toast.success(
        `Demande créée — ${res.expeditions.length} expédition${res.expeditions.length > 1 ? "s" : ""}`,
      );
      qc.invalidateQueries({ queryKey: ["expeditions"] });
      if (client.trim()) {
        const next = [client.trim(), ...clientHistory.filter((c) => c !== client.trim())].slice(
          0,
          MAX_CLIENT_HISTORY,
        );
        setClientHistory(next);
        try {
          localStorage.setItem(CLIENT_HISTORY_KEY, JSON.stringify(next));
        } catch {}
      }
      setCreated({ res, commandes: variables.numCmdNav.split(" / ") });
      setCommandes([]);
      setSaisieCmd("");
      setErreurCmd("");
      setClient("");
      setSelectedMagIds(new Set());
      setPlanif("auto"); // l'urgence et l'attente ne se reportent jamais sur la commande suivante
      setContactNom(""); setContactTel(""); // le contact est propre à cette livraison
      // On garde modeLivraison tel quel — souvent l'utilisateur enchaîne plusieurs commandes du même type
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur inconnue"),
  });

  function toggleMag(id: string) {
    setSelectedMagIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      toast.error("Session expirée");
      return;
    }
    // Un numéro tapé mais pas encore ajouté : on l'ajoute pour ne rien perdre
    let liste = commandes;
    if (saisieCmd.trim()) {
      const r = ajouterCmd(commandes, saisieCmd);
      if (!r.ok) {
        setErreurCmd(r.erreur);
        toast.error(r.erreur);
        return;
      }
      liste = r.liste;
      setCommandes(liste);
      setSaisieCmd("");
    }
    if (liste.length === 0) {
      toast.error("Ajoute au moins un N° de commande NAV.");
      return;
    }
    if (conflits.length > 0) {
      toast.error("Une commande est déjà programmée dans un de ces magasins : retire-la ou change de magasin.");
      return;
    }
    if (selectedMagasins.length === 0) {
      toast.error("Coche au moins un magasin de livraison.");
      return;
    }
    // Le contact est facultatif ; s'il est saisi, le numéro doit être complet
    if (modeLivraison === "interne" && contactTel.trim() && contactTel.replace(/\D/g, "").length < 8) {
      toast.error("Le numéro du contact est incomplet (8 chiffres au moins) : complète-le ou laisse-le vide.");
      return;
    }
    // En mode interne, le client est obligatoire (vérification whitelist)
    if (modeLivraison === "interne" && !clientTrimmed) {
      toast.error("En livraison interne, le nom du client est obligatoire (whitelist).");
      return;
    }
    // Si client non autorisé en interne, confirmation
    if (
      modeLivraison === "interne" &&
      clientVerif &&
      !clientVerif.autorise &&
      !clientVerif.exception
    ) {
      const ok = window.confirm(
        `Attention : « ${clientTrimmed} » n'est pas dans la whitelist livraison interne.\n\n` +
          `Raison : ${clientVerif.raison}\n\n` +
          `Tu peux quand même créer la commande, mais elle sera marquée hors whitelist. Continuer ?`,
      );
      if (!ok) return;
    }

    const payload: CreateCommandeInput = {
      numCmdNav: liste.join(" / "),
      nomClient: client.trim() || undefined,
      site: derivedSite,
      commercialEmail: user.email,
      commercialNom: user.nom,
      modeLivraison,
      urgent: modeLivraison === "interne" && urgent ? true : undefined,
      attenteMotif: modeLivraison === "interne" ? attenteMotif : undefined,
      contactNom: modeLivraison === "interne" ? contactNom.trim() || undefined : undefined,
      contactTel: modeLivraison === "interne" ? contactTel.trim() || undefined : undefined,
      commentaireLivraison: modeLivraison === "interne" ? commentaireLivraison.trim() || undefined : undefined,
      expeditions: selectedMagasins.map((mag) => ({
        zone: mag.label,
        magasinId: mag.id,
        magasinLabel: mag.label,
        magasinEmail: mag.email,
        magasinNom: mag.label,
      })),
    };
    m.mutate(payload);
  }

  // Grouper les magasins par site pour l'affichage

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">Nouvelle demande</h1>
            <p className="text-xs text-slate-500">
              Crée une demande (une ou plusieurs commandes) et coche les magasins de livraison
            </p>
          </div>
        </div>
      </div>

      {/* Form */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <form onSubmit={onSubmit} className="max-w-3xl mx-auto space-y-5">
          {/* Mode de livraison */}
          <div className="card p-4 space-y-3">
            <div className="flex items-baseline justify-between">
              <label className="label !mb-0">Mode de livraison <span className="text-red-500">*</span></label>
              {modeLivraison === "interne" && datePrevue && (
                <span className="text-xs text-brand-700 inline-flex items-center gap-1">
                  <CalendarClock className="h-3.5 w-3.5" />
                  Livraison prévue : <strong>{formatDateLisible(datePrevue)}</strong>
                </span>
              )}
              {modeLivraison === "interne" && attenteMotif && (
                <span className="text-xs text-amber-700 inline-flex items-center gap-1">
                  <Hourglass className="h-3.5 w-3.5" />
                  Non programmée : <strong>en attente</strong>
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <ModeCard
                value="externe"
                selected={modeLivraison === "externe"}
                onSelect={() => { setModeLivraison("externe"); setPlanif("auto"); }}
                icon={<Globe className="h-5 w-5" />}
                title="Externe"
                desc="Transporteur ou véhicule du client"
              />
              <ModeCard
                value="interne"
                selected={modeLivraison === "interne"}
                onSelect={() => setModeLivraison("interne")}
                icon={<Truck className="h-5 w-5" />}
                title="Interne (Flotte DMC)"
                desc="Nos camions, nos chauffeurs"
              />
            </div>
            {modeLivraison === "interne" && (
              <fieldset className="space-y-2">
                <legend className="label">Quand livrer ?</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <ChoixPlanif
                    selected={planif === "auto"}
                    onSelect={() => setPlanif("auto")}
                    icon={<CalendarClock className="h-5 w-5" />}
                    title="Date habituelle"
                    desc="Avant 16 h : lendemain ouvrable. Après 16 h : surlendemain."
                  />
                  <ChoixPlanif
                    selected={planif === "jour_meme"}
                    onSelect={() => setPlanif("jour_meme")}
                    icon={<Siren className="h-5 w-5" />}
                    title="Le jour même (urgent)"
                    desc="Date prévue = aujourd'hui. Le responsable des chauffeurs est alerté sur le Chat."
                    tone="rouge"
                  />
                  {MOTIFS_ATTENTE.map((mo) => (
                    <ChoixPlanif
                      key={mo.value}
                      selected={planif === mo.value}
                      onSelect={() => setPlanif(mo.value)}
                      icon={<Hourglass className="h-5 w-5" />}
                      title={mo.label}
                      desc="Pas de date automatique : la livraison attend d'être programmée."
                      tone="ambre"
                    />
                  ))}
                </div>
                {attenteMotif && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    La livraison restera « en attente de programmation » jusqu'à ce que tu la programmes (depuis la file des expéditions) ou que le responsable des chauffeurs la place sur un jour.
                  </p>
                )}
              </fieldset>
            )}
            {modeLivraison === "interne" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="contactNom" className="label">Contact du client sur place</label>
                  <input id="contactNom" type="text" value={contactNom} onChange={(e) => setContactNom(e.target.value)} placeholder="Nom (facultatif)" autoComplete="off" className="input" />
                </div>
                <div>
                  <label htmlFor="contactTel" className="label">Téléphone du contact</label>
                  <input id="contactTel" type="tel" inputMode="tel" value={contactTel} onChange={(e) => setContactTel(e.target.value)} placeholder="Facultatif · 77 000 00 00" autoComplete="off" className="input" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="commentaireLivraison" className="label">Précision pour la livraison</label>
                  <textarea id="commentaireLivraison" value={commentaireLivraison} onChange={(e) => setCommentaireLivraison(e.target.value)} maxLength={300} rows={2}
                    placeholder="Ex. à livrer en camion 6 m, ou 12 m · accès étroit · livrer avant 15 h" className="input" />
                </div>
                <p className="sm:col-span-2 text-xs text-slate-500">Le contact (facultatif) et la précision sont transmis au responsable des chauffeurs et au chauffeur.</p>
              </div>
            )}
          </div>

          {/* Identité de la commande */}
          <div className="card p-4 space-y-4">
            <div>
              <label htmlFor="numCmdNav" className="label">
                Commandes à livrer (N° NAV) <span className="text-red-500">*</span>
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Hash className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="numCmdNav"
                    type="text"
                    value={saisieCmd}
                    onChange={(e) => {
                      setSaisieCmd(e.target.value.toUpperCase());
                      if (erreurCmd) setErreurCmd("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        ajouterCommande();
                      }
                    }}
                    placeholder="CV-MC2502353"
                    autoComplete="off"
                    className={cn("input pl-9 font-mono uppercase", erreurCmd && "border-red-400")}
                  />
                </div>
                <button
                  type="button"
                  onClick={ajouterCommande}
                  className="btn-outline gap-1.5 shrink-0"
                  disabled={!saisieCmd.trim()}
                >
                  <Plus className="h-4 w-4" />
                  Ajouter
                </button>
              </div>
              {erreurCmd ? (
                <p className="text-xs text-red-600 mt-1">{erreurCmd}</p>
              ) : (
                <p className="text-xs text-slate-500 mt-1">
                  Tel qu'il apparaît dans NAV. Plusieurs commandes pour le même client : ajoute-les une à une (ou colle-les
                  séparées par « / »). À chaque étape, le magasin, le poste de garde et le chauffeur choisiront celles qui sont
                  concernées.
                </p>
              )}

              {commandes.length > 0 && (
                <ul className="mt-2.5 flex flex-wrap gap-2" aria-label="Commandes de la demande">
                  {commandes.map((c) => {
                    const enConflit = clesEnConflit.has(cleCmd(c));
                    return (
                      <li
                        key={c}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border py-1 pl-3 pr-1.5 font-mono text-sm",
                          enConflit ? "border-red-300 bg-red-50 text-red-800" : "border-slate-300 bg-slate-50 text-slate-800",
                        )}
                      >
                        {c}
                        <button
                          type="button"
                          onClick={() => setCommandes((l) => l.filter((x) => x !== c))}
                          className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                          aria-label={`Retirer ${c}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {conflits.length > 0 && (
                <div role="alert" className="mt-3 flex gap-2 items-start rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="space-y-1">
                    <div className="font-semibold">Déjà programmée — impossible de la saisir deux fois</div>
                    <ul className="space-y-0.5">
                      {conflits.map((c) => (
                        <li key={c.expId + c.numCmd}>
                          <span className="font-mono font-semibold">{c.numCmd}</span>{" "}
                          {libelleConflit(c)}
                        </li>
                      ))}
                    </ul>
                    <div className="text-xs text-red-800">Retire cette commande, ou coche un autre magasin.</div>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="client" className="label">
                Nom du client {modeLivraison === "interne" && <span className="text-red-500">*</span>}
              </label>
              <ClientAutocomplete value={client} onChange={setClient} history={clientHistory} />

              {/* Vérification whitelist livraison interne */}
              {modeLivraison === "interne" && clientTrimmed.length >= 2 && (
                <ClientVerifBadge
                  loading={verifying}
                  verif={clientVerif}
                  client={clientTrimmed}
                />
              )}

              <p className="text-xs text-slate-500 mt-1">
                {modeLivraison === "interne"
                  ? "Obligatoire : le client doit être dans la whitelist livraison interne."
                  : "Optionnel mais recommandé — utile au poste de garde pour la vue \"par client\"."}
              </p>
            </div>
          </div>

          {/* Magasins — checkboxes groupés par site */}
          <div className="card p-4 space-y-4">
            <div className="flex items-baseline justify-between">
              <div>
                <div className="label !mb-0">Magasins de livraison <span className="text-red-500">*</span></div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Coche tous les magasins concernés. Une coche = une expédition ; toutes les commandes de la liste y sont rattachées.
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-600">
                {selectedMagIds.size} coché{selectedMagIds.size > 1 ? "s" : ""}
              </span>
            </div>

            {SITES.map((site) => (
              <MagasinGroup
                key={site}
                site={site}
                magasins={MAGASINS.filter((m) => m.site === site)}
                selectedIds={selectedMagIds}
                onToggle={toggleMag}
              />
            ))}
            {MAGASINS.length === 0 && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Aucun magasin n'est configuré pour cette filiale : l'administrateur doit les saisir dans « Filiales ».
              </p>
            )}

            {hasMixedSites && (
              <div className="flex gap-2 items-start p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  Tu as coché des magasins sur les <strong>deux sites</strong>. Une seule commande
                  sera créée (site enregistré : <strong>{derivedSite}</strong>). Vérifie que c'est
                  bien voulu — sinon, sépare en plusieurs commandes.
                </div>
              </div>
            )}
          </div>

          {/* Submit */}
          <div className="sticky bottom-4 sm:bottom-0 flex gap-2 justify-end pt-2 bg-slate-50/95 backdrop-blur-sm rounded-lg">
            <button
              type="submit"
              className="btn-primary gap-2"
              disabled={m.isPending || selectedMagIds.size === 0 || conflits.length > 0 || verifCmdEnCours}
            >
              <ShoppingBag className="h-4 w-4" />
              {m.isPending
                ? "Création…"
                : selectedMagIds.size === 0
                ? "Coche au moins un magasin"
                : `Créer la demande (${commandes.length || (saisieCmd.trim() ? 1 : 0)} commande${commandes.length > 1 ? "s" : ""} · ${selectedMagIds.size} expé${selectedMagIds.size > 1 ? "s" : ""})`}
            </button>
          </div>
        </form>
      </div>

      {created && <DemandeCreeeModal result={created.res} commandes={created.commandes} onClose={() => setCreated(null)} />}
    </div>
  );
}

// ─── Sous-composants ─────────────────────────────────────────────────────────

function ModeCard({
  value,
  selected,
  onSelect,
  icon,
  title,
  desc,
}: {
  value: ModeLivraison;
  selected: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      role="radio"
      aria-checked={selected}
      aria-label={value}
      className={cn(
        "flex items-start gap-3 p-3 rounded-lg border text-left transition-all",
        selected
          ? "border-brand-900 bg-brand-50 ring-2 ring-brand-200"
          : "border-slate-200 bg-white hover:border-slate-300",
      )}
    >
      <div
        className={cn(
          "h-10 w-10 rounded-lg flex items-center justify-center shrink-0",
          selected ? "bg-brand-900 text-white" : "bg-slate-100 text-slate-500",
        )}
      >
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn("text-sm font-semibold", selected ? "text-brand-900" : "text-slate-900")}>
          {title}
        </div>
        <div className="text-xs text-slate-500 mt-0.5">{desc}</div>
      </div>
    </button>
  );
}

function ClientVerifBadge({
  loading,
  verif,
  client,
}: {
  loading: boolean;
  verif?: { autorise: boolean; exception: boolean; raison: string };
  client: string;
}) {
  if (loading) {
    return (
      <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
        <div className="h-3 w-3 rounded-full border-2 border-slate-300 border-t-brand-900 animate-spin" />
        Vérification de « {client} »…
      </div>
    );
  }
  if (!verif) return null;

  if (verif.autorise) {
    return (
      <div className="mt-2 flex items-start gap-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
        <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
        <span>Client autorisé livraison interne.</span>
      </div>
    );
  }
  if (verif.exception) {
    return (
      <div className="mt-2 flex items-start gap-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
        <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
        <span>
          <strong>Autorisé en exception seulement</strong> (dépend du montant et des articles).
          Vérifie avant de valider.
        </span>
      </div>
    );
  }
  return (
    <div className="mt-2 flex items-start gap-2 p-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900">
      <XCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
      <span>
        <strong>Non autorisé</strong> — {verif.raison}. Tu peux quand même créer la commande, on
        te demandera confirmation.
      </span>
    </div>
  );
}

function MagasinGroup({
  site,
  magasins,
  selectedIds,
  onToggle,
}: {
  site: string;
  magasins: Magasin[];
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
}) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <Building2 className="h-4 w-4 text-slate-500" />
        <span className="text-sm font-semibold text-slate-700">Site {site}</span>
      </div>
      <div className="grid sm:grid-cols-3 gap-2">
        {magasins.map((m) => (
          <MagasinCheckbox
            key={m.id}
            magasin={m}
            checked={selectedIds.has(m.id)}
            onToggle={() => onToggle(m.id)}
          />
        ))}
      </div>
    </div>
  );
}

function MagasinCheckbox({
  magasin,
  checked,
  onToggle,
}: {
  magasin: Magasin;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      role="checkbox"
      aria-checked={checked}
      className={cn(
        "flex items-start gap-3 p-3 rounded-lg border text-left transition-all",
        checked
          ? "border-brand-900 bg-brand-50 ring-2 ring-brand-200"
          : "border-slate-200 bg-white hover:border-slate-300",
      )}
    >
      <div
        className={cn(
          "h-5 w-5 rounded-md border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors",
          checked ? "bg-brand-900 border-brand-900" : "bg-white border-slate-300",
        )}
      >
        {checked && <Check className="h-3.5 w-3.5 text-white" />}
      </div>
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            "text-sm font-semibold leading-tight",
            checked ? "text-brand-900" : "text-slate-900",
          )}
        >
          {magasin.label}
        </div>
        <div className="text-xs text-slate-500 mt-0.5">{magasin.zone}</div>
      </div>
    </button>
  );
}

interface ClientSuggestion {
  name: string;
  source: "history" | "db";
  autorise?: boolean;
}

function ClientAutocomplete({
  value,
  onChange,
  history,
}: {
  value: string;
  onChange: (v: string) => void;
  history: string[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Charge la base clients (whitelist livraison interne) — utile en mode interne
  // ET en externe car ce sont quand même les noms de référence officiels.
  const { data: clientsDb = [] } = useQuery({
    queryKey: ["clients-autocomplete"],
    queryFn: () => api.flotteClients.list(true),
    staleTime: 10 * 60 * 1000,
  });

  const suggestions: ClientSuggestion[] = useMemo(() => {
    const v = String(value).trim().toLowerCase();

    // Historique localStorage (clients déjà saisis par cet utilisateur)
    const historyMatches = history
      .filter((h) => !v || String(h).toLowerCase().includes(v))
      .map((h) => ({ name: String(h), source: "history" as const }));

    // Base de données (whitelist livraison interne)
    const dbMatches = clientsDb
      .filter((c) => c.nomClient && (!v || String(c.nomClient).toLowerCase().includes(v)))
      .filter((c) => !history.some((h) => String(h).toLowerCase() === String(c.nomClient).toLowerCase()))
      .slice(0, 12)
      .map((c) => ({
        name: String(c.nomClient),
        source: "db" as const,
        autorise: c.autorise,
      }));

    return [...historyMatches.slice(0, 4), ...dbMatches];
  }, [value, history, clientsDb]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  return (
    <div ref={ref} className="relative">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setOpen(true)}
        placeholder="Tape quelques lettres ou un nouveau client…"
        autoComplete="off"
        className="input"
      />
      {open && suggestions.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg divide-y divide-slate-50">
          {suggestions.map((s, i) => (
            <li key={`${s.source}-${s.name}-${i}`}>
              <button
                type="button"
                onClick={() => {
                  onChange(s.name);
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 flex items-center gap-2"
              >
                {s.source === "history" ? (
                  <History className="h-3 w-3 text-slate-400 shrink-0" />
                ) : (
                  <Database className="h-3 w-3 text-brand-600 shrink-0" />
                )}
                <span className="flex-1 truncate">{s.name}</span>
                {s.source === "db" && s.autorise && (
                  <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    Whitelist
                  </span>
                )}
                {s.source === "history" && (
                  <span className="text-[10px] text-slate-400">Récent</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && suggestions.length === 0 && value.trim().length >= 2 && (
        <div className="absolute z-10 mt-1 w-full rounded-lg border border-slate-200 bg-white p-3 shadow-lg text-xs text-slate-500">
          <p>Aucun client trouvé pour « {value} ».</p>
          <p className="mt-1">C'est OK : tu peux saisir un nouveau client, il sera créé tel quel.</p>
        </div>
      )}
    </div>
  );
}

function libelleConflit(c: { zone: string; client: string; commercial: string; creeLe: string }): string {
  const details = [
    c.client ? `client ${c.client}` : "",
    c.commercial ? `demande de ${c.commercial}` : "",
    c.creeLe ? `du ${formatDateLisible(c.creeLe)}` : "",
  ].filter(Boolean);
  return `est déjà prévue pour ${c.zone}${details.length ? ` (${details.join(", ")})` : ""}`;
}

function DemandeCreeeModal({
  result,
  commandes,
  onClose,
}: {
  result: CreateCommandeResult;
  commandes: string[];
  onClose: () => void;
}) {
  const isInterne = result.expeditions.some((e) => e.modeLivraison === "interne");

  return (
    <Modal
      open
      onClose={onClose}
      title="Demande créée"
      description="Tu la retrouves à tout moment dans la file des commandes."
      size="lg"
      footer={
        <button type="button" onClick={onClose} className="btn-primary">
          OK
        </button>
      }
    >
      <div className="space-y-3">
        {isInterne ? (
          <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 text-sm text-blue-900">
            <strong>Livraison interne (Flotte DMC)</strong> — le responsable flotte prendra le
            relais : assignation chauffeur, planification, suivi conformité date prévue. Tu peux
            suivre l'avancée dans <strong>Flotte interne → Planifiées</strong>.
          </div>
        ) : (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-900">
            Les magasins sont prévenus. Quand le client arrive au poste de garde, le chargement démarre
            après la photo de sa plaque au magasin.
          </div>
        )}
        <div>
          <div className="text-xs text-slate-500 mb-1">
            {commandes.length > 1 ? `${commandes.length} commandes` : "Commande"}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {commandes.map((c) => (
              <span key={c} className="rounded-full border border-slate-300 bg-slate-50 px-2.5 py-0.5 font-mono text-sm">
                {c}
              </span>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          {result.expeditions.map((exp) => (
            <div key={exp.id} className="rounded-lg border border-slate-200 p-3">
              <div className="text-sm font-medium text-slate-900">{exp.magasinLabel || exp.zone}</div>
              {exp.dateLivraisonPrevue && (
                <div className="text-xs text-brand-700 mt-1 inline-flex items-center gap-1">
                  <CalendarClock className="h-3 w-3" />
                  Prévue : <strong>{formatDateLisible(exp.dateLivraisonPrevue)}</strong>
                </div>
              )}
              {exp.attenteLibelle && (
                <div className="text-xs text-amber-700 mt-1 inline-flex items-center gap-1">
                  <Hourglass className="h-3 w-3" />
                  <strong>{exp.attenteLibelle}</strong> : à programmer
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}


function ChoixPlanif({ selected, onSelect, icon, title, desc, tone }: {
  selected: boolean; onSelect: () => void; icon: React.ReactNode; title: string; desc: string; tone?: "rouge" | "ambre";
}) {
  const actif = tone === "rouge" ? "border-red-500 bg-red-50 ring-2 ring-red-200" : tone === "ambre" ? "border-amber-500 bg-amber-50 ring-2 ring-amber-200" : "border-brand-700 bg-brand-50 ring-2 ring-brand-200";
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn("flex items-start gap-3 rounded-lg border-2 px-3 py-2.5 text-left transition-all", selected ? actif : "border-slate-200 bg-white hover:border-slate-300")}
    >
      <span className={cn("mt-0.5 shrink-0", selected ? (tone === "rouge" ? "text-red-600" : tone === "ambre" ? "text-amber-600" : "text-brand-700") : "text-slate-400")}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        <span className="block text-xs text-slate-500">{desc}</span>
      </span>
    </button>
  );
}
