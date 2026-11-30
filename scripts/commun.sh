#!/bin/bash
# Fonctions communes aux scripts (ne pas lancer directement).
RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RACINE" || exit 1
rouge() { printf '\033[31m%s\033[0m\n' "$*"; }
vert()  { printf '\033[32m%s\033[0m\n' "$*"; }
gras()  { printf '\033[1m%s\033[0m\n' "$*"; }
exiger() { command -v "$1" >/dev/null 2>&1 || { rouge "Outil manquant : $1."; exit 1; }; }
# clasp : version installée globalement, sinon via npx
clasp_() { if command -v clasp >/dev/null 2>&1; then clasp "$@"; else npx --yes @google/clasp "$@"; fi; }
scriptid_() { node -e "try{console.log(require('./.clasp.json').scriptId||'')}catch(e){console.log('')}"; }
verifier_clasp_() {
  [ -f .clasp.json ] || { rouge "Fichier .clasp.json absent : créez-le avec l'ID du script (Apps Script > Paramètres du projet > ID de script)."; exit 1; }
  [ -n "$(scriptid_)" ] || { rouge "Indiquez scriptId dans .clasp.json."; exit 1; }
}
