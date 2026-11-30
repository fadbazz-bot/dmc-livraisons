# DMC Livraisons — plateforme de suivi des livraisons (site + Google Apps Script)

Langue du projet : français. Propriétaire : Fadell (DMC Sénégal).

## Structure
- `client/` : site React 18 / TypeScript / Vite / Tailwind (routage par `#`), publié sur GitHub Pages
  (https://fadbazz-bot.github.io/dmc-livraisons/, branche `gh-pages` = site compilé ; le code source est sur la branche `source-recovered`).
- `apps-script/Code.gs` : tout le serveur (Google Apps Script, application web) + classeur Google Sheets
  (id `13CwNAXyFJO8uQG7YzLLVjOWl27iniIWfeSZ75xSCrg0`). `apps-script/appsscript.json` : manifeste (autorisations).
- `scripts/` : `tester.sh`, `sauvegarder.sh` (clasp pull + commit), `envoyer.sh` (test + sauvegarde + clasp push + nouvelle version du déploiement).
- `sauvegardes/` : copie de la version en ligne avant chaque envoi (traces de tout ce qui a été mis en production).

## Mise à jour du serveur (Code.gs)
1. Modifier `apps-script/Code.gs`, puis `npm run test:script`.
2. `npm run envoyer` (ou `bash scripts/envoyer.sh --oui` quand Fadell a demandé l'envoi dans la conversation).
3. Si `.deploiement-id` existe, la nouvelle version de l'application web est créée automatiquement ; sinon la créer à la main.
4. Si le code a de nouvelles autorisations (Maps, Drive…), lancer la fonction de test correspondante dans l'éditeur Apps Script.

## Mise à jour du site
`npm install`, `npm run build`, puis publier `dist/` sur la branche `gh-pages` (avec `404.html` = copie de `index.html` et `.nojekyll`).

## Règles
- Ne jamais mettre de secret dans Git (clé GPS = propriété de script `GPS_KEY`, jamais dans le code).
- Les exigences métier (temps de service, non-conformités, imputations) sont dans la mémoire du projet Claude « DMC - Développements & AppsScript ».
- Le module chauffeur (`MODULE CHAUFFEUR` dans Code.gs, pages `/chauffeur`, `/flotte/carte`, `/flotte/trajets`) : voir `claude/Module_Chauffeur_GPS_Guide_v1.md` du projet.
