#!/bin/bash
# Vérifie la syntaxe de Code.gs (aucun accès à Google).
source "$(dirname "$0")/commun.sh"
exiger node
TMP="$(mktemp -d)"; cp apps-script/Code.gs "$TMP/Code.js"
node --check "$TMP/Code.js" && vert "✓ Syntaxe de Code.gs" || { rouge "✗ Erreur de syntaxe : ne pas envoyer."; rm -rf "$TMP"; exit 1; }
rm -rf "$TMP"
