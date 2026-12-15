import {
  LayoutList,
  PackagePlus,
  ShieldCheck,
  DoorOpen,
  Wrench,
  ClipboardCheck,
  BarChart3,
  Truck,
  Users,
  Settings,
  Database,
  LifeBuoy,
  CalendarCheck,
  ListTodo,
  Columns3,
  UserCheck,
  CalendarDays,
  CheckCircle2,
  AlertTriangle,
  FileUp,
  Award,
  Fuel,
  MapPin,
  Route as RouteIcon,
  Smartphone,
  Scale,
  Siren,
  FileText,
  FileCheck2,
  FileSpreadsheet,
  Megaphone,
  MessageSquare,
  Gauge,
  Wallet,
  Sparkles,
  Undo2,
  Building2,
} from "lucide-react";
import type { ComponentType } from "react";
import type { Role } from "@/types/domain";

export interface NavItem {
  to: string;
  label: string;
  /** Libellé court pour la barre mobile */
  short: string;
  icon: ComponentType<{ className?: string }>;
  group: "commandes" | "terrain" | "pilotage" | "admin";
  roles?: Role[];
  /** Visible seulement si user.superviseurFlotte (ou admin) */
  flagSuperviseur?: boolean;
  /** Préfixe d'URL pour considérer l'entrée active (sous-pages) */
  prefix?: string;
  /** Sous-menu (pages distinctes) affiché sous l'entrée dans la barre de gauche */
  children?: NavChild[];
}

export interface NavChild {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** Rubrique dans laquelle ranger l'entrée */
  section: string;
}

/** Vues de la flotte du niveau « simple » tant que le serveur n'a pas répondu (même valeur par défaut que le serveur). */
export const VUES_FLOTTE_SIMPLE_DEFAUT = ["/flotte/planning", "/flotte/planifiees"];

type CompteNav = { role: string; superviseurFlotte?: boolean; niveauFlotte?: string; vuesFlotte?: string[] | null };

/**
 * Responsable des chauffeurs en visibilité simple : liste des vues de la flotte qu'il peut ouvrir.
 * null = pas de restriction (autres rôles, ou responsable des chauffeurs en visibilité complète).
 */
export function vuesFlotteAutorisees(user: CompteNav): string[] | null {
  if (user.role !== "chef_flotte" || user.niveauFlotte !== "simple") return null;
  const l = user.vuesFlotte && user.vuesFlotte.length ? user.vuesFlotte : VUES_FLOTTE_SIMPLE_DEFAUT;
  const fixes = ["/flotte/attribuer", "/flotte/planning"];
  return [...fixes, ...l.filter((v) => !fixes.includes(v))];
}

/** Sous-menu « Flotte interne » visible pour ce compte (restreint en visibilité simple). */
export function sousMenuFlottePour(user: CompteNav): NavChild[] {
  const ok = vuesFlotteAutorisees(user);
  return ok ? FLOTTE_SOUS_MENU.filter((c) => ok.includes(c.to)) : FLOTTE_SOUS_MENU;
}

/** Rôles qui travaillent surtout sur téléphone, sur le terrain : style plus gros et plus doux. */
export function estRoleTerrain(role: string): boolean {
  return role === "chauffeur" || role === "chef_poste" || role === "agent_showroom";
}

/** Flotte interne : 28 écrans rangés en 5 rubriques (menu repliable). */
export const FLOTTE_SOUS_MENU: NavChild[] = [
  { to: "/flotte/aujourdhui",      label: "Aujourd'hui",     icon: CalendarCheck, section: "Livraisons" },
  { to: "/flotte/en-attente",      label: "À faire",         icon: ListTodo,      section: "Livraisons" },
  { to: "/flotte/attribuer",       label: "Attribuer",       icon: UserCheck,     section: "Livraisons" },
  { to: "/flotte/planning",        label: "Planning",        icon: Columns3,      section: "Livraisons" },
  { to: "/flotte/planifiees",      label: "Calendrier",      icon: CalendarDays,  section: "Livraisons" },
  { to: "/flotte/carte",           label: "Carte en direct", icon: MapPin,        section: "Chauffeurs et camions" },
  { to: "/flotte/trajets",         label: "Trajets & preuves", icon: RouteIcon,   section: "Chauffeurs et camions" },
  { to: "/flotte/chauffeurs-kpi",  label: "Notation chauffeurs", icon: Award,     section: "Chauffeurs et camions" },
  { to: "/flotte/vehicules",       label: "Véhicules",       icon: Fuel,          section: "Chauffeurs et camions" },
  { to: "/flotte/chargements",     label: "Chargements",     icon: Scale,         section: "Chauffeurs et camions" },
  { to: "/flotte/accidents",       label: "Accidents",       icon: Siren,         section: "Chauffeurs et camions" },
  { to: "/flotte/documents",       label: "Documents & échéances", icon: FileCheck2, section: "Chauffeurs et camions" },
  { to: "/flotte/carburant",       label: "Carburant suspect", icon: Fuel,        section: "Chauffeurs et camions" },
  { to: "/flotte/rendez-vous",     label: "Rendez-vous clients", icon: CalendarCheck, section: "Clients" },
  { to: "/flotte/reclamations",    label: "Réclamations",    icon: Megaphone,     section: "Clients" },
  { to: "/flotte/messages",        label: "Messages clients", icon: MessageSquare, section: "Clients" },
  { to: "/flotte/planification",   label: "Tournées & charge", icon: Sparkles,     section: "Livraisons" },
  { to: "/flotte/atelier",         label: "Atelier",         icon: Wrench,        section: "Chauffeurs et camions" },
  { to: "/flotte/retours",         label: "Retours & reprises", icon: Undo2,      section: "Clients" },
  { to: "/flotte/pilotage",        label: "Pilotage direction", icon: Gauge,       section: "Suivi et direction" },
  { to: "/flotte/depenses",        label: "Dépenses & coûts", icon: Wallet,        section: "Suivi et direction" },
  { to: "/flotte/export",          label: "Export Excel",    icon: FileSpreadsheet, section: "Suivi et direction" },
  { to: "/flotte/effectuees",      label: "Effectuées",      icon: CheckCircle2,  section: "Livraisons" },
  { to: "/flotte/non-conformites", label: "Retards & LOI 10h", icon: AlertTriangle, section: "Livraisons" },
  { to: "/flotte/rapport",         label: "Rapport du jour", icon: FileText,      section: "Suivi et direction" },
  { to: "/flotte/kpi",             label: "KPI",             icon: BarChart3,     section: "Suivi et direction" },
  { to: "/flotte/import-nav",      label: "Import NAV",      icon: FileUp,        section: "Gestion" },
  { to: "/flotte/referentiels",    label: "Référentiels",    icon: Database,      section: "Gestion" },
  { to: "/flotte/securite",        label: "Sécurité & sauvegardes", icon: ShieldCheck, section: "Gestion" },
];

export const NAV: NavItem[] = [
  { to: "/file",              label: "File des expéditions", short: "File",       icon: LayoutList,     group: "commandes", roles: ["admin", "commercial", "responsable", "coordinateur"] },
  { to: "/nouvelle-demande",  label: "Nouvelle demande",     short: "Nouveau",    icon: PackagePlus,    group: "commandes", roles: ["commercial", "admin"] },
  { to: "/poste-garde",       label: "Poste de garde",       short: "Garde",      icon: ShieldCheck,    group: "terrain",   roles: ["chef_poste", "coordinateur", "admin"] },
  { to: "/agent-showroom",    label: "Agent showroom",       short: "Showroom",   icon: DoorOpen,       group: "terrain",   roles: ["agent_showroom", "coordinateur", "admin"] },
  { to: "/chauffeur",         label: "Mes livraisons",       short: "Livraisons", icon: Smartphone,     group: "terrain",   roles: ["chauffeur"] },
  { to: "/responsable",       label: "Préparation",          short: "Prépa",      icon: Wrench,         group: "terrain",   roles: ["responsable", "coordinateur", "admin"] },
  { to: "/coordination",      label: "Coordination",         short: "Coordo",     icon: LifeBuoy,       group: "terrain",   roles: ["coordinateur", "admin"] },
  { to: "/non-conformites",   label: "Non-conformités",      short: "Qualité",    icon: ClipboardCheck, group: "terrain",   roles: ["responsable", "coordinateur", "admin"] },
  { to: "/dashboard",         label: "Tableau de bord",      short: "KPI",        icon: BarChart3,      group: "pilotage",  roles: ["admin", "commercial", "responsable", "coordinateur"] },
  { to: "/flotte/aujourdhui", label: "Flotte interne",       short: "Flotte",     icon: Truck,          group: "pilotage",  flagSuperviseur: true, prefix: "/flotte", children: FLOTTE_SOUS_MENU },
  { to: "/utilisateurs",      label: "Utilisateurs",         short: "Équipe",     icon: Users,          group: "admin",     roles: ["admin"] },
  { to: "/donnees",           label: "Données",              short: "Données",    icon: Database,       group: "admin",     roles: ["admin"] },
  { to: "/configuration",     label: "Configuration",        short: "Réglages",   icon: Settings,       group: "admin",     roles: ["admin"] },
  { to: "/filiales",          label: "Filiales et magasins", short: "Filiales",   icon: Building2,      group: "admin",     roles: ["admin"] },
];

export const GROUP_LABELS: Record<NavItem["group"], string> = {
  commandes: "Commandes",
  terrain: "Sur le terrain",
  pilotage: "Pilotage",
  admin: "Administration",
};

export const ROLE_LABELS: Record<string, string> = {
  admin: "Administrateur",
  commercial: "Commercial",
  responsable: "Responsable magasin",
  chef_poste: "Poste de garde",
  agent_showroom: "Agent showroom",
  coordinateur: "Coordinateur",
  chef_flotte: "Responsable chauffeurs",
  chauffeur: "Chauffeur",
};

/** Entrées de navigation visibles pour un utilisateur (même règles bureau et mobile). */
export function navPourUtilisateur(user: CompteNav): NavItem[] {
  const role = user.role as Role;
  const ok = vuesFlotteAutorisees(user);
  return NAV.filter((n) => {
    if (role === "chef_flotte") return n.to === "/flotte/aujourdhui";
    if (role === "agent_showroom") return n.to === "/agent-showroom";
    if (role === "chauffeur") return n.to === "/chauffeur";
    if (n.roles && !n.roles.includes(role)) return false;
    if (n.flagSuperviseur && role !== "admin" && !user.superviseurFlotte) return false;
    return true;
  }).map((n) => {
    // Visibilité simple : l'entrée « Flotte interne » ouvre la première vue autorisée (le planning), pas « Aujourd'hui »
    if (ok && n.children) return { ...n, to: ok[0], children: sousMenuFlottePour(user) };
    return n;
  });
}

export function estActif(item: NavItem, location: string): boolean {
  if (location === item.to) return true;
  if (item.to === "/file" && location === "/") return true;
  if (item.prefix && location.startsWith(item.prefix)) return true;
  return false;
}

/** Initiales pour l'avatar. */
export function initiales(nom: string): string {
  const parts = nom.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** Écran d'accueil de chaque rôle (jamais la vue commerciale pour le terrain). */
export function routeAccueil(role: string, user?: CompteNav): string {
  switch (role) {
    case "chef_flotte":    return (user && vuesFlotteAutorisees(user)?.[0]) || "/flotte/aujourdhui";
    case "agent_showroom": return "/agent-showroom";
    case "chauffeur":      return "/chauffeur";
    case "chef_poste":     return "/poste-garde";
    case "responsable":    return "/responsable";
    case "coordinateur":   return "/coordination";
    default:               return "/file";
  }
}

/**
 * Le rôle a-t-il le droit d'ouvrir cette adresse ? Les menus cachent déjà les pages
 * interdites, mais taper l'adresse à la main (ou un vieux favori) les ouvrait quand même.
 */
export function routeAutorisee(user: CompteNav, path: string): boolean {
  const role = user.role as Role;
  if (path === "/" || role === "admin") return true;
  if (role === "chef_flotte") {
    const ok = vuesFlotteAutorisees(user);
    if (ok) return ok.includes(path);
    return path.startsWith("/flotte") || path === "/referentiels-flotte";
  }
  if (role === "agent_showroom") return path === "/agent-showroom";
  if (role === "chauffeur") return path === "/chauffeur";
  if (role === "chef_poste") return path === "/poste-garde";
  const item = NAV.find((n) => path === n.to || (n.prefix && path.startsWith(n.prefix)));
  if (!item) return true; // adresse inconnue : page « introuvable »
  if (item.roles && !item.roles.includes(role)) return false;
  if (item.flagSuperviseur && !user.superviseurFlotte) return false;
  return true;
}
