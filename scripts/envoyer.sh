#!/bin/bash
# Envoie apps-script/ vers le script Google (clasp push), APRÈS test et sauvegarde de la version en ligne,
# puis, si .deploiement-id existe, met à jour le déploiement de l'application web (nouvelle version).
# Usage : bash scripts/envoyer.sh [--oui]   (--oui = sans question)
source "$(dirname "$0")/commun.sh"
verifier_clasp_
gras "Envoi vers le script : $(scriptid_)"
echo "Étape 1 : test"; bash scripts/tester.sh || exit 1
echo; echo "Étape 2 : sauvegarde de la version actuellement en ligne"; bash scripts/sauvegarder.sh || exit 1
echo
if [ "$1" != "--oui" ]; then
  read -r -p "Envoyer maintenant vers Google ? (oui/non) " R
  [ "$R" = "oui" ] || { echo "Annulé."; exit 0; }
fi
clasp_ push --force || { rouge "Échec de clasp push."; exit 1; }
vert "Code envoyé."
if [ -f .deploiement-id ] && [ -n "$(tr -d '[:space:]' < .deploiement-id)" ]; then
  DESC="$(git log -1 --pretty=%s | cut -c1-90)"
  clasp_ deploy -i "$(tr -d '[:space:]' < .deploiement-id)" -d "$DESC" && vert "Application web mise à jour (nouvelle version du déploiement)."
else
  echo "Pas de .deploiement-id : créez la nouvelle version à la main (Déployer > Gérer les déploiements > crayon > Nouvelle version)."
fi
