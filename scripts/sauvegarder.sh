#!/bin/bash
# Copie locale de ce qui est EN LIGNE chez Google (clasp pull) dans sauvegardes/, puis commit Git.
# À lancer avant chaque envoi : l'envoi écrase la version en ligne.
source "$(dirname "$0")/commun.sh"
exiger node; exiger git
verifier_clasp_
STAMP="$(date +%Y-%m-%d_%H%M)"
DEST="sauvegardes/$STAMP"
mkdir -p "$DEST"
printf '{"scriptId":"%s","rootDir":"."}\n' "$(scriptid_)" > "$DEST/.clasp.json"
( cd "$DEST" && clasp_ pull ) || { rouge "Échec de clasp pull (connecté ? clasp login)."; exit 1; }
rm -f "$DEST/.clasp.json"
vert "Sauvegarde de la version en ligne enregistrée dans $DEST"
ID_GIT=""; [ -n "$(git config user.email)" ] || ID_GIT="-c user.name=Claude -c user.email=noreply@anthropic.com"
git add sauvegardes >/dev/null 2>&1 && git $ID_GIT commit -m "Sauvegarde de la version en ligne ($STAMP)" >/dev/null 2>&1 && vert "Commit Git créé." || echo "(rien de nouveau à enregistrer dans Git)"
