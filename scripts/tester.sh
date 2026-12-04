#!/bin/bash
# Vérifie la syntaxe de Code.gs (aucun accès à Google).
source "$(dirname "$0")/commun.sh"
exiger node
TMP="$(mktemp -d)"; cp apps-script/Code.gs "$TMP/Code.js"
node --check "$TMP/Code.js" && vert "✓ Syntaxe de Code.gs" || { rouge "✗ Erreur de syntaxe : ne pas envoyer."; rm -rf "$TMP"; exit 1; }
rm -rf "$TMP"
# Scénarios du connecteur IRIS (simulés, sans accès à IRIS ni à Google)
node tests/iris.test.mjs || { rouge "✗ Test IRIS en échec : ne pas envoyer."; exit 1; }
node tests/commandes.test.mjs || { rouge "✗ Test des commandes en échec : ne pas envoyer."; exit 1; }
