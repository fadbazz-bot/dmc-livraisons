import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Lock, MessageSquare, Phone, Truck, User, X } from "lucide-react";
import { api, CHAUFFEUR_EXTERNE_ID } from "@/api/appsScript";
import type { ChauffeurFlotte, LivraisonFlotte } from "@/types/domain";
import { FlotteLayout } from "@/components/FlotteLayout";
import { UrgentBadge } from "@/components/UrgentBadge";
import { useToast } from "@/components/Toast";
import { ChampVehicule, plaquesConnues } from "@/components/flotte/attribution";
import { cn } from "@/lib/cn";

/**
 * « Attribuer » : vue simplifiée, pensée pour le téléphone, pour le responsable des chauffeurs.
 * Une carte par livraison interne, un gros bouton pour choisir le chauffeur (avec sa charge du jour),
 * un second pour valider. Même serveur et mêmes règles que le planning.
 */

const iso = (d: Date) => d.toISOString().slice(0, 10);
const ajouter = (dateIso: string, n: number) => iso(new Date(new Date(dateIso + "T00:00:00Z").getTime() + n * 86400000));
const joliJour = (dateIso: string) =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(dateIso + "T00:00:00Z"));

type Jour = "retard" | "today" | "demain" | "plus";

export default function AttribuerPage() {
  const today = iso(new Date());
  const toast = useToast();
  const qc = useQueryClient();
  const [jour, setJour] = useState<Jour | null>(null);
  const [onglet, setOnglet] = useState<"a" | "b">("a");
  const [choix, setChoix] = useState<LivraisonFlotte | null>(null);
  const [enCours, setEnCours] = useState<Record<string, boolean>>({});
  const [overrides, setOverrides] = useState<Record<string, Partial<LivraisonFlotte>>>({});

  const { data: brut = [], isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["flotte-livraisons", "attribuer"],
    queryFn: () => api.flotteLivraisons.list({ enAttente: true }),
  });
  const { data: chauffeurs = [] } = useQuery({
    queryKey: ["flotte-chauffeurs", "actifs"],
    queryFn: () => api.flotteChauffeurs.list(true),
  });

  const liste = useMemo(
    () =>
      brut
        .map((l) => (overrides[l.id] ? { ...l, ...overrides[l.id] } : l))
        .filter((l) => l.etat === "en_attente" && !l.attenteMotif && !l.tSortieSite && !!l.dateLivraisonPrevue),
    [brut, overrides],
  );
  const plaques = useMemo(() => plaquesConnues(chauffeurs, liste), [chauffeurs, liste]);

  const rang = (l: LivraisonFlotte): Jour => {
    const d = l.dateLivraisonPrevue!;
    return d < today ? "retard" : d === today ? "today" : d === ajouter(today, 1) ? "demain" : "plus";
  };
  const parJour = useMemo(() => {
    const r: Record<Jour, LivraisonFlotte[]> = { retard: [], today: [], demain: [], plus: [] };
    liste.forEach((l) => r[rang(l)].push(l));
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liste, today]);
  const aAttribuer = (l: LivraisonFlotte) => !l.chauffeurId || !l.attributionValidee;

  // Journée ouverte d'office : la première qui a encore du travail (retard, puis aujourd'hui, puis demain)
  const jourActif: Jour =
    jour ?? (["retard", "today", "demain", "plus"] as Jour[]).find((j) => parJour[j].some((l) => !l.attributionValidee)) ?? "today";
  const duJour = parJour[jourActif];
  const aFaire = duJour.filter((l) => !l.attributionValidee);
  const faites = duJour.filter((l) => l.attributionValidee);
  const affichees = (onglet === "a" ? aFaire : faites).slice().sort(
    (a, b) => Number(!!b.urgent) - Number(!!a.urgent) || (a.dateLivraisonPrevue || "").localeCompare(b.dateLivraisonPrevue || "") || String(a.t0).localeCompare(String(b.t0)),
  );

  // Charge de chaque chauffeur pour les livraisons du jour affiché
  const charge = (id: string) => duJour.filter((l) => l.chauffeurId === id).length;

  async function agir(l: LivraisonFlotte, patch: Partial<LivraisonFlotte>, appel: () => Promise<unknown>, ok?: string) {
    setOverrides((o) => ({ ...o, [l.id]: { ...o[l.id], ...patch } }));
    setEnCours((e) => ({ ...e, [l.id]: true }));
    try {
      await appel();
      if (ok) toast.success(ok);
    } catch (e) {
      setOverrides((o) => { const n = { ...o }; delete n[l.id]; return n; });
      toast.error(e instanceof Error ? e.message : "Erreur d'attribution");
    } finally {
      setEnCours((x) => ({ ...x, [l.id]: false }));
      qc.invalidateQueries({ queryKey: ["flotte-livraisons"] });
    }
  }

  const attribuer = (l: LivraisonFlotte, c: ChauffeurFlotte | null) => {
    const id = c ? c.id : CHAUFFEUR_EXTERNE_ID;
    return agir(
      l,
      { chauffeurId: c ? c.id : CHAUFFEUR_EXTERNE_ID, chauffeurNom: c ? c.nom : "Livreur externe", chauffeurPlaque: c?.plaque ?? "", attributionValidee: false },
      () => api.flotteLivraisons.assignChauffeur({ expId: l.id, chauffeurId: id }),
      c ? `${c.nom} attribué` : "Livreur externe attribué",
    );
  };
  const changerPlaque = (l: LivraisonFlotte, plaque: string) => {
    const v = plaque.trim().toUpperCase();
    if (!v || v === l.chauffeurPlaque) return Promise.resolve();
    return agir(l, { chauffeurPlaque: v, attributionValidee: false }, () => api.flotteLivraisons.assignChauffeur({ expId: l.id, plaque: v }));
  };
  const valider = (l: LivraisonFlotte, v: boolean) => {
    if (v && (!l.chauffeurId || !l.chauffeurPlaque)) {
      toast.error(!l.chauffeurId ? "Choisis d'abord un chauffeur." : "Indique le véhicule avant de valider.");
      return Promise.resolve();
    }
    return agir(l, { attributionValidee: v }, () => api.flotteLivraisons.assignChauffeur({ expId: l.id, valider: v }), v ? "Attribution validée" : undefined);
  };

  const ONGLETS_JOUR: { id: Jour; label: string }[] = [
    { id: "retard", label: "Retard" },
    { id: "today", label: "Aujourd'hui" },
    { id: "demain", label: "Demain" },
    { id: "plus", label: "Plus tard" },
  ];

  return (
    <FlotteLayout subtitle="Attribuer les chauffeurs">
      <div className="mx-auto w-full max-w-xl px-3 pb-28 pt-3 sm:px-4">
        {/* Jours */}
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Jour de livraison">
          {ONGLETS_JOUR.map((j) => {
            const n = parJour[j.id].filter((l) => !l.attributionValidee).length;
            const actif = j.id === jourActif;
            if (j.id === "retard" && !parJour.retard.length) return null;
            return (
              <button
                key={j.id}
                role="tab"
                aria-selected={actif}
                onClick={() => { setJour(j.id); setOnglet("a"); }}
                className={cn(
                  "shrink-0 rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors",
                  actif ? "border-brand-900 bg-brand-900 text-white" : "border-slate-200 bg-white text-slate-700",
                  !actif && j.id === "retard" && n > 0 && "border-red-300 text-red-700",
                )}
              >
                {j.label}
                {n > 0 && (
                  <span className={cn("ml-1.5 inline-flex min-w-5 justify-center rounded-full px-1.5 text-xs", actif ? "bg-white/20" : "bg-amber-100 text-amber-800")}>{n}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* À faire / Fait */}
        <div className="mt-3 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-semibold">
          {([["a", `À attribuer (${aFaire.length})`], ["b", `Validées (${faites.length})`]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setOnglet(k)} className={cn("rounded-md py-2", onglet === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}>
              {label}
            </button>
          ))}
        </div>

        {isLoading && <p className="py-10 text-center text-sm text-slate-500">Chargement…</p>}
        {error && (
          <div className="card mt-4 p-4 text-center text-sm text-red-700">
            {error instanceof Error ? error.message : "Impossible de charger les livraisons"}
            <button className="btn-outline mt-3 w-full" onClick={() => refetch()}>Réessayer</button>
          </div>
        )}
        {!isLoading && !error && affichees.length === 0 && (
          <div className="card mt-4 p-6 text-center">
            <p className="font-semibold text-slate-800">
              {onglet === "a" ? "Tout est attribué pour ce jour." : "Aucune attribution validée pour ce jour."}
            </p>
            {onglet === "a" && <p className="mt-1 text-sm text-slate-500">Changez de jour en haut pour voir la suite.</p>}
          </div>
        )}

        <ul className="mt-3 space-y-3">
          {affichees.map((l) => (
            <li key={l.id} className={cn("card overflow-hidden", l.urgent && "ring-2 ring-red-500", enCours[l.id] && "opacity-70")}>
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold text-slate-900">{l.nomClient || "Client sans nom"}</p>
                    <p className="text-sm text-slate-500">{[l.numCmdNav, l.zone].filter(Boolean).join(" · ")}</p>
                  </div>
                  {l.urgent && <UrgentBadge />}
                </div>
                <p className="mt-1 text-sm font-medium text-slate-700 first-letter:uppercase">{joliJour(l.dateLivraisonPrevue!)}</p>

                {l.commentaireLivraison && (
                  <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-sm text-amber-900">
                    <MessageSquare className="mt-0.5 h-4 w-4 shrink-0" /> {l.commentaireLivraison}
                  </p>
                )}
                {(l.contactNom || l.contactTel) && (
                  <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700">
                    <span className="inline-flex items-center gap-1"><User className="h-4 w-4 text-slate-400" /> {l.contactNom || "Contact"}</span>
                    {l.contactTel && (
                      <a href={`tel:${String(l.contactTel).replace(/\s+/g, "")}`} className="inline-flex items-center gap-1 font-semibold text-brand-900 underline">
                        <Phone className="h-4 w-4" /> {String(l.contactTel)}
                      </a>
                    )}
                  </p>
                )}

                {/* Chauffeur et véhicule */}
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!!enCours[l.id] || l.attributionValidee}
                    onClick={() => setChoix(l)}
                    className={cn(
                      "flex min-h-12 flex-1 items-center gap-2 rounded-lg border px-3 text-left text-base font-semibold disabled:opacity-60",
                      l.chauffeurId ? "border-slate-200 bg-white text-slate-900" : "border-amber-400 bg-amber-50 text-amber-900",
                    )}
                  >
                    <User className="h-5 w-5 shrink-0 text-slate-400" />
                    <span className="truncate">{l.chauffeurId ? l.chauffeurNom || "Chauffeur" : "Choisir le chauffeur"}</span>
                  </button>
                  {l.chauffeurId && !l.attributionValidee && (
                    <button type="button" onClick={() => valider(l, true)} disabled={!!enCours[l.id]}
                      className="inline-flex min-h-12 items-center gap-1.5 rounded-lg bg-brand-900 px-4 text-base font-semibold text-white active:scale-95 disabled:opacity-50">
                      <Check className="h-5 w-5" /> Valider
                    </button>
                  )}
                  {l.attributionValidee && (
                    <button type="button" onClick={() => valider(l, false)} disabled={!!enCours[l.id]}
                      className="inline-flex min-h-12 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-4 text-base font-semibold text-emerald-700 active:scale-95">
                      <Lock className="h-5 w-5" /> Validée
                    </button>
                  )}
                </div>
                {l.chauffeurId && !l.attributionValidee && (
                  <div className="mt-2">
                    <ChampVehicule
                      value={l.chauffeurPlaque || ""}
                      plaques={plaques}
                      chauffeurs={chauffeurs}
                      saisieLibre={l.chauffeurId === CHAUFFEUR_EXTERNE_ID}
                      onChange={() => undefined}
                      onCommit={(v) => changerPlaque(l, v)}
                      className="py-2.5 text-sm"
                    />
                    {!l.chauffeurPlaque && <p className="mt-1 text-xs text-amber-700"><Truck className="mr-1 inline h-3.5 w-3.5" />Choisis le véhicule pour pouvoir valider.</p>}
                  </div>
                )}
                {l.attributionValidee && l.chauffeurPlaque && (
                  <p className="mt-2 text-sm text-slate-500"><Truck className="mr-1 inline h-4 w-4" />{l.chauffeurPlaque}</p>
                )}
              </div>
            </li>
          ))}
        </ul>

        <button className="btn-ghost mt-4 w-full" onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? "Actualisation…" : "Actualiser"}
        </button>
      </div>

      {/* Feuille de choix du chauffeur */}
      {choix && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40 sm:items-center sm:justify-center" onClick={() => setChoix(null)} role="dialog" aria-modal="true" aria-label="Choisir le chauffeur">
          <div className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-lg font-semibold text-slate-900">Quel chauffeur ?</p>
                <p className="truncate text-sm text-slate-500">{choix.nomClient} · {choix.numCmdNav}</p>
              </div>
              <button className="rounded-full p-2 text-slate-500 hover:bg-slate-100" onClick={() => setChoix(null)} aria-label="Fermer"><X className="h-5 w-5" /></button>
            </div>
            <ul className="space-y-2">
              {chauffeurs.map((c) => {
                const n = charge(c.id);
                const actuel = choix.chauffeurId === c.id;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => { attribuer(choix, c); setChoix(null); }}
                      className={cn("flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-4 text-left active:scale-[0.99]", actuel ? "border-brand-900 bg-brand-50" : "border-slate-200 bg-white")}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-base font-semibold text-slate-900">{c.nom}</span>
                        <span className="block text-sm text-slate-500">{c.plaque || "sans véhicule habituel"}</span>
                      </span>
                      <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-sm font-semibold", n === 0 ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700")}>
                        {n === 0 ? "Libre" : `${n} livraison${n > 1 ? "s" : ""}`}
                      </span>
                    </button>
                  </li>
                );
              })}
              {choix.chauffeurId && (
                <li>
                  <button type="button" onClick={() => { agir(choix, { chauffeurId: "", chauffeurNom: "", chauffeurPlaque: "", attributionValidee: false }, () => api.flotteLivraisons.assignChauffeur({ expId: choix.id, chauffeurId: "" })); setChoix(null); }}
                    className="min-h-12 w-full rounded-xl px-4 text-base font-semibold text-red-700">
                    Retirer le chauffeur
                  </button>
                </li>
              )}
            </ul>
          </div>
        </div>
      )}
    </FlotteLayout>
  );
}
