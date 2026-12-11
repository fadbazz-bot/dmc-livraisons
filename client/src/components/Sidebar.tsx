import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/appsScript";
import { Link, useLocation } from "wouter";
import { ChevronDown, LogOut, Search } from "lucide-react";
import { Logo } from "@/components/Logo";
import { useEtatVues, choisirVue } from "@/lib/vues";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { GROUP_LABELS, ROLE_LABELS, estActif, initiales, navPourUtilisateur, type NavChild, type NavItem } from "@/lib/nav";

export function Sidebar() {
  const { user, logout } = useAuth();
  const [location] = useLocation();
  const vues = useEtatVues();
  if (!user) return null;

  const items = navPourUtilisateur(user);
  const groups = (Object.keys(GROUP_LABELS) as NavItem["group"][])
    .map((g) => ({ key: g, items: items.filter((i) => i.group === g) }))
    .filter((g) => g.items.length > 0);
  // Les intitulés de groupe n'aident que s'il y a plusieurs groupes à distinguer
  const showGroupLabels = groups.length > 1 && items.length > 4;

  return (
    <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-line bg-white">
      {/* Marque */}
      <div className="border-b border-line px-5 pb-3 pt-4">
        <Logo className="w-[168px]" />
        <div className="mt-1 text-[13px] font-semibold text-slate-500">Livraisons · {user.filialeNom || "DMC Sénégal"}</div>
        <SelecteurFiliale />
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Navigation principale">
        {groups.map((g) => (
          <div key={g.key} className="space-y-0.5">
            {showGroupLabels && (
              <div className="px-3 pb-1 text-xs font-medium text-slate-400">{GROUP_LABELS[g.key]}</div>
            )}
            {g.items.map((item) => {
              const active = estActif(item, location);
              const Icon = item.icon;
              const sousVues = active ? vues.vues[item.to] : undefined;
              return (
                <div key={item.to}>
                <Link
                  href={item.to}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-ctl px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-brand-50 text-brand-800"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                  )}
                >
                  {active && (
                    <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-brand-700" aria-hidden />
                  )}
                  <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-brand-700" : "text-slate-400 group-hover:text-slate-600")} />
                  <span className="truncate">{item.label}</span>
                </Link>
                {active && item.children && <SousMenuPages items={item.children} location={location} />}
                {sousVues && sousVues.length > 1 && (
                  <div className="ml-[22px] mt-0.5 mb-1 space-y-0.5 border-l border-line pl-2">
                    {sousVues.map((v) => {
                      const courante = (vues.courante[item.to] ?? sousVues[0].key) === v.key;
                      return (
                        <button
                          key={v.key}
                          type="button"
                          onClick={() => choisirVue(item.to, v.key)}
                          aria-current={courante ? "true" : undefined}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-ctl px-2.5 py-1.5 text-left text-[13px] transition-colors",
                            courante ? "bg-brand-50 font-medium text-brand-800" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                          )}
                        >
                          <span className="truncate">{v.label}</span>
                          {v.n !== undefined && (
                            <span className={cn("num rounded-full px-1.5 text-[11px] font-semibold", v.alerte ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600")}>
                              {v.n}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                </div>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Profil */}
      <div className="border-t border-line p-3">
        <div className="flex items-center gap-3 rounded-ctl px-2 py-2">
          <div className="h-9 w-9 shrink-0 rounded-full bg-brand-100 text-brand-800 text-xs font-semibold flex items-center justify-center">
            {initiales(user.nom || user.email)}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-medium text-slate-900">{user.nom || user.email}</div>
            <div className="truncate text-xs text-slate-500">
              {ROLE_LABELS[user.role] ?? user.role}
              {user.site ? `, ${user.site}` : ""}
            </div>
          </div>
          <button
            onClick={logout}
            className="btn-ghost p-2"
            title="Se déconnecter"
            aria-label="Se déconnecter"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}

/** Sous-menu de pages distinctes (ex. Flotte interne) : rubriques repliables + recherche. */
function SousMenuPages({ items, location }: { items: NavChild[]; location: string }) {
  const rubriques = Array.from(new Set(items.map((i) => i.section)));
  const estPageActive = (c: NavChild) => location === c.to || (c.to === "/flotte/aujourdhui" && location === "/flotte");
  const rubriqueActive = items.find(estPageActive)?.section;
  const [bascule, setBascule] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState("");
  const terme = q.trim().toLowerCase();
  const filtre = terme ? items.filter((i) => i.label.toLowerCase().includes(terme) || i.section.toLowerCase().includes(terme)) : items;

  return (
    <div className="ml-[22px] mt-1 mb-2 space-y-1 border-l border-line pl-2">
      <label className="relative block px-1 pb-1">
        <span className="sr-only">Chercher un écran</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-[60%] text-slate-400" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Chercher un écran…"
          className="w-full rounded-ctl border border-line bg-white py-1.5 pl-8 pr-2 text-[13px] placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
        />
      </label>
      {terme && filtre.length === 0 && <div className="px-2.5 py-1 text-[13px] text-slate-500">Aucun écran trouvé.</div>}
      {rubriques.map((r) => {
        const pages = filtre.filter((i) => i.section === r);
        if (pages.length === 0) return null;
        const ouverte = terme ? true : (bascule[r] ?? r === rubriqueActive);
        return (
          <div key={r} className="space-y-0.5">
            <button
              type="button"
              onClick={() => setBascule((b) => ({ ...b, [r]: !ouverte }))}
              aria-expanded={ouverte}
              className="flex w-full items-center justify-between rounded-ctl px-2.5 py-1.5 text-left text-[13px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              <span>{r}</span>
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                {pages.length}
                <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", ouverte && "rotate-180")} aria-hidden />
              </span>
            </button>
            {ouverte &&
              pages.map((c) => {
                const actif = estPageActive(c);
                const Icon = c.icon;
                return (
                  <Link
                    key={c.to}
                    href={c.to}
                    aria-current={actif ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2 rounded-ctl px-2.5 py-1.5 text-[13px] transition-colors",
                      actif ? "bg-brand-50 font-medium text-brand-800" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                    )}
                  >
                    <Icon className={cn("h-3.5 w-3.5 shrink-0", actif ? "text-brand-700" : "text-slate-400")} />
                    <span className="truncate">{c.label}</span>
                  </Link>
                );
              })}
          </div>
        );
      })}
    </div>
  );
}

/** Administrateur du groupe : passer d'une filiale à l'autre sans se reconnecter. */
function SelecteurFiliale() {
  const { user, changerFiliale, demo } = useAuth();
  const [occupe, setOccupe] = useState(false);
  const actif = !!user?.adminGroupe && !demo;
  const { data = [] } = useQuery({ queryKey: ["filiales-admin"], queryFn: () => api.filiales.admin(), enabled: actif, staleTime: 60_000 });
  const ouvertes = data.filter((f) => f.actif);
  if (!actif || ouvertes.length < 2) return null;
  return (
    <select
      className="input mt-2 py-1.5 text-sm"
      aria-label="Changer de filiale"
      value={user?.filiale ?? "dmc"}
      disabled={occupe}
      onChange={async (e) => {
        setOccupe(true);
        try { await changerFiliale(e.target.value); } finally { setOccupe(false); }
      }}
    >
      {ouvertes.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
    </select>
  );
}
