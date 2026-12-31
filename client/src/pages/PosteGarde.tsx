import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Truck, LogOut, RefreshCw, Users, ChevronDown, ChevronRight, Camera, AlertTriangle, ScanLine } from "lucide-react";
import { api } from "@/api/appsScript";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/Toast";
import { ScanQr, lireQrBon } from "@/components/ScanQr";
import { cacheSet, persistedCache } from "@/lib/persistentCache";
import type { Expedition } from "@/types/domain";
import { StatutBadge } from "@/components/StatutBadge";
import { JalonTimeline } from "@/components/JalonTimeline";
import { EntreeSiteModal } from "@/components/modals/EntreeSiteModal";
import { SortieSiteModal } from "@/components/modals/SortieSiteModal";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/cn";
import { UrgentBadge } from "@/components/UrgentBadge";
import { useVues } from "@/lib/vues";
import { siteDeZone, siteAutorise, sitesDe } from "@/lib/portee";
import { ConfirmerClientModal } from "@/components/modals/ConfirmerClientModal";
import { BarreOutilsTerrain, pastillesStandard } from "@/components/BarreOutilsTerrain";
import { appliquer, compter, minutesDepuis, FILTRES_VIDES, PHOTOS_MIN, type FiltresTerrain } from "@/lib/listeTerrain";
import { ListeCommandes } from "@/components/ListeCommandes";

type Section = "clients" | "entrer" | "sortir";

export default function PosteGardePage() {
  const { user } = useAuth();
  const toast = useToast();
  const [scan, setScan] = useState(false);
  // Un jeu de filtres par onglet : changer d'onglet ne garde pas la recherche d'un autre usage
  const [fClients, setFClients] = useState<FiltresTerrain>({ ...FILTRES_VIDES });
  const [fEntrer, setFEntrer] = useState<FiltresTerrain>({ ...FILTRES_VIDES });
  const [fSortir, setFSortir] = useState<FiltresTerrain>({ ...FILTRES_VIDES, tri: "ancien" });
  const [entreeExp, setEntreeExp] = useState<Expedition | null>(null);
  const [aConfirmer, setAConfirmer] = useState<Expedition | null>(null);
  const [sortieExp, setSortieExp] = useState<Expedition | null>(null);

  const { data: exps = [], isLoading, refetch, isFetching, error } = useQuery({
    queryKey: ["expeditions", "garde", user?.id],
    queryFn: async () => {
      const res = await api.expeditions.list({ acteurEmail: user?.email });
      cacheSet("expeditions:garde", res);
      return res;
    },
    refetchInterval: 30_000,
    ...persistedCache<Expedition[]>("expeditions:garde"),
  });

  const mySite = user?.site || "";

  // Le poste de garde ne gère que SON site, et jamais le showroom (porte à part).
  // Double filtrage : le serveur le fait déjà, mais le cache local peut contenir d'anciennes données.
  const { aEntrer, aSortir } = useMemo(() => {
    const miens = exps.filter(
      (e) => !String(e.zone || "").toLowerCase().includes("showroom") && siteAutorise(mySite, siteDeZone(e.zone)),
    );
    const aEntrer = miens.filter((e) => e.statut === "en_attente");
    const aSortir = miens.filter(
      (e) => e.statut === "en_chargement" || e.statut === "pret_sortie",
    );
    return { aEntrer, aSortir };
  }, [exps, mySite]);

  const [section, setSection] = useVues<Section>(
    "/poste-garde",
    [
      { key: "clients", label: "Clients", n: aEntrer.length },
      { key: "entrer", label: "Entrées", n: aEntrer.length },
      { key: "sortir", label: "Sorties", n: aSortir.length },
    ],
    "clients",
  );

  const afficherSite = sitesDe(mySite).length !== 1;
  const magasinsGarde = ["parc", "depot", "sav"];
  const clientsFiltres = useMemo(
    () => appliquer(aEntrer, fClients).filter((e) => fClients.extra !== "anciens" || minutesDepuis(e.t0) > 60),
    [aEntrer, fClients],
  );
  const entrerFiltres = useMemo(
    () => appliquer(aEntrer, fEntrer).filter((e) => fEntrer.extra !== "anciens" || minutesDepuis(e.t0) > 60),
    [aEntrer, fEntrer],
  );
  const sortirFiltres = useMemo(
    () =>
      appliquer(aSortir, fSortir, "chargement").filter((e) => {
        const n = e.nbPhotosChargement ?? 0;
        if (fSortir.extra === "photos_manquantes") return n < PHOTOS_MIN;
        if (fSortir.extra === "pret") return n >= PHOTOS_MIN;
        return true;
      }),
    [aSortir, fSortir],
  );

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">Poste de garde</h1>
              <p className="text-xs text-slate-500">
                {user?.nom} {mySite && `— Site ${mySite}`}
              </p>
            </div>
          </div>
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="btn-outline gap-1.5"
            aria-label="Rafraîchir"
          >
            <RefreshCw className={cn("h-4 w-4", isFetching && "animate-spin")} />
            <span className="hidden sm:inline">Rafraîchir</span>
          </button>
        </div>

        {/* Action principale : scanner le bon du chauffeur */}
        <button onClick={() => setScan(true)} className="btn-act btn-lg mb-3 min-h-[72px] gap-3 text-xl" aria-label="Scanner le bon de livraison">
          <ScanLine className="h-7 w-7" />
          Scanner le bon du chauffeur
        </button>

        {/* Tabs */}
        <div className="md:hidden grid grid-cols-3 gap-1 rounded-ctl bg-slate-100 p-1">
          <Tab
            active={section === "clients"}
            onClick={() => setSection("clients")}
            icon={<Users className="h-4 w-4" />}
            label="Clients"
            count={aEntrer.length}
            countColor="bg-brand-900"
          />
          <Tab
            active={section === "entrer"}
            onClick={() => setSection("entrer")}
            icon={<Truck className="h-4 w-4" />}
            label="Entrées"
            count={aEntrer.length}
            countColor="bg-brand-900"
          />
          <Tab
            active={section === "sortir"}
            onClick={() => setSection("sortir")}
            icon={<LogOut className="h-4 w-4" />}
            label="Sorties"
            count={aSortir.length}
            countColor="bg-accent"
          />
        </div>
      </div>

      {/* Contenu */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {isLoading ? (
          <div className="card p-6 text-center text-slate-500 text-sm">Chargement…</div>
        ) : error ? (
          <div className="card p-6 border-red-200 bg-red-50">
            <h3 className="font-semibold text-red-900 mb-1">Erreur de chargement</h3>
            <p className="text-sm text-red-700">
              {error instanceof Error ? error.message : "Erreur inconnue"}
            </p>
          </div>
        ) : section === "clients" ? (
          <div className="space-y-3">
            <BarreOutilsTerrain
              f={fClients}
              onChange={setFClients}
              placeholder="Tape le nom du client…"
              tris={["client", "ancien", "recent", "magasin"]}
              groupes={pastillesStandard({
                f: fClients, onChange: setFClients, comptes: compter(aEntrer), afficherSite, magasins: magasinsGarde,
                extra: { options: [{ value: "", label: "Toutes" }, { value: "anciens", label: "Attendent > 1 h", n: aEntrer.filter((e) => minutesDepuis(e.t0) > 60).length }] },
              })}
              resultats={clientsFiltres.length}
              total={aEntrer.length}
            />
            <ClientsView exps={clientsFiltres} triClient={fClients.tri === "client"} recherche={fClients.q} onPick={(e) => setAConfirmer(e)} />
          </div>
        ) : section === "entrer" ? (
          <div className="space-y-3">
            <BarreOutilsTerrain
              f={fEntrer}
              onChange={setFEntrer}
              placeholder="Client, n° commande, magasin…"
              groupes={pastillesStandard({
                f: fEntrer, onChange: setFEntrer, comptes: compter(aEntrer), afficherSite, magasins: magasinsGarde,
                extra: { options: [{ value: "", label: "Toutes" }, { value: "anciens", label: "Attendent > 1 h", n: aEntrer.filter((e) => minutesDepuis(e.t0) > 60).length }] },
              })}
              resultats={entrerFiltres.length}
              total={aEntrer.length}
            />
            <ExpList
              list={entrerFiltres}
              actionLabel="Entrée site"
              onAction={(e) => setAConfirmer(e)}
              empty={aEntrer.length ? "Aucun camion ne correspond à ces filtres." : "Aucun camion en attente d'entrée."}
            />
          </div>
        ) : (
          <div className="space-y-3">
            <BarreOutilsTerrain
              f={fSortir}
              onChange={setFSortir}
              placeholder="Client, plaque, chauffeur, n° commande…"
              tris={["ancien", "recent", "client", "plaque", "magasin"]}
              groupes={pastillesStandard({
                f: fSortir, onChange: setFSortir, comptes: compter(aSortir), afficherSite, magasins: magasinsGarde,
                extra: {
                  options: [
                    { value: "", label: "Tous" },
                    { value: "pret", label: "Photos OK", n: aSortir.filter((e) => (e.nbPhotosChargement ?? 0) >= PHOTOS_MIN).length },
                    { value: "photos_manquantes", label: "Photos manquantes", n: aSortir.filter((e) => (e.nbPhotosChargement ?? 0) < PHOTOS_MIN).length },
                  ],
                },
              })}
              resultats={sortirFiltres.length}
              total={aSortir.length}
            />
            <ExpList
              list={sortirFiltres}
              actionLabel="Valider sortie"
              onAction={(e) => setSortieExp(e)}
              empty={aSortir.length ? "Aucun camion ne correspond à ces filtres." : "Aucun camion prêt à sortir."}
            />
          </div>
        )}
      </div>

      {/* Modals */}
      {scan && (
        <ScanQr
          titre="Scanner le bon de livraison"
          onClose={() => setScan(false)}
          onResult={(texte) => {
            setScan(false);
            const id = lireQrBon(texte);
            const entree = id ? aEntrer.find((e) => e.id === id) : undefined;
            const sortie = id ? aSortir.find((e) => e.id === id) : undefined;
            if (!id) toast.error("Ce QR code n'est pas un bon de livraison DMC.");
            else if (entree) { toast.success(`Commande trouvée : ${entree.nomClient}`); setAConfirmer(entree); }
            else if (sortie) { toast.success(`Commande trouvée : ${sortie.nomClient}`); setSortieExp(sortie); }
            else toast.error("Commande introuvable sur ce site, ou déjà traitée.");
          }}
        />
      )}
      {aConfirmer && (
        <ConfirmerClientModal
          exp={aConfirmer}
          voisins={aEntrer}
          onClose={() => setAConfirmer(null)}
          onConfirm={() => { setEntreeExp(aConfirmer); setAConfirmer(null); }}
        />
      )}
      {entreeExp && (
        <EntreeSiteModal exp={entreeExp} open onClose={() => setEntreeExp(null)} />
      )}
      {sortieExp && (
        <SortieSiteModal exp={sortieExp} open onClose={() => setSortieExp(null)} />
      )}
    </div>
  );
}

// ─── Tab boutton ─────────────────────────────────────────────────────────────

function Tab({
  active,
  onClick,
  icon,
  label,
  count,
  countColor,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  count: number;
  countColor: string;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "min-h-[48px] py-2.5 px-2 text-sm font-semibold rounded-ctl transition-colors flex items-center justify-center gap-1.5",
        active ? "bg-white text-brand-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
      )}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
      <span className="sm:hidden text-xs">{label}</span>
      {count > 0 && (
        <span className={cn("px-1.5 py-0.5 rounded-full text-white text-[10px] font-bold", countColor)}>
          {count}
        </span>
      )}
    </button>
  );
}

// ─── Vue "Par client" ────────────────────────────────────────────────────────

interface ClientGroup {
  nom: string;
  expeditions: Expedition[];
}

function ClientsView({ exps, onPick, recherche: search, triClient }: { exps: Expedition[]; onPick: (e: Expedition) => void; recherche: string; triClient: boolean }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Grouper par nom de client
  const groups = useMemo<ClientGroup[]>(() => {
    const map = new Map<string, Expedition[]>();
    for (const e of exps) {
      const key = String(e.nomClient || "(sans nom)").trim();
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    // exps arrive déjà trié : on garde l'ordre d'apparition, sauf tri A → Z demandé
    const liste = Array.from(map.entries()).map(([nom, expeditions]) => ({ nom, expeditions }));
    return triClient ? liste.sort((a, b) => a.nom.localeCompare(b.nom, "fr")) : liste;
  }, [exps, triClient]);

  const filtered = groups;

  function toggle(nom: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(nom)) next.delete(nom);
      else next.add(nom);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 text-sm text-blue-900">
        Demande au chauffeur <strong>pour quel client</strong> il vient. Cherche le nom ci-dessous,
        clique sur le client pour voir ses livraisons en attente, et autorise l'entrée pour la bonne.
      </div>

      {filtered.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="text-slate-500">
            {search ? `Aucun client trouvé pour « ${search} ».` : "Aucun client en attente."}
          </p>
          {search && (
            <p className="text-xs text-slate-400 mt-2">
              Si le client n'apparaît pas, c'est qu'aucune commande n'a été préparée pour lui aujourd'hui.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((g) => (
            <ClientCard
              key={g.nom}
              group={g}
              expanded={expanded.has(g.nom)}
              onToggle={() => toggle(g.nom)}
              onPick={onPick}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ClientCard({
  group,
  expanded,
  onToggle,
  onPick,
}: {
  group: ClientGroup;
  expanded: boolean;
  onToggle: () => void;
  onPick: (e: Expedition) => void;
}) {
  return (
    <div className="card animate-in">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-3 p-4 hover:bg-slate-50 rounded-xl"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {expanded ? (
            <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
          )}
          <div className="min-w-0 flex-1 text-left">
            <div className="font-semibold text-slate-900 truncate">{group.nom}</div>
            <div className="text-xs text-slate-500">
              {group.expeditions.length} livraison{group.expeditions.length > 1 ? "s" : ""} en attente
            </div>
          </div>
        </div>
        <div className="text-2xl font-bold text-brand-900">{group.expeditions.length}</div>
      </button>

      {expanded && (
        <div className="border-t border-slate-100 p-3 space-y-2 bg-slate-50/40">
          <p className="text-xs text-slate-500 px-1">
            Choisis la livraison à autoriser. Le n° de commande est volontairement masqué — le
            chauffeur n'a pas à le connaître.
          </p>
          {group.expeditions.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => onPick(e)}
              className="w-full flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 bg-white hover:border-brand-900 hover:shadow-card transition-all text-left"
            >
              <div className="min-w-0 flex-1">
                <div className="font-medium text-slate-900">{e.zone}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Préparée {formatRelative(e.t0)}
                </div>
              </div>
              <span className="btn-primary py-1.5 px-3 text-xs gap-1.5">
                <Truck className="h-3.5 w-3.5" />
                Autoriser
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Vue "Toutes entrées / sorties" ──────────────────────────────────────────

function ExpList({
  list,
  actionLabel,
  onAction,
  empty,
}: {
  list: Expedition[];
  actionLabel: string;
  onAction: (e: Expedition) => void;
  empty: string;
}) {
  if (list.length === 0) {
    return (
      <div className="card p-10 text-center">
        <p className="text-slate-500">{empty}</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {list.map((exp) => (
        <ExpActionCard key={exp.id} exp={exp} action={actionLabel} onAction={() => onAction(exp)} />
      ))}
    </div>
  );
}

function ExpActionCard({
  exp,
  action,
  onAction,
}: {
  exp: Expedition;
  action: string;
  onAction: () => void;
}) {
  const enSortie = exp.statut === "en_chargement" || exp.statut === "pret_sortie";
  const nbPhotos = exp.nbPhotosChargement ?? 0;
  return (
    <div className="card card-hover p-4 animate-in">
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <ListeCommandes valeur={exp.numCmdNav} className="font-mono text-sm font-semibold text-slate-900" />
            <span className="text-slate-300">·</span>
            <span className="font-medium text-slate-800 truncate">
              {exp.nomClient || "Client inconnu"}
            </span>
            {exp.urgent && <UrgentBadge />}
          </div>
          <div className="mt-1 text-xs text-slate-500 flex items-center gap-3 flex-wrap">
            <span>{exp.zone}</span>
            {exp.plaque && <span className="num">{exp.plaque}</span>}
            {exp.chauffeur && <span>{exp.chauffeur}</span>}
            {exp.numeroBL && <span>{exp.numeroBL}</span>}
            <span>{formatRelative(exp.t0)}</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <StatutBadge statut={exp.statut} />
          {enSortie && exp.nbPhotosChargement !== undefined && (
            <span className={nbPhotos >= PHOTOS_MIN ? "badge-success" : "badge-warn"}>
              {nbPhotos >= PHOTOS_MIN ? <Camera className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              {nbPhotos >= PHOTOS_MIN ? `${nbPhotos} photo${nbPhotos > 1 ? "s" : ""} de chargement` : "Photos de chargement manquantes"}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <JalonTimeline exp={exp} compact />
        <button onClick={onAction} className="btn-primary shrink-0">
          {action}
        </button>
      </div>
    </div>
  );
}
