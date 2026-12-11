import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, Building2, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { api, type FilialeAdmin } from "@/api/appsScript";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/Toast";
import { Modal } from "@/components/Modal";
import { PageHeader } from "@/components/PageHeader";
import { filialeId } from "@/lib/filiale";
import { cn } from "@/lib/cn";

const TYPES_PAR_DEFAUT = [
  { zone: "Parc Acier", court: "Parc" },
  { zone: "Showroom", court: "Showroom" },
  { zone: "Dépôt Quincaillerie", court: "Dépôt" },
  { zone: "SAV", court: "Atelier SAV" },
];

interface LigneMagasin {
  cle: string;
  id: string;
  label: string;
  site: string;
  zone: string;
  email: string;
}

let compteur = 0;
const nouvelleCle = () => `l${++compteur}`;

/** Administration des filiales : les magasins de la filiale en cours, et (administrateur du groupe) toutes les filiales. */
export default function FilialesPage() {
  const { user } = useAuth();
  const groupe = !!user?.adminGroupe;
  return (
    <div>
      <PageHeader
        title="Filiales"
        subtitle={groupe
          ? `Vous êtes dans « ${user?.filialeNom ?? "DMC Sénégal"} ». Ouvrez une filiale, réglez ses magasins, ajoutez-en une nouvelle.`
          : `Sites et magasins de « ${user?.filialeNom ?? "DMC Sénégal"} ».`}
      />
      <div className="mx-auto max-w-5xl space-y-8 p-4 sm:p-6">
        <Magasins />
        {groupe && <ListeFiliales />}
      </div>
    </div>
  );
}

// ── Magasins de la filiale en cours ───────────────────────────────────────────

function Magasins() {
  const { user, rechargerConfig } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [lignes, setLignes] = useState<LigneMagasin[]>([]);
  const [modifie, setModifie] = useState(false);

  const { data: config, isLoading, error } = useQuery({
    queryKey: ["config-filiale", filialeId()],
    queryFn: () => api.filiales.config(user?.email ?? ""),
    staleTime: 0,
  });
  const types = config?.types?.length ? config.types : TYPES_PAR_DEFAUT;

  useEffect(() => {
    if (!config) return;
    setLignes(config.magasins.map((m) => ({ cle: nouvelleCle(), id: m.id, label: m.label, site: m.site, zone: m.zone, email: m.email })));
    setModifie(false);
  }, [config]);

  const enregistrer = useMutation({
    mutationFn: () =>
      api.filiales.definirMagasins(lignes.map((l) => ({ id: l.id || undefined, label: l.label.trim() || undefined, site: l.site.trim(), zone: l.zone, email: l.email.trim() || undefined }))),
    onSuccess: () => {
      toast.success("Magasins enregistrés");
      qc.invalidateQueries({ queryKey: ["config-filiale"] });
      rechargerConfig();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });

  const maj = (cle: string, patch: Partial<LigneMagasin>) => {
    setLignes((l) => l.map((x) => (x.cle === cle ? { ...x, ...patch } : x)));
    setModifie(true);
  };
  const sitesConnus = Array.from(new Set(lignes.map((l) => l.site.trim()).filter(Boolean)));

  return (
    <section aria-labelledby="mag-titre">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="mag-titre" className="text-base font-semibold text-slate-900">Sites et magasins</h2>
          <p className="text-sm text-slate-500">
            Un magasin = un site + un type. Le nom est proposé automatiquement (ex. « Showroom Abidjan »). L'adresse e-mail du magasin reçoit
            l'avis de chaque nouvelle commande.
          </p>
        </div>
        <button
          type="button"
          className="btn-outline gap-1.5"
          onClick={() => {
            setLignes((l) => [...l, { cle: nouvelleCle(), id: "", label: "", site: sitesConnus[sitesConnus.length - 1] ?? "", zone: types[0].zone, email: "" }]);
            setModifie(true);
          }}
        >
          <Plus className="h-4 w-4" /> Ajouter un magasin
        </button>
      </div>

      {isLoading ? (
        <div className="card p-6 text-center text-sm text-slate-500">Chargement…</div>
      ) : error ? (
        <div className="card border-red-200 bg-red-50 p-4 text-sm text-red-700">{error instanceof Error ? error.message : "Erreur"}</div>
      ) : (
        <div className="card divide-y divide-line">
          {lignes.length === 0 && <p className="p-4 text-sm text-slate-500">Aucun magasin pour l'instant : ajoutez le premier.</p>}
          {lignes.map((l) => (
            <div key={l.cle} className="grid gap-2 p-3 sm:grid-cols-[1fr_1fr_1.2fr_1.4fr_auto] sm:items-end">
              <div>
                <label className="label">Site</label>
                <input className="input" list="sites-connus" value={l.site} onChange={(e) => maj(l.cle, { site: e.target.value })} placeholder="Ex. Abidjan" />
              </div>
              <div>
                <label className="label">Type</label>
                <select className="input" value={l.zone} onChange={(e) => maj(l.cle, { zone: e.target.value })}>
                  {types.map((t) => <option key={t.zone} value={t.zone}>{t.zone}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Nom <span className="font-normal text-slate-400">(facultatif)</span></label>
                <input className="input" value={l.label} onChange={(e) => maj(l.cle, { label: e.target.value })} placeholder={`${types.find((t) => t.zone === l.zone)?.court ?? ""} ${l.site}`.trim()} />
              </div>
              <div>
                <label className="label">E-mail du magasin <span className="font-normal text-slate-400">(facultatif)</span></label>
                <input className="input" type="email" value={l.email} onChange={(e) => maj(l.cle, { email: e.target.value })} placeholder="magasin@exemple.com" />
              </div>
              <button
                type="button"
                className="btn-ghost p-2 text-red-600"
                title="Retirer ce magasin"
                aria-label="Retirer ce magasin"
                onClick={() => { setLignes((x) => x.filter((y) => y.cle !== l.cle)); setModifie(true); }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      <datalist id="sites-connus">{sitesConnus.map((s) => <option key={s} value={s} />)}</datalist>

      <div className="mt-3 flex items-center justify-end gap-3">
        {modifie && <span className="text-sm text-amber-700">Modifications non enregistrées</span>}
        <button type="button" className="btn-primary gap-1.5" disabled={!modifie || lignes.length === 0 || enregistrer.isPending} onClick={() => enregistrer.mutate()}>
          {enregistrer.isPending ? "Enregistrement…" : "Enregistrer les magasins"}
        </button>
      </div>
    </section>
  );
}

// ── Filiales du groupe (administrateur du groupe) ────────────────────────────────

function ListeFiliales() {
  const { user, changerFiliale } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [creation, setCreation] = useState(false);
  const [edition, setEdition] = useState<FilialeAdmin | null>(null);

  const { data = [], isLoading, error } = useQuery({
    queryKey: ["filiales-admin"],
    queryFn: () => api.filiales.admin(),
    staleTime: 0,
  });

  const ouvrir = useMutation({
    mutationFn: (id: string) => changerFiliale(id),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });

  return (
    <section aria-labelledby="fil-titre">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="fil-titre" className="text-base font-semibold text-slate-900">Filiales du groupe</h2>
          <p className="text-sm text-slate-500">
            Chaque filiale a son propre classeur Google, ses comptes et ses magasins. Même application, même adresse.
          </p>
        </div>
        <button type="button" className="btn-primary gap-1.5" onClick={() => setCreation(true)}>
          <Plus className="h-4 w-4" /> Nouvelle filiale
        </button>
      </div>

      {isLoading ? (
        <div className="card p-6 text-center text-sm text-slate-500">Chargement…</div>
      ) : error ? (
        <div className="card border-red-200 bg-red-50 p-4 text-sm text-red-700">{error instanceof Error ? error.message : "Erreur"}</div>
      ) : (
        <ul className="card divide-y divide-line">
          {data.map((f) => {
            const courante = f.id === (user?.filiale ?? "dmc");
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-3 p-3">
                <Building2 className="h-5 w-5 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{f.nom}</span>
                    {f.principale && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Principale</span>}
                    {courante && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-800">Vous êtes ici</span>}
                    {!f.actif && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Désactivée</span>}
                  </div>
                  <div className={cn("text-xs", f.webhookDefini ? "text-slate-500" : "text-amber-700")}>
                    {f.webhookDefini ? "Messages Google Chat : activés" : "Messages Google Chat : lien à renseigner"}
                    {f.emailAdmin ? ` · Alertes : ${f.emailAdmin}` : ""}
                  </div>
                </div>
                {f.ssUrl && (
                  <a className="btn-ghost p-2" href={f.ssUrl} target="_blank" rel="noreferrer" title="Ouvrir le classeur Google" aria-label="Ouvrir le classeur Google">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
                <button type="button" className="btn-ghost p-2" title="Modifier" aria-label="Modifier" onClick={() => setEdition(f)}>
                  <Pencil className="h-4 w-4" />
                </button>
                {!courante && f.actif && (
                  <button type="button" className="btn-outline gap-1.5" disabled={ouvrir.isPending} onClick={() => ouvrir.mutate(f.id)}>
                    <ArrowRightLeft className="h-4 w-4" /> Ouvrir
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {creation && (
        <FormulaireCreation
          onClose={() => setCreation(false)}
          onCree={(id) => {
            qc.invalidateQueries({ queryKey: ["filiales-admin"] });
            setCreation(false);
            ouvrir.mutate(id);
          }}
          emailParDefaut={user?.email ?? ""}
        />
      )}
      {edition && (
        <FormulaireEdition
          filiale={edition}
          onClose={() => setEdition(null)}
          onFait={() => { qc.invalidateQueries({ queryKey: ["filiales-admin"] }); setEdition(null); }}
        />
      )}
    </section>
  );
}

function FormulaireCreation({ onClose, onCree, emailParDefaut }: { onClose: () => void; onCree: (id: string) => void; emailParDefaut: string }) {
  const toast = useToast();
  const [nom, setNom] = useState("");
  const [emailAdmin, setEmailAdmin] = useState(emailParDefaut);
  const m = useMutation({
    mutationFn: () => api.filiales.creer({ nom: nom.trim(), emailAdmin: emailAdmin.trim() || undefined }),
    onSuccess: (r) => { toast.success(`Filiale « ${r.nom} » créée`); onCree(r.id); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });
  const envoyer = (e: FormEvent) => { e.preventDefault(); if (nom.trim()) m.mutate(); };
  return (
    <Modal
      open
      onClose={onClose}
      title="Nouvelle filiale"
      description="Un classeur Google est créé automatiquement dans votre Drive. Vous en êtes l'administrateur."
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose}>Annuler</button>
          <button type="submit" form="form-creer-filiale" className="btn-primary gap-1.5" disabled={!nom.trim() || m.isPending}>
            {m.isPending ? "Création…" : "Créer la filiale"}
          </button>
        </>
      }
    >
      <form id="form-creer-filiale" onSubmit={envoyer} className="space-y-3">
        <div>
          <label htmlFor="fil-nom" className="label">Nom de la filiale</label>
          <input id="fil-nom" className="input" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Ex. DMC Côte d'Ivoire" autoFocus />
        </div>
        <div>
          <label htmlFor="fil-mail" className="label">Adresse qui reçoit les alertes et rapports</label>
          <input id="fil-mail" type="email" className="input" value={emailAdmin} onChange={(e) => setEmailAdmin(e.target.value)} />
        </div>
      </form>
    </Modal>
  );
}

function FormulaireEdition({ filiale, onClose, onFait }: { filiale: FilialeAdmin; onClose: () => void; onFait: () => void }) {
  const toast = useToast();
  const [nom, setNom] = useState(filiale.nom);
  const [emailAdmin, setEmailAdmin] = useState(filiale.emailAdmin);
  const [webhook, setWebhook] = useState("");
  const [actif, setActif] = useState(filiale.actif);
  const m = useMutation({
    mutationFn: () => api.filiales.modifier({
      id: filiale.id,
      nom: nom.trim(),
      emailAdmin: emailAdmin.trim(),
      ...(webhook.trim() ? { webhook: webhook.trim() } : {}),
      actif,
    }),
    onSuccess: () => { toast.success("Filiale mise à jour"); onFait(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Modifier « ${filiale.nom} »`}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose}>Annuler</button>
          <button type="submit" form="form-modif-filiale" className="btn-primary gap-1.5" disabled={!nom.trim() || m.isPending}>
            {m.isPending ? "Enregistrement…" : "Enregistrer"}
          </button>
        </>
      }
    >
      <form id="form-modif-filiale" onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="space-y-3">
        <div>
          <label htmlFor="mod-nom" className="label">Nom</label>
          <input id="mod-nom" className="input" value={nom} onChange={(e) => setNom(e.target.value)} />
        </div>
        <div>
          <label htmlFor="mod-mail" className="label">Adresse qui reçoit les alertes et rapports</label>
          <input id="mod-mail" type="email" className="input" value={emailAdmin} onChange={(e) => setEmailAdmin(e.target.value)} />
        </div>
        <div>
          <label htmlFor="mod-chat" className="label">Lien de l'espace Google Chat de la filiale</label>
          <input id="mod-chat" className="input" value={webhook} onChange={(e) => setWebhook(e.target.value)}
            placeholder={filiale.webhookDefini ? "Déjà renseigné : laissez vide pour le garder" : "https://chat.googleapis.com/…"} />
          <p className="mt-1 text-xs text-slate-500">Sans ce lien, la filiale ne reçoit pas de messages dans Google Chat (le reste fonctionne).</p>
        </div>
        {!filiale.principale && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={actif} onChange={(e) => setActif(e.target.checked)} />
            Filiale active (visible à la connexion)
          </label>
        )}
      </form>
    </Modal>
  );
}
