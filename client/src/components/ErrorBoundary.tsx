import { Component, type ErrorInfo, type ReactNode } from "react";

interface State { erreur: Error | null }

/** Évite la page blanche : si un écran plante, on affiche un message clair avec le moyen de continuer. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { erreur: null };
  static getDerivedStateFromError(erreur: Error): State { return { erreur }; }
  componentDidCatch(erreur: Error, info: ErrorInfo) { console.error("Écran en erreur :", erreur, info.componentStack); }
  componentDidUpdate(_: unknown, prev: State) {
    // Un changement d'écran (adresse) relance l'affichage
    if (this.state.erreur && prev.erreur === this.state.erreur) return;
  }
  render() {
    if (!this.state.erreur) return this.props.children;
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <h1 className="text-lg font-semibold text-slate-900">Cet écran n'a pas pu s'afficher</h1>
        <p className="mt-2 text-sm text-slate-600">Une donnée inattendue a empêché l'affichage. Vos informations ne sont pas perdues.</p>
        <p className="mt-2 break-words text-xs text-slate-400">{this.state.erreur.message}</p>
        <div className="mt-4 flex justify-center gap-2">
          <button className="btn-primary" onClick={() => window.location.reload()}>Recharger</button>
          <button className="btn-outline" onClick={() => { window.location.hash = "#/"; this.setState({ erreur: null }); }}>Accueil</button>
        </div>
      </div>
    );
  }
}
