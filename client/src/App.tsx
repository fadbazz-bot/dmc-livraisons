import { Switch, Route, Router, useLocation } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { useAuth } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import LoginPage from "@/pages/Login";
import FileCommandesPage from "@/pages/FileCommandes";
import PosteGardePage from "@/pages/PosteGarde";
import AgentShowroomPage from "@/pages/AgentShowroom";
import ResponsablePage from "@/pages/Responsable";
import NouvelleDemandePage from "@/pages/NouvelleDemande";
import UtilisateursPage from "@/pages/Utilisateurs";
import CoordinationPage from "@/pages/Coordination";
import NonConformitesMagasinPage from "@/pages/NonConformitesMagasin";
import ConfigurationPage from "@/pages/Configuration";
import DonneesAdminPage from "@/pages/DonneesAdmin";
import DashboardPage from "@/pages/Dashboard";
// Module flotte interne
import AujourdhuiPage from "@/pages/flotte/Aujourdhui";
import PlanifieesPage from "@/pages/flotte/Planifiees";
import EnAttentePage from "@/pages/flotte/EnAttente";
import PlanningPage from "@/pages/flotte/Planning";
import AttribuerPage from "@/pages/flotte/Attribuer";
import EffectueesPage from "@/pages/flotte/Effectuees";
import NonConformitesPage from "@/pages/flotte/NonConformites";
import KpiFlottePage from "@/pages/flotte/KpiFlotte";
import ImportNavPage from "@/pages/flotte/ImportNav";
import ReferentielsFlottePage from "@/pages/flotte/Referentiels";
import ChauffeurPage from "@/pages/Chauffeur";
import ChauffeursKpiPage from "@/pages/flotte/ChauffeursKpi";
import VehiculesPage from "@/pages/flotte/Vehicules";
import ChargementsPage from "@/pages/flotte/Chargements";
import DocumentsPage from "@/pages/flotte/Documents";
import MessagesPage from "@/pages/flotte/Messages";
import RendezVousPage from "@/pages/flotte/RendezVous";
import ReclamationsPage from "@/pages/flotte/Reclamations";
import RdvClientPage from "@/pages/RdvClient";
import PilotagePage from "@/pages/flotte/Pilotage";
import PlanificationPage from "@/pages/flotte/Planification";
import AtelierPage from "@/pages/flotte/Atelier";
import RetoursPage from "@/pages/flotte/Retours";
import SecuritePage from "@/pages/flotte/Securite";
import DepensesPage from "@/pages/flotte/Depenses";
import CarburantPage from "@/pages/flotte/Carburant";
import ExportPage from "@/pages/flotte/Export";
import AccidentsPage from "@/pages/flotte/Accidents";
import RapportJourPage from "@/pages/flotte/RapportJour";
import SuiviClientPage from "@/pages/SuiviClient";
import CarteFlottePage from "@/pages/flotte/Carte";
import TrajetsFlottePage from "@/pages/flotte/Trajets";
import { PlaceholderPage } from "@/pages/PlaceholderPage";
import { routeAccueil, routeAutorisee } from "@/lib/nav";
import { useEffect, useState } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import FilialesPage from "@/pages/Filiales";
import { abonnerConfigFiliale } from "@/lib/filiale";

function Redirect({ to }: { to: string }) {
  const [, navigate] = useLocation();
  useEffect(() => {
    navigate(to, { replace: true });
  }, [navigate, to]);
  return null;
}

/** Adresse directe de la démo (#/demo) : ouvre le profil administrateur de démonstration. */
function DemoEntree() {
  const { entrerDemo } = useAuth();
  useEffect(() => {
    entrerDemo("admin");
  }, [entrerDemo]);
  return null;
}

function AppRouter() {
  const { user } = useAuth();
  // Le chef flotte est redirigé sur /flotte/aujourdhui à l'ouverture
  // (il n'a accès qu'à la section Flotte interne)
  // L'agent showroom est redirigé directement sur son écran dédié
  const [location] = useLocation();
  const defaultRoute = routeAccueil(user?.role ?? "", user ?? undefined);
  // Accès direct par adresse : un rôle ne voit que ses propres écrans
  if (user && !routeAutorisee(user, location)) return <Redirect to={defaultRoute} />;
  return (
    <Switch>
      <Route path="/" component={() => <Redirect to={defaultRoute} />} />
      <Route path="/file" component={FileCommandesPage} />
      <Route path="/nouvelle-demande" component={NouvelleDemandePage} />
      <Route path="/poste-garde" component={PosteGardePage} />
      <Route path="/agent-showroom" component={AgentShowroomPage} />
      <Route path="/responsable" component={ResponsablePage} />
      <Route path="/coordination" component={CoordinationPage} />
      <Route path="/non-conformites" component={NonConformitesMagasinPage} />
      {/* Anciennes adresses (Justificatifs / Contrôle) : regroupées dans Non-conformités */}
      <Route path="/justificatifs" component={() => <Redirect to="/non-conformites" />} />
      <Route path="/controleur" component={() => <Redirect to="/non-conformites" />} />
      <Route path="/dashboard" component={DashboardPage} />
      <Route path="/utilisateurs" component={UtilisateursPage} />
      <Route path="/donnees" component={DonneesAdminPage} />
      <Route path="/configuration" component={ConfigurationPage} />
      <Route path="/filiales" component={FilialesPage} />
      {/* Module flotte interne — 6 sections */}
      <Route path="/flotte" component={() => <Redirect to="/flotte/aujourdhui" />} />
      <Route path="/flotte/aujourdhui"      component={AujourdhuiPage} />
      <Route path="/flotte/en-attente"      component={EnAttentePage} />
      <Route path="/flotte/planifiees"      component={PlanifieesPage} />
      <Route path="/flotte/attribuer"       component={AttribuerPage} />
      <Route path="/flotte/planning"        component={PlanningPage} />
      <Route path="/flotte/effectuees"      component={EffectueesPage} />
      <Route path="/flotte/non-conformites" component={NonConformitesPage} />
      <Route path="/flotte/kpi"             component={KpiFlottePage} />
      <Route path="/flotte/import-nav"      component={ImportNavPage} />
      <Route path="/flotte/referentiels"    component={ReferentielsFlottePage} />
      <Route path="/flotte/carte"           component={CarteFlottePage} />
      <Route path="/flotte/trajets"         component={TrajetsFlottePage} />
      <Route path="/flotte/chauffeurs-kpi"  component={ChauffeursKpiPage} />
      <Route path="/flotte/vehicules"       component={VehiculesPage} />
      <Route path="/flotte/chargements"     component={ChargementsPage} />
      <Route path="/flotte/documents"       component={DocumentsPage} />
      <Route path="/flotte/rendez-vous"     component={RendezVousPage} />
      <Route path="/flotte/reclamations"    component={ReclamationsPage} />
      <Route path="/flotte/messages"        component={MessagesPage} />
      <Route path="/flotte/pilotage"        component={PilotagePage} />
      <Route path="/flotte/planification"   component={PlanificationPage} />
      <Route path="/flotte/atelier"         component={AtelierPage} />
      <Route path="/flotte/retours"         component={RetoursPage} />
      <Route path="/flotte/securite"        component={SecuritePage} />
      <Route path="/flotte/depenses"        component={DepensesPage} />
      <Route path="/flotte/carburant"       component={CarburantPage} />
      <Route path="/flotte/export"          component={ExportPage} />
      <Route path="/flotte/accidents"       component={AccidentsPage} />
      <Route path="/flotte/rapport"         component={RapportJourPage} />
      <Route path="/chauffeur"              component={ChauffeurPage} />
      {/* Compat ancienne URL */}
      <Route path="/referentiels-flotte"    component={() => <Redirect to="/flotte/referentiels" />} />
      <Route>
        <PlaceholderPage title="Page non trouvée" description="L'URL demandée n'existe pas dans l'application." />
      </Route>
    </Switch>
  );
}

function AuthenticatedApp() {
  const { user, configPrete, configErreur, rechargerConfig, logout } = useAuth();
  // Les sites et magasins de la filiale remplacent des listes partagées : on réaffiche tout quand ils changent
  const [version, setVersion] = useState(0);
  useEffect(() => abonnerConfigFiliale(() => setVersion((v) => v + 1)), []);
  if (!user) return <LoginPage />;
  if (!configPrete) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-canvas p-6 text-center">
        {configErreur ? (
          <div className="max-w-sm space-y-3">
            <p className="text-sm text-red-700">{configErreur}</p>
            <div className="flex justify-center gap-2">
              <button className="btn-primary" onClick={rechargerConfig}>Réessayer</button>
              <button className="btn-outline" onClick={logout}>Se déconnecter</button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Chargement de la filiale…</p>
        )}
      </div>
    );
  }
  return (
    <AppShell key={version}>
      <ErrorBoundary key={version}>
        <AppRouter />
      </ErrorBoundary>
    </AppShell>
  );
}

export default function App() {
  return (
    <Router hook={useHashLocation}>
      <Switch>
        {/* Page publique du client final : aucune connexion, accès par lien expirable */}
        <Route path="/suivi/:token" component={SuiviClientPage} />
        <Route path="/rdv/:token" component={RdvClientPage} />
        <Route path="/demo" component={DemoEntree} />
        <Route component={AuthenticatedApp} />
      </Switch>
    </Router>
  );
}
