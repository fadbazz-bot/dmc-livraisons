/**
 * DMC Sénégal — Plateforme Gestion Expéditions
 * Backend Google Apps Script — VERSION DE PRODUCTION
 *
 * Source : copié depuis l'éditeur Apps Script en ligne le 11 mai 2026.
 * Déployé à : https://script.google.com/macros/s/AKfycbxJ7zAiWOGniCg1dSDRfwEtO8oJifKIMNSaLfPtsoU4C-XT-hJehAc3g-Jx37pWWSyc/exec
 *
 * Architecture :
 *   - Google Sheets = base de données
 *   - Apps Script   = API REST (doGet / doPost)
 *   - Frontend      = HTML/JS servi par GitHub Pages (en cours de refonte → React/Netlify)
 *
 * Feuilles du Spreadsheet :
 *   1. COMMANDES     — une ligne par commande CV-MC (avec liste EX groupés)
 *   2. EXPEDITIONS   — une ligne par EX (liée à une commande)
 *   3. UTILISATEURS  — comptes et rôles
 *   4. MOTIFS_RETARD — référentiel justificatifs
 *   5. EVENEMENTS    — audit trail complet
 *
 * STATUT BUGS (11/05/2026) : bugs #1 à #5 corrigés (voir BUGS_TROUVES.md + CHANGELOG.md).
 *   ✅ #1 — `e.T3` remplacé par `e.T_SORTIE_SITE` partout
 *   ✅ #2 — `COL_USER` corrigé en `COL_USR` dans precacheAllUserIds
 *   ✅ #3 — Fallback `mention()` propre (nom au lieu d'@email en texte brut)
 *   ✅ #4 — `addExpedition` écrit les 29 colonnes + codeRetrait
 *   ✅ #5 — Filtre `site` dans `getCommandes`
 *   Pour activer vraiment les @mentions Chat, suivre `CHATUSERID_GUIDE.md`.
 */

// ─── CONFIG ────────────────────────────────────────────────────────────────────

const CONFIG = {
  SPREADSHEET_ID: "13CwNAXyFJO8uQG7YzLLVjOWl27iniIWfeSZ75xSCrg0",
  CHAT_WEBHOOK:   "https://chat.googleapis.com/v1/spaces/AAQAXESvaoE/messages?key=AIzaSyDdI0hCZtE6vySjMm-WEfRq3CPzqKqqsHI&token=jl7L1GzEQDx7K-Pv9yXEYQTelyDIwFR4rrehMIaJnqk",
  EMAIL_ADMIN:    "Fadell.bazzouni@dmcsen.com",
  DELAI_MAX_MIN:  30,   // seuil retard en minutes
  GARDE_SORTIE_MAX_MIN: 10, // poste de garde : « contrôle et sortie » (dernière photo → sortie) attendu en moins de N minutes
  // ── Photos de chargement (Google Drive) ──
  // Le responsable magasin photographie le véhicule chargé AVANT le poste de garde.
  // Les photos vont dans Drive : <racine> / aaaa-mm / <N° commande> - <client> - <N° expédition>
  DRIVE_ROOT_NAME:          "DMC Livraisons - Photos chargement", // dossier racine (créé au 1er usage)
  DRIVE_ROOT_FOLDER_ID:     "",   // optionnel : ID d'un dossier existant à utiliser comme racine
  PHOTOS_CHARGEMENT_OBLIGATOIRES: true,
  PHOTOS_CHARGEMENT_MIN:    1,    // minimum de photos avant la sortie du site
  PHOTOS_CHARGEMENT_MAX:    15,
  // ── Arrivée du client au magasin (remplace le code PIN) ──
  // Preuve = photo de la plaque (véhicule) ou "client à pied" (sans véhicule enregistré à l'entrée).
  CODE_RETRAIT_ACTIF:       false, // le code de retrait n'est plus utilisé (preuve = photo de la plaque ou client à pied).
  DELAI_MIN_TRAJET_MIN:     2,    // validation "au magasin" plus rapide que ça après l'entrée = alerte (hors client à pied)
  // ── Non-conformités ──
  NC_DELAI_JUSTIF_H:        24,   // délai laissé au responsable pour expliquer une non-conformité
  NC_ATTENTE_MAX_MIN:       30,   // véhicule entré sur le site mais pas pris en charge au magasin après X min
  NC_CHARGEMENT_MAX_MIN:    60,   // chargement commencé (depuis l'entrée du client) toujours pas sorti après X min
};

// Colonnes feuille COMMANDES
// A=ID | B=NumCmdNav | C=Site | D=CommercialEmail | E=T0 | F=T1 | G=Statut | H=CreatedAt
const COL_CMD = { ID:1, NUM_CMD_NAV:2, SITE:3, COMMERCIAL_EMAIL:4, T0:5, T1:6, STATUT:7, CREATED_AT:8, NOM_CLIENT:9 };

// Colonnes feuille EXPEDITIONS (v2 — nouveau flux, étendu v3)
// A=ID | B=CmdId | C=NumExpedition | D=Zone | E=T0 | F=TEntreeSite | G=TArriveeGuichet
// H=T1 | I=T2 | J=TChargementFini | K=TSortieSite
// L=Statut | M=MotifRetard | N=CommentaireRetard
// O=Plaque | P=Chauffeur | Q=NumeroBL | R=PhotoChargement
// S=ResponsableEmail | T=ChefPosteEmail | U=CreatedAt
// V=ValidationControleur | W=ControleurEmail | X=CommentaireControleur
// Y=TelChauffeur | Z=CodeRetrait | AA=NomActeurCommercial | AB=NomActeurGarde | AC=NomActeurResponsable
// AD=ModeLivraison (interne|externe) | AE=DateLivraisonPrevue (yyyy-MM-dd) | AF=ChauffeurFlotteId | AG=ConfirmeNAV (bool)
const COL_EXP = {
  ID:1, CMD_ID:2, NUM_EXPEDITION:3, ZONE:4,
  T0:5, T_ENTREE_SITE:6, T_ARRIVEE_GUICHET:7,
  T1:8, T2:9, T_CHARGEMENT_FINI:10, T_SORTIE_SITE:11,
  STATUT:12, MOTIF_RETARD:13, COMMENTAIRE_RETARD:14,
  PLAQUE:15, CHAUFFEUR:16, NUMERO_BL:17, PHOTO_CHARGEMENT:18,
  RESPONSABLE_EMAIL:19, CHEF_POSTE_EMAIL:20, CREATED_AT:21,
  VALIDATION_CONTROLEUR:22, CONTROLEUR_EMAIL:23, COMMENTAIRE_CONTROLEUR:24,
  TEL_CHAUFFEUR:25, CODE_RETRAIT:26,
  NOM_ACTEUR_COMMERCIAL:27, NOM_ACTEUR_GARDE:28, NOM_ACTEUR_RESPONSABLE:29,
  // Étendu pour module flotte interne
  MODE_LIVRAISON:30, DATE_LIVRAISON_PREVUE:31, CHAUFFEUR_FLOTTE_ID:32, CONFIRME_NAV:33,
  // Archivage (admin) — timestamp si archivée, vide sinon
  ARCHIVED_AT:34,
  // Livraisons partielles (reliquats) — voir jalonSaisieCode / splitExpeditionReliquat
  NUM_CMD_NAV_LOCAL:35,  // sous-liste des N° commande NAV propres à CETTE expédition
                          // (permet de diverger du numCmdNav global de la Commande
                          // après un chargement partiel). Vide = pas encore scindée,
                          // on retombe sur le numCmdNav de la Commande parente.
  EXP_PARENT_ID:36,       // si cette expédition est un reliquat né d'un chargement
                          // partiel, pointe vers l'expédition d'origine. Vide sinon.
  URGENT:37,              // TRUE = livraison interne jour même en urgence
  ATTENTE_MOTIF:38,       // « transfert » | « procuration » | « feu_vert » : livraison interne non programmée, en attente d'un déblocage
                          // (pas de date prévue automatique ; le responsable des chauffeurs ou le commercial la programme ensuite)
  CONTACT_NOM:39,         // contact sur place donné par le commercial (livraison interne)
  CONTACT_TEL:40,         // téléphone de ce contact
  COMMENTAIRE_LIVRAISON:41, // précision du commercial (ex. « à livrer en camion 12 m »)
};

/** Motifs pour lesquels une livraison interne n'est pas planifiée automatiquement (J+1 / J+2). */
const ATTENTE_MOTIFS = {
  transfert:   "En attente de transfert",
  procuration: "En attente de procurage",
  feu_vert:    "En attente du feu vert du client",
};
function attenteMotifDe_(e) {
  const m = String((e && e.ATTENTE_MOTIF) || "").trim();
  return ATTENTE_MOTIFS[m] ? m : "";
}

// Colonnes UTILISATEURS
// A=ID | B=Email | C=Nom | D=Role | E=Site | F=Zone | G=Actif | H=PIN | I=ChatUserId | J=SuperviseurFlotte
const COL_USR = { ID:1, EMAIL:2, NOM:3, ROLE:4, SITE:5, ZONE:6, ACTIF:7, PIN:8, CHAT_USER_ID:9, SUPERVISEUR_FLOTTE:10,
  NIVEAU_FLOTTE:11 };   // responsable des chauffeurs : « simple » (planning + attribution) ou « complet » (vide = complet)

// Colonnes MOTIFS_RETARD
const COL_MOT = { ID:1, LIBELLE:2, CATEGORIE:3, ACTIF:4 };

// Colonnes EVENEMENTS
// A=ID | B=ExpId | C=Jalon | D=ActeurEmail | E=ActeurNom | F=Timestamp | G=Commentaire
const COL_EVT = { ID:1, EXP_ID:2, JALON:3, ACTEUR_EMAIL:4, ACTEUR_NOM:5, TIMESTAMP:6, COMMENTAIRE:7 };

// Colonnes MEDIAS (feuille séparée pour stocker les photos en data URL)
// A=ID | B=ExpId | C=Type | D=DataUrl | E=ActeurEmail | F=Timestamp
const COL_MED = { ID:1, EXP_ID:2, TYPE:3, DATA_URL:4, ACTEUR_EMAIL:5, TIMESTAMP:6 };

// Colonnes PHOTOS_CHARGEMENT (photos stockées dans Google Drive, la feuille ne garde que les liens)
// A=ID | B=ExpId | C=Type (chargement|sortie_garde) | D=FileId | E=FileUrl | F=FolderId | G=FolderUrl
// H=Nom | I=ActeurEmail | J=ActeurNom | K=Timestamp | L=Supprime (horodatage si retirée)
const COL_PHC = { ID:1, EXP_ID:2, TYPE:3, FILE_ID:4, FILE_URL:5, FOLDER_ID:6, FOLDER_URL:7,
                  NOM:8, ACTEUR_EMAIL:9, ACTEUR_NOM:10, TIMESTAMP:11, SUPPRIME:12 };

// ─── MODULE FLOTTE INTERNE ─────────────────────────────────────────────────────

// FLOTTE_CHAUFFEURS — référentiel des chauffeurs DMC + leur plaque fixe
// A=ID | B=Nom | C=Plaque | D=Site | E=Telephone | F=Actif
const COL_FLOTTE_CHAUFFEURS = { ID:1, NOM:2, PLAQUE:3, SITE:4, TELEPHONE:5, ACTIF:6, EMAIL:7, CODE_GPS:8 };

// CLIENTS_LIVRAISON_INTERNE — whitelist clients autorisés flotte interne
// A=ID | B=CodeClient | C=NomClientNAV | D=CodeCommercial | E=Autorise | F=AutoriseException
// G=LieuLivraison | H=Contact | I=Telephone | J=Email | K=DemandeDecharg | L=DemandeLivraison | M=Commentaire | N=Actif
const COL_CLIENTS_INTERNE = {
  ID:1, CODE_CLIENT:2, NOM_CLIENT_NAV:3, CODE_COMMERCIAL:4,
  AUTORISE:5, AUTORISE_EXCEPTION:6,
  LIEU_LIVRAISON:7, CONTACT:8, TELEPHONE:9, EMAIL:10,
  DEMANDE_DECHARG:11, DEMANDE_LIVRAISON:12,
  COMMENTAIRE:13, ACTIF:14,
  // Point GPS de livraison (confirmé au premier passage du chauffeur)
  LAT:15, LON:16, RAYON_M:17, POINT_PAR:18, POINT_LE:19,
};

// MOTIFS_RETARD_FLOTTE — motifs spécifiques flotte (distincts des motifs magasin)
// A=ID | B=Libelle | C=Categorie | D=Actif
const COL_MOTIFS_FLOTTE = { ID:1, LIBELLE:2, CATEGORIE:3, ACTIF:4 };

// SUIVI_LIVRAISON_INTERNE — journal quotidien des livraisons flotte
// A=ID | B=ExpId | C=DatePrevue | D=DateReelle | E=Conformite | F=MotifRetard | G=Commentaire
// H=ChauffeurId | I=Plaque | J=Etat | K=RaisonNonLivre | L=ProblemeLivraison | M=ConfirmeNAV | N=DateConfirmeNAV
// O=AttributionValidee | P=PrepareVeille (PREPARER / NON PREPARER) | Q=TypeMouvement (livraison / transfert / retour)
// NB : DateReelle (D) est saisie par le responsable des chauffeurs ; à défaut on retombe sur T_SORTIE_SITE.
const COL_SUIVI_FLOTTE = {
  ID:1, EXP_ID:2, DATE_PREVUE:3, DATE_REELLE:4, CONFORMITE:5,
  MOTIF_RETARD:6, COMMENTAIRE:7,
  CHAUFFEUR_ID:8, PLAQUE:9,
  ETAT:10, RAISON_NON_LIVRE:11, PROBLEME_LIVRAISON:12,
  CONFIRME_NAV:13, DATE_CONFIRME_NAV:14,
  ATTRIBUTION_VALIDEE:15, PREPARE_VEILLE:16, TYPE_MOUVEMENT:17,
};

// HEURE_DEPART_FLOTTE — suivi heure départ par chauffeur (LOI 10H)
// A=ID | B=Date | C=ChauffeurId | D=Plaque | E=Site | F=Mouvement | G=HeureDepart | H=HeureFin
// I=DureeLivraison | J=TauxOccupation | K=LoiDixH | L=MotifRetard | M=Commentaire
const COL_HEURE_DEPART = {
  ID:1, DATE:2, CHAUFFEUR_ID:3, PLAQUE:4, SITE:5, MOUVEMENT:6,
  HEURE_DEPART:7, HEURE_FIN:8, DUREE_LIVRAISON:9, TAUX_OCCUPATION:10,
  LOI_10H:11, MOTIF_RETARD:12, COMMENTAIRE:13,
};

// Motifs flotte issus de l'analyse historique XLSX
const MOTIFS_FLOTTE_DEFAUT = [
  ["MATERIEL SHOWROOM",          "preparation"],
  ["PAS DE LIVRAISON AVANT",     "planning"],
  ["ATT TRANSFERT",              "logistique"],
  ["LOI 10H",                    "depart"],
  ["AJOUT COMMANDE URGENT",      "planning"],
  ["RETARD VALIDATION DOCUMENTS","administratif"],
  ["ATT CLIENT",                 "client"],
  ["RETARD CHAUFFEUR",           "chauffeur"],
  ["PB NAV",                     "systeme"],
  ["VEHICULE INDISPONIBLE",      "transport"],
  ["EMBOUTEILLAGE",              "transport"],
  ["AUTRE",                      "autre"],
];

// ─── ENTRY POINTS ──────────────────────────────────────────────────────────────

function doGet(e) {
  return handleRequest(e);
}

function doPost(e) {
  return handleRequest(e);
}

function handleRequest(e) {
  var ctxEchec = null; // contexte pour journaliser une validation refusée (heure de la tentative)
  try {
    // Lire l'action depuis GET params ou POST body (JSON ou form-encoded)
    var action = e.parameter.action;
    var body = {};

    if (e.postData) {
      var ct = (e.postData.type || "").toLowerCase();
      // text/plain est utilisé par la webapp React/Netlify pour éviter le preflight CORS
      // (Apps Script Web Apps ne gèrent pas les requêtes OPTIONS).
      if (ct.indexOf("application/json") !== -1 || ct.indexOf("text/plain") !== -1) {
        // Body JSON
        body = JSON.parse(e.postData.contents);
        if (!action && body.action) action = body.action;
      } else {
        // Form-encoded (application/x-www-form-urlencoded)
        // Apps Script expose automatiquement les params form-encoded dans e.parameter
        // Mais on parse aussi manuellement pour être sûr
        var raw = e.postData.contents || "";
        raw.split("&").forEach(function(pair) {
          var parts = pair.split("=");
          if (parts.length >= 2) {
            var k = decodeURIComponent(parts[0].replace(/\+/g, " "));
            var v = decodeURIComponent(parts.slice(1).join("=").replace(/\+/g, " "));
            body[k] = v;
          }
        });
        if (!action && body.action) action = body.action;
      }
    }

    // Parser les valeurs JSON dans e.parameter (pour les arrays/objets envoyés en GET)
    const parsedParams = {};
    Object.keys(e.parameter || {}).forEach(function(k) {
      const v = e.parameter[k];
      if (typeof v !== "string") { parsedParams[k] = v; return; }
      // Tenter de parser si ça ressemble à un tableau ou objet JSON
      const trimmed = v.trim();
      if ((trimmed[0] === '[' && trimmed[trimmed.length-1] === ']') ||
          (trimmed[0] === '{' && trimmed[trimmed.length-1] === '}')) {
        try { parsedParams[k] = JSON.parse(trimmed); return; } catch(ignore) {}
      }
      parsedParams[k] = v;
    });
    const params = Object.assign({}, parsedParams, body);
    setFiliale_(params.filiale);   // filiale demandée (sans paramètre : la principale) ; un jeton valide la remplace ensuite
    const routes = {
      // Auth
      "googleLogin":            () => avecJeton_(googleLogin(params)),
      "pinLogin":                () => avecJeton_(pinLogin(params)),
      // Filiales
      "getFilialesPubliques":   () => getFilialesPubliques(),
      "getSitesFiliale":        () => ({ ok: true, sites: sitesFiliale_() }),
      "getConfigFiliale":       () => getConfigFiliale(params),
      "setMagasinsFiliale":     () => setMagasinsFiliale(params),
      "getFilialesAdmin":       () => getFilialesAdmin(params),
      "creerFiliale":           () => creerFiliale(params),
      "modifierFiliale":        () => modifierFiliale(params),
      "basculerFiliale":        () => basculerFiliale(params),
      // Commandes
      "getCommandes":           () => getCommandes(params),
      "createCommande":         () => createCommande(params),
      "verifierCommandes":      () => verifierCommandes(params),
      // Expéditions
      "getExpeditions":         () => { try { ncBalayageThrottle_(); } catch (eNc) { console.error("NC : " + eNc.message); } return getExpeditions(params); },
      "getExpedition":          () => getExpedition(params),
      "addExpedition":          () => addExpedition(params),
      "archiveExpeditions":     () => archiveExpeditions(params),
      "unarchiveExpeditions":   () => unarchiveExpeditions(params),
      "getCodeRetrait":         () => getCodeRetrait(params),
      // Jalons v3 (flux simplifié)
      "jalon_t0":                    () => jalonT0(params),
      "jalon_entree_site":           () => jalonEntreeSite(params),
      "jalon_entree_site_batch":     () => jalonEntreeSiteBatch(params),
      "jalon_entree_showroom":       () => jalonEntreeShowroom(params),
      "jalon_sortie_showroom":       () => jalonSortieShowroom(params),
      "jalon_saisie_code":           () => jalonSaisieCode(params),
      "jalon_sortie_site":           () => jalonSortieSite(params),
      // Jalons v2 (gardés pour rétrocompat sur les commandes en cours)
      "jalon_arrivee_guichet":       () => jalonArriveeGuichet(params),
      "jalon_t1":                    () => jalonT1(params),
      "jalon_t2":                    () => jalonT2(params),
      "jalon_chargement_fini":       () => jalonChargementFini(params),
      // Compat ancien flux
      "jalon_t3":               () => jalonSortieSite(params),
      "feuVert":                () => jalonEntreeSite(params),
      // Retards
      "justifierRetard":        () => justifierRetard(params),
      "getRetardsAJustifier":   () => getRetardsAJustifier(params),
      // Contrôleur validation
      "getRetardsAValider":     () => getRetardsAValider(params),
      "validerJustif":          () => validerJustif(params),
      "contredireJustif":       () => contredireJustif(params),
      // Non-conformités
      "getNonConformites":            () => getNonConformites(params),
      "getFriseExpedition":           () => getFriseExpedition(params),
      "getFrisesLivraisons":          () => getFrisesLivraisons(params),
      "getLivraisonsBloquees":  () => getLivraisonsBloquees(params),
      "regulariserSorties":     () => regulariserSorties(params),
      "justifierNonConformite":       () => justifierNonConformite(params),
      "preciserNonConformite":        () => preciserNonConformite(params),
      "decisionNonConformite":        () => decisionNonConformite(params),
      "terminerActionNonConformite":  () => terminerActionNonConformite(params),
      "creerNonConformite":           () => creerNonConformite(params),
      // Coordination (corrections)
      "annulerEtapeExpedition":       () => annulerEtapeExpedition(params),
      "transfererEntree":             () => transfererEntree(params),
      "corrigerEntree":               () => corrigerEntree(params),
      // Référentiels
      "getUtilisateurs":        () => getUtilisateurs(params),
      "getAllUtilisateurs":     () => getAllUtilisateurs(),
      "addUser":                () => addUser(params),
      "updateUser":             () => updateUser(params),
      "deleteUser":             () => deleteUser(params),
      "hardDeleteUser":         () => hardDeleteUser(params),
      "getMotifsRetard":        () => getMotifsRetard(),
      "addMotifRetard":         () => addMotifRetard(params),
      "deleteMotifRetard":      () => deleteMotifRetard(params),
      "updateMotifRetard":      () => updateMotifRetard(params),
      // KPI
      "getKpi":                 () => getKpi(params),
      // Médias (photos plaque, permis, etc. dans la feuille MEDIAS)
      "getMedias":              () => getMedias(params),
      "addMedia":               () => addMedia(params),
      // Administration — nettoyage des données (admin uniquement, corbeille de sécurité)
      "adminCompterDonnees":    () => adminCompterDonnees(params),
      "adminRecalculerTempsService": () => adminRecalculerTempsService(params),
      "adminListerDonnees":     () => adminListerDonnees(params),
      "adminSupprimerLignes":   () => adminSupprimerLignes(params),
      "nettoyageInternesEtat":  () => nettoyageInternesEtat(params),
      "diagnosticTagsChat":     () => diagnosticTagsChat(params),
      "migrerMedias":           () => migrerMedias(params),
      "diagnosticSante":        () => diagnosticSante(params),
      "testEcritureClasseur":   () => testEcritureClasseur(params),
      "basculerClasseur":       () => basculerClasseur(params),
      "verifierBascule":        () => verifierBascule(params),
      "appliquerBascule":       () => appliquerBascule(params),
      "testerChatFiliale":      () => testerChatFiliale(params),
      "nettoyerLivraisonsInternes": () => nettoyerLivraisonsInternes(params),
      "setPurgeInternesAuto":   () => setPurgeInternesAuto(params),
      "adminListerCorbeille":   () => adminListerCorbeille(params),
      "adminRestaurer":         () => adminRestaurer(params),
      "adminViderCorbeille":    () => adminViderCorbeille(params),
      // Photos de chargement → Google Drive
      "addPhotoChargement":     () => addPhotoChargement(params),
      "getPhotosChargement":    () => getPhotosChargement(params),
      "deletePhotoChargement":  () => deletePhotoChargement(params),
      "terminerPhotosChargement": () => terminerPhotosChargement(params),
      // ── Module flotte interne ─────────────────────────────────────────────
      // Référentiel chauffeurs
      "getChauffeursFlotte":    () => getChauffeursFlotte(params),
      "addChauffeurFlotte":     () => addChauffeurFlotte(params),
      "updateChauffeurFlotte":  () => updateChauffeurFlotte(params),
      "deleteChauffeurFlotte":  () => deleteChauffeurFlotte(params),
      // Whitelist clients livraison interne
      "getClientsInterne":      () => getClientsInterne(params),
      "addClientInterne":       () => addClientInterne(params),
      "updateClientInterne":    () => updateClientInterne(params),
      "deleteClientInterne":    () => deleteClientInterne(params),
      "verifierClientAutorise": () => verifierClientAutorise(params),
      // Motifs de retard spécifiques flotte
      "getMotifsFlotte":        () => getMotifsFlotte(),
      "addMotifFlotte":         () => addMotifFlotte(params),
      "updateMotifFlotte":      () => updateMotifFlotte(params),
      "deleteMotifFlotte":      () => deleteMotifFlotte(params),
      // Utilitaire date prévue (exposé pour tests / frontend)
      "calculerDatePrevue":     () => ({ dateLivraisonPrevue: calculerDateLivraisonPrevue(params.timestamp) }),
      // Livraisons flotte interne (vues responsable chauffeurs / superviseur)
      "getLivraisonsFlotte":    () => getLivraisonsFlotte(params),
      "updateSuiviLivraison":   () => updateSuiviLivraison(params),
      "assignChauffeurLivraison":() => assignChauffeurLivraison(params),
      "replanifierLivraison":    () => replanifierLivraison(params),
      "programmerLivraison":     () => programmerLivraison(params),
      "getMonAccesFlotte":       () => getMonAccesFlotte(params),
      "getVuesFlotteSimple":     () => getVuesFlotteSimple(),
      "setVuesFlotteSimple":     () => setVuesFlotteSimple(params),
      "getKpiFlotte":           () => getKpiFlotte(params),
      // ── Chauffeur : suivi GPS, missions, preuves de livraison ───────────────
      "gps":                    () => gpsRecevoir(params),
      "getMissionsChauffeur":   () => getMissionsChauffeur(params),
      "chauffeurJournee":       () => chauffeurJournee(params),
      "chauffeurJalon":         () => chauffeurJalon(params),
      "getFlotteLive":          () => getFlotteLive(params),
      "getTrajetChauffeur":     () => getTrajetChauffeur(params),
      "getPreuveLivraison":     () => getPreuveLivraison(params),
      "getPreuveFichier":       () => getPreuveFichier(params),
      "confirmerPointClient":   () => confirmerPointClient(params),
      "getConfigGps":           () => getConfigGps(params),
      "getAlertesFlotte":       () => getAlertesFlotte(params),
      "chauffeurControleVehicule": () => chauffeurControleVehicule(params),
      "chauffeurPlein":         () => chauffeurPlein(params),
      "getEtatVehiculeChauffeur": () => getEtatVehiculeChauffeur(params),
      "getVehiculesFlotte":     () => getVehiculesFlotte(params),
      "updateVehiculeFlotte":   () => updateVehiculeFlotte(params),
      "getControlesVehicules":  () => getControlesVehicules(params),
      "getTourneeOptimale":     () => getTourneeOptimale(params),
      "regenererBonLivraison":  () => regenererBonLivraison(params),
      "getLienSuivi":           () => getLienSuivi(params),
      "revoquerLienSuivi":      () => revoquerLienSuivi(params),
      "getSuiviClient":         () => getSuiviClient(params),
      "avisClient":             () => avisClient(params),
      "getKpiChauffeurs":       () => getKpiChauffeurs(params),
      "initialiserModuleChauffeur": () => initialiserModuleChauffeur(params),
      "getEtatModuleChauffeur": () => getEtatModuleChauffeur(params),
      "synchroniserIris":       () => synchroniserIris(params),
      "getEtatIris":            () => getEtatIris(params),
      "chauffeurChargement":    () => chauffeurChargement(params),
      "flotteChargement":       () => flotteChargement(params),
      "getChargements":         () => getChargements(params),
      "supprimerChargement":    () => supprimerChargement(params),
      "chauffeurAccident":      () => chauffeurAccident(params),
      "getAccidents":           () => getAccidents(params),
      "majAccident":            () => majAccident(params),
      "getRapportQuotidien":    () => getRapportQuotidien(params),
      "envoyerRapportQuotidien":() => envoyerRapportQuotidien(params),
      "getParamsRapport":       () => getParamsRapport(params),
      "setParamsRapport":       () => setParamsRapport(params),
      "getAtelier":             () => getAtelier(params),
      "majIntervention":        () => majIntervention(params),
      "cloreIntervention":      () => cloreIntervention(params),
      "getPrevisionCharge":     () => getPrevisionCharge(params),
      "getPlanificationAuto":   () => getPlanificationAuto(params),
      "appliquerPlanification": () => appliquerPlanification(params),
      "getRetours":             () => getRetours(params),
      "creerRetour":            () => creerRetour(params),
      "planifierRetour":        () => planifierRetour(params),
      "majStatutRetour":        () => majStatutRetour(params),
      "chauffeurRetourFait":    () => chauffeurRetourFait(params),
      "getPilotage":            () => getPilotage(params),
      "getDepensesFlotte":      () => getDepensesFlotte(params),
      "majDepenseFlotte":       () => majDepenseFlotte(params),
      "supprimerDepenseFlotte": () => supprimerDepenseFlotte(params),
      "getParamsNotifications": () => getParamsNotifications(params),
      "setParamsNotifications": () => setParamsNotifications(params),
      "getNotificationsClient": () => getNotificationsClient(params),
      "envoyerNotificationClient": () => envoyerNotificationClient(params),
      "envoyerNotificationTest": () => envoyerNotificationTest(params),
      "getRdvClient":           () => getRdvClient(params),
      "choisirRdv":             () => choisirRdv(params),
      "getRendezVous":          () => getRendezVous(params),
      "creerLienRdv":           () => creerLienRdv(params),
      "annulerRdv":             () => annulerRdv(params),
      "reclamationClient":      () => reclamationClient(params),
      "getReclamations":        () => getReclamations(params),
      "majReclamation":         () => majReclamation(params),
      "getDocumentsFlotte":     () => getDocumentsFlotte(params),
      "majDocumentFlotte":      () => majDocumentFlotte(params),
      "supprimerDocumentFlotte":() => supprimerDocumentFlotte(params),
      "getAnomaliesCarburant":  () => getAnomaliesCarburant(params),
      "getExportMensuel":       () => getExportMensuel(params),
      // Import NAV (validation livraison via export comptable)
      "importNavConfirmation":  () => importNavConfirmation(params),
      // Démo flotte interne — préchargement de données réalistes pour présentation
      "seedFlotteDemo":         () => seedFlotteDemo(params),
      "clearFlotteDemo":        () => clearFlotteDemo(),
      // Init
      "initSheets":             () => initSheets(),
      // Test
      "testWebhook":            () => testWebhook(),
      // Sécurité : journal, sauvegardes, alertes téléphone
      "getJournalModifs":       () => getJournalModifs(params),
      "getSauvegardes":         () => getSauvegardes(params),
      "creerSauvegarde":        () => creerSauvegarde(params),
      "getSauvegardeApercu":    () => getSauvegardeApercu(params),
      "restaurerSauvegarde":    () => restaurerSauvegarde(params),
      "getParamsPush":          () => getParamsPush(params),
      "setParamsPush":          () => setParamsPush(params),
      "testerPush":             () => testerPush(params),
    };

    // Anciennes versions de l'application : la décision sur une non-conformité envoyait le texte de l'action
    // corrective dans le champ « action », qui écrasait le nom de l'action demandée. On la reconnaît à ses champs.
    if (!routes[action] && params.id && params.acteurEmail && /^(acceptee|confirmee|contestee)$/.test(String(params.decision || ""))) {
      params.actionCorrective = String(action || "");
      action = "decisionNonConformite";
    }
    // Idem pour le début/fin de journée et les étapes de livraison (anciennes versions : l'étape était dans « action »)
    if (!routes[action] && ["start", "stop"].indexOf(String(action)) !== -1 && !params.sens) {
      params.sens = String(action); action = "chauffeurJournee";
    } else if (!routes[action] && ["recupere", "arrive", "livre", "echec"].indexOf(String(action)) !== -1 && !params.jalon) {
      params.jalon = String(action); action = "chauffeurJalon";
    }
    const authReq = authentifierRequete_(action, params);
    ctxEchec = { action: action, expId: params.expId || (Array.isArray(params.expIds) ? params.expIds[0] : ""), email: params.acteurEmail, nom: params.acteurNom };

    if (!action || !routes[action]) {
      return jsonResponse({ error: "Action inconnue: " + action }, 400);
    }

    ensureSheetsExist();
    const result = routes[action]();
    journaliserModif_(action, params, authReq);
    return jsonResponse(result);

  } catch(err) {
    journaliserEchec_(ctxEchec, err);
    console.error(err.stack || err.message);
    return jsonResponse({ error: err.message }, 500);
  }
}

function jsonResponse(data, status) {
  const output = ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
  return output;
}

// ─── SHEETS HELPERS ────────────────────────────────────────────────────────────

// ═══════════════════════════════════════════════════════════════════════════════════════
//  FILIALES : même application, un classeur Google par filiale
//  - La filiale « dmc » (DMC Sénégal) est la filiale principale : rien ne change pour elle.
//  - Le contexte (filiale en cours) est fixé au début de chaque requête (jeton de session ou paramètre « filiale »).
//  - Tout ce qui est propre à une filiale (classeur, caches, réglages, webhook Chat, magasins) passe par les aides ci-dessous.
//  - Le registre des filiales est dans la propriété de script FILIALES (JSON) : jamais dans Git.
// ═══════════════════════════════════════════════════════════════════════════════════════

const FILIALE_PRINCIPALE = "dmc";
let FILIALE_ID_ = FILIALE_PRINCIPALE;
let FILIALE_REG_ = null;   // registre lu une seule fois par exécution
// Réglages qui sont propres à chaque filiale (les autres, comme les secrets de session, sont communs au groupe)
const PROPS_PAR_FILIALE_ = ["RAPPORT_DEST", "PUSH_TOPIC", "PUSH_TYPES", "PUSH_SERVEUR", "PUSH_CONTENU", "PUSH_ACTIF",
  "NOTIF_WEBHOOK_URL", "NOTIF_TWILIO_TOKEN", "NOTIF_TWILIO_SID", "NOTIF_MODELES", "NOTIF_EXPEDITEUR", "NOTIF_CANAL", "NOTIF_AUTO",
  "FLOTTE_VUES_SIMPLE", "DRIVE_ROOT_ID", "DEPOT_LAT", "DEPOT_LON", "TRACES_SS_ID",
  "GPS_KEY", "CONTACT_TEL_TEXTE", "PURGE_INTERNES_AUTO", "CHAT_ID_ECARTS", "CHAT_DERNIER_ECHEC", "MEDIAS_ARCHIVES", "MEDIAS_MIGR_CURSEUR"];   // chaque filiale a sa propre clé GPS (et peut donc avoir son propre prestataire de suivi)

/** Types de magasin proposés (le nom d'un magasin contient toujours son type et son site). */
const TYPES_MAGASIN = [
  { zone: "Parc Acier", court: "Parc" }, { zone: "Showroom", court: "Showroom" },
  { zone: "Dépôt Quincaillerie", court: "Dépôt" }, { zone: "SAV", court: "Atelier SAV" },
];
const MAGASINS_DMC_DEFAUT = [
  { id: "parc_dakar", label: "Parc Dakar", site: "Dakar", zone: "Parc Acier", email: "livraison.parc.dkr@dmcsen.com" },
  { id: "parc_diam", label: "Parc Diamniadio", site: "Diamniadio", zone: "Parc Acier", email: "livraison.parc.diamniadio@dmcsen.com" },
  { id: "showroom_dakar", label: "Showroom Dakar", site: "Dakar", zone: "Showroom", email: "comptoir.dkr@dmcsen.com" },
  { id: "showroom_diam", label: "Showroom Diamniadio", site: "Diamniadio", zone: "Showroom", email: "comptoir.diam@dmcsen.com" },
  { id: "depot_dakar", label: "Dépôt Dakar", site: "Dakar", zone: "Dépôt Quincaillerie", email: "depot_quincaillerie_mco1@dmcsen.com" },
  { id: "depot_diam", label: "Dépôt Diamniadio", site: "Diamniadio", zone: "Dépôt Quincaillerie", email: "depot.diamniadio@dmcsen.com" },
  { id: "atelier_sav_diam", label: "Atelier SAV Diamniadio", site: "Diamniadio", zone: "SAV", email: "sav@dmcsen.com" },
  { id: "atelier_sav_col", label: "Atelier SAV Colobane", site: "Dakar", zone: "SAV", email: "technicien@dmcsen.com" },
];

function filialesBrutes_() {
  let l = [];
  try { l = JSON.parse(PropertiesService.getScriptProperties().getProperty("FILIALES") || "[]"); } catch (e) { l = []; }
  return Array.isArray(l) ? l : [];
}
function filialesEcrire_(l) {
  PropertiesService.getScriptProperties().setProperty("FILIALES", JSON.stringify(l));
  FILIALE_REG_ = null;
}
/** Registre complet : la filiale principale d'abord (réglages éventuels surchargés), puis les autres. */
function filialesRegistre_() {
  if (FILIALE_REG_) return FILIALE_REG_;
  const brutes = filialesBrutes_();
  const surcharge = brutes.filter(function(f) { return f && f.id === FILIALE_PRINCIPALE; })[0] || {};
  const principale = { id: FILIALE_PRINCIPALE, nom: surcharge.nom || "DMC Sénégal", ssId: PropertiesService.getScriptProperties().getProperty("SS_ID_PRINCIPAL") || CONFIG.SPREADSHEET_ID,
    webhook: surcharge.webhook || CONFIG.CHAT_WEBHOOK, emailAdmin: surcharge.emailAdmin || CONFIG.EMAIL_ADMIN, actif: true, principale: true };
  FILIALE_REG_ = [principale].concat(brutes.filter(function(f) { return f && f.id && f.id !== FILIALE_PRINCIPALE && f.ssId; }));
  return FILIALE_REG_;
}
function filialeParId_(id) {
  const i = String(id || FILIALE_PRINCIPALE).trim().toLowerCase() || FILIALE_PRINCIPALE;
  return filialesRegistre_().filter(function(f) { return f.id === i; })[0] || null;
}
/** Fixe la filiale en cours pour la suite de l'exécution. */
function setFiliale_(id) {
  const f = filialeParId_(id);
  if (!f) throw new Error("Filiale inconnue : " + id);
  if (f.actif === false) throw new Error("Cette filiale est désactivée : contactez l'administrateur du groupe.");
  FILIALE_ID_ = f.id;
  return f;
}
function filialeCourante_() { return filialeParId_(FILIALE_ID_) || filialeParId_(FILIALE_PRINCIPALE); }
function ssId_() { return filialeCourante_().ssId; }
function estPrincipale_() { return FILIALE_ID_ === FILIALE_PRINCIPALE; }
function webhookChat_() { return filialeCourante_().webhook || ""; }
function emailAdmin_() { return filialeCourante_().emailAdmin || ""; }
/** Adresse du site pour les liens envoyés par message ou par e-mail (la filiale est portée par ?f=). */
function frontUrl_() { return CONFIG.FRONTEND_URL + (estPrincipale_() ? "" : "?f=" + encodeURIComponent(FILIALE_ID_)); }
function lienSuivi_(token) { return frontUrl_() + "#/suivi/" + token; }
function lienRdv_(token) { return frontUrl_() + "#/rdv/" + token; }

/** Réglages de script : ceux propres à une filiale reçoivent le suffixe « @id » (la principale garde les noms d'origine). */
function propsF_() {
  const raw = PropertiesService.getScriptProperties();
  const suffixe = estPrincipale_() ? "" : "@" + FILIALE_ID_;
  const cle = function(c) { return suffixe && PROPS_PAR_FILIALE_.indexOf(c) !== -1 ? c + suffixe : c; };
  return {
    getProperty: function(c) { return raw.getProperty(cle(c)); },
    setProperty: function(c, v) { return raw.setProperty(cle(c), v); },
    deleteProperty: function(c) { return raw.deleteProperty(cle(c)); },
  };
}
/** Cache de script : clés préfixées par la filiale (sauf la principale) pour ne jamais mélanger deux classeurs. */
function cacheF_() {
  const c = CacheService.getScriptCache();
  const k = function(x) { return estPrincipale_() ? x : FILIALE_ID_ + ":" + x; };
  return {
    get: function(x) { return c.get(k(x)); },
    put: function(x, v, t) { return c.put(k(x), v, t); },
    remove: function(x) { return c.remove(k(x)); },
  };
}
/** Lance une tâche planifiée pour chaque filiale active (une erreur dans l'une n'arrête pas les autres). */
function pourChaqueFiliale_(tache, nom) {
  const avant = FILIALE_ID_;
  filialesRegistre_().filter(function(f) { return f.actif !== false; }).forEach(function(f) {
    try { FILIALE_ID_ = f.id; tache(); }
    catch (e) { console.error((nom || "tâche") + " [" + f.id + "] : " + (e && e.message)); }
  });
  FILIALE_ID_ = avant;
}

// ── Sites et magasins de la filiale ──────────────────────────────────────────────────
const COL_MAG_FIL = { ID: 1, LABEL: 2, SITE: 3, ZONE: 4, EMAIL: 5, ACTIF: 6 };
function magasinsFiliale_() {
  let l = [];
  try {
    const sh = getSheet("FILIALE_MAGASINS");
    if (sh) l = rows_(sh, COL_MAG_FIL).filter(function(r) { return r.ID && r.LABEL && r.ACTIF !== false && String(r.ACTIF).toUpperCase() !== "FALSE"; })
      .map(function(r) { return { id: String(r.ID), label: String(r.LABEL), site: String(r.SITE), zone: String(r.ZONE), email: String(r.EMAIL || "") }; });
  } catch (e) { l = []; }
  if (!l.length && estPrincipale_()) return MAGASINS_DMC_DEFAUT.slice();
  return l;
}
function sitesFiliale_() {
  const vus = [];
  magasinsFiliale_().forEach(function(m) { if (m.site && vus.indexOf(m.site) === -1) vus.push(m.site); });
  return vus;
}
function typeMagasinCourt_(zone) {
  const t = TYPES_MAGASIN.filter(function(x) { return x.zone === zone; })[0];
  return t ? t.court : String(zone || "");
}
function getConfigFiliale(params) {
  const f = filialeCourante_();
  return { ok: true, id: f.id, nom: f.nom, principale: !!f.principale, sites: sitesFiliale_(), magasins: magasinsFiliale_(), types: TYPES_MAGASIN,
    adminGroupe: !!(params && params.acteurEmail && estAdminGroupe_(params.acteurEmail)) };
}
/** Enregistre la liste des magasins de la filiale en cours (admin de la filiale). Chaque magasin = un site + un type. */
function setMagasinsFiliale(params) {
  let l = params.magasins;
  if (typeof l === "string") { try { l = JSON.parse(l); } catch (e) { l = null; } }
  if (!Array.isArray(l) || !l.length) throw new Error("Au moins un magasin est nécessaire");
  const types = TYPES_MAGASIN.map(function(t) { return t.zone; });
  const vus = {}, propres = [];
  l.forEach(function(m) {
    const site = String((m && m.site) || "").replace(/\s+/g, " ").trim();
    const zone = String((m && m.zone) || "").trim();
    if (!site) throw new Error("Chaque magasin doit avoir un site");
    if (types.indexOf(zone) === -1) throw new Error("Type de magasin inconnu : " + zone);
    let label = String((m && m.label) || "").replace(/\s+/g, " ").trim() || (typeMagasinCourt_(zone) + " " + site);
    // Le nom contient toujours le site : c'est ainsi que l'application rattache une livraison à son site
    if (label.toLowerCase().indexOf(site.toLowerCase()) === -1) label = label + " " + site;
    if (vus[label.toLowerCase()]) throw new Error("Deux magasins portent le même nom : " + label);
    vus[label.toLowerCase()] = true;
    const email = String((m && m.email) || "").trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error("Adresse e-mail invalide : " + email);
    propres.push([String((m && m.id) || "") || genId(), label, site, zone, email, true]);
  });
  const sh = getSheet("FILIALE_MAGASINS");
  if (!sh) throw new Error("Feuille FILIALE_MAGASINS introuvable");
  sh.clear();
  sh.appendRow(["ID", "Label", "Site", "Zone", "Email", "Actif"]);
  propres.forEach(function(r) { sh.appendRow(r); });
  return getConfigFiliale();
}

// ── Administration des filiales ──────────────────────────────────────────────────────
/** Le « groupe » : les administrateurs de la filiale principale peuvent ouvrir et parcourir toutes les filiales. */
function estAdminGroupe_(email) {
  const avant = FILIALE_ID_;
  try {
    FILIALE_ID_ = FILIALE_PRINCIPALE;
    const e = String(email || "").toLowerCase();
    return rows_(getSheet("UTILISATEURS"), COL_USR).some(function(u) {
      return u.EMAIL && String(u.EMAIL).toLowerCase() === e && u.ROLE === "admin" && (u.ACTIF === true || String(u.ACTIF).toUpperCase() === "TRUE");
    });
  } finally { FILIALE_ID_ = avant; }
}
function exigerAdminGroupe_(params) {
  if (!estAdminGroupe_(params.acteurEmail)) throw new Error("Réservé à l'administrateur du groupe (filiale principale)");
}
/** Liste publique (écran de connexion) : seulement l'identifiant et le nom. */
function getFilialesPubliques() {
  return filialesRegistre_().filter(function(f) { return f.actif !== false; }).map(function(f) { return { id: f.id, nom: f.nom }; });
}
function getFilialesAdmin(params) {
  exigerAdminGroupe_(params);
  return filialesRegistre_().map(function(f) {
    return { id: f.id, nom: f.nom, principale: !!f.principale, actif: f.actif !== false, emailAdmin: f.emailAdmin || "",
      webhookDefini: !!f.webhook, ssId: f.ssId, ssUrl: "https://docs.google.com/spreadsheets/d/" + f.ssId + "/edit" };
  });
}
function filialeSlug_(nom) {
  return String(nom || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").substring(0, 24);
}
/** Crée une filiale : un nouveau classeur Google, ses feuilles, et l'administrateur qui la crée comme premier compte. */
function creerFiliale(params) {
  exigerAdminGroupe_(params);
  const nom = String(params.nom || "").replace(/\s+/g, " ").trim();
  if (nom.length < 2) throw new Error("Nom de la filiale requis");
  const id = filialeSlug_(params.id || nom);
  if (!id) throw new Error("Nom invalide : utilisez des lettres ou des chiffres");
  if (filialeParId_(id)) throw new Error("Une filiale « " + id + " » existe déjà");
  const emailAdmin = String(params.emailAdmin || params.acteurEmail || "").trim().toLowerCase();
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  let ss, avant = FILIALE_ID_;
  try {
    ss = SpreadsheetApp.create("DMC Livraisons — " + nom);
    const brutes = filialesBrutes_();
    brutes.push({ id: id, nom: nom, ssId: ss.getId(), webhook: "", emailAdmin: emailAdmin, actif: true, creeLe: now(), creePar: String(params.acteurEmail || "") });
    filialesEcrire_(brutes);
    setFiliale_(id);
    ensureSheetsExist();
    initialiserFiliale_(params.acteurEmail, params.acteurNom);
    ["Feuille 1", "Sheet1"].forEach(function(n) { const x = ss.getSheetByName(n); if (x && ss.getSheets().length > 1) ss.deleteSheet(x); });
  } finally { FILIALE_ID_ = avant; lock.releaseLock(); }
  return { ok: true, id: id, nom: nom, ssId: ss.getId(), ssUrl: ss.getUrl() };
}
/** Premier remplissage d'une filiale : l'administrateur du groupe en est le premier utilisateur, plus les magasins à saisir. */
function initialiserFiliale_(email, nom) {
  const sh = getSheet("UTILISATEURS");
  if (sh.getLastRow() === 0) sh.appendRow(["ID", "Email", "Nom", "Role", "Site", "Zone", "Actif", "PIN", "ChatUserId", "SuperviseurFlotte", "NiveauFlotte"]);
  const deja = rows_(sh, COL_USR).some(function(u) { return u.EMAIL && String(u.EMAIL).toLowerCase() === String(email).toLowerCase(); });
  if (!deja) sh.appendRow([genId(), String(email).toLowerCase(), nom || String(email).split("@")[0], "admin", "", "", true, "", "", false, ""]);
  initSheets();   // motifs par défaut, en-têtes
  let mag = getSheet("FILIALE_MAGASINS");
  if (!mag) { mag = SpreadsheetApp.openById(ssId_()).insertSheet("FILIALE_MAGASINS"); }
  if (mag.getLastRow() === 0) mag.appendRow(["ID", "Label", "Site", "Zone", "Email", "Actif"]);
}
function modifierFiliale(params) {
  exigerAdminGroupe_(params);
  const f = filialeParId_(params.id);
  if (!f) throw new Error("Filiale inconnue");
  const brutes = filialesBrutes_();
  let e = brutes.filter(function(x) { return x && x.id === f.id; })[0];
  if (!e) { e = { id: f.id }; brutes.push(e); }
  if (params.nom !== undefined) { const n = String(params.nom).replace(/\s+/g, " ").trim(); if (n.length < 2) throw new Error("Nom trop court"); e.nom = n; }
  if (params.webhook !== undefined) {
    const w = String(params.webhook).trim();
    if (w && w.indexOf("https://chat.googleapis.com/") !== 0) throw new Error("Le lien Google Chat doit commencer par https://chat.googleapis.com/");
    e.webhook = w;
  }
  if (params.emailAdmin !== undefined) e.emailAdmin = String(params.emailAdmin).trim().toLowerCase();
  if (params.actif !== undefined && !f.principale) e.actif = params.actif === true || String(params.actif) === "true";
  filialesEcrire_(brutes);
  return { ok: true };
}
/** L'administrateur du groupe passe d'une filiale à l'autre : nouveau jeton de session dans la filiale demandée. */
function basculerFiliale(params) {
  exigerAdminGroupe_(params);
  const cible = setFiliale_(params.filiale);
  const email = String(params.acteurEmail).toLowerCase();
  const sh = getSheet("UTILISATEURS");
  let u = rows_(sh, COL_USR).filter(function(x) { return x.EMAIL && String(x.EMAIL).toLowerCase() === email; })[0];
  if (!u) {
    initialiserFiliale_(email, params.acteurNom);
    u = rows_(sh, COL_USR).filter(function(x) { return x.EMAIL && String(x.EMAIL).toLowerCase() === email; })[0];
  } else if (u.ROLE !== "admin" || !(u.ACTIF === true || String(u.ACTIF).toUpperCase() === "TRUE")) {
    sh.getRange(u._row, COL_USR.ROLE).setValue("admin"); sh.getRange(u._row, COL_USR.ACTIF).setValue(true);
    cacheF_().remove("su_" + email);
  }
  u = rows_(sh, COL_USR).filter(function(x) { return x.EMAIL && String(x.EMAIL).toLowerCase() === email; })[0];
  const acces = accesFlotteDe_(u);
  return avecJeton_({ id: u.ID, email: u.EMAIL, nom: u.NOM, role: u.ROLE, site: u.SITE, zone: u.ZONE,
    niveauFlotte: acces.niveau, vuesFlotte: acces.vues, adminGroupe: true });
}

function getSheet(name) {
  const ss = SpreadsheetApp.openById(ssId_());
  return ss.getSheetByName(name);
}

function ensureSheetsExist() {
  const ss = SpreadsheetApp.openById(ssId_());
  const needed = [
    "COMMANDES","EXPEDITIONS","UTILISATEURS","MOTIFS_RETARD","EVENEMENTS","MEDIAS","PHOTOS_CHARGEMENT","CORBEILLE","NON_CONFORMITES",
    // Module flotte interne
    "FLOTTE_CHAUFFEURS","CLIENTS_LIVRAISON_INTERNE","MOTIFS_RETARD_FLOTTE",
    "SUIVI_LIVRAISON_INTERNE","HEURE_DEPART_FLOTTE",
  ];
  needed.forEach(name => {
    if (!ss.getSheetByName(name)) {
      const sh = ss.insertSheet(name);
      seedSheetHeaders(sh, name);
    }
  });
}

/**
 * Pose les en-têtes de la feuille à la création.
 * Centralise la définition des colonnes pour cohérence avec COL_* en haut du fichier.
 */
function seedSheetHeaders(sh, name) {
  let headers = null;
  let count = 0;
  switch (name) {
    case "MEDIAS":
      headers = ["ID","ExpId","Type","DataUrl","ActeurEmail","Timestamp"]; break;
    case "NON_CONFORMITES":
      headers = NC_HEADERS; break;
    case "CORBEILLE":
      headers = ["ID","Lot","SupprimeLe","SupprimePar","Table","LigneId","Donnees"]; break;
    case "PHOTOS_CHARGEMENT":
      headers = ["ID","ExpId","Type","FileId","FileUrl","FolderId","FolderUrl",
                 "Nom","ActeurEmail","ActeurNom","Timestamp","Supprime"]; break;
    case "FLOTTE_CHAUFFEURS":
      headers = ["ID","Nom","Plaque","Site","Telephone","Actif"];
      // Seed avec les 9 chauffeurs historiques (issus de l'XLSX)
      sh.appendRow(headers);
      sh.getRange(1,1,1,headers.length).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
      sh.setFrozenRows(1);
      const chauffeurs = !estPrincipale_() ? [] : [
        ["Hafia Seck",       "AA642NB", "Diamniadio", "", true],
        ["Ousmane Keita",    "AA519PA", "",           "", true],
        ["Hery Diallo",      "AA305MW", "",           "", true],
        ["Djiby Barry",      "AA605TJ", "",           "", true],
        ["Sileymani Diallo", "AA326EK", "",           "", true],
        ["Vincent Tavarez",  "AA012FN", "",           "", true],
        ["Mamadou Diallo",   "AA719BE", "",           "", true],
        ["Gora Thiaw",       "AA688ML", "",           "", true],
        ["Pas de chauffeur fixe", "AA881FE", "",      "", true],
      ];
      chauffeurs.forEach(c => sh.appendRow([genId()].concat(c)));
      return;
    case "CLIENTS_LIVRAISON_INTERNE":
      headers = ["ID","CodeClient","NomClientNAV","CodeCommercial",
                 "Autorise","AutoriseException",
                 "LieuLivraison","Contact","Telephone","Email",
                 "DemandeDecharg","DemandeLivraison","Commentaire","Actif"]; break;
    case "MOTIFS_RETARD_FLOTTE":
      headers = ["ID","Libelle","Categorie","Actif"];
      sh.appendRow(headers);
      sh.getRange(1,1,1,headers.length).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
      sh.setFrozenRows(1);
      MOTIFS_FLOTTE_DEFAUT.forEach(m => sh.appendRow([genId(), m[0], m[1], true]));
      return;
    case "SUIVI_LIVRAISON_INTERNE":
      headers = ["ID","ExpId","DatePrevue","DateReelle","Conformite",
                 "MotifRetard","Commentaire",
                 "ChauffeurId","Plaque",
                 "Etat","RaisonNonLivre","ProblemeLivraison",
                 "ConfirmeNAV","DateConfirmeNAV"]; break;
    case "HEURE_DEPART_FLOTTE":
      headers = ["ID","Date","ChauffeurId","Plaque","Site","Mouvement",
                 "HeureDepart","HeureFin","DureeLivraison","TauxOccupation",
                 "LoiDixH","MotifRetard","Commentaire"]; break;
    default:
      return;
  }
  if (headers && sh.getLastRow() === 0) {
    sh.appendRow(headers);
    count = headers.length;
    sh.getRange(1,1,1,count).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
    sh.setFrozenRows(1);
  }
}

function initSheets() {
  const ss = SpreadsheetApp.openById(ssId_());

  // COMMANDES
  let sh = ss.getSheetByName("COMMANDES") || ss.insertSheet("COMMANDES");
  if (sh.getLastRow() === 0) {
    sh.appendRow(["ID","NumCmdNav","Site","CommercialEmail","T0","T1","Statut","CreatedAt","NomClient"]);
    sh.getRange(1,1,1,8).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
  }

  // EXPEDITIONS (v2 — 29 colonnes)
  sh = ss.getSheetByName("EXPEDITIONS") || ss.insertSheet("EXPEDITIONS");
  if (sh.getLastRow() === 0) {
    sh.appendRow([
      "ID","CmdId","NumExpedition","Zone",
      "T0","TEntreeSite","TArriveeGuichet",
      "T1","T2","TChargementFini","TSortieSite",
      "Statut","MotifRetard","CommentaireRetard",
      "Plaque","Chauffeur","NumeroBL","PhotoChargement",
      "ResponsableEmail","ChefPosteEmail","CreatedAt",
      "ValidationControleur","ControleurEmail","CommentaireControleur",
      "TelChauffeur","CodeRetrait",
      "NomActeurCommercial","NomActeurGarde","NomActeurResponsable"
    ]);
    sh.getRange(1,1,1,29).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
  }

  // UTILISATEURS
  sh = ss.getSheetByName("UTILISATEURS") || ss.insertSheet("UTILISATEURS");
  if (sh.getLastRow() === 0) {
    sh.appendRow(["ID","Email","Nom","Role","Site","Zone","Actif"]);
    sh.getRange(1,1,1,7).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
    // Comptes réels DMC (filiale principale uniquement : une nouvelle filiale démarre avec son seul administrateur)
    const users = !estPrincipale_() ? [] : [
      [genId(),"fadell.bazzouni@dmcsen.com","Fadel Bazzouni","admin","","",true],
      [genId(),"Souleymane.diallo@dmcsen.com","Souleymane Diallo","coordinateur","Dakar","",true],
      [genId(),"comptoir.diam@dmcsen.com","Resp. Showroom Diam","responsable","Diamniadio","Showroom",true],
      [genId(),"livraison.parc.diamniadio@dmcsen.com","Chef Parc Diamniadio","responsable","Diamniadio","Parc",true],
      [genId(),"depot.diamniadio@dmcsen.com","Resp. Dépôt Diamniadio","responsable","Diamniadio","Dépôt",true],
    ];
    users.forEach(u => sh.appendRow(u));
  }

  // MOTIFS_RETARD
  sh = ss.getSheetByName("MOTIFS_RETARD") || ss.insertSheet("MOTIFS_RETARD");
  if (sh.getLastRow() === 0) {
    sh.appendRow(["ID","Libelle","Categorie","Actif"]);
    // Motifs par défaut
    const motifsParDefaut = [
      ["Chargement à la main","organisation"],
      ["Pas de problème","organisation"],
      ["Problème effectif","organisation"],
      ["Problème fourchette","organisation"],
      ["Problème lié à NAV","organisation"],
      ["Problème Planning","organisation"],
      ["Problème lié au palan","organisation"],
      ["Sans Préavis commercial","client"],
      ["Véhicule pas adapté","transport"],
      ["Problème lié au stock","stock"],
      ["Autres","organisation"],
    ];
    motifsParDefaut.forEach(m => sh.appendRow([genId(), m[0], m[1], true]));
    sh.getRange(1,1,1,4).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
    const motifs = [
      ["Rupture de stock","stock"],["Article introuvable","stock"],["Attente arrivage","stock"],
      ["Attente chauffeur","transport"],["Véhicule indisponible","transport"],
      ["Client non présent","client"],["Client a annulé","client"],
      ["Erreur de préparation","organisation"],["Commande multi-sites","organisation"],
      ["Charge de travail élevée","organisation"],["Manque de personnel","organisation"],
      ["Autre","organisation"],
    ];
    motifs.forEach(m => sh.appendRow([genId(), m[0], m[1], true]));
  }

  // EVENEMENTS
  sh = ss.getSheetByName("EVENEMENTS") || ss.insertSheet("EVENEMENTS");
  if (sh.getLastRow() === 0) {
    sh.appendRow(["ID","ExpId","Jalon","ActeurEmail","ActeurNom","Timestamp","Commentaire"]);
    sh.getRange(1,1,1,7).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
  }

  return { ok: true, message: "Feuilles initialisées" };
}

function genId() {
  return Utilities.getUuid().substring(0,8).toUpperCase();
}

function sheetToObjects(sheet, colMap) {
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  const headers = data[0];
  return data.slice(1).map((row, i) => {
    const obj = { _row: i + 2 };
    Object.entries(colMap).forEach(([key, colIdx]) => {
      obj[key] = row[colIdx - 1];
    });
    return obj;
  });
}

function findRow(sheet, colIdx, value) {
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][colIdx - 1]) === String(value)) return i + 1;
  }
  return -1;
}

function now() {
  return new Date().toISOString();
}

/**
 * Début du temps de service : le client est SUR PLACE (entrée autorisée), pour tous les magasins.
 * L'annonce du commercial (T0) reste utile pour mesurer l'attente avant l'arrivée du client, mais ne compte
 * ni dans les 30 minutes ni dans le temps de service. Repli sur T0 si l'entrée n'a pas été enregistrée.
 */
function debutService_(e) {
  return e.T_ENTREE_SITE || e.T0;
}

function dureeService_(e) {
  return dureeMin(debutService_(e), e.T_SORTIE_SITE);
}

function dureeMin(t1, t2) {
  if (!t1 || !t2) return null;
  return Math.round((new Date(t2) - new Date(t1)) / 60000);
}

// ─── CALCUL DATE LIVRAISON PRÉVUE (flotte interne) ─────────────────────────────

/**
 * Calcule la date de livraison prévue selon les règles métier DMC :
 *   - Demande lundi-vendredi avant 16h  → livraison J+1 ouvrable
 *   - Demande lundi-vendredi après 16h  → livraison J+2 ouvrable
 *   - Demande samedi (toute heure)      → livraison lundi
 *   - Demande dimanche                  → livraison mardi
 *
 * Retourne une ISO date string (YYYY-MM-DD).
 */
function calculerDateLivraisonPrevue(timestampIso) {
  const tz = "Africa/Dakar";
  const d = timestampIso ? new Date(timestampIso) : new Date();
  // On travaille sur l'heure locale Dakar
  const dayStr = Utilities.formatDate(d, tz, "u");      // 1=lundi … 7=dimanche
  const hourStr = Utilities.formatDate(d, tz, "H");
  const day = parseInt(dayStr, 10);
  const hour = parseInt(hourStr, 10);

  // Helper pour ajouter N jours et obtenir YYYY-MM-DD
  function addDays(date, n) {
    const out = new Date(date.getTime());
    out.setDate(out.getDate() + n);
    return out;
  }
  function fmtDate(date) {
    return Utilities.formatDate(date, tz, "yyyy-MM-dd");
  }

  // Cas dimanche (jour 7) → mardi (J+2)
  if (day === 7) return fmtDate(addDays(d, 2));

  // Cas samedi (jour 6) : toute expédition inscrite le samedi est livrée le lundi
  if (day === 6) return fmtDate(addDays(d, 2));

  // Lundi-vendredi (jours 1-5)
  // Demande avant 16h → J+1 ouvrable
  // Demande après 16h → J+2 ouvrable
  let target = addDays(d, hour < 16 ? 1 : 2);
  // Si on tombe sur dimanche → lundi
  const targetDay = parseInt(Utilities.formatDate(target, tz, "u"), 10);
  if (targetDay === 7) target = addDays(target, 1); // dimanche → lundi
  return fmtDate(target);
}

// ─── AUTH ──────────────────────────────────────────────────────────────────────

/**
 * Remise en ordre de la feuille UTILISATEURS (idempotente) :
 *   - le rôle « controleur » n'existe plus : fusionné dans « coordinateur » ;
 *   - une ligne sans ID (ajoutée à la main dans le Sheet) reçoit un ID, sinon elle est
 *     impossible à modifier depuis l'application (« [updateUser] ID requis »).
 * `force` = true : ignore le drapeau de cache (page Utilisateurs). Sinon au plus 1 passage / 10 min.
 */
function normaliserUtilisateurs_(force) {
  const cache = cacheF_();
  if (!force && cache.get("USR_NORMALISES")) return;
  const sh = getSheet("UTILISATEURS");
  const last = sh.getLastRow();
  if (last >= 2) {
    const nb = last - 1;
    const roles = sh.getRange(2, COL_USR.ROLE, nb, 1).getValues();
    const ids = sh.getRange(2, COL_USR.ID, nb, 1).getValues();
    const emails = sh.getRange(2, COL_USR.EMAIL, nb, 1).getValues();
    let majRoles = false, majIds = false;
    for (let i = 0; i < nb; i++) {
      if (String(roles[i][0]).trim().toLowerCase() === "controleur") { roles[i][0] = "coordinateur"; majRoles = true; }
      if (!String(ids[i][0] || "").trim() && String(emails[i][0] || "").trim()) { ids[i][0] = genId(); majIds = true; }
    }
    if (majRoles) sh.getRange(2, COL_USR.ROLE, nb, 1).setValues(roles);
    if (majIds) sh.getRange(2, COL_USR.ID, nb, 1).setValues(ids);
  }
  cache.put("USR_NORMALISES", "1", 600);
}

function login(params) {
  const email = params.email;
  if (!email) throw new Error("Email requis");
  if (!email.toLowerCase().endsWith("@dmcsen.com")) {
    return { error: "Seuls les comptes @dmcsen.com sont autorisés" };
  }
  normaliserUtilisateurs_(false);
  const sh = getSheet("UTILISATEURS");
  const users = sheetToObjects(sh, COL_USR);
  const user = users.find(u => u.EMAIL.toLowerCase() === email.toLowerCase() && u.ACTIF);
  if (!user) return { error: "Compte introuvable ou désactivé. Contactez l'administrateur." };
  return {
    id: user.ID, email: user.EMAIL, nom: user.NOM,
    role: user.ROLE, site: user.SITE, zone: user.ZONE
  };
}

/**
 * Google Sign-In — Vérification du token JWT Google
 * Le frontend envoie le credential (id_token) après authentification Google.
 * On vérifie le token via l'API Google tokeninfo, puis on checke le domaine (hd)
 * et la présence dans la feuille UTILISATEURS.
 */
function googleLogin(params) {
  const idToken = params.credential;
  if (!idToken) throw new Error("Token Google manquant");

  // Vérifier le token via Google tokeninfo endpoint
  var response = UrlFetchApp.fetch(
    "https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );

  var code = response.getResponseCode();
  if (code !== 200) {
    return { error: "Token Google invalide ou expiré. Veuillez réessayer." };
  }

  var tokenInfo = JSON.parse(response.getContentText());
  var email = (tokenInfo.email || "").toLowerCase();

  // Le compte Google peut être professionnel (@dmcsen.com) ou personnel (Gmail…) : seul compte la liste des
  // utilisateurs autorisés ci-dessous. En revanche l'adresse doit avoir été vérifiée par Google, et le jeton doit
  // avoir été émis pour CE site (propriété de script GOOGLE_CLIENT_ID, facultative mais recommandée).
  if (String(tokenInfo.email_verified) !== "true" || !email) {
    return { error: "Adresse e-mail non vérifiée par Google. Connectez-vous avec un autre compte." };
  }
  var clientAttendu = propsF_().getProperty("GOOGLE_CLIENT_ID");
  if (clientAttendu && tokenInfo.aud !== clientAttendu) {
    return { error: "Connexion refusée : jeton Google émis pour une autre application." };
  }

  // Vérifier que l'email est dans la liste des utilisateurs autorisés
  normaliserUtilisateurs_(false);
  var sh = getSheet("UTILISATEURS");
  var users = sheetToObjects(sh, COL_USR);
  var user = users.find(function(u) { return u.EMAIL.toLowerCase() === email && u.ACTIF; });

  // Administrateur du groupe qui se connecte directement à une autre filiale : son compte y est créé (administrateur)
  if (!user && !estPrincipale_() && estAdminGroupe_(email)) {
    initialiserFiliale_(email, tokenInfo.name || email);
    users = sheetToObjects(sh, COL_USR);
    user = users.find(function(u) { return u.EMAIL.toLowerCase() === email && u.ACTIF; });
  }

  if (!user) {
    return { error: "Votre compte " + email + " n'est pas autorisé. Contactez l'administrateur." };
  }

  memoriserIdChat_(sh, user, tokenInfo.sub);

  const acces = accesFlotteDe_(user);
  return {
    id: user.ID, email: user.EMAIL, nom: user.NOM,
    role: user.ROLE, site: user.SITE, zone: user.ZONE,
    superviseurFlotte: estSuperviseurFlotte_(user),
    niveauFlotte: acces.niveau, vuesFlotte: acces.vues
  };
}

// Rôles autorisés à se connecter par code PIN (pas de compte Google) — cloisonnés par SITE.
const ROLES_PIN = ["chef_poste", "agent_showroom", "chauffeur"];

/**
 * L'identifiant du compte Google (« sub » du jeton) est aussi l'identifiant utilisé par Google Chat pour les tags.
 * À la première connexion Google d'une personne, on le range dans la colonne ChatUserId de UTILISATEURS (si elle est vide),
 * ce qui évite d'avoir à le chercher dans la console d'administration Google.
 * Si une valeur différente existe déjà, on ne l'écrase pas : on note l'écart (propriété CHAT_ID_ECARTS) pour vérification.
 */
function memoriserIdChat_(sh, user, sub) {
  try {
    const id = String(sub || "").trim();
    if (!/^\d{15,25}$/.test(id)) return;
    const actuel = String(user.CHAT_USER_ID || "").trim();
    if (actuel === id) return;
    if (actuel) {
      const props = propsF_();
      const ecarts = JSON.parse(props.getProperty("CHAT_ID_ECARTS") || "{}");
      ecarts[String(user.EMAIL).toLowerCase()] = { feuille: actuel, google: id };
      props.setProperty("CHAT_ID_ECARTS", JSON.stringify(ecarts));
      return;
    }
    const row = findRow(sh, COL_USR.ID, user.ID);
    if (row < 1) return;
    const cell = sh.getRange(row, COL_USR.CHAT_USER_ID);
    cell.setNumberFormat("@");
    cell.setValue(id);
  } catch (e) { console.error("memoriserIdChat_ : " + e.message); }
}

function pinLogin(params) {
  const site = (params.site || "").trim();
  const pin  = (params.pin  || "").trim();

  if (!site || !pin) return { error: "Site et code PIN requis." };

  const sh = getSheet("UTILISATEURS");
  const users = sheetToObjects(sh, COL_USR);

  // Chercher le compte PIN (chef_poste OU agent_showroom) correspondant au site ET au PIN
  const user = users.find(function(u) {
    return ROLES_PIN.indexOf(u.ROLE) !== -1
        && u.SITE.toLowerCase() === site.toLowerCase()
        && String(u.PIN).trim() === pin
        && u.ACTIF;
  });

  if (!user) return { error: "Code PIN incorrect ou compte inactif." };

  return {
    id: user.ID, email: user.EMAIL, nom: user.NOM,
    role: user.ROLE, site: user.SITE, zone: user.ZONE,
    pinAuth: true   // flag pour le frontend
  };
}

// ─── UTILISATEURS ─────────────────────────────────────────────────────────────

function getUtilisateurs(params) {
  const sh = getSheet("UTILISATEURS");
  const users = sheetToObjects(sh, COL_USR);
  let filtered = users.filter(u => u.ACTIF);
  if (params.role) filtered = filtered.filter(u => u.ROLE === params.role);
  if (params.zone) filtered = filtered.filter(u => u.ZONE === params.zone);
  if (params.site) filtered = filtered.filter(u => u.SITE === params.site);
  return filtered.map(u => ({
    id: u.ID, email: u.EMAIL, nom: u.NOM,
    role: u.ROLE, site: u.SITE, zone: u.ZONE
  }));
}

/**
 * Tous les utilisateurs (actifs et inactifs) — admin only
 */
function getAllUtilisateurs() {
  normaliserUtilisateurs_(true);
  const sh = getSheet("UTILISATEURS");
  const users = sheetToObjects(sh, COL_USR);
  return users.map(u => ({
    id: u.ID, email: u.EMAIL, nom: u.NOM,
    role: u.ROLE, site: u.SITE, zone: u.ZONE, actif: u.ACTIF,
    // PIN visible uniquement pour les comptes à connexion PIN (chef_poste, agent_showroom)
    pin: ROLES_PIN.indexOf(u.ROLE) !== -1 ? String(u.PIN || "") : undefined,
    // Flag superviseur flotte (visible pour les commerciaux uniquement)
    superviseurFlotte: u.SUPERVISEUR_FLOTTE === true || String(u.SUPERVISEUR_FLOTTE).toUpperCase() === "TRUE" || String(u.SUPERVISEUR_FLOTTE).toUpperCase() === "VRAI",
    // Responsable des chauffeurs : « simple » ou « complet » (vide pour les autres rôles)
    niveauFlotte: u.ROLE === "chef_flotte" ? niveauFlotteDe_(u) : undefined,
  }));
}

/**
 * Ajouter un utilisateur — admin only
 */
function addUser(params) {
  const { email, nom, site, zone, pin, superviseurFlotte } = params;
  const role = params.role === "controleur" ? "coordinateur" : params.role;
  if (!email || !nom || !role) throw new Error("Email, nom et rôle requis");
  const niveauFlotte = niveauFlotteSaisi_(params.niveauFlotte);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email).trim())) throw new Error("Adresse e-mail invalide");
  const sh = getSheet("UTILISATEURS");
  const existing = sheetToObjects(sh, COL_USR).find(u => u.EMAIL.toLowerCase() === email.toLowerCase());
  if (existing) throw new Error("Cet email existe déjà");
  const pinValue = ROLES_PIN.indexOf(role) !== -1 && pin ? String(pin) : "";
  const supFlotte = role === "commercial" && (superviseurFlotte === true || superviseurFlotte === "true" || superviseurFlotte === "TRUE");
  sh.appendRow([
    genId(), email, nom, role,
    site || "", zone || "",
    true,                          // Actif
    pinValue,                      // PIN (chef_poste)
    "",                            // ChatUserId
    supFlotte,                     // SuperviseurFlotte (commercial)
    role === "chef_flotte" ? niveauFlotte : "",   // NiveauFlotte (responsable des chauffeurs)
  ]);
  if (role === "chef_flotte") ensureEnteteUsr_(COL_USR.NIVEAU_FLOTTE, "NiveauFlotte");
  return { ok: true };
}

/** « simple » ou « complet » (défaut : complet, le comportement d'origine). */
function niveauFlotteSaisi_(v) {
  const n = String(v === undefined || v === null || v === "" ? "complet" : v).trim().toLowerCase();
  if (n !== "simple" && n !== "complet") throw new Error("Niveau de visibilité inconnu : " + v);
  return n;
}
function ensureEnteteUsr_(colIdx, libelle) {
  try {
    const cell = getSheet("UTILISATEURS").getRange(1, colIdx);
    if (!cell.getValue()) cell.setValue(libelle);
  } catch (e) {}
}

/**
 * Modifier un utilisateur — admin only
 */
function updateUser(params) {
  const { id, email, nom, site, zone, actif, pin, superviseurFlotte } = params;
  // « controleur » n'existe plus : c'est le coordinateur
  const role = params.role === "controleur" ? "coordinateur" : params.role;
  if (!id && !email) throw new Error("ID requis");
  normaliserUtilisateurs_(true); // donne un ID aux lignes qui n'en ont pas
  const sh = getSheet("UTILISATEURS");
  let row = id ? findRow(sh, COL_USR.ID, id) : -1;
  if (row < 0 && email) row = findRow(sh, COL_USR.EMAIL, String(email).trim());
  if (row < 0) throw new Error("Utilisateur non trouvé");
  if (nom !== undefined)  sh.getRange(row, COL_USR.NOM).setValue(nom);
  if (role !== undefined) sh.getRange(row, COL_USR.ROLE).setValue(role);
  if (site !== undefined) sh.getRange(row, COL_USR.SITE).setValue(site);
  if (zone !== undefined) sh.getRange(row, COL_USR.ZONE).setValue(zone);
  if (actif !== undefined) sh.getRange(row, COL_USR.ACTIF).setValue(actif === "true" || actif === true);
  if (pin !== undefined && pin !== "") sh.getRange(row, COL_USR.PIN).setValue(String(pin));
  if (superviseurFlotte !== undefined) {
    sh.getRange(row, COL_USR.SUPERVISEUR_FLOTTE).setValue(
      superviseurFlotte === true || superviseurFlotte === "true" || superviseurFlotte === "TRUE"
    );
  }
  if (params.niveauFlotte !== undefined) {
    ensureEnteteUsr_(COL_USR.NIVEAU_FLOTTE, "NiveauFlotte");
    sh.getRange(row, COL_USR.NIVEAU_FLOTTE).setValue(niveauFlotteSaisi_(params.niveauFlotte));
    try { cacheF_().remove("su_" + String(email || sh.getRange(row, COL_USR.EMAIL).getValue()).toLowerCase()); } catch (e) {}
  }
  return { ok: true };
}

/**
 * Désactiver un utilisateur — admin only
 */
function deleteUser(params) {
  const { id } = params;
  if (!id) throw new Error("ID requis");
  const sh = getSheet("UTILISATEURS");
  const row = findRow(sh, COL_USR.ID, id);
  if (row < 0) throw new Error("Utilisateur non trouvé");
  sh.getRange(row, COL_USR.ACTIF).setValue(false);
  return { ok: true };
}

/**
 * Supprimer définitivement un utilisateur — admin only
 * Supprime la ligne entière du spreadsheet
 */
function hardDeleteUser(params) {
  const { id } = params;
  if (!id) throw new Error("ID requis");
  const sh = getSheet("UTILISATEURS");
  const row = findRow(sh, COL_USR.ID, id);
  if (row < 0) throw new Error("Utilisateur non trouvé");
  sh.deleteRow(row);
  return { ok: true };
}

/**
 * Retards justifiés en attente de validation par le contrôleur
 * Filtre par site
 */
function getRetardsAValider(params) {
  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  let filtered = exps.filter(e => e.MOTIF_RETARD && !e.VALIDATION_CONTROLEUR);
  if (params && params.site) {
    // Trouver les commandes de ce site
    const shCmd = getSheet("COMMANDES");
    const cmds = sheetToObjects(shCmd, COL_CMD);
    const siteIds = cmds.filter(c => c.SITE === params.site).map(c => c.ID);
    filtered = filtered.filter(e => siteIds.includes(e.CMD_ID));
  }
  // Enrichir avec les infos de la commande parente (numCmdNav, nomClient)
  const shCmdEnrich = getSheet("COMMANDES");
  const cmdsEnrich = sheetToObjects(shCmdEnrich, COL_CMD);
  const cmdsEnrichMap = {};
  cmdsEnrich.forEach(c => { cmdsEnrichMap[c.ID] = c; });

  return filtered.map(e => {
    const parentCmd = cmdsEnrichMap[e.CMD_ID] || {};
    return {
    id: e.ID, cmdId: e.CMD_ID,
    numCmdNav: parentCmd.NUM_CMD_NAV || "",
    nomClient: parentCmd.NOM_CLIENT || "",
    numExpedition: e.NUM_EXPEDITION,
    zone: e.ZONE,
    t0: e.T0 || null, tSortieSite: e.T_SORTIE_SITE || null,
    statut: e.STATUT,
    motifRetard: e.MOTIF_RETARD || null,
    commentaireRetard: e.COMMENTAIRE_RETARD || null,
    plaque: e.PLAQUE || null,
    numeroBL: e.NUMERO_BL || null,
    responsableEmail: e.RESPONSABLE_EMAIL || null,
    chefPosteEmail: e.CHEF_POSTE_EMAIL || null,
    dureeService: dureeService_(e),  // depuis l'entrée du client sur place
  };
  });
}

/**
 * Contrôleur valide un justificatif
 */
function validerJustif(params) {
  const { expId, controleurEmail, commentaire } = params;
  if (!expId || !controleurEmail) throw new Error("expId et controleurEmail requis");
  updateExpCol(expId, COL_EXP.VALIDATION_CONTROLEUR, "validé");
  updateExpCol(expId, COL_EXP.CONTROLEUR_EMAIL, controleurEmail);
  if (commentaire) updateExpCol(expId, COL_EXP.COMMENTAIRE_CONTROLEUR, commentaire);
  updateExpCol(expId, COL_EXP.STATUT, "sortie");
  addEvenement(expId, "CTRL_OK", controleurEmail, controleurEmail, now(), "Justificatif validé" + (commentaire ? " : " + commentaire : ""));
  ncSyncDecisionHistorique_(expId, "acceptee", controleurEmail, commentaire);
  // Vérifier si la commande est complète
  const sh = getSheet("EXPEDITIONS");
  const exp = sheetToObjects(sh, COL_EXP).find(e => e.ID === expId);
  if (exp) checkCommandeComplete(exp.CMD_ID);
  return { ok: true };
}

/**
 * Contrôleur contredit un justificatif
 */
function contredireJustif(params) {
  const { expId, controleurEmail, commentaire } = params;
  if (!expId || !controleurEmail) throw new Error("expId et controleurEmail requis");
  if (!commentaire) throw new Error("Un commentaire est obligatoire pour contredire un justificatif");
  updateExpCol(expId, COL_EXP.VALIDATION_CONTROLEUR, "contredit");
  updateExpCol(expId, COL_EXP.CONTROLEUR_EMAIL, controleurEmail);
  updateExpCol(expId, COL_EXP.COMMENTAIRE_CONTROLEUR, commentaire);
  addEvenement(expId, "CTRL_NOK", controleurEmail, controleurEmail, now(), "Justificatif contredit : " + commentaire);
  ncSyncDecisionHistorique_(expId, "contestee", controleurEmail, commentaire);
  return { ok: true };
}

// ─── COMMANDES ────────────────────────────────────────────────────────────────

function getCommandes(params) {
  const shCmd  = getSheet("COMMANDES");
  const shExp  = getSheet("EXPEDITIONS");
  const cmds   = sheetToObjects(shCmd, COL_CMD);
  const exps   = sheetToObjects(shExp, COL_EXP);

  let filtered = cmds;

  // Filtre par site / zone / statut — Bug #5 fix : le filtre site n'était pas appliqué
  if (params.site || params.zone || params.statut) {
    filtered = filtered.filter(cmd => {
      const cmdExps = exps.filter(e => e.CMD_ID === cmd.ID);
      if (params.statut && cmd.STATUT !== params.statut) return false;
      if (params.zone && !cmdExps.some(e => e.ZONE === params.zone)) return false;
      if (params.site && cmd.SITE !== params.site) return false;
      return true;
    });
  }

  return filtered.map(cmd => {
    const cmdExps = exps.filter(e => e.CMD_ID === cmd.ID);
    return serializeCommande(cmd, cmdExps);
  }).sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
}

/**
 * Génère un code PIN à 4 chiffres unique pour cette commande.
 */
function genCodeRetrait() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

// ─── PLUSIEURS COMMANDES PAR DEMANDE + ANTI-DOUBLON ───────────────────────────
// Une demande peut regrouper plusieurs N° de commande (CV-MC…) pour un même client
// et les mêmes magasins. Elles sont stockées « A / B / C » (COMMANDES.NumCmdNav et
// EXPEDITIONS.NumCmdNavLocal). Un même N° ne peut pas être programmé deux fois à
// livrer dans le même magasin tant que l'expédition précédente n'est pas annulée
// ou n'a pas échoué (mission « non livré »).

const CMD_MAX_PAR_DEMANDE = 30;

/** Clé de comparaison d'un N° de commande : majuscules, lettres et chiffres seulement (CV-MC123 = CVMC123). */
function cmdCle_(s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }

/**
 * Normalise une saisie (texte « A / B » ou tableau) → { nums, doublons, invalides }.
 * nums : N° propres (majuscules, sans espace), sans répétition ; doublons : N° saisis plusieurs fois.
 */
function cmdNormaliser_(saisie) {
  const brut = Array.isArray(saisie) ? saisie : String(saisie || "").split(/[\/,;\n]/);
  const vus = {}, nums = [], doublons = [], invalides = [];
  brut.forEach(function(x) {
    const n = String(x || "").toUpperCase().replace(/\s+/g, "");
    if (!n) return;
    const k = cmdCle_(n);
    if (k.length < 4 || n.length > 40) { invalides.push(n); return; }
    if (vus[k]) { if (doublons.indexOf(n) === -1) doublons.push(n); return; }
    vus[k] = true; nums.push(n);
  });
  return { nums: nums, doublons: doublons, invalides: invalides };
}

/**
 * Pure : cherche, parmi les expéditions existantes, celles qui portent déjà un des N° demandés dans un des magasins demandés.
 * exemptes : { expId: true } pour les expéditions à ignorer (livraison échouée).
 */
function cmdConflits_(nums, zones, exps, cmds, exemptes) {
  const demandes = {}; nums.forEach(function(n) { demandes[cmdCle_(n)] = n; });
  const zs = {}; (zones || []).forEach(function(z) { zs[String(z || "").trim().toLowerCase()] = true; });
  const conflits = [];
  (exps || []).forEach(function(e) {
    if (!e.ID) return;
    const st = String(e.STATUT || "").toLowerCase();
    if (st === "annulee" || st === "annule" || st === "supprimee") return;
    if (exemptes && exemptes[e.ID]) return;
    if (!zs[String(e.ZONE || "").trim().toLowerCase()]) return;
    const cmd = cmds[e.CMD_ID] || {};
    splitNumCmdNav(e.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "").forEach(function(n) {
      const k = cmdCle_(n);
      if (!demandes[k]) return;
      conflits.push({
        numCmd: demandes[k], expId: e.ID, zone: e.ZONE || "", statut: e.STATUT || "",
        client: cmd.NOM_CLIENT || "", commercial: e.NOM_ACTEUR_COMMERCIAL || "",
        creeLe: String(e.CREATED_AT || e.T0 || "").slice(0, 10),
      });
    });
  });
  return conflits;
}

/** Conflits réels sur la plateforme (lit les feuilles). */
function cmdConflitsActifs_(nums, zones) {
  if (!nums.length || !zones.length) return [];
  const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP);
  const cmds = {}; sheetToObjects(getSheet("COMMANDES"), COL_CMD).forEach(function(c) { cmds[c.ID] = c; });
  const exemptes = {};
  try {
    const sm = misSheet_();
    if (sm.getLastRow() > 1) sheetToObjects(sm, COL_MIS).forEach(function(m) { if (m.STATUT === "echec") exemptes[m.EXP_ID] = true; });
  } catch (e) { /* feuille missions absente : aucune exemption */ }
  // Livraison partielle : le reliquat doit pouvoir être reprogrammé avec le même N° de commande
  try {
    const ss = getSheet("SUIVI_LIVRAISON_INTERNE");
    if (ss && ss.getLastRow() > 1) sheetToObjects(ss, COL_SUIVI_FLOTTE).forEach(function(x) { if (String(x.ETAT || "") === "partiel") exemptes[x.EXP_ID] = true; });
  } catch (e) { /* suivi absent : aucune exemption */ }
  return cmdConflits_(nums, zones, exps, cmds, exemptes);
}

function cmdMessageConflits_(conflits) {
  const lignes = conflits.slice(0, 5).map(function(c) {
    const etat = (c.statut === "sortie" || c.statut === "retard_a_justifier") ? "déjà sortie du site" : "déjà en cours";
    return c.numCmd + " est déjà programmée pour " + (c.zone || "ce magasin") + " (" + etat +
      (c.client ? ", client " + c.client : "") + (c.commercial ? ", demande de " + c.commercial : "") + (c.creeLe ? " du " + c.creeLe : "") + ")";
  });
  return "Commande déjà programmée : " + lignes.join(" ; ") + (conflits.length > 5 ? " (+" + (conflits.length - 5) + " autre(s))" : "") +
    ". Une même commande ne peut pas être livrée deux fois dans le même magasin.";
}

/** Contrôle en direct (avant création) : { ok, conflits, doublons, invalides }. */
function verifierCommandes(params) {
  const zones = (Array.isArray(params.zones) ? params.zones : String(params.zones || "").split("|")).map(String).filter(Boolean);
  const n = cmdNormaliser_(params.numCmds);
  return { ok: true, nums: n.nums, doublons: n.doublons, invalides: n.invalides, conflits: cmdConflitsActifs_(n.nums, zones) };
}

function createCommande(params) {
  const { nomClient, site, commercialEmail, expeditions, modeLivraison } = params;
  // expeditions = [{zone, magasinId, magasinLabel, magasinEmail, magasinNom}, ...]
  // modeLivraison (v3 flotte) = "interne" | "externe" (défaut : "externe" pour compat)
  if (!expeditions || !expeditions.length) throw new Error("Au moins une expédition requise");
  if (!commercialEmail) throw new Error("Email commercial requis");
  if (!site) throw new Error("Site obligatoire");
  // Plusieurs N° de commande possibles (« A / B / C » ou tableau) — normalisés, sans répétition
  const saisieCmd = cmdNormaliser_(params.numCmdNav);
  if (saisieCmd.invalides.length) throw new Error("N° de commande invalide : " + saisieCmd.invalides.join(", "));
  if (saisieCmd.doublons.length) throw new Error("N° de commande saisi plusieurs fois : " + saisieCmd.doublons.join(", "));
  if (!saisieCmd.nums.length) throw new Error("N° Commande NAV obligatoire");
  if (saisieCmd.nums.length > CMD_MAX_PAR_DEMANDE) throw new Error("Maximum " + CMD_MAX_PAR_DEMANDE + " commandes par demande");
  const numCmdNav = saisieCmd.nums.join(" / ");

  const mode = (modeLivraison === "interne") ? "interne" : "externe";
  // Livraison interne : le commercial choisit « jour même », « en attente » (transfert, procurage, feu vert du client)
  // ou rien (date automatique J+1 / J+2). Une livraison en attente n'a pas de date prévue : elle attend d'être programmée.
  const attenteMotif = mode === "interne" ? String(params.attenteMotif || "").trim() : "";
  if (attenteMotif && !ATTENTE_MOTIFS[attenteMotif]) throw new Error("Motif d'attente inconnu : " + attenteMotif);
  // Urgence jour même : réservée à la flotte DMC (mode interne), incompatible avec l'attente
  const urgent = mode === "interne" && !attenteMotif && (params.urgent === true || String(params.urgent) === "true");
  // Contact du client pour la livraison interne : visible du responsable des chauffeurs et du chauffeur
  const contact = mode === "interne" ? contactLivraison_(params.contactNom, params.contactTel) : { nom: "", tel: "" };
  const commentaire = mode === "interne" ? commentaireLivraison_(params.commentaireLivraison) : "";
  // Date prévue auto pour les livraisons internes (selon règles métier DMC) ; urgence = aujourd'hui ; attente = aucune
  const datePrevue = mode === "interne"
    ? (attenteMotif ? "" : (urgent ? Utilities.formatDate(new Date(), "Africa/Dakar", "yyyy-MM-dd") : calculerDateLivraisonPrevue(null)))
    : "";
  if (urgent) ensureEnteteExp_(COL_EXP.URGENT, "Urgent");
  if (mode === "interne") {
    ensureEnteteExp_(COL_EXP.ATTENTE_MOTIF, "AttenteMotif");
    ensureEnteteExp_(COL_EXP.CONTACT_NOM, "ContactNom");
    ensureEnteteExp_(COL_EXP.CONTACT_TEL, "ContactTel");
    ensureEnteteExp_(COL_EXP.COMMENTAIRE_LIVRAISON, "CommentaireLivraison");
    contactTelEnTexte_();
  }

  const shCmd = getSheet("COMMANDES");
  const shExp = getSheet("EXPEDITIONS");
  const t0 = now();
  const cmdId = genId();
  const createdExps = [];

  // Verrou : le contrôle anti-doublon et l'écriture doivent être indivisibles (deux commerciaux en même temps)
  const lockCmd = LockService.getScriptLock(); lockCmd.waitLock(20000);
  try {
  const conflits = cmdConflitsActifs_(saisieCmd.nums, expeditions.map(function(x) { return x.zone; }));
  if (conflits.length) throw new Error(cmdMessageConflits_(conflits));

  shCmd.appendRow([cmdId, numCmdNav || "", site || "", commercialEmail, t0, "", "en_attente", t0, nomClient || ""]);

  expeditions.forEach(exp => {
    const expId = genId();
    const codeRetrait = genCodeRetrait();
    // 33 colonnes : ID..NomActeurResponsable (29) + ModeLivraison + DatePrevue + ChauffeurFlotteId + ConfirmeNAV
    shExp.appendRow([
      expId, cmdId, expId, exp.zone || "",
      t0, "", "",
      "", "", "", "",
      "en_attente", "", "",
      "", "", "", "",
      "", "", t0,
      "", "", "",
      "", codeRetrait,
      params.commercialNom || commercialEmail, "", "",
      // Étendu flotte
      mode, datePrevue, "", false,
      "",              // ARCHIVED_AT
      numCmdNav || "", // NUM_CMD_NAV_LOCAL — copie initiale complète
      "",              // EXP_PARENT_ID — vide, ce n'est pas un reliquat
      urgent ? true : "", // URGENT
      attenteMotif,       // ATTENTE_MOTIF
      contact.nom,        // CONTACT_NOM
      contact.tel,        // CONTACT_TEL
      commentaire,        // COMMENTAIRE_LIVRAISON
    ]);
    addEvenement(expId, "T0", commercialEmail, params.commercialNom || commercialEmail, t0,
      "Instruction de préparation — " + (mode === "interne"
        ? `livraison interne ${attenteMotif ? "NON PROGRAMMÉE (" + ATTENTE_MOTIFS[attenteMotif].toLowerCase() + ")" : urgent ? "URGENTE jour même" : "(prévue " + datePrevue + ")"}` +
          (contact.tel || contact.nom ? " — contact : " + (contact.nom ? contact.nom + " " : "") + contact.tel : "") +
          (commentaire ? " — précision : " + commentaire : "")
        : "livraison externe"));
    createdExps.push({
      id: expId,
      numExpedition: expId,
      zone: exp.zone,
      magasinLabel: exp.magasinLabel || exp.zone || "",
      magasinEmail: exp.magasinEmail || "",
      magasinNom: exp.magasinNom || "",
      codeRetrait: codeRetrait,
      modeLivraison: mode,
      dateLivraisonPrevue: datePrevue || null,
      urgent: urgent,
      attenteMotif: attenteMotif,
      attenteLibelle: attenteMotif ? ATTENTE_MOTIFS[attenteMotif] : "",
      contactNom: contact.nom,
      contactTel: contact.tel,
      commentaireLivraison: commentaire,
      modeLivraisonPrevu: mode,
    });

    // Si livraison interne, créer une ligne dans SUIVI_LIVRAISON_INTERNE
    if (mode === "interne") {
      const shSuivi = getSheet("SUIVI_LIVRAISON_INTERNE");
      shSuivi.appendRow([
        genId(), expId, datePrevue, "", "",
        "", "",
        "", "",
        "en_attente", "", "",
        false, "",
        false, "", "livraison",   // AttributionValidee, PrepareVeille, TypeMouvement
      ]);
    }
  });
  } finally { lockCmd.releaseLock(); }

  notifyT0(cmdId, numCmdNav, nomClient, site, commercialEmail, params.commercialNom, createdExps);
  if (urgent) notifierUrgence_(numCmdNav, nomClient, site, params.commercialNom || commercialEmail, createdExps);

  return { ok: true, cmdId, expeditions: createdExps };
}

/** Écrit l'en-tête d'une colonne ajoutée après coup (feuilles déjà en production). */
/** Contact sur place d'une livraison interne : facultatif (nom et téléphone). Un téléphone saisi doit être complet (8 chiffres au moins). */
function contactLivraison_(nom, tel) {
  const n = String(nom || "").replace(/\s+/g, " ").trim().substring(0, 80);
  const t = String(tel || "").replace(/[^\d+ ().-]/g, "").replace(/\s+/g, " ").trim().substring(0, 30);
  if (t && t.replace(/\D/g, "").length < 8) throw new Error("Le numéro de téléphone du contact est incomplet (8 chiffres au moins), ou laissez-le vide");
  return { nom: n, tel: t };
}

/** Précision libre du commercial sur la livraison interne (longueur du camion, accès, horaires…). */
function commentaireLivraison_(texte) {
  return String(texte || "").replace(/\s+/g, " ").trim().substring(0, 300);
}

/** Colonne du téléphone de contact en texte (sinon Sheets enregistre « 771234567 » comme un nombre et perd les « 0 » ou « + » du début). Une fois par filiale. */
function contactTelEnTexte_() {
  try {
    const p = propsF_();
    if (p.getProperty("CONTACT_TEL_TEXTE")) return;
    const sh = getSheet("EXPEDITIONS");
    sh.getRange(2, COL_EXP.CONTACT_TEL, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat("@");
    p.setProperty("CONTACT_TEL_TEXTE", "1");
  } catch (e) { console.error("contactTelEnTexte_ : " + e.message); }
}

function ensureEnteteExp_(colIdx, libelle) {
  try {
    const sh = getSheet("EXPEDITIONS");
    const cell = sh.getRange(1, colIdx);
    if (!cell.getValue()) cell.setValue(libelle);
  } catch (e) {}
}

/** Mentions Chat des responsables des chauffeurs actifs de la filiale (texte vide s'il n'y en a pas). */
function chefsFlotteMention_() {
  try {
    return sheetToObjects(getSheet("UTILISATEURS"), COL_USR)
      .filter(function(u) { return u.ROLE === "chef_flotte" && u.ACTIF !== false && String(u.ACTIF).toUpperCase() !== "FALSE" && u.EMAIL; })
      .map(function(u) { return mention(u.EMAIL); })
      .join(" ");
  } catch (e) { console.error("chefsFlotteMention_ : " + e.message); return ""; }
}

/** Alerte Chat : livraison interne jour même → prévient le responsable des chauffeurs. */
function notifierUrgence_(numCmdNav, nomClient, site, commercial, exps) {
  try {
    const cm = chefsFlotteMention_();
    const chefs = cm ? [cm] : [];
    sendChatMessage({
      text: "🚨 *LIVRAISON URGENTE — jour même* (flotte DMC)\n" +
            "N° Commande : " + (numCmdNav || "—") + (nomClient ? " · Client : " + nomClient : "") + " · Site : " + (site || "—") + "\n" +
            "Magasin(s) : " + exps.map(function(x) { return x.magasinLabel || x.zone; }).join(", ") + "\n" +
            "Demandée par " + commercial +
            (chefs.length ? "\n📣 " + chefs.join(" ") + " — merci d'attribuer un chauffeur et un véhicule aujourd'hui." : "") +
            "\n👉 " + frontUrl_() + "#/flotte/aujourdhui"
    });
  } catch (e) { console.error("notifierUrgence_ : " + e.message); }
}

function serializeCommande(cmd, exps) {
  const serialExps = exps.map(e => ({
    id: e.ID, cmdId: e.CMD_ID,
    numExpedition: e.NUM_EXPEDITION,
    zone: e.ZONE,
    t0: e.T0 || null, t1: e.T1 || null, t2: e.T2 || null, tSortieSite: e.T_SORTIE_SITE || null,
    statut: e.STATUT,
    motifRetard: e.MOTIF_RETARD || null,
    commentaireRetard: e.COMMENTAIRE_RETARD || null,
    plaque: e.PLAQUE || null,
    chauffeur: e.CHAUFFEUR || null,
    numeroBL: e.NUMERO_BL || null,
    responsableEmail: e.RESPONSABLE_EMAIL || null,
    chefPosteEmail: e.CHEF_POSTE_EMAIL || null,
    dureePreparation: dureeMin(e.T0, e.T1),
    dureeService: dureeService_(e),  // depuis l'entrée du client sur place
  }));

  return {
    id: cmd.ID,
    numCmdNav: cmd.NUM_CMD_NAV,
    nomClient: cmd.NOM_CLIENT || null,
    site: cmd.SITE,
    commercialEmail: cmd.COMMERCIAL_EMAIL,
    t0: cmd.T0 || null,
    t1: cmd.T1 || null,
    statut: cmd.STATUT,
    createdAt: cmd.CREATED_AT,
    expeditions: serialExps,
  };
}

// ─── EXPÉDITIONS ──────────────────────────────────────────────────────────────

/**
 * Déduit le site (Dakar / Diamniadio) à partir du label de zone d'une expédition.
 * Utilisé pour le cloisonnement chef_poste : un chef de poste sur site Dakar
 * ne doit JAMAIS voir les commandes Diamniadio et inversement.
 * Convention : les labels magasin contiennent le nom du site sauf "Atelier SAV Colobane"
 * (qui est à Dakar, à Colobane).
 */
function zoneToSite(zone) {
  var z = String(zone || "").toLowerCase();
  // Filiale : le site est celui dont le nom figure dans le nom du magasin (le plus long d'abord : « Saint-Louis » avant « Louis »)
  var sites = sitesFiliale_().slice().sort(function(a, b) { return b.length - a.length; });
  for (var i = 0; i < sites.length; i++) { if (z.indexOf(sites[i].toLowerCase()) !== -1) return sites[i]; }
  if (!estPrincipale_()) return sites.length ? sitesFiliale_()[0] : "";
  if (z.indexOf("diamniadio") !== -1) return "Diamniadio";
  return "Dakar";
}

/**
 * Détecte si une expédition est une commande Showroom (retrait client à pied,
 * porte du showroom) par opposition à Parc Acier / Dépôt Quincaillerie
 * (camion, portail principal, poste de garde).
 * Utilisé pour router vers le bon jalon d'entrée : agent_showroom vs chef_poste.
 */
function zoneEstShowroom(zone) {
  return String(zone || "").toLowerCase().indexOf("showroom") !== -1;
}

/**
 * Liste les expéditions.
 *
 * Sécurité : si acteurEmail est fourni ET que l'utilisateur est un chef_poste,
 * on IMPOSE un filtre par site (celui du chef de poste). Aucun paramètre client
 * ne peut contourner ce filtre — c'est un cloisonnement serveur.
 * Un agent_showroom est cloisonné à la fois par site ET par zone (Showroom
 * uniquement — jamais Parc Acier / Dépôt Quincaillerie).
 * Le poste de garde est limité à son site et ne voit jamais le showroom.
 * Pour un responsable magasin, on limite aussi à sa zone (magasin).
 * Les autres rôles (admin, controleur, commercial, chef_flotte) voient tout.
 */
function getExpeditions(params) {
  const sh = getSheet("EXPEDITIONS");
  let exps = sheetToObjects(sh, COL_EXP);

  // Par défaut on exclut les expéditions archivées par l'admin.
  // includeArchived=true permet à l'admin de consulter les archives.
  if (!params.includeArchived) {
    exps = exps.filter(function(e) { return !e.ARCHIVED_AT; });
  }

  // Cloisonnement serveur basé sur le rôle du demandeur
  if (params.acteurEmail) {
    var users = sheetToObjects(getSheet("UTILISATEURS"), COL_USR);
    var acteur = users.find(function(u) {
      return u.EMAIL && u.EMAIL.toLowerCase() === String(params.acteurEmail).toLowerCase();
    });
    if (acteur) {
      if ((acteur.ROLE === "controleur" || acteur.ROLE === "coordinateur") && acteur.SITE) {
        exps = exps.filter(function(e) { return siteAutorise_(acteur, zoneToSite(e.ZONE)); });
      } else if (acteur.ROLE === "chef_poste") {
        // Poste de garde : son site ET jamais le showroom (porte à part, gérée par l'agent showroom)
        exps = exps.filter(function(e) {
          return siteAutorise_(acteur, zoneToSite(e.ZONE)) && !zoneEstShowroom(e.ZONE);
        });
      } else if (acteur.ROLE === "agent_showroom" && acteur.SITE) {
        // Agent showroom : cloisonné à son site ET uniquement aux commandes Showroom
        // (jamais Parc Acier / Dépôt Quincaillerie, qui restent au poste de garde).
        exps = exps.filter(function(e) {
          return siteAutorise_(acteur, zoneToSite(e.ZONE)) && zoneEstShowroom(e.ZONE);
        });
      } else if (acteur.ROLE === "responsable") {
        // Responsable → sa zone. Match tolérant : l'utilisateur peut avoir
        // "Parc" en ZONE alors que l'expédition est "Parc Diamniadio" — on
        // vérifie l'inclusion dans les deux sens.
        // FALLBACK CRITIQUE : si le filtre ZONE ne matche RIEN (config admin
        // approximative), on retombe sur le SITE — sinon le responsable
        // se retrouve à écran vide alors que sa livraison EST dans le système.
        var uz = String(acteur.ZONE || "").toLowerCase().trim();
        if (uz) {
          var byZone = exps.filter(function(e) {
            var ez = String(e.ZONE || "").toLowerCase().trim();
            return ez.indexOf(uz) !== -1 || uz.indexOf(ez) !== -1;
          });
          if (byZone.length > 0) {
            exps = byZone;
          } else if (acteur.SITE) {
            // Aucun match sur la zone → probable erreur de config UTILISATEURS.
            // On garde tout le site pour ne rien cacher — mieux voir un peu
            // trop que rien du tout, l'admin corrigera la ZONE dans Sheets.
            exps = exps.filter(function(e) { return siteAutorise_(acteur, zoneToSite(e.ZONE)); });
          }
        } else if (acteur.SITE) {
          exps = exps.filter(function(e) { return siteAutorise_(acteur, zoneToSite(e.ZONE)); });
        }
      }
      // admin, commercial, chef_flotte : pas de filtre serveur (voient tout)
    }
  }

  // Filtres optionnels demandés par le client (site permet aussi de rétrécir)
  if (params.cmdId) exps = exps.filter(e => e.CMD_ID === params.cmdId);
  if (params.zone)  exps = exps.filter(e => e.ZONE === params.zone);
  if (params.site)  exps = exps.filter(function(e) { return zoneToSite(e.ZONE) === params.site; });
  if (params.statut) exps = exps.filter(e => e.STATUT === params.statut);
  return exps.map(e => serializeExp(e));
}

/**
 * Vérifie que l'appelant est un admin actif. Sinon throw.
 * Utilisé pour les actions destructrices ou sensibles.
 */
function assertAdmin(acteurEmail) {
  if (!acteurEmail) throw new Error("acteurEmail requis");
  var users = sheetToObjects(getSheet("UTILISATEURS"), COL_USR);
  var u = users.find(function(x) {
    return x.EMAIL && x.EMAIL.toLowerCase() === String(acteurEmail).toLowerCase() && x.ACTIF;
  });
  if (!u) throw new Error("Compte non reconnu ou désactivé");
  if (u.ROLE !== "admin") throw new Error("Réservé à l'administrateur");
  return u;
}

/**
 * Archive plusieurs expéditions (soft-delete admin).
 * Marque la colonne ARCHIVED_AT avec le timestamp. Filtré par getExpeditions.
 * Ne supprime aucune donnée — la ligne reste dans le Sheet, l'audit reste intact.
 */
function archiveExpeditions(params) {
  var admin = assertAdmin(params.acteurEmail);
  var ids = params.expIds || [];
  if (!Array.isArray(ids) || ids.length === 0) throw new Error("expIds requis (tableau non vide)");
  var ts = now();
  ids.forEach(function(id) {
    updateExpCol(id, COL_EXP.ARCHIVED_AT, ts);
    addEvenement(id, "ARCHIVE", admin.EMAIL, admin.NOM, ts, "Expédition archivée par admin");
  });
  return { ok: true, count: ids.length, timestamp: ts };
}

/**
 * Restaure des expéditions archivées.
 */
function unarchiveExpeditions(params) {
  var admin = assertAdmin(params.acteurEmail);
  var ids = params.expIds || [];
  if (!Array.isArray(ids) || ids.length === 0) throw new Error("expIds requis (tableau non vide)");
  var ts = now();
  ids.forEach(function(id) {
    updateExpCol(id, COL_EXP.ARCHIVED_AT, "");
    addEvenement(id, "UNARCHIVE", admin.EMAIL, admin.NOM, ts, "Expédition désarchivée par admin");
  });
  return { ok: true, count: ids.length };
}

function getExpedition(params) {
  if (!params.id) throw new Error("ID requis");
  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === params.id);
  if (!exp) return { error: "Expédition non trouvée" };
  return serializeExp(exp);
}

function addExpedition(params) {
  // Bug #4 fix : appendRow doit écrire les 29 colonnes (auparavant 18, le codeRetrait
  // n'était pas généré → impossible de valider le chargement après).
  const { cmdId, zone, commercialEmail, commercialNom } = params;
  if (!cmdId || !zone) throw new Error("cmdId et zone requis");
  const sh = getSheet("EXPEDITIONS");
  const t0 = now();
  const expId = genId();
  const codeRetrait = genCodeRetrait();
  sh.appendRow([
    expId, cmdId, expId, zone,
    t0, "", "",                                  // T0, TEntreeSite, TArriveeGuichet
    "", "", "", "",                              // T1, T2, TChargementFini, TSortieSite
    "en_attente", "", "",                        // Statut, MotifRetard, CommentaireRetard
    "", "", "", "",                              // Plaque, Chauffeur, NumeroBL, PhotoChargement
    "", "", t0,                                  // ResponsableEmail, ChefPosteEmail, CreatedAt
    "", "", "",                                  // ValidationControleur, ControleurEmail, CommentaireControleur
    "", codeRetrait,                             // TelChauffeur, CodeRetrait
    commercialNom || commercialEmail, "", ""     // NomActeurCommercial, NomActeurGarde, NomActeurResponsable
  ]);
  addEvenement(expId, "T0", commercialEmail, commercialNom || commercialEmail, t0, "Expédition ajoutée");
  return { ok: true, expId, zone, codeRetrait };
}

/**
 * Récupère le codeRetrait d'une expédition — restreint à admin OU commercial créateur.
 * Trace chaque accès dans EVENEMENTS (audit trail) parce que c'est sensible :
 * c'est la clé anti-triche du système.
 */
function getCodeRetrait(params) {
  const { expId, acteurEmail } = params;
  if (!expId) throw new Error("expId requis");
  if (!acteurEmail) throw new Error("acteurEmail requis (pour audit)");

  // Vérifier que le demandeur est un compte valide et actif
  const shUsr = getSheet("UTILISATEURS");
  const users = sheetToObjects(shUsr, COL_USR);
  const requester = users.find(function(u) {
    return u.EMAIL && u.EMAIL.toLowerCase() === acteurEmail.toLowerCase() && u.ACTIF;
  });
  if (!requester) throw new Error("Compte non reconnu ou désactivé");

  // Récupérer l'expédition
  const shExp = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(shExp, COL_EXP);
  const exp = exps.find(function(e) { return e.ID === expId; });
  if (!exp) throw new Error("Expédition introuvable");

  // Récupérer la commande pour vérifier qui en est le commercial
  const shCmd = getSheet("COMMANDES");
  const cmds = sheetToObjects(shCmd, COL_CMD);
  const cmd = cmds.find(function(c) { return c.ID === exp.CMD_ID; });

  // Règle d'accès : admin OU n'importe quel commercial actif (peu importe le site —
  // un client peut retirer sa commande dans un autre site que celui du commercial
  // qui a créé la demande, et le commercial sur place doit pouvoir lui donner le code).
  const isAdmin = requester.ROLE === "admin";
  const isCommercial = requester.ROLE === "commercial";
  const isOwner =
    cmd && cmd.COMMERCIAL_EMAIL &&
    String(cmd.COMMERCIAL_EMAIL).toLowerCase() === acteurEmail.toLowerCase();

  if (!isAdmin && !isCommercial) {
    throw new Error("Accès refusé — le code n'est consultable que par un commercial ou l'admin.");
  }

  // Audit trail systématique
  addEvenement(
    expId, "CODE_VIEW", acteurEmail, requester.NOM, now(),
    "Code retrait consulté par " + requester.ROLE + (isAdmin ? " (admin)" : isOwner ? " (owner)" : " (autre site)")
  );

  return {
    ok: true,
    expId: exp.ID,
    codeRetrait: String(exp.CODE_RETRAIT || ""),
    numCmdNav: cmd ? cmd.NUM_CMD_NAV : "",
    nomClient: cmd ? cmd.NOM_CLIENT : "",
    zone: exp.ZONE,
    consultedAt: now(),
    consultedByRole: requester.ROLE,
  };
}

// Cache des commandes pour serializeExp (rechargé une fois par requête)
let _cmdsCache = null;
function getCmdsCache() {
  if (!_cmdsCache) {
    const sh = getSheet("COMMANDES");
    const rows = sheetToObjects(sh, COL_CMD);
    _cmdsCache = {};
    rows.forEach(r => { _cmdsCache[r.ID] = r; });
  }
  return _cmdsCache;
}

function serializeExp(e) {
  const cmds = getCmdsCache();
  const cmd  = cmds[e.CMD_ID] || {};
  return {
    id: e.ID, cmdId: e.CMD_ID,
    // Si l'expédition a été scindée (chargement partiel), NUM_CMD_NAV_LOCAL
    // contient SA propre sous-liste de commandes NAV, différente du numCmdNav
    // global de la Commande. Repli sur celui de la Commande pour les
    // expéditions créées avant l'introduction de cette colonne.
    numCmdNav: e.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "",
    nomClient: cmd.NOM_CLIENT  || "",
    commercialEmail: cmd.COMMERCIAL_EMAIL || "",
    expParentId: e.EXP_PARENT_ID || null,
    magasinLabel: e.ZONE || "",   // ZONE stocke le label du magasin
    numExpedition: e.NUM_EXPEDITION, zone: e.ZONE,
    // Jalons v2
    t0: e.T0 || null,
    tEntreeSite: e.T_ENTREE_SITE || null,
    tArriveeGuichet: e.T_ARRIVEE_GUICHET || null,
    t1: e.T1 || null,
    t2: e.T2 || null,
    tChargementFini: e.T_CHARGEMENT_FINI || null,
    tSortieSite: e.T_SORTIE_SITE || null,
    statut: e.STATUT,
    motifRetard: e.MOTIF_RETARD || null,
    commentaireRetard: e.COMMENTAIRE_RETARD || null,
    plaque: e.PLAQUE || null, chauffeur: e.CHAUFFEUR || null,
    numeroChauffeur: e.TEL_CHAUFFEUR || null,
    numeroBL: e.NUMERO_BL || null,
    photoChargement: e.PHOTO_CHARGEMENT || null,
    responsableEmail: e.RESPONSABLE_EMAIL || null,
    chefPosteEmail: e.CHEF_POSTE_EMAIL || null,
    nomActeurCommercial: e.NOM_ACTEUR_COMMERCIAL || "",
    nomActeurGarde: e.NOM_ACTEUR_GARDE || "",
    nomActeurResponsable: e.NOM_ACTEUR_RESPONSABLE || "",
    validationControleur: e.VALIDATION_CONTROLEUR || null,
    controleurEmail: e.CONTROLEUR_EMAIL || null,
    commentaireControleur: e.COMMENTAIRE_CONTROLEUR || null,
    dureePreparation: dureeMin(e.T1, e.T2),
    dureeService: dureeService_(e),
    dureeAttente: dureeMin(e.T0, e.T_ENTREE_SITE),
    // Champs module flotte interne
    modeLivraison: e.MODE_LIVRAISON || "externe",
    urgent: e.URGENT === true || String(e.URGENT).toUpperCase() === "TRUE",
    attenteMotif: attenteMotifDe_(e), attenteLibelle: ATTENTE_MOTIFS[attenteMotifDe_(e)] || "",
    contactNom: e.CONTACT_NOM ? String(e.CONTACT_NOM) : "", contactTel: e.CONTACT_TEL ? String(e.CONTACT_TEL) : "",   // Sheets range un numéro tapé en nombre : toujours renvoyer du texte
    commentaireLivraison: e.COMMENTAIRE_LIVRAISON ? String(e.COMMENTAIRE_LIVRAISON) : "",
    dateLivraisonPrevue: e.DATE_LIVRAISON_PREVUE || null,
    chauffeurFlotteId: e.CHAUFFEUR_FLOTTE_ID || null,
    confirmeNav: e.CONFIRME_NAV === true || e.CONFIRME_NAV === "TRUE" || e.CONFIRME_NAV === "VRAI",
    // Photos de chargement (Drive)
    nbPhotosChargement: (getPhotosIndex_()[e.ID] || {}).n || 0,
    dossierPhotosUrl: (getPhotosIndex_()[e.ID] || {}).folderUrl || null,
  };
}

// ─── JALONS ───────────────────────────────────────────────────────────────────

/**
 * T0 — Instruction de préparation (créé à la création de la commande)
 * Rappel séparé si besoin de re-notifier
 */
function jalonT0(params) {
  const { expId, acteurEmail, acteurNom } = params;
  const ts = now();
  updateExpCol(expId, COL_EXP.T0, ts);
  updateExpCol(expId, COL_EXP.STATUT, "en_attente");
  addEvenement(expId, "T0", acteurEmail, acteurNom, ts);
  return { ok: true, t0: ts };
}

// ─── JALONS V2 ────────────────────────────────────────────────────────────────

/**
 * Entrée site — Chef de poste enregistre l'arrivée du camion (plaque + chauffeur)
 * Accepte aussi des photos optionnelles : photoPlaqueUrl, photoPermisUrl (data URL JPEG).
 * Les photos sont stockées dans la feuille MEDIAS, pas directement dans EXPEDITIONS.
 */
function jalonEntreeSite(params) {
  const { expId, acteurEmail, acteurNom, plaque, chauffeur, numeroChauffeur,
          photoPlaqueUrl, photoPermisUrl } = params;
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");
  if (!plaque || !chauffeur) throw new Error("Plaque et nom du chauffeur obligatoires");

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition non trouvée");
  if (exp.T_ENTREE_SITE) throw new Error("Entrée site déjà enregistrée");
  if (zoneEstShowroom(exp.ZONE)) {
    throw new Error("Commande Showroom — l'entrée doit être autorisée par l'agent showroom, pas le poste de garde.");
  }

  const ts = now();
  updateExpCol(expId, COL_EXP.T_ENTREE_SITE, ts);
  updateExpCol(expId, COL_EXP.PLAQUE, plaque);
  updateExpCol(expId, COL_EXP.CHAUFFEUR, chauffeur);
  if (numeroChauffeur) updateExpCol(expId, COL_EXP.TEL_CHAUFFEUR, numeroChauffeur);
  updateExpCol(expId, COL_EXP.CHEF_POSTE_EMAIL, acteurEmail);
  updateExpCol(expId, COL_EXP.NOM_ACTEUR_GARDE, acteurNom || acteurEmail);
  updateExpCol(expId, COL_EXP.STATUT, "entree_site");
  addEvenement(expId, "ENTREE_SITE", acteurEmail, acteurNom, ts, `Entrée site — ${plaque} · ${chauffeur}`);

  // Photos optionnelles : stockées dans la feuille MEDIAS
  if (photoPlaqueUrl)  addMediaInternal(expId, "plaque",  photoPlaqueUrl,  acteurEmail, ts);
  if (photoPermisUrl)  addMediaInternal(expId, "permis",  photoPermisUrl,  acteurEmail, ts);

  // Notifier le responsable magasin
  const cmds = getCmdsCache();
  const cmd = cmds[exp.CMD_ID] || {};
  notifyEntreeSite(exp, cmd, acteurNom, acteurEmail, ts, plaque, chauffeur);

  return { ok: true, tEntreeSite: ts };
}

/**
 * Entrée Showroom — l'agent de sécurité du showroom autorise le client à
 * entrer par la porte du showroom (pas le portail principal / poste de garde).
 * Le client peut se présenter à pied OU en véhicule (parking showroom) :
 *   - modeArrivee: "pieton"   → aucune immatriculation requise
 *   - modeArrivee: "vehicule" → plaque (immatriculation) requise
 *
 * Sécurité : réservé aux commandes Showroom, et un agent showroom ne peut
 * autoriser que les commandes de SON site (Dakar ou Diamniadio) — vérifié
 * ici en plus du cloisonnement déjà appliqué côté lecture (getExpeditions).
 */
function jalonEntreeShowroom(params) {
  const { expId, acteurEmail, acteurNom, plaque } = params;
  const modeArrivee = (params.modeArrivee || "pieton").trim();
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");
  if (["pieton", "vehicule"].indexOf(modeArrivee) === -1) {
    throw new Error("modeArrivee invalide (attendu : \"pieton\" ou \"vehicule\")");
  }
  if (modeArrivee === "vehicule" && !plaque) {
    throw new Error("Immatriculation requise pour une entrée en véhicule");
  }

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition non trouvée");
  if (exp.T_ENTREE_SITE) throw new Error("Entrée déjà enregistrée");
  if (!zoneEstShowroom(exp.ZONE)) {
    throw new Error("Cette commande n'est pas une commande Showroom.");
  }

  // Vérifie que l'agent showroom agit bien sur son propre site
  const users = sheetToObjects(getSheet("UTILISATEURS"), COL_USR);
  const acteur = users.find(function(u) {
    return u.EMAIL && u.EMAIL.toLowerCase() === String(acteurEmail).toLowerCase() && u.ACTIF;
  });
  if (acteur && acteur.ROLE === "agent_showroom" && acteur.SITE
      && !siteAutorise_(acteur, zoneToSite(exp.ZONE))) {
    throw new Error("Cette commande Showroom concerne l'autre site — vous ne pouvez pas l'autoriser.");
  }

  const ts = now();
  updateExpCol(expId, COL_EXP.T_ENTREE_SITE, ts);
  if (modeArrivee === "vehicule") updateExpCol(expId, COL_EXP.PLAQUE, plaque);
  updateExpCol(expId, COL_EXP.CHEF_POSTE_EMAIL, acteurEmail);
  updateExpCol(expId, COL_EXP.NOM_ACTEUR_GARDE, acteurNom || acteurEmail);
  updateExpCol(expId, COL_EXP.STATUT, "entree_site");
  const detail = modeArrivee === "vehicule"
    ? `Client autorisé à entrer (showroom) — véhicule, plaque ${plaque}`
    : "Client autorisé à entrer (showroom) — à pied";
  addEvenement(expId, "ENTREE_SHOWROOM", acteurEmail, acteurNom, ts, detail);

  const cmds = getCmdsCache();
  const cmd = cmds[exp.CMD_ID] || {};
  notifyEntreeShowroom(exp, cmd, acteurNom, acteurEmail, ts, modeArrivee, plaque);

  return { ok: true, tEntreeSite: ts };
}

/**
 * Entrée site groupée — un même camion vient chercher plusieurs expéditions.
 * Utilisé quand un client a plusieurs livraisons en attente sur le même site
 * (ex: ZHENGTAI GROUP → Parc Diamniadio + Showroom Diamniadio).
 *
 * Le chef de poste saisit UNE SEULE FOIS plaque + chauffeur + photos ;
 * on met à jour toutes les expéditions passées en paramètre, puis on envoie
 * UNE SEULE notification Chat qui mentionne :
 *   - tous les responsables magasin des zones concernées (dédupliqués)
 *   - tous les commerciaux ayant créé les commandes (dédupliqués)
 *   - JAMAIS le chef de poste lui-même (même s'il est aussi commercial/responsable)
 */
function jalonEntreeSiteBatch(params) {
  const { expIds, acteurEmail, acteurNom, plaque, chauffeur, numeroChauffeur,
          photoPlaqueUrl, photoPermisUrl } = params;
  if (!expIds || !Array.isArray(expIds) || expIds.length === 0)
    throw new Error("expIds (tableau non vide) requis");
  if (!acteurEmail) throw new Error("acteurEmail requis");
  if (!plaque || !chauffeur)
    throw new Error("Plaque et nom du chauffeur obligatoires");

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const targets = expIds.map(function(id) {
    var e = exps.find(function(x) { return x.ID === id; });
    if (!e) throw new Error("Expédition non trouvée : " + id);
    if (e.T_ENTREE_SITE) throw new Error("Entrée déjà enregistrée pour " + id);
    return e;
  });

  const ts = now();
  targets.forEach(function(exp) {
    updateExpCol(exp.ID, COL_EXP.T_ENTREE_SITE, ts);
    updateExpCol(exp.ID, COL_EXP.PLAQUE, plaque);
    updateExpCol(exp.ID, COL_EXP.CHAUFFEUR, chauffeur);
    if (numeroChauffeur) updateExpCol(exp.ID, COL_EXP.TEL_CHAUFFEUR, numeroChauffeur);
    updateExpCol(exp.ID, COL_EXP.CHEF_POSTE_EMAIL, acteurEmail);
    updateExpCol(exp.ID, COL_EXP.NOM_ACTEUR_GARDE, acteurNom || acteurEmail);
    updateExpCol(exp.ID, COL_EXP.STATUT, "entree_site");
    addEvenement(exp.ID, "ENTREE_SITE", acteurEmail, acteurNom, ts,
      "Entrée site groupée (" + targets.length + " livraisons) — " + plaque + " · " + chauffeur);
    if (photoPlaqueUrl) addMediaInternal(exp.ID, "plaque", photoPlaqueUrl, acteurEmail, ts);
    if (photoPermisUrl) addMediaInternal(exp.ID, "permis", photoPermisUrl, acteurEmail, ts);
  });

  // Notification unique consolidée
  const cmds = getCmdsCache();
  notifyEntreeSiteBatch(targets, cmds, acteurNom, acteurEmail, ts, plaque, chauffeur);

  return { ok: true, tEntreeSite: ts, count: targets.length };
}

// ─── MÉDIAS (photos plaque, permis, signature, etc.) ───────────────────────────

/**
 * Ajout d'un média (photo) lié à une expédition.
 * Utilisé en interne par les jalons, ou exposé directement comme endpoint.
 */
function addMedia(params) {
  const { expId, type, dataUrl, acteurEmail } = params;
  if (!expId || !type || !dataUrl) throw new Error("expId, type et dataUrl requis");
  const id = addMediaInternal(expId, type, dataUrl, acteurEmail || "", now());
  return { ok: true, id };
}

function addMediaInternal(expId, type, dataUrl, acteurEmail, timestamp) {
  const sh = getSheet("MEDIAS");
  const id = genId();
  // Les images lourdes vont dans un classeur d'archives (le classeur principal restait trop volumineux) ;
  // MEDIAS ne garde alors la ligne d'index avec un marqueur. En cas de souci, repli sur l'ancien stockage : jamais de blocage terrain.
  let cellule = dataUrl;
  if (String(dataUrl).length > MEDIAS_SEUIL_ARCHIVE) {
    try {
      const a = archiveMediasActive_();
      a.sh.appendRow(ligneArchiveMedia_(id, dataUrl));
      cellule = MEDIAS_MARQUEUR + a.id;
    } catch (e) { console.error("Archive photo indisponible, repli sur MEDIAS : " + e.message); }
  }
  sh.appendRow([id, expId, type, cellule, acteurEmail || "", timestamp]);
  return id;
}

// ─── ARCHIVES DES PHOTOS (classeurs annexes) ─────────────────────────────────
const MEDIAS_MARQUEUR = "@arch:";
const MEDIAS_SEUIL_ARCHIVE = 2000;      // au-delà (caractères), l'image part en archive
const MEDIAS_MORCEAU = 45000;           // Google Sheets refuse plus de 50 000 caractères par cellule : l'image est coupée en morceaux
const MEDIAS_MORCEAUX_MAX = 24;
const MEDIAS_ARCHIVE_LIGNES_MAX = 250;  // ≈ 25 à 30 Mo par classeur d'archive

/** Une ligne d'archive : [ID, morceau 1, morceau 2, …]. */
function ligneArchiveMedia_(id, dataUrl) {
  const d = String(dataUrl), morceaux = [];
  // Chaque morceau commence par "~" : sans cela un morceau débutant par "+", "-" ou "=" serait pris pour une formule (#ERROR!)
  for (let i = 0; i < d.length; i += MEDIAS_MORCEAU - 1) morceaux.push("~" + d.slice(i, i + MEDIAS_MORCEAU - 1));
  if (morceaux.length > MEDIAS_MORCEAUX_MAX) throw new Error("image trop volumineuse pour l'archive");
  return [String(id)].concat(morceaux);
}

function archivesMedias_() {
  try { return JSON.parse(propsF_().getProperty("MEDIAS_ARCHIVES") || "[]"); } catch (e) { return []; }
}

/** Archive en cours (créée à la volée, une nouvelle quand elle est pleine). Renvoie { id, sh }. */
function archiveMediasActive_() {
  let liste = archivesMedias_();
  if (liste.length) {
    const sh = SpreadsheetApp.openById(liste[liste.length - 1]).getSheets()[0];
    if (sh.getLastRow() < MEDIAS_ARCHIVE_LIGNES_MAX) return { id: liste[liste.length - 1], sh: sh };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    liste = archivesMedias_();   // quelqu'un a pu la créer entre-temps
    if (liste.length) {
      const sh = SpreadsheetApp.openById(liste[liste.length - 1]).getSheets()[0];
      if (sh.getLastRow() < MEDIAS_ARCHIVE_LIGNES_MAX) return { id: liste[liste.length - 1], sh: sh };
    }
    const nom = "DMC Livraisons — photos " + (liste.length + 1) + (estPrincipale_() ? "" : " — " + (filialeCourante_().nom || ""));
    const ss = SpreadsheetApp.create(nom);
    const sh = ss.getSheets()[0];
    sh.setName("PHOTOS");
    sh.appendRow(["ID", "DataUrl"]);
    try { DriveApp.getFileById(ss.getId()).moveTo(DriveApp.getFileById(ssId_()).getParents().next()); } catch (e) {}
    liste.push(ss.getId());
    propsF_().setProperty("MEDIAS_ARCHIVES", JSON.stringify(liste));
    return { id: ss.getId(), sh: sh };
  } finally {
    lock.releaseLock();
  }
}

/** Remplace, dans la liste, les marqueurs « @arch:… » par l'image réelle (un classeur d'archive ouvert une seule fois). */
function joindreMorceaux_(cellules) {
  return cellules.map(function(c) { const t = String(c); return t.charAt(0) === "~" ? t.slice(1) : t; }).join("");
}
function resoudreMediasArchives_(medias) {
  const parArchive = {};
  medias.forEach(function(m) {
    const d = String(m.dataUrl || "");
    if (d.indexOf(MEDIAS_MARQUEUR) === 0) (parArchive[d.slice(MEDIAS_MARQUEUR.length)] = parArchive[d.slice(MEDIAS_MARQUEUR.length)] || []).push(m);
  });
  Object.keys(parArchive).forEach(function(aid) {
    let ids = [], sh = null;
    try {
      sh = SpreadsheetApp.openById(aid).getSheets()[0];
      const n = sh.getLastRow();
      ids = n > 1 ? sh.getRange(2, 1, n - 1, 1).getValues() : [];
    } catch (e) { console.error("Archive illisible " + aid + " : " + e.message); }
    parArchive[aid].forEach(function(m) {
      m.dataUrl = "";
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === String(m.id)) { m.dataUrl = joindreMorceaux_(sh.getRange(i + 2, 2, 1, MEDIAS_MORCEAUX_MAX).getValues()[0]); break; }
      }
    });
  });
}

/**
 * Déplace par lots les anciennes images de MEDIAS vers les archives (admin). Pour chaque image : copie, relecture de contrôle,
 * puis seulement remplacement de la cellule par le marqueur. Rien n'est supprimé avant vérification. Reprend où elle s'était arrêtée.
 */
function migrerMedias(params) {
  assertAdmin(params.acteurEmail);
  try { return migrerMediasCoeur_(params); }
  catch (e) { return { ok: false, erreur: "[" + (migrerMediasEtape_ || "?") + "] " + String(e.message || e).slice(0, 200) }; }
}
let migrerMediasEtape_ = "";
function migrerMediasCoeur_(params) {
  const debut = Date.now();
  const budget = Math.min(Math.max(Number(params.secondes) || 150, 20), 240) * 1000;
  migrerMediasEtape_ = "ouverture";
  const props = propsF_();
  const sh = getSheet("MEDIAS");
  const total = sh.getLastRow();
  let ligne = Math.max(2, Number(props.getProperty("MEDIAS_MIGR_CURSEUR")) || 2);
  let migrees = 0, caracteres = 0, erreur = "";
  const illisibles = [];
  const FEN = 6;
  while (ligne <= total && Date.now() - debut < budget && !erreur) {
    const n = Math.min(FEN, total - ligne + 1);
    migrerMediasEtape_ = "lecture lot " + ligne;
    let vals;
    try { vals = sh.getRange(ligne, 1, n, 6).getValues(); }
    catch (e1) {   // lot trop lourd à lire d'un coup : ligne par ligne, une ligne illisible est notée et laissée telle quelle
      vals = [];
      for (let k = 0; k < n; k++) {
        try { vals.push(sh.getRange(ligne + k, 1, 1, 6).getValues()[0]); }
        catch (e2) { vals.push(["", "", "", "", "", ""]); illisibles.push(ligne + k + " : " + String(e2.message || e2).slice(0, 80)); }
      }
    }
    const aMigrer = [];
    vals.forEach(function(r, i) { const d = String(r[3] || ""); if (d.length > MEDIAS_SEUIL_ARCHIVE && d.indexOf(MEDIAS_MARQUEUR) !== 0) aMigrer.push(i); });
    if (aMigrer.length) {
      try {
        migrerMediasEtape_ = "archive";
        const a = archiveMediasActive_();
        migrerMediasEtape_ = "copie";
        const debutA = a.sh.getLastRow() + 1;
        const copie = aMigrer.map(function(i) { return [String(vals[i][0]), String(vals[i][3])]; });
        copie.forEach(function(c) { a.sh.appendRow(ligneArchiveMedia_(c[0], c[1])); });
        SpreadsheetApp.flush();
        const rel = a.sh.getRange(debutA, 1, copie.length, 1 + MEDIAS_MORCEAUX_MAX).getValues();
        const detail = [];
        rel.forEach(function(r, k) {
          const lu = joindreMorceaux_(r.slice(1)).length;
          if (String(r[0]) !== copie[k][0] || lu !== copie[k][1].length) detail.push("k" + k + " cellules " + r.slice(1).map(function(c) { return String(c).length + ":" + String(c).slice(0, 8); }).join(",") + " id " + (String(r[0]) === copie[k][0] ? "ok" : "≠") + " attendu " + copie[k][1].length + " lu " + lu + " debutA " + debutA + " derniere " + a.sh.getLastRow());
        });
        migrerMediasEtape_ = "marqueur";
        if (detail.length) throw new Error("contrôle de la copie échoué ligne " + ligne + " : " + detail.join(" | "));
        const idsMaintenant = sh.getRange(ligne, 1, n, 1).getValues();   // aucune ligne n'a bougé entre-temps
        aMigrer.forEach(function(i, k) {
          if (String(idsMaintenant[i][0]) === String(vals[i][0])) {
            sh.getRange(ligne + i, COL_MED.DATA_URL).setValue(MEDIAS_MARQUEUR + a.id);
            migrees++; caracteres += copie[k][1].length;
          }
        });
        migrerMediasEtape_ = "enregistrement des marqueurs";
        SpreadsheetApp.flush();   // si le classeur principal refuse l'écriture, on le saura ici et non en silence
      } catch (e) { erreur = "[" + migrerMediasEtape_ + "] " + String(e.message || e).slice(0, 300); migrees = 0; caracteres = 0; break; }
    }
    ligne += n;
  }
  migrerMediasEtape_ = "curseur";
  props.setProperty("MEDIAS_MIGR_CURSEUR", String(ligne));
  return { ok: !erreur, erreur: erreur, illisibles: illisibles.slice(0, 10), migrees: migrees, megaCaracteres: Math.round(caracteres / 1e5) / 10,
           prochaineLigne: ligne, totalLignes: total, termine: ligne > total, archives: archivesMedias_().length, secondes: Math.round((Date.now() - debut) / 1000) };
}


/* ───────── Bascule vers un nouveau classeur principal ─────────
 * Quand le classeur atteint la taille maximale de Google Sheets, plus aucune écriture n'y est acceptée (même pour supprimer).
 * On copie donc tout vers un nouveau classeur, les photos étant rangées à part (archives) ; l'ancien reste intact comme sauvegarde.
 * Étapes reprenables : basculerClasseur (copie) → verifierBascule (comparaison) → appliquerBascule (change l'identifiant utilisé). */
function basculerClasseur(params) {
  assertAdmin(params.acteurEmail);
  if (!estPrincipale_()) throw new Error("Réservé au classeur principal");
  const debut = Date.now();
  const budget = Math.min(Math.max(Number(params.secondes) || 150, 20), 240) * 1000;
  const props = PropertiesService.getScriptProperties();
  let etat = null;
  try { etat = JSON.parse(props.getProperty("BASCULE_ETAT") || "null"); } catch (e) { etat = null; }
  let etape = "init";
  try {
    if (!etat) {
      const ancienId = ssId_();
      const nouveau = SpreadsheetApp.create("DMC Livraisons — classeur principal (nouveau)");
      try { DriveApp.getFileById(nouveau.getId()).moveTo(DriveApp.getFileById(ancienId).getParents().next()); } catch (e) {}
      etat = { ancien: ancienId, nouveau: nouveau.getId(), idx: 0, medias: 2, orphelines: archivesMedias_() };
      props.setProperty("MEDIAS_ARCHIVES", "[]");   // archives neuves : les lignes laissées par les essais précédents ne sont pas réutilisées
      props.setProperty("BASCULE_ETAT", JSON.stringify(etat));
    }
    const src = SpreadsheetApp.openById(etat.ancien), dst = SpreadsheetApp.openById(etat.nouveau);
    const feuilles = src.getSheets();
    while (etat.idx < feuilles.length && Date.now() - debut < budget) {
      const f = feuilles[etat.idx], nom = f.getName();
      etape = "onglet " + nom;
      if (nom === "MEDIAS") {
        if (!copierMediasVersNouveau_(f, dst, etat, props, debut, budget)) break;
      } else if (!dst.getSheetByName(nom)) {
        const reste = dst.getSheetByName("Copie de " + nom);
        if (reste) dst.deleteSheet(reste);
        const c = f.copyTo(dst); c.setName(nom);
        try { if (f.isSheetHidden()) c.hideSheet(); } catch (e) {}
      }
      etat.idx++;
      props.setProperty("BASCULE_ETAT", JSON.stringify(etat));
    }
    if (params.completer) {   // recopie d'un onglet qui aurait été omis
      feuilles.forEach(function(f) { if (!dst.getSheetByName(f.getName())) { const c = f.copyTo(dst); c.setName(f.getName()); } });
    }
    const termine = etat.idx >= feuilles.length;
    if (termine) { const vide = dst.getSheetByName("Feuille 1") || dst.getSheetByName("Sheet1"); if (vide && dst.getSheets().length > 1 && vide.getLastRow() === 0 && !src.getSheetByName(vide.getName())) { try { dst.deleteSheet(vide); } catch (e) {} } }
    return { ok: true, onglets: etat.idx, totalOnglets: feuilles.length, mediasProchaineLigne: etat.medias, termine: termine, nouveauId: etat.nouveau, secondes: Math.round((Date.now() - debut) / 1000) };
  } catch (e) {
    return { ok: false, erreur: "[" + etape + "] " + String(e.message || e).slice(0, 300), etat: etat, secondes: Math.round((Date.now() - debut) / 1000) };
  }
}
/** Recopie MEDIAS : les images volumineuses partent en archive (copie relue et vérifiée), le nouvel onglet ne garde que les marqueurs. */
function copierMediasVersNouveau_(src, dst, etat, props, debut, budget) {
  const nbCol = src.getLastColumn(), total = src.getLastRow();
  let d = dst.getSheetByName("MEDIAS");
  if (!d) {
    d = dst.insertSheet("MEDIAS");
    d.getRange(1, 1, 1, nbCol).setValues(src.getRange(1, 1, 1, nbCol).getValues()).setFontWeight("bold");
    d.setFrozenRows(1);
    etat.medias = 2;
  }
  while (etat.medias <= total && Date.now() - debut < budget) {
    const n = Math.min(6, total - etat.medias + 1);
    let lot;
    try { lot = src.getRange(etat.medias, 1, n, nbCol).getValues(); }
    catch (e1) { lot = []; for (let k = 0; k < n; k++) lot.push(src.getRange(etat.medias + k, 1, 1, nbCol).getValues()[0]); }
    const sortie = lot.map(function(r) { return r.slice(); });
    const gros = [];
    lot.forEach(function(r, i) { const x = String(r[3] || ""); if (x.length > MEDIAS_SEUIL_ARCHIVE && x.indexOf(MEDIAS_MARQUEUR) !== 0) gros.push(i); });
    if (gros.length) {
      const a = archiveMediasActive_();
      const debutA = a.sh.getLastRow() + 1;
      gros.forEach(function(i) { a.sh.appendRow(ligneArchiveMedia_(String(lot[i][0]), String(lot[i][3]))); });
      SpreadsheetApp.flush();
      const rel = a.sh.getRange(debutA, 1, gros.length, 1 + MEDIAS_MORCEAUX_MAX).getValues();
      gros.forEach(function(i, k) {
        if (String(rel[k][0]) !== String(lot[i][0]) || joindreMorceaux_(rel[k].slice(1)).length !== String(lot[i][3]).length)
          throw new Error("contrôle de la copie échoué (ligne " + (etat.medias + i) + ")");
        sortie[i][3] = MEDIAS_MARQUEUR + a.id;
      });
    }
    d.getRange(etat.medias, 1, n, nbCol).setValues(sortie);
    etat.medias += n;
    props.setProperty("BASCULE_ETAT", JSON.stringify(etat));
  }
  return etat.medias > total;
}
/** Lecture seule : activité du jour par heure, dernières tentatives échouées, état des archives photos et des tâches planifiées. */
function diagnosticSante(params) {
  assertAdmin(params.acteurEmail);
  const jour = String(params.jour || dakarJour_(Date.now()));
  const evts = sheetToObjects(getSheet("EVENEMENTS"), COL_EVT);
  const parHeure = {}, echecs = [];
  evts.forEach(function(x) {
    const ms = friseMs_(x.TIMESTAMP);
    if (ms === null || dakarJour_(ms) !== jour) return;
    const h = new Date(ms).toISOString().slice(11, 13);
    parHeure[h] = (parHeure[h] || 0) + 1;
    if (x.JALON === "TENTATIVE_ECHOUEE" || x.JALON === "ERREUR_DRIVE") echecs.push({ at: new Date(ms).toISOString(), jalon: x.JALON, exp: x.EXP_ID, qui: x.ACTEUR_EMAIL, message: String(x.COMMENTAIRE || "").slice(0, 220) });
  });
  const archives = archivesMedias_().map(function(a) {
    try { return { id: a.id || a, lignes: SpreadsheetApp.openById(a.id || a).getSheets()[0].getLastRow() }; } catch (e) { return { id: a.id || a, erreur: String(e.message).slice(0, 80) }; }
  });
  const declencheurs = ScriptApp.getProjectTriggers().map(function(t) { return t.getHandlerFunction() + " (" + t.getEventType() + ")"; });
  return { ok: true, jour: jour, classeur: ssId_(), evenementsParHeure: parHeure, echecs: echecs.slice(-40), archives: archives, declencheurs: declencheurs,
    dernierEchecChat: PropertiesService.getScriptProperties().getProperty("CHAT_DERNIER_ECHEC") || "" };
}
/** Ajoute une ligne au journal pour prouver que le classeur accepte les écritures, puis la relit. */
function testEcritureClasseur(params) {
  assertAdmin(params.acteurEmail);
  const sh = journalSheet_();
  const avant = sh.getLastRow();
  sh.appendRow([new Date().toISOString(), params.acteurEmail, "", "admin", "bascule_classeur", "Contrôle d'écriture après bascule vers le nouveau classeur", "", ssId_()]);
  SpreadsheetApp.flush();
  return { ok: sh.getLastRow() === avant + 1, classeur: ssId_(), lignes: sh.getLastRow() };
}
/** Compare l'ancien et le nouveau classeur, onglet par onglet (lignes, colonnes) sans rien modifier. */
function verifierBascule(params) {
  assertAdmin(params.acteurEmail);
  let etat = null;
  try { etat = JSON.parse(PropertiesService.getScriptProperties().getProperty("BASCULE_ETAT") || "null"); } catch (e) {}
  if (!etat) return { ok: false, erreur: "Aucune bascule en cours" };
  const src = SpreadsheetApp.openById(etat.ancien), dst = SpreadsheetApp.openById(etat.nouveau);
  const ecarts = [];
  src.getSheets().forEach(function(f) {
    const g = dst.getSheetByName(f.getName());
    if (!g) { ecarts.push(f.getName() + " : absent"); return; }
    if (f.getLastRow() !== g.getLastRow() || f.getLastColumn() !== g.getLastColumn())
      ecarts.push(f.getName() + " : " + f.getLastRow() + "x" + f.getLastColumn() + " → " + g.getLastRow() + "x" + g.getLastColumn());
  });
  const m = dst.getSheetByName("MEDIAS");
  let marqueurs = 0, grosRestants = 0;
  if (m && m.getLastRow() > 1) m.getRange(2, 4, m.getLastRow() - 1, 1).getValues().forEach(function(r) { const x = String(r[0] || ""); if (x.indexOf(MEDIAS_MARQUEUR) === 0) marqueurs++; else if (x.length > MEDIAS_SEUIL_ARCHIVE) grosRestants++; });
  return { ok: ecarts.length === 0 && grosRestants === 0, ecarts: ecarts, marqueurs: marqueurs, grosRestants: grosRestants, onglets: dst.getSheets().length, nouveauId: etat.nouveau };
}
/** Fait pointer le site sur le nouveau classeur (confirmation « BASCULER » ; refuse si la vérification n'est pas bonne). */
function appliquerBascule(params) {
  assertAdmin(params.acteurEmail);
  if (String(params.confirmation || "") !== "BASCULER") throw new Error("Confirmation requise : BASCULER");
  const v = verifierBascule(params);
  if (!v.ok) return { ok: false, erreur: "Vérification non conforme", verification: v };
  PropertiesService.getScriptProperties().setProperty("SS_ID_PRINCIPAL", v.nouveauId);
  FILIALE_REG_ = null;
  try { CacheService.getScriptCache().removeAll(["x"]); } catch (e) {}
  return { ok: true, nouveauId: v.nouveauId, ancienId: CONFIG.SPREADSHEET_ID };
}

/**
 * Récupère les médias d'une expédition (ou tous si pas d'expId).
 * Renvoie un tableau d'objets { id, expId, type, dataUrl, acteurEmail, timestamp }.
 */
function getMedias(params) {
  const sh = getSheet("MEDIAS");
  const all = sheetToObjects(sh, COL_MED);
  let filtered = all;
  if (params && params.expId) filtered = filtered.filter(m => m.EXP_ID === params.expId);
  if (params && params.type)  filtered = filtered.filter(m => m.TYPE === params.type);
  const res = filtered.map(m => ({
    id: m.ID, expId: m.EXP_ID, type: m.TYPE,
    dataUrl: m.DATA_URL, acteurEmail: m.ACTEUR_EMAIL, timestamp: m.TIMESTAMP,
  }));
  if (params && params.expId) resoudreMediasArchives_(res);   // l'image réelle est dans le classeur d'archive
  return res;
}

// ─── NON-CONFORMITÉS — REGISTRE, JUSTIFICATION, CONTRÔLE, ACTIONS CORRECTIVES ─────
//
// Une non-conformité (NC) est créée AUTOMATIQUEMENT quand une anomalie est détectée dans le flux
// (retard, plaque différente, sortie sans photos, attente excessive, validation trop rapide)
// ou MANUELLEMENT par le coordinateur / l'admin (constat terrain).
//
// Parcours en 4 étapes — chacune a UN acteur :
//   ouverte         → le RESPONSABLE du magasin explique (sous CONFIG.NC_DELAI_JUSTIF_H heures)
//   expliquee       → le COORDINATEUR tranche : « explication acceptée » (→ clôturée)
//                     ou « non-conformité confirmée » (→ action corrective avec échéance)
//   action_en_cours → le RESPONSABLE réalise l'action corrective avant l'échéance
//   cloturee        → terminé
// (Le statut « contestee » n'existe plus : les anciennes lignes sont lues comme « ouverte ».)

const NC_TYPES = {
  RETARD:            { label: "Retard de livraison (> 30 min)",       actif: true },
  PLAQUE:            { label: "Plaque différente de l'entrée",        actif: true },
  SORTIE_SANS_PHOTOS:{ label: "Sortie sans photos de chargement",     actif: true },
  ATTENTE:           { label: "Attente / blocage anormal",            actif: true },
  VALIDATION_RAPIDE: { label: "Arrivée validée trop vite",            actif: true },
  CONSTAT:           { label: "Constat terrain",                      actif: true },
  ERREUR_VALIDATION: { label: "Erreur de validation corrigée",        actif: true },
  RECLAMATION:       { label: "Réclamation du client",                actif: true },
};

const COL_NC = {
  ID:1, TYPE:2, EXP_ID:3, NUM_CMD:4, CLIENT:5, NUM_EXPEDITION:6, SITE:7, ZONE:8,
  RESPONSABLE_EMAIL:9, CREE_LE:10, DETAIL:11, STATUT:12, ORIGINE:13,
  EXPLICATION:14, EXPLIQUE_PAR:15, EXPLIQUE_LE:16,
  CONTROLEUR_EMAIL:17, DECISION:18, DECISION_LE:19, CONTROLEUR_COMMENTAIRE:20,
  ACTION:21, ACTION_ECHEANCE:22, ACTION_FAITE_LE:23, CLOTURE_LE:24,
  RELANCE_LE:25, HISTORIQUE:26, MOTIFS:27, IMPUTATION:28, IMPUTE_A:29,
};
const NC_HEADERS = ["ID","Type","ExpId","NumCmd","Client","NumExpedition","Site","Zone",
  "ResponsableEmail","CreeLe","Detail","Statut","Origine",
  "Explication","ExpliquePar","ExpliqueLe",
  "ControleurEmail","Decision","DecisionLe","ControleurCommentaire",
  "Action","ActionEcheance","ActionFaiteLe","ClotureLe",
  "RelanceLe","Historique","Motifs","Imputation","ImputeA"];

function ncSheet_() {
  const ss = SpreadsheetApp.openById(ssId_());
  let sh = ss.getSheetByName("NON_CONFORMITES");
  if (!sh) sh = ss.insertSheet("NON_CONFORMITES");
  if (sh.getLastRow() === 0) {
    sh.appendRow(NC_HEADERS);
    sh.getRange(1, 1, 1, NC_HEADERS.length).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
    sh.setFrozenRows(1);
  } else if (sh.getLastColumn() < NC_HEADERS.length || !sh.getRange(1, NC_HEADERS.length).getValue()) {
    // Feuille créée avant l'ajout d'une colonne (ex. « Imputation ») : on complète l'en-tête
    if (sh.getMaxColumns() < NC_HEADERS.length) sh.insertColumnsAfter(sh.getMaxColumns(), NC_HEADERS.length - sh.getMaxColumns());
    sh.getRange(1, 1, 1, NC_HEADERS.length).setValues([NC_HEADERS]).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
  }
  return sh;
}

function ncRead_() {
  const sh = ncSheet_();
  if (sh.getLastRow() <= 1) return [];
  return sheetToObjects(sh, COL_NC);
}

function ncIso_(v) {
  if (v instanceof Date) return v.toISOString();
  return v ? String(v) : "";
}

function ncCategorieZone_(zone) {
  const z = String(zone || "").toLowerCase();
  if (z.indexOf("parc") !== -1) return "parc";
  if (z.indexOf("dépôt") !== -1 || z.indexOf("depot") !== -1) return "depot";
  if (z.indexOf("showroom") !== -1) return "showroom";
  if (z.indexOf("sav") !== -1) return "sav";
  return "autre";
}

function ncUser_(email) {
  if (!email) throw new Error("acteurEmail requis");
  const users = sheetToObjects(getSheet("UTILISATEURS"), COL_USR);
  const u = users.find(function(x) { return x.EMAIL && x.EMAIL.toLowerCase() === String(email).toLowerCase() && x.ACTIF; });
  if (!u) throw new Error("Compte non reconnu ou désactivé");
  return u;
}

/** Responsables concernés par une NC : celui qui a validé l'arrivée, sinon ceux du magasin. */
function ncResponsables_(exp, site, zone) {
  if (exp && exp.RESPONSABLE_EMAIL) return String(exp.RESPONSABLE_EMAIL);
  const cat = ncCategorieZone_(zone);
  const users = sheetToObjects(getSheet("UTILISATEURS"), COL_USR);
  return users.filter(function(u) {
    if (!u.ACTIF || u.ROLE !== "responsable" || !u.EMAIL) return false;
    if (u.SITE && site && !siteAutorise_(u, site)) return false;
    if (u.ZONE && cat !== "autre" && ncCategorieZone_(u.ZONE) !== cat) return false;
    return true;
  }).map(function(u) { return u.EMAIL; }).join(",");
}

function ncHisto_(existant, qui, texte) {
  const ligne = now() + "|" + (qui || "système") + "|" + String(texte || "").replace(/[\n|]/g, " ");
  return existant ? existant + "\n" + ligne : ligne;
}

/**
 * Ouvre une NC (idempotent par couple expédition + type pour les NC automatiques).
 * Ne lève jamais d'exception : une NC ne doit JAMAIS bloquer le flux terrain.
 */
function ncOuvrir_(type, exp, detail, opts) {
  opts = opts || {};
  try {
    if (!NC_TYPES[type] || !NC_TYPES[type].actif) return null;
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const sh = ncSheet_();
      const toutes = ncRead_();
      if (exp && !opts.manuel) {
        const doublon = toutes.find(function(n) { return n.EXP_ID === exp.ID && n.TYPE === type && n.DECISION !== "annulee"; });
        if (doublon) return String(doublon.ID);
      }
      const cmd = exp ? (getCmdsCache()[exp.CMD_ID] || {}) : {};
      const site = opts.site || (exp ? (cmd.SITE || zoneToSite(exp.ZONE)) : "");
      const zone = opts.zone || (exp ? exp.ZONE : "");
      const numCmd = exp ? (exp.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "") : (opts.numCmd || "");
      const client = exp ? (cmd.NOM_CLIENT || "") : (opts.client || "");
      const resp = opts.responsableEmail || ncResponsables_(exp, site, zone);
      const id = genId();
      const ts = opts.creeLe || now();
      const ligne = new Array(NC_HEADERS.length).fill("");
      ligne[COL_NC.ID - 1] = id;
      ligne[COL_NC.TYPE - 1] = type;
      ligne[COL_NC.EXP_ID - 1] = exp ? exp.ID : (opts.expId || "");
      ligne[COL_NC.NUM_CMD - 1] = numCmd;
      ligne[COL_NC.CLIENT - 1] = client;
      ligne[COL_NC.NUM_EXPEDITION - 1] = exp ? (exp.NUM_EXPEDITION || "") : "";
      ligne[COL_NC.SITE - 1] = site;
      ligne[COL_NC.ZONE - 1] = zone;
      ligne[COL_NC.RESPONSABLE_EMAIL - 1] = resp;
      ligne[COL_NC.CREE_LE - 1] = ts;
      ligne[COL_NC.DETAIL - 1] = detail || "";
      ligne[COL_NC.STATUT - 1] = opts.statut || "ouverte";
      ligne[COL_NC.ORIGINE - 1] = opts.origine || (opts.manuel ? "manuel" : "auto");
      if (opts.statut === "cloturee") {
        ligne[COL_NC.CLOTURE_LE - 1] = ts;
        ligne[COL_NC.DECISION - 1] = opts.decision || "";
        ligne[COL_NC.DECISION_LE - 1] = ts;
      }
      if (opts.relanceLe) ligne[COL_NC.RELANCE_LE - 1] = opts.relanceLe;
      ligne[COL_NC.HISTORIQUE - 1] = ncHisto_("", opts.parEmail || "système", "Non-conformité ouverte : " + (detail || NC_TYPES[type].label));
      sh.appendRow(ligne);
      if (exp) {
        try { addEvenement(exp.ID, "NC_OUVERTE", opts.parEmail || "", "Non-conformité", ts, NC_TYPES[type].label + " — " + (detail || "")); } catch (e) {}
      }
      if (!opts.silencieux) ncNotifierOuverture_(type, id, numCmd, client, site, zone, resp, detail);
      return id;
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    console.error("ncOuvrir_ " + type + " : " + err.message);
    return null;
  }
}

function ncNotifierOuverture_(type, id, numCmd, client, site, zone, resp, detail) {
  try {
    sendChatMessage({
      text: "🚩 *Non-conformité — " + NC_TYPES[type].label + "*\n" +
            (numCmd ? "Commande " + numCmd : "") + (client ? " · " + client : "") + " · " + (zone || site || "") + "\n" +
            (detail ? detail + "\n" : "") +
            (resp ? "📣 " + mention(resp) + " — merci d'expliquer sous " + CONFIG.NC_DELAI_JUSTIF_H + " h dans l'appli (menu Non-conformités → À traiter)." : "") +
            "\n👉 " + frontUrl_()
    });
  } catch (e) {}
}

// ─── Visibilité & sérialisation ───────────────────────────────────────────────

/** Liste « Dakar, Diamniadio » / « Parc Acier + Dépôt » → éléments nettoyés (un responsable peut couvrir plusieurs sites/magasins). */
/** Sites d'un compte : la colonne SITE peut en contenir plusieurs (« Diamniadio, Thiès ») pour une vue sur plusieurs sites. */
function sitesCompte_(u) { return ncListe_(u && u.SITE).map(function(x) { return x.toLowerCase(); }); }
/** Vrai si le compte n'est pas limité à des sites, ou si le site demandé fait partie des siens. */
function siteAutorise_(u, site) {
  const l = sitesCompte_(u);
  return !l.length || l.indexOf(String(site || "").trim().toLowerCase()) !== -1;
}
function ncListe_(v) {
  return String(v || "").split(/[,;\/+&]|\s+et\s+/i).map(function(s) { return s.trim(); }).filter(Boolean);
}

function ncVisible_(u, n) {
  if (u.ROLE === "admin") return true;
  const siteNc = String(n.SITE || "").trim().toLowerCase();
  if (u.ROLE === "controleur" || u.ROLE === "coordinateur") {
    const sites = ncListe_(u.SITE).map(function(s) { return s.toLowerCase(); });
    return !sites.length || !siteNc || sites.indexOf(siteNc) !== -1;
  }
  if (u.ROLE === "responsable") {
    // 1) Désigné nommément sur la NC (c'est lui qui a validé l'arrivée) : toujours visible, quel que soit son site/magasin
    const mails = String(n.RESPONSABLE_EMAIL || "").toLowerCase();
    if (mails && mails.split(",").map(function(s) { return s.trim(); }).indexOf(String(u.EMAIL).toLowerCase()) !== -1) return true;
    // 2) Sinon : même site ET même type de magasin (un responsable peut en couvrir plusieurs)
    const sites = ncListe_(u.SITE).map(function(s) { return s.toLowerCase(); });
    if (sites.length && siteNc && sites.indexOf(siteNc) === -1) return false;
    const cat = ncCategorieZone_(n.ZONE);
    const cus = ncListe_(u.ZONE).map(ncCategorieZone_);
    return !cus.length || cus.indexOf("autre") !== -1 || cat === "autre" || cus.indexOf(cat) !== -1;
  }
  return false;
}

/** Qui est à l'origine du retard ? Le coordinateur le renseigne après enquête (frise des étapes). */
const NC_IMPUTATIONS = {
  magasin:    "Le magasin (responsable)",
  garde:      "Poste de garde",
  showroom:   "Agent showroom",
  commercial: "Commercial (instruction tardive ou incomplète)",
  client:     "Client / chauffeur (arrivée tardive, trajet)",
  systeme:    "Incident technique (application, Drive, réseau)",
  autre:      "Autre cause indépendante du magasin",
};

function ncImputation_(v) {
  const k = String(v || "").trim();
  return NC_IMPUTATIONS[k] ? k : "";
}

/** Nom affiché d'un compte (e-mail si inconnu). */
function ncNomUtilisateur_(email) {
  if (!email) return "";
  const e = String(email).toLowerCase();
  const u = sheetToObjects(getSheet("UTILISATEURS"), COL_USR).find(function(x) { return x.EMAIL && x.EMAIL.toLowerCase() === e; });
  return (u && u.NOM) || String(email);
}

function ncSerialize_(n) {
  const creeLe = ncIso_(n.CREE_LE);
  const limiteJustif = creeLe ? new Date(new Date(creeLe).getTime() + CONFIG.NC_DELAI_JUSTIF_H * 3600000) : null;
  const echeance = ncIso_(n.ACTION_ECHEANCE).slice(0, 10);
  const nowMs = Date.now();
  const enAttenteJustif = n.STATUT === "ouverte" || n.STATUT === "contestee";
  const histo = String(n.HISTORIQUE || "").split("\n").filter(Boolean).map(function(l) {
    const p = l.split("|");
    return { at: p[0], par: p[1] || "", texte: p.slice(2).join("|") };
  });
  return {
    id: String(n.ID), type: n.TYPE, typeLabel: (NC_TYPES[n.TYPE] || {}).label || n.TYPE,
    expId: n.EXP_ID || null, numCmd: n.NUM_CMD || "", client: n.CLIENT || "",
    numExpedition: n.NUM_EXPEDITION || "", site: n.SITE || "", zone: n.ZONE || "",
    responsableEmail: n.RESPONSABLE_EMAIL || "", creeLe: creeLe, detail: n.DETAIL || "",
    statut: n.STATUT === "contestee" ? "ouverte" : n.STATUT, origine: n.ORIGINE || "auto",
    explication: n.EXPLICATION || "", expliquePar: n.EXPLIQUE_PAR || "", expliqueLe: ncIso_(n.EXPLIQUE_LE) || null,
    motifs: n.MOTIFS || "",
    imputation: ncImputation_(n.IMPUTATION), imputationLabel: NC_IMPUTATIONS[ncImputation_(n.IMPUTATION)] || "",
    imputeA: n.IMPUTE_A || "", imputeANom: ncNomUtilisateur_(n.IMPUTE_A),
    controleurEmail: n.CONTROLEUR_EMAIL || "", decision: n.DECISION || "", decisionLe: ncIso_(n.DECISION_LE) || null,
    controleurCommentaire: n.CONTROLEUR_COMMENTAIRE || "",
    action: n.ACTION || "", actionEcheance: echeance || null, actionFaiteLe: ncIso_(n.ACTION_FAITE_LE) || null,
    clotureLe: ncIso_(n.CLOTURE_LE) || null,
    limiteJustif: limiteJustif ? limiteJustif.toISOString() : null,
    enRetardJustif: !!(enAttenteJustif && limiteJustif && nowMs > limiteJustif.getTime()),
    enRetardAction: !!(n.STATUT === "action_en_cours" && echeance && nowMs > new Date(echeance + "T23:59:59").getTime()),
    historique: histo,
  };
}

// ─── Lecture ──────────────────────────────────────────────────────────────────

/**
 * Liste des NC visibles par l'appelant. Les NC non clôturées sont toujours renvoyées ;
 * les clôturées sont limitées à la période (par défaut : 90 derniers jours).
 */
function getNonConformites(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "controleur", "coordinateur", "responsable"].indexOf(u.ROLE) === -1) return { liste: [], types: ncTypesPublics_() };
  try { ncBalayageThrottle_(); } catch (e) { console.error("balayage NC : " + e.message); }
  const depuis = params.depuis ? new Date(params.depuis + "T00:00:00") : new Date(Date.now() - 90 * 86400000);
  const liste = ncRead_().filter(function(n) {
    if (!ncVisible_(u, n)) return false;
    if (n.STATUT === "cloturee") {
      const d = n.CLOTURE_LE || n.CREE_LE;
      if (d && new Date(ncIso_(d)) < depuis) return false;
    }
    return true;
  }).map(ncSerialize_);
  liste.sort(function(a, b) { return (b.creeLe || "").localeCompare(a.creeLe || ""); });
  return { liste: liste, types: ncTypesPublics_(), imputations: ncImputationsPubliques_() };
}

function ncImputationsPubliques_() {
  return Object.keys(NC_IMPUTATIONS).map(function(k) { return { code: k, label: NC_IMPUTATIONS[k] }; });
}

function ncTypesPublics_() {
  return Object.keys(NC_TYPES).map(function(k) { return { code: k, label: NC_TYPES[k].label, actif: NC_TYPES[k].actif }; });
}

// ─── Écriture (workflow) ──────────────────────────────────────────────────────

function ncChargerLigne_(id) {
  const sh = ncSheet_();
  const row = findRow(sh, COL_NC.ID, id);
  if (row < 0) throw new Error("Non-conformité introuvable");
  return { sh: sh, row: row };
}

function ncMaj_(sh, row, champs) {
  Object.keys(champs).forEach(function(k) {
    const cell = sh.getRange(row, COL_NC[k]);
    if (k === "ACTION_ECHEANCE") cell.setNumberFormat("@"); // texte : évite la conversion en date par Sheets
    cell.setValue(champs[k]);
  });
}

function ncLire_(sh, row) {
  const vals = sh.getRange(row, 1, 1, NC_HEADERS.length).getValues()[0];
  const o = { _row: row };
  Object.keys(COL_NC).forEach(function(k) { o[k] = vals[COL_NC[k] - 1]; });
  return o;
}

/**
 * Explication d'une NC.
 *  - Le responsable explique (sous 24 h) ; il peut aussi désigner une autre cause (poste de garde, client…).
 *  - Le coordinateur peut renseigner l'explication à sa place après enquête (frise des étapes) ;
 *    la NC passe alors « en attente de décision » et il la valide ensuite par une décision explicite
 *    (jamais de clôture automatique : toute clôture passe par decisionNonConformite).
 */
function justifierNonConformite(params) {
  const u = ncUser_(params.acteurEmail);
  if (["responsable", "coordinateur", "controleur", "admin"].indexOf(u.ROLE) === -1) throw new Error("Seul le responsable du magasin (ou le coordinateur) peut expliquer une non-conformité");
  const estCoord = u.ROLE !== "responsable";
  const explication = String(params.explication || "").trim();
  if (explication.length < 5) throw new Error("Explication requise (quelques mots au moins)");
  const imputation = ncImputation_(params.imputation) || "magasin";
  const horsMagasin = imputation !== "magasin";
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const c = ncChargerLigne_(params.id);
    const n = ncLire_(c.sh, c.row);
    if (u.ROLE !== "admin" && !ncVisible_(u, n)) throw new Error("Cette non-conformité ne concerne pas votre magasin");
    if (["ouverte", "contestee"].indexOf(n.STATUT) === -1) throw new Error("Cette non-conformité n'attend pas d'explication");
    let motifs = Array.isArray(params.motifs) ? params.motifs.join(", ") : String(params.motifs || "");
    if (!motifs && horsMagasin) motifs = "Cause hors magasin : " + NC_IMPUTATIONS[imputation];
    if (n.TYPE === "RETARD" && !motifs) throw new Error("Choisis au moins un motif de retard");
    const ts = now();
    const qui = u.NOM || u.EMAIL;
    const champs = {
      STATUT: "expliquee", EXPLICATION: explication, EXPLIQUE_PAR: u.EMAIL, EXPLIQUE_LE: ts, MOTIFS: motifs,
      IMPUTATION: horsMagasin ? imputation : "",
    };
    const histo = ncHisto_(n.HISTORIQUE, qui,
      (estCoord ? "Enquête du coordinateur : " : "Explication : ") +
      (horsMagasin ? "cause = " + NC_IMPUTATIONS[imputation] + " — " : "") +
      (motifs && !/^Cause hors magasin/.test(motifs) ? "[" + motifs + "] " : "") + explication);
    champs.HISTORIQUE = histo;
    ncMaj_(c.sh, c.row, champs);
    // Retard : on alimente aussi les colonnes historiques de l'expédition (KPI, tableau de bord)
    if (n.TYPE === "RETARD" && n.EXP_ID) {
      ncSyncRetardExp_(n.EXP_ID, motifs, explication, u.EMAIL);
    }
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/**
 * Précision du coordinateur : deuxième niveau d'explication. Il complète (ou nuance) ce que le responsable
 * a dit, après avoir regardé la frise, sans trancher tout de suite. Visible de tous dans la fiche.
 * Peut aussi corriger la cause réelle du retard (imputation).
 */
function preciserNonConformite(params) {
  const u = ncUser_(params.acteurEmail);
  if (["coordinateur", "controleur", "admin"].indexOf(u.ROLE) === -1) throw new Error("Réservé au coordinateur");
  const texte = String(params.texte || "").trim();
  if (texte.length < 5) throw new Error("Précision requise (quelques mots au moins)");
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const c = ncChargerLigne_(params.id);
    const n = ncLire_(c.sh, c.row);
    if (u.ROLE !== "admin" && !ncVisible_(u, n)) throw new Error("Cette non-conformité ne concerne pas votre site");
    const champs = {};
    let txt = "Précision du coordinateur : " + texte;
    if (params.imputation !== undefined && params.imputation !== null && params.imputation !== "") {
      const imp = ncImputation_(params.imputation);
      if (!imp) throw new Error("Cause inconnue");
      champs.IMPUTATION = imp === "magasin" ? "" : imp;
      txt = "Précision du coordinateur (cause : " + NC_IMPUTATIONS[imp] + ") : " + texte;
    }
    champs.HISTORIQUE = ncHisto_(n.HISTORIQUE, u.NOM || u.EMAIL, txt);
    ncMaj_(c.sh, c.row, champs);
    try {
      const resp = n.RESPONSABLE_EMAIL;
      if (resp && n.STATUT !== "cloturee") {
        sendChatMessage({ text: "🔎 *Précision du coordinateur* — " + ((NC_TYPES[n.TYPE] || {}).label || n.TYPE) + "\n" +
          (n.NUM_CMD ? "Commande " + n.NUM_CMD + " · " : "") + (n.ZONE || n.SITE || "") + "\n" + (u.NOM || u.EMAIL) + " : " + texte + "\n" + mention(resp) });
      }
    } catch (e) {}
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** Cohérence avec le circuit historique des justificatifs (colonnes de l'expédition). */
function ncSyncDecisionRetard_(n, decision, u, comm, ts) {
  if (n.TYPE !== "RETARD" || !n.EXP_ID) return;
  try {
    if (decision === "acceptee") {
      updateExpCol(n.EXP_ID, COL_EXP.VALIDATION_CONTROLEUR, "validé");
      updateExpCol(n.EXP_ID, COL_EXP.CONTROLEUR_EMAIL, u.EMAIL);
      if (comm) updateExpCol(n.EXP_ID, COL_EXP.COMMENTAIRE_CONTROLEUR, comm);
      addEvenement(n.EXP_ID, "CTRL_OK", u.EMAIL, u.NOM, ts, "Justificatif validé" + (comm ? " : " + comm : ""));
    } else {
      updateExpCol(n.EXP_ID, COL_EXP.VALIDATION_CONTROLEUR, "contredit");
      updateExpCol(n.EXP_ID, COL_EXP.CONTROLEUR_EMAIL, u.EMAIL);
      updateExpCol(n.EXP_ID, COL_EXP.COMMENTAIRE_CONTROLEUR, comm);
      addEvenement(n.EXP_ID, "CTRL_NOK", u.EMAIL, u.NOM, ts, "Justificatif contredit : " + comm);
    }
  } catch (e) { console.error("sync retard : " + e.message); }
}

// ─── Frise d'une livraison : durée de chaque étape ───────────────────────────
//
// Reconstitue le déroulé d'une livraison (inscription → entrée → arrivée au magasin → photos → sortie)
// à partir des horodatages de l'expédition et du journal EVENEMENTS (qui a validé quoi, et quand).
// Sert au coordinateur à enquêter : où le temps a-t-il été perdu, et chez qui ?

const FRISE_JALONS = {
  entree: ["ENTREE_SITE", "ENTREE_SHOWROOM", "ENTREE_TRANSFEREE"],
  magasin: ["SAISIE_CODE"],
  photos: ["PHOTOS_CHARGEMENT"],
  sortie: ["SORTIE_SITE", "SORTIE_SHOWROOM", "SORTIE_REGULARISEE"],
};

function friseMs_(v) {
  if (!v) return null;
  const t = (v instanceof Date ? v : new Date(String(v))).getTime();
  return isNaN(t) ? null : t;
}

/** Dernier événement d'un des jalons donnés (le plus récent = celui qui fait foi après correction). */
function friseDernier_(evts, jalons) {
  for (let i = evts.length - 1; i >= 0; i--) if (jalons.indexOf(evts[i].JALON) !== -1) return evts[i];
  return null;
}

function friseConstruire_(exp, cmd, evts, noms) {
  const showroom = ncCategorieZone_(exp.ZONE) === "showroom";
  const nomDe = function(email, nomEvt) {
    const e = String(email || "").toLowerCase();
    return (nomEvt && nomEvt !== email ? nomEvt : "") || noms[e] || email || "";
  };
  const evT0 = evts.filter(function(e) { return e.JALON === "T0"; })[0] || null;
  const evEntree = friseDernier_(evts, FRISE_JALONS.entree);
  const evMag = friseDernier_(evts, FRISE_JALONS.magasin);
  const evPhotos = friseDernier_(evts, FRISE_JALONS.photos);
  const evSortie = friseDernier_(evts, FRISE_JALONS.sortie);

  const jal = [];
  const ajoute = function(code, label, ms, ev, emailDef, nomDef, detail) {
    if (ms === null) return;
    const email = (ev && ev.ACTEUR_EMAIL) || emailDef || "";
    jal.push({ code: code, label: label, ms: ms, acteurEmail: email, acteurNom: nomDe(email, (ev && ev.ACTEUR_NOM) || nomDef), detail: detail || "" });
  };
  ajoute("inscription", "Commande inscrite", friseMs_(exp.T0) !== null ? friseMs_(exp.T0) : (evT0 ? friseMs_(evT0.TIMESTAMP) : friseMs_(cmd && cmd.T0)),
    evT0, cmd && cmd.COMMERCIAL_EMAIL, exp.NOM_ACTEUR_COMMERCIAL, "");
  ajoute("entree", showroom ? "Entrée autorisée (showroom)" : "Entrée autorisée sur le site", friseMs_(exp.T_ENTREE_SITE), evEntree,
    exp.CHEF_POSTE_EMAIL, exp.NOM_ACTEUR_GARDE, evEntree ? evEntree.COMMENTAIRE : "");
  ajoute("magasin", "Arrivée validée au magasin", friseMs_(exp.T_CHARGEMENT_FINI), evMag, exp.RESPONSABLE_EMAIL, exp.NOM_ACTEUR_RESPONSABLE, "");
  if (!showroom && evPhotos) ajoute("photos", "Photos du chargement prises", friseMs_(evPhotos.TIMESTAMP), evPhotos, "", "", evPhotos.COMMENTAIRE);
  ajoute("sortie", showroom ? "Sortie showroom" : "Sortie du site", friseMs_(exp.T_SORTIE_SITE), evSortie, exp.CHEF_POSTE_EMAIL, exp.NOM_ACTEUR_GARDE, "");

  // Libellés et suspects de chaque tronçon, selon l'étape qu'il termine
  const poste = showroom ? "showroom" : "garde";
  const TRONCONS = {
    // Avant l'arrivée du client : mesurée (analyse de l'attente) mais HORS des 30 minutes / du temps de service
    entree:  { label: "Annonce du commercial → client sur place", role: showroom ? "agent_showroom" : "chef_poste", suggestions: [], horsDelai: true },
    magasin: { label: "De l'entrée à l'arrivée au magasin", role: "responsable", suggestions: ["client", "magasin", poste] },
    photos:  { label: "Chargement du véhicule", role: "responsable", suggestions: ["magasin", "client"] },
    sortie:  { label: showroom ? "Remise au client et sortie" : (evPhotos ? "Contrôle et sortie du site" : "Chargement et sortie du site"), role: showroom ? "agent_showroom" : "chef_poste", suggestions: [poste, "magasin", "client"] },
  };
  const seq = showroom ? ["entree", "magasin", "sortie"] : ["entree", "magasin", "photos", "sortie"];

  const seg = [];
  for (let i = 1; i < jal.length; i++) {
    const fin = jal[i], deb = jal[i - 1], t = TRONCONS[fin.code];
    if (!t) continue;
    seg.push({
      code: fin.code, label: t.label, acteurRole: t.role, acteurNom: fin.acteurNom, acteurEmail: fin.acteurEmail,
      debut: new Date(deb.ms).toISOString(), fin: new Date(fin.ms).toISOString(),
      dureeMin: Math.max(0, Math.round((fin.ms - deb.ms) / 60000)), enCours: false, suggestions: t.suggestions, horsDelai: !!t.horsDelai,
    });
  }
  const sorti = jal.some(function(j) { return j.code === "sortie"; });
  const dernierJal = jal.length ? jal[jal.length - 1] : null;
  const annule = ["annulee", "annule", "supprimee"].indexOf(String(exp.STATUT || "").toLowerCase()) !== -1;
  if (!sorti && dernierJal && !annule) {
    // L'étape qui est en train de se dérouler : on la mesure jusqu'à maintenant
    const idx = seq.indexOf(dernierJal.code === "inscription" ? "" : dernierJal.code);
    const suivant = seq[idx + 1];
    if (suivant) {
      const t = TRONCONS[suivant], nowMs = Date.now();
      seg.push({
        code: suivant, label: t.label, acteurRole: t.role, acteurNom: "", acteurEmail: "",
        debut: new Date(dernierJal.ms).toISOString(), fin: null,
        dureeMin: Math.max(0, Math.round((nowMs - dernierJal.ms) / 60000)), enCours: true, suggestions: t.suggestions, horsDelai: !!t.horsDelai,
      });
    }
  }
  // Étape la plus longue : uniquement parmi celles qui comptent (client sur place)
  let plusLongue = "", max = -1;
  const comptees = seg.filter(function(x) { return !x.horsDelai; });
  comptees.forEach(function(x) { if (x.dureeMin > max) { max = x.dureeMin; plusLongue = x.code; } });
  // Temps de service : de l'entrée du client sur place à la sortie (ou à maintenant)
  const jEntree = jal.filter(function(j) { return j.code === "entree"; })[0] || null;
  const debut = jEntree ? jEntree.ms : null;
  const finMs = sorti ? jal[jal.length - 1].ms : Date.now();
  const total = debut !== null ? Math.max(0, Math.round((finMs - debut) / 60000)) : null;
  const jInscr = jal.filter(function(j) { return j.code === "inscription"; })[0] || null;
  const attenteClientMin = jInscr && jEntree ? Math.max(0, Math.round((jEntree.ms - jInscr.ms) / 60000)) : null;
  return {
    expId: exp.ID, numCmd: exp.NUM_CMD_NAV_LOCAL || (cmd && cmd.NUM_CMD_NAV) || "", client: (cmd && cmd.NOM_CLIENT) || "",
    site: (cmd && cmd.SITE) || "", zone: exp.ZONE || "", numExpedition: exp.NUM_EXPEDITION || "",
    plaque: exp.PLAQUE || "", chauffeur: exp.CHAUFFEUR || "", statut: exp.STATUT || "", showroom: showroom,
    delaiMaxMin: CONFIG.DELAI_MAX_MIN, totalMin: total, termine: sorti,
    depasseMin: total !== null ? Math.max(0, total - CONFIG.DELAI_MAX_MIN) : 0,
    plusLongue: comptees.length > 1 ? plusLongue : "",
    clientSurPlace: !!jEntree, attenteClientMin: attenteClientMin,
    jalons: jal.map(function(j) { return { code: j.code, label: j.label, at: new Date(j.ms).toISOString(), acteurNom: j.acteurNom, acteurEmail: j.acteurEmail, detail: j.detail }; }),
    segments: seg,
  };
}

function friseNoms_() {
  const noms = {};
  sheetToObjects(getSheet("UTILISATEURS"), COL_USR).forEach(function(x) { if (x.EMAIL) noms[String(x.EMAIL).toLowerCase()] = x.NOM || ""; });
  return noms;
}

/** Frise détaillée d'une livraison + journal complet des événements. */
function getFriseExpedition(params) {
  const u = ncUser_(params.acteurEmail);
  const expId = String(params.expId || "");
  if (!expId) throw new Error("expId requis");
  const exp = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(e) { return e.ID === expId; });
  if (!exp) throw new Error("Livraison introuvable");
  const cmd = sheetToObjects(getSheet("COMMANDES"), COL_CMD).find(function(c) { return c.ID === exp.CMD_ID; }) || null;
  // La frise est visible par tous les comptes actifs : chacun voit où le temps est passé (sans donnée sensible).
  const evts = sheetToObjects(getSheet("EVENEMENTS"), COL_EVT).filter(function(e) { return e.EXP_ID === expId; })
    .sort(function(a, b) { return (friseMs_(a.TIMESTAMP) || 0) - (friseMs_(b.TIMESTAMP) || 0); });
  const f = friseConstruire_(exp, cmd, evts, friseNoms_());
  f.evenements = evts.slice(-80).map(function(e) {
    return { jalon: e.JALON, at: ncIso_(e.TIMESTAMP), acteurNom: e.ACTEUR_NOM || e.ACTEUR_EMAIL || "", acteurEmail: e.ACTEUR_EMAIL || "", commentaire: e.COMMENTAIRE || "" };
  });
  return f;
}

/**
 * Frises des livraisons récentes visibles par l'appelant (coordinateur / admin) : permet d'enquêter
 * sur n'importe quelle livraison, même sans non-conformité ouverte.
 */
function getFrisesLivraisons(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "coordinateur", "controleur"].indexOf(u.ROLE) === -1) throw new Error("Réservé au coordinateur");
  const depuisMs = params.depuis ? new Date(params.depuis + "T00:00:00").getTime() : Date.now() - 14 * 86400000;
  const cmds = {};
  sheetToObjects(getSheet("COMMANDES"), COL_CMD).forEach(function(c) { cmds[c.ID] = c; });
  const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) {
    if (!e.ID || e.ARCHIVED_AT) return false;
    if (e.MODE_LIVRAISON === "interne") return false; // livraisons internes : suivies côté flotte
    const t0 = friseMs_(e.T0) || friseMs_((cmds[e.CMD_ID] || {}).T0);
    if (t0 === null || t0 < depuisMs) return false;
    if (!e.T_ENTREE_SITE && !e.T_SORTIE_SITE && !e.T_CHARGEMENT_FINI) return false; // pas encore démarrée
    return ncVisible_(u, { SITE: (cmds[e.CMD_ID] || {}).SITE || "", ZONE: e.ZONE, RESPONSABLE_EMAIL: "" });
  });
  exps.sort(function(a, b) { return (friseMs_(b.T0) || 0) - (friseMs_(a.T0) || 0); });
  const retenues = exps.slice(0, 200);
  const ids = {};
  retenues.forEach(function(e) { ids[e.ID] = []; });
  sheetToObjects(getSheet("EVENEMENTS"), COL_EVT).forEach(function(e) { if (ids[e.EXP_ID]) ids[e.EXP_ID].push(e); });
  const ncParExp = {};
  ncRead_().forEach(function(n) { if (n.EXP_ID && ids[n.EXP_ID]) (ncParExp[n.EXP_ID] = ncParExp[n.EXP_ID] || []).push({ id: String(n.ID), type: n.TYPE, typeLabel: (NC_TYPES[n.TYPE] || {}).label || n.TYPE, statut: n.STATUT === "contestee" ? "ouverte" : n.STATUT, imputation: ncImputation_(n.IMPUTATION) }); });
  const noms = friseNoms_();
  const liste = retenues.map(function(e) {
    const f = friseConstruire_(e, cmds[e.CMD_ID] || null, ids[e.ID].sort(function(a, b) { return (friseMs_(a.TIMESTAMP) || 0) - (friseMs_(b.TIMESTAMP) || 0); }), noms);
    f.ncs = ncParExp[e.ID] || [];
    return f;
  });
  return { liste: liste, imputations: Object.keys(NC_IMPUTATIONS).map(function(k) { return { code: k, label: NC_IMPUTATIONS[k] }; }) };
}

function ncSyncRetardExp_(expId, motifs, commentaire, email) {
  try {
    updateExpCol(expId, COL_EXP.MOTIF_RETARD, motifs);
    if (commentaire) updateExpCol(expId, COL_EXP.COMMENTAIRE_RETARD, commentaire);
    const shE = getSheet("EXPEDITIONS");
    const rowE = findRow(shE, COL_EXP.ID, expId);
    if (rowE > 0 && shE.getRange(rowE, COL_EXP.VALIDATION_CONTROLEUR).getValue() === "contredit") {
      shE.getRange(rowE, COL_EXP.VALIDATION_CONTROLEUR).setValue("");
    }
    updateExpCol(expId, COL_EXP.STATUT, "sortie");
    addEvenement(expId, "JUSTIF", email, email, now(), "Justification retard : " + motifs);
    const exp = sheetToObjects(shE, COL_EXP).find(function(e) { return e.ID === expId; });
    if (exp) checkCommandeComplete(exp.CMD_ID);
  } catch (e) { console.error("ncSyncRetardExp_ : " + e.message); }
}

/**
 * Décision du coordinateur sur une NC expliquée — deux issues seulement :
 *   acceptee  → l'explication est recevable : NC clôturée
 *   confirmee → NC confirmée : commentaire + action corrective obligatoires (texte + échéance)
 */
function decisionNonConformite(params) {
  const u = ncUser_(params.acteurEmail);
  if (["coordinateur", "controleur", "admin"].indexOf(u.ROLE) === -1) throw new Error("Réservé au coordinateur");
  const decision = String(params.decision || "");
  if (["acceptee", "confirmee"].indexOf(decision) === -1) throw new Error("Décision invalide : accepter l'explication ou confirmer la non-conformité");
  const comm = String(params.commentaire || "").trim();
  if (decision !== "acceptee" && !comm) throw new Error("Un commentaire est obligatoire");
  const action = String(params.actionCorrective || "").trim();
  const echeance = String(params.echeance || "").trim();
  if (decision === "confirmee" && (!action || !/^\d{4}-\d{2}-\d{2}$/.test(echeance))) {
    throw new Error("Action corrective et date d'échéance obligatoires pour confirmer la non-conformité");
  }
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const c = ncChargerLigne_(params.id);
    const n = ncLire_(c.sh, c.row);
    if (u.ROLE !== "admin" && !ncVisible_(u, n)) throw new Error("Cette non-conformité ne concerne pas votre site");
    if (n.STATUT !== "expliquee") throw new Error("Cette non-conformité n'attend pas de décision");
    const ts = now();
    const base = { CONTROLEUR_EMAIL: u.EMAIL, DECISION: decision, DECISION_LE: ts, CONTROLEUR_COMMENTAIRE: comm };
    // Le coordinateur peut corriger la cause réelle après enquête (vide ou « magasin » = le magasin est en cause)
    if (params.imputation !== undefined) base.IMPUTATION = ncImputation_(params.imputation) === "magasin" ? "" : ncImputation_(params.imputation);
    let texte;
    if (decision === "acceptee") {
      Object.assign(base, { STATUT: "cloturee", CLOTURE_LE: ts });
      texte = "Explication acceptée — clôturée" + (comm ? " : " + comm : "");
    } else {
      Object.assign(base, { STATUT: "action_en_cours", ACTION: action, ACTION_ECHEANCE: echeance });
      texte = "Non-conformité confirmée : " + comm + " — action : " + action + " (avant le " + echeance + ")";
    }
    base.HISTORIQUE = ncHisto_(n.HISTORIQUE, u.NOM || u.EMAIL, texte);
    ncMaj_(c.sh, c.row, base);
    ncSyncDecisionRetard_(n, decision, u, comm, ts);
    if (decision !== "acceptee") ncNotifierDecision_(n, decision, comm, action, echeance, u);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

function ncNotifierDecision_(n, decision, comm, action, echeance, u) {
  try {
    const resp = n.RESPONSABLE_EMAIL;
    const titre = (NC_TYPES[n.TYPE] || {}).label || n.TYPE;
    sendChatMessage({
      text: "✅ *Non-conformité confirmée* — " + titre + "\n" +
        (n.NUM_CMD ? "Commande " + n.NUM_CMD + " · " : "") + (n.ZONE || n.SITE || "") + "\n" +
        "Coordinateur : " + (u.NOM || u.EMAIL) + " — " + comm + "\n" +
        "🛠 Action : " + action + " (avant le " + echeance + ")\n" +
        (resp ? "📣 " + mention(resp) : "")
    });
  } catch (e) {}
}

/** Action corrective réalisée → clôture. */
function terminerActionNonConformite(params) {
  const u = ncUser_(params.acteurEmail);
  if (["responsable", "controleur", "coordinateur", "admin"].indexOf(u.ROLE) === -1) throw new Error("Non autorisé");
  const comm = String(params.commentaire || "").trim();
  if (!comm) throw new Error("Décris ce qui a été fait");
  const lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const c = ncChargerLigne_(params.id);
    const n = ncLire_(c.sh, c.row);
    if (u.ROLE !== "admin" && !ncVisible_(u, n)) throw new Error("Cette non-conformité ne concerne pas votre magasin");
    if (n.STATUT !== "action_en_cours") throw new Error("Aucune action en cours sur cette non-conformité");
    const ts = now();
    ncMaj_(c.sh, c.row, {
      STATUT: "cloturee", ACTION_FAITE_LE: ts, CLOTURE_LE: ts,
      HISTORIQUE: ncHisto_(n.HISTORIQUE, u.NOM || u.EMAIL, "Action corrective réalisée : " + comm),
    });
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** Constat manuel (visite terrain). La photo éventuelle est stockée dans MEDIAS sous « NC-<id> ». */
function creerNonConformite(params) {
  const u = ncUser_(params.acteurEmail);
  if (["coordinateur", "controleur", "admin"].indexOf(u.ROLE) === -1) throw new Error("Réservé au coordinateur");
  const detail = String(params.detail || "").trim();
  if (detail.length < 5) throw new Error("Décris le constat");
  const site = String(params.site || (sitesCompte_(u).length === 1 ? u.SITE : "") || "").trim();
  if (!site) throw new Error("Site requis");
  let exp = null;
  if (params.expId) {
    exp = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(e) { return e.ID === params.expId; }) || null;
    if (!exp) throw new Error("Expédition introuvable");
  }
  const id = ncOuvrir_("CONSTAT", exp, detail, {
    manuel: true, site: site, zone: String(params.zone || "").trim(), numCmd: String(params.numCmd || "").trim(),
    client: String(params.client || "").trim(), parEmail: u.EMAIL,
    responsableEmail: String(params.responsableEmail || "").trim() || undefined,
  });
  if (!id) throw new Error("Création impossible");
  if (params.photo && String(params.photo).indexOf("data:image/") === 0) {
    try { addMediaInternal("NC-" + id, "constat", params.photo, u.EMAIL, now()); } catch (e) {}
  }
  return { ok: true, id: id };
}

// ─── Détection périodique (attente excessive, reprise des retards en cours, relances) ───

function ncBalayageThrottle_() {
  const cache = cacheF_();
  if (cache.get("nc_balayage")) return;
  cache.put("nc_balayage", "1", 300); // au plus toutes les 5 minutes
  ncBalayage_();
}

/** Peut aussi être planifiée (déclencheur horaire) : voir installerDeclencheurNC(). */
function ncBalayage() { pourChaqueFiliale_(ncBalayage_, "ncBalayage"); }
function ncBalayage_() {
  const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP);
  const tNow = Date.now();
  const limiteReprise = tNow - 30 * 86400000;

  exps.forEach(function(e) {
    if (e.ARCHIVED_AT) return;
    const creation = e.T0 ? new Date(e.T0).getTime() : 0;
    // 1) Attente / blocage anormal (exp encore en cours, récente : on ignore les vieux restes de test)
    if (creation && creation < tNow - 3 * 86400000) return;
    if (e.STATUT === "entree_site" && e.T_ENTREE_SITE) {
      const att = Math.round((tNow - new Date(e.T_ENTREE_SITE).getTime()) / 60000);
      if (att > CONFIG.NC_ATTENTE_MAX_MIN) {
        ncOuvrir_("ATTENTE", e, "Véhicule sur le site depuis " + att + " min sans prise en charge au magasin");
      }
    } else if (e.STATUT === "en_chargement" && debutService_(e)) {
      const att = Math.round((tNow - new Date(debutService_(e)).getTime()) / 60000);
      if (att > CONFIG.NC_CHARGEMENT_MAX_MIN) {
        ncOuvrir_("ATTENTE", e, "Chargement en cours depuis " + att + " min, toujours pas sorti du site");
      }
    }
    // 2) Reprise des retards déjà en base avant la mise en service du registre (sans bruit dans le Chat)
    if (creation && creation > limiteReprise) {
      if (e.STATUT === "retard_a_justifier" && !e.MOTIF_RETARD) {
        ncOuvrir_("RETARD", e, "Livraison en " + dureeService_(e) + " min depuis l'entrée du client (seuil " + CONFIG.DELAI_MAX_MIN + " min)",
          { silencieux: true, origine: "reprise", relanceLe: now(), creeLe: ncIso_(e.T_SORTIE_SITE) || now() });
      }
    }
  });
  ncReprendreRetardsExpliques_(exps, limiteReprise);
  ncRelances_();
}

/** Retards déjà justifiés mais pas encore validés par le contrôleur : on les passe directement à « expliquée ». */
function ncReprendreRetardsExpliques_(exps, limiteReprise) {
  const dejaPris = {};
  ncRead_().forEach(function(n) { if (n.TYPE === "RETARD") dejaPris[n.EXP_ID] = true; });
  exps.forEach(function(e) {
    if (e.ARCHIVED_AT || dejaPris[e.ID]) return;
    if (!e.MOTIF_RETARD || e.VALIDATION_CONTROLEUR) return;
    if (!e.T0 || new Date(e.T0).getTime() < limiteReprise) return;
    const id = ncOuvrir_("RETARD", e, "Livraison en " + dureeService_(e) + " min depuis l'entrée du client (seuil " + CONFIG.DELAI_MAX_MIN + " min)",
      { silencieux: true, origine: "reprise", relanceLe: now(), creeLe: ncIso_(e.T_SORTIE_SITE) || now() });
    if (!id) return;
    try {
      const c = ncChargerLigne_(id);
      const n = ncLire_(c.sh, c.row);
      ncMaj_(c.sh, c.row, {
        STATUT: "expliquee", EXPLICATION: e.COMMENTAIRE_RETARD || "(voir motifs)", EXPLIQUE_PAR: e.RESPONSABLE_EMAIL || "",
        EXPLIQUE_LE: now(), MOTIFS: e.MOTIF_RETARD,
        HISTORIQUE: ncHisto_(n.HISTORIQUE, "système", "Reprise d'un justificatif existant : " + e.MOTIF_RETARD),
      });
    } catch (err) { console.error("reprise NC : " + err.message); }
  });
}

/** Un seul message Chat récapitulatif des NC dont le délai de justification est dépassé (1 relance max / NC / 24 h). */
function ncRelances_() {
  const limite = CONFIG.NC_DELAI_JUSTIF_H * 3600000;
  const tNow = Date.now();
  const sh = ncSheet_();
  const aRelancer = ncRead_().filter(function(n) {
    if (["ouverte", "contestee"].indexOf(n.STATUT) === -1) return false;
    const cree = new Date(ncIso_(n.CREE_LE)).getTime();
    if (tNow - cree < limite) return false;
    const rel = n.RELANCE_LE ? new Date(ncIso_(n.RELANCE_LE)).getTime() : 0;
    return !rel || tNow - rel >= 24 * 3600000;
  });
  if (!aRelancer.length) return;
  const parResp = {};
  aRelancer.forEach(function(n) {
    const k = n.RESPONSABLE_EMAIL || "—";
    (parResp[k] = parResp[k] || []).push(n);
    sh.getRange(n._row, COL_NC.RELANCE_LE).setValue(now());
  });
  let txt = "⏰ *Non-conformités sans explication depuis plus de " + CONFIG.NC_DELAI_JUSTIF_H + " h*\n";
  Object.keys(parResp).forEach(function(k) {
    txt += (k !== "—" ? mention(k) : "Responsable à désigner") + " : " +
      parResp[k].slice(0, 6).map(function(n) { return (n.NUM_CMD || n.NUM_EXPEDITION || n.ID) + " (" + ((NC_TYPES[n.TYPE] || {}).label || n.TYPE) + ")"; }).join(", ") +
      (parResp[k].length > 6 ? " … +" + (parResp[k].length - 6) : "") + "\n";
  });
  txt += "👉 " + frontUrl_();
  try { sendChatMessage({ text: txt }); } catch (e) {}
}

/** À exécuter UNE fois dans l'éditeur (optionnel) : balayage automatique toutes les heures. */
function installerDeclencheurNC() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === "ncBalayage") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("ncBalayage").timeBased().everyHours(1).create();
}


/** Ancien circuit (page Justificatifs) → met à jour la NC RETARD correspondante. */
function ncSyncDepuisJustifHistorique_(expId, motifs, commentaire, email) {
  try {
    const sh = ncSheet_();
    const n = ncRead_().find(function(x) { return x.EXP_ID === expId && x.TYPE === "RETARD"; });
    if (!n) return;
    ncMaj_(sh, n._row, {
      STATUT: "expliquee", EXPLICATION: commentaire || "(voir motifs)", EXPLIQUE_PAR: email, EXPLIQUE_LE: now(), MOTIFS: motifs,
      HISTORIQUE: ncHisto_(n.HISTORIQUE, email, "Explication : [" + motifs + "] " + (commentaire || "")),
    });
  } catch (e) { console.error("ncSyncDepuisJustifHistorique_ : " + e.message); }
}

/** Ancien circuit (validation/contestation du contrôleur) → met à jour la NC RETARD correspondante. */
function ncSyncDecisionHistorique_(expId, decision, email, commentaire) {
  try {
    const sh = ncSheet_();
    const n = ncRead_().find(function(x) { return x.EXP_ID === expId && x.TYPE === "RETARD"; });
    if (!n) return;
    const ts = now();
    const champs = { CONTROLEUR_EMAIL: email, DECISION: decision, DECISION_LE: ts, CONTROLEUR_COMMENTAIRE: commentaire || "" };
    if (decision === "acceptee") { champs.STATUT = "cloturee"; champs.CLOTURE_LE = ts; }
    else champs.STATUT = "ouverte"; // refusée : le responsable doit expliquer à nouveau
    champs.HISTORIQUE = ncHisto_(n.HISTORIQUE, email, decision === "acceptee" ? "Explication acceptée" + (commentaire ? " : " + commentaire : "") : "Explication refusée, à reformuler : " + commentaire);
    ncMaj_(sh, n._row, champs);
  } catch (e) { console.error("ncSyncDecisionHistorique_ : " + e.message); }
}

// ─── COORDINATION — CORRECTION DES ERREURS DE VALIDATION ──────────────────────
//
// Rôle « coordinateur » : aide les agents terrain et corrige leurs erreurs, sans droits d'administration.
//  - annulerEtapeExpedition : annule la DERNIÈRE étape validée (sortie, arrivée client ou entrée)
//  - transfererEntree       : l'entrée a été validée sur le mauvais client → on la déplace vers le bon
//  - corrigerEntree         : corrige la plaque / le chauffeur / le téléphone saisis à l'entrée
// Chaque action exige un motif, est tracée dans EVENEMENTS, prévient le Chat, et enregistre une
// non-conformité « Erreur de validation corrigée » (déjà clôturée : elle sert aux statistiques).
// Un coordinateur rattaché à un site ne peut agir que sur ce site ; l'admin peut tout corriger.

function coordUser_(email, exp) {
  const u = ncUser_(email);
  if (["coordinateur", "admin"].indexOf(u.ROLE) === -1) throw new Error("Réservé au coordinateur");
  if (exp && u.ROLE === "coordinateur" && u.SITE && !siteAutorise_(u, zoneToSite(exp.ZONE))) {
    throw new Error("Cette expédition concerne l'autre site");
  }
  return u;
}

function coordLireExp_(expId) {
  if (!expId) throw new Error("expId requis");
  const exp = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(e) { return e.ID === expId; });
  if (!exp) throw new Error("Expédition introuvable");
  return exp;
}

function coordMotif_(params) {
  const motif = String(params.motif || "").trim();
  if (motif.length < 5) throw new Error("Motif obligatoire (quelques mots au moins)");
  return motif;
}

/** Dernière étape validée d'une expédition : "sortie" | "arrivee" | "entree" | null. */
function coordEtape_(exp) {
  if (exp.T_SORTIE_SITE) return "sortie";
  if (exp.T_CHARGEMENT_FINI) return "arrivee";
  if (exp.T_ENTREE_SITE) return "entree";
  return null;
}

const COORD_ETAPE_LABEL = { sortie: "Sortie du site", arrivee: "Arrivée du client au magasin", entree: "Entrée sur le site" };
const COORD_ETAPE_JALONS = {
  sortie: ["SORTIE_SITE", "SORTIE_SHOWROOM"],
  arrivee: ["SAISIE_CODE"],
  entree: ["ENTREE_SITE", "ENTREE_SHOWROOM"],
};

/** E-mail de l'agent qui avait validé l'étape (dernier événement correspondant). */
function coordAuteurEtape_(expId, etape) {
  const jalons = COORD_ETAPE_JALONS[etape] || [];
  const evts = sheetToObjects(getSheet("EVENEMENTS"), COL_EVT).filter(function(e) {
    return e.EXP_ID === expId && jalons.indexOf(e.JALON) !== -1;
  });
  return evts.length ? { email: evts[evts.length - 1].ACTEUR_EMAIL, nom: evts[evts.length - 1].ACTEUR_NOM } : { email: "", nom: "" };
}

function coordDecolorer_(expId) {
  try {
    const sh = getSheet("EXPEDITIONS");
    const row = findRow(sh, COL_EXP.ID, expId);
    if (row > 0) sh.getRange(row, 1, 1, 18).setBackground(null);
  } catch (e) {}
}

function coordRevenirCommande_(cmdId) {
  try {
    const shCmd = getSheet("COMMANDES");
    const row = findRow(shCmd, COL_CMD.ID, cmdId);
    if (row > 0 && shCmd.getRange(row, COL_CMD.STATUT).getValue() === "terminee") {
      shCmd.getRange(row, COL_CMD.STATUT).setValue("en_attente");
    }
  } catch (e) {}
}

/** Clôture les NC automatiques devenues sans objet (l'étape qui les avait déclenchées est annulée). */
function coordClasserNc_(expId, types, texte, par) {
  try {
    const sh = ncSheet_();
    ncRead_().forEach(function(n) {
      if (n.EXP_ID !== expId || types.indexOf(n.TYPE) === -1 || n.STATUT === "cloturee") return;
      const ts = now();
      ncMaj_(sh, n._row, {
        STATUT: "cloturee", DECISION: "annulee", DECISION_LE: ts, CLOTURE_LE: ts,
        HISTORIQUE: ncHisto_(n.HISTORIQUE, par, texte),
      });
    });
  } catch (e) { console.error("coordClasserNc_ : " + e.message); }
}

function coordNotifier_(texte) {
  try { sendChatMessage({ text: texte + "\n👉 " + frontUrl_() }); } catch (e) {}
}

function coordNumero_(exp) {
  const cmd = getCmdsCache()[exp.CMD_ID] || {};
  return (exp.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || exp.NUM_EXPEDITION || exp.ID) + (cmd.NOM_CLIENT ? " · " + cmd.NOM_CLIENT : "");
}

/** Annule la dernière étape validée (motif obligatoire). */
function annulerEtapeExpedition(params) {
  const exp0 = coordLireExp_(params.expId);
  const u = coordUser_(params.acteurEmail, exp0);
  const motif = coordMotif_(params);
  let apres = null;
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const exp = coordLireExp_(params.expId); // relecture sous verrou
    const etape = coordEtape_(exp);
    if (!etape) throw new Error("Aucune étape à annuler sur cette expédition");
    const auteur = coordAuteurEtape_(exp.ID, etape);
    const id = exp.ID;
    const col = function(c, v) { updateExpCol(id, c, v); };

    if (etape === "sortie") {
      col(COL_EXP.T_SORTIE_SITE, "");
      col(COL_EXP.MOTIF_RETARD, ""); col(COL_EXP.COMMENTAIRE_RETARD, "");
      col(COL_EXP.VALIDATION_CONTROLEUR, ""); col(COL_EXP.CONTROLEUR_EMAIL, ""); col(COL_EXP.COMMENTAIRE_CONTROLEUR, "");
      col(COL_EXP.STATUT, "en_chargement");
      coordDecolorer_(id);
      coordRevenirCommande_(exp.CMD_ID);
      coordClasserNc_(id, ["RETARD", "SORTIE_SANS_PHOTOS"], "Sortie annulée par le coordinateur — non-conformité sans objet", u.NOM || u.EMAIL);
    } else if (etape === "arrivee") {
      const enfants = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) { return e.EXP_PARENT_ID === id; });
      if (enfants.length) throw new Error("Un reliquat a été créé à cette étape : demande à l'administrateur de la corriger.");
      col(COL_EXP.T_CHARGEMENT_FINI, "");
      col(COL_EXP.RESPONSABLE_EMAIL, ""); col(COL_EXP.NOM_ACTEUR_RESPONSABLE, "");
      col(COL_EXP.STATUT, "entree_site");
      coordClasserNc_(id, ["PLAQUE", "VALIDATION_RAPIDE"], "Arrivée annulée par le coordinateur — non-conformité sans objet", u.NOM || u.EMAIL);
    } else { // entree
      col(COL_EXP.T_ENTREE_SITE, ""); col(COL_EXP.PLAQUE, ""); col(COL_EXP.CHAUFFEUR, ""); col(COL_EXP.TEL_CHAUFFEUR, "");
      col(COL_EXP.CHEF_POSTE_EMAIL, ""); col(COL_EXP.NOM_ACTEUR_GARDE, "");
      col(COL_EXP.STATUT, "en_attente");
      // Les photos de l'entrée annulée ne doivent pas ressortir à la prochaine entrée
      try {
        const shM = getSheet("MEDIAS");
        sheetToObjects(shM, COL_MED).forEach(function(m) {
          if (m.EXP_ID === id && (m.TYPE === "plaque" || m.TYPE === "permis")) shM.getRange(m._row, COL_MED.TYPE).setValue(m.TYPE + "_annulee");
        });
      } catch (e) {}
    }

    const ts = now();
    addEvenement(id, "ETAPE_ANNULEE", u.EMAIL, u.NOM, ts, "Étape annulée : " + COORD_ETAPE_LABEL[etape] + " — motif : " + motif);
    apres = function() {
      ncOuvrir_("ERREUR_VALIDATION", exp,
        "« " + COORD_ETAPE_LABEL[etape] + " » annulée par " + (u.NOM || u.EMAIL) + " — motif : " + motif,
        { manuel: true, parEmail: u.EMAIL, responsableEmail: auteur.email || undefined, silencieux: true, statut: "cloturee", decision: "enregistree" });
      coordNotifier_("↩️ *Étape annulée* — " + COORD_ETAPE_LABEL[etape] + "\n" + coordNumero_(exp) + " (" + exp.ZONE + ")\n" +
        "Par " + (u.NOM || u.EMAIL) + " — motif : " + motif);
    };
  } finally { lock.releaseLock(); }
  // Hors verrou : ncOuvrir_ prend lui-même le verrou (non réentrant)
  if (apres) apres();
  return { ok: true };
}

/** L'entrée a été validée sur le mauvais client : on la déplace vers la bonne expédition (photos comprises). */
function transfererEntree(params) {
  const de = coordLireExp_(params.deExpId);
  const vers = coordLireExp_(params.versExpId);
  const u = coordUser_(params.acteurEmail, de);
  coordUser_(params.acteurEmail, vers);
  const motif = coordMotif_(params);
  if (de.ID === vers.ID) throw new Error("Choisis une autre expédition");
  let apres = null;
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const src = coordLireExp_(params.deExpId), dst = coordLireExp_(params.versExpId);
    if (!src.T_ENTREE_SITE) throw new Error("Aucune entrée à déplacer sur l'expédition d'origine");
    if (src.T_CHARGEMENT_FINI) throw new Error("L'arrivée au magasin a déjà été validée : annule d'abord cette étape.");
    if (dst.T_ENTREE_SITE || dst.STATUT !== "en_attente") throw new Error("La nouvelle expédition n'est pas en attente d'entrée");
    if (zoneToSite(src.ZONE) !== zoneToSite(dst.ZONE)) throw new Error("Les deux expéditions ne sont pas sur le même site");
    if (zoneEstShowroom(src.ZONE) !== zoneEstShowroom(dst.ZONE)) {
      throw new Error("Une entrée showroom et une entrée poste de garde ne sont pas interchangeables");
    }
    const auteur = coordAuteurEtape_(src.ID, "entree");
    const set = function(id, c, v) { updateExpCol(id, c, v); };
    // Recopie vers la bonne expédition
    set(dst.ID, COL_EXP.T_ENTREE_SITE, src.T_ENTREE_SITE);
    set(dst.ID, COL_EXP.PLAQUE, src.PLAQUE); set(dst.ID, COL_EXP.CHAUFFEUR, src.CHAUFFEUR);
    set(dst.ID, COL_EXP.TEL_CHAUFFEUR, src.TEL_CHAUFFEUR);
    set(dst.ID, COL_EXP.CHEF_POSTE_EMAIL, src.CHEF_POSTE_EMAIL); set(dst.ID, COL_EXP.NOM_ACTEUR_GARDE, src.NOM_ACTEUR_GARDE);
    set(dst.ID, COL_EXP.STATUT, "entree_site");
    // Photos plaque / permis : elles suivent le véhicule
    try {
      const shM = getSheet("MEDIAS");
      sheetToObjects(shM, COL_MED).forEach(function(m) {
        if (m.EXP_ID === src.ID && (m.TYPE === "plaque" || m.TYPE === "permis")) shM.getRange(m._row, COL_MED.EXP_ID).setValue(dst.ID);
      });
    } catch (e) {}
    // Remise à zéro de l'expédition d'origine
    set(src.ID, COL_EXP.T_ENTREE_SITE, ""); set(src.ID, COL_EXP.PLAQUE, ""); set(src.ID, COL_EXP.CHAUFFEUR, "");
    set(src.ID, COL_EXP.TEL_CHAUFFEUR, ""); set(src.ID, COL_EXP.CHEF_POSTE_EMAIL, ""); set(src.ID, COL_EXP.NOM_ACTEUR_GARDE, "");
    set(src.ID, COL_EXP.STATUT, "en_attente");

    const ts = now();
    addEvenement(src.ID, "ENTREE_TRANSFEREE", u.EMAIL, u.NOM, ts, "Entrée déplacée vers « " + coordNumero_(dst) + " » (" + dst.ZONE + ") — motif : " + motif);
    addEvenement(dst.ID, "ENTREE_TRANSFEREE", u.EMAIL, u.NOM, ts, "Entrée reçue depuis « " + coordNumero_(src) + " » (" + src.ZONE + ") — " + src.PLAQUE + " · " + src.CHAUFFEUR + " — motif : " + motif);
    apres = function() {
      ncOuvrir_("ERREUR_VALIDATION", src,
        "Entrée validée sur le mauvais client, déplacée vers « " + coordNumero_(dst) + " » par " + (u.NOM || u.EMAIL) + " — motif : " + motif,
        { manuel: true, parEmail: u.EMAIL, responsableEmail: auteur.email || undefined, silencieux: true, statut: "cloturee", decision: "enregistree" });
      coordNotifier_("🔁 *Entrée corrigée — mauvais client*\nDe : " + coordNumero_(src) + " (" + src.ZONE + ")\nVers : " + coordNumero_(dst) + " (" + dst.ZONE + ")\n" +
        "Véhicule " + (src.PLAQUE || "—") + " · " + (src.CHAUFFEUR || "—") + "\nPar " + (u.NOM || u.EMAIL) + " — motif : " + motif);
      try { notifyEntreeSite(dst, getCmdsCache()[dst.CMD_ID] || {}, u.NOM, u.EMAIL, ts, src.PLAQUE, src.CHAUFFEUR); } catch (e) {}
    };
  } finally { lock.releaseLock(); }
  if (apres) apres();
  return { ok: true };
}

/** Corrige la plaque / le chauffeur / le téléphone saisis à l'entrée (avant ou après l'arrivée du client). */
function corrigerEntree(params) {
  const exp = coordLireExp_(params.expId);
  const u = coordUser_(params.acteurEmail, exp);
  const motif = coordMotif_(params);
  if (!exp.T_ENTREE_SITE) throw new Error("Aucune entrée enregistrée sur cette expédition");
  const plaque = params.plaque !== undefined ? String(params.plaque).trim().toUpperCase() : undefined;
  const chauffeur = params.chauffeur !== undefined ? String(params.chauffeur).trim() : undefined;
  const tel = params.telChauffeur !== undefined ? String(params.telChauffeur).trim() : undefined;
  if (plaque === "" && !zoneEstShowroom(exp.ZONE)) throw new Error("La plaque ne peut pas être vide");
  if (chauffeur === "" && !zoneEstShowroom(exp.ZONE)) throw new Error("Le nom du chauffeur ne peut pas être vide");
  const changes = [];
  if (plaque !== undefined && plaque !== String(exp.PLAQUE || "")) { updateExpCol(exp.ID, COL_EXP.PLAQUE, plaque); changes.push("plaque " + (exp.PLAQUE || "—") + " → " + (plaque || "—")); }
  if (chauffeur !== undefined && chauffeur !== String(exp.CHAUFFEUR || "")) { updateExpCol(exp.ID, COL_EXP.CHAUFFEUR, chauffeur); changes.push("chauffeur " + (exp.CHAUFFEUR || "—") + " → " + (chauffeur || "—")); }
  if (tel !== undefined && tel !== String(exp.TEL_CHAUFFEUR || "")) { updateExpCol(exp.ID, COL_EXP.TEL_CHAUFFEUR, tel); changes.push("téléphone modifié"); }
  if (!changes.length) throw new Error("Rien n'a changé");
  addEvenement(exp.ID, "ENTREE_CORRIGEE", u.EMAIL, u.NOM, now(), "Entrée corrigée : " + changes.join(", ") + " — motif : " + motif);
  return { ok: true, modifications: changes };
}

// ─── ADMINISTRATION — NETTOYAGE DES DONNÉES ───────────────────────────────────
//
// Permet à l'admin de lister les lignes de chaque onglet, de les filtrer (côté écran) et de
// supprimer une sélection pour repartir sur une base propre.
// Sécurités : admin uniquement, phrase de confirmation "SUPPRIMER", et CORBEILLE : toute ligne
// supprimée y est copiée (restaurable tant que la corbeille n'est pas vidée).
// Supprimer une expédition supprime aussi ses événements, médias, photos (dossier Drive mis à la
// corbeille Drive) et son suivi flotte ; la commande parente part avec sa dernière expédition.

const ADMIN_TABLES = [
  "COMMANDES", "EXPEDITIONS", "EVENEMENTS", "MEDIAS", "PHOTOS_CHARGEMENT", "NON_CONFORMITES",
  "SUIVI_LIVRAISON_INTERNE", "HEURE_DEPART_FLOTTE",
  "FLOTTE_CHAUFFEURS", "CLIENTS_LIVRAISON_INTERNE", "MOTIFS_RETARD_FLOTTE", "MOTIFS_RETARD",
  "UTILISATEURS",
];
const ADMIN_LIMITE_LISTE = 3000;
const ADMIN_LIMITE_SUPPRESSION = 5000;

function adminTableOk_(t) {
  const table = String(t || "").toUpperCase();
  if (ADMIN_TABLES.indexOf(table) === -1) throw new Error("Onglet non autorisé : " + t);
  return table;
}

/** Valeur de cellule sérialisable (dates → ISO, texte long tronqué pour l'affichage). */
function adminCell_(v, tronquer) {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string" && tronquer && v.length > 160) return v.substring(0, 160) + "… (" + v.length + " car.)";
  return v;
}

/** Lit toutes les valeurs d'un onglet. MEDIAS : la colonne DataUrl (énorme) n'est jamais lue. */
function adminLireOnglet_(name) {
  const sh = getSheet(name);
  if (!sh) throw new Error("Onglet introuvable : " + name);
  const last = sh.getLastRow(), cols = sh.getLastColumn();
  if (last < 1) return { sh: sh, headers: [], rows: [] };
  if (name === "MEDIAS") {
    const a = sh.getRange(1, 1, last, 3).getValues();
    const b = cols >= 5 ? sh.getRange(1, 5, last, Math.min(2, cols - 4)).getValues() : a.map(function() { return []; });
    const all = a.map(function(r, i) { return r.concat(b[i]); });
    return { sh: sh, headers: all[0], rows: all.slice(1), skipDataUrl: true };
  }
  const all = sh.getRange(1, 1, last, cols).getValues();
  return { sh: sh, headers: all[0], rows: all.slice(1) };
}

/**
 * Nettoyage des données faussées par l'ancien calcul (le temps de service partait de l'annonce du commercial
 * au lieu de l'entrée du client sur place).
 *  - Retards (> 30 min) qui n'en sont plus avec le bon calcul : statut de l'expédition remis à « sortie »,
 *    motif/commentaire de retard retirés, non-conformité RETARD annulée (decision = "annulee") SI personne n'a encore décidé.
 *  - Non-conformités déjà tranchées par le coordinateur : jamais modifiées (comptées pour revue manuelle).
 *  - Alertes « chargement en cours depuis X min » calculées depuis l'annonce : annulées si elles ne tiennent plus.
 * appliquer = false → simple aperçu (rien n'est modifié).
 */
function adminRecalculerTempsService(params) {
  assertAdmin(params.acteurEmail);
  const appliquer = params.appliquer === true || String(params.appliquer) === "true";
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP);
    const expParId = {};
    exps.forEach(function(e) { expParId[e.ID] = e; });
    const sh = ncSheet_();
    const ncs = ncRead_();
    const ts = now();
    const rapport = { appliquer: appliquer, expeditionsCorrigees: 0, ncAnnulees: 0, ncMisesAJour: 0, ncDejaTranchees: 0, exemples: [] };
    const sansDecision = function(n) { return !n.DECISION && ["ouverte", "contestee", "expliquee"].indexOf(n.STATUT) !== -1; };
    const annuler = function(n, texte) {
      ncMaj_(sh, n._row, { STATUT: "cloturee", DECISION: "annulee", DECISION_LE: ts, CLOTURE_LE: ts, HISTORIQUE: ncHisto_(n.HISTORIQUE, "système", texte) });
    };

    // 1) Retards recalculés depuis l'entrée du client
    exps.forEach(function(e) {
      if (e.ARCHIVED_AT || !e.T_SORTIE_SITE || !e.T_ENTREE_SITE) return;
      const dNew = dureeService_(e), dOld = dureeMin(e.T0, e.T_SORTIE_SITE);
      if (dNew === null || dOld === null || dNew === dOld) return;
      const lies = ncs.filter(function(n) { return n.EXP_ID === e.ID && n.TYPE === "RETARD"; });
      const fauxRetard = dOld > CONFIG.DELAI_MAX_MIN && dNew <= CONFIG.DELAI_MAX_MIN;
      if (fauxRetard) {
        const tranchees = lies.filter(function(n) { return n.DECISION && n.DECISION !== "annulee"; });
        const aAnnuler = lies.filter(sansDecision);
        const touche = e.STATUT === "retard_a_justifier" || !!e.MOTIF_RETARD || aAnnuler.length > 0;
        if (!touche && !tranchees.length) return;
        if (rapport.exemples.length < 8) rapport.exemples.push({ numCmd: e.NUM_CMD_NAV_LOCAL || (e.NUM_EXPEDITION || e.ID), zone: e.ZONE, ancien: dOld, nouveau: dNew });
        rapport.ncDejaTranchees += tranchees.length;
        rapport.expeditionsCorrigees++;
        rapport.ncAnnulees += aAnnuler.length;
        if (appliquer) {
          if (e.STATUT === "retard_a_justifier") updateExpCol(e.ID, COL_EXP.STATUT, "sortie");
          if (!tranchees.length) {
            if (e.MOTIF_RETARD) updateExpCol(e.ID, COL_EXP.MOTIF_RETARD, "");
            if (e.COMMENTAIRE_RETARD) updateExpCol(e.ID, COL_EXP.COMMENTAIRE_RETARD, "");
            if (e.VALIDATION_CONTROLEUR === "contredit") updateExpCol(e.ID, COL_EXP.VALIDATION_CONTROLEUR, "");
          }
          aAnnuler.forEach(function(n) {
            annuler(n, "Annulée : le temps de service se compte depuis l'entrée du client sur place (" + dNew + " min, seuil " +
              CONFIG.DELAI_MAX_MIN + " min) — l'ancien calcul donnait " + dOld + " min depuis l'annonce du commercial" +
              (n.MOTIFS ? ". Motifs d'origine : " + n.MOTIFS : ""));
          });
        }
      } else if (dOld > CONFIG.DELAI_MAX_MIN) {
        // Toujours en retard, mais avec une durée plus courte : on met le détail à jour
        lies.filter(sansDecision).forEach(function(n) {
          rapport.ncMisesAJour++;
          if (appliquer) ncMaj_(sh, n._row, {
            DETAIL: "Livraison en " + dNew + " min depuis l'entrée du client (seuil " + CONFIG.DELAI_MAX_MIN + " min)",
            HISTORIQUE: ncHisto_(n.HISTORIQUE, "système", "Durée recalculée depuis l'entrée du client : " + dNew + " min (au lieu de " + dOld + ")"),
          });
        });
      }
    });

    // 2) Alertes « chargement en cours depuis X min » mesurées depuis l'annonce
    ncs.forEach(function(n) {
      if (n.TYPE !== "ATTENTE" || !sansDecision(n) || String(n.DETAIL || "").indexOf("Chargement en cours depuis") !== 0) return;
      const e = expParId[n.EXP_ID];
      if (!e || !e.T_ENTREE_SITE) return;
      const att = Math.round((new Date(ncIso_(n.CREE_LE)).getTime() - new Date(e.T_ENTREE_SITE).getTime()) / 60000);
      if (att <= CONFIG.NC_CHARGEMENT_MAX_MIN) {
        rapport.ncAnnulees++;
        if (appliquer) annuler(n, "Annulée : l'attente se compte depuis l'entrée du client sur place (" + att + " min, seuil " + CONFIG.NC_CHARGEMENT_MAX_MIN + " min)");
      }
    });
    return Object.assign({ ok: true }, rapport);
  } finally { lock.releaseLock(); }
}

// ─── VALIDATIONS REFUSÉES + LIVRAISONS BLOQUÉES ────────────────────────────────
//
// Quand une validation échoue (photo refusée, Drive, réseau, règle métier…), l'heure de la tentative est
// inscrite dans EVENEMENTS (jalon TENTATIVE_ECHOUEE) : on sait qui a essayé, quand, et quel message est apparu.
// Une livraison restée bloquée (véhicule parti, saisie jamais passée) peut ensuite être « régularisée » :
// le coordinateur / l'admin fixe l'heure de sortie réelle, au lieu de laisser courir un chronomètre de 200 h.

const ACTIONS_JOURNALISEES = ["chauffeurJalon", "chauffeurControleVehicule", "jalon_entree_site", "jalon_entree_showroom", "jalon_sortie_showroom", "jalon_saisie_code",
  "jalon_sortie_site", "jalon_t3", "jalon_chargement_fini", "addPhotoChargement"];

function journaliserEchec_(ctx, err) {
  try {
    if (!ctx || !ctx.expId || ACTIONS_JOURNALISEES.indexOf(ctx.action) === -1) return;
    addEvenement(String(ctx.expId), "TENTATIVE_ECHOUEE", ctx.email || "", ctx.nom || "", now(),
      ctx.action + " — " + String((err && err.message) || err).replace(/\s+/g, " ").substring(0, 300));
  } catch (e) { console.error("journaliserEchec_ : " + e.message); }
}

const BLOQUEES_EXCLUS = ["sortie", "retard_a_justifier", "annulee", "annule", "supprimee", "en_attente", "archivee"];

/** Livraisons entrées sur site mais jamais sorties (en base), avec toutes les heures connues. */
function getLivraisonsBloquees(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "coordinateur", "controleur"].indexOf(u.ROLE) === -1) throw new Error("Réservé au coordinateur");
  const seuilMs = (Number(params.seuilH) > 0 ? Number(params.seuilH) : 3) * 3600000;
  const cmds = {};
  sheetToObjects(getSheet("COMMANDES"), COL_CMD).forEach(function(c) { cmds[c.ID] = c; });
  const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) {
    if (!e.ID || e.ARCHIVED_AT || e.MODE_LIVRAISON === "interne") return false;
    if (!e.T_ENTREE_SITE || e.T_SORTIE_SITE) return false;
    if (BLOQUEES_EXCLUS.indexOf(String(e.STATUT || "").toLowerCase()) !== -1) return false;
    const t = friseMs_(e.T_ENTREE_SITE);
    if (t === null || Date.now() - t < seuilMs) return false;
    return ncVisible_(u, { SITE: (cmds[e.CMD_ID] || {}).SITE || "", ZONE: e.ZONE, RESPONSABLE_EMAIL: "" });
  });
  const ids = {};
  exps.forEach(function(e) { ids[e.ID] = []; });
  sheetToObjects(getSheet("EVENEMENTS"), COL_EVT).forEach(function(ev) { if (ids[ev.EXP_ID]) ids[ev.EXP_ID].push(ev); });
  const noms = friseNoms_();
  const liste = exps.map(function(e) {
    const cmd = cmds[e.CMD_ID] || {};
    const evts = ids[e.ID].sort(function(a, b) { return (friseMs_(a.TIMESTAMP) || 0) - (friseMs_(b.TIMESTAMP) || 0); });
    const tentatives = evts.filter(function(x) { return x.JALON === "TENTATIVE_ECHOUEE"; }).map(function(x) {
      return { at: ncIso_(x.TIMESTAMP), acteurNom: x.ACTEUR_NOM || noms[String(x.ACTEUR_EMAIL || "").toLowerCase()] || x.ACTEUR_EMAIL || "", message: x.COMMENTAIRE || "" };
    });
    const erreursDrive = evts.filter(function(x) { return x.JALON === "ERREUR_DRIVE"; }).length;
    const activites = evts.filter(function(x) { return ["SAISIE_CODE", "PHOTOS_CHARGEMENT", "ERREUR_DRIVE"].indexOf(x.JALON) !== -1; });
    const derniereAct = activites.length ? friseMs_(activites[activites.length - 1].TIMESTAMP) : null;
    const tEntree = friseMs_(e.T_ENTREE_SITE);
    const tArrivee = friseMs_(e.T_CHARGEMENT_FINI);
    const tPhotos = (function() { const p = evts.filter(function(x) { return x.JALON === "PHOTOS_CHARGEMENT"; }); return p.length ? friseMs_(p[p.length - 1].TIMESTAMP) : null; })();
    // Heure proposée : première tentative de sortie refusée, sinon dernière action connue, sinon l'arrivée au magasin
    const tentSortie = tentatives.filter(function(x) { return /^(jalon_sortie_site|jalon_sortie_showroom|jalon_t3)/.test(x.message); })[0] || null;
    let sug = null, source = "";
    if (tentSortie) { sug = new Date(tentSortie.at).getTime(); source = "Première tentative de sortie refusée"; }
    else if (derniereAct !== null) { sug = derniereAct; source = "Dernière action enregistrée au magasin"; }
    else if (tArrivee !== null) { sug = tArrivee; source = "Arrivée validée au magasin"; }
    else { sug = tEntree; source = "Entrée sur le site (aucune autre action enregistrée)"; }
    const iso = function(ms) { return ms === null || ms === undefined ? null : new Date(ms).toISOString(); };
    return {
      expId: e.ID, numCmd: e.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "", client: cmd.NOM_CLIENT || "", zone: e.ZONE || "",
      statut: e.STATUT || "", showroom: ncCategorieZone_(e.ZONE) === "showroom", plaque: e.PLAQUE || "", chauffeur: e.CHAUFFEUR || "",
      site: cmd.SITE || zoneToSite(e.ZONE) || "", posteEmail: e.CHEF_POSTE_EMAIL || "", posteNom: e.CHEF_POSTE_EMAIL ? (noms[String(e.CHEF_POSTE_EMAIL).toLowerCase()] || e.NOM_ACTEUR_GARDE || e.CHEF_POSTE_EMAIL) : (e.NOM_ACTEUR_GARDE || ""),
      entreeAt: iso(tEntree), arriveeAt: iso(tArrivee), photosAt: iso(tPhotos), derniereActiviteAt: iso(derniereAct),
      ageH: Math.round((Date.now() - tEntree) / 360000) / 10,
      tentatives: tentatives.slice(-10), nbTentatives: tentatives.length, erreursDrive: erreursDrive,
      suggestionAt: iso(sug), suggestionSource: source,
      suggestionDureeMin: Math.max(0, Math.round((sug - tEntree) / 60000)),
    };
  });
  liste.sort(function(a, b) { return String(a.entreeAt).localeCompare(String(b.entreeAt)); });
  const agents = sheetToObjects(getSheet("UTILISATEURS"), COL_USR)
    .filter(function(x) { return x.ACTIF && x.EMAIL && ["chef_poste", "agent_showroom"].indexOf(x.ROLE) !== -1; })
    .map(function(x) { return { email: x.EMAIL, nom: x.NOM || x.EMAIL, role: x.ROLE, site: x.SITE || "" }; });
  return { ok: true, livraisons: liste, delaiMaxMin: CONFIG.DELAI_MAX_MIN, agents: agents };
}

/**
 * Régularise la sortie de livraisons restées bloquées. items = [{ expId, sortieAt }] (sortieAt ISO).
 * Le temps de service s'arrête à l'heure choisie ; l'opération est tracée (qui, quand, pourquoi).
 */
function regulariserSorties(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "coordinateur", "controleur"].indexOf(u.ROLE) === -1) throw new Error("Réservé au coordinateur");
  const items = Array.isArray(params.items) ? params.items : [];
  if (!items.length) throw new Error("Aucune livraison à régulariser");
  const comm = String(params.commentaire || "").trim();
  if (comm.length < 5) throw new Error("Indique la raison de la régularisation (5 caractères minimum)");
  const exps = {};
  sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).forEach(function(e) { exps[e.ID] = e; });
  const qui = u.NOM || u.EMAIL;
  const traitees = [], ignorees = [];
  items.forEach(function(it) {
    const e = exps[String(it.expId || "")];
    try {
      if (!e) throw new Error("livraison introuvable");
      if (!e.T_ENTREE_SITE) throw new Error("jamais entrée sur le site");
      if (e.T_SORTIE_SITE) throw new Error("déjà sortie");
      const t = new Date(it.sortieAt).getTime();
      if (isNaN(t)) throw new Error("heure invalide");
      const tEntree = new Date(e.T_ENTREE_SITE).getTime();
      if (t < tEntree) throw new Error("l'heure de sortie précède l'entrée");
      if (t > Date.now() + 60000) throw new Error("l'heure de sortie est dans le futur");
      const ts = new Date(t).toISOString();
      const duree = dureeMin(e.T_ENTREE_SITE, ts);
      const enRetard = duree !== null && duree > CONFIG.DELAI_MAX_MIN;
      // Responsabilité du blocage (poste de garde / agent showroom en principe) et sort de l'alerte « attente anormale »
      const imp = ncImputation_(it.imputation);
      const posteImpute = imp === "garde" || imp === "showroom";
      let cible = "";
      if (posteImpute) {
        cible = String(it.imputeA || e.CHEF_POSTE_EMAIL || "").trim();
        if (!cible) throw new Error("indique la personne en cause (aucun agent enregistré à l'entrée)");
        const cu = sheetToObjects(getSheet("UTILISATEURS"), COL_USR).find(function(x) { return x.ACTIF && x.EMAIL && x.EMAIL.toLowerCase() === cible.toLowerCase(); });
        if (!cu) throw new Error("personne désignée inconnue ou désactivée");
        cible = cu.EMAIL;
      }
      updateExpCol(e.ID, COL_EXP.T_SORTIE_SITE, ts);
      updateExpCol(e.ID, COL_EXP.STATUT, enRetard ? "retard_a_justifier" : "sortie");
      addEvenement(e.ID, "SORTIE_REGULARISEE", u.EMAIL, qui, ts,
        "Sortie régularisée par " + qui + " le " + Utilities.formatDate(new Date(), "Africa/Dakar", "dd/MM/yyyy HH:mm") +
        " — heure retenue : " + Utilities.formatDate(new Date(t), "Africa/Dakar", "dd/MM/yyyy HH:mm") +
        (imp ? " — cause : " + NC_IMPUTATIONS[imp] + (cible ? " (" + ncNomUtilisateur_(cible) + ")" : "") : "") + " — " + comm);
      const sh = ncSheet_();
      const dureeH = Math.round((Date.now() - tEntree) / 360000) / 10;
      let liees = ncRead_().filter(function(n) { return n.EXP_ID === e.ID && n.TYPE === "ATTENTE" && n.DECISION !== "annulee"; });
      if (posteImpute && !liees.length) {
        // Pas d'alerte automatique : on la crée pour que la faute soit tracée et comptée
        ncOuvrir_("ATTENTE", e, "Sortie non enregistrée : le véhicule est resté " + dureeH + " h sans validation de sortie", { parEmail: u.EMAIL, silencieux: true, manuel: true });
        liees = ncRead_().filter(function(n) { return n.EXP_ID === e.ID && n.TYPE === "ATTENTE" && n.DECISION !== "annulee"; });
      }
      liees.filter(function(n) { return !n.DECISION && ["ouverte", "contestee", "expliquee"].indexOf(n.STATUT) !== -1; }).forEach(function(n) {
        const tsn = now();
        if (posteImpute) {
          ncMaj_(sh, n._row, { STATUT: "cloturee", DECISION: "acceptee", DECISION_LE: tsn, CLOTURE_LE: tsn, CONTROLEUR_EMAIL: u.EMAIL,
            CONTROLEUR_COMMENTAIRE: comm, IMPUTATION: imp, IMPUTE_A: cible,
            HISTORIQUE: ncHisto_(n.HISTORIQUE, qui, "Responsabilité imputée à " + ncNomUtilisateur_(cible) + " (" + NC_IMPUTATIONS[imp] + ") — sortie régularisée (" + duree + " min depuis l'entrée du client). " + comm) });
        } else if (imp === "magasin" || !imp) {
          ncMaj_(sh, n._row, { HISTORIQUE: ncHisto_(n.HISTORIQUE, qui, "Sortie régularisée (" + duree + " min depuis l'entrée du client) — l'alerte reste à expliquer par le magasin. " + comm) });
        } else {
          ncMaj_(sh, n._row, { STATUT: "cloturee", DECISION: "annulee", DECISION_LE: tsn, CLOTURE_LE: tsn, IMPUTATION: imp,
            HISTORIQUE: ncHisto_(n.HISTORIQUE, qui, "Annulée : sortie régularisée à l'heure réelle (" + duree + " min depuis l'entrée du client). Cause : " + NC_IMPUTATIONS[imp] + ". " + comm) });
        }
      });
      coloriserLigneExp(e.ID, enRetard);
      if (enRetard) ncOuvrir_("RETARD", e, "Livraison en " + duree + " min depuis l'entrée du client (seuil " + CONFIG.DELAI_MAX_MIN + " min) — sortie régularisée", { parEmail: u.EMAIL, silencieux: true });
      else checkCommandeComplete(e.CMD_ID);
      traitees.push({ expId: e.ID, numCmd: e.NUM_CMD_NAV_LOCAL || "", dureeMin: duree, enRetard: enRetard });
    } catch (err) {
      ignorees.push({ expId: String(it.expId || ""), raison: err.message });
    }
  });
  return { ok: true, traitees: traitees, ignorees: ignorees };
}

function adminCompterDonnees(params) {
  assertAdmin(params.acteurEmail);
  const out = {};
  ADMIN_TABLES.forEach(function(t) {
    const sh = getSheet(t);
    out[t] = sh ? Math.max(0, sh.getLastRow() - 1) : 0;
  });
  const c = getSheet("CORBEILLE");
  out.CORBEILLE = c ? Math.max(0, c.getLastRow() - 1) : 0;
  return { ok: true, comptes: out };
}

/** Lignes d'un onglet, les plus récentes d'abord (max 3000). Le filtrage se fait à l'écran. */
function adminListerDonnees(params) {
  assertAdmin(params.acteurEmail);
  const table = adminTableOk_(params.table);
  const lu = adminLireOnglet_(table);
  let headers = lu.headers.map(String);
  let rows = lu.rows.map(function(r) { return r.slice(); });

  // Expéditions : on ajoute le N° de commande et le client (utile pour chercher / filtrer)
  if (table === "EXPEDITIONS") {
    const cmds = getCmdsCache();
    const iCmd = COL_EXP.CMD_ID - 1;
    headers = ["N° commande", "Client"].concat(headers);
    rows = rows.map(function(r) {
      const c = cmds[r[iCmd]] || {};
      return [c.NUM_CMD_NAV || "", c.NOM_CLIENT || ""].concat(r);
    });
  }
  const ajout = table === "EXPEDITIONS" ? 2 : 0;
  const total = rows.length;
  const out = [];
  for (let i = rows.length - 1; i >= 0 && out.length < ADMIN_LIMITE_LISTE; i--) {
    const r = rows[i];
    const id = String(r[ajout] === undefined ? "" : r[ajout]);
    if (!id) continue;
    out.push({ id: id, cells: r.map(function(v) { return adminCell_(v, true); }) });
  }
  return { ok: true, table: table, headers: headers, idCol: ajout, rows: out, total: total, tronque: total > out.length };
}

/** Ajoute des lignes à la CORBEILLE. rows = [{table, id, values}] */
function adminSauverCorbeille_(lot, admin, ts, rows) {
  if (!rows.length) return;
  const sh = getSheet("CORBEILLE");
  const data = rows.map(function(r) {
    let json = JSON.stringify(r.values.map(function(v) { return v instanceof Date ? v.toISOString() : v; }));
    if (json.length > 49000) {
      // cellule trop longue (data URL d'image) : on garde le reste, on tronque les gros champs
      json = JSON.stringify(r.values.map(function(v) {
        v = v instanceof Date ? v.toISOString() : v;
        return typeof v === "string" && v.length > 1500 ? "[tronqué — " + v.length + " caractères]" : v;
      }));
    }
    return [genId(), lot, ts, admin.EMAIL, r.table, r.id, json];
  });
  sh.getRange(sh.getLastRow() + 1, 1, data.length, 7).setValues(data);
}

/** Supprime des lignes (numéros de ligne 1-based) par blocs consécutifs, de bas en haut. */
function adminSupprimerNumLignes_(sh, numLignes) {
  const tri = numLignes.slice().sort(function(a, b) { return b - a; });
  let i = 0;
  while (i < tri.length) {
    let debut = tri[i], n = 1;
    while (i + n < tri.length && tri[i + n] === debut - n) n++;
    sh.deleteRows(debut - n + 1, n);
    i += n;
  }
}

/**
 * Supprime les lignes dont la 1re colonne (ID) est dans `ids`, avec cascade pour
 * COMMANDES / EXPEDITIONS. Sauvegarde tout dans CORBEILLE.
 */
function adminSupprimerLignes(params) {
  const admin = assertAdmin(params.acteurEmail);
  if (String(params.confirmation || "") !== "SUPPRIMER") throw new Error('Confirmation manquante : tapez "SUPPRIMER".');
  const table = adminTableOk_(params.table);
  let ids = params.ids;
  if (!Array.isArray(ids) || !ids.length) throw new Error("Aucune ligne sélectionnée");
  if (ids.length > ADMIN_LIMITE_SUPPRESSION) throw new Error("Maximum " + ADMIN_LIMITE_SUPPRESSION + " lignes par suppression.");
  ids = ids.map(String);
  return adminSupprimerLignesCoeur_(admin, table, ids);
}

/** Cœur de la suppression avec corbeille (aussi utilisé par le nettoyage automatique des livraisons internes). */
function adminSupprimerLignesCoeur_(admin, table, ids) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ts = now();
    const lot = genId();
    const rapport = {};
    const aSauver = [];
    const idSet = function(arr) { const o = {}; arr.forEach(function(x) { o[x] = true; }); return o; };

    // ── Plan : { nomOnglet: { numeros: [...], lignes: [{id, values}] } }
    const plan = {};
    const planifier = function(name, predicat) {
      const lu = adminLireOnglet_(name);
      const num = [];
      lu.rows.forEach(function(r, i) {
        if (!predicat(r)) return;
        num.push(i + 2);
        // MEDIAS : la colonne DataUrl (image) n'est pas lue → on réserve sa place pour garder l'alignement à la restauration
        const vals = name === "MEDIAS" ? r.slice(0, 3).concat(["[image non sauvegardée]"], r.slice(3)) : r;
        aSauver.push({ table: name, id: String(r[0]), values: vals });
      });
      plan[name] = { sh: lu.sh, num: num };
      rapport[name] = (rapport[name] || 0) + num.length;
    };

    let expIds = [], cmdIdsTouches = [];
    if (table === "COMMANDES") {
      const cmdSet = idSet(ids);
      const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP);
      expIds = exps.filter(function(e) { return cmdSet[e.CMD_ID]; }).map(function(e) { return e.ID; });
      cmdIdsTouches = ids;
    } else if (table === "EXPEDITIONS") {
      expIds = ids;
      const sel = idSet(ids);
      cmdIdsTouches = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP)
        .filter(function(e) { return sel[e.ID]; }).map(function(e) { return e.CMD_ID; });
    }

    let foldersDrive = [], filesDrive = [];

    if (table === "COMMANDES" || table === "EXPEDITIONS") {
      const expSet = idSet(expIds);
      planifier("EXPEDITIONS", function(r) { return expSet[String(r[0])]; });
      planifier("EVENEMENTS", function(r) { return expSet[String(r[COL_EVT.EXP_ID - 1])]; });
      planifier("MEDIAS", function(r) { return expSet[String(r[COL_MED.EXP_ID - 1])]; });
      planifier("SUIVI_LIVRAISON_INTERNE", function(r) { return expSet[String(r[COL_SUIVI_FLOTTE.EXP_ID - 1])]; });
      planifier("NON_CONFORMITES", function(r) { return expSet[String(r[COL_NC.EXP_ID - 1])]; });
      planifier("PHOTOS_CHARGEMENT", function(r) {
        const ok = expSet[String(r[COL_PHC.EXP_ID - 1])];
        if (ok) { foldersDrive.push(String(r[COL_PHC.FOLDER_ID - 1] || "")); filesDrive.push(String(r[COL_PHC.FILE_ID - 1] || "")); }
        return ok;
      });
      // Commandes : celles demandées + celles qui n'ont plus aucune expédition restante
      const cmdSet2 = idSet(cmdIdsTouches);
      const reste = {};
      sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).forEach(function(e) { if (!expSet[e.ID]) reste[e.CMD_ID] = true; });
      planifier("COMMANDES", function(r) {
        const id = String(r[0]);
        return cmdSet2[id] && (table === "COMMANDES" || !reste[id]);
      });
    } else if (table === "UTILISATEURS") {
      const sel = idSet(ids);
      const users = sheetToObjects(getSheet("UTILISATEURS"), COL_USR);
      const moi = users.find(function(u) { return u.EMAIL && u.EMAIL.toLowerCase() === admin.EMAIL.toLowerCase(); });
      if (moi && sel[moi.ID]) throw new Error("Vous ne pouvez pas supprimer votre propre compte.");
      const adminsRestants = users.filter(function(u) { return u.ROLE === "admin" && u.ACTIF && !sel[u.ID]; });
      if (!adminsRestants.length) throw new Error("Il doit rester au moins un administrateur actif.");
      planifier("UTILISATEURS", function(r) { return sel[String(r[0])]; });
    } else {
      const sel = idSet(ids);
      planifier(table, function(r) {
        const ok = sel[String(r[0])];
        if (ok && table === "PHOTOS_CHARGEMENT") filesDrive.push(String(r[COL_PHC.FILE_ID - 1] || ""));
        return ok;
      });
    }

    const total = aSauver.length;
    if (!total) throw new Error("Aucune ligne correspondante (déjà supprimées ?).");

    // 1) Sauvegarde dans la corbeille AVANT toute suppression
    adminSauverCorbeille_(lot, admin, ts, aSauver);
    // 2) Suppression des lignes
    Object.keys(plan).forEach(function(name) { adminSupprimerNumLignes_(plan[name].sh, plan[name].num); });
    // 3) Drive : dossiers / fichiers mis à la corbeille Drive (récupérables 30 jours depuis Drive)
    let driveOk = 0, driveKo = 0;
    const dossiers = {};
    foldersDrive.forEach(function(f) { if (f) dossiers[f] = true; });
    Object.keys(dossiers).forEach(function(f) { try { DriveApp.getFolderById(f).setTrashed(true); driveOk++; } catch (e) { driveKo++; } });
    if (!Object.keys(dossiers).length) {
      filesDrive.forEach(function(f) { if (f) { try { DriveApp.getFileById(f).setTrashed(true); driveOk++; } catch (e) { driveKo++; } } });
    }

    _photosIndexCache = null;
    return { ok: true, lot: lot, supprimees: total, parOnglet: rapport, drive: { misEnCorbeille: driveOk, echecs: driveKo } };
  } finally {
    lock.releaseLock();
  }
}

// ─── NETTOYAGE DES ANCIENNES LIVRAISONS INTERNES ─────────────────────────────
//
// Règle : une livraison interne dont la date prévue est antérieure à HIER et qui n'a jamais été soldée
// (état « en attente » : ni livrée, ni partielle, ni non livrée, ni récupérée) est une demande qui traîne.
// On les garde jusqu'à hier, au-delà elles partent dans la CORBEILLE (restaurable depuis « Données »).
// Les livraisons en attente de programmation (transfert, procurage, feu vert) n'ont pas de date : elles ne sont pas touchées.

function jourDakarDecale_(jours) {
  return Utilities.formatDate(new Date(Date.now() + jours * 86400000), "Africa/Dakar", "yyyy-MM-dd");
}

/** Livraisons internes qui traînent : date prévue avant hier, jamais soldées. */
function livraisonsInternesAnciennes_() {
  const hier = jourDakarDecale_(-1);
  const suivis = {};
  sheetToObjects(getSheet("SUIVI_LIVRAISON_INTERNE"), COL_SUIVI_FLOTTE).forEach(function(x) { suivis[x.EXP_ID] = x; });
  const cmds = {};
  sheetToObjects(getSheet("COMMANDES"), COL_CMD).forEach(function(c) { cmds[c.ID] = c; });
  const liste = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) {
    if (e.MODE_LIVRAISON !== "interne" || e.ARCHIVED_AT) return false;
    if (attenteMotifDe_(e)) return false;
    const etat = (suivis[e.ID] && suivis[e.ID].ETAT) || "en_attente";
    if (etat !== "en_attente") return false;
    const date = toIsoDate_(e.DATE_LIVRAISON_PREVUE) || (e.T0 ? String(e.T0).slice(0, 10) : "");
    return !!date && date < hier;
  }).map(function(e) {
    const c = cmds[e.CMD_ID] || {};
    return { id: e.ID, numCmd: c.NUM_CMD_NAV || "", client: c.NOM_CLIENT || "", zone: e.ZONE || "",
             datePrevue: toIsoDate_(e.DATE_LIVRAISON_PREVUE) || (e.T0 ? String(e.T0).slice(0, 10) : "") };
  });
  return { hier: hier, liste: liste };
}

function purgeInternesAutoActive_() {
  const v = propsF_().getProperty("PURGE_INTERNES_AUTO");
  return v !== "0";   // activée par défaut
}

/** Diagnostic des tags Chat : pour chaque utilisateur actif concerné, l'identifiant Chat est-il trouvé (et par quelle voie) ? */
function diagnosticTagsChat(params) {
  assertAdmin(params.acteurEmail);
  const props = propsF_();
  const users = sheetToObjects(getSheet("UTILISATEURS"), COL_USR).filter(function(u) {
    return u.EMAIL && u.ACTIF !== false && String(u.ACTIF).toUpperCase() !== "FALSE" && ["chef_flotte", "responsable", "chef_poste", "coordinateur", "admin"].indexOf(u.ROLE) !== -1;
  });
  let erreurAdmin = "";
  const lignes = users.map(function(u) {
    const email = String(u.EMAIL).trim().toLowerCase();
    let voie = "";
    if (u.CHAT_USER_ID) voie = "feuille";
    else if (props.getProperty("chat_uid_" + email)) voie = "cache";
    else {
      const uid = getUserId(email);
      voie = uid ? "annuaire" : "introuvable";
    }
    return { email: email, role: u.ROLE, trouve: voie !== "introuvable", voie: voie };
  });
  try { AdminDirectory.Users.get(String(params.acteurEmail).toLowerCase()); } catch (e) { erreurAdmin = String(e.message || e).slice(0, 200); }
  return { ok: true, ecarts: JSON.parse(props.getProperty("CHAT_ID_ECARTS") || "{}"), total: lignes.length, introuvables: lignes.filter(function(x) { return !x.trouve; }).length, erreurAnnuaire: erreurAdmin, lignes: lignes };
}

/** Combien de livraisons internes seraient nettoyées, et si le nettoyage automatique est actif. */
function nettoyageInternesEtat(params) {
  assertAdmin(params.acteurEmail);
  const r = livraisonsInternesAnciennes_();
  return { ok: true, hier: r.hier, total: r.liste.length, exemples: r.liste.slice(0, 15), auto: purgeInternesAutoActive_() };
}

/** Met à la corbeille les livraisons internes qui traînent (confirmation « NETTOYER » exigée). */
function nettoyerLivraisonsInternes(params) {
  const admin = assertAdmin(params.acteurEmail);
  if (String(params.confirmation || "") !== "NETTOYER") throw new Error('Confirmation manquante : tapez "NETTOYER".');
  const r = livraisonsInternesAnciennes_();
  if (!r.liste.length) return { ok: true, supprimees: 0, hier: r.hier };
  const res = adminSupprimerLignesCoeur_(admin, "EXPEDITIONS", r.liste.map(function(x) { return x.id; }));
  return { ok: true, supprimees: r.liste.length, hier: r.hier, lot: res.lot };
}

/** Active ou coupe le nettoyage automatique quotidien. */
function setPurgeInternesAuto(params) {
  assertAdmin(params.acteurEmail);
  const actif = params.actif === true || String(params.actif) === "true";
  propsF_().setProperty("PURGE_INTERNES_AUTO", actif ? "1" : "0");
  return { ok: true, auto: actif };
}

/** Passage quotidien (nuit) : même règle, sans intervention. La corbeille permet de tout restaurer. */
function purgeInternesQuotidienne_() {
  if (!purgeInternesAutoActive_()) return { ok: true, auto: false };
  const r = livraisonsInternesAnciennes_();
  if (!r.liste.length) return { ok: true, supprimees: 0 };
  const admins = sheetToObjects(getSheet("UTILISATEURS"), COL_USR).filter(function(u) { return u.ROLE === "admin" && u.ACTIF; });
  const acteur = { EMAIL: "nettoyage-automatique", NOM: "Nettoyage automatique", ROLE: "admin" };
  if (!admins.length) return { ok: true, supprimees: 0 };
  adminSupprimerLignesCoeur_(acteur, "EXPEDITIONS", r.liste.map(function(x) { return x.id; }));
  return { ok: true, supprimees: r.liste.length };
}

/** Corbeille regroupée par suppression (lot). */
function adminListerCorbeille(params) {
  assertAdmin(params.acteurEmail);
  const sh = getSheet("CORBEILLE");
  const lots = {};
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(function(r) {
      const lot = String(r[1]);
      if (!lots[lot]) lots[lot] = { lot: lot, supprimeLe: r[2] instanceof Date ? r[2].toISOString() : String(r[2]), supprimePar: r[3], parOnglet: {}, total: 0, exemples: [] };
      lots[lot].parOnglet[r[4]] = (lots[lot].parOnglet[r[4]] || 0) + 1;
      lots[lot].total++;
      if (lots[lot].exemples.length < 3 && (r[4] === "EXPEDITIONS" || r[4] === "COMMANDES" || lots[lot].exemples.length < 1)) lots[lot].exemples.push(r[4] + " " + r[5]);
    });
  }
  const liste = Object.keys(lots).map(function(k) { return lots[k]; });
  liste.sort(function(a, b) { return a.supprimeLe < b.supprimeLe ? 1 : -1; });
  return { ok: true, lots: liste };
}

/** Remet dans leur onglet toutes les lignes d'un lot de suppression. */
function adminRestaurer(params) {
  const admin = assertAdmin(params.acteurEmail);
  const lot = String(params.lot || "");
  if (!lot) throw new Error("lot requis");
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const cor = getSheet("CORBEILLE");
    const data = cor.getLastRow() > 1 ? cor.getRange(2, 1, cor.getLastRow() - 1, 7).getValues() : [];
    const num = [], parOnglet = {};
    data.forEach(function(r, i) {
      if (String(r[1]) !== lot) return;
      const table = String(r[4]);
      if (ADMIN_TABLES.indexOf(table) === -1) return;
      const values = JSON.parse(r[6]);
      const sh = getSheet(table);
      // Évite les doublons si la ligne a été recréée entre-temps
      if (findRow(sh, 1, r[5]) > 0) { num.push(i + 2); return; }
      sh.appendRow(values);
      parOnglet[table] = (parOnglet[table] || 0) + 1;
      num.push(i + 2);
    });
    if (!num.length) throw new Error("Lot introuvable dans la corbeille");
    adminSupprimerNumLignes_(cor, num);
    _photosIndexCache = null;
    return { ok: true, restaurees: Object.keys(parOnglet).reduce(function(a, k) { return a + parOnglet[k]; }, 0), parOnglet: parOnglet,
             note: parOnglet.PHOTOS_CHARGEMENT ? "Les dossiers Drive supprimés se récupèrent depuis la corbeille de Drive (30 jours)." : "" };
  } finally {
    lock.releaseLock();
  }
}

/** Supprime définitivement des lots de la corbeille (ou toute la corbeille avec all=true). */
function adminViderCorbeille(params) {
  assertAdmin(params.acteurEmail);
  if (String(params.confirmation || "") !== "SUPPRIMER") throw new Error('Confirmation manquante : tapez "SUPPRIMER".');
  const lots = Array.isArray(params.lots) ? params.lots.map(String) : [];
  const tout = params.all === true || String(params.all) === "true";
  if (!tout && !lots.length) throw new Error("lots ou all requis");
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const cor = getSheet("CORBEILLE");
    if (cor.getLastRow() < 2) return { ok: true, supprimees: 0 };
    const ids = cor.getRange(2, 2, cor.getLastRow() - 1, 1).getValues();
    const set = {}; lots.forEach(function(l) { set[l] = true; });
    const num = [];
    ids.forEach(function(r, i) { if (tout || set[String(r[0])]) num.push(i + 2); });
    adminSupprimerNumLignes_(cor, num);
    return { ok: true, supprimees: num.length };
  } finally {
    lock.releaseLock();
  }
}

// ─── PHOTOS DE CHARGEMENT → GOOGLE DRIVE ──────────────────────────────────────
//
// Pourquoi : protéger les livreurs contre les contestations clients ("je n'ai pas reçu
// toute ma marchandise"). Chaque photo est classée dans Drive sous le N° d'expédition :
//   <racine> / aaaa-mm / <N° commande NAV> - <client> - <N° expédition> / <fichiers .jpg>
// La feuille PHOTOS_CHARGEMENT ne garde que les liens (pas les images).
// ⚠ Le script doit être autorisé pour Drive : exécuter une fois testDrive() dans l'éditeur.

var _photosIndexCache = null;

/** Index { expId: { n, folderUrl } } des photos Drive (n = photos "chargement" non retirées). */
function getPhotosIndex_() {
  if (_photosIndexCache) return _photosIndexCache;
  const idx = {};
  const sh = getSheet("PHOTOS_CHARGEMENT");
  if (sh && sh.getLastRow() > 1) {
    sheetToObjects(sh, COL_PHC).forEach(function(r) {
      if (!r.EXP_ID || r.SUPPRIME) return;
      if (!idx[r.EXP_ID]) idx[r.EXP_ID] = { n: 0, folderUrl: "" };
      if (r.TYPE === "chargement") idx[r.EXP_ID].n++;
      if (r.FOLDER_URL && !idx[r.EXP_ID].folderUrl) idx[r.EXP_ID].folderUrl = r.FOLDER_URL;
    });
  }
  _photosIndexCache = idx;
  return idx;
}

function countPhotosChargement_(expId) {
  _photosIndexCache = null; // toujours frais pour les contrôles bloquants
  return (getPhotosIndex_()[expId] || {}).n || 0;
}

function safeDriveName_(s, max) {
  return String(s || "").replace(/[\\\/:*?"<>|#%\[\]]+/g, "-").replace(/\s+/g, " ").trim().substring(0, max || 60);
}

function getPhotosRootFolder_() {
  const props = propsF_();
  const id = CONFIG.DRIVE_ROOT_FOLDER_ID || props.getProperty("DRIVE_ROOT_ID");
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* dossier supprimé → on recrée */ }
  }
  const it = DriveApp.getFoldersByName(CONFIG.DRIVE_ROOT_NAME);
  const f = it.hasNext() ? it.next() : DriveApp.createFolder(CONFIG.DRIVE_ROOT_NAME);
  props.setProperty("DRIVE_ROOT_ID", f.getId());
  return f;
}

function getOrCreateSubFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

/** Dossier Drive de l'expédition (créé au premier besoin, réutilisé ensuite). */
function getExpPhotosFolder_(exp) {
  // 1) déjà connu dans la feuille ?
  const sh = getSheet("PHOTOS_CHARGEMENT");
  if (sh.getLastRow() > 1) {
    const known = sheetToObjects(sh, COL_PHC).find(function(r) { return r.EXP_ID === exp.ID && r.FOLDER_ID; });
    if (known) {
      try { return DriveApp.getFolderById(known.FOLDER_ID); } catch (e) { /* supprimé → recréer */ }
    }
  }
  // 2) sinon création sous verrou (évite deux dossiers si 2 photos arrivent en même temps)
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const root = getPhotosRootFolder_();
    const cmd = (getCmdsCache()[exp.CMD_ID]) || {};
    const month = Utilities.formatDate(new Date(), "Africa/Dakar", "yyyy-MM");
    const monthFolder = getOrCreateSubFolder_(root, month);
    const ref = safeDriveName_(exp.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "SANS-CMD", 50);
    const client = safeDriveName_(cmd.NOM_CLIENT || "client", 40);
    const numExp = safeDriveName_(exp.NUM_EXPEDITION || String(exp.ID).substring(0, 8), 20);
    const name = ref + " - " + client + " - " + numExp;
    const folder = getOrCreateSubFolder_(monthFolder, name);
    folder.setDescription("Expédition " + exp.ID + " — commande(s) " + (exp.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "") +
      " — client " + (cmd.NOM_CLIENT || ""));
    return folder;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Enregistre une photo (data URL JPEG) dans Drive + une ligne de traçabilité.
 * type : "chargement" (livreur, avant le garde) | "sortie_garde" (garde, à la sortie).
 */
function savePhotoToDrive_(exp, dataUrl, type, acteurEmail, acteurNom) {
  const comma = String(dataUrl).indexOf(",");
  if (comma < 0 || String(dataUrl).indexOf("data:image/") !== 0) throw new Error("Image invalide");
  const mime = String(dataUrl).substring(5, String(dataUrl).indexOf(";")) || "image/jpeg";
  const bytes = Utilities.base64Decode(String(dataUrl).substring(comma + 1));
  if (bytes.length < 1000) throw new Error("Image vide ou corrompue");

  const folder = getExpPhotosFolder_(exp);
  const cmd = (getCmdsCache()[exp.CMD_ID]) || {};
  const ref = safeDriveName_((exp.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "CMD").split(/[\/,]/)[0], 30);

  const sh = getSheet("PHOTOS_CHARGEMENT");
  const deja = sh.getLastRow() > 1
    ? sheetToObjects(sh, COL_PHC).filter(function(r) { return r.EXP_ID === exp.ID && r.TYPE === type; }).length
    : 0;
  const ts = now();
  const hms = Utilities.formatDate(new Date(), "Africa/Dakar", "HHmmss");
  const ext = mime.indexOf("png") >= 0 ? "png" : "jpg";
  const nom = ref + "_" + type + "_" + ("0" + (deja + 1)).slice(-2) + "_" + hms + "." + ext;

  const file = folder.createFile(Utilities.newBlob(bytes, mime, nom));
  file.setDescription("Expédition " + exp.ID + " — " + type + " — " + (acteurNom || acteurEmail || "") + " — " + ts);

  const id = genId();
  sh.appendRow([id, exp.ID, type, file.getId(), file.getUrl(), folder.getId(), folder.getUrl(),
                nom, acteurEmail || "", acteurNom || "", ts, ""]);
  _photosIndexCache = null;
  return { id: id, fileUrl: file.getUrl(), folderUrl: folder.getUrl(), nom: nom };
}

/**
 * Ajoute UNE photo de chargement (appelée photo par photo depuis le téléphone :
 * une photo envoyée est une photo sauvegardée, même si le réseau coupe ensuite).
 */
function addPhotoChargement(params) {
  const { expId, dataUrl, acteurEmail, acteurNom } = params;
  if (!expId || !dataUrl || !acteurEmail) throw new Error("expId, dataUrl et acteurEmail requis");

  const exp = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(e) { return e.ID === expId; });
  if (!exp) throw new Error("Expédition non trouvée");
  if (exp.STATUT !== "en_chargement" && exp.STATUT !== "pret_sortie") {
    throw new Error("Les photos de chargement se prennent pendant le chargement (avant la sortie du site).");
  }
  if (countPhotosChargement_(expId) >= CONFIG.PHOTOS_CHARGEMENT_MAX) {
    throw new Error("Maximum " + CONFIG.PHOTOS_CHARGEMENT_MAX + " photos atteint.");
  }

  const r = savePhotoToDrive_(exp, dataUrl, "chargement", acteurEmail, acteurNom);
  return { ok: true, id: r.id, fileUrl: r.fileUrl, folderUrl: r.folderUrl, count: countPhotosChargement_(expId) };
}

/** Liste des photos Drive d'une expédition (liens, pas d'images). */
function getPhotosChargement(params) {
  const expId = params && params.expId;
  if (!expId) throw new Error("expId requis");
  const sh = getSheet("PHOTOS_CHARGEMENT");
  const rows = sh.getLastRow() > 1 ? sheetToObjects(sh, COL_PHC).filter(function(r) { return r.EXP_ID === expId && !r.SUPPRIME; }) : [];
  return {
    expId: expId,
    folderUrl: rows.length ? rows[0].FOLDER_URL : null,
    min: CONFIG.PHOTOS_CHARGEMENT_MIN,
    max: CONFIG.PHOTOS_CHARGEMENT_MAX,
    photos: rows.map(function(r) {
      return { id: r.ID, type: r.TYPE, fileUrl: r.FILE_URL, nom: r.NOM, acteurNom: r.ACTEUR_NOM, timestamp: r.TIMESTAMP };
    }),
  };
}

/** Retire une photo de chargement (floue, mauvais angle) — uniquement avant la sortie. Mise à la corbeille Drive, tracée. */
function deletePhotoChargement(params) {
  const { photoId, acteurEmail, acteurNom } = params;
  if (!photoId || !acteurEmail) throw new Error("photoId et acteurEmail requis");
  const sh = getSheet("PHOTOS_CHARGEMENT");
  const row = findRow(sh, COL_PHC.ID, photoId);
  if (row < 0) throw new Error("Photo introuvable");
  const r = sheetToObjects(sh, COL_PHC).find(function(x) { return x.ID === photoId; });
  if (!r || r.SUPPRIME) throw new Error("Photo introuvable");
  if (r.TYPE !== "chargement") throw new Error("Seules les photos de chargement peuvent être retirées");
  const exp = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(e) { return e.ID === r.EXP_ID; });
  if (!exp || (exp.STATUT !== "en_chargement" && exp.STATUT !== "pret_sortie")) {
    throw new Error("La sortie est validée : les photos ne peuvent plus être retirées.");
  }
  try { DriveApp.getFileById(r.FILE_ID).setTrashed(true); } catch (e) { /* déjà supprimée */ }
  const ts = now();
  sh.getRange(row, COL_PHC.SUPPRIME).setValue(ts);
  addEvenement(r.EXP_ID, "PHOTO_RETIREE", acteurEmail, acteurNom, ts, "Photo retirée : " + r.NOM);
  _photosIndexCache = null;
  return { ok: true, count: countPhotosChargement_(r.EXP_ID) };
}

/** Le livreur a fini ses photos : jalon tracé dans EVENEMENTS (visible dans l'historique de l'expédition). */
function terminerPhotosChargement(params) {
  const { expId, acteurEmail, acteurNom } = params;
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");
  const n = countPhotosChargement_(expId);
  if (CONFIG.PHOTOS_CHARGEMENT_OBLIGATOIRES && n < CONFIG.PHOTOS_CHARGEMENT_MIN) {
    throw new Error("Il faut au moins " + CONFIG.PHOTOS_CHARGEMENT_MIN + " photos (" + n + " prise(s)).");
  }
  const folderUrl = (getPhotosIndex_()[expId] || {}).folderUrl || "";
  addEvenement(expId, "PHOTOS_CHARGEMENT", acteurEmail, acteurNom, now(), n + " photo(s) du chargement — " + folderUrl);
  return { ok: true, count: n, folderUrl: folderUrl };
}

/**
 * À EXÉCUTER UNE FOIS depuis l'éditeur Apps Script (menu Exécuter → testDrive)
 * pour autoriser l'accès à Google Drive et créer le dossier racine.
 */
function testDrive() {
  const f = getPhotosRootFolder_();
  Logger.log("Dossier racine Drive : " + f.getUrl());
  // Test complet d'écriture (créer un dossier + un fichier, puis les mettre à la corbeille) :
  // c'est ce qui fait réellement les photos, et ce qui demande l'autorisation Drive COMPLÈTE.
  const t = f.createFolder("_test_autorisation");
  const fi = t.createFile("test.txt", "ok");
  Logger.log("Écriture Drive OK : dossier + fichier créés");
  fi.setTrashed(true);
  t.setTrashed(true);
  // Diagnostic : liste des autorisations réellement accordées au script
  try {
    const r = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?access_token=" + ScriptApp.getOAuthToken());
    Logger.log("Autorisations accordées : " + (JSON.parse(r.getContentText()).scope || ""));
  } catch (e) {
    Logger.log("Diagnostic des autorisations indisponible : " + e.message);
  }
  return f.getUrl();
}

/**
 * Arrivée au guichet — le client/chauffeur se présente chez le responsable
 */
function jalonArriveeGuichet(params) {
  const { expId, acteurEmail, acteurNom } = params;
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition non trouvée");
  if (!exp.T_ENTREE_SITE) throw new Error("Entrée site requise avant arrivée guichet");

  const ts = now();
  updateExpCol(expId, COL_EXP.T_ARRIVEE_GUICHET, ts);
  updateExpCol(expId, COL_EXP.RESPONSABLE_EMAIL, acteurEmail);
  updateExpCol(expId, COL_EXP.STATUT, "au_guichet");
  addEvenement(expId, "ARRIVEE_GUICHET", acteurEmail, acteurNom, ts, "Client arrivé au guichet");
  return { ok: true, tArriveeGuichet: ts };
}

/**
 * T1 — Début préparation (Responsable)
 */
function jalonT1(params) {
  const { expId, acteurEmail, acteurNom } = params;
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition non trouvée");
  if (!exp.T_ARRIVEE_GUICHET) throw new Error("Arrivée guichet requise avant début préparation");
  if (exp.T1) throw new Error("Préparation déjà lancée");

  const ts = now();
  updateExpCol(expId, COL_EXP.T1, ts);
  updateExpCol(expId, COL_EXP.RESPONSABLE_EMAIL, acteurEmail);
  updateExpCol(expId, COL_EXP.NOM_ACTEUR_RESPONSABLE, acteurNom || acteurEmail);
  updateExpCol(expId, COL_EXP.STATUT, "en_preparation");
  addEvenement(expId, "T1", acteurEmail, acteurNom, ts, "Début préparation");
  return { ok: true, t1: ts };
}

/**
 * T2 — Fin préparation (Responsable)
 */
function jalonT2(params) {
  const { expId, acteurEmail, acteurNom, numeroBL } = params;
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");
  if (!numeroBL) throw new Error("N° BL (EV-MC...) obligatoire");

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition non trouvée");
  if (!exp.T1) throw new Error("Début préparation (T1) requis avant T2");

  const ts = now();
  updateExpCol(expId, COL_EXP.T2, ts);
  updateExpCol(expId, COL_EXP.NUMERO_BL, numeroBL);
  updateExpCol(expId, COL_EXP.STATUT, "preparation_terminee");
  addEvenement(expId, "T2", acteurEmail, acteurNom, ts, "Fin préparation · BL: " + numeroBL);

  // Notifier le responsable que la préparation est terminée, prête pour chargement
  notifyT2(exp, acteurNom, ts, numeroBL);
  return { ok: true, t2: ts };
}

/**
 * Chargement fini — Responsable valide avec photo + code PIN
 * C'est l'étape anti-triche : vérifie le codeRetrait saisi vs stocké
 */
function jalonChargementFini(params) {
  const { expId, acteurEmail, acteurNom, codeRetraitSaisi, photoChargementUrl } = params;
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");
  if (!codeRetraitSaisi) throw new Error("Code PIN de retrait obligatoire");
  if (!photoChargementUrl) throw new Error("Photo du camion chargé obligatoire");

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition non trouvée");
  if (!exp.T2) throw new Error("Fin préparation (T2) requise avant validation chargement");

  // Vérification du code PIN
  if (String(exp.CODE_RETRAIT).trim() !== String(codeRetraitSaisi).trim()) {
    throw new Error("Code PIN incorrect — validation refusée");
  }

  const ts = now();
  updateExpCol(expId, COL_EXP.T_CHARGEMENT_FINI, ts);
  updateExpCol(expId, COL_EXP.PHOTO_CHARGEMENT, photoChargementUrl);
  updateExpCol(expId, COL_EXP.STATUT, "pret_sortie");
  addEvenement(expId, "CHARGEMENT_FINI", acteurEmail, acteurNom, ts, "Chargement validé avec code PIN");

  // Notifier le chef de poste que le camion est prêt à sortir
  notifyChargementFini(exp, acteurNom, ts);
  return { ok: true, tChargementFini: ts };
}

/**
 * Saisie du code de livraison (v3) — Responsable magasin saisit le PIN remis par le client.
 * C'est la seule action côté magasin dans le flux v3 (remplace ARRIVEE_GUICHET + T1 + T2 + CHARGEMENT_FINI).
 * Une fois le code validé, le chargement peut commencer (statut "en_chargement").
 * Pas de photo, pas de N° BL ici — le BL est récupéré ultérieurement via NAV.
 *
 * Chargement PARTIEL (reliquat) : si params.commandesChargees est fourni et ne
 * couvre qu'une PARTIE des N° commande NAV de cette expédition (ex: le camion
 * ne peut pas tout emporter), on :
 *   1. Réduit cette expédition à SEULEMENT les commandes effectivement chargées
 *      (elle continue son flux normalement : chargement → sortie).
 *   2. Crée automatiquement une NOUVELLE expédition "reliquat" pour les
 *      commandes restantes — même commande/magasin, statut "en_attente",
 *      NOUVEAU code de retrait, chronomètre repartant de zéro (nouvelle
 *      instruction) — sans que le commercial ait à recréer une demande.
 * Si commandesChargees est absent ou couvre tout, comportement inchangé.
 */
function jalonSaisieCode(params) {
  const { expId, acteurEmail, acteurNom, codeRetraitSaisi, commandesChargees } = params;
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition non trouvée");
  if (!exp.T_ENTREE_SITE) throw new Error("Le client n'est pas encore entré sur le site");
  if (exp.T_CHARGEMENT_FINI) throw new Error("Arrivée déjà validée — chargement en cours ou terminé");

  // Preuve d'arrivée du client au magasin : "plaque" (photo) | "pieton" | "code" (transition)
  const preuve = String(params.preuve || (codeRetraitSaisi ? "code" : "")).trim();
  if (["plaque", "pieton", "code"].indexOf(preuve) === -1) {
    throw new Error("Preuve d'arrivée manquante : photographie la plaque du véhicule, ou indique « client à pied ».");
  }
  let plaqueConforme = true;
  let detailPreuve = "";

  if (preuve === "code") {
    if (!CONFIG.CODE_RETRAIT_ACTIF) throw new Error("Le code de livraison n'est plus utilisé — photographie la plaque du véhicule.");
    if (!codeRetraitSaisi) throw new Error("Code PIN de livraison obligatoire");
    if (String(exp.CODE_RETRAIT).trim() !== String(codeRetraitSaisi).trim()) {
      addEvenement(expId, "CODE_FAIL", acteurEmail, acteurNom, now(), "Tentative code PIN incorrect");
      throw new Error("Code PIN incorrect — le chargement n'est pas autorisé");
    }
    detailPreuve = "Code livraison validé — chargement enclenché";
  } else if (preuve === "plaque") {
    if (!exp.PLAQUE) throw new Error("Aucune plaque enregistrée à l'entrée : utilise « Client à pied » si le client est venu sans véhicule.");
    if (!params.photoPlaqueMagasin) throw new Error("La photo de la plaque est obligatoire");
    plaqueConforme = !(params.plaqueConforme === false || String(params.plaqueConforme) === "false");
    const comm = String(params.commentaire || "").trim();
    if (!plaqueConforme && !comm) throw new Error("Précise ce qui diffère (plaque différente de celle du poste de garde)");
    // La photo est la preuve : Drive en priorité, sinon repli dans la feuille MEDIAS (ne bloque pas le chargement)
    try {
      savePhotoToDrive_(exp, params.photoPlaqueMagasin, "arrivee_magasin", acteurEmail, acteurNom);
    } catch (errDrive) {
      addMediaInternal(expId, "plaque_magasin", params.photoPlaqueMagasin, acteurEmail, now());
      addEvenement(expId, "ERREUR_DRIVE", acteurEmail, acteurNom, now(), "Photo plaque au magasin stockée dans MEDIAS (Drive indisponible : " + errDrive.message + ")");
    }
    detailPreuve = plaqueConforme
      ? "Véhicule au magasin — plaque photographiée et conforme (" + exp.PLAQUE + ") — chargement enclenché"
      : "Véhicule au magasin — PLAQUE DIFFÉRENTE de celle du poste de garde (" + exp.PLAQUE + ") : " + comm;
  } else { // pieton
    if (exp.PLAQUE) throw new Error("Un véhicule a été enregistré à l'entrée : la photo de la plaque est requise.");
    detailPreuve = "Client à pied — chargement enclenché";
  }

  const ts = now();
  const delaiEntree = dureeMin(exp.T_ENTREE_SITE, ts);
  const validationRapide = preuve !== "pieton" && delaiEntree !== null && delaiEntree < CONFIG.DELAI_MIN_TRAJET_MIN;

  // ── Gestion du chargement partiel (reliquat) ──────────────────────────────
  let reliquat = null;
  const cmds = getCmdsCache();
  const cmd = cmds[exp.CMD_ID] || {};
  reliquat = scinderChargement_(exp, cmd, commandesChargees, ts, acteurEmail, acteurNom, "magasin");

  // Dans le flux v3, T_CHARGEMENT_FINI marque le moment où le chargement est ENCLENCHÉ (pas terminé).
  // On le garde sur cette colonne pour ne pas casser le schéma de données et pour permettre
  // le calcul du temps total T0 → SORTIE.
  updateExpCol(expId, COL_EXP.T_CHARGEMENT_FINI, ts);
  updateExpCol(expId, COL_EXP.RESPONSABLE_EMAIL, acteurEmail);
  updateExpCol(expId, COL_EXP.NOM_ACTEUR_RESPONSABLE, acteurNom || acteurEmail);
  updateExpCol(expId, COL_EXP.STATUT, "en_chargement");
  // Le jalon garde la clé SAISIE_CODE (compatibilité de l'historique) : il signifie désormais "client au magasin".
  addEvenement(expId, "SAISIE_CODE", acteurEmail, acteurNom, ts, detailPreuve);
  if (validationRapide) {
    addEvenement(expId, "ALERTE_VALIDATION_RAPIDE", acteurEmail, acteurNom, ts,
      "Arrivée au magasin validée " + delaiEntree + " min seulement après l'entrée au poste de garde (seuil " + CONFIG.DELAI_MIN_TRAJET_MIN + " min)");
  }
  if (!plaqueConforme) {
    addEvenement(expId, "PLAQUE_DIFFERENTE", acteurEmail, acteurNom, ts, "Plaque au magasin différente de celle du poste de garde (" + exp.PLAQUE + ")");
    ncOuvrir_("PLAQUE", exp, "Plaque différente de celle du poste de garde (" + exp.PLAQUE + ") : " + String(params.commentaire || "").trim(), { parEmail: acteurEmail, responsableEmail: acteurEmail });
  }
  if (validationRapide) {
    ncOuvrir_("VALIDATION_RAPIDE", exp, "Arrivée au magasin validée " + delaiEntree + " min seulement après l'entrée au poste de garde (seuil " + CONFIG.DELAI_MIN_TRAJET_MIN + " min)", { parEmail: acteurEmail, responsableEmail: acteurEmail });
  }

  notifySaisieCode(exp, acteurNom, ts, preuve, plaqueConforme, validationRapide ? delaiEntree : null);
  if (reliquat) notifyReliquatCree(exp, cmd, reliquat, acteurNom, ts);

  return { ok: true, tSaisieCode: ts, reliquat: reliquat, preuve: preuve, plaqueConforme: plaqueConforme };
}

/**
 * Choix des commandes à une étape de validation (magasin, poste de garde).
 * commandesChargees absent → rien à faire (anciens écrans). Sinon : doit contenir au moins un N° de CETTE expédition ;
 * les autres sont retirées et passent dans un reliquat (nouvelle expédition en attente, même magasin).
 * Retourne le reliquat créé ou null. Met à jour exp.NUM_CMD_NAV_LOCAL en mémoire.
 */
function scinderChargement_(exp, cmd, commandesChargees, ts, acteurEmail, acteurNom, etape) {
  if (!Array.isArray(commandesChargees)) return null;
  const liste = splitNumCmdNav(exp.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "");
  if (liste.length < 2) return null;
  const choisies = {}; commandesChargees.forEach(function(x) { choisies[cmdCle_(x)] = true; });
  const inconnues = commandesChargees.filter(function(x) { return !liste.some(function(n) { return cmdCle_(n) === cmdCle_(x); }); });
  if (inconnues.length) throw new Error("Commande inconnue pour cette livraison : " + inconnues.join(", "));
  const gardees = liste.filter(function(n) { return choisies[cmdCle_(n)]; });
  if (!gardees.length) throw new Error("Sélectionne au moins une commande chargée sur ce véhicule.");
  const restantes = liste.filter(function(n) { return !choisies[cmdCle_(n)]; });
  if (!restantes.length) return null;
  updateExpCol(exp.ID, COL_EXP.NUM_CMD_NAV_LOCAL, gardees.join(" / "));
  exp.NUM_CMD_NAV_LOCAL = gardees.join(" / ");
  const reliquat = createReliquatExpedition(exp, cmd, restantes, ts);
  addEvenement(exp.ID, "CHARGEMENT_PARTIEL", acteurEmail, acteurNom, ts,
    "Chargement partiel (" + (etape || "validation") + ") : " + gardees.length + "/" + liste.length + " commandes emportées (" + gardees.join(", ") + "). " +
    "Reliquat créé (" + restantes.length + " commande(s)) : " + reliquat.numCmdNav + ".");
  return reliquat;
}

/**
 * Découpe la chaîne "CV-MC123 / CV-MC456 / ..." en tableau de N° propres
 * (trim, entrées vides ignorées). Tolère "/" ou "," comme séparateur.
 */
function splitNumCmdNav(str) {
  return String(str || "")
    .split(/[\/,]/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Crée l'expédition "reliquat" pour les commandes non chargées lors d'un
 * chargement partiel. Nouveau code de retrait, chronomètre à zéro (T0 = maintenant),
 * même commande/magasin, liée à l'expédition d'origine via EXP_PARENT_ID.
 */
function createReliquatExpedition(expOrigine, cmd, commandesRestantes, ts) {
  const shExp = getSheet("EXPEDITIONS");
  const expId = genId();
  const codeRetrait = genCodeRetrait();
  const numCmdNavReliquat = commandesRestantes.join(" / ");

  shExp.appendRow([
    expId, expOrigine.CMD_ID, expId, expOrigine.ZONE,
    ts, "", "",
    "", "", "", "",
    "en_attente", "", "",
    "", "", "", "",
    "", "", ts,
    "", "", "",
    "", codeRetrait,
    expOrigine.NOM_ACTEUR_COMMERCIAL || cmd.COMMERCIAL_EMAIL || "", "", "",
    expOrigine.MODE_LIVRAISON || "externe", expOrigine.DATE_LIVRAISON_PREVUE || "", "", false,
    "",                  // ARCHIVED_AT
    numCmdNavReliquat,   // NUM_CMD_NAV_LOCAL
    expOrigine.ID,       // EXP_PARENT_ID — lien vers l'expédition d'origine
    expOrigine.URGENT ? true : "", // URGENT hérité
    "",                            // ATTENTE_MOTIF : un reliquat est déjà programmé
    expOrigine.CONTACT_NOM || "",  // le contact du client suit le reliquat
    expOrigine.CONTACT_TEL || "",
    expOrigine.COMMENTAIRE_LIVRAISON || "",   // la précision du commercial suit le reliquat
  ]);

  addEvenement(
    expId, "T0", "system", "Système (reliquat)", ts,
    `Reliquat créé automatiquement depuis un chargement partiel de l'expédition ${expOrigine.ID} — ` +
    `${commandesRestantes.length} commande(s) en attente d'un prochain passage.`
  );

  return { id: expId, numCmdNav: numCmdNavReliquat, codeRetrait: codeRetrait, zone: expOrigine.ZONE };
}

/**
 * Sortie site (v3) — Chef de poste valide le départ + photos multiples obligatoires.
 * Accepte le statut "en_chargement" (v3) ET "pret_sortie" (v2 rétrocompat).
 */
function jalonSortieSite(params) {
  const { expId, acteurEmail, acteurNom, photosVehiculeUrls, derogationMotif, commandesChargees } = params;
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition non trouvée");
  // Statut valide pour sortir : "en_chargement" (v3) ou "pret_sortie" (v2 rétrocompat)
  if (exp.STATUT !== "en_chargement" && exp.STATUT !== "pret_sortie") {
    throw new Error("Le chargement n'est pas en cours — sortie impossible");
  }
  if (zoneEstShowroom(exp.ZONE)) {
    throw new Error("Commande Showroom — la sortie doit être validée par l'agent showroom, pas le poste de garde.");
  }

  // Photos obligatoires (au moins 1)
  const photos = Array.isArray(photosVehiculeUrls) ? photosVehiculeUrls.filter(Boolean) : [];
  if (photos.length === 0) {
    throw new Error("Au moins une photo du véhicule chargé est obligatoire");
  }

  // Photos de chargement (prises par le responsable magasin avant le poste de garde) :
  // obligatoires, sauf dérogation motivée du garde (tracée dans EVENEMENTS).
  if (CONFIG.PHOTOS_CHARGEMENT_OBLIGATOIRES) {
    const nbPhc = countPhotosChargement_(expId);
    if (nbPhc < CONFIG.PHOTOS_CHARGEMENT_MIN) {
      const derog = String(derogationMotif || "").trim();
      if (!derog) {
        throw new Error("Photos de chargement manquantes (" + nbPhc + "/" + CONFIG.PHOTOS_CHARGEMENT_MIN +
          ") — le responsable magasin doit photographier les articles chargés avant la sortie du site.");
      }
      addEvenement(expId, "DEROGATION_PHOTOS", acteurEmail, acteurNom, now(),
        "Sortie sans photos de chargement suffisantes (" + nbPhc + "/" + CONFIG.PHOTOS_CHARGEMENT_MIN + ") — motif : " + derog);
      ncOuvrir_("SORTIE_SANS_PHOTOS", exp,
        "Sortie validée avec " + nbPhc + "/" + CONFIG.PHOTOS_CHARGEMENT_MIN + " photos de chargement — dérogation du garde : " + derog,
        { parEmail: acteurEmail });
    }
  }

  const ts = now();
  // Plusieurs commandes sur le véhicule : le garde coche celles qu'il voit partir ; les autres passent dans un reliquat
  const cmdSortie = getCmdsCache()[exp.CMD_ID] || {};
  const reliquat = scinderChargement_(exp, cmdSortie, commandesChargees, ts, acteurEmail, acteurNom, "poste de garde");
  const duree = dureeMin(debutService_(exp), ts); // depuis l'entrée du client sur place
  const enRetard = duree !== null && duree > CONFIG.DELAI_MAX_MIN;

  updateExpCol(expId, COL_EXP.T_SORTIE_SITE, ts);
  updateExpCol(expId, COL_EXP.STATUT, enRetard ? "retard_a_justifier" : "sortie");
  updateExpCol(expId, COL_EXP.NOM_ACTEUR_GARDE, acteurNom || acteurEmail);
  const nbCmdSortie = splitNumCmdNav(exp.NUM_CMD_NAV_LOCAL || cmdSortie.NUM_CMD_NAV || "");
  addEvenement(expId, "SORTIE_SITE", acteurEmail, acteurNom, ts, `Sortie site — ${photos.length} photo(s) véhicule` + (nbCmdSortie.length > 1 ? ` — commandes : ${nbCmdSortie.join(", ")}` : ""));

  // Stocker chaque photo véhicule dans MEDIAS (type="vehicule_charge")
  photos.forEach(function(dataUrl) {
    addMediaInternal(expId, "vehicule_charge", dataUrl, acteurEmail, ts);
  });
  // Copie dans Drive (dossier de l'expédition). Un échec Drive ne doit jamais bloquer la sortie.
  try {
    photos.forEach(function(dataUrl) {
      savePhotoToDrive_(exp, dataUrl, "sortie_garde", acteurEmail, acteurNom);
    });
  } catch (errDrive) {
    addEvenement(expId, "ERREUR_DRIVE", acteurEmail, acteurNom, ts, "Copie Drive des photos de sortie impossible : " + errDrive.message);
  }

  // Enrichir avec email commercial pour notification
  const shCmdS = getSheet("COMMANDES");
  const rowCmdS = findRow(shCmdS, COL_CMD.ID, exp.CMD_ID);
  if (rowCmdS > 0) {
    exp.COMMERCIAL_EMAIL = shCmdS.getRange(rowCmdS, COL_CMD.COMMERCIAL_EMAIL).getValue() || "";
  }

  coloriserLigneExp(expId, enRetard);
  if (enRetard) ncOuvrir_("RETARD", exp, "Livraison en " + duree + " min depuis l'entrée du client (seuil " + CONFIG.DELAI_MAX_MIN + " min)", { parEmail: acteurEmail, silencieux: true });
  notifySortieSite(exp, acteurNom, ts, duree, enRetard);
  if (reliquat) { try { notifyReliquatCree(exp, cmdSortie, reliquat, acteurNom, ts); } catch (errRel) { console.error("notif reliquat : " + errRel.message); } }
  if (!enRetard) checkCommandeComplete(exp.CMD_ID);

  return { ok: true, tSortieSite: ts, dureeMin: duree, enRetard, nbPhotos: photos.length, reliquat: reliquat };
}

/**
 * Sortie Showroom — l'agent de sécurité showroom valide la sortie du client,
 * symétrique de jalonEntreeShowroom. Pas de photo obligatoire (contrairement
 * au portail principal) : le client à pied ne charge pas de camion.
 * Même logique de retard (> CONFIG.DELAI_MAX_MIN) que la sortie site classique.
 */
function jalonSortieShowroom(params) {
  const { expId, acteurEmail, acteurNom } = params;
  if (!expId || !acteurEmail) throw new Error("expId et acteurEmail requis");

  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  const exp = exps.find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition non trouvée");
  if (exp.STATUT !== "en_chargement" && exp.STATUT !== "pret_sortie") {
    throw new Error("Le code n'a pas encore été saisi par le responsable — sortie impossible");
  }
  if (!zoneEstShowroom(exp.ZONE)) {
    throw new Error("Cette commande n'est pas une commande Showroom.");
  }

  // Vérifie que l'agent showroom agit bien sur son propre site
  const users = sheetToObjects(getSheet("UTILISATEURS"), COL_USR);
  const acteur = users.find(function(u) {
    return u.EMAIL && u.EMAIL.toLowerCase() === String(acteurEmail).toLowerCase() && u.ACTIF;
  });
  if (acteur && acteur.ROLE === "agent_showroom" && acteur.SITE
      && !siteAutorise_(acteur, zoneToSite(exp.ZONE))) {
    throw new Error("Cette commande Showroom concerne l'autre site — vous ne pouvez pas valider sa sortie.");
  }

  const ts = now();
  const duree = dureeMin(debutService_(exp), ts); // depuis l'entrée du client sur place
  const enRetard = duree !== null && duree > CONFIG.DELAI_MAX_MIN;

  updateExpCol(expId, COL_EXP.T_SORTIE_SITE, ts);
  updateExpCol(expId, COL_EXP.STATUT, enRetard ? "retard_a_justifier" : "sortie");
  updateExpCol(expId, COL_EXP.NOM_ACTEUR_GARDE, acteurNom || acteurEmail);
  addEvenement(expId, "SORTIE_SHOWROOM", acteurEmail, acteurNom, ts, "Sortie showroom validée");

  // Enrichir avec email commercial pour notification
  const shCmdS = getSheet("COMMANDES");
  const rowCmdS = findRow(shCmdS, COL_CMD.ID, exp.CMD_ID);
  if (rowCmdS > 0) {
    exp.COMMERCIAL_EMAIL = shCmdS.getRange(rowCmdS, COL_CMD.COMMERCIAL_EMAIL).getValue() || "";
  }

  coloriserLigneExp(expId, enRetard);
  if (enRetard) ncOuvrir_("RETARD", exp, "Livraison en " + duree + " min depuis l'entrée du client (seuil " + CONFIG.DELAI_MAX_MIN + " min)", { parEmail: acteurEmail, silencieux: true });
  notifySortieShowroom(exp, acteurNom, ts, duree, enRetard);
  if (!enRetard) checkCommandeComplete(exp.CMD_ID);

  return { ok: true, tSortieSite: ts, dureeMin: duree, enRetard };
}

/**
 * Notification Chat à la saisie du code livraison (v3)
 */
function notifySaisieCode(exp, acteurNom, ts, preuve, plaqueConforme, delaiRapide) {
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const chefMention = exp.CHEF_POSTE_EMAIL ? mention(exp.CHEF_POSTE_EMAIL) : "";
  const FRONTEND_URL = frontUrl_();

  sendChatMessage({
    text: `🔓 *Client au magasin — chargement en cours* — *${exp.NUM_EXPEDITION || exp.ID}* (${exp.ZONE})\n` +
          `Validé à ${heure} par ${acteurNom} (${preuve === "plaque" ? "plaque photographiée" : preuve === "pieton" ? "client à pied" : "code"})\n` +
          (plaqueConforme === false ? `⚠️ *Plaque différente de celle du poste de garde*\n` : "") +
          (delaiRapide !== null && delaiRapide !== undefined ? `⚠️ Validation ${delaiRapide} min seulement après l'entrée — à vérifier\n` : "") +
          `Plaque : *${exp.PLAQUE || "—"}* · Chauffeur : ${exp.CHAUFFEUR || "—"}` +
          (chefMention ? `\n📣 ${chefMention} — préviens-moi quand le camion est chargé pour valider la sortie` : "") +
          `\n👉 ${FRONTEND_URL}`
  });
}

/**
 * Notification lors de la création d'un reliquat (chargement partiel).
 * Le commercial DOIT être notifié en priorité : c'est lui qui devra
 * communiquer le NOUVEAU code de retrait au client pour le prochain passage.
 */
function notifyReliquatCree(expOrigine, cmd, reliquat, acteurNom, ts) {
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const commercialMention = cmd.COMMERCIAL_EMAIL ? mention(cmd.COMMERCIAL_EMAIL) : "";
  const FRONTEND_URL = frontUrl_();

  sendChatMessage({
    text: `📦 *Chargement partiel — reliquat créé* (${expOrigine.ZONE})\n` +
          `À ${heure} par ${acteurNom} — le véhicule ne pouvait pas tout emporter.\n` +
          `N° Commande : ${cmd.NUM_CMD_NAV || "—"} · Client : ${cmd.NOM_CLIENT || "—"}\n\n` +
          `Reste à livrer : *${reliquat.numCmdNav}*\n` +
          `Nouveau code de retrait : *${reliquat.codeRetrait}*` +
          (commercialMention
            ? `\n\n📣 ${commercialMention} — merci de communiquer ce nouveau code au client pour son prochain passage.`
            : "") +
          `\n👉 ${FRONTEND_URL}`
  });

  // Email de rappel au commercial (le code ne doit pas se perdre dans le flux du chat)
  try {
    if (cmd.COMMERCIAL_EMAIL) {
      GmailApp.sendEmail(cmd.COMMERCIAL_EMAIL,
        `[DMC Livraisons] Reliquat créé — nouveau code pour ${cmd.NOM_CLIENT || "le client"}`,
        `Un chargement partiel a eu lieu sur la commande ${cmd.NUM_CMD_NAV || ""}.\n\n` +
        `Commandes restant à livrer : ${reliquat.numCmdNav}\n` +
        `Nouveau code de retrait à donner au client : ${reliquat.codeRetrait}\n` +
        `Magasin : ${reliquat.zone}\n\n— DMC Livraisons`
      );
    }
  } catch(e) {
    console.error("Email reliquat error:", e);
  }
}

/**
 * Justification de retard (peut être faite après T3)
 */
function justifierRetard(params) {
  const { expId, motifRetard, commentaireRetard, acteurEmail } = params;
  if (!expId || !motifRetard || !motifRetard.length) throw new Error("expId et motifRetard requis");
  const motifStr = Array.isArray(motifRetard) ? motifRetard.join(", ") : motifRetard;
  updateExpCol(expId, COL_EXP.MOTIF_RETARD, motifStr);
  if (commentaireRetard) updateExpCol(expId, COL_EXP.COMMENTAIRE_RETARD, commentaireRetard);
  // Passer le statut à "sortie" (justifié) maintenant que le retard est expliqué
  updateExpCol(expId, COL_EXP.STATUT, "sortie");
  addEvenement(expId, "JUSTIF", acteurEmail, acteurEmail, now(), "Justification retard : " + motifStr);
  ncSyncDepuisJustifHistorique_(expId, motifStr, commentaireRetard, acteurEmail);
  // Vérifier si toutes les exps de la commande sont maintenant sorties
  const sh = getSheet("EXPEDITIONS");
  const exp = sheetToObjects(sh, COL_EXP).find(e => e.ID === expId);
  if (exp) checkCommandeComplete(exp.CMD_ID);
  return { ok: true };
}

/**
 * Retourne les expéditions sorties avec retard non encore justifiées
 * Filtre optionnel par zone (pour le responsable)
 */
function getRetardsAJustifier(params) {
  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP);
  let filtered = exps.filter(e => e.STATUT === "retard_a_justifier" && !e.MOTIF_RETARD);
  if (params && params.zone) {
    filtered = filtered.filter(e => e.ZONE === params.zone);
  }
  return filtered.map(e => ({
    id: e.ID, cmdId: e.CMD_ID,
    numExpedition: e.NUM_EXPEDITION,
    zone: e.ZONE,
    t0: e.T0 || null, t1: e.T1 || null, t2: e.T2 || null, tSortieSite: e.T_SORTIE_SITE || null,
    statut: e.STATUT,
    motifRetard: e.MOTIF_RETARD || null,
    plaque: e.PLAQUE || null,
    chauffeur: e.CHAUFFEUR || null,
    numeroBL: e.NUMERO_BL || null,
    responsableEmail: e.RESPONSABLE_EMAIL || null,
    chefPosteEmail: e.CHEF_POSTE_EMAIL || null,
    dureeService: dureeService_(e),  // depuis l'entrée du client sur place
  }));
}

// ─── MOTIFS RETARD ────────────────────────────────────────────────────────────

function getMotifsRetard() {
  const sh = getSheet("MOTIFS_RETARD");
  return sheetToObjects(sh, COL_MOT)
    .filter(m => m.ACTIF)
    .map(m => ({ id: m.ID, libelle: m.LIBELLE, categorie: m.CATEGORIE }));
}

function addMotifRetard(params) {
  const { libelle, categorie } = params;
  if (!libelle) throw new Error("Libelle requis");
  const sh = getSheet("MOTIFS_RETARD");
  sh.appendRow([genId(), libelle, categorie || "organisation", true]);
  return { ok: true };
}

function updateMotifRetard(params) {
  const { id, libelle, actif } = params;
  const sh = getSheet("MOTIFS_RETARD");
  const row = findRow(sh, COL_MOT.ID, id);
  if (row < 0) throw new Error("Motif non trouvé");
  if (libelle !== undefined) sh.getRange(row, COL_MOT.LIBELLE).setValue(libelle);
  if (actif !== undefined) sh.getRange(row, COL_MOT.ACTIF).setValue(actif);
  return { ok: true };
}

function deleteMotifRetard(params) {
  const { id } = params;
  if (!id) throw new Error("ID requis");
  const sh = getSheet("MOTIFS_RETARD");
  const row = findRow(sh, COL_MOT.ID, id);
  if (row < 0) throw new Error("Motif introuvable");
  sh.deleteRow(row);
  return { ok: true };
}

// ─── KPI ──────────────────────────────────────────────────────────────────────

function getKpi(params) {
  const dateDebut = params.dateDebut || new Date().toISOString().slice(0,10);
  const dateFin   = params.dateFin   || dateDebut;
  let site        = params.site || null;
  const zone      = params.zone || null;
  let magasin     = params.magasin || null; // type de magasin : Parc / Dépôt / Showroom / SAV (tolérant sur le libellé)

  // Droits : un contrôleur voit son site ; un responsable voit son site et son type de magasin.
  if (params.acteurEmail) {
    const acteurKpi = sheetToObjects(getSheet("UTILISATEURS"), COL_USR).find(function(u) {
      return u.ACTIF && u.EMAIL && u.EMAIL.toLowerCase() === String(params.acteurEmail).toLowerCase();
    });
    if (acteurKpi && (acteurKpi.ROLE === "controleur" || acteurKpi.ROLE === "coordinateur" || acteurKpi.ROLE === "responsable")) {
      if (acteurKpi.SITE) site = acteurKpi.SITE;
      if (acteurKpi.ROLE === "responsable" && ncCategorieZone_(acteurKpi.ZONE) !== "autre") magasin = acteurKpi.ZONE;
    }
  }

  const sh = getSheet("EXPEDITIONS");
  let exps = sheetToObjects(sh, COL_EXP);

  // Filtres
  exps = exps.filter(e => {
    if (!e.T0) return false;
    const d = e.T0.slice(0,10);
    if (d < dateDebut || d > dateFin) return false;
    if (e.STATUT === "annulee") return false;
    return true;
  });

  if (site) {
    // Filtrer via la commande parente
    const shCmd = getSheet("COMMANDES");
    const cmds = sheetToObjects(shCmd, COL_CMD);
    const cmdSite = new Set(cmds.filter(c => c.SITE === site).map(c => c.ID));
    exps = exps.filter(e => cmdSite.has(e.CMD_ID));
  }
  if (zone) exps = exps.filter(e => e.ZONE === zone);
  if (magasin) {
    const catMag = ncCategorieZone_(magasin);
    exps = exps.filter(e => ncCategorieZone_(e.ZONE) === catMag);
  }

  // Bug #1 fix : T3 n'existe plus dans le schéma v2, c'est T_SORTIE_SITE
  const total = exps.length;
  const avecSortie = exps.filter(e => e.T_SORTIE_SITE && e.T0);
  const avecT1T2 = exps.filter(e => e.T1 && e.T2);

  const dureesService = avecSortie.map(e => dureeService_(e)).filter(d => d !== null);
  const dureesPrep    = avecT1T2.map(e => dureeMin(e.T1, e.T2)).filter(d => d !== null);
  // Attente avant l'arrivée du client : de l'annonce du commercial à l'entrée sur site (hors temps de service)
  const dureesAttente = exps.filter(e => e.T0 && e.T_ENTREE_SITE).map(e => dureeMin(e.T0, e.T_ENTREE_SITE)).filter(d => d !== null);

  const avg = arr => arr.length ? Math.round(arr.reduce((a,b)=>a+b,0)/arr.length) : null;
  const med = arr => {
    if (!arr.length) return null;
    const s = [...arr].sort((a,b)=>a-b);
    return s.length%2 ? s[Math.floor(s.length/2)] : Math.round((s[s.length/2-1]+s[s.length/2])/2);
  };

  const sous30 = dureesService.filter(d => d <= 30).length;

  // Par zone — Bug #1 fix : T3 → T_SORTIE_SITE
  const zones = ["Showroom","Parc Acier","Dépôt Quincaillerie"];
  const parZone = zones.map(z => {
    const ze = avecSortie.filter(e => e.ZONE === z);
    const durees = ze.map(e => dureeService_(e)).filter(d=>d!==null);
    return {
      zone: z, total: ze.length,
      sous30: durees.filter(d=>d<=30).length,
      moyenneMins: avg(durees),
    };
  });

  // Top motifs retard
  const motifsCount = {};
  exps.forEach(e => {
    if (e.MOTIF_RETARD) {
      e.MOTIF_RETARD.split(",").map(m=>m.trim()).filter(Boolean).forEach(m => {
        motifsCount[m] = (motifsCount[m]||0)+1;
      });
    }
  });
  const topMotifs = Object.entries(motifsCount)
    .sort((a,b)=>b[1]-a[1]).slice(0,5)
    .map(([motif,count])=>({motif,count}));

  // Timeline horaire (distribution des T0 par heure)
  const parHeure = {};
  exps.forEach(e => {
    if (e.T0) {
      const h = new Date(e.T0).getHours();
      parHeure[h] = (parHeure[h]||0)+1;
    }
  });

  // ── Causes validées par le coordinateur ─────────────────────────────────────
  // Une cause hors magasin ne compte contre le magasin que si le coordinateur a ACCEPTÉ l'explication ;
  // elle est alors portée au compte de l'acteur en cause (poste de garde…).
  const idsExp = {};
  exps.forEach(e => { idsExp[e.ID] = true; });
  const ncsExp = ncRead_().filter(n => n.EXP_ID && idsExp[n.EXP_ID]);
  const excuses = {};      // expId → imputation validée (garde, showroom, client…)
  const imputeA = {};      // expId → e-mail de la personne désignée (poste de garde / agent showroom)
  const sansPhotos = {};   // expId → sortie sans photos (dérogation du poste de garde)
  const causes = {};       // imputation → nombre de retards/attentes expliqués
  ncsExp.forEach(n => {
    const imp = ncImputation_(n.IMPUTATION) || "magasin";
    if (n.TYPE === "SORTIE_SANS_PHOTOS") sansPhotos[n.EXP_ID] = true;
    if ((n.TYPE === "RETARD" || n.TYPE === "ATTENTE") && n.DECISION && n.DECISION !== "annulee") {
      causes[imp] = (causes[imp] || 0) + 1;
      if (n.DECISION === "acceptee" && imp !== "magasin") {
        excuses[n.EXP_ID] = imp;
        if (n.IMPUTE_A && (imp === "garde" || imp === "showroom")) imputeA[n.EXP_ID] = String(n.IMPUTE_A).toLowerCase();
      }
    }
  });
  const parCause = Object.keys(causes).map(k => ({ cause: k, label: k === "magasin" ? "Le magasin" : (NC_IMPUTATIONS[k] || k), count: causes[k] }))
    .sort((a, b) => b.count - a.count);

  // ── Classement par responsable (Bug #1 fix : T3 → T_SORTIE_SITE) ───────────
  // On groupe les expéditions terminées par l'email du responsable.
  // Un retard dont la cause validée n'est pas le magasin n'est pas compté contre lui.
  const parResp = {};
  avecSortie.forEach(e => {
    const email = (e.RESPONSABLE_EMAIL || "").toLowerCase();
    if (!email) return;
    if (!parResp[email]) parResp[email] = { email, total: 0, sous30: 0, excuses: 0, durees: [] };
    const d = dureeService_(e);
    parResp[email].total++;
    if (d !== null) {
      parResp[email].durees.push(d);
      if (d <= 30) parResp[email].sous30++;
      else if (excuses[e.ID]) { parResp[email].sous30++; parResp[email].excuses++; }
    }
  });

  // ── Notation du poste de garde / agent showroom ─────────────────────────────
  // Une livraison est « en faute » pour le poste si : la sortie a pris trop de temps après les photos,
  // ou une sortie sans photos a eu lieu, ou un retard lui a été imputé (et validé par le coordinateur).
  const dernierePhoto = {};
  sheetToObjects(getSheet("EVENEMENTS"), COL_EVT).forEach(ev => {
    if (ev.JALON === "PHOTOS_CHARGEMENT" && idsExp[ev.EXP_ID]) {
      const t = friseMs_(ev.TIMESTAMP);
      if (t !== null && (!dernierePhoto[ev.EXP_ID] || t > dernierePhoto[ev.EXP_ID])) dernierePhoto[ev.EXP_ID] = t;
    }
  });
  const parGarde = {};
  const regularisees = {};
  sheetToObjects(getSheet("EVENEMENTS"), COL_EVT).forEach(ev => { if (ev.JALON === "SORTIE_REGULARISEE") regularisees[ev.EXP_ID] = true; });
  avecSortie.forEach(e => {
    const posteFautif = excuses[e.ID] === "garde" || excuses[e.ID] === "showroom";
    const email = (posteFautif && imputeA[e.ID]) || String(e.CHEF_POSTE_EMAIL || "").toLowerCase();
    if (!email) return;
    // Sortie régularisée après un blocage de saisie : ne compte ni pour ni contre le poste, sauf si le coordinateur
    // lui a imputé le blocage (la faute est alors portée par la personne désignée).
    if (regularisees[e.ID] && !posteFautif) return;
    const g = parGarde[email] || (parGarde[email] = { email, total: 0, fautes: 0, sortiesLentes: 0, derogations: 0, ncImputees: 0, sorties: [] });
    g.total++;
    let faute = false;
    const tp = dernierePhoto[e.ID], ts = friseMs_(e.T_SORTIE_SITE);
    if (tp && ts && ts >= tp && !regularisees[e.ID]) {
      const m = Math.round((ts - tp) / 60000);
      g.sorties.push(m);
      if (m > CONFIG.GARDE_SORTIE_MAX_MIN) { g.sortiesLentes++; faute = true; }
    }
    if (sansPhotos[e.ID]) { g.derogations++; faute = true; }
    if (excuses[e.ID] === "garde" || excuses[e.ID] === "showroom") { g.ncImputees++; faute = true; }
    if (faute) g.fautes++;
  });

  // Récupérer les noms depuis UTILISATEURS
  const shUsr = getSheet("UTILISATEURS");
  const usersAll = sheetToObjects(shUsr, COL_USR);
  const usrMap = {};
  usersAll.forEach(u => { usrMap[u.EMAIL.toLowerCase()] = u.NOM; });

  const classementResp = Object.values(parResp)
    .map(r => ({
      email: r.email,
      nom: usrMap[r.email] || r.email,
      total: r.total,
      sous30: r.sous30,
      taux: r.total ? Math.round(r.sous30 / r.total * 100) : null,
      excuses: r.excuses,
      moyenneMins: avg(r.durees),
    }))
    .sort((a, b) => {
      // Tri : meilleur taux d'abord, ex-æquo par moyenne la plus basse
      if (b.taux !== a.taux) return (b.taux || 0) - (a.taux || 0);
      return (a.moyenneMins || 999) - (b.moyenneMins || 999);
    });

  const classementGarde = Object.values(parGarde)
    .map(g => ({
      email: g.email,
      nom: usrMap[g.email] || g.email,
      total: g.total,
      fautes: g.fautes,
      taux: g.total ? Math.round((g.total - g.fautes) / g.total * 100) : null,
      moyenneSortieMin: avg(g.sorties),
      sortiesLentes: g.sortiesLentes,
      derogations: g.derogations,
      ncImputees: g.ncImputees,
    }))
    .sort((a, b) => ((b.taux || 0) - (a.taux || 0)) || (b.total - a.total));

  return {
    dateDebut, dateFin,
    totalExpeditions: total,
    terminees: avecSortie.length,
    pct30min: avecSortie.length ? Math.round(sous30/avecSortie.length*100) : null,
    moyenneService: avg(dureesService),
    medianeService: med(dureesService),
    moyennePrep: avg(dureesPrep),
    moyenneAttenteFeuVert: avg(dureesAttente),
    parZone,
    topMotifs,
    parHeure,
    classementResp,
    classementGarde,
    parCause,
    seuilSortieGardeMin: CONFIG.GARDE_SORTIE_MAX_MIN,
  };
}

// ─── HELPERS INTERNES ─────────────────────────────────────────────────────────

function updateExpCol(expId, colIdx, value) {
  const sh = getSheet("EXPEDITIONS");
  const row = findRow(sh, COL_EXP.ID, expId);
  if (row < 0) throw new Error("Expédition non trouvée: " + expId);
  sh.getRange(row, colIdx).setValue(value);
}

function addEvenement(expId, jalon, acteurEmail, acteurNom, timestamp, commentaire) {
  const sh = getSheet("EVENEMENTS");
  sh.appendRow([genId(), expId, jalon, acteurEmail || "", acteurNom || "", timestamp, commentaire || ""]);
}

function coloriserLigneExp(expId, enRetard) {
  const sh = getSheet("EXPEDITIONS");
  const row = findRow(sh, COL_EXP.ID, expId);
  if (row < 0) return;
  const color = enRetard ? "#FCE4D6" : "#E2EFDA"; // orange clair / vert clair
  sh.getRange(row, 1, 1, 18).setBackground(color);
}

function checkCommandeComplete(cmdId) {
  const sh = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(sh, COL_EXP).filter(e => e.CMD_ID === cmdId);
  const touteSorties = exps.every(e => e.STATUT === "sortie");
  if (touteSorties) {
    const shCmd = getSheet("COMMANDES");
    const row = findRow(shCmd, COL_CMD.ID, cmdId);
    if (row > 0) shCmd.getRange(row, COL_CMD.STATUT).setValue("terminee");
  }
}

// ─── NOTIFICATIONS GOOGLE CHAT ────────────────────────────────────────────────

/**
 * Cache des User IDs Google Chat (email → ID numérique).
 * Persisté dans les ScriptProperties pour éviter des appels répétés à l'Admin SDK.
 */
function getUserId(email) {
  if (!email) return null;
  const email_clean = email.trim().toLowerCase();

  // Méthode 1 : colonne ChatUserId dans la feuille UTILISATEURS (la plus fiable)
  try {
    const sh = getSheet("UTILISATEURS");
    const users = sheetToObjects(sh, COL_USR);
    const user = users.find(u => (u.EMAIL || "").trim().toLowerCase() === email_clean);
    if (user && user.CHAT_USER_ID) return String(user.CHAT_USER_ID).trim();
  } catch(e) {
    console.warn("Sheet lookup failed for " + email_clean + ": " + e.message);
  }

  // Méthode 2 : ScriptProperties cache (rempli par precacheAllUserIds)
  const props = propsF_();
  const cacheKey = "chat_uid_" + email_clean;
  const cached = props.getProperty(cacheKey);
  if (cached) return cached;

  // Méthode 3 : Admin SDK (nécessite super-admin)
  try {
    const user = AdminDirectory.Users.get(email_clean);
    const uid = user && user.id ? String(user.id) : null;
    if (uid) { props.setProperty(cacheKey, uid); return uid; }
  } catch(e) {
    console.warn("AdminDirectory failed for " + email_clean + ": " + e.message);
  }

  // Méthode 4 : People API via OAuth token
  try {
    const token = ScriptApp.getOAuthToken();
    const url = "https://people.googleapis.com/v1/people:searchDirectoryPeople"
      + "?query=" + encodeURIComponent(email_clean)
      + "&readMask=names"
      + "&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE";
    const resp = UrlFetchApp.fetch(url, {
      headers: { Authorization: "Bearer " + token },
      muteHttpExceptions: true
    });
    const data = JSON.parse(resp.getContentText());
    if (data.people && data.people.length > 0) {
      const resourceName = data.people[0].resourceName || "";
      const uid = resourceName.replace("people/", "");
      if (uid) { props.setProperty(cacheKey, uid); return uid; }
    }
  } catch(e) {
    console.warn("People API failed for " + email_clean + ": " + e.message);
  }

  return null;
}

/**
 * Génère une vraie mention @utilisateur pour Google Chat.
 * Utilise l'Admin SDK pour résoudre l'email en User ID numérique.
 * Format : <users/123456789012345678>
 *
 * Bug #3 fix : si l'ID n'est pas résolvable, on affiche le nom de l'utilisateur
 * (ou la partie avant @) en texte simple, sans le @ qui induisait en erreur.
 * Une mention "@email" en clair n'est pas une vraie mention Chat — ça s'affichait
 * juste comme du texte et trompait l'utilisateur.
 *
 * Supporte plusieurs emails séparés par virgule.
 */
function mention(emails) {
  if (!emails) return "";

  // Pré-charge la liste UTILISATEURS pour récupérer les noms en fallback
  let usersList = [];
  try {
    usersList = sheetToObjects(getSheet("UTILISATEURS"), COL_USR);
  } catch (e) { /* ignore */ }

  return emails.split(",")
    .map(e => e.trim())
    .filter(e => e)
    .map(e => {
      const uid = getUserId(e);
      if (uid) return `<users/${uid}>`;
      // Fallback : afficher le nom de la personne plutôt qu'@email en texte brut
      const user = usersList.find(u => (u.EMAIL || "").trim().toLowerCase() === e.toLowerCase());
      if (user && user.NOM) return user.NOM;
      // Dernier recours : partie locale de l'email (avant @)
      return e.split("@")[0] || e;
    })
    .join(" ");
}

/**
 * À exécuter UNE FOIS manuellement depuis l'éditeur Apps Script.
 * Pré-récupère et met en cache les User IDs Google de tous les utilisateurs actifs.
 * Après exécution, les mentions seront correctes automatiquement.
 *
 * Prérequis pour que ça marche jusqu'à AdminDirectory :
 *   1. Activer le service avancé "Admin Directory" dans l'éditeur Apps Script
 *      (Services → + → Admin SDK API)
 *   2. Le compte qui déploie doit être super-admin Workspace, sinon AdminDirectory
 *      échoue silencieusement et on tombe sur les méthodes 4 (People API) ou null.
 *
 * Bug #2 fix : COL_USER → COL_USR (la constante s'appelle COL_USR).
 */
function precacheAllUserIds() {
  const sh = getSheet("UTILISATEURS");
  const users = sheetToObjects(sh, COL_USR);
  const actifs = users.filter(u => u.ACTIF === true || u.ACTIF === "TRUE" || u.ACTIF === "Oui");
  const results = [];
  actifs.forEach(u => {
    if (!u.EMAIL) return;
    const uid = getUserId(u.EMAIL);
    results.push({ email: u.EMAIL, uid: uid || "INTROUVABLE" });
  });
  console.log(JSON.stringify(results, null, 2));
  return results;
}

function sendChatMessage(payload) {
  try {
    const url = webhookChat_();
    if (!url) { noterEchecChat_("aucun lien de groupe (webhook) défini pour cette filiale"); return; }
    const opts = { method: "post", contentType: "application/json", payload: JSON.stringify(payload), muteHttpExceptions: true };
    let rep = UrlFetchApp.fetch(url, opts);
    // Google Chat limite chaque groupe à environ 1 message par seconde : en cas de refus « quota » (429), on réessaie après une courte pause
    for (let essai = 0; essai < 2 && rep.getResponseCode() === 429; essai++) { Utilities.sleep(1500 * (essai + 1)); rep = UrlFetchApp.fetch(url, opts); }
    const code = rep.getResponseCode();
    if (code >= 300) noterEchecChat_("HTTP " + code + " : " + String(rep.getContentText()).replace(/key=[^&\s"]+|token=[^&\s"]+/g, "").slice(0, 200));
  } catch(e) {
    noterEchecChat_(String(e && e.message || e).slice(0, 200));
    console.error("Chat webhook error:", e);
  }
}

/** Garde la trace du dernier échec d'envoi au groupe Chat (par filiale), pour le diagnostic. */
function noterEchecChat_(raison) {
  try { propsF_().setProperty("CHAT_DERNIER_ECHEC", new Date().toISOString() + " — " + raison); } catch (e) {}
}

/** Envoie un message de test au groupe Chat de la filiale courante et rapporte la réponse de Google. Admin. */
function testerChatFiliale(params) {
  assertAdmin(params.acteurEmail);
  const url = webhookChat_();
  if (!url) return { ok: false, raison: "Aucun lien de groupe (webhook) défini pour cette filiale." };
  const rep = UrlFetchApp.fetch(url, {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify({ text: "✅ Test de notification — " + (filialeCourante_().nom || "") + ". Si vous lisez ce message, le groupe est bien relié à la plateforme." }),
  });
  const code = rep.getResponseCode();
  return { ok: code < 300, code: code, reponse: String(rep.getContentText()).replace(/key=[^&\s"]+|token=[^&\s"]+/g, "").slice(0, 300),
           dernierEchec: propsF_().getProperty("CHAT_DERNIER_ECHEC") || "" };
}

function notifyT0(cmdId, numCmdNav, nomClient, site, commercialEmail, commercialNom, expeditions) {
  // Une notification par expédition pour mentionner le bon responsable
  expeditions.forEach(exp => {
    const responsableMention = exp.magasinEmail ? mention(exp.magasinEmail) : "";
    const clientLine = nomClient ? `\nClient : ${nomClient}` : "";
    const vehicule = exp.chauffeur ? `\nChauffeur prévu : ${exp.chauffeur}${exp.plaque ? " · " + exp.plaque : ""}` : "";
    const attente = exp.attenteLibelle ? `\n⏳ Livraison interne non programmée : ${exp.attenteLibelle.toLowerCase()}` : "";
    // Livraison interne (flotte DMC) : le responsable des chauffeurs est tagué à chaque nouvelle commande
    // (sauf urgence : le message d'urgence qui suit le tague déjà). On rappelle le contact et la précision du commercial.
    const interne = exp.modeLivraison === "interne";
    const datePrevue = interne && exp.dateLivraisonPrevue && !exp.urgent ? `\n📅 Livraison prévue le ${exp.dateLivraisonPrevue}` : "";
    const contactLigne = interne && (exp.contactTel || exp.contactNom) ? `\n📞 Contact : ${[exp.contactNom, exp.contactTel].filter(Boolean).join(" · ")}` : "";
    const precision = interne && exp.commentaireLivraison ? `\n📝 ${exp.commentaireLivraison}` : "";
    const chefsLigne = interne && !exp.urgent ? chefsFlotteMention_() : "";

    sendChatMessage({
      text: `${exp.urgent ? "🚨 *URGENT JOUR MÊME* · " : ""}🚀 *Instruction de préparation* — *${exp.numExpedition}*\n` +
            `N° Commande : ${numCmdNav || "—"} · Site : ${site || "—"}${clientLine}` +
            `\nMagasin : *${exp.magasinLabel || exp.zone}*${vehicule}${attente}${datePrevue}${contactLigne}${precision}` +
            `\nCommercial : ${commercialNom || commercialEmail}` +
            (responsableMention ? `\n📣 ${responsableMention}` : "") +
            (chefsLigne ? `\n🚚 ${chefsLigne} — livraison interne à attribuer.` : "")
    });

    // Email individuel au magasin
    if (exp.magasinEmail) {
      try {
        const subject = `[DMC Livraisons] Nouvelle expédition — ${exp.numExpedition}`;
        const body = `Bonjour ${exp.magasinNom || exp.magasinLabel || ""},

Une nouvelle instruction de préparation vient d'être lancée.

N° Expédition : ${exp.numExpedition}
N° Commande NAV : ${numCmdNav || "—"}
Client : ${nomClient || "—"}
Site : ${site || "—"}
Magasin : ${exp.magasinLabel || exp.zone || "—"}
Commercial : ${commercialNom || commercialEmail}
${exp.chauffeur ? "Chauffeur prévu : " + exp.chauffeur : ""}
${exp.plaque ? "Véhicule prévu : " + exp.plaque : ""}

Merci de préparer la commande.

— DMC Livraisons`;
        GmailApp.sendEmail(exp.magasinEmail, subject, body);
      } catch(e) {
        console.error("Email T0 error:", exp.magasinEmail, e);
      }
    }
  });
}

function notifyT1(exp, acteurNom, ts) {
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  // Mentionner le responsable magasin pour qu'il sache que le feu vert est donné
  const responsableMention = exp.RESPONSABLE_EMAIL ? mention(exp.RESPONSABLE_EMAIL) : "";
  sendChatMessage({
    text: `✅ *Feu vert* — *${exp.NUM_EXPEDITION}* (${exp.ZONE})\n` +
          `${acteurNom} a validé l'arrivée du client à ${heure}. Livraison autorisée.` +
          (responsableMention ? `\n📣 ${responsableMention}` : "")
  });
}

function notifyT2(exp, acteurNom, ts, numeroBL) {
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const dureePrep = dureeMin(exp.T0, ts);
  const blText = numeroBL ? ` · BL: *${numeroBL}*` : "";
  // Mentionner le chef de poste pour qu'il sache qu'une livraison est prête
  const chefMention = exp.CHEF_POSTE_EMAIL ? mention(exp.CHEF_POSTE_EMAIL) : "";
  sendChatMessage({
    text: `📦 *Fin de préparation* — *${exp.NUM_EXPEDITION}* (${exp.ZONE})\n` +
          `${acteurNom} · Prête à ${heure} (${dureePrep} min)${blText}. En attente poste de garde.` +
          (chefMention ? `\n📣 ${chefMention}` : "")
  });
}

/**
 * Retourne l'email du responsable magasin correspondant à une zone.
 * Cherche un user role="responsable" dont ZONE matche exactement le label magasin ;
 * fallback : RESPONSABLE_EMAIL directement stocké sur l'expédition.
 * Ne fait PAS de fallback par SITE (trop large : renvoie n'importe quel responsable du site).
 */
function findResponsableEmailForZone(zone, respEmailOnExp) {
  var users = sheetToObjects(getSheet("UTILISATEURS"), COL_USR);
  var resp = users.find(function(u) {
    return u.ROLE === "responsable" && String(u.ZONE || "") === String(zone || "");
  });
  if (resp) return resp.EMAIL;
  if (respEmailOnExp) return respEmailOnExp;
  return "";
}

/** Construit une liste de mentions Google Chat, dédupliquée et excluant l'acteur (chef de poste). */
function buildMentionsExcluding(emails, excludeEmail) {
  var seen = {};
  var out = [];
  var excl = String(excludeEmail || "").toLowerCase();
  emails.forEach(function(em) {
    if (!em) return;
    var key = String(em).toLowerCase();
    if (key === excl) return;
    if (seen[key]) return;
    seen[key] = true;
    out.push(mention(em));
  });
  return out;
}

/**
 * Notification Entrée Site → responsable du magasin + commercial de la commande.
 * Le chef de poste n'est JAMAIS mentionné (même s'il est aussi commercial/responsable
 * — cas de test admin) : son nom apparaît en clair "Poste de garde : X".
 */
function notifyEntreeSite(exp, cmd, acteurNom, acteurEmail, ts, plaque, chauffeur) {
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const respEmail = findResponsableEmailForZone(exp.ZONE, exp.RESPONSABLE_EMAIL);
  const mentions = buildMentionsExcluding([respEmail, cmd.COMMERCIAL_EMAIL], acteurEmail);

  sendChatMessage({
    text: `🚛 *Entrée site* — *${exp.NUM_EXPEDITION || exp.ID}* (${exp.ZONE})\n` +
          `Camion arrivé à ${heure} · 🚗 Plaque : *${plaque}* · Chauffeur : ${chauffeur}\n` +
          `N° Commande : ${cmd.NUM_CMD_NAV || "—"} · Client : ${cmd.NOM_CLIENT || "—"}\n` +
          `Poste de garde : ${acteurNom || acteurEmail}` +
          (mentions.length ? `\n📣 ${mentions.join(" ")}` : "")
  });
}

/**
 * Notification Entrée Showroom → responsable du magasin + commercial de la commande.
 * L'agent showroom n'est jamais mentionné, comme pour le poste de garde.
 */
function notifyEntreeShowroom(exp, cmd, acteurNom, acteurEmail, ts, modeArrivee, plaque) {
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const respEmail = findResponsableEmailForZone(exp.ZONE, exp.RESPONSABLE_EMAIL);
  const mentions = buildMentionsExcluding([respEmail, cmd.COMMERCIAL_EMAIL], acteurEmail);
  const arriveeTxt = modeArrivee === "vehicule" ? `🚗 En véhicule · Plaque : *${plaque}*` : "🚶 À pied";

  sendChatMessage({
    text: `🚪 *Client entré au showroom* — *${exp.NUM_EXPEDITION || exp.ID}* (${exp.ZONE})\n` +
          `Client autorisé à entrer à ${heure} · ${arriveeTxt}\n` +
          `N° Commande : ${cmd.NUM_CMD_NAV || "—"} · Client : ${cmd.NOM_CLIENT || "—"}\n` +
          `Agent showroom : ${acteurNom || acteurEmail}` +
          (mentions.length ? `\n📣 ${mentions.join(" ")}` : "")
  });
}

/**
 * Notification Entrée Site groupée : une seule notification pour N expéditions
 * du même camion. Mentionne tous les responsables de zone concernés + tous les
 * commerciaux (uniques), en excluant systématiquement le chef de poste.
 */
function notifyEntreeSiteBatch(exps, cmdsCache, acteurNom, acteurEmail, ts, plaque, chauffeur) {
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const client = (cmdsCache[exps[0].CMD_ID] || {}).NOM_CLIENT || exps[0].NOM_CLIENT || "—";

  var emails = [];
  var zonesList = [];
  var numsList = [];
  exps.forEach(function(e) {
    var cmd = cmdsCache[e.CMD_ID] || {};
    emails.push(findResponsableEmailForZone(e.ZONE, e.RESPONSABLE_EMAIL));
    emails.push(cmd.COMMERCIAL_EMAIL);
    zonesList.push(e.ZONE);
    if (cmd.NUM_CMD_NAV) numsList.push(cmd.NUM_CMD_NAV);
  });
  const mentions = buildMentionsExcluding(emails, acteurEmail);
  const zonesTxt = zonesList.join(", ");
  const numsTxt = numsList.length ? numsList.join(", ") : "—";

  sendChatMessage({
    text: `🚛 *Entrée site groupée* — *${exps.length} livraisons* pour ${client}\n` +
          `Camion arrivé à ${heure} · 🚗 Plaque : *${plaque}* · Chauffeur : ${chauffeur}\n` +
          `Zones : ${zonesTxt}\n` +
          `N° Commande(s) : ${numsTxt}\n` +
          `Poste de garde : ${acteurNom || acteurEmail}` +
          (mentions.length ? `\n📣 ${mentions.join(" ")}` : "")
  });
}

/**
 * Notification Chargement fini → chef de poste pour autoriser la sortie
 */
function notifyChargementFini(exp, acteurNom, ts) {
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const chefMention = exp.CHEF_POSTE_EMAIL ? mention(exp.CHEF_POSTE_EMAIL) : "";
  const FRONTEND_URL = frontUrl_();

  sendChatMessage({
    text: `✅ *Chargement validé* — *${exp.ID}* (${exp.ZONE})\n` +
          `Camion prêt pour sortie à ${heure}\n` +
          `Plaque : *${exp.PLAQUE || "—"}* · BL : ${exp.NUMERO_BL || "—"}
` +
          `Responsable : ${acteurNom}` +
          (chefMention ? `\n📣 ${chefMention} — merci de valider la sortie du camion` : "") +
          `\n👉 ${FRONTEND_URL}`
  });
}

/**
 * Notification Sortie site → commercial + admin
 */
function notifySortieSite(exp, acteurNom, ts, duree, enRetard) {
  const emoji = enRetard ? "🔴" : "🟢";
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const FRONTEND_URL = frontUrl_();
  let retardText = "";
  if (enRetard) {
    const lienJustif = FRONTEND_URL + "#justificatifs";
    const controleurMention = exp.CONTROLEUR_EMAIL ? mention(exp.CONTROLEUR_EMAIL) : "";
    retardText = `\n⚠️ *Retard de ${duree} min* — justification requise\n👉 ${lienJustif}` +
                 (controleurMention ? `\n📣 ${controleurMention} merci de valider le justificatif.` : "");
  }
  const commercialMention = exp.COMMERCIAL_EMAIL ? mention(exp.COMMERCIAL_EMAIL) : "";

  sendChatMessage({
    text: `${emoji} *Sortie validée* — *${exp.ID}* (${exp.ZONE})\n` +
          `⏱ ${duree} min · 🚗 ${exp.PLAQUE || "—"} · 📄 BL: ${exp.NUMERO_BL || "—"}\n` +
          `Chef de poste : ${acteurNom} à ${heure}` +
          (commercialMention ? `\n📣 ${commercialMention}` : "") +
          retardText
  });

  // Email au commercial et admin
  try {
    const targets = [exp.COMMERCIAL_EMAIL, emailAdmin_()].filter(Boolean);
    const dedup = [...new Set(targets)];
    const statutText = enRetard ? `⚠️ RETARD (${duree} min) — justification requise` : `✅ Dans les délais (${duree} min)`;
    dedup.forEach(to => {
      GmailApp.sendEmail(to,
        `[DMC Livraisons] Sortie validée — ${exp.ID} (${exp.ZONE})`,
        `Sortie du camion enregistrée.\n\nExpédition : ${exp.ID}\nMagasin : ${exp.ZONE}\nPlaque : ${exp.PLAQUE || "—"}\nBL : ${exp.NUMERO_BL || "—"}\nDurée : ${duree} min\nStatut : ${statutText}\n\nChef de poste : ${acteurNom}\n\n— DMC Livraisons`
      );
    });
  } catch(e) {
    console.error("Email sortie error:", e);
  }
}

/**
 * Notification Chat à la sortie showroom (client quitte le showroom avec sa commande)
 */
function notifySortieShowroom(exp, acteurNom, ts, duree, enRetard) {
  const emoji = enRetard ? "🔴" : "🟢";
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const FRONTEND_URL = frontUrl_();
  let retardText = "";
  if (enRetard) {
    const lienJustif = FRONTEND_URL + "#justificatifs";
    const controleurMention = exp.CONTROLEUR_EMAIL ? mention(exp.CONTROLEUR_EMAIL) : "";
    retardText = `\n⚠️ *Retard de ${duree} min* — justification requise\n👉 ${lienJustif}` +
                 (controleurMention ? `\n📣 ${controleurMention} merci de valider le justificatif.` : "");
  }
  const commercialMention = exp.COMMERCIAL_EMAIL ? mention(exp.COMMERCIAL_EMAIL) : "";

  sendChatMessage({
    text: `${emoji} *Sortie showroom validée* — *${exp.ID}* (${exp.ZONE})\n` +
          `⏱ ${duree} min\n` +
          `Agent showroom : ${acteurNom} à ${heure}` +
          (commercialMention ? `\n📣 ${commercialMention}` : "") +
          retardText
  });

  // Email au commercial et admin
  try {
    const targets = [exp.COMMERCIAL_EMAIL, emailAdmin_()].filter(Boolean);
    const dedup = [...new Set(targets)];
    const statutText = enRetard ? `⚠️ RETARD (${duree} min) — justification requise` : `✅ Dans les délais (${duree} min)`;
    dedup.forEach(to => {
      GmailApp.sendEmail(to,
        `[DMC Livraisons] Sortie showroom validée — ${exp.ID} (${exp.ZONE})`,
        `Sortie du client showroom enregistrée.\n\nExpédition : ${exp.ID}\nMagasin : ${exp.ZONE}\nDurée : ${duree} min\nStatut : ${statutText}\n\nAgent showroom : ${acteurNom}\n\n— DMC Livraisons`
      );
    });
  } catch(e) {
    console.error("Email sortie showroom error:", e);
  }
}

function notifyT3(exp, acteurNom, ts, plaque, numeroBL, duree, enRetard) {
  const emoji = enRetard ? "🔴" : "🟢";
  const heure = new Date(ts).toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  const FRONTEND_URL = frontUrl_();
  let retardText = "";
  if (enRetard) {
    const lienJustif = FRONTEND_URL + "#justificatifs";
    // Mentionner le contrôleur pour qu'il valide le justificatif
    const controleurMention = exp.CONTROLEUR_EMAIL ? mention(exp.CONTROLEUR_EMAIL) : "";
    retardText = `\n⚠️ *Retard de ${duree} min* — justification requise\n👉 ${lienJustif}` +
                 (controleurMention ? `\n📣 ${controleurMention} merci de valider le justificatif.` : "");
  }
  // Mentionner le commercial à la sortie (fin de cycle)
  const commercialMention = exp.COMMERCIAL_EMAIL ? mention(exp.COMMERCIAL_EMAIL) : "";
  sendChatMessage({
    text: `${emoji} *Sortie validée* — *${exp.NUM_EXPEDITION}* (${exp.ZONE})\n` +
          `⏱ ${duree} min · 🚗 ${plaque} · 📄 BL: ${numeroBL}\n` +
          `Chef de poste : ${acteurNom} à ${heure}` +
          (commercialMention ? `\n📣 ${commercialMention}` : "") +
          retardText
  });
}

function testWebhook() {
  sendChatMessage({ text: "🔔 *DMC Livraisons* — Test webhook OK ✅" });
  return { ok: true };
}

// ─── DÉMO FLOTTE INTERNE — données réalistes pour présentation ───────────────

/**
 * Insère 12 commandes flotte interne couvrant tous les scénarios :
 *   - Livraisons OK conformes
 *   - Retards date prévue
 *   - LOI 10h (départ après 10h)
 *   - Non-conformités sans justificatif (à traiter par chef flotte)
 *   - Planifiées non commencées
 *   - En chargement
 *   - Partielles, non livrées, récupérées
 *
 * Chaque ligne a un préfixe DEMO- pour pouvoir être supprimée via clearFlotteDemo().
 * Pour ré-injecter par-dessus existant : passer ?force=true
 */
function seedFlotteDemo(params) {
  const PREFIX = "DEMO-";
  const force = params && (params.force === true || params.force === "true");

  const shCmd = getSheet("COMMANDES");
  const shExp = getSheet("EXPEDITIONS");
  const shSuivi = getSheet("SUIVI_LIVRAISON_INTERNE");

  // Détecter données démo existantes
  const cmdsExisting = sheetToObjects(shCmd, COL_CMD);
  const alreadyDemo = cmdsExisting.filter(c =>
    String(c.NUM_CMD_NAV || "").indexOf(PREFIX) === 0
  );
  if (alreadyDemo.length > 0 && !force) {
    return {
      ok: false,
      error: "Données démo déjà présentes (" + alreadyDemo.length + " commandes). Appelle clearFlotteDemo d'abord, ou passe ?force=true.",
    };
  }
  if (alreadyDemo.length > 0 && force) {
    clearFlotteDemo();
  }

  // Sources : chauffeurs, clients whitelist, motifs flotte
  const chauffeurs = sheetToObjects(getSheet("FLOTTE_CHAUFFEURS"), COL_FLOTTE_CHAUFFEURS)
    .filter(c => c.ACTIF === true || String(c.ACTIF).toUpperCase() === "TRUE");

  const clientsWhitelist = sheetToObjects(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE)
    .filter(c =>
      c.NOM_CLIENT_NAV &&
      (c.AUTORISE === true || String(c.AUTORISE).toLowerCase() === "oui")
    );

  const clientPool = clientsWhitelist.length > 0
    ? clientsWhitelist.slice(0, 12).map(c => c.NOM_CLIENT_NAV)
    : ["SOCOCIM", "DANGOTE", "AGROLINE", "ARCHI DESIGN", "AREZKI", "ICS MBAO",
       "AUCHAN", "ACT SENEGAL", "AMS SENEGAL", "A.C.C SENEGAL", "AFRICA GLOBAL LOGISTIQUE", "SENICO"];

  const magasinsPool = [
    { label: "Parc Dakar",          email: "livraison.parc.dkr@dmcsen.com",        site: "Dakar" },
    { label: "Parc Diamniadio",     email: "livraison.parc.diamniadio@dmcsen.com", site: "Diamniadio" },
    { label: "Showroom Dakar",      email: "comptoir.dkr@dmcsen.com",              site: "Dakar" },
    { label: "Showroom Diamniadio", email: "comptoir.diam@dmcsen.com",             site: "Diamniadio" },
    { label: "Dépôt Dakar",         email: "depot_quincaillerie_mco1@dmcsen.com",  site: "Dakar" },
    { label: "Dépôt Diamniadio",    email: "depot.diamniadio@dmcsen.com",          site: "Diamniadio" },
  ];

  // Helper : timestamp ISO avec offset en jours + heure/minute Dakar
  function ts(daysOffset, hour, minute) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    d.setHours(hour, minute || 0, 0, 0);
    return d.toISOString();
  }
  // Helper : date YYYY-MM-DD avec offset
  function dateStr(daysOffset) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    return Utilities.formatDate(d, "Africa/Dakar", "yyyy-MM-dd");
  }

  // Pick chauffeur cyclique (si dispo)
  function pickChauffeur(i) {
    if (chauffeurs.length === 0) return null;
    return chauffeurs[i % chauffeurs.length];
  }

  // 12 scénarios variés ─────────────────────────────────────────────────────────
  const scenarios = [
    // 1 — Livré dans les temps (conforme)
    { client: clientPool[0], magasin: magasinsPool[0], chauffeurIdx: 0,
      t0:        ts(-7, 14, 30),
      datePrevue: dateStr(-6),
      tEntree:   ts(-6, 8, 30),
      tCharge:   ts(-6, 8, 45),
      tSortie:   ts(-6, 9, 30),
      statut: "sortie", etat: "livre", motif: "", commentaire: "", confirmeNav: true },

    // 2 — Livré conforme avec NAV confirmé
    { client: clientPool[1], magasin: magasinsPool[1], chauffeurIdx: 1,
      t0:        ts(-6, 13, 15),
      datePrevue: dateStr(-5),
      tEntree:   ts(-5, 8, 45),
      tCharge:   ts(-5, 9, 10),
      tSortie:   ts(-5, 9, 50),
      statut: "sortie", etat: "livre", motif: "", commentaire: "", confirmeNav: true },

    // 3 — Retard sur la date prévue (livré le lendemain)
    { client: clientPool[2], magasin: magasinsPool[2], chauffeurIdx: 2,
      t0:        ts(-5, 15, 0),
      datePrevue: dateStr(-4),
      tEntree:   ts(-3, 9, 0),
      tCharge:   ts(-3, 9, 20),
      tSortie:   ts(-3, 9, 45),
      statut: "sortie", etat: "livre",
      motif: "ATT TRANSFERT",
      commentaire: "Camion mobilisé sur un transfert urgent la veille, livraison reportée au lendemain.",
      confirmeNav: false },

    // 4 — LOI 10h (départ après 10h)
    { client: clientPool[3], magasin: magasinsPool[3], chauffeurIdx: 3,
      t0:        ts(-4, 14, 0),
      datePrevue: dateStr(-3),
      tEntree:   ts(-3, 9, 30),
      tCharge:   ts(-3, 10, 30),
      tSortie:   ts(-3, 11, 15),
      statut: "sortie", etat: "livre",
      motif: "LOI 10H",
      commentaire: "Forte affluence au showroom + embouteillage à la sortie de Diamniadio.",
      confirmeNav: true },

    // 5 — Non-conforme NON justifiée (à traiter par chef flotte)
    { client: clientPool[4], magasin: magasinsPool[4], chauffeurIdx: 4,
      t0:        ts(-3, 14, 0),
      datePrevue: dateStr(-2),
      tEntree:   ts(-1, 11, 0),
      tCharge:   ts(-1, 11, 30),
      tSortie:   ts(-1, 12, 30),
      statut: "sortie", etat: "livre",
      motif: "", commentaire: "", confirmeNav: false },

    // 6 — Livraison partielle
    { client: clientPool[5], magasin: magasinsPool[0], chauffeurIdx: 5,
      t0:        ts(-3, 13, 0),
      datePrevue: dateStr(-2),
      tEntree:   ts(-2, 8, 30),
      tCharge:   ts(-2, 9, 0),
      tSortie:   ts(-2, 9, 40),
      statut: "sortie", etat: "partiel",
      motif: "MATERIEL SHOWROOM",
      commentaire: "2 palettes endommagées au chargement, reste à livrer.",
      raisonNonLivre: "2 palettes en attente de remplacement",
      confirmeNav: true },

    // 7 — Non livré (client absent)
    { client: clientPool[6], magasin: magasinsPool[3], chauffeurIdx: 6,
      t0:        ts(-2, 15, 0),
      datePrevue: dateStr(-1),
      tEntree:   ts(-1, 9, 0),
      tCharge:   ts(-1, 9, 30),
      tSortie:   ts(-1, 9, 45),
      statut: "sortie", etat: "non_livre",
      motif: "ATT CLIENT",
      commentaire: "Client absent malgré rendez-vous, camion rentré chargé.",
      raisonNonLivre: "Personne sur place pour réceptionner",
      confirmeNav: false },

    // 8 — En chargement (aujourd'hui, en cours)
    { client: clientPool[7], magasin: magasinsPool[0], chauffeurIdx: 7,
      t0:        ts(-1, 14, 0),
      datePrevue: dateStr(0),
      tEntree:   ts(0, 8, 0),
      tCharge:   ts(0, 9, 15),
      tSortie:   null,
      statut: "en_chargement", etat: "en_attente",
      motif: "", commentaire: "", confirmeNav: false },

    // 9 — Planifiée pour demain (créée ce matin)
    { client: clientPool[8], magasin: magasinsPool[1], chauffeurIdx: null,
      t0:        ts(0, 10, 0),
      datePrevue: dateStr(1),
      tEntree:   null, tCharge: null, tSortie: null,
      statut: "en_attente", etat: "en_attente",
      motif: "", commentaire: "", confirmeNav: false },

    // 10 — Planifiée pour après-demain (créée hier après-midi)
    { client: clientPool[9], magasin: magasinsPool[2], chauffeurIdx: null,
      t0:        ts(-1, 17, 30),
      datePrevue: dateStr(1),
      tEntree:   null, tCharge: null, tSortie: null,
      statut: "en_attente", etat: "en_attente",
      motif: "", commentaire: "", confirmeNav: false },

    // 11 — Livré + NAV confirmé (vue propre pour démo KPI confirmé)
    { client: clientPool[10], magasin: magasinsPool[1], chauffeurIdx: 1,
      t0:        ts(-1, 13, 0),
      datePrevue: dateStr(0),
      tEntree:   ts(0, 8, 0),
      tCharge:   ts(0, 8, 30),
      tSortie:   ts(0, 9, 10),
      statut: "sortie", etat: "livre",
      motif: "", commentaire: "", confirmeNav: true },

    // 12 — Récupéré (client est venu chercher en propre)
    { client: clientPool[11], magasin: magasinsPool[2], chauffeurIdx: null,
      t0:        ts(-2, 14, 0),
      datePrevue: dateStr(-1),
      tEntree:   null, tCharge: null, tSortie: null,
      statut: "annulee", etat: "recupere",
      motif: "", commentaire: "Client est venu lui-même récupérer la marchandise.",
      confirmeNav: false },

    // 13 — Livré OK il y a 2 semaines (peuple l'agenda mois précédent)
    { client: clientPool[0], magasin: magasinsPool[1], chauffeurIdx: 0,
      t0:        ts(-15, 14, 0),
      datePrevue: dateStr(-14),
      tEntree:   ts(-14, 8, 15),
      tCharge:   ts(-14, 8, 50),
      tSortie:   ts(-14, 9, 25),
      statut: "sortie", etat: "livre",
      motif: "", commentaire: "", confirmeNav: true },

    // 14 — Livré OK il y a 12 jours
    { client: clientPool[3], magasin: magasinsPool[0], chauffeurIdx: 2,
      t0:        ts(-12, 13, 30),
      datePrevue: dateStr(-11),
      tEntree:   ts(-11, 8, 30),
      tCharge:   ts(-11, 9, 0),
      tSortie:   ts(-11, 9, 40),
      statut: "sortie", etat: "livre",
      motif: "", commentaire: "", confirmeNav: true },

    // 15 — LOI 10h il y a 10 jours
    { client: clientPool[5], magasin: magasinsPool[3], chauffeurIdx: 3,
      t0:        ts(-10, 14, 0),
      datePrevue: dateStr(-9),
      tEntree:   ts(-9, 9, 45),
      tCharge:   ts(-9, 10, 15),
      tSortie:   ts(-9, 11, 0),
      statut: "sortie", etat: "livre",
      motif: "LOI 10H, RETARD VALIDATION DOCUMENTS",
      commentaire: "Documents bloqués au showroom le matin, départ retardé.",
      confirmeNav: true },

    // 16 — Livré il y a 9 jours conforme
    { client: clientPool[7], magasin: magasinsPool[2], chauffeurIdx: 5,
      t0:        ts(-9, 13, 0),
      datePrevue: dateStr(-8),
      tEntree:   ts(-8, 8, 30),
      tCharge:   ts(-8, 8, 55),
      tSortie:   ts(-8, 9, 30),
      statut: "sortie", etat: "livre",
      motif: "", commentaire: "", confirmeNav: false },

    // 17 — Planifiée pour dans 3 jours
    { client: clientPool[2], magasin: magasinsPool[5], chauffeurIdx: null,
      t0:        ts(0, 15, 30),
      datePrevue: dateStr(3),
      tEntree:   null, tCharge: null, tSortie: null,
      statut: "en_attente", etat: "en_attente",
      motif: "", commentaire: "", confirmeNav: false },

    // 18 — Planifiée pour dans 5 jours
    { client: clientPool[4], magasin: magasinsPool[4], chauffeurIdx: null,
      t0:        ts(0, 9, 45),
      datePrevue: dateStr(5),
      tEntree:   null, tCharge: null, tSortie: null,
      statut: "en_attente", etat: "en_attente",
      motif: "", commentaire: "", confirmeNav: false },

    // 19 — Planifiée pour dans 7 jours
    { client: clientPool[6], magasin: magasinsPool[0], chauffeurIdx: null,
      t0:        ts(-1, 11, 0),
      datePrevue: dateStr(7),
      tEntree:   null, tCharge: null, tSortie: null,
      statut: "en_attente", etat: "en_attente",
      motif: "", commentaire: "", confirmeNav: false },

    // 20 — Livré il y a 6 jours OK
    { client: clientPool[9], magasin: magasinsPool[1], chauffeurIdx: 6,
      t0:        ts(-6, 14, 30),
      datePrevue: dateStr(-5),
      tEntree:   ts(-5, 8, 15),
      tCharge:   ts(-5, 8, 35),
      tSortie:   ts(-5, 9, 0),
      statut: "sortie", etat: "livre",
      motif: "", commentaire: "", confirmeNav: true },
  ];

  let created = 0;
  scenarios.forEach((s, idx) => {
    const cmdId = "DEMO_C_" + String(idx + 1).padStart(2, "0");
    const expId = "DEMO_E_" + String(idx + 1).padStart(2, "0");
    const numCmdNav = PREFIX + "CV-MC" + (250000 + idx + 1);
    const codeRetrait = String(1000 + idx + 1);
    const chauffeur = s.chauffeurIdx !== null ? pickChauffeur(s.chauffeurIdx) : null;

    // 1. Insertion COMMANDES
    shCmd.appendRow([
      cmdId, numCmdNav, s.magasin.site, "fadell.bazzouni@dmcsen.com",
      s.t0, "", s.statut === "annulee" ? "annulee" : (s.tSortie ? "terminee" : "en_cours"),
      s.t0, s.client,
    ]);

    // 2. Insertion EXPEDITIONS (33 colonnes)
    shExp.appendRow([
      expId, cmdId, expId, s.magasin.label,
      s.t0, s.tEntree || "", "",                   // T0, TEntreeSite, TArriveeGuichet
      "", "", s.tCharge || "", s.tSortie || "",    // T1, T2, TChargementFini, TSortieSite
      s.statut, "", "",                            // Statut, MotifRetard, CommentaireRetard (legacy)
      chauffeur ? chauffeur.PLAQUE : "",
      chauffeur ? chauffeur.NOM : "",
      "", "",                                      // NumeroBL, PhotoChargement
      "", s.statut !== "en_attente" ? "fadell.bazzouni@dmcsen.com" : "",
      s.t0,
      "", "", "",                                  // ValidationControleur, ControleurEmail, CommentaireControleur
      "", codeRetrait,
      "Fadel Bazzouni",                            // NomActeurCommercial
      chauffeur ? chauffeur.NOM : "", "",
      // Flotte
      "interne", s.datePrevue, chauffeur ? chauffeur.ID : "", !!s.confirmeNav,
    ]);

    // 3. Insertion SUIVI_LIVRAISON_INTERNE
    shSuivi.appendRow([
      genId(), expId, s.datePrevue,
      s.tSortie ? s.tSortie.slice(0, 10) : "",
      s.tSortie && s.tSortie.slice(0, 10) <= s.datePrevue ? "ok" : (s.tSortie ? "retard" : ""),
      s.motif || "", s.commentaire || "",
      chauffeur ? chauffeur.ID : "", chauffeur ? chauffeur.PLAQUE : "",
      s.etat || "en_attente", s.raisonNonLivre || "", "",
      !!s.confirmeNav,
      s.confirmeNav ? (s.tSortie || s.t0).slice(0, 10) : "",
    ]);

    // 4. Quelques événements pour avoir un historique cohérent
    addEvenement(expId, "T0", "fadell.bazzouni@dmcsen.com", "Fadel Bazzouni", s.t0, "[DÉMO] Instruction de préparation");
    if (s.tEntree)  addEvenement(expId, "ENTREE_SITE", "postdegarde@dmcsen.com", "Poste de garde", s.tEntree, "[DÉMO] Entrée site");
    if (s.tCharge)  addEvenement(expId, "SAISIE_CODE", "responsable@dmcsen.com", "Responsable magasin", s.tCharge, "[DÉMO] Code livraison validé");
    if (s.tSortie)  addEvenement(expId, "SORTIE_SITE", "postdegarde@dmcsen.com", "Poste de garde", s.tSortie, "[DÉMO] Sortie validée");

    created++;
  });

  return {
    ok: true,
    created,
    chauffeursUtilises: chauffeurs.length,
    clientsUtilises: clientPool.length,
    message: "Données démo injectées. Cherche le préfixe 'DEMO-' dans les commandes. Pour nettoyer : appelle clearFlotteDemo.",
  };
}

/**
 * Supprime toutes les données démo (numCmdNav commençant par "DEMO-").
 * Nettoie COMMANDES, EXPEDITIONS, SUIVI_LIVRAISON_INTERNE et EVENEMENTS associés.
 */
function clearFlotteDemo() {
  const PREFIX = "DEMO-";
  let total = 0;

  // 1. Trouver les cmdIds démo dans COMMANDES
  const shCmd = getSheet("COMMANDES");
  const cmdData = shCmd.getDataRange().getValues();
  const cmdIdsDemo = [];
  // On parcourt de la fin vers le début pour pouvoir deleteRow sans décaler
  for (let i = cmdData.length - 1; i >= 1; i--) {
    const nav = String(cmdData[i][COL_CMD.NUM_CMD_NAV - 1] || "");
    if (nav.indexOf(PREFIX) === 0) {
      cmdIdsDemo.push(String(cmdData[i][COL_CMD.ID - 1]));
      shCmd.deleteRow(i + 1);
      total++;
    }
  }

  // 2. Supprimer EXPEDITIONS liées
  const shExp = getSheet("EXPEDITIONS");
  const expData = shExp.getDataRange().getValues();
  const expIdsDemo = [];
  for (let i = expData.length - 1; i >= 1; i--) {
    const cmdId = String(expData[i][COL_EXP.CMD_ID - 1]);
    if (cmdIdsDemo.indexOf(cmdId) !== -1) {
      expIdsDemo.push(String(expData[i][COL_EXP.ID - 1]));
      shExp.deleteRow(i + 1);
    }
  }

  // 3. Supprimer SUIVI_LIVRAISON_INTERNE liés
  const shSuivi = getSheet("SUIVI_LIVRAISON_INTERNE");
  const suiviData = shSuivi.getDataRange().getValues();
  for (let i = suiviData.length - 1; i >= 1; i--) {
    if (expIdsDemo.indexOf(String(suiviData[i][COL_SUIVI_FLOTTE.EXP_ID - 1])) !== -1) {
      shSuivi.deleteRow(i + 1);
    }
  }

  // 4. Supprimer EVENEMENTS liés
  const shEvt = getSheet("EVENEMENTS");
  const evtData = shEvt.getDataRange().getValues();
  for (let i = evtData.length - 1; i >= 1; i--) {
    if (expIdsDemo.indexOf(String(evtData[i][COL_EVT.EXP_ID - 1])) !== -1) {
      shEvt.deleteRow(i + 1);
    }
  }

  return { ok: true, commandesSupprimees: total, expeditionsSupprimees: expIdsDemo.length };
}

// ─── MODULE FLOTTE INTERNE — Endpoints CRUD ────────────────────────────────────

// ── Chauffeurs ─────────────────────────────────────────────────────────────────

// Chauffeur « virtuel » : livraison confiée à un prestataire / livreur extérieur à DMC.
// Pas de ligne dans FLOTTE_CHAUFFEURS : la plaque est saisie librement à chaque attribution.
const CHAUFFEUR_EXTERNE_ID = "EXTERNE";
const CHAUFFEUR_EXTERNE_NOM = "Chauffeur / Livreur Externe";

function getChauffeursFlotte(params) {
  const sh = getSheet("FLOTTE_CHAUFFEURS");
  let list = sheetToObjects(sh, COL_FLOTTE_CHAUFFEURS);
  if (params && params.actifsOnly) list = list.filter(c => c.ACTIF === true || c.ACTIF === "TRUE" || c.ACTIF === "Oui");
  return list.map(c => ({
    id: c.ID, nom: c.NOM, plaque: c.PLAQUE, site: c.SITE,
    telephone: c.TELEPHONE, actif: c.ACTIF,
    email: c.EMAIL || "", codeGps: c.CODE_GPS || "",
  }));
}

function addChauffeurFlotte(params) {
  const { nom, plaque, site, telephone, email } = params;
  if (!nom || !plaque) throw new Error("Nom et plaque obligatoires");
  chauffeurPreparerFeuilles_();
  const sh = getSheet("FLOTTE_CHAUFFEURS");
  sh.appendRow([genId(), nom, plaque, site || "", telephone || "", true, String(email || "").trim().toLowerCase(), ""]);
  chauffeursCodes_(); // attribue le code GPS
  return { ok: true };
}

function updateChauffeurFlotte(params) {
  const { id, nom, plaque, site, telephone, actif, email } = params;
  if (!id) throw new Error("ID requis");
  chauffeurPreparerFeuilles_();
  const sh = getSheet("FLOTTE_CHAUFFEURS");
  const row = findRow(sh, COL_FLOTTE_CHAUFFEURS.ID, id);
  if (row < 0) throw new Error("Chauffeur introuvable");
  if (nom !== undefined)       sh.getRange(row, COL_FLOTTE_CHAUFFEURS.NOM).setValue(nom);
  if (plaque !== undefined)    sh.getRange(row, COL_FLOTTE_CHAUFFEURS.PLAQUE).setValue(plaque);
  if (site !== undefined)      sh.getRange(row, COL_FLOTTE_CHAUFFEURS.SITE).setValue(site);
  if (telephone !== undefined) sh.getRange(row, COL_FLOTTE_CHAUFFEURS.TELEPHONE).setValue(telephone);
  if (email !== undefined)     sh.getRange(row, COL_FLOTTE_CHAUFFEURS.EMAIL).setValue(String(email || "").trim().toLowerCase());
  if (actif !== undefined)     sh.getRange(row, COL_FLOTTE_CHAUFFEURS.ACTIF).setValue(actif === "true" || actif === true);
  return { ok: true };
}

function deleteChauffeurFlotte(params) {
  const { id } = params;
  if (!id) throw new Error("ID requis");
  const sh = getSheet("FLOTTE_CHAUFFEURS");
  const row = findRow(sh, COL_FLOTTE_CHAUFFEURS.ID, id);
  if (row < 0) throw new Error("Chauffeur introuvable");
  sh.deleteRow(row);
  return { ok: true };
}

// ── Clients livraison interne (whitelist) ──────────────────────────────────────

function getClientsInterne(params) {
  const sh = getSheet("CLIENTS_LIVRAISON_INTERNE");
  let list = sheetToObjects(sh, COL_CLIENTS_INTERNE);
  if (params && params.actifsOnly) list = list.filter(c => c.ACTIF === true || c.ACTIF === "TRUE" || c.ACTIF === "Oui");
  // Sheets renvoie parfois des nombres (codes clients numériques) au lieu de strings.
  // On normalise systématiquement en string pour éviter les .trim() qui plantent.
  const s = (v) => v === null || v === undefined ? "" : String(v);
  return list.map(c => ({
    id: s(c.ID),
    codeClient: s(c.CODE_CLIENT),
    nomClient: s(c.NOM_CLIENT_NAV),
    codeCommercial: s(c.CODE_COMMERCIAL),
    autorise: c.AUTORISE === true || s(c.AUTORISE).toLowerCase() === "oui",
    autoriseException: c.AUTORISE_EXCEPTION === true || s(c.AUTORISE_EXCEPTION).toLowerCase() === "x" || s(c.AUTORISE_EXCEPTION).toLowerCase() === "oui",
    lieuLivraison: s(c.LIEU_LIVRAISON),
    contact: s(c.CONTACT),
    telephone: s(c.TELEPHONE),
    email: s(c.EMAIL),
    demandeDecharg: c.DEMANDE_DECHARG === true || s(c.DEMANDE_DECHARG).toLowerCase() === "oui",
    demandeLivraison: c.DEMANDE_LIVRAISON === true || s(c.DEMANDE_LIVRAISON).toLowerCase() === "oui",
    commentaire: s(c.COMMENTAIRE),
    actif: c.ACTIF === true || s(c.ACTIF).toUpperCase() === "TRUE",
  }));
}

function addClientInterne(params) {
  const { codeClient, nomClient, codeCommercial, autorise, autoriseException,
          lieuLivraison, contact, telephone, email,
          demandeDecharg, demandeLivraison, commentaire } = params;
  if (!nomClient) throw new Error("Nom client obligatoire");
  const sh = getSheet("CLIENTS_LIVRAISON_INTERNE");
  sh.appendRow([
    genId(),
    codeClient || "", nomClient, codeCommercial || "",
    autorise === true || autorise === "true" || autorise === "oui",
    autoriseException === true || autoriseException === "true" || autoriseException === "oui",
    lieuLivraison || "", contact || "", telephone || "", email || "",
    demandeDecharg === true || demandeDecharg === "true" || demandeDecharg === "oui",
    demandeLivraison === true || demandeLivraison === "true" || demandeLivraison === "oui",
    commentaire || "", true,
  ]);
  return { ok: true };
}

function updateClientInterne(params) {
  const { id } = params;
  if (!id) throw new Error("ID requis");
  const sh = getSheet("CLIENTS_LIVRAISON_INTERNE");
  const row = findRow(sh, COL_CLIENTS_INTERNE.ID, id);
  if (row < 0) throw new Error("Client introuvable");
  const SET = (key, col) => {
    if (params[key] !== undefined) sh.getRange(row, col).setValue(params[key]);
  };
  SET("codeClient",        COL_CLIENTS_INTERNE.CODE_CLIENT);
  SET("nomClient",         COL_CLIENTS_INTERNE.NOM_CLIENT_NAV);
  SET("codeCommercial",    COL_CLIENTS_INTERNE.CODE_COMMERCIAL);
  SET("autorise",          COL_CLIENTS_INTERNE.AUTORISE);
  SET("autoriseException", COL_CLIENTS_INTERNE.AUTORISE_EXCEPTION);
  SET("lieuLivraison",     COL_CLIENTS_INTERNE.LIEU_LIVRAISON);
  SET("contact",           COL_CLIENTS_INTERNE.CONTACT);
  SET("telephone",         COL_CLIENTS_INTERNE.TELEPHONE);
  SET("email",             COL_CLIENTS_INTERNE.EMAIL);
  SET("demandeDecharg",    COL_CLIENTS_INTERNE.DEMANDE_DECHARG);
  SET("demandeLivraison",  COL_CLIENTS_INTERNE.DEMANDE_LIVRAISON);
  SET("commentaire",       COL_CLIENTS_INTERNE.COMMENTAIRE);
  SET("actif",             COL_CLIENTS_INTERNE.ACTIF);
  return { ok: true };
}

function deleteClientInterne(params) {
  const { id } = params;
  if (!id) throw new Error("ID requis");
  const sh = getSheet("CLIENTS_LIVRAISON_INTERNE");
  const row = findRow(sh, COL_CLIENTS_INTERNE.ID, id);
  if (row < 0) throw new Error("Client introuvable");
  sh.deleteRow(row);
  return { ok: true };
}

/**
 * Vérifie si un client (par nom) est autorisé pour la livraison interne.
 * Retourne { autorise, exception, raison } pour permettre au frontend
 * d'afficher un message clair au commercial.
 */
function verifierClientAutorise(params) {
  const nom = (params.nomClient || "").trim().toLowerCase();
  if (!nom) return { autorise: false, exception: false, raison: "Nom client manquant" };
  const sh = getSheet("CLIENTS_LIVRAISON_INTERNE");
  const list = sheetToObjects(sh, COL_CLIENTS_INTERNE);
  const found = list.find(c => String(c.NOM_CLIENT_NAV || "").trim().toLowerCase() === nom && (c.ACTIF === true || c.ACTIF === "TRUE" || c.ACTIF === "Oui"));
  if (!found) return { autorise: false, exception: false, raison: "Client absent de la whitelist livraison interne" };
  const autorise = found.AUTORISE === true || String(found.AUTORISE).toLowerCase() === "oui";
  const exception = found.AUTORISE_EXCEPTION === true || String(found.AUTORISE_EXCEPTION).toLowerCase() === "x" || String(found.AUTORISE_EXCEPTION).toLowerCase() === "oui";
  return { autorise, exception, raison: autorise ? "Autorisé" : (exception ? "Autorisé en exception seulement" : "Non autorisé") };
}

// ── Motifs flotte ──────────────────────────────────────────────────────────────

function getMotifsFlotte() {
  const sh = getSheet("MOTIFS_RETARD_FLOTTE");
  return sheetToObjects(sh, COL_MOTIFS_FLOTTE)
    .filter(m => m.ACTIF === true || m.ACTIF === "TRUE" || m.ACTIF === "Oui")
    .map(m => ({ id: m.ID, libelle: m.LIBELLE, categorie: m.CATEGORIE }));
}

function addMotifFlotte(params) {
  const { libelle, categorie } = params;
  if (!libelle) throw new Error("Libelle requis");
  const sh = getSheet("MOTIFS_RETARD_FLOTTE");
  sh.appendRow([genId(), libelle, categorie || "autre", true]);
  return { ok: true };
}

function updateMotifFlotte(params) {
  const { id, libelle, categorie, actif } = params;
  if (!id) throw new Error("ID requis");
  const sh = getSheet("MOTIFS_RETARD_FLOTTE");
  const row = findRow(sh, COL_MOTIFS_FLOTTE.ID, id);
  if (row < 0) throw new Error("Motif flotte introuvable");
  if (libelle !== undefined)   sh.getRange(row, COL_MOTIFS_FLOTTE.LIBELLE).setValue(libelle);
  if (categorie !== undefined) sh.getRange(row, COL_MOTIFS_FLOTTE.CATEGORIE).setValue(categorie);
  if (actif !== undefined)     sh.getRange(row, COL_MOTIFS_FLOTTE.ACTIF).setValue(actif === "true" || actif === true);
  return { ok: true };
}

function deleteMotifFlotte(params) {
  const { id } = params;
  if (!id) throw new Error("ID requis");
  const sh = getSheet("MOTIFS_RETARD_FLOTTE");
  const row = findRow(sh, COL_MOTIFS_FLOTTE.ID, id);
  if (row < 0) throw new Error("Motif flotte introuvable");
  sh.deleteRow(row);
  return { ok: true };
}

// ─── MODULE FLOTTE — Livraisons enrichies et KPI ──────────────────────────────

/**
 * Retourne les livraisons flotte interne enrichies (expédition + suivi + chauffeur).
 * Filtres : dateDebut, dateFin (sur T0), chauffeurId, statut, conformite, etat.
 */
function getLivraisonsFlotte(params) {
  const shExp = getSheet("EXPEDITIONS");
  const shSuivi = getSheet("SUIVI_LIVRAISON_INTERNE");
  const shCmd = getSheet("COMMANDES");
  const shCha = getSheet("FLOTTE_CHAUFFEURS");

  const exps = sheetToObjects(shExp, COL_EXP).filter(e => e.MODE_LIVRAISON === "interne");
  const suivis = sheetToObjects(shSuivi, COL_SUIVI_FLOTTE);
  const cmds = sheetToObjects(shCmd, COL_CMD);
  const chauffeurs = sheetToObjects(shCha, COL_FLOTTE_CHAUFFEURS);

  // Index pour join rapide
  const suiviByExp = {};
  suivis.forEach(s => { suiviByExp[s.EXP_ID] = s; });
  const cmdById = {};
  cmds.forEach(c => { cmdById[c.ID] = c; });
  const chauffeurById = {};
  chauffeurs.forEach(c => { chauffeurById[c.ID] = c; });

  let filtered = exps;
  // enAttente : toutes les livraisons pas encore soldées, quelle que soit leur date d'inscription
  const toutesEnAttente = !!(params && (params.enAttente === true || String(params.enAttente) === "true"));
  if (!toutesEnAttente && params && params.dateDebut && params.dateFin) {
    filtered = filtered.filter(e => {
      if (!e.T0) return false;
      const d = String(e.T0).slice(0, 10);
      return d >= params.dateDebut && d <= params.dateFin;
    });
  }
  if (params && params.site) filtered = filtered.filter(e => zoneToSite(e.ZONE) === params.site);
  if (params && params.magasin) {
    const catMag = ncCategorieZone_(params.magasin);
    filtered = filtered.filter(e => ncCategorieZone_(e.ZONE) === catMag);
  }
  if (params && params.chauffeurId) filtered = filtered.filter(e => e.CHAUFFEUR_FLOTTE_ID === params.chauffeurId);
  if (params && params.statut) filtered = filtered.filter(e => e.STATUT === params.statut);

  const departsIris = irisDepartsConnus_();
  const results = filtered.map(e => {
    const cmd = cmdById[e.CMD_ID] || {};
    const suivi = suiviByExp[e.ID] || {};
    const chauffeur = e.CHAUFFEUR_FLOTTE_ID ? chauffeurById[e.CHAUFFEUR_FLOTTE_ID] : null;

    // Date réelle : saisie par le responsable des chauffeurs, sinon sortie du site
    const dateSaisie = toIsoDate_(suivi.DATE_REELLE);
    const dateReelle = dateSaisie || (e.T_SORTIE_SITE ? String(e.T_SORTIE_SITE).slice(0, 10) : null);
    const datePrevue = toIsoDate_(e.DATE_LIVRAISON_PREVUE) || null;
    const conformite = dateReelle && datePrevue
      ? (dateReelle <= datePrevue ? "ok" : "retard")
      : null;

    // LOI 10H : départ effectif après 10h00 (heure locale Dakar) le jour de la livraison
    let loi10h = false;
    let heureSortieSite = "";
    if (e.T_SORTIE_SITE) {
      heureSortieSite = Utilities.formatDate(new Date(e.T_SORTIE_SITE), "Africa/Dakar", "HH:mm");
      loi10h = parseInt(heureSortieSite.slice(0, 2), 10) >= 10;
    }
    // Heure de départ réelle donnée par IRIS (balise GPS) : elle remplace la sortie du site quand elle existe
    let heureDepartIris = "";
    const plaqueDepart = irisPlaque_(suivi.PLAQUE || e.PLAQUE);
    const jourDepart = dateReelle || (e.T0 ? String(e.T0).slice(0, 10) : "");
    if (plaqueDepart && jourDepart && departsIris[jourDepart + "|" + plaqueDepart]) {
      heureDepartIris = departsIris[jourDepart + "|" + plaqueDepart];
      loi10h = parseInt(heureDepartIris.slice(0, 2), 10) >= 10;
    }
    // Heure d'inscription (coupure 16h)
    let inscriptionAvant16h = null, heureInscription = "";
    if (e.T0) {
      heureInscription = Utilities.formatDate(new Date(e.T0), "Africa/Dakar", "HH:mm");
      inscriptionAvant16h = parseInt(heureInscription.slice(0, 2), 10) < 16;
    }

    return {
      // Identité expédition
      id: e.ID, cmdId: e.CMD_ID, numCmdNav: cmd.NUM_CMD_NAV || "",
      nomClient: cmd.NOM_CLIENT || "",
      commercialEmail: cmd.COMMERCIAL_EMAIL || "",
      commercialNom: e.NOM_ACTEUR_COMMERCIAL || "",
      zone: e.ZONE, statut: e.STATUT,
      // Jalons clés
      t0: e.T0 || null, tEntreeSite: e.T_ENTREE_SITE || null, tSortieSite: e.T_SORTIE_SITE || null,
      heureInscription, inscriptionAvant16h, heureSortieSite,
      // Flotte
      modeLivraison: e.MODE_LIVRAISON,
      urgent: e.URGENT === true || String(e.URGENT).toUpperCase() === "TRUE",
      attenteMotif: attenteMotifDe_(e), attenteLibelle: ATTENTE_MOTIFS[attenteMotifDe_(e)] || "",   // non programmée : pas de date prévue
      contactNom: e.CONTACT_NOM ? String(e.CONTACT_NOM) : "", contactTel: e.CONTACT_TEL ? String(e.CONTACT_TEL) : "",   // contact donné par le commercial
      commentaireLivraison: e.COMMENTAIRE_LIVRAISON ? String(e.COMMENTAIRE_LIVRAISON) : "",
      dateLivraisonPrevue: datePrevue,
      dateLivraisonReelle: dateReelle,
      conformite,                            // "ok" | "retard" | null (pas encore livré)
      loi10h,                                // true si départ ≥ 10h
      heureDepartIris,                       // heure de départ réelle (balise IRIS), vide si non connue
      sourceDepart: heureDepartIris ? "iris" : "sortie_site",
      confirmeNav: e.CONFIRME_NAV === true || String(e.CONFIRME_NAV).toUpperCase() === "TRUE",
      // Suivi (édité par responsable flotte)
      motifRetard: suivi.MOTIF_RETARD || e.MOTIF_RETARD || "",
      commentaire: suivi.COMMENTAIRE || "",
      etat: suivi.ETAT || "en_attente",      // en_attente | livre | partiel | non_livre | recupere
      raisonNonLivre: suivi.RAISON_NON_LIVRE || "",
      problemeLivraison: suivi.PROBLEME_LIVRAISON || "",
      prepareVeille: suivi.PREPARE_VEILLE || "",                       // "PREPARER" | "NON PREPARER" | ""
      typeMouvement: suivi.TYPE_MOUVEMENT || "livraison",              // livraison | transfert | retour
      attributionValidee: suivi.ATTRIBUTION_VALIDEE === true || String(suivi.ATTRIBUTION_VALIDEE).toUpperCase() === "TRUE",
      dateReelleSaisie: dateSaisie || null,
      // Chauffeur assigné
      chauffeurId: e.CHAUFFEUR_FLOTTE_ID || "",
      chauffeurNom: chauffeur ? chauffeur.NOM : (e.CHAUFFEUR || ""),
      // Le véhicule est indépendant du chauffeur : plaque choisie > plaque habituelle du chauffeur
      chauffeurPlaque: suivi.PLAQUE || (chauffeur ? chauffeur.PLAQUE : (e.PLAQUE || "")),
    };
  });

  // Filtre conformite / etat appliqués après calcul
  let final = results;
  if (params && params.conformite) {
    if (params.conformite === "non_conforme") {
      final = final.filter(l => l.conformite === "retard" || l.loi10h);
    } else if (params.conformite === "ok") {
      final = final.filter(l => l.conformite === "ok" && !l.loi10h);
    }
  }
  if (params && params.etat) final = final.filter(l => l.etat === params.etat);
  if (toutesEnAttente) final = final.filter(l => l.etat === "en_attente");

  return final.sort((a, b) => String(b.t0).localeCompare(String(a.t0)));
}

/** Normalise une valeur de cellule (Date Sheets ou texte) en "yyyy-MM-dd" (ou ""). */
function toIsoDate_(v) {
  if (!v) return "";
  if (Object.prototype.toString.call(v) === "[object Date]") {
    return Utilities.formatDate(v, "Africa/Dakar", "yyyy-MM-dd");
  }
  return String(v).slice(0, 10);
}

/**
 * Retourne le n° de ligne SUIVI_LIVRAISON_INTERNE d'une expédition ; la crée si besoin.
 */
function getOrCreateSuiviRow_(expId) {
  const sh = getSheet("SUIVI_LIVRAISON_INTERNE");
  const existing = sheetToObjects(sh, COL_SUIVI_FLOTTE).find(s => s.EXP_ID === expId);
  if (existing) return { sh, row: existing._row, created: false };

  const exp = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition introuvable");
  sh.appendRow([
    genId(), expId, toIsoDate_(exp.DATE_LIVRAISON_PREVUE), "", "",
    "", "",
    exp.CHAUFFEUR_FLOTTE_ID || "", exp.PLAQUE || "",
    "en_attente", "", "",
    false, "",
    false, "", "livraison",
  ]);
  return { sh, row: sh.getLastRow(), created: true };
}

/**
 * Modifier les infos de suivi d'une livraison (motif retard, commentaire, état, etc.).
 * Responsable des chauffeurs : date réelle, préparé la veille, type de mouvement.
 * Crée la ligne dans SUIVI_LIVRAISON_INTERNE si elle n'existe pas.
 */
function updateSuiviLivraison(params) {
  const { expId, motifRetard, commentaire, etat, raisonNonLivre, problemeLivraison,
          dateReelle, prepareVeille, typeMouvement } = params;
  if (!expId) throw new Error("expId requis");

  if (prepareVeille !== undefined && ["", "PREPARER", "NON PREPARER"].indexOf(prepareVeille) === -1) {
    throw new Error("prepareVeille invalide");
  }
  if (typeMouvement !== undefined && ["livraison", "transfert", "retour"].indexOf(typeMouvement) === -1) {
    throw new Error("typeMouvement invalide");
  }
  if (dateReelle !== undefined && dateReelle !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(dateReelle)) {
    throw new Error("dateReelle invalide (format AAAA-MM-JJ)");
  }

  const { sh, row } = getOrCreateSuiviRow_(expId);
  const C = COL_SUIVI_FLOTTE;
  if (motifRetard !== undefined)       sh.getRange(row, C.MOTIF_RETARD).setValue(motifRetard);
  if (commentaire !== undefined)       sh.getRange(row, C.COMMENTAIRE).setValue(commentaire);
  if (etat === "partiel" && params.acteurEmail) {   // déclaré à la main (responsable des chauffeurs) : on garde une trace
    const avant = String(sh.getRange(row, C.ETAT).getValue() || "");
    if (avant !== "partiel") addEvenement(expId, "LIVRAISON_PARTIELLE", params.acteurEmail, params.acteurNom || "", now(), "Livraison partielle — reste à livrer : " + (String(raisonNonLivre || "").trim() || "non précisé"));
  }
  if (etat !== undefined)              sh.getRange(row, C.ETAT).setValue(etat);
  if (raisonNonLivre !== undefined)    sh.getRange(row, C.RAISON_NON_LIVRE).setValue(raisonNonLivre);
  if (problemeLivraison !== undefined) sh.getRange(row, C.PROBLEME_LIVRAISON).setValue(problemeLivraison);
  if (prepareVeille !== undefined)     sh.getRange(row, C.PREPARE_VEILLE).setValue(prepareVeille);
  if (typeMouvement !== undefined)     sh.getRange(row, C.TYPE_MOUVEMENT).setValue(typeMouvement);
  if (dateReelle !== undefined) {
    // Stockée en texte pour éviter la conversion automatique en date par Sheets
    const cell = sh.getRange(row, C.DATE_REELLE);
    cell.setNumberFormat("@");
    cell.setValue(dateReelle);
  }
  return { ok: true };
}

/**
 * Assigner un chauffeur (par id) à une expédition flotte interne, et/ou valider l'attribution.
 *   - chauffeurId fourni      : met à jour EXPEDITIONS + SUIVI (chauffeur + plaque) et
 *                               remet la validation à "non validée" (il faut revalider).
 *   - chauffeurId === ""      : retire l'attribution → la livraison repasse "A ATTRIBUER".
 *   - valider === true/false  : valide ou déverrouille l'attribution (chauffeur requis pour valider).
 */
function assignChauffeurLivraison(params) {
  const { expId, chauffeurId, valider } = params;
  const plaqueParam = params.plaque;
  if (!expId) throw new Error("expId requis");
  if (chauffeurId === undefined && valider === undefined && plaqueParam === undefined) {
    throw new Error("chauffeurId, plaque ou valider requis");
  }
  // Une livraison en attente (transfert, procurage, feu vert) n'a pas de date : on la programme avant de l'attribuer
  if (chauffeurId !== "" && attenteMotifExp_(expId)) {
    throw new Error("Cette livraison est en attente de programmation (" + ATTENTE_MOTIFS[attenteMotifExp_(expId)].toLowerCase() + ") : programmez-la d'abord à une date, puis attribuez le chauffeur.");
  }

  const { sh: shSuivi, row } = getOrCreateSuiviRow_(expId);
  const C = COL_SUIVI_FLOTTE;
  let nom = "", plaque = "";

  if (chauffeurId !== undefined) {
    if (chauffeurId === "") {
      // Retire le chauffeur ET le véhicule → la livraison repasse « A ATTRIBUER »
      updateExpCol(expId, COL_EXP.CHAUFFEUR_FLOTTE_ID, "");
      updateExpCol(expId, COL_EXP.CHAUFFEUR, "");
      updateExpCol(expId, COL_EXP.PLAQUE, "");
      shSuivi.getRange(row, C.CHAUFFEUR_ID).setValue("");
      shSuivi.getRange(row, C.PLAQUE).setValue("");
    } else {
      const ch = chauffeurId === CHAUFFEUR_EXTERNE_ID
        ? { ID: CHAUFFEUR_EXTERNE_ID, NOM: CHAUFFEUR_EXTERNE_NOM, PLAQUE: "" }
        : sheetToObjects(getSheet("FLOTTE_CHAUFFEURS"), COL_FLOTTE_CHAUFFEURS).find(c => c.ID === chauffeurId);
      if (!ch) throw new Error("Chauffeur introuvable");
      nom = ch.NOM || "";
      // Véhicule : celui demandé, sinon la plaque habituelle du chauffeur (modifiable ensuite)
      plaque = plaqueParam !== undefined ? String(plaqueParam).trim().toUpperCase() : (ch.PLAQUE || "");
      updateExpCol(expId, COL_EXP.CHAUFFEUR_FLOTTE_ID, chauffeurId);
      updateExpCol(expId, COL_EXP.CHAUFFEUR, nom);
      updateExpCol(expId, COL_EXP.PLAQUE, plaque);
      shSuivi.getRange(row, C.CHAUFFEUR_ID).setValue(chauffeurId);
      shSuivi.getRange(row, C.PLAQUE).setValue(plaque);
    }
    // Tout changement de chauffeur annule la validation précédente
    shSuivi.getRange(row, C.ATTRIBUTION_VALIDEE).setValue(false);
  } else if (plaqueParam !== undefined) {
    // Seul le véhicule change (le chauffeur reste)
    plaque = String(plaqueParam).trim().toUpperCase();
    updateExpCol(expId, COL_EXP.PLAQUE, plaque);
    shSuivi.getRange(row, C.PLAQUE).setValue(plaque);
    shSuivi.getRange(row, C.ATTRIBUTION_VALIDEE).setValue(false);
  }

  if (valider !== undefined) {
    const veutValider = valider === true || String(valider) === "true";
    if (veutValider) {
      if (!shSuivi.getRange(row, C.CHAUFFEUR_ID).getValue()) {
        throw new Error("Choisis d'abord un chauffeur avant de valider l'attribution.");
      }
      if (!String(shSuivi.getRange(row, C.PLAQUE).getValue() || "").trim()) {
        throw new Error("Indique le véhicule (immatriculation) avant de valider l'attribution.");
      }
    }
    shSuivi.getRange(row, C.ATTRIBUTION_VALIDEE).setValue(veutValider);
  }
  return { ok: true, chauffeurNom: nom, plaque: plaque };
}

/**
 * Replanifier une livraison flotte interne à une autre date (glisser-déposer du planning).
 * La nouvelle date remet l'attribution à « non validée » : le chauffeur est conservé, à revalider.
 */
function replanifierLivraison(params) {
  const { expId, date } = params;
  if (!expId) throw new Error("expId requis");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) throw new Error("Date invalide (AAAA-MM-JJ)");
  const exp = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(e => e.ID === expId);
  if (!exp) throw new Error("Expédition introuvable");
  if (exp.MODE_LIVRAISON !== "interne") throw new Error("Seules les livraisons de la flotte interne se replanifient ici");
  const ancienne = toIsoDate_(exp.DATE_LIVRAISON_PREVUE);
  const attente = attenteMotifDe_(exp);
  if (ancienne === date && !attente) return { ok: true, inchange: true };

  const sh = getSheet("EXPEDITIONS");
  const r = findRow(sh, COL_EXP.ID, expId);
  const cell = sh.getRange(r, COL_EXP.DATE_LIVRAISON_PREVUE);
  cell.setNumberFormat("@"); cell.setValue(date);
  if (attente) sh.getRange(r, COL_EXP.ATTENTE_MOTIF).setValue("");   // programmée : elle n'est plus en attente

  const { sh: shSuivi, row } = getOrCreateSuiviRow_(expId);
  const c2 = shSuivi.getRange(row, COL_SUIVI_FLOTTE.DATE_PREVUE);
  c2.setNumberFormat("@"); c2.setValue(date);
  shSuivi.getRange(row, COL_SUIVI_FLOTTE.ATTRIBUTION_VALIDEE).setValue(false);

  addEvenement(expId, attente ? "PROGRAMMEE" : "REPLANIFIEE", params.acteurEmail || "", params.acteurNom || "", now(),
    attente ? "Livraison programmée le " + date + " (levée de l'attente : " + ATTENTE_MOTIFS[attente].toLowerCase() + ")"
            : "Livraison replanifiée : " + (ancienne || "—") + " → " + date);
  return { ok: true };
}

/** Motif d'attente d'une expédition (« transfert » | « procuration » | « feu_vert »), vide si programmée. */
function attenteMotifExp_(expId) {
  const sh = getSheet("EXPEDITIONS");
  const r = findRow(sh, COL_EXP.ID, expId);
  if (r < 0 || sh.getLastColumn() < COL_EXP.ATTENTE_MOTIF) return "";
  const m = String(sh.getRange(r, COL_EXP.ATTENTE_MOTIF).getValue() || "").trim();
  return ATTENTE_MOTIFS[m] ? m : "";
}

/**
 * Programme une livraison interne qui était « en attente » (transfert, procurage, feu vert du client levé).
 * Le commercial qui l'a saisie, le responsable des chauffeurs, le coordinateur et l'admin peuvent le faire.
 *   - params.date  : date choisie (AAAA-MM-JJ) ;
 *   - params.urgent : « jour même » ;
 *   - sinon : règle habituelle (avant 16 h → J+1 ouvrable, après 16 h → J+2).
 * Le responsable des chauffeurs est prévenu (alerte).
 */
function programmerLivraison(params) {
  const expId = params.expId;
  if (!expId) throw new Error("expId requis");
  const u = ncUser_(params.acteurEmail);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  let date, exp, urgent;
  try {
    exp = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(e) { return e.ID === expId; });
    if (!exp) throw new Error("Expédition introuvable");
    if (exp.MODE_LIVRAISON !== "interne") throw new Error("Seules les livraisons internes se programment ici");
    const attente = attenteMotifDe_(exp);
    if (!attente) throw new Error("Cette livraison n'est pas en attente de programmation");
    const cmd = getCmdsCache()[exp.CMD_ID] || {};
    const estSien = String(cmd.COMMERCIAL_EMAIL || "").toLowerCase() === String(u.EMAIL || "").toLowerCase();
    if (["admin", "chef_flotte", "coordinateur"].indexOf(u.ROLE) === -1 && !(u.ROLE === "commercial" && estSien)) {
      throw new Error("Seul le commercial qui a saisi la demande, le responsable des chauffeurs ou l'administrateur peut la programmer");
    }
    urgent = params.urgent === true || String(params.urgent) === "true";
    if (params.date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(params.date))) throw new Error("Date invalide (AAAA-MM-JJ)");
      date = String(params.date);
      if (date < dakarJour_()) throw new Error("On ne programme pas une livraison dans le passé");
      urgent = false;
    } else {
      date = urgent ? dakarJour_() : calculerDateLivraisonPrevue(null);
    }
    const sh = getSheet("EXPEDITIONS");
    const r = findRow(sh, COL_EXP.ID, expId);
    const cell = sh.getRange(r, COL_EXP.DATE_LIVRAISON_PREVUE); cell.setNumberFormat("@"); cell.setValue(date);
    sh.getRange(r, COL_EXP.ATTENTE_MOTIF).setValue("");
    if (urgent) { ensureEnteteExp_(COL_EXP.URGENT, "Urgent"); sh.getRange(r, COL_EXP.URGENT).setValue(true); }
    const { sh: shSuivi, row } = getOrCreateSuiviRow_(expId);
    const c2 = shSuivi.getRange(row, COL_SUIVI_FLOTTE.DATE_PREVUE); c2.setNumberFormat("@"); c2.setValue(date);
    shSuivi.getRange(row, COL_SUIVI_FLOTTE.ATTRIBUTION_VALIDEE).setValue(false);
    addEvenement(expId, "PROGRAMMEE", u.EMAIL || "", u.NOM || "", now(),
      "Livraison programmée " + (urgent ? "le jour même" : "le " + date) + " (levée de l'attente : " + ATTENTE_MOTIFS[attente].toLowerCase() + ")");
  } finally { lock.releaseLock(); }
  try {
    const cm = getCmdsCache()[exp.CMD_ID] || {};
    alerteFlotte_("prog_" + expId + "_" + date, "PROGRAMMATION", "Livraison à attribuer — " + (cm.NOM_CLIENT || ""),
      (cm.NOM_CLIENT || "Livraison") + " (commande " + (exp.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "") + ") est programmée " + (urgent ? "AUJOURD'HUI" : "le " + date.split("-").reverse().join("/")) + " : merci d'attribuer un chauffeur.",
      { expId: expId, page: "#/flotte/planning", ttl: 3600 });
  } catch (e) { console.error("alerte programmation : " + e.message); }
  return { ok: true, date: date, urgent: urgent };
}

/**
 * KPI Flotte interne sur une période donnée.
 * Retourne des indicateurs globaux, par chauffeur, par dépôt, par motif, par jour.
 */
function getKpiFlotte(params) {
  const dateDebut = params && params.dateDebut ? params.dateDebut : new Date().toISOString().slice(0, 10);
  const dateFin   = params && params.dateFin   ? params.dateFin   : dateDebut;

  const livraisons = getLivraisonsFlotte({
    dateDebut, dateFin,
    site: params && params.site ? params.site : undefined,
    magasin: params && params.magasin ? params.magasin : undefined,
  });

  const totalPlanifiees = livraisons.length;
  const terminees = livraisons.filter(l => l.tSortieSite);
  const conformes = livraisons.filter(l => l.conformite === "ok" && !l.loi10h);
  const enRetardDate = livraisons.filter(l => l.conformite === "retard");
  const loi10hList = terminees.filter(l => l.loi10h);
  const livrees = livraisons.filter(l => l.etat === "livre");
  const partielles = livraisons.filter(l => l.etat === "partiel");
  const nonLivrees = livraisons.filter(l => l.etat === "non_livre");
  const confirmesNav = livraisons.filter(l => l.confirmeNav);

  // Top motifs (parmi celles avec un motif)
  const motifsCount = {};
  livraisons.forEach(l => {
    if (l.motifRetard) {
      String(l.motifRetard).split(",").map(m => m.trim()).filter(Boolean).forEach(m => {
        motifsCount[m] = (motifsCount[m] || 0) + 1;
      });
    }
  });
  const topMotifs = Object.entries(motifsCount)
    .sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([motif, count]) => ({ motif, count }));

  // Par chauffeur
  const parChauffeur = {};
  terminees.forEach(l => {
    const key = l.chauffeurNom || "Non assigné";
    if (!parChauffeur[key]) parChauffeur[key] = { nom: key, total: 0, conformes: 0, retards: 0, loi10h: 0 };
    parChauffeur[key].total++;
    if (l.conformite === "ok" && !l.loi10h) parChauffeur[key].conformes++;
    if (l.conformite === "retard") parChauffeur[key].retards++;
    if (l.loi10h) parChauffeur[key].loi10h++;
  });
  const classementChauffeurs = Object.values(parChauffeur)
    .map(c => ({ ...c, taux: c.total ? Math.round(c.conformes / c.total * 100) : null }))
    .sort((a, b) => (b.taux || 0) - (a.taux || 0));

  // Par dépôt
  const parDepot = {};
  livraisons.forEach(l => {
    const key = l.zone || "—";
    if (!parDepot[key]) parDepot[key] = { depot: key, total: 0, livrees: 0 };
    parDepot[key].total++;
    if (l.etat === "livre") parDepot[key].livrees++;
  });
  const repartitionDepots = Object.values(parDepot).sort((a, b) => b.total - a.total);

  // Par jour (courbe temporelle)
  const parJour = {};
  livraisons.forEach(l => {
    const j = String(l.t0).slice(0, 10);
    if (!j) return;
    if (!parJour[j]) parJour[j] = { date: j, planifiees: 0, terminees: 0, retards: 0 };
    parJour[j].planifiees++;
    if (l.tSortieSite) parJour[j].terminees++;
    if (l.conformite === "retard" || l.loi10h) parJour[j].retards++;
  });
  const courbeJour = Object.values(parJour).sort((a, b) => a.date.localeCompare(b.date));

  // Durées moyennes
  const durees = terminees
    .map(l => l.t0 && l.tSortieSite ? Math.round((new Date(l.tSortieSite) - new Date(l.t0)) / 60000) : null)
    .filter(d => d !== null);
  const moyenneDureeMin = durees.length ? Math.round(durees.reduce((a, b) => a + b, 0) / durees.length) : null;

  return {
    dateDebut, dateFin,
    totalPlanifiees,
    terminees: terminees.length,
    livrees: livrees.length,
    partielles: partielles.length,
    nonLivrees: nonLivrees.length,
    conformes: conformes.length,
    enRetardDate: enRetardDate.length,
    loi10h: loi10hList.length,
    confirmesNav: confirmesNav.length,
    tauxConformite: terminees.length ? Math.round(conformes.length / terminees.length * 100) : null,
    tauxLoi10h:     terminees.length ? Math.round(loi10hList.length / terminees.length * 100) : null,
    tauxConfirmeNav: livraisons.length ? Math.round(confirmesNav.length / livraisons.length * 100) : null,
    moyenneDureeMin,
    topMotifs,
    classementChauffeurs,
    repartitionDepots,
    courbeJour,
  };
}

/**
 * Import NAV — croise les expéditions ventes facturées dans NAV avec les expéditions
 * en cours dans la plateforme. Marque CONFIRME_NAV=true pour chaque match.
 *
 * Entrée : params.lignes = [{ numCmdNav, depot?, dateLivraison? }, ...]
 * Sortie : { totalLignes, matchs, nonTrouves, dejaConfirmes, details }
 */
function importNavConfirmation(params) {
  const lignes = Array.isArray(params.lignes) ? params.lignes : [];
  if (lignes.length === 0) throw new Error("Aucune ligne à importer");

  const shExp = getSheet("EXPEDITIONS");
  const exps = sheetToObjects(shExp, COL_EXP);
  const shSuivi = getSheet("SUIVI_LIVRAISON_INTERNE");
  const suivis = sheetToObjects(shSuivi, COL_SUIVI_FLOTTE);
  const shCmd = getSheet("COMMANDES");
  const cmds = sheetToObjects(shCmd, COL_CMD);

  // Index par n° commande NAV
  const cmdByNav = {};
  cmds.forEach(c => {
    const k = String(c.NUM_CMD_NAV || "").trim().toUpperCase();
    if (k) cmdByNav[k] = c;
  });
  const expsByCmd = {};
  exps.forEach(e => {
    if (!expsByCmd[e.CMD_ID]) expsByCmd[e.CMD_ID] = [];
    expsByCmd[e.CMD_ID].push(e);
  });
  const suiviByExp = {};
  suivis.forEach(s => { suiviByExp[s.EXP_ID] = s; });

  let matchs = 0;
  let dejaConfirmes = 0;
  const nonTrouves = [];
  const details = [];

  lignes.forEach(ligne => {
    const navKey = String(ligne.numCmdNav || "").trim().toUpperCase();
    if (!navKey) {
      nonTrouves.push({ ligne, raison: "N° commande NAV vide" });
      return;
    }
    const cmd = cmdByNav[navKey];
    if (!cmd) {
      nonTrouves.push({ ligne, raison: "Commande NAV introuvable dans la plateforme" });
      return;
    }
    const expsForCmd = expsByCmd[cmd.ID] || [];
    if (expsForCmd.length === 0) {
      nonTrouves.push({ ligne, raison: "Aucune expédition liée à cette commande" });
      return;
    }
    // Si dépôt fourni, filtrer par zone correspondante (matching souple)
    let candidates = expsForCmd;
    if (ligne.depot) {
      const dep = String(ligne.depot).toLowerCase();
      const filtered = candidates.filter(e =>
        String(e.ZONE || "").toLowerCase().indexOf(dep) !== -1 ||
        dep.indexOf(String(e.ZONE || "").toLowerCase()) !== -1,
      );
      if (filtered.length > 0) candidates = filtered;
    }

    candidates.forEach(e => {
      const row = findRow(shExp, COL_EXP.ID, e.ID);
      if (row < 0) return;
      const dejaOK = e.CONFIRME_NAV === true || String(e.CONFIRME_NAV).toUpperCase() === "TRUE";
      if (dejaOK) {
        dejaConfirmes++;
        return;
      }
      shExp.getRange(row, COL_EXP.CONFIRME_NAV).setValue(true);
      // Mettre aussi à jour SUIVI_LIVRAISON_INTERNE si livraison interne
      if (e.MODE_LIVRAISON === "interne") {
        const suivi = suiviByExp[e.ID];
        if (suivi) {
          shSuivi.getRange(suivi._row, COL_SUIVI_FLOTTE.CONFIRME_NAV).setValue(true);
          if (ligne.dateLivraison) {
            shSuivi.getRange(suivi._row, COL_SUIVI_FLOTTE.DATE_CONFIRME_NAV).setValue(ligne.dateLivraison);
          }
        }
      }
      matchs++;
      details.push({ expId: e.ID, numCmdNav: navKey, zone: e.ZONE });
    });
  });

  return {
    ok: true,
    totalLignes: lignes.length,
    matchs,
    dejaConfirmes,
    nonTrouves: nonTrouves.length,
    nonTrouvesDetails: nonTrouves.slice(0, 20),
    details: details.slice(0, 50),
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// MODULE CHAUFFEUR — livraisons internes avec suivi GPS, preuves et contrôle de position
// ═══════════════════════════════════════════════════════════════════════════════
//
//  • Le téléphone / la tablette du chauffeur envoie sa position en continu grâce à l'application « Traccar Client »
//    (action "gps", protégée par une clé). Les points sont rangés dans un classeur SÉPARÉ (une feuille par jour),
//    pour ne jamais saturer le classeur principal ; les feuilles de plus de 90 jours sont supprimées.
//  • Dans DMC Livraisons, le chauffeur déclare : journée, « récupéré », « arrivé », « livré » (photos + signature)
//    ou « non livré ». Chaque déclaration est contrôlée contre la position GPS (précision, fraîcheur, distance au client).
//  • À la fin de chaque livraison, le trajet réel est comparé au meilleur itinéraire (Google Maps).

CONFIG.GPS_RAYON_DEFAUT_M      = 300;   // distance maximale au point du client pour « arrivé » / « livré »
CONFIG.GPS_PRECISION_MAX_M     = 150;   // au-delà, la position est jugée trop imprécise
CONFIG.GPS_FRAICHEUR_S         = 180;   // écart maximal entre la mesure GPS et le clic du chauffeur
CONFIG.GPS_SILENCE_ALERTE_MIN  = 10;    // suivi considéré comme coupé après ce délai sans position
CONFIG.GPS_CONSERVATION_JOURS  = 90;    // durée de conservation des points GPS bruts
CONFIG.LIVRAISON_PHOTOS_MIN    = 1;
CONFIG.LIVRAISON_PHOTOS_MAX    = 8;

const COL_MIS = {
  ID:1, EXP_ID:2, CHAUFFEUR_ID:3, CHAUFFEUR_EMAIL:4, STATUT:5,
  T_RECUPERE:6, REC_LAT:7, REC_LON:8,
  T_ARRIVE:9, ARR_LAT:10, ARR_LON:11, ARR_DIST_M:12,
  T_LIVRE:13, LIV_LAT:14, LIV_LON:15, LIV_DIST_M:16,
  HORS_ZONE:17, POINT_A_CONFIRMER:18,
  SIGNATAIRE:19, SIGNATURE_ID:20, NB_PHOTOS:21, COMMENTAIRE:22, ECHEC_MOTIF:23,
  DIST_REEL_KM:24, DIST_OPT_KM:25, DUREE_REEL_MIN:26, DUREE_OPT_MIN:27, DETOUR_PCT:28, ARRET_MIN:29,
  TRACE_REEL:30, TRACE_OPT:31, CLIENT_IDS:32, ALERTES:33, T_ECHEC:34, FIX_PRECISION_M:35,
  RESERVES:36, BL_FILE_ID:37,
};
const MIS_HEADERS = ["ID","ExpId","ChauffeurId","ChauffeurEmail","Statut",
  "TRecupere","RecupLat","RecupLon","TArrive","ArriveLat","ArriveLon","ArriveDistM",
  "TLivre","LivreLat","LivreLon","LivreDistM","HorsZone","PointAConfirmer",
  "Signataire","SignatureFileId","NbPhotos","Commentaire","EchecMotif",
  "DistReelKm","DistOptKm","DureeReelMin","DureeOptMin","DetourPct","ArretMin",
  "TraceReel","TraceOpt","ClientIds","Alertes","TEchec","FixPrecisionM","Reserves","BlFileId"];

const COL_JOURNEE = { ID:1, CHAUFFEUR_ID:2, DATE:3, DEBUT:4, FIN:5, DEBUT_LAT:6, DEBUT_LON:7, FIN_LAT:8, FIN_LON:9, KM_REEL:10 };
const JOURNEE_HEADERS = ["ID","ChauffeurId","Date","Debut","Fin","DebutLat","DebutLon","FinLat","FinLon","KmReel"];

function chauffeurFeuille_(nom, headers, colsTexte) {
  const ss = SpreadsheetApp.openById(ssId_());
  let sh = ss.getSheetByName(nom);
  if (!sh) sh = ss.insertSheet(nom);
  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
    sh.getRange(1, 1, 1, headers.length).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
    sh.setFrozenRows(1);
    (colsTexte || []).forEach(function(c) { sh.getRange(2, c, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat("@"); });
  } else if (sh.getLastColumn() < headers.length || !sh.getRange(1, headers.length).getValue()) {
    if (sh.getMaxColumns() < headers.length) sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setBackground("#1a3a5c").setFontColor("#ffffff").setFontWeight("bold");
  }
  return sh;
}
function misSheet_() { return chauffeurFeuille_("MISSIONS_CHAUFFEUR", MIS_HEADERS); }
function journeeSheet_() { return chauffeurFeuille_("JOURNEES_CHAUFFEUR", JOURNEE_HEADERS, [3]); }

/** Ajoute les colonnes Email / CodeGPS au référentiel chauffeurs et le point GPS aux clients (une fois). */
function chauffeurPreparerFeuilles_() {
  const sc = getSheet("FLOTTE_CHAUFFEURS");
  if (sc && !sc.getRange(1, COL_FLOTTE_CHAUFFEURS.CODE_GPS).getValue()) {
    if (sc.getMaxColumns() < 8) sc.insertColumnsAfter(sc.getMaxColumns(), 8 - sc.getMaxColumns());
    sc.getRange(1, COL_FLOTTE_CHAUFFEURS.EMAIL, 1, 2).setValues([["Email", "CodeGPS"]]).setFontWeight("bold");
  }
  const sk = getSheet("CLIENTS_LIVRAISON_INTERNE");
  if (sk && !sk.getRange(1, COL_CLIENTS_INTERNE.POINT_LE).getValue()) {
    if (sk.getMaxColumns() < 19) sk.insertColumnsAfter(sk.getMaxColumns(), 19 - sk.getMaxColumns());
    sk.getRange(1, COL_CLIENTS_INTERNE.LAT, 1, 5).setValues([["Lat", "Lon", "RayonM", "PointConfirmePar", "PointConfirmeLe"]]).setFontWeight("bold");
  }
}

// ── Outils géographiques ───────────────────────────────────────────────────────

function gpsDistM_(la1, lo1, la2, lo2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLa = (la2 - la1) * rad, dLo = (lo2 - lo1) * rad;
  const a = Math.sin(dLa / 2) * Math.sin(dLa / 2) +
            Math.cos(la1 * rad) * Math.cos(la2 * rad) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Encodage « polyline » de Google (précision 5) : une trace entière tient dans une cellule. */
function gpsEncode_(pts) {
  let out = "", pLa = 0, pLo = 0;
  const enc = function(v) {
    v = v < 0 ? ~(v << 1) : (v << 1);
    let s = "";
    while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
    return s + String.fromCharCode(v + 63);
  };
  pts.forEach(function(p) {
    const la = Math.round(p[0] * 1e5), lo = Math.round(p[1] * 1e5);
    out += enc(la - pLa) + enc(lo - pLo);
    pLa = la; pLo = lo;
  });
  return out;
}

/** Allège une trace : on garde un point tous les « pasM » mètres (et toujours le premier et le dernier). */
function gpsAlleger_(pts, pasM, max) {
  if (!pts.length) return [];
  const r = [pts[0]];
  let dern = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    if (gpsDistM_(dern.lat, dern.lon, pts[i].lat, pts[i].lon) >= pasM) { r.push(pts[i]); dern = pts[i]; }
  }
  if (pts.length > 1) r.push(pts[pts.length - 1]);
  if (r.length > max) { const pas = Math.ceil(r.length / max); return r.filter(function(_, i) { return i % pas === 0 || i === r.length - 1; }); }
  return r;
}

// ── Clé, chauffeurs, appareils ─────────────────────────────────────────────────

function gpsCle_() {
  const props = propsF_();
  let k = props.getProperty("GPS_KEY");
  if (!k) { k = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "").substring(0, 28); props.setProperty("GPS_KEY", k); }
  return k;
}

/** Donne un code (C001, C002…) à chaque chauffeur qui n'en a pas : c'est l'identifiant à saisir dans Traccar. */
function chauffeursCodes_() {
  chauffeurPreparerFeuilles_();
  const sh = getSheet("FLOTTE_CHAUFFEURS");
  const list = sheetToObjects(sh, COL_FLOTTE_CHAUFFEURS);
  let max = 0;
  list.forEach(function(c) { const m = /^C(\d+)$/.exec(String(c.CODE_GPS || "")); if (m) max = Math.max(max, parseInt(m[1], 10)); });
  list.forEach(function(c) {
    if (c.ID && !c.CODE_GPS) { max++; sh.getRange(c._row, COL_FLOTTE_CHAUFFEURS.CODE_GPS).setValue("C" + ("00" + max).slice(-3)); c.CODE_GPS = "C" + ("00" + max).slice(-3); }
  });
  return list;
}
function chauffeurParEmail_(email) {
  const e = String(email || "").toLowerCase();
  if (!e) return null;
  return chauffeursCodes_().find(function(c) { return c.ID && String(c.EMAIL || "").toLowerCase() === e && c.ACTIF !== false && String(c.ACTIF).toUpperCase() !== "FALSE"; }) || null;
}
function chauffeurParCode_(code) {
  const c = String(code || "").toUpperCase();
  const cache = cacheF_();
  let map = null;
  try { map = JSON.parse(cache.get("gps_codes") || "null"); } catch (e) { map = null; }
  if (!map) {
    map = {};
    chauffeursCodes_().forEach(function(x) { if (x.ID && x.CODE_GPS) map[String(x.CODE_GPS).toUpperCase()] = x.ID; });
    cache.put("gps_codes", JSON.stringify(map), 600);
  }
  return map[c] ? { ID: map[c], CODE_GPS: c } : null;
}

// ── Traces GPS (classeur séparé, une feuille par jour) ─────────────────────────

const GPS_HEADERS = ["Ts", "Code", "Lat", "Lon", "PrecisionM", "VitesseKmh", "Cap", "Batterie", "Simule", "RecuLe"];

function gpsClasseur_() {
  const props = propsF_();
  const id = props.getProperty("TRACES_SS_ID");
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) { /* supprimé → on recrée */ } }
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const id2 = props.getProperty("TRACES_SS_ID");
    if (id2) { try { return SpreadsheetApp.openById(id2); } catch (e) {} }
    const ss = SpreadsheetApp.create("DMC Livraisons — Traces GPS (ne pas modifier)");
    props.setProperty("TRACES_SS_ID", ss.getId());
    return ss;
  } finally { lock.releaseLock(); }
}
function gpsNomJour_(ms) { return "T_" + Utilities.formatDate(new Date(ms), "Africa/Dakar", "yyyy_MM_dd"); }
function gpsFeuilleJour_(ms, creer) {
  const ss = gpsClasseur_();
  const nom = gpsNomJour_(ms);
  let sh = ss.getSheetByName(nom);
  if (!sh && creer) {
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      sh = ss.getSheetByName(nom);
      if (!sh) { sh = ss.insertSheet(nom); sh.appendRow(GPS_HEADERS); sh.setFrozenRows(1); }
    } finally { lock.releaseLock(); }
  }
  return sh;
}
function gpsParseTs_(v) {
  if (v === undefined || v === null || v === "") return Date.now();
  if (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v))) { const n = Number(v); return n < 1e11 ? Math.round(n * 1000) : Math.round(n); }
  const d = new Date(String(v)).getTime();
  return isNaN(d) ? Date.now() : d;
}

/**
 * Réception d'une position (Traccar Client — protocole OsmAnd — ou application web).
 * Paramètres : key, id (code du chauffeur), lat, lon, timestamp, speed (nœuds) ou vitesseKmh, bearing, accuracy, batt, mock.
 */
function gpsRecevoir(params) {
  if (String(params.key || "") !== gpsCle_()) throw new Error("Clé GPS invalide");
  const code = String(params.id || params.deviceid || params.code || "").trim().toUpperCase();
  const ch = chauffeurParCode_(code);
  if (!ch) throw new Error("Appareil inconnu : " + code);
  const lat = parseFloat(params.lat), lon = parseFloat(params.lon);
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error("Coordonnées invalides");
  let ts = gpsParseTs_(params.timestamp);
  if (ts > Date.now() + 300000) ts = Date.now();
  if (ts < Date.now() - 3 * 86400000) throw new Error("Point trop ancien");
  const kmh = params.vitesseKmh !== undefined && params.vitesseKmh !== "" ? parseFloat(params.vitesseKmh)
            : (params.speed !== undefined && params.speed !== "" ? parseFloat(params.speed) * 1.852 : null);
  const acc = params.accuracy !== undefined && params.accuracy !== "" ? parseFloat(params.accuracy) : null;
  const mock = params.mock === true || String(params.mock) === "true" || String(params.mock) === "1";
  const sh = gpsFeuilleJour_(ts, true);
  sh.appendRow([new Date(ts).toISOString(), code, lat, lon, isFinite(acc) ? acc : "", isFinite(kmh) ? Math.round(kmh * 10) / 10 : "",
    params.bearing !== undefined ? parseFloat(params.bearing) || "" : "", params.batt !== undefined ? parseFloat(params.batt) || "" : "", mock ? 1 : 0, now()]);
  const cache = cacheF_();
  const k = "gpsl_" + code;
  let prev = null;
  try { prev = JSON.parse(cache.get(k) || "null"); } catch (e) {}
  if (!prev || ts >= prev.ts) {
    cache.put(k, JSON.stringify({ ts: ts, lat: lat, lon: lon, acc: isFinite(acc) ? acc : null, v: isFinite(kmh) ? kmh : null,
      batt: params.batt !== undefined ? parseFloat(params.batt) || null : null, recu: Date.now() }), 21600);
  }
  return { ok: true };
}

/** Lit les points d'un chauffeur entre deux instants (ms), triés. */
function gpsPoints_(code, t1, t2) {
  const out = [];
  const ss = gpsClasseur_();
  for (let t = t1; t <= t2 + 86400000; t += 86400000) {
    const nom = gpsNomJour_(Math.min(t, t2));
    const sh = ss.getSheetByName(nom);
    if (!sh || sh.getLastRow() < 2) continue;
    const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues();
    vals.forEach(function(r) {
      if (String(r[1]).toUpperCase() !== code) return;
      const ms = new Date(r[0]).getTime();
      if (ms < t1 || ms > t2) return;
      out.push({ t: ms, lat: Number(r[2]), lon: Number(r[3]), acc: r[4] === "" ? null : Number(r[4]), v: r[5] === "" ? null : Number(r[5]), mock: Number(r[8]) === 1 });
    });
    if (nom === gpsNomJour_(t2)) break;
  }
  // un même jour peut être lu deux fois si t2 est le lendemain : on dédoublonne
  out.sort(function(a, b) { return a.t - b.t; });
  return out.filter(function(p, i) { return i === 0 || p.t !== out[i - 1].t || p.lat !== out[i - 1].lat; });
}

/** Distance parcourue et temps à l'arrêt, en ignorant les points aberrants. */
function gpsStats_(pts) {
  let dist = 0, arretMs = 0, prev = null, arretDebut = null;
  pts.forEach(function(p) {
    if (p.acc !== null && p.acc > 100) return;
    if (prev) {
      const d = gpsDistM_(prev.lat, prev.lon, p.lat, p.lon), dt = (p.t - prev.t) / 1000;
      if (dt > 0 && d / dt < 55) { // < 200 km/h : au-delà c'est un saut GPS
        dist += d;
        if (d < 30 && dt >= 60) { if (arretDebut === null) arretDebut = prev.t; } else { if (arretDebut !== null && p.t - arretDebut >= 240000) arretMs += p.t - arretDebut; arretDebut = null; }
      }
    }
    prev = p;
  });
  if (arretDebut !== null && prev && prev.t - arretDebut >= 240000) arretMs += prev.t - arretDebut;
  return { distKm: Math.round(dist / 100) / 10, arretMin: Math.round(arretMs / 60000) };
}

function gpsDernierePosition_(code) {
  try {
    const v = JSON.parse(cacheF_().get("gpsl_" + code) || "null");
    if (v) return v;
  } catch (e) {}
  const sh = gpsFeuilleJour_(Date.now(), false);
  if (!sh || sh.getLastRow() < 2) return null;
  const n = Math.min(sh.getLastRow() - 1, 1500);
  const vals = sh.getRange(sh.getLastRow() - n + 1, 1, n, 9).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][1]).toUpperCase() === code) {
      return { ts: new Date(vals[i][0]).getTime(), lat: Number(vals[i][2]), lon: Number(vals[i][3]), acc: vals[i][4] === "" ? null : Number(vals[i][4]),
               v: vals[i][5] === "" ? null : Number(vals[i][5]), batt: vals[i][7] === "" ? null : Number(vals[i][7]) };
    }
  }
  return null;
}

/** Supprime les feuilles de traces plus anciennes que la durée de conservation. */
function gpsNettoyer() { pourChaqueFiliale_(gpsNettoyer_, "gpsNettoyer"); }
function gpsNettoyer_() {
  const ss = gpsClasseur_();
  const limite = gpsNomJour_(Date.now() - CONFIG.GPS_CONSERVATION_JOURS * 86400000);
  let n = 0;
  ss.getSheets().forEach(function(sh) {
    if (/^T_\d{4}_\d{2}_\d{2}$/.test(sh.getName()) && sh.getName() < limite && ss.getSheets().length > 1) { ss.deleteSheet(sh); n++; }
  });
  return n;
}
/** À exécuter UNE fois dans l'éditeur : programme le nettoyage quotidien des traces. */
function installerNettoyageGps() {
  ScriptApp.getProjectTriggers().forEach(function(t) { if (t.getHandlerFunction() === "gpsNettoyer") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("gpsNettoyer").timeBased().everyDays(1).atHour(3).create();
}
/** À exécuter une fois dans l'éditeur : autorise Maps et vérifie le classeur de traces. */
function testChauffeurModule() {
  chauffeurPreparerFeuilles_();
  Logger.log("Clé GPS : " + gpsCle_());
  Logger.log("Classeur de traces : " + gpsClasseur_().getUrl());
  const r = Maps.newDirectionFinder().setOrigin(14.6928, -17.4467).setDestination(14.7167, -17.4677).setMode(Maps.DirectionFinder.Mode.DRIVING).getDirections();
  Logger.log("Maps OK : " + (r.routes && r.routes[0] ? r.routes[0].legs[0].distance.text : JSON.stringify(r).substring(0, 200)));
  misSheet_(); journeeSheet_();
  Logger.log("Chauffeurs : " + chauffeursCodes_().filter(function(c) { return c.ID; }).map(function(c) { return c.NOM + "=" + c.CODE_GPS; }).join(", "));
}

// ── Points clients ─────────────────────────────────────────────────────────────

function clientInterneParNom_(nom, liste) {
  const n = String(nom || "").trim().toLowerCase();
  if (!n) return null;
  let f = liste.find(function(c) { return String(c.NOM_CLIENT_NAV || "").trim().toLowerCase() === n; });
  if (!f && n.length > 6) f = liste.find(function(c) { const x = String(c.NOM_CLIENT_NAV || "").trim().toLowerCase(); return x.length > 6 && (x.indexOf(n) !== -1 || n.indexOf(x) !== -1); });
  return f || null;
}
function pointClient_(c) {
  if (!c) return null;
  const la = parseFloat(c.LAT), lo = parseFloat(c.LON);
  if (!isFinite(la) || !isFinite(lo)) return null;
  return { lat: la, lon: lo, rayon: parseFloat(c.RAYON_M) > 0 ? parseFloat(c.RAYON_M) : CONFIG.GPS_RAYON_DEFAUT_M,
           confirmePar: c.POINT_PAR || "", confirmeLe: c.POINT_LE ? String(c.POINT_LE) : "" };
}

// ── Journée du chauffeur ───────────────────────────────────────────────────────

function chauffeurJourneeDuJour_(chauffeurId) {
  const date = Utilities.formatDate(new Date(), "Africa/Dakar", "yyyy-MM-dd");
  const sh = journeeSheet_();
  const rows = sh.getLastRow() > 1 ? sheetToObjects(sh, COL_JOURNEE) : [];
  const j = rows.filter(function(r) { return r.CHAUFFEUR_ID === chauffeurId && toIsoDate_(r.DATE) === date; }).pop();
  return { sh: sh, date: date, ligne: j || null };
}
function journeeVue_(j) {
  if (!j) return null;
  return { debut: j.DEBUT ? new Date(j.DEBUT).toISOString() : null, fin: j.FIN ? new Date(j.FIN).toISOString() : null,
           actif: !!j.DEBUT && !j.FIN, kmReel: j.KM_REEL === "" ? null : Number(j.KM_REEL) };
}

function chauffeurJournee(params) {
  const u = ncUser_(params.acteurEmail);
  const ch = chauffeurParEmail_(u.EMAIL);
  if (!ch) throw new Error("Aucun chauffeur n'est rattaché à ce compte (voir Référentiels flotte)");
  const act = String(params.sens || "");
  const pos = params.position || {};
  const { sh, date, ligne } = chauffeurJourneeDuJour_(ch.ID);
  if (act === "start") {
    if (ligne && ligne.DEBUT && !ligne.FIN) return { ok: true, journee: journeeVue_(ligne) };
    if (ligne && ligne.FIN) { // reprise le même jour : on rouvre la journée
      sh.getRange(ligne._row, COL_JOURNEE.FIN).setValue(""); sh.getRange(ligne._row, COL_JOURNEE.KM_REEL).setValue("");
      return { ok: true, journee: journeeVue_(Object.assign({}, ligne, { FIN: "", KM_REEL: "" })) };
    }
    const t = now();
    sh.appendRow([genId(), ch.ID, date, t, "", isFinite(+pos.lat) ? +pos.lat : "", isFinite(+pos.lon) ? +pos.lon : "", "", "", ""]);
    return { ok: true, journee: { debut: t, fin: null, actif: true, kmReel: null } };
  }
  if (act === "stop") {
    if (!ligne || !ligne.DEBUT) throw new Error("La journée n'a pas été démarrée");
    if (ligne.FIN) return { ok: true, journee: journeeVue_(ligne) };
    const missions = sheetToObjects(misSheet_(), COL_MIS).filter(function(m) { return m.CHAUFFEUR_ID === ch.ID && (m.STATUT === "recupere" || m.STATUT === "arrive"); });
    if (missions.length) throw new Error(missions.length + " livraison(s) récupérée(s) mais pas encore terminée(s) : validez-les ou déclarez-les non livrées avant de finir la journée");
    const t = now();
    const ch2 = chauffeursCodes_().find(function(c) { return c.ID === ch.ID; });
    let km = "";
    try { km = gpsStats_(gpsPoints_(String(ch2.CODE_GPS).toUpperCase(), new Date(ligne.DEBUT).getTime(), Date.now())).distKm; } catch (e) {}
    sh.getRange(ligne._row, COL_JOURNEE.FIN, 1, 1).setValue(t);
    sh.getRange(ligne._row, COL_JOURNEE.FIN_LAT, 1, 3).setValues([[isFinite(+pos.lat) ? +pos.lat : "", isFinite(+pos.lon) ? +pos.lon : "", km]]);
    return { ok: true, journee: { debut: new Date(ligne.DEBUT).toISOString(), fin: t, actif: false, kmReel: km === "" ? null : km } };
  }
  throw new Error("Action de journée inconnue");
}

// ── Missions du chauffeur ──────────────────────────────────────────────────────

function chauffeurMissionVue_(e, cmd, suivi, mis, client) {
  const pt = pointClient_(client);
  return {
    expId: e.ID, numCmd: e.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "", client: cmd.NOM_CLIENT || "",
    adresse: client ? String(client.LIEU_LIVRAISON || "") : "",
    // Contact de CETTE livraison (donné par le commercial) ; à défaut, celui de la fiche client
    contact: e.CONTACT_NOM ? String(e.CONTACT_NOM) : (client ? String(client.CONTACT || "") : ""),
    telephone: e.CONTACT_TEL ? String(e.CONTACT_TEL) : (client ? String(client.TELEPHONE || "") : ""),
    contactDonneParCommercial: !!e.CONTACT_TEL, commentaireClient: client ? String(client.COMMENTAIRE || "") : "",
    commentaireLivraison: e.COMMENTAIRE_LIVRAISON ? String(e.COMMENTAIRE_LIVRAISON) : "",   // précision du commercial (ex. camion 12 m)
    demandeDecharge: !!(client && (client.DEMANDE_DECHARG === true || String(client.DEMANDE_DECHARG).toLowerCase() === "oui")),
    datePrevue: toIsoDate_(e.DATE_LIVRAISON_PREVUE), urgent: e.URGENT === true || String(e.URGENT).toUpperCase() === "TRUE",
    typeMouvement: (suivi && suivi.TYPE_MOUVEMENT) || "livraison", commentaire: (suivi && suivi.COMMENTAIRE) || "",
    etat: (suivi && suivi.ETAT) || "en_attente",
    statut: mis ? mis.STATUT : "a_recuperer",     // a_recuperer | recupere | arrive | livre | echec
    point: pt, pointConnu: !!pt,
    tRecupere: mis && mis.T_RECUPERE ? new Date(mis.T_RECUPERE).toISOString() : null,
    tArrive: mis && mis.T_ARRIVE ? new Date(mis.T_ARRIVE).toISOString() : null,
    tLivre: mis && mis.T_LIVRE ? new Date(mis.T_LIVRE).toISOString() : null,
    tEchec: mis && mis.T_ECHEC ? new Date(mis.T_ECHEC).toISOString() : null,
    echecMotif: mis ? mis.ECHEC_MOTIF || "" : "",
  };
}

/** Écran du chauffeur : sa journée, l'état de son suivi GPS et ses livraisons du jour. */
function getMissionsChauffeur(params) {
  const u = ncUser_(params.acteurEmail);
  const ch = chauffeurParEmail_(u.EMAIL);
  if (!ch) throw new Error("Aucun chauffeur n'est rattaché à ce compte (voir Référentiels flotte)");
  const today = Utilities.formatDate(new Date(), "Africa/Dakar", "yyyy-MM-dd");
  const cmds = getCmdsCache();
  const suivis = {}; sheetToObjects(getSheet("SUIVI_LIVRAISON_INTERNE"), COL_SUIVI_FLOTTE).forEach(function(s) { suivis[s.EXP_ID] = s; });
  const miss = {}; if (misSheet_().getLastRow() > 1) sheetToObjects(misSheet_(), COL_MIS).forEach(function(m) { miss[m.EXP_ID] = m; });
  const clients = sheetToObjects(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE);
  const liste = [];
  sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).forEach(function(e) {
    if (!e.ID || e.MODE_LIVRAISON !== "interne" || e.CHAUFFEUR_FLOTTE_ID !== ch.ID || e.ARCHIVED_AT) return;
    const cmd = cmds[e.CMD_ID] || {}, s = suivis[e.ID] || {}, m = miss[e.ID] || null;
    const etat = s.ETAT || "en_attente";
    const fini = etat === "livre" || etat === "non_livre" || etat === "partiel";
    const dateF = toIsoDate_(e.DATE_LIVRAISON_PREVUE);
    const termineAujourdhui = m && ((m.T_LIVRE && toIsoDate_(new Date(m.T_LIVRE)) === today) || (m.T_ECHEC && toIsoDate_(new Date(m.T_ECHEC)) === today));
    if (fini && !termineAujourdhui) return;
    if (!fini && dateF && dateF > today) return;
    liste.push(chauffeurMissionVue_(e, cmd, s, m, clientInterneParNom_(cmd.NOM_CLIENT, clients)));
  });
  const ordre = { arrive: 0, recupere: 1, a_recuperer: 2, livre: 3, echec: 3 };
  const rangs = rangsTournee_(today, ch.ID);
  liste.forEach(function(m) { m.rang = rangs[m.expId] || null; });
  liste.sort(function(a, b) { return (ordre[a.statut] - ordre[b.statut]) || ((b.urgent ? 1 : 0) - (a.urgent ? 1 : 0)) || ((a.rang || 999) - (b.rang || 999)); });
  const jn = chauffeurJourneeDuJour_(ch.ID).ligne;
  const pos = gpsDernierePosition_(String(ch.CODE_GPS).toUpperCase());
  return {
    chauffeur: { id: ch.ID, nom: ch.NOM, plaque: ch.PLAQUE, codeGps: ch.CODE_GPS },
    journee: journeeVue_(jn),
    gps: pos ? { dernierPointAt: new Date(pos.ts).toISOString(), ageMin: Math.round((Date.now() - pos.ts) / 60000), precisionM: pos.acc, batterie: pos.batt } : null,
    missions: liste,
    retours: retoursChauffeur_(ch),
    params: { rayonDefautM: CONFIG.GPS_RAYON_DEFAUT_M, photosMin: CONFIG.LIVRAISON_PHOTOS_MIN, photosMax: CONFIG.LIVRAISON_PHOTOS_MAX, silenceMin: CONFIG.GPS_SILENCE_ALERTE_MIN, blObligatoire: !!CONFIG.LIVRAISON_BL_OBLIGATOIRE },
  };
}

// ── Jalons : récupéré / arrivé / livré / non livré ─────────────────────────────

function chauffeurFixVerifie_(pos, tActionMs) {
  if (!pos || !isFinite(+pos.lat) || !isFinite(+pos.lon)) throw new Error("Position GPS absente : activez la localisation de l'appareil puis réessayez");
  if (pos.mock === true || String(pos.mock) === "true") throw new Error("Position simulée détectée : action refusée");
  const acc = pos.accuracy === undefined || pos.accuracy === null || pos.accuracy === "" ? null : +pos.accuracy;
  if (acc !== null && acc > CONFIG.GPS_PRECISION_MAX_M) throw new Error("Position trop imprécise (" + Math.round(acc) + " m) : sortez à l'air libre et réessayez");
  const fixMs = isFinite(+pos.fixTs) && +pos.fixTs > 0 ? +pos.fixTs : tActionMs;
  if (Math.abs(tActionMs - fixMs) > CONFIG.GPS_FRAICHEUR_S * 1000) throw new Error("Position GPS trop ancienne : réessayez");
  return { lat: +pos.lat, lon: +pos.lon, acc: acc, fixMs: fixMs };
}

function cmd0(e, cmds) { return cmds[e.CMD_ID] || {}; }

function chauffeurJalon(params) {
  const u = ncUser_(params.acteurEmail);
  const ch = chauffeurParEmail_(u.EMAIL);
  if (!ch) throw new Error("Aucun chauffeur n'est rattaché à ce compte");
  const act = String(params.jalon || "");
  if (["recupere", "arrive", "livre", "echec"].indexOf(act) === -1) throw new Error("Étape inconnue");
  const ids = Array.isArray(params.expIds) && params.expIds.length ? params.expIds.map(String) : [String(params.expId || "")];
  if (!ids[0]) throw new Error("expId requis");
  if (act !== "recupere" && ids.length > 1) throw new Error("Une seule livraison à la fois pour cette étape");

  // Heure réelle de l'action (l'appareil peut être hors ligne) : plausible = pas dans le futur, pas plus de 36 h dans le passé
  let tAct = params.clientTs ? gpsParseTs_(params.clientTs) : Date.now();
  if (tAct > Date.now() + 120000) throw new Error("L'heure de l'appareil est incorrecte (en avance) : corrigez-la");
  if (tAct < Date.now() - 36 * 3600000) throw new Error("Action trop ancienne pour être enregistrée");
  const fix = chauffeurFixVerifie_(params.position, tAct);
  const tIso = new Date(tAct).toISOString();

  const cmds = getCmdsCache();
  const expsAll = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP);
  const clients = sheetToObjects(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE);
  const sm = misSheet_();
  const resultats = [];

  ids.forEach(function(expId) {
    const e = expsAll.find(function(x) { return x.ID === expId; });
    if (!e) throw new Error("Livraison introuvable");
    if (e.MODE_LIVRAISON !== "interne" || e.CHAUFFEUR_FLOTTE_ID !== ch.ID) throw new Error("Cette livraison n'est pas la vôtre");
    const cmd = cmds[e.CMD_ID] || {};
    const client = clientInterneParNom_(cmd.NOM_CLIENT, clients);
    const pt = pointClient_(client);
    const mis0 = sheetToObjects(sm, COL_MIS).find(function(m) { return m.EXP_ID === expId; }) || null;
    const clientId = String(params.clientId || "");
    if (clientId && mis0 && String(mis0.CLIENT_IDS || "").indexOf(act + ":" + clientId) !== -1) { resultats.push({ expId: expId, doublon: true }); return; }

    // Enchaînement des étapes
    const st = mis0 ? mis0.STATUT : "a_recuperer";
    if (act === "recupere" && st !== "a_recuperer" && st !== "echec") throw new Error("Cette livraison est déjà récupérée");
    if (act === "arrive" && st !== "recupere") throw new Error(st === "a_recuperer" ? "Déclarez d'abord que vous avez récupéré la marchandise" : "Arrivée déjà enregistrée");
    if ((act === "livre" || act === "echec") && st === "a_recuperer") throw new Error("Déclarez d'abord que vous avez récupéré la marchandise");
    if ((act === "livre" || act === "echec") && (st === "livre")) throw new Error("Cette livraison est déjà validée");

    // Contrôle de la position par rapport au client
    let dist = null, horsZone = false, pointAConfirmer = false;
    if (act === "arrive" || act === "livre") {
      if (pt) {
        dist = Math.round(gpsDistM_(fix.lat, fix.lon, pt.lat, pt.lon));
        const tol = pt.rayon + Math.min(fix.acc || 0, 100);
        if (dist > tol) {
          const motif = String(params.horsZoneMotif || "").trim();
          if (motif.length < 5) {
            const err = new Error("Vous êtes à " + (dist >= 1000 ? (dist / 1000).toFixed(1) + " km" : dist + " m") + " de l'adresse du client (tolérance " + Math.round(tol) + " m). Rapprochez-vous, ou précisez pourquoi la livraison se fait ailleurs.");
            err.horsZone = true; throw err;
          }
          horsZone = true;
        }
      } else { pointAConfirmer = true; }
    }
    if (act === "livre") {
      const photos = Array.isArray(params.photos) ? params.photos : [];
      if (photos.length < CONFIG.LIVRAISON_PHOTOS_MIN) throw new Error("Au moins " + CONFIG.LIVRAISON_PHOTOS_MIN + " photo de la marchandise livrée est obligatoire");
      if (photos.length > CONFIG.LIVRAISON_PHOTOS_MAX) throw new Error("Maximum " + CONFIG.LIVRAISON_PHOTOS_MAX + " photos");
      const bl = Array.isArray(params.photosBl) ? params.photosBl : [];
      if (CONFIG.LIVRAISON_BL_OBLIGATOIRE && bl.length < 1) throw new Error("Photographiez le bon de livraison signé par le client");
      if (bl.length > 3) throw new Error("Maximum 3 photos du bon de livraison");
    }
    if (act === "echec") {
      if (String(params.motif || "").trim().length < 5) throw new Error("Indiquez la raison pour laquelle la livraison n'a pas pu être faite");
      if (!Array.isArray(params.photos) || !params.photos.length) throw new Error("Une photo est obligatoire (porte fermée, adresse introuvable…)");
    }

    // Plusieurs commandes dans la livraison : le chauffeur coche celles réellement livrées
    let livrees = [], nonLivrees = [];
    if (act === "livre" && Array.isArray(params.commandesLivrees)) {
      const liste = splitNumCmdNav(e.NUM_CMD_NAV_LOCAL || cmd.NUM_CMD_NAV || "");
      if (liste.length > 1) {
        const choisies = {}; params.commandesLivrees.forEach(function(x) { choisies[cmdCle_(x)] = true; });
        const inconnues = params.commandesLivrees.filter(function(x) { return !liste.some(function(n) { return cmdCle_(n) === cmdCle_(x); }); });
        if (inconnues.length) throw new Error("Commande inconnue pour cette livraison : " + inconnues.join(", "));
        livrees = liste.filter(function(n) { return choisies[cmdCle_(n)]; });
        nonLivrees = liste.filter(function(n) { return !choisies[cmdCle_(n)]; });
        if (!livrees.length) throw new Error("Cochez au moins une commande livrée (sinon déclarez « Livraison impossible »).");
        if (nonLivrees.length && String(params.motifPartiel || "").trim().length < 5) throw new Error("Indiquez pourquoi " + nonLivrees.join(", ") + " n'a pas été livrée.");
      }
    }

    // Livraison partielle déclarée par le chauffeur (une partie de la marchandise reste à livrer, même N° de commande)
    const partielReste = act === "livre" && (params.livraisonPartielle === true || String(params.livraisonPartielle) === "true");
    if (partielReste && !nonLivrees.length && String(params.motifPartiel || "").trim().length < 5) throw new Error("Indiquez ce qui reste à livrer (quantités, références…).");

    // Photos / signature sur Drive (hors verrou : la création du dossier prend elle-même un verrou)
    let nbPhotos = 0, sigId = "", nbBl = 0;
    if (act === "livre" || act === "echec") {
      (params.photos || []).forEach(function(d) { savePhotoToDrive_(e, d, act === "livre" ? "livraison_client" : "echec_livraison", u.EMAIL, u.NOM); nbPhotos++; });
    }
    if (act === "livre") (params.photosBl || []).forEach(function(d) { savePhotoToDrive_(e, d, "bl_signe", u.EMAIL, u.NOM); nbBl++; });
    if (act === "livre" && params.signature) {
      const r = savePhotoToDrive_(e, params.signature, "signature", u.EMAIL, u.NOM);
      sigId = r.id;
    }
    let reserveTxt = "";
    if (act === "livre") reserveTxt = reserveEnregistrer_(e, ch, u, params);

    // Ligne de mission (verrou court)
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    let row;
    try {
      const m = sheetToObjects(sm, COL_MIS).find(function(x) { return x.EXP_ID === expId; });
      if (m) row = m._row; else { sm.appendRow(new Array(MIS_HEADERS.length).fill("")); row = sm.getLastRow(); sm.getRange(row, COL_MIS.ID).setValue(genId()); sm.getRange(row, COL_MIS.EXP_ID, 1, 3).setValues([[expId, ch.ID, u.EMAIL]]); }
      const set = function(c, v) { sm.getRange(row, c).setValue(v); };
      const ids0 = String((m && m.CLIENT_IDS) || "");
      if (clientId) set(COL_MIS.CLIENT_IDS, (ids0 ? ids0 + "|" : "") + act + ":" + clientId);
      set(COL_MIS.FIX_PRECISION_M, fix.acc === null ? "" : Math.round(fix.acc));
      if (act === "recupere") {
        sm.getRange(row, COL_MIS.STATUT).setValue("recupere");
        sm.getRange(row, COL_MIS.T_RECUPERE, 1, 3).setValues([[tIso, fix.lat, fix.lon]]);
        sm.getRange(row, COL_MIS.T_ARRIVE, 1, 4).setValues([["", "", "", ""]]);
        sm.getRange(row, COL_MIS.T_LIVRE, 1, 4).setValues([["", "", "", ""]]);
        set(COL_MIS.T_ECHEC, ""); set(COL_MIS.ECHEC_MOTIF, "");
      } else if (act === "arrive") {
        set(COL_MIS.STATUT, "arrive");
        sm.getRange(row, COL_MIS.T_ARRIVE, 1, 4).setValues([[tIso, fix.lat, fix.lon, dist === null ? "" : dist]]);
        set(COL_MIS.POINT_A_CONFIRMER, pointAConfirmer);
        if (horsZone) set(COL_MIS.HORS_ZONE, true);
      } else if (act === "livre") {
        set(COL_MIS.STATUT, "livre");
        if (!m || !m.T_ARRIVE) sm.getRange(row, COL_MIS.T_ARRIVE, 1, 4).setValues([[tIso, fix.lat, fix.lon, dist === null ? "" : dist]]);
        sm.getRange(row, COL_MIS.T_LIVRE, 1, 4).setValues([[tIso, fix.lat, fix.lon, dist === null ? "" : dist]]);
        set(COL_MIS.HORS_ZONE, !!(horsZone || (m && m.HORS_ZONE === true)));
        set(COL_MIS.POINT_A_CONFIRMER, pointAConfirmer);
        set(COL_MIS.SIGNATAIRE, String(params.signataire || "").trim().substring(0, 80));
        set(COL_MIS.SIGNATURE_ID, sigId);
        set(COL_MIS.NB_PHOTOS, nbPhotos);
        set(COL_MIS.COMMENTAIRE, [horsZone ? "Hors zone : " + String(params.horsZoneMotif || "") : "", String(params.commentaire || "")].filter(Boolean).join(" — ").substring(0, 300));
        set(COL_MIS.ALERTES, [horsZone ? "HORS_ZONE" : "", pointAConfirmer ? "POINT_A_CONFIRMER" : "", sigId ? "" : "SANS_SIGNATURE", nbBl ? "" : "SANS_BL", reserveTxt ? "RESERVE" : "", (nonLivrees.length || partielReste) ? "PARTIEL" : ""].filter(Boolean).join(","));
        if (reserveTxt) set(COL_MIS.RESERVES, reserveTxt);
      } else if (act === "echec") {
        set(COL_MIS.STATUT, "echec");
        sm.getRange(row, COL_MIS.T_ECHEC).setValue(tIso);
        set(COL_MIS.ECHEC_MOTIF, String(params.motif).trim().substring(0, 300));
        set(COL_MIS.NB_PHOTOS, nbPhotos);
        sm.getRange(row, COL_MIS.LIV_LAT, 1, 3).setValues([[fix.lat, fix.lon, ""]]);
      }
    } finally { lock.releaseLock(); }

    // Événements + suivi flotte
    const lieu = fix.lat.toFixed(5) + "," + fix.lon.toFixed(5) + (fix.acc !== null ? " ±" + Math.round(fix.acc) + " m" : "");
    const JAL = { recupere: "CHAUFFEUR_RECUPERE", arrive: "CHAUFFEUR_ARRIVE", livre: "CHAUFFEUR_LIVRE", echec: "CHAUFFEUR_ECHEC" };
    addEvenement(expId, JAL[act], u.EMAIL, ch.NOM, tIso,
      lieu + (dist !== null ? " — à " + dist + " m du client" : "") + (horsZone ? " — HORS ZONE : " + String(params.horsZoneMotif || "") : "") +
      (pointAConfirmer ? " — adresse du client à confirmer" : "") +
      (act === "recupere" && Array.isArray(params.bonsScannes) && params.bonsScannes.indexOf(expId) !== -1 ? " — bon de livraison scanné (commande vérifiée)" : "") + (act === "echec" ? " — " + String(params.motif) : "") +
      (act === "livre" ? " — " + nbPhotos + " photo(s) de marchandise" + (nbBl ? ", " + nbBl + " photo(s) du BL signé" : "") + (sigId ? ", signée" + (params.signataire ? " par " + params.signataire : "") : ", sans signature") : "") +
      (act === "livre" && livrees.length ? " — commandes livrées : " + livrees.join(", ") : "") +
      (nonLivrees.length ? " — NON LIVRÉES : " + nonLivrees.join(", ") + " (" + String(params.motifPartiel || "").trim() + ")" : ""));
    if (nonLivrees.length) {
      // L'expédition ne garde que ce qui a été livré : les commandes rapportées peuvent être reprogrammées par le commercial
      updateExpCol(expId, COL_EXP.NUM_CMD_NAV_LOCAL, livrees.join(" / "));
      addEvenement(expId, "LIVRAISON_PARTIELLE", u.EMAIL, ch.NOM, tIso, "Livrées : " + livrees.join(", ") + " — non livrées (à reprogrammer) : " + nonLivrees.join(", ") + " — " + String(params.motifPartiel || "").trim());
      alerteFlotte_("part_" + expId, "LIVRAISON_PARTIELLE", "Livraison partielle — " + (cmd0(e, cmds).NOM_CLIENT || ""),
        ch.NOM + " n'a pas livré : " + nonLivrees.join(", ") + ". Motif : " + String(params.motifPartiel || "").trim() + ". À reprogrammer par le commercial.", { chauffeurId: ch.ID, expId: expId, ttl: 21600 });
    }
    if (partielReste && !nonLivrees.length) {
      addEvenement(expId, "LIVRAISON_PARTIELLE", u.EMAIL, ch.NOM, tIso, "Livraison partielle — reste à livrer : " + String(params.motifPartiel || "").trim());
      alerteFlotte_("part_" + expId, "LIVRAISON_PARTIELLE", "Livraison partielle — " + (cmd0(e, cmds).NOM_CLIENT || ""),
        ch.NOM + " a livré une partie seulement. Reste à livrer : " + String(params.motifPartiel || "").trim() + ". Le commercial peut reprogrammer le reliquat avec le même N° de commande.", { chauffeurId: ch.ID, expId: expId, ttl: 21600 });
    }
    try {
      if (act === "recupere") updateSuiviLivraison({ expId: expId, etat: "recupere" });
      if (act === "livre" && (nonLivrees.length || partielReste)) updateSuiviLivraison({ expId: expId, etat: "partiel", raisonNonLivre: (nonLivrees.length ? "Non livrées : " + nonLivrees.join(", ") + " — " : "Reste à livrer : ") + String(params.motifPartiel || "").trim(), dateReelle: Utilities.formatDate(new Date(tAct), "Africa/Dakar", "yyyy-MM-dd") });
      else if (act === "livre") updateSuiviLivraison({ expId: expId, etat: "livre", dateReelle: Utilities.formatDate(new Date(tAct), "Africa/Dakar", "yyyy-MM-dd") });
      if (act === "echec") updateSuiviLivraison({ expId: expId, etat: "non_livre", raisonNonLivre: String(params.motif).trim() });
    } catch (err) { console.error("suivi flotte : " + err.message); }
    if (act === "recupere") { try { lienSuiviCreer_(expId, ch.ID); } catch (err) { console.error("lien suivi : " + err.message); } }
    if (act === "recupere") { try { notifClient_("en_route", expId, { auto: true, chauffeurNom: String(ch.NOM).trim().split(/\s+/)[0] }); } catch (err) { console.error("message client : " + err.message); } }
    if (horsZone) alerteFlotte_("hz_" + expId, "HORS_ZONE", "Livraison hors zone — " + (cmd0(e, cmds).NOM_CLIENT || ""), ch.NOM + " a validé " + (act === "arrive" ? "son arrivée" : "la livraison") + " à " + dist + " m de l'adresse du client. Motif : " + String(params.horsZoneMotif || ""), { chauffeurId: ch.ID, expId: expId, ttl: 21600 });
    if (act === "livre" || act === "echec") { try { lienSuiviFermer_(expId); } catch (err) { console.error("lien suivi : " + err.message); } }
    if (act === "livre") { try { notifClient_("livre", expId, { auto: true }); } catch (err) { console.error("message client : " + err.message); } }
    if (act === "livre" || act === "echec") { try { chauffeurAnalyser_(expId); } catch (err) { console.error("analyse trajet : " + err.message); } }
    if (act === "livre") { try { bonLivraisonPdf_(expId, true); } catch (err) { console.error("bon PDF : " + err.message); addEvenement(expId, "BL_PDF_ERREUR", u.EMAIL, ch.NOM, now(), String(err.message).substring(0, 200)); } }
    resultats.push({ expId: expId, dist: dist, horsZone: horsZone, pointAConfirmer: pointAConfirmer });
  });
  return { ok: true, resultats: resultats };
}

// ── Analyse du trajet (réel vs meilleur itinéraire) ────────────────────────────

function chauffeurAnalyser_(expId) {
  const sm = misSheet_();
  const toutes = sheetToObjects(sm, COL_MIS);
  const m = toutes.find(function(x) { return x.EXP_ID === expId; });
  if (!m || !m.T_RECUPERE) return null;
  const fin = new Date(m.T_LIVRE || m.T_ECHEC || m.T_ARRIVE || Date.now()).getTime();
  const chauff = chauffeursCodes_().find(function(c) { return c.ID === m.CHAUFFEUR_ID; });
  if (!chauff) return null;
  // Départ du trajet : récupération, ou fin de la livraison précédente du même chauffeur si elle est postérieure
  let debut = new Date(m.T_RECUPERE).getTime(), oLat = Number(m.REC_LAT), oLon = Number(m.REC_LON);
  toutes.forEach(function(o) {
    if (o.EXP_ID === expId || o.CHAUFFEUR_ID !== m.CHAUFFEUR_ID) return;
    const t = new Date(o.T_LIVRE || o.T_ECHEC || 0).getTime();
    if (t && t < fin && t > debut) { debut = t; oLat = Number(o.LIV_LAT); oLon = Number(o.LIV_LON); }
  });
  const dLat = Number(m.LIV_LAT || m.ARR_LAT), dLon = Number(m.LIV_LON || m.ARR_LON);
  const pts = gpsPoints_(String(chauff.CODE_GPS).toUpperCase(), debut, fin);
  const st = gpsStats_(pts);
  const alleges = gpsAlleger_(pts, 25, 400);
  const maj = {};
  maj[COL_MIS.DUREE_REEL_MIN] = Math.round((fin - debut) / 60000);
  maj[COL_MIS.ARRET_MIN] = st.arretMin;
  maj[COL_MIS.DIST_REEL_KM] = pts.length >= 2 ? st.distKm : "";
  maj[COL_MIS.TRACE_REEL] = alleges.length >= 2 ? gpsEncode_(alleges.map(function(p) { return [p.lat, p.lon]; })) : "";
  if (isFinite(oLat) && isFinite(oLon) && isFinite(dLat) && isFinite(dLon)) {
    try {
      const r = Maps.newDirectionFinder().setOrigin(oLat, oLon).setDestination(dLat, dLon).setMode(Maps.DirectionFinder.Mode.DRIVING).getDirections();
      const leg = r.routes && r.routes[0] && r.routes[0].legs && r.routes[0].legs[0];
      if (leg) {
        maj[COL_MIS.DIST_OPT_KM] = Math.round(leg.distance.value / 100) / 10;
        maj[COL_MIS.DUREE_OPT_MIN] = Math.round(leg.duration.value / 60);
        maj[COL_MIS.TRACE_OPT] = r.routes[0].overview_polyline ? r.routes[0].overview_polyline.points : "";
        if (pts.length >= 2 && leg.distance.value > 300) maj[COL_MIS.DETOUR_PCT] = Math.round((st.distKm * 1000 - leg.distance.value) / leg.distance.value * 100);
      }
    } catch (e) { console.error("Maps : " + e.message); }
  }
  Object.keys(maj).forEach(function(c) { sm.getRange(m._row, Number(c)).setValue(maj[c]); });
  return maj;
}

// ── Vues pour le responsable des chauffeurs ────────────────────────────────────

function flotteAutorise_(email) {
  const u = ncUser_(email);
  if (["admin", "chef_flotte", "coordinateur", "controleur"].indexOf(u.ROLE) === -1 && !(u.SUPERVISEUR_FLOTTE === true || String(u.SUPERVISEUR_FLOTTE).toUpperCase() === "TRUE")) {
    throw new Error("Réservé au responsable des chauffeurs");
  }
  return u;
}
function iso_(v) { if (!v) return null; const d = new Date(v); return isNaN(d.getTime()) ? null : d.toISOString(); }

/** Carte en direct : dernière position, état de la journée et livraison en cours de chaque chauffeur. */
function getFlotteLive(params) {
  flotteAutorise_(params.acteurEmail);
  const chs = chauffeursCodes_().filter(function(c) { return c.ID && c.ACTIF !== false && String(c.ACTIF).toUpperCase() !== "FALSE"; });
  const today = Utilities.formatDate(new Date(), "Africa/Dakar", "yyyy-MM-dd");
  const jr = {}; const sj = journeeSheet_();
  if (sj.getLastRow() > 1) sheetToObjects(sj, COL_JOURNEE).forEach(function(j) { if (toIsoDate_(j.DATE) === today) jr[j.CHAUFFEUR_ID] = j; });
  const cmds = getCmdsCache();
  const exps = {}; sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).forEach(function(e) { exps[e.ID] = e; });
  const miss = misSheet_().getLastRow() > 1 ? sheetToObjects(misSheet_(), COL_MIS) : [];
  const liste = chs.map(function(c) {
    const p = gpsDernierePosition_(String(c.CODE_GPS).toUpperCase());
    const j = jr[c.ID] || null;
    const mc = miss.filter(function(m) { return m.CHAUFFEUR_ID === c.ID; });
    const encours = mc.filter(function(m) { return m.STATUT === "recupere" || m.STATUT === "arrive"; });
    const duJour = mc.filter(function(m) { return [m.T_RECUPERE, m.T_LIVRE, m.T_ECHEC].some(function(t) { return t && toIsoDate_(new Date(t)) === today; }); });
    const age = p ? Math.round((Date.now() - p.ts) / 60000) : null;
    const actif = !!(j && j.DEBUT && !j.FIN);
    return {
      id: c.ID, nom: c.NOM, plaque: c.PLAQUE, site: c.SITE, codeGps: c.CODE_GPS, email: c.EMAIL || "",
      journee: journeeVue_(j),
      position: p ? { lat: p.lat, lon: p.lon, at: new Date(p.ts).toISOString(), ageMin: age, precisionM: p.acc, vitesseKmh: p.v, batterie: p.batt } : null,
      silencieux: actif && (age === null || age > CONFIG.GPS_SILENCE_ALERTE_MIN),
      enCours: encours.map(function(m) { const e = exps[m.EXP_ID] || {}, cm = cmds[e.CMD_ID] || {}; return { expId: m.EXP_ID, numCmd: e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "", client: cm.NOM_CLIENT || "", statut: m.STATUT }; }),
      jour: { livrees: duJour.filter(function(m) { return m.STATUT === "livre"; }).length, echecs: duJour.filter(function(m) { return m.STATUT === "echec"; }).length },
    };
  });
  return { ok: true, chauffeurs: liste, silenceMin: CONFIG.GPS_SILENCE_ALERTE_MIN, at: now() };
}

/** Trace d'une journée (allégée) + livraisons du jour d'un chauffeur. */
function getTrajetChauffeur(params) {
  flotteAutorise_(params.acteurEmail);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(params.date || "")) ? params.date : Utilities.formatDate(new Date(), "Africa/Dakar", "yyyy-MM-dd");
  const ch = chauffeursCodes_().find(function(c) { return c.ID === params.chauffeurId; });
  if (!ch) throw new Error("Chauffeur introuvable");
  const t1 = new Date(date + "T00:00:00+00:00").getTime(), t2 = t1 + 86400000 - 1; // Dakar = UTC+0
  const pts = gpsPoints_(String(ch.CODE_GPS).toUpperCase(), t1, t2);
  const st = gpsStats_(pts);
  const cmds = getCmdsCache(); const exps = {};
  sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).forEach(function(e) { exps[e.ID] = e; });
  const missions = (misSheet_().getLastRow() > 1 ? sheetToObjects(misSheet_(), COL_MIS) : []).filter(function(m) {
    return m.CHAUFFEUR_ID === ch.ID && [m.T_RECUPERE, m.T_LIVRE, m.T_ECHEC].some(function(t) { return t && toIsoDate_(new Date(t)) === date; });
  }).map(function(m) { return missionResume_(m, exps[m.EXP_ID] || {}, cmds); });
  const jn = journeeSheet_().getLastRow() > 1 ? sheetToObjects(journeeSheet_(), COL_JOURNEE).find(function(j) { return j.CHAUFFEUR_ID === ch.ID && toIsoDate_(j.DATE) === date; }) : null;
  return {
    ok: true, chauffeur: { id: ch.ID, nom: ch.NOM, plaque: ch.PLAQUE }, date: date, journee: journeeVue_(jn), kmReel: st.distKm, arretMin: st.arretMin,
    nbPoints: pts.length, points: gpsAlleger_(pts, 20, 1500).map(function(p) { return [Math.round(p.lat * 1e6) / 1e6, Math.round(p.lon * 1e6) / 1e6, p.t, p.v === null ? null : Math.round(p.v)]; }),
    missions: missions,
  };
}

function missionResume_(m, e, cmds) {
  const cm = cmds[e.CMD_ID] || {};
  const n = function(v) { return v === "" || v === null || v === undefined ? null : Number(v); };
  return {
    expId: m.EXP_ID, numCmd: e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "", client: cm.NOM_CLIENT || "", statut: m.STATUT,
    tRecupere: iso_(m.T_RECUPERE), tArrive: iso_(m.T_ARRIVE), tLivre: iso_(m.T_LIVRE), tEchec: iso_(m.T_ECHEC),
    recup: n(m.REC_LAT) !== null ? { lat: n(m.REC_LAT), lon: n(m.REC_LON) } : null,
    livraison: n(m.LIV_LAT) !== null ? { lat: n(m.LIV_LAT), lon: n(m.LIV_LON) } : null,
    distClientM: n(m.LIV_DIST_M), horsZone: m.HORS_ZONE === true || String(m.HORS_ZONE).toUpperCase() === "TRUE",
    pointAConfirmer: m.POINT_A_CONFIRMER === true || String(m.POINT_A_CONFIRMER).toUpperCase() === "TRUE",
    signataire: m.SIGNATAIRE || "", signee: !!m.SIGNATURE_ID, nbPhotos: n(m.NB_PHOTOS) || 0, echecMotif: m.ECHEC_MOTIF || "", commentaire: m.COMMENTAIRE || "",
    distReelKm: n(m.DIST_REEL_KM), distOptKm: n(m.DIST_OPT_KM), dureeReelMin: n(m.DUREE_REEL_MIN), dureeOptMin: n(m.DUREE_OPT_MIN),
    detourPct: n(m.DETOUR_PCT), arretMin: n(m.ARRET_MIN), reserves: m.RESERVES || "", blFileId: m.BL_FILE_ID || "",
  };
}

/** Preuve complète d'une livraison : étapes, positions, trajet réel / optimal, photos et signature. */
function getPreuveLivraison(params) {
  flotteAutorise_(params.acteurEmail);
  const expId = String(params.expId || "");
  const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === expId; });
  if (!e) throw new Error("Livraison introuvable");
  const m = misSheet_().getLastRow() > 1 ? sheetToObjects(misSheet_(), COL_MIS).find(function(x) { return x.EXP_ID === expId; }) : null;
  const cmds = getCmdsCache(), cm = cmds[e.CMD_ID] || {};
  const client = clientInterneParNom_(cm.NOM_CLIENT, sheetToObjects(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE));
  const phs = getSheet("PHOTOS_CHARGEMENT").getLastRow() > 1
    ? sheetToObjects(getSheet("PHOTOS_CHARGEMENT"), COL_PHC).filter(function(r) { return r.EXP_ID === expId && !r.SUPPRIME && ["livraison_client", "bl_signe", "signature", "echec_livraison", "reserve_livraison", "bl_pdf"].indexOf(r.TYPE) !== -1; }) : [];
  return {
    ok: true, expId: expId, numCmd: e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "", client: cm.NOM_CLIENT || "", clientId: client ? client.ID : null,
    adresse: client ? String(client.LIEU_LIVRAISON || "") : "", point: pointClient_(client),
    mission: m ? missionResume_(m, e, cmds) : null,
    traceReel: m ? m.TRACE_REEL || "" : "", traceOpt: m ? m.TRACE_OPT || "" : "",
    fichiers: phs.map(function(r) { return { id: r.ID, fileId: r.FILE_ID, type: r.TYPE, at: iso_(r.TIMESTAMP), acteurNom: r.ACTEUR_NOM, url: r.FILE_URL }; }),
    avis: (function() { const l = rows_(lienSheet_(), COL_LIEN).filter(function(x) { return x.EXP_ID === expId && x.NOTE; }).pop(); return l ? { note: Number(l.NOTE), commentaire: l.COMMENTAIRE || "", at: iso_(l.AVIS_LE) } : null; })(),
  };
}

/** Renvoie une image de preuve (data URL) : le responsable n'a pas besoin d'accès au Drive. */
function getPreuveFichier(params) {
  flotteAutorise_(params.acteurEmail);
  const fid = String(params.fileId || "");
  const ok = getSheet("PHOTOS_CHARGEMENT").getLastRow() > 1 &&
    sheetToObjects(getSheet("PHOTOS_CHARGEMENT"), COL_PHC).some(function(r) { return r.FILE_ID === fid && !r.SUPPRIME; });
  if (!ok) throw new Error("Fichier inconnu");
  const blob = DriveApp.getFileById(fid).getBlob();
  return { ok: true, dataUrl: "data:" + blob.getContentType() + ";base64," + Utilities.base64Encode(blob.getBytes()) };
}

/** Enregistre l'adresse GPS d'un client (au premier passage, depuis la position de livraison ou un point choisi). */
function confirmerPointClient(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé au responsable des chauffeurs");
  const lat = parseFloat(params.lat), lon = parseFloat(params.lon);
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error("Coordonnées invalides");
  const rayon = parseFloat(params.rayon) > 0 ? Math.min(parseFloat(params.rayon), 2000) : CONFIG.GPS_RAYON_DEFAUT_M;
  chauffeurPreparerFeuilles_();
  const sh = getSheet("CLIENTS_LIVRAISON_INTERNE");
  const c = sheetToObjects(sh, COL_CLIENTS_INTERNE).find(function(x) { return String(x.ID) === String(params.clientId); });
  if (!c) throw new Error("Client introuvable dans la liste des clients de livraison interne");
  sh.getRange(c._row, COL_CLIENTS_INTERNE.LAT, 1, 5).setValues([[lat, lon, rayon, u.NOM || u.EMAIL, now()]]);
  // Les livraisons de ce client qui attendaient la confirmation sont revalidées contre le nouveau point
  const sm = misSheet_(); let nb = 0;
  if (sm.getLastRow() > 1) {
    const cmds = getCmdsCache(); const exps = {};
    sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).forEach(function(e) { exps[e.ID] = e; });
    sheetToObjects(sm, COL_MIS).forEach(function(m) {
      if (!(m.POINT_A_CONFIRMER === true || String(m.POINT_A_CONFIRMER).toUpperCase() === "TRUE")) return;
      const cm = cmds[(exps[m.EXP_ID] || {}).CMD_ID] || {};
      const cc = clientInterneParNom_(cm.NOM_CLIENT, [c]);
      if (!cc) return;
      const d = Math.round(gpsDistM_(Number(m.LIV_LAT), Number(m.LIV_LON), lat, lon));
      sm.getRange(m._row, COL_MIS.POINT_A_CONFIRMER).setValue(false);
      sm.getRange(m._row, COL_MIS.LIV_DIST_M).setValue(d);
      if (d > rayon) sm.getRange(m._row, COL_MIS.HORS_ZONE).setValue(true);
      nb++;
    });
  }
  return { ok: true, livraisonsMisesAJour: nb };
}

/** Clé et codes à saisir dans l'application Traccar Client de chaque appareil. */
function getConfigGps(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé au responsable des chauffeurs");
  return { ok: true, cle: gpsCle_(), filiale: FILIALE_ID_, parametreFiliale: estPrincipale_() ? "" : "filiale=" + FILIALE_ID_, chauffeurs: chauffeursCodes_().filter(function(c) { return c.ID; })
    .map(function(c) { return { id: c.ID, nom: c.NOM, plaque: c.PLAQUE, codeGps: c.CODE_GPS, email: c.EMAIL || "", actif: c.ACTIF !== false && String(c.ACTIF).toUpperCase() !== "FALSE" }; }) };
}

// ═══════════════════════════════════════════════════════════════════════════════
// MODULE CHAUFFEUR II — alertes, véhicules, tournée, réserves, bon de livraison PDF,
// notation, lien de suivi client, rapport hebdomadaire, sauvegarde quotidienne
// ═══════════════════════════════════════════════════════════════════════════════

CONFIG.ARRET_ALERTE_MIN      = 25;     // chauffeur immobile en route depuis plus de N minutes
CONFIG.TRAJET_ALERTE_MIN     = 120;    // « récupéré » depuis plus de N minutes sans être arrivé
CONFIG.JOURNEE_HEURE_MAX     = 9.5;    // 09h30 : journée non démarrée malgré des livraisons attribuées
CONFIG.BATTERIE_ALERTE       = 15;     // % de batterie de l'appareil du chauffeur
CONFIG.ENTRETIEN_ALERTE_KM   = 500;    // prévenir N km avant l'entretien
CONFIG.SUIVI_URL_BASE        = "https://fadbazz-bot.github.io/dmc-livraisons/#/suivi/";
CONFIG.SUIVI_VALIDITE_H      = 14;     // validité du lien à partir de « récupéré »
CONFIG.SUIVI_APRES_LIVRAISON_H = 72;   // le lien reste ouvert N heures après la livraison (avis et réclamation du client)
CONFIG.SAUVEGARDES_GARDER    = 14;     // nombre de sauvegardes quotidiennes conservées
CONFIG.FRONTEND_URL          = "https://fadbazz-bot.github.io/dmc-livraisons/";

const COL_CTRL = { ID:1, CHAUFFEUR_ID:2, CHAUFFEUR_NOM:3, PLAQUE:4, DATE:5, TYPE:6, TS:7, KM:8, CARBURANT:9, ETAT:10, REMARQUE:11, FICHIERS:12, LAT:13, LON:14, CLIENT_ID:15, PROPRETE:16, FICHIERS_COMPTEUR:17, CHECKLIST:18 };
const CTRL_HEADERS = ["ID","ChauffeurId","Chauffeur","Plaque","Date","Type","Ts","Km","Carburant","Etat","Remarque","Fichiers","Lat","Lon","ClientId","Proprete","FichiersCompteur","Checklist"];
const COL_PLEIN = { ID:1, CHAUFFEUR_ID:2, CHAUFFEUR_NOM:3, PLAQUE:4, TS:5, LITRES:6, MONTANT:7, KM:8, REMARQUE:9, CLIENT_ID:10 };
const PLEIN_HEADERS = ["ID","ChauffeurId","Chauffeur","Plaque","Ts","Litres","MontantFCFA","Km","Remarque","ClientId"];
const COL_VEH = { PLAQUE:1, LIBELLE:2, INTERVALLE_KM:3, DERNIER_KM:4, DERNIER_DATE:5, NOTES:6, CAPACITE_T:7 };
const VEH_HEADERS = ["Plaque","Libelle","IntervalleEntretienKm","DernierEntretienKm","DernierEntretienDate","Notes","CapaciteT"];
const COL_LIEN = { TOKEN:1, EXP_ID:2, CHAUFFEUR_ID:3, CREE_LE:4, EXPIRE_LE:5, REVOQUE:6, NOTE:7, COMMENTAIRE:8, AVIS_LE:9, VUES:10, DERNIERE_VUE:11 };
const LIEN_HEADERS = ["Token","ExpId","ChauffeurId","CreeLe","ExpireLe","Revoque","Note","Commentaire","AvisLe","Vues","DerniereVue"];
const ALERTE_HEADERS = ["Ts","Type","ChauffeurId","ExpId","Titre","Texte"];
const CARBURANTS = ["plein", "3/4", "1/2", "1/4", "reserve"];
const RESERVE_TYPES = { colis_abime: "Colis abîmé", manquant: "Marchandise manquante", refus_partiel: "Refus partiel du client", autre: "Autre réserve" };

NC_TYPES.RESERVE_LIVRAISON = { label: "Réserve à la livraison (colis abîmé, manquant…)", actif: true };

function ctrlSheet_()  { return chauffeurFeuille_("CONTROLES_VEHICULE", CTRL_HEADERS, [5]); }
function pleinSheet_() { return chauffeurFeuille_("PLEINS_CARBURANT", PLEIN_HEADERS); }
function vehSheet_()   { return chauffeurFeuille_("VEHICULES_FLOTTE", VEH_HEADERS, [5]); }
function lienSheet_()  { return chauffeurFeuille_("SUIVI_CLIENT_LIENS", LIEN_HEADERS); }
function alerteSheet_(){ return chauffeurFeuille_("ALERTES_FLOTTE", ALERTE_HEADERS); }
function rows_(sh, cols) { return sh.getLastRow() > 1 ? sheetToObjects(sh, cols) : []; }
function actifChauffeur_(c) { return c.ID && c.ACTIF !== false && String(c.ACTIF).toUpperCase() !== "FALSE"; }
function dakarJour_(ms) { return Utilities.formatDate(new Date(ms === undefined ? Date.now() : ms), "Africa/Dakar", "yyyy-MM-dd"); }
function esc_(s) { return String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function chauffeurDe_(params) {
  const u = ncUser_(params.acteurEmail);
  const ch = chauffeurParEmail_(u.EMAIL);
  if (!ch) throw new Error("Aucun chauffeur n'est rattaché à ce compte");
  return { u: u, ch: ch };
}

// ── Alertes ────────────────────────────────────────────────────────────────────

function destinatairesFlotte_() {
  const l = rows_(getSheet("UTILISATEURS"), COL_USR)
    .filter(function(u) { return u.ACTIF && u.EMAIL && u.ROLE === "chef_flotte"; }).map(function(u) { return String(u.EMAIL).toLowerCase(); });
  if (emailAdmin_()) l.push(String(emailAdmin_()).toLowerCase());
  return l.filter(function(x, i) { return l.indexOf(x) === i; });
}

const ALERTE_EMOJI = { GPS_COUPE: "📡", ARRET_PROLONGE: "⏸️", TRAJET_LONG: "🐢", HORS_ZONE: "📍", BATTERIE: "🔋", JOURNEE_NON_DEMARREE: "⏰",
  VEHICULE: "🚧", ENTRETIEN: "🔧", RESERVE: "⚠️", AVIS_NEGATIF: "😟", KM_INCOHERENT: "🔢",
  PROGRAMMATION: "🗓️", ACCIDENT: "🚨", SURCHARGE: "⚖️", PROPRETE: "🧽", KM_ECART: "🧮", DOCUMENT: "📄", CARBURANT: "🛢️", CHECKLIST: "🧰", RDV: "📅", RECLAMATION: "📣", ATELIER: "🔧", RETOUR: "↩️", LIVRAISON_PARTIELLE: "📦" };

/** Envoie une alerte (Google Chat + email) une seule fois par « cle » pendant « ttl » secondes. */
function alerteFlotte_(cle, type, titre, texte, opts) {
  opts = opts || {};
  const cache = cacheF_();
  const k = "alf_" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, cle)).substring(0, 22);
  if (cache.get(k)) return false;
  cache.put(k, "1", Math.min(opts.ttl || 21600, 21600));
  try { alerteSheet_().appendRow([now(), type, opts.chauffeurId || "", opts.expId || "", titre, texte]); } catch (e) { console.error("alerte log : " + e.message); }
  const emoji = ALERTE_EMOJI[type] || "🔔";
  const lien = frontUrl_() + (opts.page || "#/flotte/carte");
  try { sendChatMessage({ text: emoji + " *" + titre + "*\n" + texte + "\n" + lien }); } catch (e) { console.error("alerte chat : " + e.message); }
  try {
    const to = opts.dest || destinatairesFlotte_();
    if (to.length) GmailApp.sendEmail(to.join(","), "[DMC Flotte] " + titre, texte + "\n\n" + lien + "\n\n— DMC Livraisons", { name: "DMC Livraisons" });
  } catch (e) { console.error("alerte mail : " + e.message); }
  pushAlerte_(type, titre, texte, lien);
  return true;
}

function getAlertesFlotte(params) {
  flotteAutorise_(params.acteurEmail);
  const sh = alerteSheet_();
  const n = Math.min(sh.getLastRow() - 1, 300);
  if (n < 1) return { ok: true, alertes: [] };
  const v = sh.getRange(sh.getLastRow() - n + 1, 1, n, 6).getValues().reverse().slice(0, 60);
  const noms = {}; chauffeursCodes_().forEach(function(c) { if (c.ID) noms[c.ID] = c.NOM; });
  return { ok: true, alertes: v.map(function(r) { return { at: iso_(r[0]), type: r[1], chauffeur: noms[r[2]] || "", expId: r[3], titre: r[4], texte: r[5] }; }) };
}

/** Derniers points d'un chauffeur sur « minutes » minutes (lit seulement la fin de la feuille du jour). */
function gpsRecents_(code, minutes) {
  const sh = gpsFeuilleJour_(Date.now(), false);
  if (!sh || sh.getLastRow() < 2) return [];
  const n = Math.min(sh.getLastRow() - 1, 900);
  const t1 = Date.now() - minutes * 60000;
  return sh.getRange(sh.getLastRow() - n + 1, 1, n, 9).getValues()
    .filter(function(r) { return String(r[1]).toUpperCase() === code && new Date(r[0]).getTime() >= t1; })
    .map(function(r) { return { t: new Date(r[0]).getTime(), lat: Number(r[2]), lon: Number(r[3]) }; })
    .sort(function(a, b) { return a.t - b.t; });
}

/** Déclencheur toutes les 5 minutes : surveille les chauffeurs en journée. */
function surveillerChauffeurs() { pourChaqueFiliale_(surveillerChauffeurs_, "surveillerChauffeurs"); }
function surveillerChauffeurs_() {
  const d = new Date(), hDec = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (hDec < 6 || hDec > 21) return { ok: true, ignore: true };
  const aujourd = dakarJour_();
  const chs = chauffeursCodes_().filter(actifChauffeur_);
  const jr = {}; rows_(journeeSheet_(), COL_JOURNEE).forEach(function(j) { if (toIsoDate_(j.DATE) === aujourd) jr[j.CHAUFFEUR_ID] = j; });
  const miss = rows_(misSheet_(), COL_MIS);
  const cmds = getCmdsCache();
  const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP);
  const suivis = {}; rows_(getSheet("SUIVI_LIVRAISON_INTERNE"), COL_SUIVI_FLOTTE).forEach(function(s) { suivis[s.EXP_ID] = s; });
  let nb = 0;
  chs.forEach(function(c) {
    const code = String(c.CODE_GPS).toUpperCase(), j = jr[c.ID];
    const actif = !!(j && j.DEBUT && !j.FIN);
    if (!j && hDec >= CONFIG.JOURNEE_HEURE_MAX) {
      const attrib = exps.filter(function(e) {
        const s = suivis[e.ID] || {};
        return e.MODE_LIVRAISON === "interne" && e.CHAUFFEUR_FLOTTE_ID === c.ID && !e.ARCHIVED_AT && toIsoDate_(e.DATE_LIVRAISON_PREVUE) === aujourd && (!s.ETAT || s.ETAT === "en_attente");
      }).length;
      if (attrib > 0 && alerteFlotte_("jnd_" + c.ID + aujourd, "JOURNEE_NON_DEMARREE", "Journée non démarrée — " + c.NOM,
        c.NOM + " (" + c.PLAQUE + ") a " + attrib + " livraison(s) attribuée(s) aujourd'hui mais n'a pas démarré sa journée.", { chauffeurId: c.ID, ttl: 21600 })) nb++;
    }
    if (!actif) return;
    const pos = gpsDernierePosition_(code), age = pos ? Math.round((Date.now() - pos.ts) / 60000) : null;
    if (age === null || age > CONFIG.GPS_SILENCE_ALERTE_MIN) {
      if (alerteFlotte_("gps_" + c.ID, "GPS_COUPE", "Suivi GPS coupé — " + c.NOM,
        c.NOM + " (" + c.PLAQUE + ") est en journée mais aucune position n'est reçue" + (age === null ? " aujourd'hui." : " depuis " + age + " min.") + " Vérifier que Traccar Client est démarré.", { chauffeurId: c.ID, ttl: 3600 })) nb++;
    } else if (pos.batt && pos.batt <= CONFIG.BATTERIE_ALERTE) {
      if (alerteFlotte_("bat_" + c.ID + aujourd, "BATTERIE", "Batterie faible — " + c.NOM, "L'appareil de " + c.NOM + " est à " + Math.round(pos.batt) + " % : le suivi va s'arrêter.", { chauffeurId: c.ID, ttl: 10800 })) nb++;
    }
    const enRoute = miss.filter(function(m) { return m.CHAUFFEUR_ID === c.ID && m.STATUT === "recupere"; });
    if (enRoute.length && pos && age <= CONFIG.GPS_SILENCE_ALERTE_MIN) {
      const pts = gpsRecents_(code, CONFIG.ARRET_ALERTE_MIN + 2);
      if (pts.length >= 3 && pts[0].t <= Date.now() - (CONFIG.ARRET_ALERTE_MIN - 3) * 60000 &&
          pts.every(function(p) { return gpsDistM_(p.lat, p.lon, pts[pts.length - 1].lat, pts[pts.length - 1].lon) < 60; })) {
        if (alerteFlotte_("arret_" + c.ID + "_" + Math.floor(Date.now() / 3600000), "ARRET_PROLONGE", "Arrêt prolongé — " + c.NOM,
          c.NOM + " est immobile depuis plus de " + CONFIG.ARRET_ALERTE_MIN + " min avec " + enRoute.length + " livraison(s) en cours.", { chauffeurId: c.ID, ttl: 3600 })) nb++;
      }
    }
    enRoute.forEach(function(m) {
      const dur = (Date.now() - new Date(m.T_RECUPERE).getTime()) / 60000;
      if (dur > CONFIG.TRAJET_ALERTE_MIN) {
        const e = exps.find(function(x) { return x.ID === m.EXP_ID; }) || {}, cm = cmds[e.CMD_ID] || {};
        if (alerteFlotte_("tl_" + m.EXP_ID, "TRAJET_LONG", "Livraison très longue — " + (cm.NOM_CLIENT || c.NOM),
          c.NOM + " a récupéré la marchandise de " + (cm.NOM_CLIENT || "?") + " il y a " + Math.round(dur) + " min et n'est pas encore arrivé.", { chauffeurId: c.ID, expId: m.EXP_ID, ttl: 21600 })) nb++;
      }
    });
  });
  if (!cacheF_().get("entretien_" + aujourd)) { cacheF_().put("entretien_" + aujourd, "1", 21600); try { verifierEntretiens_(); } catch (e) { console.error("entretiens : " + e.message); } }
  return { ok: true, alertes: nb };
}

// ── Véhicules : contrôle départ/retour, carburant, kilométrage, entretien ─────

function sousDossier_(parent, nom) {
  const it = parent.getFoldersByName(nom);
  if (it.hasNext()) return it.next();
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { const it2 = parent.getFoldersByName(nom); return it2.hasNext() ? it2.next() : parent.createFolder(nom); } finally { lock.releaseLock(); }
}
function photoLigneAjouter_(expId, type, file, folder, nom, email, acteurNom) {
  getSheet("PHOTOS_CHARGEMENT").appendRow([genId(), expId, type, file.getId(), file.getUrl(), folder.getId(), folder.getUrl(), nom, email || "", acteurNom || "", now(), ""]);
  _photosIndexCache = null;
}
function vehiculePhotoSave_(ch, ctrlId, dataUrl, n, u, tag) {
  const s = String(dataUrl), comma = s.indexOf(",");
  if (comma < 0 || s.indexOf("data:image/") !== 0) throw new Error("Image invalide");
  const mime = s.substring(5, s.indexOf(";")) || "image/jpeg";
  const bytes = Utilities.base64Decode(s.substring(comma + 1));
  if (bytes.length < 1000) throw new Error("Image vide ou corrompue");
  const racine = getPhotosRootFolder_();
  const dossier = sousDossier_(sousDossier_(sousDossier_(racine, "VEHICULES"), safeDriveName_(ch.PLAQUE || "SANS_PLAQUE", 20)), Utilities.formatDate(new Date(), "Africa/Dakar", "yyyy-MM"));
  const nom = safeDriveName_(ch.PLAQUE, 20) + "_" + dakarJour_() + "_" + ctrlId + "_" + (tag ? tag + "_" : "") + ("0" + n).slice(-2) + "." + (mime.indexOf("png") >= 0 ? "png" : "jpg");
  const f = dossier.createFile(Utilities.newBlob(bytes, mime, nom));
  photoLigneAjouter_("VEH:" + ctrlId, "controle_vehicule", f, dossier, nom, u.EMAIL, u.NOM);
  return f.getId();
}
function odometreDernier_(plaque) {
  let max = 0;
  rows_(ctrlSheet_(), COL_CTRL).forEach(function(c) { if (c.PLAQUE === plaque && Number(c.KM) > max) max = Number(c.KM); });
  rows_(pleinSheet_(), COL_PLEIN).forEach(function(c) { if (c.PLAQUE === plaque && Number(c.KM) > max) max = Number(c.KM); });
  return max;
}

/**
 * Contrôle du véhicule au départ ou au retour : compteur (photo obligatoire), état et propreté (photos), carburant.
 * Sert de preuve pour le suivi du kilométrage, de la propreté et des heures supplémentaires.
 */
function chauffeurControleVehicule(params) {
  const c = chauffeurDe_(params), u = c.u, ch = c.ch;
  const type = params.type === "retour" ? "retour" : "depart";
  const km = Number(params.km), carb = String(params.carburant || "");
  if (!isFinite(km) || km <= 0) throw new Error("Indiquez le kilométrage du compteur");
  if (CARBURANTS.indexOf(carb) === -1) throw new Error("Indiquez le niveau de carburant");
  const etat = ["ok", "dommage", "probleme"].indexOf(params.etat) !== -1 ? params.etat : "ok";
  const remarque = String(params.remarque || "").trim().substring(0, 400);
  if (etat !== "ok" && remarque.length < 5) throw new Error("Décrivez le dommage ou le problème");
  const compteur = Array.isArray(params.photosCompteur) ? params.photosCompteur : [];
  const photos = Array.isArray(params.photos) ? params.photos : [];
  const nouveau = params.photosCompteur !== undefined;   // anciennes versions de l'appli : une seule série de photos
  let propre = String(params.proprete || "");
  if (nouveau) {
    if (compteur.length < 1) throw new Error("Photographiez le tableau de bord (compteur kilométrique)");
    if (compteur.length > 3) throw new Error("Maximum 3 photos du tableau de bord");
    if (photos.length < CONFIG.CONTROLE_PHOTOS_ETAT_MIN) throw new Error("Prenez au moins " + CONFIG.CONTROLE_PHOTOS_ETAT_MIN + " photos du camion (avant, arrière, côtés)");
    if (PROPRETES.indexOf(propre) === -1) throw new Error("Indiquez la propreté du camion");
  } else {
    if (photos.length < 1) throw new Error("Au moins une photo du véhicule est obligatoire");
    propre = "";
  }
  if (photos.length > 8) throw new Error("Maximum 8 photos");
  const cl = checklistValider_(params.checklist, type, nouveau, remarque);
  const sh = ctrlSheet_();
  const clientId = String(params.clientId || "");
  if (clientId && rows_(sh, COL_CTRL).some(function(x) { return x.CLIENT_ID === clientId; })) return { ok: true, doublon: true };
  const dernier = odometreDernier_(ch.PLAQUE);
  const id = genId(), ids = [], idsCompteur = [];
  compteur.forEach(function(d, i) { idsCompteur.push(vehiculePhotoSave_(ch, id, d, i + 1, u, "compteur")); });
  photos.forEach(function(d, i) { ids.push(vehiculePhotoSave_(ch, id, d, i + 1, u, "etat")); });
  const pos = params.position || {};
  sh.appendRow([id, ch.ID, ch.NOM, ch.PLAQUE, dakarJour_(), type, now(), km, carb, etat, remarque, ids.join(","),
    isFinite(+pos.lat) ? +pos.lat : "", isFinite(+pos.lon) ? +pos.lon : "", clientId, propre, idsCompteur.join(","), cl.texte]);
  if (cl.ko.length) alerteFlotte_("chk_" + id, "CHECKLIST", "Check-list de départ : points à vérifier — " + ch.PLAQUE, ch.NOM + " signale : " + cl.ko.map(function(k) { return CHECKLIST_ITEMS[k]; }).join(", ") + (remarque ? " — " + remarque : "") + ".", { chauffeurId: ch.ID, ttl: 21600 });
  if (etat !== "ok") alerteFlotte_("veh_" + id, "VEHICULE", (etat === "dommage" ? "Dommage" : "Problème") + " signalé — " + ch.PLAQUE, ch.NOM + " (" + ch.PLAQUE + ", contrôle " + type + ") : " + remarque, { chauffeurId: ch.ID, ttl: 21600 });
  if (propre === "sale") alerteFlotte_("sale_" + id, "PROPRETE", "Camion sale — " + ch.PLAQUE, ch.NOM + " a déclaré le camion sale lors du contrôle " + (type === "depart" ? "de départ" : "de retour") + ".", { chauffeurId: ch.ID, ttl: 21600 });
  if (dernier > 0 && km < dernier - 5) alerteFlotte_("km_" + id, "KM_INCOHERENT", "Kilométrage incohérent — " + ch.PLAQUE, ch.NOM + " a saisi " + km + " km alors que le dernier relevé de " + ch.PLAQUE + " est " + dernier + " km.", { chauffeurId: ch.ID, ttl: 21600 });
  if (type === "retour") { try { kmEcartVerifier_(ch, km, id); } catch (e) { console.error("écart km : " + e.message); } }
  return { ok: true, id: id };
}

/** Compare les kilomètres du compteur (retour − départ) aux kilomètres GPS de la journée : un gros écart = usage à vérifier. */
function kmEcartVerifier_(ch, kmRetour, ctrlId) {
  const auj = dakarJour_();
  const dep = rows_(ctrlSheet_(), COL_CTRL).filter(function(x) { return x.CHAUFFEUR_ID === ch.ID && toIsoDate_(x.DATE) === auj && x.TYPE === "depart"; }).shift();
  if (!dep) return;
  const odo = kmRetour - Number(dep.KM);
  const j = chauffeurJourneeDuJour_(ch.ID).ligne;
  let gps = null;
  if (j && j.DEBUT) { try { gps = gpsStats_(gpsPoints_(String(chauffeursCodes_().find(function(c) { return c.ID === ch.ID; }).CODE_GPS).toUpperCase(), new Date(j.DEBUT).getTime(), Date.now())).distKm; } catch (e) {} }
  if (gps === null || !(gps > 0)) return;
  const ecart = Math.abs(odo - gps);
  if (ecart > Math.max(CONFIG.KM_ECART_MIN_KM, gps * CONFIG.KM_ECART_PCT / 100)) {
    alerteFlotte_("kmg_" + ctrlId, "KM_ECART", "Écart de kilométrage — " + ch.PLAQUE, ch.NOM + " : compteur " + odo + " km (retour − départ) contre " + Math.round(gps) + " km selon le GPS. À vérifier (usage hors tournée ? compteur mal relevé ?).", { chauffeurId: ch.ID, ttl: 21600 });
  }
}

function chauffeurPlein(params) {
  const c = chauffeurDe_(params), ch = c.ch;
  const litres = Number(params.litres), montant = Number(params.montant), km = Number(params.km);
  if (!isFinite(litres) || litres <= 0 || litres > 400) throw new Error("Nombre de litres invalide");
  if (!isFinite(montant) || montant < 0) throw new Error("Montant invalide");
  if (!isFinite(km) || km <= 0) throw new Error("Indiquez le kilométrage du compteur");
  const sh = pleinSheet_(), clientId = String(params.clientId || "");
  if (clientId && rows_(sh, COL_PLEIN).some(function(x) { return x.CLIENT_ID === clientId; })) return { ok: true, doublon: true };
  const pid = genId();
  sh.appendRow([pid, ch.ID, ch.NOM, ch.PLAQUE, now(), litres, montant, km, String(params.remarque || "").substring(0, 200), clientId]);
  try { carburantVerifierPlein_(String(ch.PLAQUE).toUpperCase(), pid, ch.ID); } catch (e) { console.error("carburant : " + e.message); }
  return { ok: true };
}

/** Pour l'écran du chauffeur : dernier contrôle et dernier relevé de son véhicule. */
function getEtatVehiculeChauffeur(params) {
  const c = chauffeurDe_(params), ch = c.ch, auj = dakarJour_();
  const cs = rows_(ctrlSheet_(), COL_CTRL).filter(function(x) { return x.CHAUFFEUR_ID === ch.ID && toIsoDate_(x.DATE) === auj; });
  const veh = rows_(vehSheet_(), COL_VEH).find(function(v) { return String(v.PLAQUE).toUpperCase() === String(ch.PLAQUE).toUpperCase(); }) || {};
  const chg = rows_(chargementSheet_(), COL_CHG).filter(function(x) { return x.CHAUFFEUR_ID === ch.ID && toIsoDate_(x.DATE) === auj; });
  return { ok: true, plaque: ch.PLAQUE, dernierKm: odometreDernier_(ch.PLAQUE),
    departFait: cs.some(function(x) { return x.TYPE === "depart"; }), retourFait: cs.some(function(x) { return x.TYPE === "retour"; }),
    capaciteT: Number(veh.CAPACITE_T) || null, chargements: chg.length, tonnageJourT: Math.round(chg.reduce(function(a, x) { return a + Number(x.TONNAGE_T || 0); }, 0) * 100) / 100,
    nbLivraisonsJour: nbLivraisonsJour_(ch.ID, auj) };
}

function getVehiculesFlotte(params) {
  flotteAutorise_(params.acteurEmail);
  return vehiculesRapport_(params);
}
function vehiculesRapport_(params) {
  const fin = params.dateFin || dakarJour_(), debut = params.dateDebut || dakarJour_(Date.now() - 29 * 86400000);
  const dans = function(d) { const x = toIsoDate_(d); return x >= debut && x <= fin; };
  const chs = chauffeursCodes_().filter(function(c) { return c.ID && c.PLAQUE; });
  const veh = {}; rows_(vehSheet_(), COL_VEH).forEach(function(v) { veh[String(v.PLAQUE).toUpperCase()] = v; });
  const plaques = []; chs.forEach(function(c) { const p = String(c.PLAQUE).toUpperCase(); if (plaques.indexOf(p) === -1) plaques.push(p); });
  Object.keys(veh).forEach(function(p) { if (plaques.indexOf(p) === -1) plaques.push(p); });
  const jours = rows_(journeeSheet_(), COL_JOURNEE).filter(function(j) { return dans(j.DATE); });
  const ctrls = rows_(ctrlSheet_(), COL_CTRL), pleins = rows_(pleinSheet_(), COL_PLEIN);
  const liste = plaques.map(function(p) {
    const ids = chs.filter(function(c) { return String(c.PLAQUE).toUpperCase() === p; });
    const kmGps = Math.round(jours.filter(function(j) { return ids.some(function(c) { return c.ID === j.CHAUFFEUR_ID; }); }).reduce(function(a, j) { return a + (Number(j.KM_REEL) || 0); }, 0) * 10) / 10;
    const rel = []; ctrls.concat(pleins).forEach(function(r) { if (String(r.PLAQUE).toUpperCase() === p && Number(r.KM) > 0) rel.push({ d: toIsoDate_(r.DATE || r.TS), km: Number(r.KM) }); });
    const relP = rel.filter(function(r) { return r.d >= debut && r.d <= fin; });
    const dernierKm = rel.reduce(function(a, r) { return Math.max(a, r.km); }, 0);
    const kmCompteur = relP.length >= 2 ? Math.max.apply(null, relP.map(function(r) { return r.km; })) - Math.min.apply(null, relP.map(function(r) { return r.km; })) : null;
    const pp = pleins.filter(function(x) { return String(x.PLAQUE).toUpperCase() === p && dans(x.TS); });
    const litres = pp.reduce(function(a, x) { return a + Number(x.LITRES || 0); }, 0), montant = pp.reduce(function(a, x) { return a + Number(x.MONTANT || 0); }, 0);
    const base = kmCompteur !== null && kmCompteur > 0 ? kmCompteur : (kmGps > 0 ? kmGps : null);
    const v = veh[p] || {}, inter = Number(v.INTERVALLE_KM) || 0, dKm = Number(v.DERNIER_KM) || 0;
    let entretien = { statut: "inconnu", intervalleKm: inter || null, dernierKm: dKm || null, dernierDate: v.DERNIER_DATE ? toIsoDate_(v.DERNIER_DATE) : null, restantKm: null };
    if (inter && dKm && dernierKm) {
      const rest = dKm + inter - dernierKm;
      entretien.restantKm = rest; entretien.statut = rest < 0 ? "depasse" : rest <= CONFIG.ENTRETIEN_ALERTE_KM ? "bientot" : "ok";
    }
    const cp = ctrls.filter(function(x) { return String(x.PLAQUE).toUpperCase() === p && dans(x.DATE); });
    return { plaque: p, libelle: v.LIBELLE || "", capaciteT: Number(v.CAPACITE_T) || null, chauffeurs: ids.map(function(c) { return c.NOM; }), kmGps: kmGps, kmCompteur: kmCompteur, dernierKm: dernierKm || null,
      litres: Math.round(litres * 10) / 10, montant: Math.round(montant), pleins: pp.length,
      consoL100: base && litres > 0 ? Math.round(litres / base * 1000) / 10 : null, coutKm: base && montant > 0 ? Math.round(montant / base) : null,
      entretien: entretien, controles: { departs: cp.filter(function(x) { return x.TYPE === "depart"; }).length, retours: cp.filter(function(x) { return x.TYPE === "retour"; }).length, anomalies: cp.filter(function(x) { return x.ETAT !== "ok"; }).length } };
  });
  return { ok: true, dateDebut: debut, dateFin: fin, vehicules: liste };
}

function updateVehiculeFlotte(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé au responsable des chauffeurs");
  const p = String(params.plaque || "").trim().toUpperCase();
  if (!p) throw new Error("Plaque requise");
  const sh = vehSheet_(), ex = rows_(sh, COL_VEH).find(function(v) { return String(v.PLAQUE).toUpperCase() === p; });
  const val = function(x, def) { return x === undefined || x === "" || x === null ? def : x; };
  if (ex) {
    if (params.libelle !== undefined) sh.getRange(ex._row, COL_VEH.LIBELLE).setValue(String(params.libelle));
    if (params.intervalleKm !== undefined) sh.getRange(ex._row, COL_VEH.INTERVALLE_KM).setValue(Number(params.intervalleKm) || "");
    if (params.dernierEntretienKm !== undefined) sh.getRange(ex._row, COL_VEH.DERNIER_KM).setValue(Number(params.dernierEntretienKm) || "");
    if (params.dernierEntretienDate !== undefined) { const c = sh.getRange(ex._row, COL_VEH.DERNIER_DATE); c.setNumberFormat("@"); c.setValue(String(params.dernierEntretienDate)); }
    if (params.capaciteT !== undefined) sh.getRange(ex._row, COL_VEH.CAPACITE_T).setValue(Number(params.capaciteT) || "");
  } else {
    sh.appendRow([p, String(val(params.libelle, "")), Number(params.intervalleKm) || "", Number(params.dernierEntretienKm) || "", String(val(params.dernierEntretienDate, "")), "", Number(params.capaciteT) || ""]);
  }
  return { ok: true };
}

function verifierEntretiens_() {
  const v = vehiculesRapport_({}).vehicules;
  v.forEach(function(x) {
    if (x.entretien.statut === "depasse" || x.entretien.statut === "bientot") {
      alerteFlotte_("ent_" + x.plaque + "_" + x.entretien.dernierKm, "ENTRETIEN", "Entretien " + (x.entretien.statut === "depasse" ? "dépassé" : "à prévoir") + " — " + x.plaque,
        x.plaque + " : " + (x.entretien.statut === "depasse" ? "entretien dépassé de " + Math.abs(x.entretien.restantKm) + " km" : "entretien dans " + x.entretien.restantKm + " km") + " (compteur " + x.dernierKm + " km).", { ttl: 21600 });
    }
  });
}

function getControlesVehicules(params) {
  flotteAutorise_(params.acteurEmail);
  const fin = params.dateFin || dakarJour_(), debut = params.dateDebut || dakarJour_(Date.now() - 6 * 86400000);
  const l = rows_(ctrlSheet_(), COL_CTRL).filter(function(c) { const d = toIsoDate_(c.DATE); return d >= debut && d <= fin && (!params.plaque || String(c.PLAQUE).toUpperCase() === String(params.plaque).toUpperCase()); })
    .sort(function(a, b) { return new Date(b.TS).getTime() - new Date(a.TS).getTime(); }).slice(0, 200);
  return { ok: true, controles: l.map(function(c) { return { id: c.ID, chauffeur: c.CHAUFFEUR_NOM, plaque: c.PLAQUE, date: toIsoDate_(c.DATE), type: c.TYPE, at: iso_(c.TS), km: Number(c.KM), carburant: c.CARBURANT, etat: c.ETAT, remarque: c.REMARQUE,
    fichiers: String(c.FICHIERS || "").split(",").filter(Boolean), fichiersCompteur: String(c.FICHIERS_COMPTEUR || "").split(",").filter(Boolean), proprete: c.PROPRETE || "", checklist: checklistVue_(c.CHECKLIST),
    lat: c.LAT === "" ? null : Number(c.LAT), lon: c.LON === "" ? null : Number(c.LON) }; }) };
}

// ── Tournée : ordre conseillé des livraisons ───────────────────────────────────

function getTourneeOptimale(params) {
  const c = chauffeurDe_(params), ch = c.ch;
  const data = getMissionsChauffeur(params);
  const ms = data.missions.filter(function(m) { return m.statut === "a_recuperer" || m.statut === "recupere"; });
  const loc = ms.filter(function(m) { return m.point; }), sans = ms.filter(function(m) { return !m.point; });
  if (loc.length < 2) return { ok: true, ordre: ms.map(function(m) { return { expId: m.expId, client: m.client }; }), message: "Il faut au moins 2 livraisons localisées pour calculer un ordre conseillé." };
  const pos = gpsDernierePosition_(String(ch.CODE_GPS).toUpperCase());
  const origine = pos && Date.now() - pos.ts < 3600000 ? { lat: pos.lat, lon: pos.lon } : { lat: loc[0].point.lat, lon: loc[0].point.lon };
  let loin = 0, iLoin = 0;
  loc.forEach(function(m, i) { const d = gpsDistM_(origine.lat, origine.lon, m.point.lat, m.point.lon); if (d > loin) { loin = d; iLoin = i; } });
  const dest = loc[iLoin], milieu = loc.filter(function(_, i) { return i !== iLoin; });
  const trajet = function(wps, optimiser, destination) {
    const f = Maps.newDirectionFinder().setOrigin(origine.lat, origine.lon).setDestination(destination.point.lat, destination.point.lon).setMode(Maps.DirectionFinder.Mode.DRIVING);
    if (wps.length) { f.setOptimizeWaypoints(!!optimiser); wps.forEach(function(w) { f.addWaypoint(w.point.lat + "," + w.point.lon); }); }
    const r = f.getDirections();
    if (!r.routes || !r.routes[0]) throw new Error("Itinéraire introuvable");
    return r.routes[0];
  };
  const tot = function(rt) { return { km: Math.round(rt.legs.reduce(function(a, l) { return a + l.distance.value; }, 0) / 100) / 10, min: Math.round(rt.legs.reduce(function(a, l) { return a + l.duration.value; }, 0) / 60) }; };
  const opt = trajet(milieu, true, dest);
  const ordreIdx = opt.waypoint_order && opt.waypoint_order.length ? opt.waypoint_order : milieu.map(function(_, i) { return i; });
  const seq = ordreIdx.map(function(i) { return milieu[i]; }).concat([dest]);
  const naifDest = loc[loc.length - 1], naif = trajet(loc.slice(0, -1), false, naifDest);
  const a = tot(opt), b = tot(naif);
  return { ok: true, ordre: seq.concat(sans).map(function(m, i) { const leg = opt.legs[i]; return { expId: m.expId, client: m.client, kmEtape: leg && i < seq.length ? Math.round(leg.distance.value / 100) / 10 : null, minEtape: leg && i < seq.length ? Math.round(leg.duration.value / 60) : null }; }),
    kmOptimal: a.km, minOptimal: a.min, kmActuel: b.km, minActuel: b.min, gainKm: Math.round((b.km - a.km) * 10) / 10, gainMin: b.min - a.min,
    nonLocalisees: sans.length };
}

// ── Réserves à la livraison ────────────────────────────────────────────────────

function reserveEnregistrer_(e, ch, u, params) {
  const r = params.reserve;
  if (!r || !r.type) return "";
  if (!RESERVE_TYPES[r.type]) throw new Error("Type de réserve inconnu");
  const desc = String(r.description || "").trim();
  if (desc.length < 5) throw new Error("Décrivez la réserve (colis concernés, quantité…)");
  const ph = Array.isArray(params.photosReserve) ? params.photosReserve : [];
  if (!ph.length) throw new Error("Une photo de la réserve est obligatoire");
  ph.forEach(function(d) { savePhotoToDrive_(e, d, "reserve_livraison", u.EMAIL, u.NOM); });
  const cm = getCmdsCache()[e.CMD_ID] || {};
  const detail = RESERVE_TYPES[r.type] + " — " + desc + " (déclaré par le chauffeur " + ch.NOM + ")";
  try { ncOuvrir_("RESERVE_LIVRAISON", e, detail); } catch (err) { console.error("NC réserve : " + err.message); }
  alerteFlotte_("res_" + e.ID, "RESERVE", "Réserve à la livraison — " + (cm.NOM_CLIENT || ""), ch.NOM + " : " + detail, { chauffeurId: ch.ID, expId: e.ID, ttl: 21600 });
  return RESERVE_TYPES[r.type] + " : " + desc;
}

// ── Bon de livraison PDF ───────────────────────────────────────────────────────

function bonLivraisonPdf_(expId, envoyer) {
  const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === expId; });
  const m = rows_(misSheet_(), COL_MIS).find(function(x) { return x.EXP_ID === expId; });
  if (!e || !m || m.STATUT !== "livre") throw new Error("Livraison non terminée");
  const cm = getCmdsCache()[e.CMD_ID] || {};
  const client = clientInterneParNom_(cm.NOM_CLIENT, rows_(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE));
  const ch = chauffeursCodes_().find(function(c) { return c.ID === m.CHAUFFEUR_ID; }) || {};
  const phs = rows_(getSheet("PHOTOS_CHARGEMENT"), COL_PHC).filter(function(r) { return r.EXP_ID === expId && !r.SUPPRIME && ["livraison_client", "signature", "reserve_livraison"].indexOf(r.TYPE) !== -1; });
  const img = function(r) { try { const b = DriveApp.getFileById(r.FILE_ID).getBlob(); return "data:" + b.getContentType() + ";base64," + Utilities.base64Encode(b.getBytes()); } catch (x) { return ""; } };
  const fmt = function(v) { return v ? Utilities.formatDate(new Date(v), "Africa/Dakar", "dd/MM/yyyy HH:mm") : "—"; };
  const photos = phs.filter(function(r) { return r.TYPE === "livraison_client"; }).slice(0, 4).map(img).filter(Boolean);
  const sig = phs.filter(function(r) { return r.TYPE === "signature"; }).slice(-1).map(img)[0] || "";
  const resPh = phs.filter(function(r) { return r.TYPE === "reserve_livraison"; }).slice(0, 2).map(img).filter(Boolean);
  const num = e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "";
  const html = '<html><body style="font-family:Arial,sans-serif;font-size:12px;color:#1e293b;margin:0">' +
    '<div style="background:#1a3a5c;color:#fff;padding:16px 22px"><div style="font-size:20px;font-weight:bold">DMC Sénégal — Bon de livraison</div><div style="opacity:.8">Preuve de livraison électronique</div></div>' +
    '<div style="padding:18px 22px"><table style="width:100%;border-collapse:collapse">' +
    [["Commande NAV", num], ["Client", cm.NOM_CLIENT || ""], ["Adresse", client ? client.LIEU_LIVRAISON : ""], ["Livré le", fmt(m.T_LIVRE)], ["Arrivée chez le client", fmt(m.T_ARRIVE)], ["Marchandise récupérée", fmt(m.T_RECUPERE)],
     ["Chauffeur / véhicule", (ch.NOM || "") + " — " + (ch.PLAQUE || "")], ["Position de livraison", (m.LIV_LAT !== "" ? Number(m.LIV_LAT).toFixed(5) + ", " + Number(m.LIV_LON).toFixed(5) : "—") + (m.LIV_DIST_M !== "" ? " (à " + m.LIV_DIST_M + " m de l'adresse du client)" : "")],
     ["Reçu par", m.SIGNATAIRE || "—"], ["Réserves", m.RESERVES || "Aucune"]].map(function(r) {
      return '<tr><td style="padding:5px 8px;border-bottom:1px solid #e2e8f0;width:34%;color:#64748b">' + esc_(r[0]) + '</td><td style="padding:5px 8px;border-bottom:1px solid #e2e8f0;font-weight:bold">' + esc_(r[1]) + '</td></tr>'; }).join("") +
    '</table>' +
    (photos.length ? '<h3 style="margin:18px 0 6px">Marchandise livrée</h3>' + photos.map(function(p) { return '<img src="' + p + '" style="width:48%;margin:0 1% 8px 0;border:1px solid #cbd5e1"/>'; }).join("") : "") +
    (resPh.length ? '<h3 style="margin:14px 0 6px;color:#b45309">Photos des réserves</h3>' + resPh.map(function(p) { return '<img src="' + p + '" style="width:48%;margin:0 1% 8px 0;border:1px solid #fcd34d"/>'; }).join("") : "") +
    '<h3 style="margin:14px 0 6px">Signature du client</h3>' + (sig ? '<img src="' + sig + '" style="height:110px;border:1px solid #cbd5e1"/>' : '<div style="color:#b45309">Livraison enregistrée sans signature.</div>') +
    '<div style="margin-top:22px;font-size:10px;color:#94a3b8">Document généré automatiquement par DMC Livraisons le ' + fmt(Date.now()) + '. Référence ' + esc_(expId) + '.</div></div></body></html>';
  const nom = "BL_" + safeDriveName_(String(num).split(/[\/,]/)[0] || expId, 30) + "_" + dakarJour_(new Date(m.T_LIVRE).getTime()) + ".pdf";
  const pdf = Utilities.newBlob(html, "text/html", "bon.html").getAs("application/pdf").setName(nom);
  const dossier = getExpPhotosFolder_(e), f = dossier.createFile(pdf);
  photoLigneAjouter_(expId, "bl_pdf", f, dossier, nom, "", "Système");
  misSheet_().getRange(m._row, COL_MIS.BL_FILE_ID).setValue(f.getId());
  if (envoyer) {
    const dest = [cm.COMMERCIAL_EMAIL];
    if (client && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(client.EMAIL || ""))) dest.push(String(client.EMAIL).trim());
    const to = dest.filter(Boolean).filter(function(x, i, a) { return a.indexOf(x) === i; });
    if (to.length) GmailApp.sendEmail(to.join(","), "[DMC] Bon de livraison — " + (cm.NOM_CLIENT || "") + " — " + num,
      "Bonjour,\n\nVeuillez trouver ci-joint le bon de livraison électronique de la commande " + num + " (" + (cm.NOM_CLIENT || "") + "), livrée le " + fmt(m.T_LIVRE) + ".\n\nCordialement,\nDMC Sénégal", { attachments: [pdf], name: "DMC Livraisons" });
  }
  return f.getId();
}

function regenererBonLivraison(params) {
  flotteAutorise_(params.acteurEmail);
  return { ok: true, fileId: bonLivraisonPdf_(String(params.expId || ""), params.envoyer === true || params.envoyer === "true") };
}

// ── Lien de suivi pour le client ───────────────────────────────────────────────

function lienSuiviCreer_(expId, chauffeurId) {
  const sh = lienSheet_();
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const ex = rows_(sh, COL_LIEN).filter(function(l) { return l.EXP_ID === expId && !(l.REVOQUE === true || String(l.REVOQUE).toUpperCase() === "TRUE"); }).pop();
    const expire = new Date(Date.now() + CONFIG.SUIVI_VALIDITE_H * 3600000).toISOString();
    if (ex) { sh.getRange(ex._row, COL_LIEN.EXPIRE_LE).setValue(expire); return ex.TOKEN; }
    const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "").substring(0, 26);
    sh.appendRow([token, expId, chauffeurId, now(), expire, false, "", "", "", 0, ""]);
    return token;
  } finally { lock.releaseLock(); }
}
function lienSuiviFermer_(expId) {
  const sh = lienSheet_(), l = rows_(sh, COL_LIEN).filter(function(x) { return x.EXP_ID === expId; }).pop();
  if (l) sh.getRange(l._row, COL_LIEN.EXPIRE_LE).setValue(new Date(Date.now() + CONFIG.SUIVI_APRES_LIVRAISON_H * 3600000).toISOString());
}

function getLienSuivi(params) {
  const u = ncUser_(params.acteurEmail), expId = String(params.expId || "");
  const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === expId; });
  if (!e) throw new Error("Livraison introuvable");
  const ch = chauffeurParEmail_(u.EMAIL);
  if (!(ch && e.CHAUFFEUR_FLOTTE_ID === ch.ID)) flotteAutorise_(params.acteurEmail);
  const m = rows_(misSheet_(), COL_MIS).find(function(x) { return x.EXP_ID === expId; });
  if (!m || ["recupere", "arrive", "livre"].indexOf(m.STATUT) === -1) throw new Error("Le lien est créé quand le chauffeur a récupéré la marchandise");
  const token = lienSuiviCreer_(expId, m.CHAUFFEUR_ID);
  const l = rows_(lienSheet_(), COL_LIEN).find(function(x) { return x.TOKEN === token; });
  const cm = getCmdsCache()[e.CMD_ID] || {};
  const client = clientInterneParNom_(cm.NOM_CLIENT, rows_(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE));
  const url = lienSuivi_(token);
  return { ok: true, url: url, expireLe: iso_(l.EXPIRE_LE), telephone: client ? String(client.TELEPHONE || "") : "", client: cm.NOM_CLIENT || "",
    message: "Bonjour, votre livraison DMC est en route. Suivez le véhicule en direct : " + url };
}
function revoquerLienSuivi(params) {
  flotteAutorise_(params.acteurEmail);
  const sh = lienSheet_(); let n = 0;
  rows_(sh, COL_LIEN).forEach(function(l) { if (l.EXP_ID === String(params.expId || "")) { sh.getRange(l._row, COL_LIEN.REVOQUE).setValue(true); n++; } });
  return { ok: true, liensRevoques: n };
}

/** PUBLIC : page de suivi du client (aucune connexion, accès par jeton expirable). */
function getSuiviClient(params) {
  const token = String(params.token || "");
  if (!/^[a-f0-9]{20,40}$/.test(token)) return { ok: false, motif: "invalide" };
  const sh = lienSheet_(), l = rows_(sh, COL_LIEN).find(function(x) { return x.TOKEN === token; });
  if (!l) return { ok: false, motif: "invalide" };
  if (l.REVOQUE === true || String(l.REVOQUE).toUpperCase() === "TRUE") return { ok: false, motif: "revoque" };
  if (Date.now() > new Date(l.EXPIRE_LE).getTime()) return { ok: false, motif: "expire" };
  const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === l.EXP_ID; });
  const m = rows_(misSheet_(), COL_MIS).find(function(x) { return x.EXP_ID === l.EXP_ID; });
  if (!e || !m) return { ok: false, motif: "invalide" };
  const cm = getCmdsCache()[e.CMD_ID] || {};
  const client = clientInterneParNom_(cm.NOM_CLIENT, rows_(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE));
  const ch = chauffeursCodes_().find(function(c) { return c.ID === m.CHAUFFEUR_ID; }) || {};
  const cache = cacheF_();
  if (!cache.get("vu_" + token)) { cache.put("vu_" + token, "1", 1800); try { sh.getRange(l._row, COL_LIEN.VUES, 1, 1).setValue((Number(l.VUES) || 0) + 1); sh.getRange(l._row, COL_LIEN.DERNIERE_VUE).setValue(now()); } catch (x) {} }
  const enRoute = m.STATUT === "recupere" || m.STATUT === "arrive";
  const pt = pointClient_(client);
  const dest = pt ? { lat: pt.lat, lon: pt.lon } : (m.ARR_LAT !== "" ? { lat: Number(m.ARR_LAT), lon: Number(m.ARR_LON) } : null);
  let position = null, eta = null;
  if (enRoute && ch.CODE_GPS) {
    const p = gpsDernierePosition_(String(ch.CODE_GPS).toUpperCase());
    if (p && Date.now() - p.ts < 20 * 60000) position = { lat: p.lat, lon: p.lon, ageSec: Math.round((Date.now() - p.ts) / 1000) };
    if (position && dest && m.STATUT === "recupere") {
      let ec = null; try { ec = JSON.parse(cache.get("eta_" + token) || "null"); } catch (x) {}
      if (!ec || gpsDistM_(ec.lat, ec.lon, position.lat, position.lon) > 400 || Date.now() - ec.t > 120000) {
        try {
          const r = Maps.newDirectionFinder().setOrigin(position.lat, position.lon).setDestination(dest.lat, dest.lon).setMode(Maps.DirectionFinder.Mode.DRIVING).getDirections();
          const leg = r.routes[0].legs[0];
          ec = { t: Date.now(), lat: position.lat, lon: position.lon, min: Math.max(1, Math.round(leg.duration.value / 60)), km: Math.round(leg.distance.value / 100) / 10 };
          cache.put("eta_" + token, JSON.stringify(ec), 300);
        } catch (x) { ec = null; }
      }
      if (ec) eta = { minutes: ec.min, km: ec.km };
    }
  }
  const prenom = String(ch.NOM || "").trim().split(/\s+/)[0] || "";
  return { ok: true, client: cm.NOM_CLIENT || "", numCmd: e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "", statut: m.STATUT,
    etapes: { recupere: iso_(m.T_RECUPERE), arrive: iso_(m.T_ARRIVE), livre: iso_(m.T_LIVRE), echec: iso_(m.T_ECHEC) },
    chauffeur: { prenom: prenom, plaque: ch.PLAQUE || "" }, position: position, destination: dest, eta: eta,
    echecMotif: m.STATUT === "echec" ? "La livraison n'a pas pu être effectuée. Notre équipe va vous recontacter." : "",
    avis: l.NOTE ? { note: Number(l.NOTE) } : null, expireLe: iso_(l.EXPIRE_LE),
    reclamation: { possible: m.STATUT === "livre", nb: rows_(recSheet_(), COL_REC).filter(function(x) { return x.TOKEN === token; }).length, max: CONFIG.RECLAMATION_MAX, types: RECLAMATION_TYPES } };
}

/** PUBLIC : avis du client après la livraison. */
function avisClient(params) {
  const token = String(params.token || ""), note = parseInt(params.note, 10);
  if (!/^[a-f0-9]{20,40}$/.test(token)) throw new Error("Lien invalide");
  if (!(note >= 1 && note <= 5)) throw new Error("Note invalide");
  const sh = lienSheet_(), l = rows_(sh, COL_LIEN).find(function(x) { return x.TOKEN === token; });
  if (!l || Date.now() > new Date(l.EXPIRE_LE).getTime()) throw new Error("Ce lien a expiré");
  const m = rows_(misSheet_(), COL_MIS).find(function(x) { return x.EXP_ID === l.EXP_ID; });
  if (!m || m.STATUT !== "livre") throw new Error("L'avis est possible une fois la livraison effectuée");
  if (l.NOTE) throw new Error("Merci, votre avis a déjà été enregistré");
  const com = String(params.commentaire || "").trim().substring(0, 400);
  sh.getRange(l._row, COL_LIEN.NOTE, 1, 1).setValue(note);
  sh.getRange(l._row, COL_LIEN.COMMENTAIRE).setValue(com);
  sh.getRange(l._row, COL_LIEN.AVIS_LE).setValue(now());
  if (note <= 2) {
    const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === l.EXP_ID; }) || {}, cm = getCmdsCache()[e.CMD_ID] || {};
    alerteFlotte_("avis_" + token, "AVIS_NEGATIF", "Avis client négatif (" + note + "/5) — " + (cm.NOM_CLIENT || ""), "Le client " + (cm.NOM_CLIENT || "") + " a noté la livraison " + note + "/5." + (com ? " Commentaire : « " + com + " »" : ""), { expId: l.EXP_ID, ttl: 21600 });
  }
  return { ok: true };
}

// ── Notation des chauffeurs ────────────────────────────────────────────────────

function getKpiChauffeurs(params) {
  flotteAutorise_(params.acteurEmail);
  return kpiChauffeursCalcul_(params);
}
function kpiChauffeursCalcul_(params) {
  const fin = params.dateFin || dakarJour_(), debut = params.dateDebut || dakarJour_(Date.now() - 29 * 86400000);
  const dans = function(d) { const x = d ? toIsoDate_(new Date(d)) : ""; return x >= debut && x <= fin; };
  const exps = {}; sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).forEach(function(e) { exps[e.ID] = e; });
  const miss = rows_(misSheet_(), COL_MIS), jours = rows_(journeeSheet_(), COL_JOURNEE).filter(function(j) { return dans(j.DATE); });
  const ctrls = rows_(ctrlSheet_(), COL_CTRL).filter(function(c) { return dans(c.DATE) && c.TYPE === "depart"; });
  const liens = {}; rows_(lienSheet_(), COL_LIEN).forEach(function(l) { liens[l.EXP_ID] = l; });
  const moy = function(a) { return a.length ? a.reduce(function(x, y) { return x + y; }, 0) / a.length : null; };
  const liste = chauffeursCodes_().filter(function(c) { return c.ID; }).map(function(c) {
    const mine = miss.filter(function(m) { return m.CHAUFFEUR_ID === c.ID && dans(m.T_LIVRE || m.T_ECHEC); });
    const livrees = mine.filter(function(m) { return m.STATUT === "livre"; }), echecs = mine.filter(function(m) { return m.STATUT === "echec"; });
    const tot = livrees.length + echecs.length;
    const aTemps = livrees.filter(function(m) { const e = exps[m.EXP_ID] || {}, prev = toIsoDate_(e.DATE_LIVRAISON_PREVUE); return !prev || toIsoDate_(new Date(m.T_LIVRE)) <= prev; });
    const detours = livrees.map(function(m) { return m.DETOUR_PCT === "" ? null : Number(m.DETOUR_PCT); }).filter(function(x) { return x !== null; });
    const horsZone = livrees.filter(function(m) { return m.HORS_ZONE === true || String(m.HORS_ZONE).toUpperCase() === "TRUE"; }).length;
    const sansSig = livrees.filter(function(m) { return !m.SIGNATURE_ID; }).length;
    const notes = livrees.map(function(m) { const l = liens[m.EXP_ID]; return l && l.NOTE ? Number(l.NOTE) : null; }).filter(function(x) { return x !== null; });
    const mesJours = jours.filter(function(j) { return j.CHAUFFEUR_ID === c.ID; }), mesCtrl = ctrls.filter(function(x) { return x.CHAUFFEUR_ID === c.ID; });
    const joursCtrl = mesJours.filter(function(j) { return mesCtrl.some(function(x) { return toIsoDate_(x.DATE) === toIsoDate_(j.DATE); }); }).length;
    const detourMoy = moy(detours);
    const taux = tot ? livrees.length / tot : null, ponct = livrees.length ? aTemps.length / livrees.length : null;
    let score = null;
    if (tot) {
      score = 30 * taux + 25 * ponct + (detourMoy === null ? 15 : 20 * Math.max(0, Math.min(1, 1 - Math.max(0, detourMoy - 10) / 50))) +
        15 * Math.max(0, 1 - (horsZone / livrees.length || 0) - 0.5 * (sansSig / livrees.length || 0)) + (mesJours.length ? 10 * joursCtrl / mesJours.length : 5);
      score = Math.round(score);
    }
    return { id: c.ID, nom: c.NOM, plaque: c.PLAQUE, score: score, livrees: livrees.length, echecs: echecs.length, tauxReussite: taux === null ? null : Math.round(taux * 100),
      ponctualite: ponct === null ? null : Math.round(ponct * 100), detourMoyenPct: detourMoy === null ? null : Math.round(detourMoy), horsZone: horsZone, sansSignature: sansSig,
      satisfaction: notes.length ? Math.round(moy(notes) * 10) / 10 : null, nbAvis: notes.length, joursTravailles: mesJours.length,
      controlesDepart: joursCtrl, km: Math.round(mesJours.reduce(function(a, j) { return a + (Number(j.KM_REEL) || 0); }, 0)) };
  });
  liste.sort(function(a, b) { return (b.score === null ? -1 : b.score) - (a.score === null ? -1 : a.score); });
  return { ok: true, dateDebut: debut, dateFin: fin, chauffeurs: liste };
}

// ── Rapport hebdomadaire, sauvegarde, déclencheurs ─────────────────────────────

function rapportHebdo() { pourChaqueFiliale_(rapportHebdo_, "rapportHebdo"); }
function rapportHebdo_() {
  const fin = dakarJour_(Date.now() - 86400000), debut = dakarJour_(Date.now() - 7 * 86400000);
  const kc = kpiChauffeursCalcul_({ dateDebut: debut, dateFin: fin }).chauffeurs.filter(function(c) { return c.score !== null; });
  let veh = []; try { veh = vehiculesRapport_({ dateDebut: debut, dateFin: fin }).vehicules; } catch (e) {}
  const ncs = rows_(ncSheet_(), COL_NC).filter(function(n) { const d = toIsoDate_(n.CREE_LE); return d >= debut && d <= fin; });
  const parType = {}; ncs.forEach(function(n) { const l = (NC_TYPES[n.TYPE] || {}).label || n.TYPE; parType[l] = (parType[l] || 0) + 1; });
  const sorties = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) { return e.T_SORTIE_SITE && toIsoDate_(new Date(e.T_SORTIE_SITE)) >= debut && toIsoDate_(new Date(e.T_SORTIE_SITE)) <= fin; }).length;
  const alertes = rows_(alerteSheet_(), { TS: 1, TYPE: 2 }).filter(function(a) { const d = toIsoDate_(a.TS); return d >= debut && d <= fin; }).length;
  const li = function(t) { return "<li>" + t + "</li>"; };
  const html = '<div style="font-family:Arial,sans-serif;max-width:640px;color:#1e293b"><h2 style="color:#1a3a5c">DMC Livraisons — Rapport de la semaine</h2><p style="color:#64748b">Du ' + debut + ' au ' + fin + '</p>' +
    '<h3>En bref</h3><ul>' + li("<b>" + sorties + "</b> sorties de site") + li("<b>" + ncs.length + "</b> non-conformités ouvertes") + li("<b>" + kc.reduce(function(a, c) { return a + c.livrees; }, 0) + "</b> livraisons chauffeurs réussies, <b>" + kc.reduce(function(a, c) { return a + c.echecs; }, 0) + "</b> échecs") + li("<b>" + alertes + "</b> alertes flotte") + '</ul>' +
    (Object.keys(parType).length ? '<h3>Non-conformités par type</h3><ul>' + Object.keys(parType).map(function(k) { return li(esc_(k) + " : <b>" + parType[k] + "</b>"); }).join("") + '</ul>' : "") +
    (kc.length ? '<h3>Notation des chauffeurs</h3><table style="border-collapse:collapse;width:100%"><tr style="background:#f1f5f9"><th align="left" style="padding:5px">Chauffeur</th><th>Score</th><th>Livrées</th><th>Ponctualité</th><th>Détour</th></tr>' +
      kc.map(function(c) { return '<tr><td style="padding:5px;border-bottom:1px solid #e2e8f0">' + esc_(c.nom) + '</td><td align="center"><b>' + c.score + '/100</b></td><td align="center">' + c.livrees + '/' + (c.livrees + c.echecs) + '</td><td align="center">' + (c.ponctualite === null ? "—" : c.ponctualite + " %") + '</td><td align="center">' + (c.detourMoyenPct === null ? "—" : c.detourMoyenPct + " %") + '</td></tr>'; }).join("") + '</table>' : "") +
    (veh.filter(function(v) { return v.entretien.statut === "bientot" || v.entretien.statut === "depasse"; }).length ? '<h3>Entretiens à prévoir</h3><ul>' + veh.filter(function(v) { return v.entretien.statut === "bientot" || v.entretien.statut === "depasse"; }).map(function(v) { return li(esc_(v.plaque) + " : " + (v.entretien.restantKm < 0 ? "dépassé de " + Math.abs(v.entretien.restantKm) : "dans " + v.entretien.restantKm) + " km"); }).join("") + '</ul>' : "") +
    '<p style="margin-top:18px"><a href="' + frontUrl_() + '">Ouvrir DMC Livraisons</a></p></div>';
  const to = destinatairesFlotte_().concat(rows_(getSheet("UTILISATEURS"), COL_USR).filter(function(u) { return u.ACTIF && u.EMAIL && u.ROLE === "coordinateur"; }).map(function(u) { return String(u.EMAIL).toLowerCase(); }));
  const dest = to.filter(function(x, i) { return to.indexOf(x) === i; });
  if (dest.length) GmailApp.sendEmail(dest.join(","), "[DMC Livraisons] Rapport de la semaine du " + debut, "Rapport hebdomadaire (voir la version HTML).", { htmlBody: html, name: "DMC Livraisons" });
  sendChatMessage({ text: "📊 *Rapport de la semaine* (" + debut + " → " + fin + ") : " + sorties + " sorties, " + ncs.length + " non-conformités, " + alertes + " alertes flotte. Détail envoyé par email." });
  return { ok: true, destinataires: dest.length };
}

function sauvegardeQuotidienne() { pourChaqueFiliale_(sauvegardeQuotidienne_, "sauvegardeQuotidienne"); }
function sauvegardeQuotidienne_() {
  const racine = getPhotosRootFolder_(), dossier = sousDossier_(racine, "SAUVEGARDES");
  const nom = "DMC Livraisons — sauvegarde " + dakarJour_();
  const fichiers = dossier.getFilesByName(nom);
  if (!fichiers.hasNext()) DriveApp.getFileById(ssId_()).makeCopy(nom, dossier);
  const tous = []; const it = dossier.getFiles();
  while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf("DMC Livraisons — sauvegarde ") === 0) tous.push(f); }
  tous.sort(function(a, b) { return b.getName().localeCompare(a.getName()); });
  tous.slice(CONFIG.SAUVEGARDES_GARDER).forEach(function(f) { f.setTrashed(true); });
  try { journalPurger_(); } catch (e) { console.error("purge journal : " + e.message); }
  try { purgeInternesQuotidienne_(); } catch (e) { console.error("nettoyage livraisons internes : " + e.message); }
  return { ok: true, copies: Math.min(tous.length, CONFIG.SAUVEGARDES_GARDER), dossier: dossier.getUrl() };
}

function installerDeclencheurs_() {
  const voulus = [
    { f: "surveillerChauffeurs", c: function(b) { return b.timeBased().everyMinutes(5); } },
    { f: "rapportHebdo", c: function(b) { return b.timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(7); } },
    { f: "rapportQuotidien", c: function(b) { return b.timeBased().everyDays(1).atHour(CONFIG.RAPPORT_HEURE); } },
    { f: "verifierEcheances", c: function(b) { return b.timeBased().everyDays(1).atHour(6); } },
    { f: "sauvegardeQuotidienne", c: function(b) { return b.timeBased().everyDays(1).atHour(2); } },
    { f: "gpsNettoyer", c: function(b) { return b.timeBased().everyDays(1).atHour(3); } },
    { f: "irisSynchroniserAujourdhui", c: function(b) { return b.timeBased().everyHours(1); } },
  ];
  const noms = voulus.map(function(v) { return v.f; });
  ScriptApp.getProjectTriggers().forEach(function(t) { if (noms.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t); });
  voulus.forEach(function(v) { v.c(ScriptApp.newTrigger(v.f)).create(); });
  return noms;
}

function etatModuleChauffeur_() {
  const t = ScriptApp.getProjectTriggers().map(function(x) { return x.getHandlerFunction(); });
  return { declencheurs: ["surveillerChauffeurs", "rapportHebdo", "rapportQuotidien", "verifierEcheances", "sauvegardeQuotidienne", "gpsNettoyer"].map(function(f) { return { nom: f, actif: t.indexOf(f) !== -1 }; }) };
}

/** Bouton « Initialiser » (admin) : crée les feuilles, installe les déclencheurs, teste Google Maps. */
function initialiserModuleChauffeur(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  chauffeurPreparerFeuilles_(); misSheet_(); journeeSheet_(); ctrlSheet_(); pleinSheet_(); vehSheet_(); lienSheet_(); alerteSheet_(); chargementSheet_(); accidentSheet_(); docSheet_(); notifSheet_(); rdvSheet_(); recSheet_(); depSheet_(); atelierSheet_(); ordreSheet_(); retourSheet_();
  gpsCle_(); gpsClasseur_(); chauffeursCodes_();
  let maps = { ok: false, message: "" };
  try {
    const r = Maps.newDirectionFinder().setOrigin(14.6928, -17.4467).setDestination(14.7167, -17.4677).setMode(Maps.DirectionFinder.Mode.DRIVING).getDirections();
    maps = { ok: !!(r.routes && r.routes[0]), message: r.routes && r.routes[0] ? r.routes[0].legs[0].distance.text : String(r.status || "") };
  } catch (e) { maps = { ok: false, message: e.message }; }
  let decl = []; let erreurDecl = "";
  try { decl = installerDeclencheurs_(); } catch (e) { erreurDecl = e.message; }
  return Object.assign({ ok: true, maps: maps, declencheursInstalles: decl, erreurDeclencheurs: erreurDecl, tracesUrl: gpsClasseur_().getUrl() }, etatModuleChauffeur_());
}
function getEtatModuleChauffeur(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  return Object.assign({ ok: true }, etatModuleChauffeur_());
}

// ═══════════════════════════════════════════════════════════════════════════════
// CONNECTEUR IRIS AFRIQUE — heures de départ réelles des camions (balises GPS)
// ═══════════════════════════════════════════════════════════════════════════════
// Principe : pour chaque camion de la flotte, le premier trajet du jour donne l'heure de départ réelle.
// Elle est enregistrée dans HEURE_DEPART_FLOTTE (une ligne par jour et par plaque) et sert au calcul LOI 10 h.
// Sans clé d'accès (propriété de script IRIS_API_KEY), rien ne change : le calcul reste celui de la sortie du site.
// La clé ne figure jamais dans le code ni dans le dépôt : elle se saisit dans Paramètres du projet > Propriétés du script.
// Propriétés : IRIS_API_KEY (clé fournie par IRIS), IRIS_API_URL (facultatif, défaut https://mapon.com/api/v1).
// Hypothèse à confirmer avec IRIS : leur plateforme repose sur l'API Mapon (unit/list.json, route/list.json).

const IRIS_URL_DEFAUT = "https://mapon.com/api/v1";

function irisConfig_() {
  const p = propsF_();
  const cle = String(p.getProperty("IRIS_API_KEY") || "").trim();
  const url = String(p.getProperty("IRIS_API_URL") || IRIS_URL_DEFAUT).trim().replace(/\/+$/, "");
  return { cle: cle, url: url, actif: !!cle };
}

/** Plaque comparable : majuscules, lettres et chiffres seulement (« DK-4821-AB » = « dk 4821 ab »). */
function irisPlaque_(s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }

/** Appel GET de l'API ; renvoie le contenu JSON ou lève une erreur lisible (sans jamais citer la clé). */
function irisAppel_(cfg, chemin, requete) {
  let url = cfg.url + "/" + chemin + "?key=" + encodeURIComponent(cfg.cle);
  Object.keys(requete || {}).forEach(function(k) {
    const v = requete[k];
    (Array.isArray(v) ? v : [v]).forEach(function(x) { url += "&" + encodeURIComponent(k) + "=" + encodeURIComponent(x); });
  });
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  const code = r.getResponseCode();
  let json = null;
  try { json = JSON.parse(r.getContentText()); } catch (e) { json = null; }
  if (code !== 200 || !json) throw new Error("IRIS : réponse " + code + " pour " + chemin);
  if (json.error) throw new Error("IRIS : " + String((json.error && (json.error.msg || json.error.message)) || "erreur") + " (" + chemin + ")");
  return json;
}

/** Fonction pure. Associe chaque camion IRIS à une plaque de la flotte et renvoie le premier départ du jour.
 *  unites : réponse de unit/list.json ; routes : réponse de route/list.json ; plaques : [{plaque, chauffeurId, site}] ;
 *  formatHeure(isoUtc) → "HH:mm" (heure de Dakar) ; borneDebutMs : début du jour (ms). */
function irisPremiersDeparts_(unites, routes, plaques, formatHeure, borneDebutMs) {
  const listeUnites = ((unites && unites.data && unites.data.units) || []);
  const parUnite = {};
  listeUnites.forEach(function(u) {
    const id = String(u.unit_id !== undefined ? u.unit_id : u.id);
    parUnite[id] = { numero: irisPlaque_(u.number), libelle: irisPlaque_(u.label || u.name) };
  });
  const sorties = {};
  ((routes && routes.data && routes.data.units) || []).forEach(function(bloc) {
    const id = String(bloc.unit_id !== undefined ? bloc.unit_id : bloc.id);
    const u = parUnite[id]; if (!u) return;
    const cible = plaques.find(function(p) {
      const pl = irisPlaque_(p.plaque); if (!pl) return false;
      return u.numero === pl || (u.libelle && u.libelle.indexOf(pl) !== -1);
    });
    if (!cible) return;
    let premier = null;
    (bloc.routes || []).forEach(function(r) {
      if (r.type && String(r.type).toLowerCase() !== "route") return;     // on ignore les arrêts
      const t = r.start && r.start.time; if (!t) return;
      const ms = Date.parse(t); if (isNaN(ms) || ms < borneDebutMs) return;
      if (premier === null || ms < premier) premier = ms;
    });
    if (premier === null) return;
    const cle = irisPlaque_(cible.plaque);
    if (!sorties[cle] || premier < sorties[cle].ms) {
      sorties[cle] = { plaque: cible.plaque, chauffeurId: cible.chauffeurId || "", site: cible.site || "", ms: premier, heure: formatHeure(new Date(premier).toISOString()) };
    }
  });
  return Object.keys(sorties).map(function(k) { return sorties[k]; });
}

function irisFeuille_() {
  const ss = SpreadsheetApp.openById(ssId_());
  let sh = ss.getSheetByName("HEURE_DEPART_FLOTTE");
  if (!sh) { ss.insertSheet("HEURE_DEPART_FLOTTE"); ensureSheetsExist(); sh = ss.getSheetByName("HEURE_DEPART_FLOTTE"); }
  return sh;
}

/** Synchronise le jour donné (« aaaa-mm-jj », par défaut aujourd'hui à Dakar). Sans clé : ne fait rien. */
function irisSynchroniser_(jour) {
  const cfg = irisConfig_();
  const j = jour || dakarJour_();
  if (!cfg.actif) return { ok: true, actif: false, jour: j, enregistres: 0, message: "Connecteur IRIS non configuré (propriété IRIS_API_KEY absente)." };
  const plaques = sheetToObjects(getSheet("FLOTTE_CHAUFFEURS"), COL_FLOTTE_CHAUFFEURS)
    .filter(function(c) { return c.ACTIF !== false && String(c.ACTIF).toUpperCase() !== "FALSE" && c.PLAQUE; })
    .map(function(c) { return { plaque: String(c.PLAQUE), chauffeurId: c.ID, site: c.SITE || "" }; });
  if (!plaques.length) return { ok: true, actif: true, jour: j, enregistres: 0, message: "Aucune plaque dans la flotte." };
  const debut = Date.parse(j + "T00:00:00Z");          // Dakar est à l'heure UTC, sans changement d'heure
  const fin = debut + 24 * 3600 * 1000 - 1000;
  const unites = irisAppel_(cfg, "unit/list.json", {});
  const ids = ((unites.data && unites.data.units) || []).map(function(u) { return u.unit_id !== undefined ? u.unit_id : u.id; });
  if (!ids.length) return { ok: true, actif: true, jour: j, enregistres: 0, message: "Aucun camion renvoyé par IRIS." };
  const routes = irisAppel_(cfg, "route/list.json", { from: new Date(debut).toISOString().replace(".000", ""), till: new Date(fin).toISOString().replace(".000", ""), "unit_id[]": ids });
  const formatHeure = function(iso) { return Utilities.formatDate(new Date(iso), "Africa/Dakar", "HH:mm"); };
  const departs = irisPremiersDeparts_(unites, routes, plaques, formatHeure, debut);
  const sh = irisFeuille_();
  const donnees = sh.getDataRange().getValues();
  let maj = 0, ajout = 0;
  departs.forEach(function(d) {
    const loi = parseInt(d.heure.slice(0, 2), 10) >= 10 ? "OUI" : "NON";
    let ligne = -1;
    for (let i = 1; i < donnees.length; i++) {
      if (toIsoDate_(donnees[i][COL_HEURE_DEPART.DATE - 1]) === j && irisPlaque_(donnees[i][COL_HEURE_DEPART.PLAQUE - 1]) === irisPlaque_(d.plaque)) { ligne = i + 1; break; }
    }
    if (ligne > 0) {
      sh.getRange(ligne, COL_HEURE_DEPART.HEURE_DEPART, 1, 1).setNumberFormat("@").setValue(d.heure);
      sh.getRange(ligne, COL_HEURE_DEPART.LOI_10H, 1, 1).setValue(loi);
      sh.getRange(ligne, COL_HEURE_DEPART.COMMENTAIRE, 1, 1).setValue("IRIS");
      maj++;
    } else {
      const l = sh.getLastRow() + 1;
      sh.getRange(l, 1, 1, 13).setNumberFormat("@").setValues([[genId(), j, d.chauffeurId, d.plaque, d.site, "", d.heure, "", "", "", loi, "", "IRIS"]]);
      ajout++;
    }
  });
  return { ok: true, actif: true, jour: j, camions: ids.length, departs: departs.length, ajoutes: ajout, misAJour: maj, enregistres: ajout + maj };
}

/** Déclencheur horaire : n'écrit rien tant que la clé n'est pas saisie ; une erreur IRIS n'arrête jamais l'application. */
function irisSynchroniserAujourdhui() {
  try { return irisSynchroniser_(); } catch (e) { console.error("IRIS : " + e.message); return { ok: false, message: e.message }; }
}

/** Table « aaaa-mm-jj|PLAQUE » → « HH:mm » des départs enregistrés par IRIS (lecture seule, vide en cas de problème). */
function irisDepartsConnus_() {
  const table = {};
  try {
    const sh = getSheet("HEURE_DEPART_FLOTTE"); if (!sh) return table;
    sheetToObjects(sh, COL_HEURE_DEPART).forEach(function(r) {
      if (String(r.COMMENTAIRE) !== "IRIS" || !r.HEURE_DEPART) return;
      let h = r.HEURE_DEPART;
      if (Object.prototype.toString.call(h) === "[object Date]") h = Utilities.formatDate(h, "Africa/Dakar", "HH:mm");
      table[toIsoDate_(r.DATE) + "|" + irisPlaque_(r.PLAQUE)] = String(h).slice(0, 5);
    });
  } catch (e) { console.warn("IRIS lecture : " + e.message); }
  return table;
}

function irisAutorise_(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  return u;
}

function synchroniserIris(params) {
  irisAutorise_(params);
  const jour = params.jour && /^\d{4}-\d{2}-\d{2}$/.test(String(params.jour)) ? String(params.jour) : "";
  return irisSynchroniser_(jour);
}

function getEtatIris(params) {
  irisAutorise_(params);
  const cfg = irisConfig_();
  const decl = ScriptApp.getProjectTriggers().some(function(t) { return t.getHandlerFunction() === "irisSynchroniserAujourdhui"; });
  return { ok: true, configure: cfg.actif, url: cfg.url, declencheurActif: decl };
}

// ═══════════════════════════════════════════════════════════════════════════════
// MODULE CHAUFFEUR III — tonnage et remplissage, accidents, heures supplémentaires, rapport quotidien
// ═══════════════════════════════════════════════════════════════════════════════

CONFIG.CONTROLE_PHOTOS_ETAT_MIN  = 2;      // photos du camion (avant, arrière, côtés) à chaque contrôle, en plus du tableau de bord
CONFIG.LIVRAISON_BL_OBLIGATOIRE  = true;   // photo du bon de livraison signé par le client à chaque livraison
CONFIG.JOURNEE_NORMALE_H         = 9;      // heures de présence d'une journée normale (pause comprise) ; au-delà = heures supplémentaires
CONFIG.KM_ECART_MIN_KM           = 15;     // écart compteur / GPS toléré (en km)…
CONFIG.KM_ECART_PCT              = 25;     // …ou en % des km GPS, le plus grand des deux
CONFIG.REMPLISSAGE_CIBLE_PCT     = 80;     // en dessous : camion jugé sous-rempli (full truck load non atteint)
CONFIG.REMPLISSAGE_SURCHARGE_PCT = 100;    // au-dessus : surcharge (alerte)
CONFIG.ACCIDENT_PHOTOS_MIN       = 1;
CONFIG.RAPPORT_HEURE             = 19;     // heure d'envoi du rapport quotidien

const PROPRETES = ["propre", "correcte", "sale"];
const COL_CHG = { ID:1, DATE:2, TS:3, TYPE:4, CHAUFFEUR_ID:5, CHAUFFEUR_NOM:6, PLAQUE:7, TRANSPORTEUR:8, CAPACITE_T:9, TONNAGE_T:10, TAUX_PCT:11,
                  NB_LIVRAISONS:12, REMARQUE:13, FICHIER:14, PAR:15, LAT:16, LON:17, CLIENT_ID:18 };
const CHG_HEADERS = ["ID","Date","Ts","Type","ChauffeurId","Chauffeur","Plaque","Transporteur","CapaciteT","TonnageT","TauxPct","NbLivraisons","Remarque","Fichier","Par","Lat","Lon","ClientId"];
const COL_ACC = { ID:1, TS:2, DATE:3, CHAUFFEUR_ID:4, CHAUFFEUR_NOM:5, PLAQUE:6, GRAVITE:7, DESCRIPTION:8, BLESSES:9, TIERS:10, TIERS_INFO:11, POLICE:12, ROULANT:13,
                  LAT:14, LON:15, PRECISION_M:16, SOURCE_POS:17, ADRESSE:18, FICHIERS:19, EXP_EN_COURS:20, STATUT:21, SUITE:22, CLIENT_ID:23 };
const ACC_HEADERS = ["ID","Ts","Date","ChauffeurId","Chauffeur","Plaque","Gravite","Description","Blesses","Tiers","TiersInfo","Police","Roulant","Lat","Lon","PrecisionM","SourcePosition","Adresse","Fichiers","LivraisonsEnCours","Statut","Suite","ClientId"];
const ACC_GRAVITES = { leger: "Léger (sans dégât important)", materiel: "Dégâts matériels", corporel: "Avec blessé(s)" };
function chargementSheet_() { return chauffeurFeuille_("CHARGEMENTS_TOURNEE", CHG_HEADERS, [2]); }
function accidentSheet_()   { return chauffeurFeuille_("ACCIDENTS", ACC_HEADERS, [3]); }

function nbLivraisonsJour_(chauffeurId, date) {
  return sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) {
    return e.MODE_LIVRAISON === "interne" && e.CHAUFFEUR_FLOTTE_ID === chauffeurId && !e.ARCHIVED_AT && toIsoDate_(e.DATE_LIVRAISON_PREVUE) === date;
  }).length;
}
function capaciteVehicule_(plaque) {
  const v = rows_(vehSheet_(), COL_VEH).find(function(x) { return String(x.PLAQUE).toUpperCase() === String(plaque).toUpperCase(); });
  return v ? Number(v.CAPACITE_T) || 0 : 0;
}
function heureDakar_(v) { return v ? Utilities.formatDate(new Date(v), "Africa/Dakar", "HH:mm") : ""; }
function positionValide_(p) {
  p = p || {};
  const la = Number(p.lat), lo = Number(p.lon);
  return isFinite(la) && isFinite(lo) && p.lat !== "" && p.lon !== "" && Math.abs(la) <= 90 && Math.abs(lo) <= 180 ? { lat: la, lon: lo, acc: isFinite(+p.accuracy) ? +p.accuracy : null } : null;
}

/** Enregistre une photo dans Drive (<racine>/<famille>/<plaque>/<aaaa-mm>) et la référence dans PHOTOS_CHARGEMENT sous « cle ». */
function photoFlotteSave_(famille, sous, cle, type, dataUrl, prefixeNom, u) {
  const s = String(dataUrl), comma = s.indexOf(",");
  if (comma < 0 || s.indexOf("data:image/") !== 0) throw new Error("Image invalide");
  const mime = s.substring(5, s.indexOf(";")) || "image/jpeg";
  const bytes = Utilities.base64Decode(s.substring(comma + 1));
  if (bytes.length < 1000) throw new Error("Image vide ou corrompue");
  const dossier = sousDossier_(sousDossier_(sousDossier_(getPhotosRootFolder_(), famille), safeDriveName_(sous || "SANS_PLAQUE", 20)), Utilities.formatDate(new Date(), "Africa/Dakar", "yyyy-MM"));
  const nom = safeDriveName_(prefixeNom, 30) + "_" + dakarJour_() + "_" + Utilities.formatDate(new Date(), "Africa/Dakar", "HHmmss") + "_" + Math.floor(Math.random() * 900 + 100) + "." + (mime.indexOf("png") >= 0 ? "png" : "jpg");
  const f = dossier.createFile(Utilities.newBlob(bytes, mime, nom));
  photoLigneAjouter_(cle, type, f, dossier, nom, u.EMAIL, u.NOM);
  return f.getId();
}

// ── Tonnage et taux de remplissage (camions DMC et sous-traitants) ─────────────

function chargementEnregistrer_(d, u) {
  const id = genId();
  const taux = d.capaciteT > 0 ? Math.round(d.tonnage / d.capaciteT * 1000) / 10 : "";
  const fichier = d.photoTicket ? photoFlotteSave_("CHARGEMENTS", d.plaque, "CHG:" + id, "chargement", d.photoTicket, "pesee_" + d.plaque, u) : "";
  const pos = positionValide_(d.position);
  chargementSheet_().appendRow([id, d.date, now(), d.type, d.chauffeurId || "", d.chauffeurNom || "", String(d.plaque).toUpperCase(), d.transporteur || "", d.capaciteT || "", d.tonnage, taux,
    d.nbLivraisons === undefined || d.nbLivraisons === null ? "" : d.nbLivraisons, String(d.remarque || "").substring(0, 300), fichier, u.NOM || u.EMAIL, pos ? pos.lat : "", pos ? pos.lon : "", d.clientId || ""]);
  if (taux !== "" && taux > CONFIG.REMPLISSAGE_SURCHARGE_PCT) {
    alerteFlotte_("sur_" + id, "SURCHARGE", "Camion en surcharge — " + d.plaque,
      (d.chauffeurNom || d.transporteur || d.plaque) + " : " + d.tonnage + " t chargées pour une capacité de " + d.capaciteT + " t (" + taux + " %). Risque de sécurité et de contravention.", { chauffeurId: d.chauffeurId, ttl: 21600, page: "#/flotte/chargements" });
  }
  return { ok: true, id: id, tauxPct: taux === "" ? null : taux };
}

/** Le chauffeur déclare le tonnage chargé dans son camion avant de partir en tournée. */
function chauffeurChargement(params) {
  const c = chauffeurDe_(params), ch = c.ch;
  const t = Number(String(params.tonnage).replace(",", "."));
  if (!isFinite(t) || t <= 0 || t > 100) throw new Error("Indiquez le tonnage chargé, en tonnes (ex. 8,5)");
  const clientId = String(params.clientId || "");
  if (clientId && rows_(chargementSheet_(), COL_CHG).some(function(x) { return x.CLIENT_ID === clientId; })) return { ok: true, doublon: true };
  const auj = dakarJour_();
  return chargementEnregistrer_({ type: "interne", date: auj, chauffeurId: ch.ID, chauffeurNom: ch.NOM, plaque: ch.PLAQUE, transporteur: "DMC", capaciteT: capaciteVehicule_(ch.PLAQUE),
    tonnage: Math.round(t * 100) / 100, nbLivraisons: nbLivraisonsJour_(ch.ID, auj), remarque: params.remarque, photoTicket: params.photoTicket, position: params.position, clientId: clientId }, c.u);
}

/** Le responsable des chauffeurs saisit un chargement (surtout les camions sous-traitants, qui n'ont pas l'application). */
function flotteChargement(params) {
  const u = flotteAutorise_(params.acteurEmail);
  const t = Number(String(params.tonnage).replace(",", "."));
  if (!isFinite(t) || t <= 0 || t > 100) throw new Error("Indiquez le tonnage chargé, en tonnes");
  const date = params.date ? toIsoDate_(params.date) : dakarJour_();
  if (params.type === "sous_traitant") {
    const plaque = String(params.plaque || "").trim().toUpperCase();
    if (!plaque) throw new Error("Indiquez la plaque du camion");
    const transporteur = String(params.transporteur || "").trim();
    if (!transporteur) throw new Error("Indiquez le transporteur (société sous-traitante)");
    const cap = Number(String(params.capaciteT).replace(",", "."));
    if (!isFinite(cap) || cap <= 0 || cap > 100) throw new Error("Indiquez la capacité du camion (charge utile, en tonnes)");
    return chargementEnregistrer_({ type: "sous_traitant", date: date, chauffeurNom: String(params.chauffeurNom || "").trim().substring(0, 80), plaque: plaque, transporteur: transporteur, capaciteT: cap,
      tonnage: Math.round(t * 100) / 100, nbLivraisons: params.nbLivraisons === "" || params.nbLivraisons === undefined ? "" : Number(params.nbLivraisons) || 0, remarque: params.remarque, photoTicket: params.photoTicket }, u);
  }
  const ch = chauffeursCodes_().find(function(x) { return x.ID === String(params.chauffeurId); });
  if (!ch) throw new Error("Chauffeur introuvable");
  return chargementEnregistrer_({ type: "interne", date: date, chauffeurId: ch.ID, chauffeurNom: ch.NOM, plaque: ch.PLAQUE, transporteur: "DMC", capaciteT: capaciteVehicule_(ch.PLAQUE),
    tonnage: Math.round(t * 100) / 100, nbLivraisons: nbLivraisonsJour_(ch.ID, date), remarque: params.remarque, photoTicket: params.photoTicket }, u);
}

function chargementVue_(r) {
  return { id: r.ID, date: toIsoDate_(r.DATE), at: iso_(r.TS), type: r.TYPE, chauffeur: r.CHAUFFEUR_NOM, plaque: r.PLAQUE, transporteur: r.TRANSPORTEUR,
    capaciteT: r.CAPACITE_T === "" ? null : Number(r.CAPACITE_T), tonnageT: Number(r.TONNAGE_T), tauxPct: r.TAUX_PCT === "" ? null : Number(r.TAUX_PCT),
    nbLivraisons: r.NB_LIVRAISONS === "" ? null : Number(r.NB_LIVRAISONS), remarque: r.REMARQUE || "", fichier: r.FICHIER || "", par: r.PAR || "" };
}
function chargementsResume_(liste) {
  const agr = function(l) {
    const avecCap = l.filter(function(x) { return x.capaciteT > 0; });
    const t = l.reduce(function(a, x) { return a + x.tonnageT; }, 0), cap = avecCap.reduce(function(a, x) { return a + x.capaciteT; }, 0), tAvec = avecCap.reduce(function(a, x) { return a + x.tonnageT; }, 0);
    return { nb: l.length, tonnageT: Math.round(t * 10) / 10, tauxPct: cap > 0 ? Math.round(tAvec / cap * 1000) / 10 : null,
      sousRemplis: avecCap.filter(function(x) { return x.tauxPct < CONFIG.REMPLISSAGE_CIBLE_PCT; }).length, surcharges: avecCap.filter(function(x) { return x.tauxPct > CONFIG.REMPLISSAGE_SURCHARGE_PCT; }).length };
  };
  return { total: agr(liste), interne: agr(liste.filter(function(x) { return x.type === "interne"; })), sousTraitant: agr(liste.filter(function(x) { return x.type === "sous_traitant"; })),
    ciblePct: CONFIG.REMPLISSAGE_CIBLE_PCT };
}
function getChargements(params) {
  flotteAutorise_(params.acteurEmail);
  const fin = params.dateFin || dakarJour_(), debut = params.dateDebut || dakarJour_(Date.now() - 29 * 86400000);
  const tous = rows_(chargementSheet_(), COL_CHG).map(chargementVue_);
  const liste = tous.filter(function(x) { return x.date >= debut && x.date <= fin; }).sort(function(a, b) { return String(b.at).localeCompare(String(a.at)); }).slice(0, 400);
  const sug = {};
  tous.filter(function(x) { return x.type === "sous_traitant"; }).forEach(function(x) { sug[x.plaque] = { plaque: x.plaque, transporteur: x.transporteur, capaciteT: x.capaciteT, chauffeur: x.chauffeur }; });
  return { ok: true, dateDebut: debut, dateFin: fin, chargements: liste, resume: chargementsResume_(liste), sousTraitants: Object.keys(sug).map(function(k) { return sug[k]; }) };
}
function supprimerChargement(params) {
  const u = flotteAutorise_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé au responsable des chauffeurs");
  const sh = chargementSheet_(), r = rows_(sh, COL_CHG).find(function(x) { return x.ID === String(params.id); });
  if (!r) throw new Error("Chargement introuvable");
  sh.deleteRow(r._row);
  return { ok: true };
}

// ── Accidents ──────────────────────────────────────────────────────────────────

/** Le chauffeur déclare un accident : photos + position GPS. Le responsable est prévenu tout de suite (Chat + email). */
function chauffeurAccident(params) {
  const c = chauffeurDe_(params), ch = c.ch, u = c.u;
  const gravite = ACC_GRAVITES[params.gravite] ? params.gravite : "materiel";
  const desc = String(params.description || "").trim().substring(0, 600);
  if (desc.length < 5) throw new Error("Décrivez ce qui s'est passé");
  const photos = Array.isArray(params.photos) ? params.photos : [];
  if (photos.length < CONFIG.ACCIDENT_PHOTOS_MIN) throw new Error("Prenez au moins " + CONFIG.ACCIDENT_PHOTOS_MIN + " photo (dégâts, lieu, véhicules concernés)");
  if (photos.length > 10) throw new Error("Maximum 10 photos");
  const sh = accidentSheet_(), clientId = String(params.clientId || "");
  if (clientId && rows_(sh, COL_ACC).some(function(x) { return x.CLIENT_ID === clientId; })) return { ok: true, doublon: true };
  // Heure réelle (l'appareil peut avoir été hors ligne)
  let ts = Date.now();
  if (params.clientTs) { const t = gpsParseTs_(params.clientTs); if (t <= Date.now() + 120000 && t > Date.now() - 72 * 3600000) ts = t; }
  // Position : celle de l'appareil au moment du clic ; à défaut, la dernière position reçue par le suivi GPS
  let pos = positionValide_(params.position), source = pos ? "appareil" : "";
  if (!pos) {
    try { const g = gpsDernierePosition_(String(chauffeursCodes_().find(function(x) { return x.ID === ch.ID; }).CODE_GPS).toUpperCase()); if (g && Date.now() - g.ts < 6 * 3600000) { pos = { lat: g.lat, lon: g.lon, acc: null }; source = "suivi GPS (" + Math.round((Date.now() - g.ts) / 60000) + " min avant)"; } } catch (e) {}
  }
  let adresse = "";
  if (pos) { try { const r = Maps.newGeocoder().setLanguage("fr").reverseGeocode(pos.lat, pos.lon); if (r.results && r.results[0]) adresse = r.results[0].formatted_address; } catch (e) {} }
  const id = genId();
  const ids = photos.map(function(d, i) { return photoFlotteSave_("ACCIDENTS", ch.PLAQUE, "ACC:" + id, "accident", d, "accident_" + ch.PLAQUE + "_" + (i + 1), u); });
  const mis = rows_(misSheet_(), COL_MIS).filter(function(m) { return m.CHAUFFEUR_ID === ch.ID && (m.STATUT === "recupere" || m.STATUT === "arrive"); });
  const cmds = getCmdsCache(), exps = {}; sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).forEach(function(e) { exps[e.ID] = e; });
  const encours = mis.map(function(m) { return (cmds[(exps[m.EXP_ID] || {}).CMD_ID] || {}).NOM_CLIENT || m.EXP_ID; });
  const blesses = params.blesses === true || String(params.blesses) === "true" || gravite === "corporel";
  const tiers = params.tiers === true || String(params.tiers) === "true";
  const roulant = !(params.roulant === false || String(params.roulant) === "false");
  sh.appendRow([id, new Date(ts).toISOString(), Utilities.formatDate(new Date(ts), "Africa/Dakar", "yyyy-MM-dd"), ch.ID, ch.NOM, ch.PLAQUE, gravite, desc, blesses, tiers,
    String(params.tiersInfo || "").trim().substring(0, 300), params.police === true || String(params.police) === "true", roulant,
    pos ? pos.lat : "", pos ? pos.lon : "", pos && pos.acc !== null ? Math.round(pos.acc) : "", source, adresse, ids.join(","), encours.join(" | "), "ouvert", "", clientId]);
  const lien = pos ? "https://www.google.com/maps?q=" + pos.lat + "," + pos.lon : "";
  alerteFlotte_("acc_" + id, "ACCIDENT", "ACCIDENT — " + ch.PLAQUE + " (" + ch.NOM + ")",
    ACC_GRAVITES[gravite] + (blesses ? " — BLESSÉ(S)" : "") + (roulant ? "" : " — VÉHICULE IMMOBILISÉ") + "\n" + desc +
    (tiers ? "\nTiers impliqué : " + (String(params.tiersInfo || "").trim() || "à préciser") : "") +
    "\nLieu : " + (adresse || (pos ? pos.lat.toFixed(5) + ", " + pos.lon.toFixed(5) : "position inconnue")) + (lien ? "\n" + lien : "") +
    (encours.length ? "\nLivraisons en cours à réaffecter : " + encours.join(", ") : "") + "\n" + ids.length + " photo(s) dans l'application.",
    { chauffeurId: ch.ID, ttl: 21600, page: "#/flotte/accidents", dest: destinatairesRapport_() });
  return { ok: true, id: id };
}

function accidentVue_(r) {
  return { id: r.ID, at: iso_(r.TS), date: toIsoDate_(r.DATE), chauffeur: r.CHAUFFEUR_NOM, plaque: r.PLAQUE, gravite: r.GRAVITE, description: r.DESCRIPTION,
    blesses: r.BLESSES === true || String(r.BLESSES).toUpperCase() === "TRUE", tiers: r.TIERS === true || String(r.TIERS).toUpperCase() === "TRUE", tiersInfo: r.TIERS_INFO || "",
    police: r.POLICE === true || String(r.POLICE).toUpperCase() === "TRUE", roulant: !(r.ROULANT === false || String(r.ROULANT).toUpperCase() === "FALSE"),
    lat: r.LAT === "" ? null : Number(r.LAT), lon: r.LON === "" ? null : Number(r.LON), precisionM: r.PRECISION_M === "" ? null : Number(r.PRECISION_M), sourcePosition: r.SOURCE_POS || "",
    adresse: r.ADRESSE || "", fichiers: String(r.FICHIERS || "").split(",").filter(Boolean), livraisonsEnCours: r.EXP_EN_COURS || "", statut: r.STATUT || "ouvert", suite: r.SUITE || "" };
}
function getAccidents(params) {
  flotteAutorise_(params.acteurEmail);
  const fin = params.dateFin || dakarJour_(), debut = params.dateDebut || dakarJour_(Date.now() - 89 * 86400000);
  const l = rows_(accidentSheet_(), COL_ACC).map(accidentVue_).filter(function(x) { return x.date >= debut && x.date <= fin; }).sort(function(a, b) { return String(b.at).localeCompare(String(a.at)); });
  return { ok: true, dateDebut: debut, dateFin: fin, accidents: l, ouverts: l.filter(function(x) { return x.statut !== "clos"; }).length };
}
/** Suivi d'un accident par le responsable : statut (ouvert / en cours / clos) et note (assurance, constat, réparation…). */
function majAccident(params) {
  const u = flotteAutorise_(params.acteurEmail);
  const sh = accidentSheet_(), r = rows_(sh, COL_ACC).find(function(x) { return x.ID === String(params.id); });
  if (!r) throw new Error("Accident introuvable");
  if (["ouvert", "en_cours", "clos"].indexOf(params.statut) !== -1) sh.getRange(r._row, COL_ACC.STATUT).setValue(params.statut);
  const note = String(params.note || "").trim().substring(0, 400);
  if (note) sh.getRange(r._row, COL_ACC.SUITE).setValue((r.SUITE ? r.SUITE + "\n" : "") + heureDakar_(Date.now()) + " " + dakarJour_() + " — " + (u.NOM || u.EMAIL) + " : " + note);
  return { ok: true };
}

// ── Heures de la journée (présence, heures supplémentaires) ────────────────────

function journeeHeures_(j, retour, date) {
  const debut = j && j.DEBUT ? new Date(j.DEBUT).getTime() : null;
  let fin = j && j.FIN ? new Date(j.FIN).getTime() : null, estimee = false;
  if (debut && !fin && retour) { fin = new Date(retour.TS).getTime(); estimee = true; }
  if (debut && !fin && date === dakarJour_()) { fin = Date.now(); estimee = true; }
  const dureeH = debut && fin ? Math.round((fin - debut) / 360000) / 10 : null;
  return { debut: debut ? new Date(debut).toISOString() : null, fin: fin ? new Date(fin).toISOString() : null, finEstimee: estimee, dureeH: dureeH,
    heuresSup: dureeH === null ? 0 : Math.max(0, Math.round((dureeH - CONFIG.JOURNEE_NORMALE_H) * 10) / 10) };
}

// ── Rapport quotidien ──────────────────────────────────────────────────────────

function destinatairesRapport_() {
  const p = String(propsF_().getProperty("RAPPORT_DEST") || "").split(/[,;\s]+/).filter(function(x) { return x.indexOf("@") > 0; }).map(function(x) { return x.toLowerCase(); });
  if (p.length) return p.filter(function(x, i) { return p.indexOf(x) === i; });
  const co = rows_(getSheet("UTILISATEURS"), COL_USR).filter(function(u) { return u.ACTIF && u.EMAIL && u.ROLE === "coordinateur"; }).map(function(u) { return String(u.EMAIL).toLowerCase(); });
  const l = destinatairesFlotte_().concat(co);
  return l.filter(function(x, i) { return l.indexOf(x) === i; });
}
function getParamsRapport(params) {
  flotteAutorise_(params.acteurEmail);
  const brut = String(propsF_().getProperty("RAPPORT_DEST") || "").trim();
  return { ok: true, destinataires: destinatairesRapport_(), personnalise: !!brut, heure: CONFIG.RAPPORT_HEURE, journeeNormaleH: CONFIG.JOURNEE_NORMALE_H, ciblePct: CONFIG.REMPLISSAGE_CIBLE_PCT };
}
function setParamsRapport(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé au responsable des chauffeurs");
  const l = String(params.destinataires || "").split(/[,;\s]+/).filter(function(x) { return x; });
  const mauvais = l.filter(function(x) { return !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x); });
  if (mauvais.length) throw new Error("Adresse email invalide : " + mauvais[0]);
  if (l.length) propsF_().setProperty("RAPPORT_DEST", l.join(",")); else propsF_().deleteProperty("RAPPORT_DEST");
  return { ok: true, destinataires: destinatairesRapport_() };
}

function rapportQuotidienDonnees_(date) {
  date = date || dakarJour_();
  const jourDe = function(v) { return v ? toIsoDate_(new Date(v)) : ""; };
  const chs = chauffeursCodes_().filter(actifChauffeur_);
  const jours = rows_(journeeSheet_(), COL_JOURNEE).filter(function(j) { return toIsoDate_(j.DATE) === date; });
  const ctrls = rows_(ctrlSheet_(), COL_CTRL).filter(function(x) { return toIsoDate_(x.DATE) === date; });
  const chgs = rows_(chargementSheet_(), COL_CHG).filter(function(x) { return toIsoDate_(x.DATE) === date; }).map(chargementVue_);
  const accs = rows_(accidentSheet_(), COL_ACC).map(accidentVue_).filter(function(x) { return x.date === date; });
  const expsAll = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP), expById = {}; expsAll.forEach(function(e) { expById[e.ID] = e; });
  const cmds = getCmdsCache();
  const nomClient = function(expId) { return (cmds[(expById[expId] || {}).CMD_ID] || {}).NOM_CLIENT || ""; };
  const prevues = expsAll.filter(function(e) { return e.MODE_LIVRAISON === "interne" && !e.ARCHIVED_AT && toIsoDate_(e.DATE_LIVRAISON_PREVUE) === date; });
  const miss = rows_(misSheet_(), COL_MIS), missJour = miss.filter(function(m) { return jourDe(m.T_LIVRE || m.T_ECHEC) === date; });
  const misParExp = {}; miss.forEach(function(m) { misParExp[m.EXP_ID] = m; });
  const livreesJ = missJour.filter(function(m) { return m.STATUT === "livre"; }), echecsJ = missJour.filter(function(m) { return m.STATUT === "echec"; });
  const aTemps = livreesJ.filter(function(m) { const e = expById[m.EXP_ID] || {}, prev = toIsoDate_(e.DATE_LIVRAISON_PREVUE); return !prev || date <= prev; }).length;
  const restantes = prevues.filter(function(e) { const m = misParExp[e.ID]; return !m || m.STATUT !== "livre"; });

  const lignes = chs.map(function(c) {
    const j = jours.filter(function(x) { return x.CHAUFFEUR_ID === c.ID; }).pop() || null;
    const cc = ctrls.filter(function(x) { return x.CHAUFFEUR_ID === c.ID; });
    const dep = cc.filter(function(x) { return x.TYPE === "depart"; }).shift() || null, ret = cc.filter(function(x) { return x.TYPE === "retour"; }).pop() || null;
    const mm = missJour.filter(function(m) { return m.CHAUFFEUR_ID === c.ID; });
    const liv = mm.filter(function(m) { return m.STATUT === "livre"; }), ech = mm.filter(function(m) { return m.STATUT === "echec"; });
    const mesPrev = prevues.filter(function(e) { return e.CHAUFFEUR_FLOTTE_ID === c.ID; });
    const mesChg = chgs.filter(function(x) { return x.type === "interne" && x.plaque === String(c.PLAQUE).toUpperCase() && (!x.chauffeur || x.chauffeur === c.NOM); });
    const tonnage = mesChg.reduce(function(a, x) { return a + x.tonnageT; }, 0), cap = mesChg.reduce(function(a, x) { return a + (x.capaciteT || 0); }, 0);
    const tonnageAvecCap = mesChg.filter(function(x) { return x.capaciteT > 0; }).reduce(function(a, x) { return a + x.tonnageT; }, 0);   // le taux ne compte que les chargements dont la capacité est connue
    const h = journeeHeures_(j, ret, date);
    const km = j && j.KM_REEL !== "" ? Number(j.KM_REEL) : null;
    const ctl = function(x) { return x ? { fait: true, heure: heureDakar_(x.TS), km: Number(x.KM), carburant: x.CARBURANT, etat: x.ETAT, proprete: x.PROPRETE || "", photosCompteur: String(x.FICHIERS_COMPTEUR || "").split(",").filter(Boolean).length, photosEtat: String(x.FICHIERS || "").split(",").filter(Boolean).length } : { fait: false }; };
    return { id: c.ID, nom: c.NOM, plaque: c.PLAQUE, journee: h, kmGps: km, kmCompteur: dep && ret ? Number(ret.KM) - Number(dep.KM) : null, controleDepart: ctl(dep), controleRetour: ctl(ret),
      prevues: mesPrev.length, livrees: liv.length, echecs: ech.length, reserves: liv.filter(function(m) { return m.RESERVES; }).length, sansBl: liv.filter(function(m) { return String(m.ALERTES || "").indexOf("SANS_BL") !== -1; }).length,
      tonnageT: Math.round(tonnage * 100) / 100, capaciteT: cap > 0 ? cap : null, tauxPct: cap > 0 ? Math.round(tonnageAvecCap / cap * 1000) / 10 : null, accidents: accs.filter(function(a) { return a.plaque === c.PLAQUE; }).length };
  }).filter(function(l) { return l.journee.debut || l.prevues || l.livrees || l.echecs || l.tonnageT || l.controleDepart.fait || l.accidents; });

  const incidents = [];
  echecsJ.forEach(function(m) { incidents.push({ type: "echec", heure: heureDakar_(m.T_ECHEC), chauffeur: (chs.find(function(c) { return c.ID === m.CHAUFFEUR_ID; }) || {}).NOM || "", titre: "Livraison impossible — " + nomClient(m.EXP_ID), detail: m.ECHEC_MOTIF || "" }); });
  livreesJ.filter(function(m) { return m.RESERVES; }).forEach(function(m) { incidents.push({ type: "reserve", heure: heureDakar_(m.T_LIVRE), chauffeur: (chs.find(function(c) { return c.ID === m.CHAUFFEUR_ID; }) || {}).NOM || "", titre: "Réserve du client — " + nomClient(m.EXP_ID), detail: m.RESERVES }); });
  livreesJ.filter(function(m) { return String(m.ALERTES || "").indexOf("SANS_SIGNATURE") !== -1; }).forEach(function(m) { incidents.push({ type: "signature", heure: heureDakar_(m.T_LIVRE), chauffeur: (chs.find(function(c) { return c.ID === m.CHAUFFEUR_ID; }) || {}).NOM || "", titre: "Livré sans signature — " + nomClient(m.EXP_ID), detail: "" }); });
  accs.forEach(function(a) { incidents.push({ type: "accident", heure: heureDakar_(a.at), chauffeur: a.chauffeur, titre: "ACCIDENT — " + a.plaque + " (" + ACC_GRAVITES[a.gravite] + ")", detail: a.description + (a.adresse ? " — " + a.adresse : "") }); });
  ctrls.filter(function(x) { return x.ETAT !== "ok"; }).forEach(function(x) { incidents.push({ type: "vehicule", heure: heureDakar_(x.TS), chauffeur: x.CHAUFFEUR_NOM, titre: (x.ETAT === "dommage" ? "Dommage" : "Problème mécanique") + " — " + x.PLAQUE, detail: x.REMARQUE || "" }); });
  ctrls.filter(function(x) { return x.PROPRETE === "sale"; }).forEach(function(x) { incidents.push({ type: "proprete", heure: heureDakar_(x.TS), chauffeur: x.CHAUFFEUR_NOM, titre: "Camion sale — " + x.PLAQUE, detail: "Contrôle " + (x.TYPE === "depart" ? "de départ" : "de retour") }); });
  chgs.filter(function(x) { return x.tauxPct !== null && x.tauxPct > CONFIG.REMPLISSAGE_SURCHARGE_PCT; }).forEach(function(x) { incidents.push({ type: "surcharge", heure: heureDakar_(x.at), chauffeur: x.chauffeur, titre: "Surcharge — " + x.plaque, detail: x.tonnageT + " t pour " + x.capaciteT + " t (" + x.tauxPct + " %)" }); });
  const dejaVus = ["ACCIDENT", "VEHICULE", "RESERVE", "PROPRETE", "SURCHARGE"];
  const noms = {}; chs.forEach(function(c) { noms[c.ID] = c.NOM; });
  rows_(alerteSheet_(), { TS: 1, TYPE: 2, CHAUFFEUR_ID: 3, EXP_ID: 4, TITRE: 5, TEXTE: 6 }).filter(function(a) { return jourDe(a.TS) === date && dejaVus.indexOf(a.TYPE) === -1; })
    .forEach(function(a) { incidents.push({ type: String(a.TYPE).toLowerCase(), heure: heureDakar_(a.TS), chauffeur: noms[a.CHAUFFEUR_ID] || "", titre: a.TITRE, detail: a.TEXTE }); });
  incidents.sort(function(a, b) { return String(a.heure).localeCompare(String(b.heure)); });

  const sommeChg = chargementsResume_(chgs);
  const sousTraitants = chgs.filter(function(x) { return x.type === "sous_traitant"; });
  const km = Math.round(lignes.reduce(function(a, l) { return a + (l.kmGps || 0); }, 0));
  const hSup = Math.round(lignes.reduce(function(a, l) { return a + l.journee.heuresSup; }, 0) * 10) / 10;
  const tot = livreesJ.length + echecsJ.length;
  return { ok: true, date: date, activite: !!(lignes.length || prevues.length || chgs.length || accs.length),
    resume: { prevues: prevues.length, livrees: livreesJ.length, echecs: echecsJ.length, restantes: restantes.length, tauxReussitePct: tot ? Math.round(livreesJ.length / tot * 100) : null,
      ponctualitePct: livreesJ.length ? Math.round(aTemps / livreesJ.length * 100) : null, chauffeursActifs: lignes.filter(function(l) { return l.journee.debut; }).length, km: km, heuresSup: hSup,
      controlesManquants: lignes.filter(function(l) { return l.journee.debut && (!l.controleDepart.fait || (l.journee.fin && !l.controleRetour.fait)); }).length,
      tonnageT: sommeChg.total.tonnageT, tauxRemplissagePct: sommeChg.total.tauxPct, sousRemplis: sommeChg.total.sousRemplis, surcharges: sommeChg.total.surcharges, accidents: accs.length },
    chauffeurs: lignes, sousTraitants: sousTraitants, restantes: restantes.map(function(e) { return { expId: e.ID, client: nomClient(e.ID), chauffeur: noms[e.CHAUFFEUR_FLOTTE_ID] || "Non attribuée" }; }),
    incidents: incidents, ciblePct: CONFIG.REMPLISSAGE_CIBLE_PCT, journeeNormaleH: CONFIG.JOURNEE_NORMALE_H };
}

function rapportQuotidienHtml_(d) {
  const r = d.resume, th = 'style="padding:6px 8px;text-align:left;background:#f1f5f9;font-size:12px"', td = 'style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:13px"';
  const pct = function(v) { return v === null || v === undefined ? "—" : v + " %"; };
  const dj = d.date.split("-").reverse().join("/");
  const kpi = function(lbl, val, sub) { return '<td style="padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;text-align:center"><div style="font-size:22px;font-weight:bold;color:#1a3a5c">' + val + '</div><div style="font-size:11px;color:#64748b">' + lbl + (sub ? "<br>" + sub : "") + '</div></td>'; };
  const pr = { propre: "Propre", correcte: "Correcte", sale: "SALE" };
  const ctl = function(c) { return c.fait ? c.heure + " · " + c.km + " km" + (c.proprete ? " · " + pr[c.proprete] : "") + (c.etat && c.etat !== "ok" ? " · ⚠ " + c.etat : "") : "<span style='color:#b91c1c'>non fait</span>"; };
  let h = '<div style="font-family:Arial,sans-serif;max-width:760px;color:#1e293b"><h2 style="color:#1a3a5c;margin-bottom:2px">DMC Livraisons — Rapport quotidien</h2><p style="color:#64748b;margin-top:0">Activité de livraison du ' + dj + '</p>' +
    '<table cellspacing="6" style="width:100%;border-collapse:separate"><tr>' + kpi("Livrées", r.livrees + " / " + r.prevues, "prévues") + kpi("Échecs", r.echecs) + kpi("Réussite", pct(r.tauxReussitePct)) + kpi("Ponctualité", pct(r.ponctualitePct)) + '</tr><tr>' +
    kpi("Km parcourus", r.km) + kpi("Heures sup.", r.heuresSup + " h", "au-delà de " + d.journeeNormaleH + " h") + kpi("Tonnage chargé", r.tonnageT + " t") + kpi("Remplissage", pct(r.tauxRemplissagePct), "cible " + d.ciblePct + " %") + '</tr></table>';
  h += '<h3>Incidents (' + d.incidents.length + ')</h3>';
  h += d.incidents.length ? '<table style="border-collapse:collapse;width:100%"><tr><th ' + th + '>Heure</th><th ' + th + '>Chauffeur</th><th ' + th + '>Incident</th></tr>' +
    d.incidents.map(function(i) { return '<tr><td ' + td + '>' + esc_(i.heure) + '</td><td ' + td + '>' + esc_(i.chauffeur) + '</td><td ' + td + '><b>' + esc_(i.titre) + '</b>' + (i.detail ? '<br><span style="color:#64748b">' + esc_(i.detail) + '</span>' : '') + '</td></tr>'; }).join("") + '</table>'
    : '<p style="color:#15803d">Aucun incident signalé aujourd\'hui.</p>';
  h += '<h3>Chauffeurs et camions</h3><table style="border-collapse:collapse;width:100%"><tr><th ' + th + '>Chauffeur</th><th ' + th + '>Journée</th><th ' + th + '>Livraisons</th><th ' + th + '>Km</th><th ' + th + '>Départ</th><th ' + th + '>Retour</th><th ' + th + '>Charge</th></tr>' +
    d.chauffeurs.map(function(l) {
      const j = l.journee;
      return '<tr><td ' + td + '><b>' + esc_(l.nom) + '</b><br><span style="color:#64748b">' + esc_(l.plaque) + '</span></td><td ' + td + '>' + (j.debut ? heureDakar_(j.debut) + " → " + (j.fin ? heureDakar_(j.fin) + (j.finEstimee ? "*" : "") : "en cours") + (j.dureeH !== null ? "<br>" + j.dureeH + " h" + (j.heuresSup > 0 ? " <b style='color:#b45309'>(+" + j.heuresSup + " h sup.)</b>" : "") : "") : "<span style='color:#b91c1c'>non démarrée</span>") +
        '</td><td ' + td + '>' + l.livrees + "/" + (l.livrees + l.echecs) + (l.reserves ? "<br>" + l.reserves + " réserve(s)" : "") + '</td><td ' + td + '>' + (l.kmGps === null ? "—" : l.kmGps + " (GPS)") + (l.kmCompteur !== null ? "<br>" + l.kmCompteur + " (compteur)" : "") +
        '</td><td ' + td + '>' + ctl(l.controleDepart) + '</td><td ' + td + '>' + ctl(l.controleRetour) + '</td><td ' + td + '>' + (l.tonnageT ? l.tonnageT + " t" + (l.tauxPct !== null ? "<br>" + l.tauxPct + " %" : "") : "—") + '</td></tr>';
    }).join("") + '</table><p style="color:#94a3b8;font-size:11px">* fin de journée estimée (journée non terminée dans l\'application).</p>';
  if (d.sousTraitants.length) {
    h += '<h3>Camions sous-traitants</h3><table style="border-collapse:collapse;width:100%"><tr><th ' + th + '>Transporteur</th><th ' + th + '>Plaque</th><th ' + th + '>Chargé</th><th ' + th + '>Capacité</th><th ' + th + '>Remplissage</th></tr>' +
      d.sousTraitants.map(function(x) { return '<tr><td ' + td + '>' + esc_(x.transporteur) + '</td><td ' + td + '>' + esc_(x.plaque) + '</td><td ' + td + '>' + x.tonnageT + ' t</td><td ' + td + '>' + (x.capaciteT || "—") + ' t</td><td ' + td + '>' + pct(x.tauxPct) + '</td></tr>'; }).join("") + '</table>';
  }
  if (d.restantes.length) h += '<h3>Livraisons prévues non effectuées (' + d.restantes.length + ')</h3><ul>' + d.restantes.map(function(x) { return '<li>' + esc_(x.client) + ' — ' + esc_(x.chauffeur) + '</li>'; }).join("") + '</ul>';
  return h + '<p style="margin-top:18px"><a href="' + frontUrl_() + '#/flotte/rapport">Ouvrir le rapport dans DMC Livraisons</a></p></div>';
}

function rapportQuotidienEnvoyer_(d, dest) {
  const r = d.resume, dj = d.date.split("-").reverse().join("/");
  if (!dest.length) throw new Error("Aucun destinataire : renseignez-les dans la page « Rapport du jour »");
  GmailApp.sendEmail(dest.join(","), "[DMC Livraisons] Rapport quotidien du " + dj + " — " + r.livrees + " livrée(s), " + d.incidents.length + " incident(s)", "Rapport quotidien (voir la version HTML).", { htmlBody: rapportQuotidienHtml_(d), name: "DMC Livraisons" });
  try {
    sendChatMessage({ text: "📋 *Rapport quotidien " + dj + "* : " + r.livrees + "/" + r.prevues + " livrées, " + r.echecs + " échec(s), " + r.km + " km, " + r.heuresSup + " h sup., " + r.tonnageT + " t chargées" +
      (r.tauxRemplissagePct !== null ? " (remplissage " + r.tauxRemplissagePct + " %)" : "") + ", " + d.incidents.length + " incident(s)" + (r.accidents ? " dont " + r.accidents + " ACCIDENT(S) 🚨" : "") + ". Détail envoyé par email.\n" + frontUrl_() + "#/flotte/rapport" });
  } catch (e) { console.error("rapport chat : " + e.message); }
  return { ok: true, destinataires: dest.length };
}

/** Déclencheur quotidien (19 h) : n'envoie rien les jours sans aucune activité (dimanche, jours fériés). */
function rapportQuotidien() { pourChaqueFiliale_(rapportQuotidien_, "rapportQuotidien"); }
function rapportQuotidien_() {
  const d = rapportQuotidienDonnees_(dakarJour_());
  if (!d.activite) return { ok: true, ignore: true };
  return rapportQuotidienEnvoyer_(d, destinatairesRapport_());
}
function getRapportQuotidien(params) {
  flotteAutorise_(params.acteurEmail);
  return rapportQuotidienDonnees_(params.date ? toIsoDate_(params.date) : dakarJour_());
}
function envoyerRapportQuotidien(params) {
  const u = flotteAutorise_(params.acteurEmail);
  const d = rapportQuotidienDonnees_(params.date ? toIsoDate_(params.date) : dakarJour_());
  return rapportQuotidienEnvoyer_(d, params.moiSeulement ? [String(u.EMAIL).toLowerCase()] : destinatairesRapport_());
}

// ═══════════════════════════════════════════════════════════════════════════════
// MODULE FLOTTE IV — documents et échéances, check-list de départ, carburant anormal, export mensuel
// ═══════════════════════════════════════════════════════════════════════════════

CONFIG.DOC_ALERTE_JOURS      = [30, 15, 7, 3, 1, 0];   // alertes d'échéance de document (jours restants)
CONFIG.CONSO_ECART_PCT       = 30;     // consommation de ce plein supérieure de x % à la référence du camion = anomalie
CONFIG.CONSO_MIN_RELEVES     = 3;      // nombre minimum de pleins précédents pour calculer une référence
CONFIG.PRIX_ECART_PCT        = 25;     // prix du litre éloigné de x % de la médiane = anomalie
CONFIG.CHECKLIST_OBLIGATOIRE = true;   // check-list de sécurité obligatoire au contrôle de départ

const CHECKLIST_ITEMS = { pneus: "Pneus (état, pression)", feux: "Feux et clignotants", freins: "Freins", niveaux: "Niveaux (huile, eau, liquide de frein)",
  retros: "Rétroviseurs et pare-brise", securite: "Équipements de sécurité (extincteur, triangle, gilet)" };

const COL_DOC = { ID:1, CIBLE:2, REF:3, NOM:4, TYPE:5, NUMERO:6, ECHEANCE:7, FICHIER:8, NOTE:9, PAR:10, MAJ:11 };
const DOC_HEADERS = ["ID","Cible","Ref","Nom","Type","Numero","Echeance","Fichier","Note","Par","Maj"];
const DOC_TYPES = {
  vehicule: { assurance: "Assurance", visite_technique: "Visite technique", carte_grise: "Carte grise", vignette: "Vignette / taxe", extincteur: "Extincteur", autre: "Autre document" },
  chauffeur: { permis: "Permis de conduire", visite_medicale: "Visite médicale", autre: "Autre document" },
};
const DOC_REQUIS = { vehicule: ["assurance", "visite_technique", "carte_grise"], chauffeur: ["permis"] };
function docSheet_() { return chauffeurFeuille_("DOCUMENTS_FLOTTE", DOC_HEADERS, [7]); }

function joursEntre_(isoA, isoB) { return Math.round((Date.parse(isoB + "T00:00:00Z") - Date.parse(isoA + "T00:00:00Z")) / 86400000); }
function docVue_(r, nomsChauffeurs) {
  const ech = toIsoDate_(r.ECHEANCE), j = ech ? joursEntre_(dakarJour_(), ech) : null;
  const nom = r.CIBLE === "chauffeur" ? (nomsChauffeurs[r.REF] || r.NOM || "") : r.REF;
  return { id: r.ID, cible: r.CIBLE, ref: r.REF, nom: nom, libelleCible: r.CIBLE === "vehicule" ? (r.NOM || "") : "", type: r.TYPE, typeLabel: (DOC_TYPES[r.CIBLE] || {})[r.TYPE] || r.TYPE,
    numero: r.NUMERO || "", echeance: ech || null, jours: j, statut: j === null ? "inconnu" : j < 0 ? "expire" : j <= 30 ? "bientot" : "ok", fichier: r.FICHIER || "", note: r.NOTE || "", par: r.PAR || "", maj: iso_(r.MAJ) };
}
function plaquesFlotte_() {
  const p = []; chauffeursCodes_().filter(actifChauffeur_).forEach(function(c) { const x = String(c.PLAQUE || "").toUpperCase(); if (x && p.indexOf(x) === -1) p.push(x); });
  rows_(vehSheet_(), COL_VEH).forEach(function(v) { const x = String(v.PLAQUE).toUpperCase(); if (x && p.indexOf(x) === -1) p.push(x); });
  return p;
}

function getDocumentsFlotte(params) {
  flotteAutorise_(params.acteurEmail);
  const chs = chauffeursCodes_().filter(actifChauffeur_), noms = {}; chs.forEach(function(c) { noms[c.ID] = c.NOM; });
  const docs = rows_(docSheet_(), COL_DOC).map(function(r) { return docVue_(r, noms); });
  docs.sort(function(a, b) { return (a.jours === null ? 9999 : a.jours) - (b.jours === null ? 9999 : b.jours); });
  const manquants = [];
  plaquesFlotte_().forEach(function(p) {
    DOC_REQUIS.vehicule.forEach(function(t) { if (!docs.some(function(d) { return d.cible === "vehicule" && d.ref === p && d.type === t; })) manquants.push({ cible: "vehicule", ref: p, nom: p, type: t, typeLabel: DOC_TYPES.vehicule[t] }); });
  });
  chs.forEach(function(c) {
    DOC_REQUIS.chauffeur.forEach(function(t) { if (!docs.some(function(d) { return d.cible === "chauffeur" && d.ref === c.ID && d.type === t; })) manquants.push({ cible: "chauffeur", ref: c.ID, nom: c.NOM, type: t, typeLabel: DOC_TYPES.chauffeur[t] }); });
  });
  return { ok: true, documents: docs, manquants: manquants,
    resume: { total: docs.length, expires: docs.filter(function(d) { return d.statut === "expire"; }).length, bientot: docs.filter(function(d) { return d.statut === "bientot"; }).length, manquants: manquants.length },
    cibles: { vehicules: plaquesFlotte_().map(function(p) { return { ref: p, libelle: p }; }), chauffeurs: chs.map(function(c) { return { ref: c.ID, libelle: c.NOM }; }) },
    types: DOC_TYPES, requis: DOC_REQUIS };
}

function majDocumentFlotte(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé au responsable des chauffeurs");
  const cible = String(params.cible || ""), type = String(params.type || "");
  if (!DOC_TYPES[cible]) throw new Error("Indiquez s'il s'agit d'un véhicule ou d'un chauffeur");
  if (!DOC_TYPES[cible][type]) throw new Error("Type de document inconnu");
  let ref = String(params.ref || "").trim();
  if (!ref) throw new Error(cible === "vehicule" ? "Choisissez le véhicule" : "Choisissez le chauffeur");
  if (cible === "vehicule") ref = ref.toUpperCase();
  const ech = String(params.echeance || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ech) || isNaN(Date.parse(ech))) throw new Error("Indiquez la date d'échéance du document");
  const sh = docSheet_(), existants = rows_(sh, COL_DOC);
  const ex = params.id ? existants.find(function(d) { return d.ID === params.id; }) : null;
  if (params.id && !ex) throw new Error("Document introuvable");
  const id = ex ? ex.ID : genId();
  let fichier = ex ? ex.FICHIER : "";
  if (params.photo) fichier = photoFlotteSave_("DOCUMENTS", cible === "vehicule" ? ref : "CHAUFFEURS", "DOC:" + id, "document", params.photo, "doc_" + type + "_" + ref, u);
  const ligne = [id, cible, ref, cible === "vehicule" ? String((rows_(vehSheet_(), COL_VEH).find(function(v) { return String(v.PLAQUE).toUpperCase() === ref; }) || {}).LIBELLE || "") : "",
    type, String(params.numero || "").trim().substring(0, 60), ech, fichier, String(params.note || "").trim().substring(0, 200), u.NOM || u.EMAIL, now()];
  if (ex) { sh.getRange(ex._row, 1, 1, ligne.length).setValues([ligne]); sh.getRange(ex._row, COL_DOC.ECHEANCE).setNumberFormat("@").setValue(ech); }
  else { sh.appendRow(ligne); sh.getRange(sh.getLastRow(), COL_DOC.ECHEANCE).setNumberFormat("@").setValue(ech); }
  return { ok: true, id: id };
}

function supprimerDocumentFlotte(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé au responsable des chauffeurs");
  const sh = docSheet_(), ex = rows_(sh, COL_DOC).find(function(d) { return d.ID === params.id; });
  if (!ex) throw new Error("Document introuvable");
  sh.deleteRow(ex._row);
  return { ok: true };
}

/** Déclencheur quotidien : alerte (Chat + email) quand un document approche de son échéance ou est expiré (rappel chaque lundi). */
function verifierEcheances() { pourChaqueFiliale_(verifierEcheances_, "verifierEcheances"); }
function verifierEcheances_() {
  const auj = dakarJour_(), lundi = new Date(Date.now()).getUTCDay() === 1;
  try {
    rows_(atelierSheet_(), COL_ATL).map(atelierVue_).filter(function(x) { return x.statut === "en_cours" && x.enRetard; }).forEach(function(x) {
      alerteFlotte_("atl_retard_" + x.id + "_" + auj, "ATELIER", "Atelier : sortie en retard — " + x.plaque, x.plaque + " devait sortir de l'atelier le " + x.sortiePrevue.split("-").reverse().join("/") + " (" + x.typeLabel + (x.atelier ? ", " + x.atelier : "") + "). Mettez à jour la date ou clôturez l'intervention.", { page: "#/flotte/atelier", ttl: 21600 });
    });
  } catch (e) { console.error("atelier : " + e.message); }
  const noms = {}; chauffeursCodes_().forEach(function(c) { noms[c.ID] = c.NOM; });
  rows_(docSheet_(), COL_DOC).map(function(r) { return docVue_(r, noms); }).forEach(function(d) {
    if (d.jours === null) return;
    const doitAlerter = CONFIG.DOC_ALERTE_JOURS.indexOf(d.jours) !== -1 || (d.jours < 0 && lundi);
    if (!doitAlerter) return;
    const qui = d.cible === "vehicule" ? "Véhicule " + d.nom : "Chauffeur " + d.nom;
    const titre = d.jours < 0 ? d.typeLabel + " EXPIRÉ(E) — " + d.nom : d.typeLabel + " : échéance " + (d.jours === 0 ? "aujourd'hui" : "dans " + d.jours + " jour(s)") + " — " + d.nom;
    alerteFlotte_("doc_" + d.id + "_" + auj, "DOCUMENT", titre, qui + " — " + d.typeLabel + (d.numero ? " n° " + d.numero : "") + " : échéance le " + d.echeance.split("-").reverse().join("/") +
      (d.jours < 0 ? " (expiré depuis " + Math.abs(d.jours) + " jour(s))" : "") + ". Renouvelez-le puis mettez la date à jour dans la plateforme.", { page: "#/flotte/documents", ttl: 21600 });
  });
}

// ── Check-list de sécurité (contrôle de départ) ────────────────────────────────

/** Valide la check-list d'un contrôle de départ ; renvoie { texte, ko } (texte stocké : « pneus=1,feux=0,… »). */
function checklistValider_(cl, type, nouveau, remarque) {
  const cles = Object.keys(CHECKLIST_ITEMS);
  if (!nouveau || type !== "depart" || cl === undefined || cl === null) {
    if (nouveau && type === "depart" && CONFIG.CHECKLIST_OBLIGATOIRE) throw new Error("Remplissez la check-list de sécurité avant le départ");
    return { texte: "", ko: [] };
  }
  if (typeof cl !== "object") throw new Error("Check-list invalide");
  const ko = [], parts = [];
  cles.forEach(function(k) {
    if (cl[k] !== true && cl[k] !== false) throw new Error("Répondez à tous les points de la check-list (« " + CHECKLIST_ITEMS[k] + " »)");
    parts.push(k + "=" + (cl[k] ? 1 : 0)); if (!cl[k]) ko.push(k);
  });
  if (ko.length && String(remarque || "").trim().length < 5) throw new Error("Précisez dans la remarque ce qui ne va pas : " + ko.map(function(k) { return CHECKLIST_ITEMS[k]; }).join(", "));
  return { texte: parts.join(","), ko: ko };
}
function checklistVue_(txt) {
  if (!txt) return null;
  const o = {}; String(txt).split(",").forEach(function(p) { const a = p.split("="); if (a[0]) o[a[0]] = a[1] === "1"; });
  return o;
}

// ── Carburant : consommation et prix anormaux ──────────────────────────────────

function mediane_(a) { if (!a.length) return null; const s = a.slice().sort(function(x, y) { return x - y; }), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

/** Analyse tous les pleins (méthode « plein à plein ») ; chaque plein reçoit sa consommation, sa référence et ses anomalies éventuelles. */
function carburantAnalyse_() {
  const pleins = rows_(pleinSheet_(), COL_PLEIN).map(function(p) { return { id: p.ID, ts: new Date(p.TS).getTime(), at: iso_(p.TS), date: toIsoDate_(p.TS), plaque: String(p.PLAQUE).toUpperCase(), chauffeur: p.CHAUFFEUR_NOM,
    litres: Number(p.LITRES), montant: Number(p.MONTANT), km: Number(p.KM), remarque: p.REMARQUE || "" }; });
  const prixTous = pleins.filter(function(p) { return p.litres > 0 && p.montant > 0; }).map(function(p) { return p.montant / p.litres; }), prixRef = mediane_(prixTous);
  const parPlaque = {}; pleins.forEach(function(p) { (parPlaque[p.plaque] = parPlaque[p.plaque] || []).push(p); });
  Object.keys(parPlaque).forEach(function(pl) {
    const l = parPlaque[pl].sort(function(a, b) { return a.ts - b.ts; });
    l.forEach(function(p, i) {
      p.flags = []; p.kmDepuis = null; p.conso = null; p.refConso = null; p.ecartPct = null;
      p.prixL = p.litres > 0 && p.montant > 0 ? Math.round(p.montant / p.litres) : null;
      if (i > 0) {
        p.kmDepuis = p.km - l[i - 1].km;
        if (p.kmDepuis >= 5) p.conso = Math.round(p.litres / p.kmDepuis * 1000) / 10;
        if (p.kmDepuis < 5 && p.litres >= 10) p.flags.push("km_stagnant");
        if (p.ts - l[i - 1].ts < 6 * 3600000) p.flags.push("double_plein");
      }
    });
    l.forEach(function(p, i) {
      if (p.conso === null) return;
      const autres = l.filter(function(q, j) { return j !== i && q.conso !== null; }).map(function(q) { return q.conso; });
      if (autres.length >= CONFIG.CONSO_MIN_RELEVES) {
        p.refConso = Math.round(mediane_(autres) * 10) / 10; p.ecartPct = Math.round((p.conso / p.refConso - 1) * 100);
        if (p.ecartPct > CONFIG.CONSO_ECART_PCT) p.flags.push("conso_elevee");
      }
    });
  });
  pleins.forEach(function(p) {
    if (!p.flags) p.flags = [];
    if (prixRef && p.prixL && Math.abs(p.prixL / prixRef - 1) * 100 > CONFIG.PRIX_ECART_PCT) p.flags.push("prix_anormal");
  });
  return { pleins: pleins, prixRef: prixRef ? Math.round(prixRef) : null };
}
const FLAGS_CARBURANT = { conso_elevee: "Consommation élevée", km_stagnant: "Litres achetés sans km parcourus", double_plein: "Deux pleins à moins de 6 h", prix_anormal: "Prix du litre inhabituel" };

function getAnomaliesCarburant(params) {
  flotteAutorise_(params.acteurEmail);
  const fin = params.dateFin || dakarJour_(), debut = params.dateDebut || dakarJour_(Date.now() - 29 * 86400000);
  const a = carburantAnalyse_();
  const periode = a.pleins.filter(function(p) { return p.date >= debut && p.date <= fin; }).sort(function(x, y) { return y.ts - x.ts; });
  const parPlaque = {};
  periode.forEach(function(p) {
    const o = parPlaque[p.plaque] = parPlaque[p.plaque] || { plaque: p.plaque, pleins: 0, litres: 0, montant: 0, anomalies: 0, consos: [] };
    o.pleins++; o.litres += p.litres; o.montant += p.montant; if (p.flags.length) o.anomalies++; if (p.conso !== null) o.consos.push(p.conso);
  });
  const camions = Object.keys(parPlaque).map(function(k) { const o = parPlaque[k]; return { plaque: o.plaque, pleins: o.pleins, litres: Math.round(o.litres * 10) / 10, montant: Math.round(o.montant), anomalies: o.anomalies,
    consoMoy: o.consos.length ? Math.round(o.consos.reduce(function(s, x) { return s + x; }, 0) / o.consos.length * 10) / 10 : null }; }).sort(function(x, y) { return y.anomalies - x.anomalies; });
  return { ok: true, dateDebut: debut, dateFin: fin, prixRefL: a.prixRef, seuilPct: CONFIG.CONSO_ECART_PCT, libelles: FLAGS_CARBURANT, camions: camions,
    pleins: periode.slice(0, 300), anomalies: periode.filter(function(p) { return p.flags.length; }).length };
}

/** Appelé juste après l'enregistrement d'un plein : alerte si ce plein est suspect. */
function carburantVerifierPlein_(plaque, id, chauffeurId) {
  const a = carburantAnalyse_(), p = a.pleins.find(function(x) { return x.id === id; });
  if (!p || !p.flags.length) return;
  const txt = p.flags.map(function(f) { return FLAGS_CARBURANT[f]; }).join(", ");
  alerteFlotte_("carb_" + id, "CARBURANT", "Carburant à vérifier — " + plaque, p.chauffeur + " : plein de " + p.litres + " L (" + p.montant + " FCFA) à " + p.km + " km. " + txt +
    (p.conso !== null && p.refConso !== null ? " — " + p.conso + " L/100 km contre " + p.refConso + " habituellement (+" + p.ecartPct + " %)." : "."), { chauffeurId: chauffeurId, page: "#/flotte/carburant", ttl: 21600 });
}

// ── Export mensuel (données pour le fichier Excel construit par l'application) ─

function getExportMensuel(params) {
  flotteAutorise_(params.acteurEmail);
  const mois = /^\d{4}-\d{2}$/.test(String(params.mois || "")) ? String(params.mois) : dakarJour_().substring(0, 7);
  const debut = mois + "-01", dernier = new Date(Date.UTC(+mois.substring(0, 4), +mois.substring(5, 7), 0)).getUTCDate(), fin = mois + "-" + (dernier < 10 ? "0" : "") + dernier;
  const dansM = function(d) { const x = toIsoDate_(d); return x >= debut && x <= fin; };
  const jourDe = function(v) { return v ? toIsoDate_(new Date(v)) : ""; };
  const chs = chauffeursCodes_().filter(actifChauffeur_);
  const jours = rows_(journeeSheet_(), COL_JOURNEE).filter(function(j) { return dansM(j.DATE); });
  const ctrls = rows_(ctrlSheet_(), COL_CTRL).filter(function(x) { return dansM(x.DATE); });
  const chgs = rows_(chargementSheet_(), COL_CHG).filter(function(x) { return dansM(x.DATE); }).map(chargementVue_);
  const accs = rows_(accidentSheet_(), COL_ACC).map(accidentVue_).filter(function(a) { return a.date >= debut && a.date <= fin; });
  const miss = rows_(misSheet_(), COL_MIS).filter(function(m) { const d = jourDe(m.T_LIVRE || m.T_ECHEC); return d >= debut && d <= fin; });
  const carb = carburantAnalyse_().pleins.filter(function(p) { return p.date >= debut && p.date <= fin; });
  const expsMois = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) { return e.MODE_LIVRAISON === "interne" && !e.ARCHIVED_AT && dansM(e.DATE_LIVRAISON_PREVUE); });
  const arr1 = function(x) { return Math.round(x * 10) / 10; };
  const lignes = chs.map(function(c) {
    const mesJ = jours.filter(function(j) { return j.CHAUFFEUR_ID === c.ID; });
    let heures = 0, hSup = 0, km = 0, nbJ = 0;
    mesJ.forEach(function(j) {
      const ret = ctrls.filter(function(x) { return x.CHAUFFEUR_ID === c.ID && toIsoDate_(x.DATE) === toIsoDate_(j.DATE) && x.TYPE === "retour"; }).pop() || null;
      const h = journeeHeures_(j, ret, toIsoDate_(j.DATE));
      if (h.dureeH !== null) { heures += h.dureeH; hSup += h.heuresSup; nbJ++; }
      km += Number(j.KM_REEL) || 0;
    });
    const mm = miss.filter(function(m) { return m.CHAUFFEUR_ID === c.ID; }), liv = mm.filter(function(m) { return m.STATUT === "livre"; }), ech = mm.filter(function(m) { return m.STATUT === "echec"; });
    const pl = String(c.PLAQUE || "").toUpperCase();
    const mesChg = chgs.filter(function(x) { return x.type === "interne" && x.plaque === pl; }), cap = mesChg.filter(function(x) { return x.capaciteT > 0; });
    const capTot = cap.reduce(function(a, x) { return a + x.capaciteT; }, 0), tonCap = cap.reduce(function(a, x) { return a + x.tonnageT; }, 0);
    const pp = carb.filter(function(p) { return p.plaque === pl; }), cc = ctrls.filter(function(x) { return x.CHAUFFEUR_ID === c.ID; });
    return { nom: c.NOM, plaque: pl, joursTravailles: nbJ, heures: arr1(heures), heuresSup: arr1(hSup), kmGps: Math.round(km),
      prevues: expsMois.filter(function(e) { return e.CHAUFFEUR_FLOTTE_ID === c.ID; }).length, livrees: liv.length, echecs: ech.length, reserves: liv.filter(function(m) { return m.RESERVES; }).length,
      sansBl: liv.filter(function(m) { return String(m.ALERTES || "").indexOf("SANS_BL") !== -1; }).length, tonnageT: Math.round(mesChg.reduce(function(a, x) { return a + x.tonnageT; }, 0) * 10) / 10,
      tauxRemplissagePct: capTot > 0 ? Math.round(tonCap / capTot * 1000) / 10 : null, litres: arr1(pp.reduce(function(a, p) { return a + p.litres; }, 0)), carburantFcfa: Math.round(pp.reduce(function(a, p) { return a + p.montant; }, 0)),
      anomaliesCarburant: pp.filter(function(p) { return p.flags.length; }).length, controlesDepart: cc.filter(function(x) { return x.TYPE === "depart"; }).length, controlesRetour: cc.filter(function(x) { return x.TYPE === "retour"; }).length,
      camionSale: cc.filter(function(x) { return x.PROPRETE === "sale"; }).length, checklistKo: cc.filter(function(x) { return x.CHECKLIST && String(x.CHECKLIST).indexOf("=0") !== -1; }).length,
      accidents: accs.filter(function(a) { return a.plaque === pl; }).length };
  });
  const veh = vehiculesRapport_({ dateDebut: debut, dateFin: fin }).vehicules.map(function(v) { return { plaque: v.plaque, libelle: v.libelle, capaciteT: v.capaciteT, chauffeurs: v.chauffeurs.join(", "), kmGps: v.kmGps, kmCompteur: v.kmCompteur, litres: v.litres,
    montant: v.montant, consoL100: v.consoL100, coutKm: v.coutKm, entretien: v.entretien.statut, controles: v.controles.departs + v.controles.retours, anomalies: v.controles.anomalies }; });
  const st = {}; chgs.filter(function(x) { return x.type === "sous_traitant"; }).forEach(function(x) {
    const o = st[x.transporteur] = st[x.transporteur] || { transporteur: x.transporteur, voyages: 0, tonnageT: 0, capTot: 0, tonCap: 0, plaques: [] };
    o.voyages++; o.tonnageT += x.tonnageT; if (x.capaciteT > 0) { o.capTot += x.capaciteT; o.tonCap += x.tonnageT; } if (o.plaques.indexOf(x.plaque) === -1) o.plaques.push(x.plaque);
  });
  const sousTraitants = Object.keys(st).map(function(k) { const o = st[k]; return { transporteur: o.transporteur, voyages: o.voyages, tonnageT: Math.round(o.tonnageT * 10) / 10, tauxRemplissagePct: o.capTot > 0 ? Math.round(o.tonCap / o.capTot * 1000) / 10 : null, camions: o.plaques.join(", ") }; });
  const tot = function(k) { return lignes.reduce(function(a, l) { return a + (l[k] || 0); }, 0); };
  const rc = chargementsResume_(chgs);
  return { ok: true, mois: mois, debut: debut, fin: fin, genereLe: now(),
    synthese: { livrees: tot("livrees"), echecs: tot("echecs"), reserves: tot("reserves"), km: tot("kmGps"), heuresSup: arr1(tot("heuresSup")), litres: arr1(tot("litres")), carburantFcfa: tot("carburantFcfa"),
      tonnageT: rc.total.tonnageT, tauxRemplissagePct: rc.total.tauxPct, accidents: accs.length, anomaliesCarburant: carb.filter(function(p) { return p.flags.length; }).length },
    chauffeurs: lignes, vehicules: veh, chargements: chgs, sousTraitants: sousTraitants, accidents: accs,
    anomaliesCarburant: carb.filter(function(p) { return p.flags.length; }).map(function(p) { return { date: p.date, plaque: p.plaque, chauffeur: p.chauffeur, litres: p.litres, montant: p.montant, km: p.km, conso: p.conso, refConso: p.refConso,
      anomalies: p.flags.map(function(f) { return FLAGS_CARBURANT[f]; }).join(" ; ") }; }) };
}

// ═══════════════════════════════════════════════════════════════════════════════
// MODULE CLIENT — messages automatiques (SMS / WhatsApp), rendez-vous de livraison, réclamations
// ═══════════════════════════════════════════════════════════════════════════════

CONFIG.RDV_URL_BASE          = CONFIG.FRONTEND_URL + "#/rdv/";
CONFIG.RDV_VALIDITE_H        = 168;    // validité du lien de rendez-vous (7 jours)
CONFIG.RDV_JOURS             = 7;      // nombre de jours proposés (dimanches exclus), à partir de demain
CONFIG.RDV_CAPACITE_CRENEAU  = 8;      // livraisons maximum par créneau (matin / après-midi)
CONFIG.RECLAMATION_MAX       = 3;      // réclamations maximum par lien client

const RDV_CRENEAUX = { matin: "Matin (8 h – 12 h)", apres_midi: "Après-midi (14 h – 17 h)" };
const RECLAMATION_TYPES = { manquant: "Marchandise manquante", abime: "Marchandise abîmée", retard: "Retard ou problème de rendez-vous", chauffeur: "Comportement du chauffeur", autre: "Autre problème" };
const NOTIF_MODELES = {
  en_route: "Bonjour {client}, votre livraison DMC (commande {commande}) est en route avec {chauffeur}. Suivez-la en direct : {lien}",
  livre: "Bonjour {client}, votre commande DMC {commande} a été livrée. Merci de votre confiance ! Donnez-nous votre avis ou signalez un problème : {lien}",
  rdv: "Bonjour {client}, DMC vous propose de choisir votre créneau de livraison (commande {commande}) : {lien}",
  rdv_confirme: "Bonjour {client}, votre livraison DMC (commande {commande}) est confirmée le {date}, {creneau}. Nous vous préviendrons quand le chauffeur partira.",
};
const NOTIF_LIBELLES = { en_route: "Livraison en route", livre: "Livraison effectuée", rdv: "Proposition de rendez-vous", rdv_confirme: "Rendez-vous confirmé", test: "Message de test" };

const COL_NOTIF = { ID:1, TS:2, EXP_ID:3, CLIENT:4, TEL:5, CANAL:6, TYPE:7, MESSAGE:8, STATUT:9, ERREUR:10, PAR:11 };
const NOTIF_HEADERS = ["ID","Ts","ExpId","Client","Tel","Canal","Type","Message","Statut","Erreur","Par"];
const COL_RDV = { ID:1, EXP_ID:2, DATE:3, CRENEAU:4, TS:5, SOURCE:6, TOKEN:7, STATUT:8, CLIENT:9, NOTE:10 };
const RDV_HEADERS = ["ID","ExpId","Date","Creneau","Ts","Source","Token","Statut","Client","Note"];
const COL_REC = { ID:1, TS:2, EXP_ID:3, CLIENT:4, TYPE:5, DESCRIPTION:6, TEL:7, FICHIER:8, STATUT:9, NC_ID:10, SUITE:11, CHAUFFEUR:12, TOKEN:13 };
const REC_HEADERS = ["ID","Ts","ExpId","Client","Type","Description","Tel","Fichier","Statut","NcId","Suite","Chauffeur","Token"];
function notifSheet_() { return chauffeurFeuille_("NOTIFICATIONS_CLIENT", NOTIF_HEADERS, [5]); }
function rdvSheet_()   { return chauffeurFeuille_("RDV_LIVRAISON", RDV_HEADERS, [3]); }
function recSheet_()   { return chauffeurFeuille_("RECLAMATIONS", REC_HEADERS, [7]); }

// ── Paramètres de l'envoi des messages ─────────────────────────────────────────

function notifProps_() { return propsF_(); }
function notifConfig_() {
  const p = notifProps_();
  let modeles = {}; try { modeles = JSON.parse(p.getProperty("NOTIF_MODELES") || "{}"); } catch (e) {}
  return { canal: String(p.getProperty("NOTIF_CANAL") || "aucun"), auto: p.getProperty("NOTIF_AUTO") === "1", sid: p.getProperty("NOTIF_TWILIO_SID") || "", token: p.getProperty("NOTIF_TWILIO_TOKEN") || "",
    expediteur: p.getProperty("NOTIF_EXPEDITEUR") || "", webhook: p.getProperty("NOTIF_WEBHOOK_URL") || "", modeles: modeles };
}
function notifModele_(type, cfg) { return (cfg.modeles && String(cfg.modeles[type] || "").trim()) || NOTIF_MODELES[type] || ""; }
function notifPret_(cfg) {
  if (cfg.canal === "twilio_sms" || cfg.canal === "twilio_whatsapp") return !!(cfg.sid && cfg.token && cfg.expediteur);
  if (cfg.canal === "webhook") return !!cfg.webhook;
  return false;
}

function getParamsNotifications(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const c = notifConfig_();
  const modeles = {}; Object.keys(NOTIF_MODELES).forEach(function(k) { modeles[k] = notifModele_(k, c); });
  return { ok: true, canal: c.canal, auto: c.auto, pret: notifPret_(c), twilioConfigure: !!(c.sid && c.token), expediteur: c.expediteur, webhookConfigure: !!c.webhook,
    modeles: modeles, modelesDefaut: NOTIF_MODELES, libelles: NOTIF_LIBELLES, variables: ["{client}", "{commande}", "{chauffeur}", "{lien}", "{date}", "{creneau}"], peutModifier: u.ROLE === "admin" };
}
function setParamsNotifications(params) {
  const u = ncUser_(params.acteurEmail);
  if (u.ROLE !== "admin") throw new Error("Réservé à l'administrateur (les identifiants du service d'envoi sont confidentiels)");
  const p = notifProps_();
  if (params.canal !== undefined) {
    if (["aucun", "twilio_sms", "twilio_whatsapp", "webhook"].indexOf(params.canal) === -1) throw new Error("Canal inconnu");
    p.setProperty("NOTIF_CANAL", params.canal);
  }
  if (params.auto !== undefined) p.setProperty("NOTIF_AUTO", params.auto === true || params.auto === "true" ? "1" : "0");
  if (params.twilioSid) p.setProperty("NOTIF_TWILIO_SID", String(params.twilioSid).trim());
  if (params.twilioToken) p.setProperty("NOTIF_TWILIO_TOKEN", String(params.twilioToken).trim());
  if (params.expediteur !== undefined) p.setProperty("NOTIF_EXPEDITEUR", String(params.expediteur).trim());
  if (params.webhookUrl) {
    if (!/^https:\/\/[^\s]+$/.test(String(params.webhookUrl).trim())) throw new Error("L'adresse du webhook doit commencer par https://");
    p.setProperty("NOTIF_WEBHOOK_URL", String(params.webhookUrl).trim());
  }
  if (params.modeles && typeof params.modeles === "object") {
    const m = {}; Object.keys(NOTIF_MODELES).forEach(function(k) { const t = String(params.modeles[k] || "").trim(); if (t && t !== NOTIF_MODELES[k]) m[k] = t.substring(0, 480); });
    p.setProperty("NOTIF_MODELES", JSON.stringify(m));
  }
  return getParamsNotifications(params);
}

// ── Envoi ──────────────────────────────────────────────────────────────────────

/** « 77 555 02 27 » → « +221775550227 » ; renvoie "" si le numéro est inutilisable. */
function telE164_(t) {
  let s = String(t || "").split(/[\/,;]| ou /)[0].replace(/[^\d+]/g, "");
  if (!s) return "";
  if (s.charAt(0) === "+") return s.length >= 11 && s.length <= 16 ? s : "";
  if (s.indexOf("00") === 0) s = s.substring(2);
  else if (s.indexOf("221") === 0 && s.length === 12) s = s;
  else if (s.length === 9) s = "221" + s;
  return s.length >= 10 && s.length <= 15 ? "+" + s : "";
}
function notifRemplir_(modele, v) { return String(modele).replace(/\{(\w+)\}/g, function(m, k) { return v[k] !== undefined ? v[k] : m; }); }

function notifEnvoyer_(cfg, tel, message, meta) {
  try {
    let r;
    if (cfg.canal === "twilio_sms" || cfg.canal === "twilio_whatsapp") {
      const wa = cfg.canal === "twilio_whatsapp", from = String(cfg.expediteur).replace(/^whatsapp:/, "");
      r = UrlFetchApp.fetch("https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(cfg.sid) + "/Messages.json", {
        method: "post", muteHttpExceptions: true, headers: { Authorization: "Basic " + Utilities.base64Encode(cfg.sid + ":" + cfg.token) },
        payload: { To: (wa ? "whatsapp:" : "") + tel, From: (wa ? "whatsapp:" : "") + from, Body: message } });
    } else if (cfg.canal === "webhook") {
      r = UrlFetchApp.fetch(cfg.webhook, { method: "post", contentType: "application/json", muteHttpExceptions: true,
        payload: JSON.stringify({ to: tel, message: message, type: meta.type, expId: meta.expId || "", client: meta.client || "" }) });
    } else return { ok: false, erreur: "Aucun canal d'envoi configuré" };
    const code = r.getResponseCode();
    return code >= 200 && code < 300 ? { ok: true } : { ok: false, erreur: "Réponse " + code + " : " + String(r.getContentText()).substring(0, 160) };
  } catch (e) { return { ok: false, erreur: String(e.message).substring(0, 200) }; }
}

/** Prépare (et envoie si le canal est configuré) un message au client d'une livraison. */
function notifClient_(type, expId, opts) {
  opts = opts || {};
  const cfg = notifConfig_();
  const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === expId; });
  if (!e) throw new Error("Livraison introuvable");
  const cm = getCmdsCache()[e.CMD_ID] || {};
  const client = clientInterneParNom_(cm.NOM_CLIENT, rows_(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE));
  // Numéro : celui demandé, sinon le contact de CETTE livraison (donné par le commercial), sinon la fiche client
  const tel = telE164_(opts.telephone || e.CONTACT_TEL || (client ? client.TELEPHONE : ""));
  if (opts.auto && (!cfg.auto || !notifPret_(cfg))) return { statut: "ignore" };
  if (opts.auto) {
    const recent = Date.now() - 12 * 3600000;
    if (rows_(notifSheet_(), COL_NOTIF).some(function(n) { return n.EXP_ID === expId && n.TYPE === type && n.STATUT === "envoye" && new Date(n.TS).getTime() > recent; })) return { statut: "ignore" };
  }
  let lien = "", chauffeur = opts.chauffeurNom || "";
  if (type === "rdv") lien = rdvLienCreer_(expId);
  else if (type === "en_route" || type === "livre") { const l = rows_(lienSheet_(), COL_LIEN).filter(function(x) { return x.EXP_ID === expId; }).pop(); lien = l ? lienSuivi_(l.TOKEN) : ""; }
  if (!chauffeur) { const ch = chauffeursCodes_().find(function(c) { return c.ID === e.CHAUFFEUR_FLOTTE_ID; }); chauffeur = ch ? String(ch.NOM).trim().split(/\s+/)[0] : "votre chauffeur"; }
  const rdv = rows_(rdvSheet_(), COL_RDV).filter(function(r) { return r.EXP_ID === expId && r.STATUT === "confirme"; }).pop();
  const message = notifRemplir_(notifModele_(type, cfg), { client: cm.NOM_CLIENT || "", commande: e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "", chauffeur: chauffeur, lien: lien,
    date: rdv ? toIsoDate_(rdv.DATE).split("-").reverse().join("/") : "", creneau: rdv ? (RDV_CRENEAUX[rdv.CRENEAU] || "").toLowerCase() : "" });
  if (opts.simulation) return { statut: "simulation", message: message, telephone: tel, lien: lien, lienWhatsApp: tel ? "https://wa.me/" + tel.substring(1) + "?text=" + encodeURIComponent(message) : "" };
  let statut, erreur = "";
  if (!tel) statut = "sans_numero";
  else if (!notifPret_(cfg)) statut = "non_configure";
  else { const r = notifEnvoyer_(cfg, tel, message, { type: type, expId: expId, client: cm.NOM_CLIENT }); statut = r.ok ? "envoye" : "echec"; erreur = r.erreur || ""; }
  notifSheet_().appendRow([genId(), now(), expId, cm.NOM_CLIENT || "", tel, cfg.canal, type, message, statut, erreur, opts.par || "automatique"]);
  return { statut: statut, message: message, telephone: tel, erreur: erreur, lien: lien, lienWhatsApp: tel ? "https://wa.me/" + tel.substring(1) + "?text=" + encodeURIComponent(message) : "" };
}

function getNotificationsClient(params) {
  flotteAutorise_(params.acteurEmail);
  const l = rows_(notifSheet_(), COL_NOTIF).slice(-150).reverse().map(function(n) { return { id: n.ID, at: iso_(n.TS), expId: n.EXP_ID, client: n.CLIENT, telephone: n.TEL, canal: n.CANAL, type: n.TYPE, typeLabel: NOTIF_LIBELLES[n.TYPE] || n.TYPE,
    message: n.MESSAGE, statut: n.STATUT, erreur: n.ERREUR || "", par: n.PAR || "" }; });
  return { ok: true, messages: l };
}
function envoyerNotificationClient(params) {
  const u = ncUser_(params.acteurEmail);
  flotteAutorise_(params.acteurEmail);
  const type = String(params.type || "");
  if (["en_route", "livre", "rdv", "rdv_confirme"].indexOf(type) === -1) throw new Error("Type de message inconnu");
  return Object.assign({ ok: true }, notifClient_(type, String(params.expId || ""), { par: u.NOM || u.EMAIL }));
}
function envoyerNotificationTest(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const cfg = notifConfig_(), tel = telE164_(params.telephone);
  if (!tel) throw new Error("Numéro invalide (ex. 77 555 02 27 ou +221 77 555 02 27)");
  if (!notifPret_(cfg)) throw new Error("Aucun service d'envoi n'est encore configuré");
  const r = notifEnvoyer_(cfg, tel, "Message de test DMC Livraisons : la configuration fonctionne.", { type: "test" });
  notifSheet_().appendRow([genId(), now(), "", "(test)", tel, cfg.canal, "test", "Message de test DMC Livraisons", r.ok ? "envoye" : "echec", r.erreur || "", u.NOM || u.EMAIL]);
  if (!r.ok) throw new Error("Échec de l'envoi : " + r.erreur);
  return { ok: true };
}

// ── Rendez-vous de livraison choisi par le client ──────────────────────────────

function lienParToken_(token) {
  if (!/^[a-f0-9]{20,40}$/.test(String(token || ""))) return { motif: "invalide" };
  const sh = lienSheet_(), l = rows_(sh, COL_LIEN).find(function(x) { return x.TOKEN === token; });
  if (!l) return { motif: "invalide" };
  if (l.REVOQUE === true || String(l.REVOQUE).toUpperCase() === "TRUE") return { motif: "revoque" };
  if (Date.now() > new Date(l.EXPIRE_LE).getTime()) return { motif: "expire" };
  return { l: l, sh: sh };
}
function rdvLienCreer_(expId) {
  const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === expId; });
  if (!e) throw new Error("Livraison introuvable");
  const token = lienSuiviCreer_(expId, e.CHAUFFEUR_FLOTTE_ID || "");
  const l = rows_(lienSheet_(), COL_LIEN).find(function(x) { return x.TOKEN === token; });
  const fin = Date.now() + CONFIG.RDV_VALIDITE_H * 3600000;
  if (l && new Date(l.EXPIRE_LE).getTime() < fin) lienSheet_().getRange(l._row, COL_LIEN.EXPIRE_LE).setValue(new Date(fin).toISOString());
  return lienRdv_(token);
}
function rdvJours_() {
  const out = []; let i = 1;
  while (out.length < CONFIG.RDV_JOURS && i < 21) { const d = dakarJour_(Date.now() + i * 86400000); if (new Date(d + "T12:00:00Z").getUTCDay() !== 0) out.push(d); i++; }
  return out;
}
function rdvOccupation_(exceptExpId) {
  const occ = {};
  rows_(rdvSheet_(), COL_RDV).forEach(function(r) { if (r.STATUT === "confirme" && r.EXP_ID !== exceptExpId) { const k = toIsoDate_(r.DATE) + "|" + r.CRENEAU; occ[k] = (occ[k] || 0) + 1; } });
  return occ;
}
function rdvActuel_(expId) {
  const r = rows_(rdvSheet_(), COL_RDV).filter(function(x) { return x.EXP_ID === expId && x.STATUT === "confirme"; }).pop();
  return r ? { id: r.ID, date: toIsoDate_(r.DATE), creneau: r.CRENEAU, creneauLabel: RDV_CRENEAUX[r.CRENEAU] || r.CRENEAU, source: r.SOURCE } : null;
}

/** PUBLIC : créneaux de livraison proposés au client. */
function getRdvClient(params) {
  const r = lienParToken_(params.token);
  if (!r.l) return { ok: false, motif: r.motif };
  const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === r.l.EXP_ID; });
  if (!e || e.MODE_LIVRAISON !== "interne") return { ok: false, motif: "invalide" };
  const m = rows_(misSheet_(), COL_MIS).find(function(x) { return x.EXP_ID === r.l.EXP_ID; });
  const cm = getCmdsCache()[e.CMD_ID] || {};
  const base = { ok: true, client: cm.NOM_CLIENT || "", numCmd: e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "", actuel: rdvActuel_(r.l.EXP_ID), creneaux: RDV_CRENEAUX };
  if (m && ["recupere", "arrive", "livre"].indexOf(m.STATUT) !== -1) return Object.assign(base, { deja: m.STATUT === "livre" ? "livre" : "en_cours", jours: [] });
  const occ = rdvOccupation_(r.l.EXP_ID);
  return Object.assign(base, { deja: null, jours: rdvJours_().map(function(d) {
    return { date: d, creneaux: Object.keys(RDV_CRENEAUX).map(function(c) { return { id: c, label: RDV_CRENEAUX[c], libre: (occ[d + "|" + c] || 0) < CONFIG.RDV_CAPACITE_CRENEAU }; }) };
  }) });
}

/** PUBLIC : le client confirme son créneau. */
function choisirRdv(params) {
  const r = lienParToken_(params.token);
  if (!r.l) throw new Error(r.motif === "expire" ? "Ce lien a expiré. Contactez votre commercial DMC." : "Lien invalide");
  const date = String(params.date || ""), creneau = String(params.creneau || "");
  if (!RDV_CRENEAUX[creneau]) throw new Error("Créneau inconnu");
  if (rdvJours_().indexOf(date) === -1) throw new Error("Cette date n'est pas proposée");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP), e = exps.find(function(x) { return x.ID === r.l.EXP_ID; });
    if (!e || e.MODE_LIVRAISON !== "interne") throw new Error("Livraison introuvable");
    const m = rows_(misSheet_(), COL_MIS).find(function(x) { return x.EXP_ID === r.l.EXP_ID; });
    if (m && ["recupere", "arrive", "livre"].indexOf(m.STATUT) !== -1) throw new Error("Votre livraison est déjà en cours : le rendez-vous ne peut plus être modifié");
    if ((rdvOccupation_(r.l.EXP_ID)[date + "|" + creneau] || 0) >= CONFIG.RDV_CAPACITE_CRENEAU) throw new Error("Ce créneau vient d'être complet. Choisissez-en un autre.");
    const sh = rdvSheet_();
    rows_(sh, COL_RDV).forEach(function(x) { if (x.EXP_ID === r.l.EXP_ID && x.STATUT === "confirme") sh.getRange(x._row, COL_RDV.STATUT).setValue("remplace"); });
    const cm = getCmdsCache()[e.CMD_ID] || {};
    sh.appendRow([genId(), r.l.EXP_ID, date, creneau, now(), "client", params.token, "confirme", cm.NOM_CLIENT || "", ""]);
    sh.getRange(sh.getLastRow(), COL_RDV.DATE).setNumberFormat("@").setValue(date);
    const c = getSheet("EXPEDITIONS").getRange(e._row, COL_EXP.DATE_LIVRAISON_PREVUE); c.setNumberFormat("@"); c.setValue(date);
    try { addEvenement(r.l.EXP_ID, "RDV_CLIENT", "client", cm.NOM_CLIENT || "", now(), "Le client a choisi le " + date.split("-").reverse().join("/") + " — " + RDV_CRENEAUX[creneau]); } catch (x) {}
    try { alerteFlotte_("rdv_" + r.l.EXP_ID + "_" + date + creneau, "RDV", "Rendez-vous de livraison — " + (cm.NOM_CLIENT || ""), (cm.NOM_CLIENT || "Le client") + " a choisi le " + date.split("-").reverse().join("/") + ", " + RDV_CRENEAUX[creneau] + " (commande " + (e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "") + ").", { expId: r.l.EXP_ID, page: "#/flotte/rendez-vous", ttl: 21600 }); } catch (x) {}
  } finally { lock.releaseLock(); }
  try { notifClient_("rdv_confirme", r.l.EXP_ID, { auto: true, par: "client" }); } catch (x) { console.error("notif rdv : " + x.message); }
  return { ok: true, date: date, creneau: creneau, creneauLabel: RDV_CRENEAUX[creneau] };
}

function getRendezVous(params) {
  flotteAutorise_(params.acteurEmail);
  const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) { return e.MODE_LIVRAISON === "interne" && !e.ARCHIVED_AT; });
  const miss = {}; rows_(misSheet_(), COL_MIS).forEach(function(m) { miss[m.EXP_ID] = m; });
  const cmds = getCmdsCache(), clients = rows_(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE);
  const rdvs = rows_(rdvSheet_(), COL_RDV).filter(function(r) { return r.STATUT === "confirme"; });
  const parExp = {}; rdvs.forEach(function(r) { parExp[r.EXP_ID] = r; });
  const noms = {}; chauffeursCodes_().forEach(function(c) { noms[c.ID] = c.NOM; });
  const vue = function(e) {
    const cm = cmds[e.CMD_ID] || {}, cl = clientInterneParNom_(cm.NOM_CLIENT, clients), r = parExp[e.ID];
    return { expId: e.ID, client: cm.NOM_CLIENT || "", numCmd: e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "", telephone: e.CONTACT_TEL ? String(e.CONTACT_TEL) : (cl ? String(cl.TELEPHONE || "") : ""), datePrevue: toIsoDate_(e.DATE_LIVRAISON_PREVUE) || null,
      chauffeur: noms[e.CHAUFFEUR_FLOTTE_ID] || "", rdv: r ? { id: r.ID, date: toIsoDate_(r.DATE), creneau: r.CRENEAU, creneauLabel: RDV_CRENEAUX[r.CRENEAU] || r.CRENEAU, source: r.SOURCE } : null };
  };
  const ouvertes = exps.filter(function(e) { const m = miss[e.ID]; return !m || m.STATUT === "a_recuperer" || m.STATUT === "echec"; });
  return { ok: true, aPlanifier: ouvertes.filter(function(e) { return !parExp[e.ID]; }).slice(0, 150).map(vue),
    pris: ouvertes.filter(function(e) { return parExp[e.ID]; }).map(vue).sort(function(a, b) { return String(a.rdv.date + a.rdv.creneau).localeCompare(String(b.rdv.date + b.rdv.creneau)); }),
    creneaux: RDV_CRENEAUX, capacite: CONFIG.RDV_CAPACITE_CRENEAU };
}
function creerLienRdv(params) {
  const u = ncUser_(params.acteurEmail);
  flotteAutorise_(params.acteurEmail);
  const expId = String(params.expId || "");
  if (params.envoyer === true || params.envoyer === "true") return Object.assign({ ok: true }, notifClient_("rdv", expId, { par: u.NOM || u.EMAIL }));
  const url = rdvLienCreer_(expId);
  const r = notifClient_("rdv", expId, { par: u.NOM || u.EMAIL, simulation: true });
  return { ok: true, lien: url, message: r.message, telephone: r.telephone, lienWhatsApp: r.lienWhatsApp };
}
function annulerRdv(params) {
  const u = ncUser_(params.acteurEmail);
  flotteAutorise_(params.acteurEmail);
  const sh = rdvSheet_(), r = rows_(sh, COL_RDV).find(function(x) { return x.ID === params.id; });
  if (!r) throw new Error("Rendez-vous introuvable");
  sh.getRange(r._row, COL_RDV.STATUT).setValue("annule");
  sh.getRange(r._row, COL_RDV.NOTE).setValue("Annulé par " + (u.NOM || u.EMAIL));
  return { ok: true };
}

// ── Réclamations du client (depuis le lien de suivi) ───────────────────────────

/** PUBLIC : le client signale un problème sur sa livraison. */
function reclamationClient(params) {
  const r = lienParToken_(params.token);
  if (!r.l) throw new Error(r.motif === "expire" ? "Ce lien a expiré. Contactez votre commercial DMC." : "Lien invalide");
  const m = rows_(misSheet_(), COL_MIS).find(function(x) { return x.EXP_ID === r.l.EXP_ID; });
  if (!m || m.STATUT !== "livre") throw new Error("Vous pourrez signaler un problème une fois la livraison effectuée");
  const type = String(params.type || ""), desc = String(params.description || "").trim();
  if (!RECLAMATION_TYPES[type]) throw new Error("Choisissez le type de problème");
  if (desc.length < 5) throw new Error("Décrivez le problème en quelques mots");
  const sh = recSheet_();
  if (rows_(sh, COL_REC).filter(function(x) { return x.TOKEN === params.token; }).length >= CONFIG.RECLAMATION_MAX) throw new Error("Vous avez déjà signalé plusieurs problèmes : notre équipe vous contactera.");
  const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === r.l.EXP_ID; }) || {};
  const cm = getCmdsCache()[e.CMD_ID] || {}, id = genId();
  const tel = String(params.telephone || "").trim().substring(0, 30);
  let fichier = "";
  if (params.photo && String(params.photo).indexOf("data:image/") === 0) { try { fichier = photoFlotteSave_("RECLAMATIONS", "CLIENTS", "REC:" + id, "reclamation", params.photo, "rec_" + id, { EMAIL: "client", NOM: cm.NOM_CLIENT || "Client" }); } catch (x) { console.error("photo réclamation : " + x.message); } }
  const ch = chauffeursCodes_().find(function(c) { return c.ID === m.CHAUFFEUR_ID; }) || {};
  const detail = "Réclamation du client — " + RECLAMATION_TYPES[type] + " : " + desc.substring(0, 400) + (tel ? " (joindre le client : " + tel + ")" : "");
  let ncId = ""; try { ncId = ncOuvrir_("RECLAMATION", e.ID ? e : null, detail, { manuel: true, origine: "client", parEmail: "client" }) || ""; } catch (x) { console.error("NC réclamation : " + x.message); }
  sh.appendRow([id, now(), r.l.EXP_ID, cm.NOM_CLIENT || "", type, desc.substring(0, 600), tel, fichier, "nouvelle", ncId, "", ch.NOM || "", params.token]);
  sh.getRange(sh.getLastRow(), COL_REC.TEL).setNumberFormat("@").setValue(tel);
  try { alerteFlotte_("rec_" + id, "RECLAMATION", "Réclamation client — " + (cm.NOM_CLIENT || ""), (cm.NOM_CLIENT || "Un client") + " signale : " + RECLAMATION_TYPES[type] + ". « " + desc.substring(0, 200) + " »" + (tel ? " — " + tel : "") + (ch.NOM ? " (chauffeur : " + ch.NOM + ")" : ""), { expId: r.l.EXP_ID, chauffeurId: m.CHAUFFEUR_ID, page: "#/flotte/reclamations", ttl: 21600 }); } catch (x) {}
  return { ok: true };
}
function reclamationVue_(r, noms) {
  return { id: r.ID, at: iso_(r.TS), expId: r.EXP_ID, client: r.CLIENT, type: r.TYPE, typeLabel: RECLAMATION_TYPES[r.TYPE] || r.TYPE, description: r.DESCRIPTION, telephone: String(r.TEL || ""),
    fichier: r.FICHIER || "", statut: r.STATUT || "nouvelle", ncId: r.NC_ID || "", suite: r.SUITE || "", chauffeur: r.CHAUFFEUR || "" };
}
function getReclamations(params) {
  flotteAutorise_(params.acteurEmail);
  const l = rows_(recSheet_(), COL_REC).map(reclamationVue_).sort(function(a, b) { return String(b.at).localeCompare(String(a.at)); });
  return { ok: true, reclamations: l.slice(0, 200), ouvertes: l.filter(function(x) { return x.statut !== "resolue"; }).length, types: RECLAMATION_TYPES };
}
function majReclamation(params) {
  const u = ncUser_(params.acteurEmail);
  flotteAutorise_(params.acteurEmail);
  const sh = recSheet_(), r = rows_(sh, COL_REC).find(function(x) { return x.ID === params.id; });
  if (!r) throw new Error("Réclamation introuvable");
  if (["nouvelle", "en_cours", "resolue"].indexOf(params.statut) !== -1) sh.getRange(r._row, COL_REC.STATUT).setValue(params.statut);
  const note = String(params.note || "").trim().substring(0, 400);
  if (note) sh.getRange(r._row, COL_REC.SUITE).setValue((r.SUITE ? r.SUITE + "\n" : "") + Utilities.formatDate(new Date(), "Africa/Dakar", "dd/MM HH:mm") + " — " + (u.NOM || u.EMAIL) + " : " + note);
  return { ok: true };
}

// ═══════════════════════════════════════════════════════════════════════════════
// MODULE PILOTAGE — dépenses, coût réel par livraison, interne contre sous-traitants, tableau de bord direction
// ═══════════════════════════════════════════════════════════════════════════════

const DEP_CATEGORIES = { entretien: "Entretien", reparation: "Réparation", pneus: "Pneus", assurance: "Assurance", salaire: "Salaire / primes", amortissement: "Amortissement / location du camion",
  peage: "Péages", sous_traitance: "Sous-traitance (transporteur)", autre: "Autre dépense" };
const DEP_GROUPES = { entretien: "entretien", reparation: "entretien", pneus: "entretien", assurance: "fixes", salaire: "fixes", amortissement: "fixes", peage: "autres", autre: "autres", sous_traitance: "autres" };
const DEP_CIBLES = { vehicule: "Un véhicule", chauffeur: "Un chauffeur", sous_traitant: "Un transporteur sous-traitant", general: "Frais généraux de la flotte" };
const COL_DEP = { ID:1, DATE:2, DATE_FIN:3, CIBLE:4, REF:5, CATEGORIE:6, MONTANT:7, MENSUEL:8, NOTE:9, PAR:10, TS:11 };
const DEP_HEADERS = ["ID","Date","DateFin","Cible","Ref","Categorie","MontantFCFA","Mensuel","Note","Par","Ts"];
function depSheet_() { return chauffeurFeuille_("DEPENSES_FLOTTE", DEP_HEADERS, [2, 3, 5]); }
CONFIG.PILOTAGE_JOURS_MAX = 92;

function depVue_(r) {
  return { id: r.ID, date: toIsoDate_(r.DATE), dateFin: toIsoDate_(r.DATE_FIN) || null, cible: r.CIBLE, ref: String(r.REF || ""), categorie: r.CATEGORIE, categorieLabel: DEP_CATEGORIES[r.CATEGORIE] || r.CATEGORIE,
    montant: Number(r.MONTANT) || 0, mensuel: r.MENSUEL === true || String(r.MENSUEL).toUpperCase() === "TRUE", note: r.NOTE || "", par: r.PAR || "" };
}
/** Part d'une dépense qui tombe dans [debut, fin] : ponctuelle = tout ou rien ; mensuelle = proratisée au jour. */
function depMontantPeriode_(d, debut, fin) {
  if (!d.mensuel) return d.date >= debut && d.date <= fin ? d.montant : 0;
  const a = d.date > debut ? d.date : debut, b = d.dateFin && d.dateFin < fin ? d.dateFin : fin;
  if (a > b) return 0;
  let tot = 0;
  for (let t = Date.parse(a + "T00:00:00Z"), e = Date.parse(b + "T00:00:00Z"); t <= e; t += 86400000) {
    const dt = new Date(t), dim = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
    tot += d.montant / dim;
  }
  return tot;
}
function norm_(s) { return String(s || "").trim().toUpperCase(); }

function getDepensesFlotte(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const chs = chauffeursCodes_().filter(actifChauffeur_);
  const transp = {}; rows_(chargementSheet_(), COL_CHG).forEach(function(x) { if (x.TYPE === "sous_traitant" && x.TRANSPORTEUR) transp[String(x.TRANSPORTEUR).trim()] = 1; });
  const liste = rows_(depSheet_(), COL_DEP).map(depVue_).sort(function(a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 400);
  const noms = {}; chs.forEach(function(c) { noms[c.ID] = c.NOM; });
  liste.forEach(function(d) { d.refLabel = d.cible === "chauffeur" ? (noms[d.ref] || d.ref) : d.cible === "general" ? "Flotte" : d.ref; });
  return { ok: true, depenses: liste, categories: DEP_CATEGORIES, cibles: DEP_CIBLES,
    refs: { vehicule: plaquesFlotte_().map(function(p) { return { ref: p, libelle: p }; }), chauffeur: chs.map(function(c) { return { ref: c.ID, libelle: c.NOM }; }),
      sous_traitant: Object.keys(transp).sort().map(function(t) { return { ref: t, libelle: t }; }) } };
}

function majDepenseFlotte(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const cible = String(params.cible || ""), cat = String(params.categorie || "");
  if (!DEP_CIBLES[cible]) throw new Error("Indiquez à quoi se rapporte la dépense");
  if (!DEP_CATEGORIES[cat]) throw new Error("Choisissez la catégorie de dépense");
  if ((cat === "sous_traitance") !== (cible === "sous_traitant")) throw new Error("La catégorie « Sous-traitance » va avec « Un transporteur sous-traitant » (et inversement)");
  let ref = String(params.ref || "").trim();
  if (cible !== "general" && !ref) throw new Error(cible === "vehicule" ? "Choisissez le véhicule" : cible === "chauffeur" ? "Choisissez le chauffeur" : "Indiquez le transporteur");
  if (cible === "vehicule") ref = ref.toUpperCase();
  if (cible === "general") ref = "";
  const montant = Number(String(params.montant).replace(/\s/g, "").replace(",", "."));
  if (!isFinite(montant) || montant <= 0 || montant > 1e9) throw new Error("Indiquez un montant en FCFA, supérieur à zéro");
  const date = String(params.date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) throw new Error("Indiquez la date de la dépense");
  const mensuel = params.mensuel === true || params.mensuel === "true";
  let dateFin = String(params.dateFin || "").trim();
  if (!mensuel) dateFin = "";
  else if (dateFin && (!/^\d{4}-\d{2}-\d{2}$/.test(dateFin) || dateFin < date)) throw new Error("La date de fin doit être après la date de début");
  const sh = depSheet_(), ex = params.id ? rows_(sh, COL_DEP).find(function(d) { return d.ID === params.id; }) : null;
  if (params.id && !ex) throw new Error("Dépense introuvable");
  const ligne = [ex ? ex.ID : genId(), date, dateFin, cible, ref, cat, Math.round(montant), mensuel, String(params.note || "").trim().substring(0, 200), u.NOM || u.EMAIL, now()];
  if (ex) sh.getRange(ex._row, 1, 1, ligne.length).setValues([ligne]); else sh.appendRow(ligne);
  const row = ex ? ex._row : sh.getLastRow();
  sh.getRange(row, COL_DEP.DATE).setNumberFormat("@").setValue(date);
  sh.getRange(row, COL_DEP.DATE_FIN).setNumberFormat("@").setValue(dateFin);
  sh.getRange(row, COL_DEP.REF).setNumberFormat("@").setValue(ref);
  return { ok: true, id: ligne[0] };
}
function supprimerDepenseFlotte(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const sh = depSheet_(), r = rows_(sh, COL_DEP).find(function(d) { return d.ID === params.id; });
  if (!r) throw new Error("Dépense introuvable");
  sh.deleteRow(r._row);
  return { ok: true };
}

function pilotageDonnees_() {
  const chs = chauffeursCodes_().filter(function(c) { return c.ID; }), plaqueDe = {}; chs.forEach(function(c) { plaqueDe[c.ID] = norm_(c.PLAQUE); });
  const jourDe = function(v) { return v ? toIsoDate_(new Date(v)) : ""; };
  return { chs: chs, plaqueDe: plaqueDe, jourDe: jourDe,
    miss: rows_(misSheet_(), COL_MIS), jours: rows_(journeeSheet_(), COL_JOURNEE), chg: rows_(chargementSheet_(), COL_CHG).map(chargementVue_), pleins: carburantAnalyse_().pleins,
    deps: rows_(depSheet_(), COL_DEP).map(depVue_), liens: rows_(lienSheet_(), COL_LIEN), acc: rows_(accidentSheet_(), COL_ACC).map(accidentVue_), recs: rows_(recSheet_(), COL_REC) };
}
function arr1_(x) { return Math.round(x * 10) / 10; }
function div_(a, b, nd) { return b > 0 ? Math.round(a / b * (nd || 1)) / (nd || 1) : null; }

/** Coûts de la flotte interne sur [debut, fin] : carburant + dépenses saisies, par véhicule. */
function coutsInterne_(D, debut, fin) {
  const dans = function(d) { return d >= debut && d <= fin; };
  const plaques = plaquesFlotte_();
  const lignes = {}; plaques.forEach(function(p) { lignes[p] = { plaque: p, carburant: 0, entretien: 0, fixes: 0, autres: 0, generaux: 0, km: 0, livraisons: 0, tonnes: 0 }; });
  const L = function(p) { return lignes[p] || (lignes[p] = { plaque: p, carburant: 0, entretien: 0, fixes: 0, autres: 0, generaux: 0, km: 0, livraisons: 0, tonnes: 0 }); };
  D.pleins.forEach(function(x) { if (dans(x.date)) L(norm_(x.plaque)).carburant += x.montant; });
  D.miss.forEach(function(m) { if (m.STATUT === "livre" && dans(D.jourDe(m.T_LIVRE))) { const p = D.plaqueDe[m.CHAUFFEUR_ID]; if (p) L(p).livraisons++; } });
  D.jours.forEach(function(j) { if (dans(toIsoDate_(j.DATE))) { const p = D.plaqueDe[j.CHAUFFEUR_ID]; if (p) L(p).km += Number(j.KM_REEL) || 0; } });
  D.chg.forEach(function(x) { if (x.type === "interne" && dans(x.date)) L(norm_(x.plaque)).tonnes += x.tonnageT; });
  let generaux = 0, detailCats = {}, aFixes = false;
  D.deps.forEach(function(d) {
    if (d.cible === "sous_traitant") return;
    const m = depMontantPeriode_(d, debut, fin); if (m <= 0) return;
    detailCats[d.categorie] = (detailCats[d.categorie] || 0) + m;
    if (DEP_GROUPES[d.categorie] === "fixes") aFixes = true;
    if (d.cible === "general") { generaux += m; return; }
    const p = d.cible === "vehicule" ? norm_(d.ref) : D.plaqueDe[d.ref];
    if (!p) { generaux += m; return; }
    L(p)[DEP_GROUPES[d.categorie] || "autres"] += m;
  });
  const vs = Object.keys(lignes).map(function(k) { return lignes[k]; });
  const totLiv = vs.reduce(function(a, v) { return a + v.livraisons; }, 0);
  const actifs = vs.filter(function(v) { return v.livraisons > 0 || v.carburant > 0; });
  vs.forEach(function(v) {
    v.generaux = generaux > 0 ? (totLiv > 0 ? generaux * v.livraisons / totLiv : (actifs.length && actifs.indexOf(v) !== -1 ? generaux / actifs.length : 0)) : 0;
    v.total = v.carburant + v.entretien + v.fixes + v.autres + v.generaux;
  });
  const garde = vs.filter(function(v) { return v.total > 0 || v.livraisons > 0 || v.km > 0; }).map(function(v) {
    return { plaque: v.plaque, carburant: Math.round(v.carburant), entretien: Math.round(v.entretien), fixes: Math.round(v.fixes), autres: Math.round(v.autres), generaux: Math.round(v.generaux), total: Math.round(v.total),
      km: Math.round(v.km), livraisons: v.livraisons, tonnes: arr1_(v.tonnes), coutLivraison: div_(v.total, v.livraisons, 1), coutTonne: div_(v.total, v.tonnes, 1), coutKm: div_(v.total, v.km, 1) };
  }).sort(function(a, b) { return b.total - a.total; });
  const s = function(k) { return garde.reduce(function(a, v) { return a + v[k]; }, 0); };
  const total = s("total"), liv = s("livraisons"), t = garde.reduce(function(a, v) { return a + v.tonnes; }, 0), km = s("km");
  return { vehicules: garde, total: total, carburant: s("carburant"), entretien: s("entretien"), fixes: s("fixes"), autres: s("autres"), generaux: s("generaux"), livraisons: liv, tonnes: arr1_(t), km: km,
    coutLivraison: div_(total, liv, 1), coutTonne: div_(total, t, 1), coutKm: div_(total, km, 1), fixesSaisis: aFixes, categories: Object.keys(detailCats).map(function(k) { return { categorie: k, label: DEP_CATEGORIES[k], montant: Math.round(detailCats[k]) }; }) };
}

/** Coûts des transporteurs sous-traitants sur [debut, fin]. */
function coutsSousTraitance_(D, debut, fin) {
  const dans = function(d) { return d >= debut && d <= fin; };
  const T = {}, get = function(n) { const k = norm_(n); return T[k] || (T[k] = { transporteur: String(n).trim(), voyages: 0, tonnes: 0, livraisons: 0, cout: 0 }); };
  D.chg.forEach(function(x) { if (x.type === "sous_traitant" && dans(x.date)) { const o = get(x.transporteur); o.voyages++; o.tonnes += x.tonnageT; o.livraisons += x.nbLivraisons || 0; } });
  D.deps.forEach(function(d) { if (d.cible === "sous_traitant") { const m = depMontantPeriode_(d, debut, fin); if (m > 0) get(d.ref).cout += m; } });
  const liste = Object.keys(T).map(function(k) { const o = T[k]; return { transporteur: o.transporteur, voyages: o.voyages, tonnes: arr1_(o.tonnes), livraisons: o.livraisons, cout: Math.round(o.cout),
    coutVoyage: div_(o.cout, o.voyages, 1), coutTonne: div_(o.cout, o.tonnes, 1), coutLivraison: div_(o.cout, o.livraisons, 1) }; }).sort(function(a, b) { return b.cout - a.cout; });
  const s = function(k) { return liste.reduce(function(a, v) { return a + v[k]; }, 0); };
  const cout = s("cout"), ton = s("tonnes"), liv = s("livraisons"), voy = s("voyages");
  return { transporteurs: liste, cout: cout, tonnes: arr1_(ton), livraisons: liv, voyages: voy, coutTonne: div_(cout, ton, 1), coutLivraison: div_(cout, liv, 1), coutVoyage: div_(cout, voy, 1),
    sansPrix: liste.filter(function(x) { return x.voyages > 0 && x.cout === 0; }).map(function(x) { return x.transporteur; }) };
}

function comparaisonInterneSousTraitance_(it, st) {
  const notes = [];
  const compare = function(a, b, unite) {
    if (a === null || b === null || a <= 0) return null;
    const e = Math.round((b - a) / a * 100);
    return { interne: a, sousTraitant: b, ecartPct: e, texte: "Par " + unite + ", le sous-traitant coûte " + (e === 0 ? "autant que" : Math.abs(e) + " % " + (e > 0 ? "de plus que" : "de moins que")) + " votre flotte." };
  };
  const t = compare(it.coutTonne, st.coutTonne, "tonne"), l = compare(it.coutLivraison, st.coutLivraison, "livraison");
  if (!it.fixesSaisis) notes.push("Les coûts de la flotte interne sont incomplets : aucun salaire, assurance ni amortissement n'est saisi, seuls le carburant et les dépenses enregistrées sont comptés. La flotte paraît donc moins chère qu'elle ne l'est.");
  if (st.sansPrix.length) notes.push("Aucun prix n'est saisi pour : " + st.sansPrix.join(", ") + ".");
  if (st.voyages === 0) notes.push("Aucun voyage de sous-traitant enregistré sur la période.");
  if (it.tonnes <= 0) notes.push("Aucun tonnage enregistré pour la flotte interne sur la période.");
  return { parTonne: t, parLivraison: l, notes: notes };
}

function pilotageMetriques_(D, debut, fin) {
  const dans = function(d) { return d >= debut && d <= fin; };
  const mm = D.miss.filter(function(m) { return dans(D.jourDe(m.T_LIVRE || m.T_ECHEC)); });
  const liv = mm.filter(function(m) { return m.STATUT === "livre"; }), ech = mm.filter(function(m) { return m.STATUT === "echec"; });
  const avis = D.liens.filter(function(l) { return l.NOTE && l.AVIS_LE && dans(D.jourDe(l.AVIS_LE)); });
  const it = coutsInterne_(D, debut, fin), st = coutsSousTraitance_(D, debut, fin);
  const cap = D.chg.filter(function(x) { return x.type === "interne" && dans(x.date) && x.capaciteT > 0; });
  const nbNc = rows_(getSheet("NON_CONFORMITES"), COL_NC).filter(function(n) { return dans(D.jourDe(n.CREE_LE)); }).length;
  return { livrees: liv.length, echecs: ech.length, reussitePct: div_(liv.length * 100, liv.length + ech.length, 10), sansBl: liv.filter(function(m) { return String(m.ALERTES || "").indexOf("SANS_BL") !== -1; }).length,
    avisMoyen: avis.length ? arr1_(avis.reduce(function(a, l) { return a + Number(l.NOTE); }, 0) / avis.length) : null, nbAvis: avis.length,
    km: it.km, litres: arr1_(D.pleins.filter(function(x) { return dans(x.date); }).reduce(function(a, x) { return a + x.litres; }, 0)), carburant: it.carburant, coutTotal: it.total, coutLivraison: it.coutLivraison, coutTonne: it.coutTonne,
    tonnes: it.tonnes, remplissagePct: cap.length ? arr1_(cap.reduce(function(a, x) { return a + x.tonnageT; }, 0) / cap.reduce(function(a, x) { return a + x.capaciteT; }, 0) * 100) : null,
    accidents: D.acc.filter(function(a) { return dans(a.date); }).length, reclamations: D.recs.filter(function(r) { return dans(D.jourDe(r.TS)); }).length, nonConformites: nbNc,
    sousTraitanceCout: st.cout, sousTraitanceTonnes: st.tonnes };
}

function getPilotage(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Tableau de bord réservé à l'administrateur et au responsable des chauffeurs");
  const fin = /^\d{4}-\d{2}-\d{2}$/.test(String(params.dateFin || "")) ? params.dateFin : dakarJour_();
  let debut = /^\d{4}-\d{2}-\d{2}$/.test(String(params.dateDebut || "")) ? params.dateDebut : dakarJour_(Date.parse(fin + "T12:00:00Z") - 29 * 86400000);
  if (debut > fin) throw new Error("La date de début doit précéder la date de fin");
  const nb = joursEntre_(debut, fin) + 1;
  if (nb > CONFIG.PILOTAGE_JOURS_MAX) debut = dakarJour_(Date.parse(fin + "T12:00:00Z") - (CONFIG.PILOTAGE_JOURS_MAX - 1) * 86400000);
  const nbJ = joursEntre_(debut, fin) + 1;
  const finPrec = dakarJour_(Date.parse(debut + "T12:00:00Z") - 86400000), debutPrec = dakarJour_(Date.parse(finPrec + "T12:00:00Z") - (nbJ - 1) * 86400000);
  const D = pilotageDonnees_();
  const it = coutsInterne_(D, debut, fin), st = coutsSousTraitance_(D, debut, fin);
  const serie = [];
  for (let i = 0; i < nbJ; i++) {
    const j = dakarJour_(Date.parse(debut + "T12:00:00Z") + i * 86400000);
    const mj = D.miss.filter(function(m) { return D.jourDe(m.T_LIVRE || m.T_ECHEC) === j; });
    serie.push({ date: j, livrees: mj.filter(function(m) { return m.STATUT === "livre"; }).length, echecs: mj.filter(function(m) { return m.STATUT === "echec"; }).length,
      carburant: Math.round(D.pleins.filter(function(x) { return x.date === j; }).reduce(function(a, x) { return a + x.montant; }, 0)) });
  }
  const docs = rows_(docSheet_(), COL_DOC).map(function(r) { return docVue_(r, {}); });
  const ncOuvertes = rows_(getSheet("NON_CONFORMITES"), COL_NC).filter(function(n) { return n.STATUT !== "cloturee"; }).length;
  const recOuvertes = D.recs.filter(function(r) { return r.STATUT !== "resolue"; }).length;
  const anomCarb = D.pleins.filter(function(p) { return p.date >= debut && p.date <= fin && p.flags.length; }).length;
  const aTraiter = [
    { id: "docs", label: "Documents expirés", n: docs.filter(function(d) { return d.statut === "expire"; }).length, page: "#/flotte/documents", gravite: "rouge" },
    { id: "docs2", label: "Documents à renouveler sous 30 jours", n: docs.filter(function(d) { return d.statut === "bientot"; }).length, page: "#/flotte/documents", gravite: "orange" },
    { id: "rec", label: "Réclamations clients à traiter", n: recOuvertes, page: "#/flotte/reclamations", gravite: "rouge" },
    { id: "nc", label: "Non-conformités ouvertes", n: ncOuvertes, page: "#/non-conformites", gravite: "orange" },
    { id: "carb", label: "Pleins de carburant suspects (période)", n: anomCarb, page: "#/flotte/carburant", gravite: "orange" },
    { id: "acc", label: "Accidents déclarés (période)", n: D.acc.filter(function(a) { return a.date >= debut && a.date <= fin; }).length, page: "#/flotte/accidents", gravite: "rouge" },
  ].filter(function(x) { return x.n > 0; });
  return { ok: true, debut: debut, fin: fin, debutPrec: debutPrec, finPrec: finPrec, jours: nbJ, actuel: pilotageMetriques_(D, debut, fin), precedent: pilotageMetriques_(D, debutPrec, finPrec),
    serie: serie, aTraiter: aTraiter, couts: it, sousTraitance: st, comparaison: comparaisonInterneSousTraitance_(it, st), genereLe: now() };
}

// ═══════════════════════════════════════════════════════════════════════════════
// MODULE OPÉRATIONS — planification automatique des tournées, prévision de charge, atelier, retours et reprises
// ═══════════════════════════════════════════════════════════════════════════════

CONFIG.TOURNEE_CIBLE_PAR_CHAUFFEUR = 6;    // livraisons visées par camion pour décider combien de camions mobiliser
CONFIG.TOURNEE_MAX_PAR_CHAUFFEUR   = 10;   // plafond de livraisons par camion et par jour
CONFIG.CAPACITE_JOUR_DEFAUT        = 6;    // livraisons par chauffeur et par jour si l'historique est insuffisant
CONFIG.COEF_ROUTE                  = 1.3;  // distance routière ≈ distance à vol d'oiseau × 1,3
CONFIG.DEPOT_DEFAUT                = { lat: 14.7167, lon: -17.4677 };

// ── Atelier / maintenance ──────────────────────────────────────────────────────

const ATELIER_TYPES = { entretien: "Entretien (vidange, révision)", reparation: "Réparation", pneus: "Pneus", controle_technique: "Visite technique", accident: "Remise en état après accident", autre: "Autre intervention" };
const ATELIER_DEP_CAT = { entretien: "entretien", reparation: "reparation", pneus: "pneus", controle_technique: "autre", accident: "reparation", autre: "autre" };
const COL_ATL = { ID:1, PLAQUE:2, TYPE:3, DESCRIPTION:4, ENTREE:5, SORTIE_PREVUE:6, SORTIE:7, STATUT:8, ATELIER:9, COUT_ESTIME:10, COUT_REEL:11, KM:12, PAR:13, TS:14, DEP_ID:15 };
const ATL_HEADERS = ["ID","Plaque","Type","Description","Entree","SortiePrevue","Sortie","Statut","Atelier","CoutEstime","CoutReel","Km","Par","Ts","DepenseId"];
function atelierSheet_() { return chauffeurFeuille_("INTERVENTIONS_ATELIER", ATL_HEADERS, [2, 5, 6, 7]); }

function atelierVue_(r) {
  const prevue = toIsoDate_(r.SORTIE_PREVUE), auj = dakarJour_();
  return { id: r.ID, plaque: String(r.PLAQUE || "").toUpperCase(), type: r.TYPE, typeLabel: ATELIER_TYPES[r.TYPE] || r.TYPE, description: r.DESCRIPTION || "", entree: toIsoDate_(r.ENTREE), sortiePrevue: prevue || null,
    sortie: toIsoDate_(r.SORTIE) || null, statut: r.STATUT || "en_cours", atelier: r.ATELIER || "", coutEstime: r.COUT_ESTIME === "" ? null : Number(r.COUT_ESTIME), coutReel: r.COUT_REEL === "" ? null : Number(r.COUT_REEL),
    km: r.KM === "" ? null : Number(r.KM), par: r.PAR || "", enRetard: (r.STATUT || "en_cours") === "en_cours" && !!prevue && prevue < auj,
    joursImmobilise: (r.STATUT || "en_cours") === "en_cours" ? Math.max(0, joursEntre_(toIsoDate_(r.ENTREE), auj)) : (toIsoDate_(r.SORTIE) ? Math.max(0, joursEntre_(toIsoDate_(r.ENTREE), toIsoDate_(r.SORTIE))) : null) };
}
/** Plaques immobilisées à l'atelier le jour donné. */
function plaquesEnAtelier_(jour) {
  const out = {};
  rows_(atelierSheet_(), COL_ATL).forEach(function(r) {
    if ((r.STATUT || "en_cours") !== "en_cours") return;
    const entree = toIsoDate_(r.ENTREE), prevue = toIsoDate_(r.SORTIE_PREVUE);
    if (entree && entree > jour) return;
    if (prevue && prevue < jour && prevue >= dakarJour_()) return;   // sortie prévue avant ce jour futur : disponible
    out[String(r.PLAQUE).toUpperCase()] = r.ID;
  });
  return out;
}
function getAtelier(params) {
  flotteAutorise_(params.acteurEmail);
  const toutes = rows_(atelierSheet_(), COL_ATL).map(atelierVue_);
  const ouvertes = toutes.filter(function(x) { return x.statut === "en_cours"; }).sort(function(a, b) { return String(a.sortiePrevue || "9999").localeCompare(String(b.sortiePrevue || "9999")); });
  const faites = toutes.filter(function(x) { return x.statut !== "en_cours"; }).sort(function(a, b) { return String(b.sortie || b.entree).localeCompare(String(a.sortie || a.entree)); }).slice(0, 120);
  const debut = dakarJour_().substring(0, 7) + "-01";
  return { ok: true, ouvertes: ouvertes, terminees: faites, types: ATELIER_TYPES, plaques: plaquesFlotte_(),
    resume: { enCours: ouvertes.length, enRetard: ouvertes.filter(function(x) { return x.enRetard; }).length,
      coutMois: toutes.filter(function(x) { return x.statut === "termine" && x.sortie && x.sortie >= debut; }).reduce(function(a, x) { return a + (x.coutReel || 0); }, 0) } };
}
function majIntervention(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const plaque = String(params.plaque || "").trim().toUpperCase(), type = String(params.type || "");
  if (!plaque) throw new Error("Choisissez le véhicule");
  if (!ATELIER_TYPES[type]) throw new Error("Choisissez le type d'intervention");
  const entree = String(params.entree || dakarJour_()), prevue = String(params.sortiePrevue || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entree)) throw new Error("Date d'entrée invalide");
  if (prevue && (!/^\d{4}-\d{2}-\d{2}$/.test(prevue) || prevue < entree)) throw new Error("La sortie prévue doit être après l'entrée");
  const desc = String(params.description || "").trim();
  if (desc.length < 3) throw new Error("Décrivez l'intervention (ex. vidange + freins avant)");
  const num = function(x) { if (x === undefined || x === "" || x === null) return ""; const n = Number(String(x).replace(/\s/g, "").replace(",", ".")); if (!isFinite(n) || n < 0) throw new Error("Montant invalide"); return Math.round(n); };
  const sh = atelierSheet_(), ex = params.id ? rows_(sh, COL_ATL).find(function(r) { return r.ID === params.id; }) : null;
  if (params.id && !ex) throw new Error("Intervention introuvable");
  if (ex && ex.STATUT !== "en_cours") throw new Error("Cette intervention est déjà terminée");
  const ligne = [ex ? ex.ID : genId(), plaque, type, desc.substring(0, 300), entree, prevue, "", "en_cours", String(params.atelier || "").trim().substring(0, 80), num(params.coutEstime), "", "", u.NOM || u.EMAIL, now(), ""];
  if (ex) sh.getRange(ex._row, 1, 1, ligne.length).setValues([ligne]); else sh.appendRow(ligne);
  const row = ex ? ex._row : sh.getLastRow();
  [[COL_ATL.PLAQUE, plaque], [COL_ATL.ENTREE, entree], [COL_ATL.SORTIE_PREVUE, prevue]].forEach(function(c) { sh.getRange(row, c[0]).setNumberFormat("@").setValue(c[1]); });
  if (!ex) { try { alerteFlotte_("atl_" + ligne[0], "ATELIER", "Véhicule à l'atelier — " + plaque, plaque + " immobilisé : " + ATELIER_TYPES[type] + " (" + desc.substring(0, 120) + ")" + (prevue ? ", sortie prévue le " + prevue.split("-").reverse().join("/") : "") + ". Il ne sera plus proposé dans les tournées.", { page: "#/flotte/atelier", ttl: 21600 }); } catch (e) {} }
  return { ok: true, id: ligne[0] };
}
function cloreIntervention(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const sh = atelierSheet_(), r = rows_(sh, COL_ATL).find(function(x) { return x.ID === params.id; });
  if (!r) throw new Error("Intervention introuvable");
  if ((r.STATUT || "en_cours") !== "en_cours") throw new Error("Cette intervention est déjà terminée");
  if (params.annuler === true || params.annuler === "true") { sh.getRange(r._row, COL_ATL.STATUT).setValue("annule"); return { ok: true }; }
  const sortie = String(params.sortie || dakarJour_());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sortie) || sortie < toIsoDate_(r.ENTREE)) throw new Error("La date de sortie doit être après la date d'entrée");
  const cout = params.coutReel === undefined || params.coutReel === "" ? "" : Math.round(Number(String(params.coutReel).replace(/\s/g, "").replace(",", ".")));
  if (cout !== "" && (!isFinite(cout) || cout < 0)) throw new Error("Montant invalide");
  const km = params.km === undefined || params.km === "" ? "" : Math.round(Number(params.km));
  if (km !== "" && (!isFinite(km) || km <= 0)) throw new Error("Kilométrage invalide");
  let depId = "";
  if (cout !== "" && cout > 0 && params.creerDepense !== false && params.creerDepense !== "false") {
    depId = majDepenseFlotte({ acteurEmail: u.EMAIL, cible: "vehicule", ref: r.PLAQUE, categorie: ATELIER_DEP_CAT[r.TYPE] || "autre", montant: cout, date: sortie, mensuel: false, note: "Atelier : " + String(r.DESCRIPTION).substring(0, 120) }).id;
  }
  sh.getRange(r._row, COL_ATL.SORTIE).setNumberFormat("@").setValue(sortie);
  sh.getRange(r._row, COL_ATL.STATUT).setValue("termine");
  sh.getRange(r._row, COL_ATL.COUT_REEL).setValue(cout);
  sh.getRange(r._row, COL_ATL.KM).setValue(km);
  sh.getRange(r._row, COL_ATL.DEP_ID).setValue(depId);
  if (km !== "" && r.TYPE === "entretien") updateVehiculeFlotte({ acteurEmail: u.EMAIL, plaque: r.PLAQUE, dernierEntretienKm: km, dernierEntretienDate: sortie });
  return { ok: true, depenseCreee: !!depId };
}

// ── Prévision de charge ────────────────────────────────────────────────────────

function dispoChauffeursJour_(jour, enAtelier) {
  return chauffeursCodes_().filter(actifChauffeur_).filter(function(c) { return c.PLAQUE && !enAtelier[String(c.PLAQUE).toUpperCase()]; });
}
function capaciteParChauffeur_() {
  const dep = dakarJour_(Date.now() - 30 * 86400000), parJour = {};
  rows_(misSheet_(), COL_MIS).forEach(function(m) {
    if (m.STATUT !== "livre" || !m.T_LIVRE) return;
    const j = toIsoDate_(new Date(m.T_LIVRE)); if (j < dep) return;
    const k = m.CHAUFFEUR_ID + "|" + j; parJour[k] = (parJour[k] || 0) + 1;
  });
  const v = Object.keys(parJour).map(function(k) { return parJour[k]; });
  if (v.length < 5) return { valeur: CONFIG.CAPACITE_JOUR_DEFAUT, source: "defaut" };
  v.sort(function(a, b) { return a - b; });
  const q = v[Math.floor(v.length * 0.75)];   // 75e percentile : une bonne journée réaliste, pas la moyenne molle
  return { valeur: Math.max(1, q), source: "historique" };
}
function getPrevisionCharge(params) {
  flotteAutorise_(params.acteurEmail);
  const nbJ = Math.min(30, Math.max(3, Number(params.jours) || 14)), auj = dakarJour_();
  const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) { return e.ID && e.MODE_LIVRAISON === "interne" && !e.ARCHIVED_AT; });
  const rdv = rows_(rdvSheet_(), COL_RDV).filter(function(r) { return r.STATUT === "confirme"; }), rdvParExp = {}; rdv.forEach(function(r) { rdvParExp[r.EXP_ID] = r; });
  const cap = capaciteParChauffeur_();
  const jours = [];
  for (let i = 0; i < nbJ; i++) {
    const d = dakarJour_(Date.now() + i * 86400000);
    if (new Date(d + "T12:00:00Z").getUTCDay() === 0) continue;
    const delJ = exps.filter(function(e) { return toIsoDate_(e.DATE_LIVRAISON_PREVUE) === d; });
    const dispo = dispoChauffeursJour_(d, plaquesEnAtelier_(d)), capacite = dispo.length * cap.valeur;
    const prevues = delJ.length, ratio = capacite > 0 ? prevues / capacite : (prevues > 0 ? 9 : 0);
    jours.push({ date: d, prevues: prevues, nonAttribuees: delJ.filter(function(e) { return !e.CHAUFFEUR_FLOTTE_ID; }).length, avecRdv: delJ.filter(function(e) { return !!rdvParExp[e.ID]; }).length,
      chauffeursDispo: dispo.length, capacite: capacite, ratioPct: Math.round(ratio * 100), statut: ratio > 1 ? "surcharge" : ratio > 0.8 ? "tendu" : prevues === 0 ? "vide" : "ok",
      surplus: Math.max(0, prevues - capacite), libre: Math.max(0, capacite - prevues) });
  }
  const sansDate = exps.filter(function(e) { return !toIsoDate_(e.DATE_LIVRAISON_PREVUE) && !e.CHAUFFEUR_FLOTTE_ID && !attenteMotifDe_(e); }).length;
  const reco = [];
  jours.filter(function(j) { return j.statut === "surcharge"; }).forEach(function(j) { reco.push("Le " + j.date.split("-").reverse().join("/") + " : " + j.prevues + " livraisons pour une capacité de " + j.capacite + ". Prévoyez de sous-traiter ou de décaler " + j.surplus + " livraison(s)."); });
  const creux = jours.filter(function(j) { return j.statut !== "surcharge" && j.libre >= Math.max(3, cap.valeur) && j.date > auj; });
  if (creux.length && jours.some(function(j) { return j.statut === "surcharge" || j.statut === "tendu"; })) reco.push("Jours moins chargés où proposer des créneaux aux clients : " + creux.slice(0, 4).map(function(j) { return j.date.split("-").reverse().join("/") + " (" + j.libre + " places)"; }).join(", ") + ".");
  const enAtl = rows_(atelierSheet_(), COL_ATL).filter(function(r) { return (r.STATUT || "en_cours") === "en_cours"; }).length;
  return { ok: true, jours: jours, capaciteParChauffeur: cap.valeur, capaciteSource: cap.source, recommandations: reco, sansDate: sansDate, vehiculesAtelier: enAtl };
}

// ── Planification automatique des tournées ─────────────────────────────────────

const COL_ORD = { DATE:1, EXP_ID:2, CHAUFFEUR_ID:3, RANG:4, TS:5 };
const ORD_HEADERS = ["Date","ExpId","ChauffeurId","Rang","Ts"];
function ordreSheet_() { return chauffeurFeuille_("TOURNEE_ORDRE", ORD_HEADERS, [1]); }
function distKm_(a, b) { return gpsDistM_(a.lat, a.lon, b.lat, b.lon) / 1000 * CONFIG.COEF_ROUTE; }
function depotEstime_() {
  const p = propsF_(), la = parseFloat(p.getProperty("DEPOT_LAT")), lo = parseFloat(p.getProperty("DEPOT_LON"));
  if (isFinite(la) && isFinite(lo)) return { lat: la, lon: lo, source: "reglage" };
  const pts = rows_(misSheet_(), COL_MIS).filter(function(m) { return m.REC_LAT !== "" && m.REC_LON !== ""; }).slice(-200).map(function(m) { return { lat: Number(m.REC_LAT), lon: Number(m.REC_LON) }; }).filter(function(x) { return isFinite(x.lat) && isFinite(x.lon); });
  if (pts.length >= 5) {
    const med = function(a) { a = a.slice().sort(function(x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; };
    return { lat: med(pts.map(function(x) { return x.lat; })), lon: med(pts.map(function(x) { return x.lon; })), source: "historique" };
  }
  return { lat: CONFIG.DEPOT_DEFAUT.lat, lon: CONFIG.DEPOT_DEFAUT.lon, source: "defaut" };
}
/** Ordre de visite : rendez-vous du matin, puis sans contrainte, puis après-midi ; plus proche voisin depuis le dépôt dans chaque groupe. */
function ordonnerStops_(stops, depot) {
  const groupe = function(s) { return s.creneau === "matin" ? 0 : s.creneau === "apres_midi" ? 2 : 1; };
  const sortie = []; let pos = depot;
  [0, 1, 2].forEach(function(g) {
    const reste = stops.filter(function(s) { return groupe(s) === g; });
    while (reste.length) {
      let bi = 0, bd = Infinity;
      reste.forEach(function(s, i) { const d = s.point ? distKm_(pos, s.point) : 0; if (d < bd) { bd = d; bi = i; } });
      const s = reste.splice(bi, 1)[0]; s.kmDepuisPrecedent = s.point ? Math.round(bd * 10) / 10 : null; sortie.push(s); if (s.point) pos = s.point;
    }
  });
  // amélioration 2-opt (tournée fermée depuis et vers le dépôt) quand aucun rendez-vous n'impose d'ordre
  if (sortie.length > 3 && sortie.every(function(s) { return s.point && !s.creneau; })) {
    let meilleur = true, garde = 0;
    while (meilleur && garde++ < 40) {
      meilleur = false;
      for (let i = 0; i < sortie.length - 1; i++) for (let j = i + 1; j < sortie.length; j++) {
        const a = i === 0 ? depot : sortie[i - 1].point, b = sortie[i].point, c = sortie[j].point, d = j === sortie.length - 1 ? depot : sortie[j + 1].point;
        if (distKm_(a, c) + distKm_(b, d) < distKm_(a, b) + distKm_(c, d) - 1e-9) { sortie.splice(i, j - i + 1, ...sortie.slice(i, j + 1).reverse()); meilleur = true; }
      }
    }
    let pos2 = depot; sortie.forEach(function(s) { s.kmDepuisPrecedent = Math.round(distKm_(pos2, s.point) * 10) / 10; pos2 = s.point; });
  }
  return sortie;
}
function kmTournee_(stops, depot) {
  let pos = depot, km = 0;
  stops.forEach(function(s) { if (s.point) { km += distKm_(pos, s.point); pos = s.point; } });
  return Math.round((km + distKm_(pos, depot)) * 10) / 10;
}

function planifier_(params, jour) {
  const exps = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).filter(function(e) { return e.ID && e.MODE_LIVRAISON === "interne" && !e.ARCHIVED_AT && toIsoDate_(e.DATE_LIVRAISON_PREVUE) === jour; });
  const miss = {}; rows_(misSheet_(), COL_MIS).forEach(function(m) { miss[m.EXP_ID] = m; });
  const suivis = {}; sheetToObjects(getSheet("SUIVI_LIVRAISON_INTERNE"), COL_SUIVI_FLOTTE).forEach(function(s) { suivis[s.EXP_ID] = s; });
  const cmds = getCmdsCache(), clients = rows_(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE);
  const rdv = {}; rows_(rdvSheet_(), COL_RDV).forEach(function(r) { if (r.STATUT === "confirme") rdv[r.EXP_ID] = r; });
  const ouvert = function(e) { const m = miss[e.ID], s = suivis[e.ID]; return (!m || m.STATUT === "a_recuperer") && (!s || !s.ETAT || s.ETAT === "en_attente"); };
  const reaff = params.reaffecter === true || params.reaffecter === "true";
  const vue = function(e) { const cm = cmds[e.CMD_ID] || {}, cl = clientInterneParNom_(cm.NOM_CLIENT, clients), r = rdv[e.ID];
    return { expId: e.ID, client: cm.NOM_CLIENT || "", numCmd: e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "", point: pointClient_(cl), creneau: r ? r.CRENEAU : "", urgent: e.URGENT === true || String(e.URGENT).toUpperCase() === "TRUE", chauffeurId: e.CHAUFFEUR_FLOTTE_ID || "" }; };
  const aPlanifier = exps.filter(function(e) { return ouvert(e) && (reaff || !e.CHAUFFEUR_FLOTTE_ID); }).map(vue);
  const figees = exps.filter(function(e) { return !aPlanifier.some(function(x) { return x.expId === e.ID; }) && e.CHAUFFEUR_FLOTTE_ID; }).map(vue);
  const atelier = plaquesEnAtelier_(jour), tousChs = chauffeursCodes_().filter(actifChauffeur_), avert = [];
  const docs = rows_(docSheet_(), COL_DOC).map(function(r) { return docVue_(r, {}); });
  const dispo = tousChs.filter(function(c) {
    const p = String(c.PLAQUE || "").toUpperCase();
    if (!p) { avert.push(c.NOM + " n'a pas de véhicule attribué : non planifié."); return false; }
    if (atelier[p]) { avert.push(c.NOM + " (" + p + ") : véhicule à l'atelier, non planifié."); return false; }
    return true;
  });
  dispo.forEach(function(c) {
    docs.forEach(function(d) { if (d.statut === "expire" && ((d.cible === "chauffeur" && d.ref === c.ID) || (d.cible === "vehicule" && d.ref === String(c.PLAQUE).toUpperCase()))) avert.push(c.NOM + " : " + d.typeLabel + " expiré(e) (" + (d.cible === "vehicule" ? c.PLAQUE : c.NOM) + "). À régulariser avant de rouler."); });
  });
  const depot = depotEstime_();
  const charge = {}; dispo.forEach(function(c) { charge[c.ID] = { c: c, stops: [], fixes: figees.filter(function(x) { return x.chauffeurId === c.ID; }) }; });
  const loc = aPlanifier.filter(function(s) { return s.point; }), sans = aPlanifier.filter(function(s) { return !s.point; });
  const total = aPlanifier.length + figees.length;
  const nbVoulus = Math.min(dispo.length, Math.max(1, Math.ceil(total / CONFIG.TOURNEE_CIBLE_PAR_CHAUFFEUR)));
  // chauffeurs retenus : ceux qui ont déjà des livraisons figées, puis ceux dont la plaque est la plus proche des points
  const retenus = dispo.filter(function(c) { return charge[c.ID].fixes.length; });
  const autres = dispo.filter(function(c) { return !charge[c.ID].fixes.length; });
  const ptsMoy = loc.length ? { lat: loc.reduce(function(a, s) { return a + s.point.lat; }, 0) / loc.length, lon: loc.reduce(function(a, s) { return a + s.point.lon; }, 0) / loc.length } : depot;
  while (retenus.length < nbVoulus && autres.length) retenus.push(autres.shift());
  const ids = retenus.map(function(c) { return c.ID; });
  let erreur = "";
  if (aPlanifier.length && !ids.length) erreur = "Aucun chauffeur disponible ce jour-là (véhicules à l'atelier ou sans véhicule).";
  // centres : centroïde des livraisons figées, sinon points les plus éloignés les uns des autres (farthest-first)
  const centres = {}, pris = [];
  retenus.forEach(function(c) { const f = charge[c.ID].fixes.filter(function(x) { return x.point; }); if (f.length) centres[c.ID] = { lat: f.reduce(function(a, x) { return a + x.point.lat; }, 0) / f.length, lon: f.reduce(function(a, x) { return a + x.point.lon; }, 0) / f.length }; });
  retenus.filter(function(c) { return !centres[c.ID]; }).forEach(function(c) {
    let best = null, bd = -1;
    loc.forEach(function(s) { if (pris.indexOf(s) !== -1) return; const ref = pris.length ? pris : [{ point: depot }]; const d = Math.min.apply(null, ref.map(function(x) { return distKm_(x.point, s.point); })); if (d > bd) { bd = d; best = s; } });
    if (best) { pris.push(best); centres[c.ID] = { lat: best.point.lat, lon: best.point.lon }; } else centres[c.ID] = { lat: ptsMoy.lat, lon: ptsMoy.lon };
  });
  const plafond = Math.min(CONFIG.TOURNEE_MAX_PAR_CHAUFFEUR, Math.max(1, Math.ceil(total / Math.max(1, ids.length)) + 1));
  // affectation : les points les plus « décidés » (écart entre 1er et 2e centre) d'abord, plafond par camion
  const decide = function(s) { const d = ids.map(function(id) { return distKm_(centres[id], s.point); }).sort(function(a, b) { return a - b; }); return (d[1] === undefined ? 0 : d[1] - d[0]); };
  const ordreAff = loc.slice().sort(function(a, b) { return decide(b) - decide(a); });
  if (ids.length) ordreAff.forEach(function(s) {
    const cand = ids.slice().sort(function(a, b) { return distKm_(centres[a], s.point) - distKm_(centres[b], s.point); });
    const ch = cand.find(function(id) { return charge[id].fixes.length + charge[id].stops.length < plafond; }) || cand[0];
    charge[ch].stops.push(s); s.nouveau = true;
  });
  if (ids.length) sans.forEach(function(s) { const ch = ids.slice().sort(function(a, b) { return (charge[a].fixes.length + charge[a].stops.length) - (charge[b].fixes.length + charge[b].stops.length); })[0]; charge[ch].stops.push(s); s.nouveau = true; });
  const tournees = ids.map(function(id) {
    const c = charge[id].c, tous = charge[id].fixes.map(function(x) { x.nouveau = false; return x; }).concat(charge[id].stops);
    const ordre = ordonnerStops_(tous, depot);
    return { chauffeurId: id, nom: c.NOM, plaque: String(c.PLAQUE).toUpperCase(), existantes: charge[id].fixes.length, nouvelles: charge[id].stops.length, kmEstime: kmTournee_(ordre, depot),
      stops: ordre.map(function(s, i) { return { rang: i + 1, expId: s.expId, client: s.client, numCmd: s.numCmd, creneau: s.creneau, urgent: s.urgent, localise: !!s.point, nouveau: !!s.nouveau, chauffeurActuel: s.chauffeurId || "", kmDepuisPrecedent: s.kmDepuisPrecedent === undefined ? null : s.kmDepuisPrecedent }; }) };
  }).filter(function(t) { return t.stops.length; });
  if (sans.length) avert.push(sans.length + " livraison(s) sans position GPS connue : répartie(s) sans optimisation de trajet.");
  let gain = null;
  if (reaff && aPlanifier.some(function(s) { return s.chauffeurId; })) {
    const actuel = {}; exps.filter(ouvert).concat([]).forEach(function(e) { if (e.CHAUFFEUR_FLOTTE_ID) (actuel[e.CHAUFFEUR_FLOTTE_ID] = actuel[e.CHAUFFEUR_FLOTTE_ID] || []).push(vue(e)); });
    const kmAct = Object.keys(actuel).reduce(function(a, k) { return a + kmTournee_(ordonnerStops_(actuel[k], depot), depot); }, 0), kmNouv = tournees.reduce(function(a, t) { return a + t.kmEstime; }, 0);
    gain = { kmActuel: Math.round(kmAct * 10) / 10, kmPropose: Math.round(kmNouv * 10) / 10 };
  }
  return { ok: true, date: jour, reaffecter: reaff, erreur: erreur, tournees: tournees, aPlanifier: aPlanifier.length, deja: figees.length, depot: { lat: depot.lat, lon: depot.lon, source: depot.source }, avertissements: avert, gain: gain,
    kmTotal: Math.round(tournees.reduce(function(a, t) { return a + t.kmEstime; }, 0) * 10) / 10, coefRoute: CONFIG.COEF_ROUTE };
}
function getPlanificationAuto(params) {
  flotteAutorise_(params.acteurEmail);
  const jour = /^\d{4}-\d{2}-\d{2}$/.test(String(params.date || "")) ? params.date : dakarJour_(Date.now() + 86400000);
  return planifier_(params, jour);
}
function appliquerPlanification(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const jour = String(params.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) throw new Error("Date invalide");
  const plan = planifier_(params, jour);   // recalculé côté serveur : on n'applique que ce qui est encore valable
  if (plan.erreur) throw new Error(plan.erreur);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  let nb = 0;
  try {
    const ord = ordreSheet_();
    rows_(ord, COL_ORD).filter(function(r) { return toIsoDate_(r.DATE) === jour; }).reverse().forEach(function(r) { ord.deleteRow(r._row); });
    plan.tournees.forEach(function(t) {
      t.stops.forEach(function(s) {
        if (s.nouveau && s.chauffeurActuel !== t.chauffeurId) { assignChauffeurLivraison({ expId: s.expId, chauffeurId: t.chauffeurId }); nb++; }
        ord.appendRow([jour, s.expId, t.chauffeurId, s.rang, now()]);
        ord.getRange(ord.getLastRow(), COL_ORD.DATE).setNumberFormat("@").setValue(jour);
      });
    });
  } finally { lock.releaseLock(); }
  return { ok: true, affectees: nb, tournees: plan.tournees.length };
}
/** rang (ordre de visite conseillé) d'une livraison pour la journée */
function rangsTournee_(jour, chauffeurId) {
  const r = {}; rows_(ordreSheet_(), COL_ORD).forEach(function(x) { if (toIsoDate_(x.DATE) === jour && x.CHAUFFEUR_ID === chauffeurId) r[x.EXP_ID] = Number(x.RANG); });
  return r;
}

// ── Retours et reprises de marchandise ─────────────────────────────────────────

const RETOUR_TYPES = { retour: "Retour (le client renvoie)", reprise: "Reprise (nous reprenons chez le client)", echange: "Échange" };
const RETOUR_MOTIFS = { abime: "Marchandise abîmée", manquant: "Erreur de quantité", erreur_commande: "Erreur de commande", refus_client: "Refus du client", autre: "Autre motif" };
const RETOUR_STATUTS = { a_planifier: "À planifier", planifie: "Planifié", recupere: "Récupéré", termine: "Clôturé", annule: "Annulé" };
const COL_RET = { ID:1, EXP_ID:2, CLIENT:3, NUM_CMD:4, TYPE:5, MOTIF:6, DESCRIPTION:7, STATUT:8, DATE_PREVUE:9, CHAUFFEUR_ID:10, CHAUFFEUR_NOM:11, ORIGINE:12, REC_ID:13, PAR:14, TS:15, T_RECUPERE:16, FICHIER:17, NOTE_FIN:18, TEL:19 };
const RET_HEADERS = ["ID","ExpId","Client","NumCmd","Type","Motif","Description","Statut","DatePrevue","ChauffeurId","Chauffeur","Origine","ReclamationId","Par","Ts","TRecupere","Fichier","NoteFin","Tel"];
function retourSheet_() { return chauffeurFeuille_("RETOURS_MARCHANDISE", RET_HEADERS, [9, 19]); }
function retourVue_(r) {
  return { id: r.ID, expId: r.EXP_ID, client: r.CLIENT, numCmd: r.NUM_CMD, type: r.TYPE, typeLabel: RETOUR_TYPES[r.TYPE] || r.TYPE, motif: r.MOTIF, motifLabel: RETOUR_MOTIFS[r.MOTIF] || r.MOTIF, description: r.DESCRIPTION || "",
    statut: r.STATUT, statutLabel: RETOUR_STATUTS[r.STATUT] || r.STATUT, datePrevue: toIsoDate_(r.DATE_PREVUE) || null, chauffeurId: r.CHAUFFEUR_ID || "", chauffeur: r.CHAUFFEUR_NOM || "", origine: r.ORIGINE || "manuel", reclamationId: r.REC_ID || "",
    par: r.PAR || "", at: iso_(r.TS), tRecupere: r.T_RECUPERE ? iso_(r.T_RECUPERE) : null, fichier: r.FICHIER || "", noteFin: r.NOTE_FIN || "", telephone: String(r.TEL || "") };
}
function getRetours(params) {
  flotteAutorise_(params.acteurEmail);
  const l = rows_(retourSheet_(), COL_RET).map(retourVue_).sort(function(a, b) { return String(b.at).localeCompare(String(a.at)); });
  const chs = chauffeursCodes_().filter(actifChauffeur_);
  return { ok: true, retours: l.slice(0, 300), ouverts: l.filter(function(x) { return ["a_planifier", "planifie", "recupere"].indexOf(x.statut) !== -1; }).length, types: RETOUR_TYPES, motifs: RETOUR_MOTIFS, statuts: RETOUR_STATUTS,
    chauffeurs: chs.map(function(c) { return { id: c.ID, nom: c.NOM }; }) };
}
function creerRetour(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const type = String(params.type || ""), motif = String(params.motif || ""), desc = String(params.description || "").trim();
  if (!RETOUR_TYPES[type]) throw new Error("Choisissez le type (retour, reprise, échange)");
  if (!RETOUR_MOTIFS[motif]) throw new Error("Choisissez le motif");
  if (desc.length < 5) throw new Error("Décrivez la marchandise concernée (références, quantités)");
  let client = String(params.client || "").trim(), numCmd = "", expId = String(params.expId || ""), tel = "";
  if (expId) {
    const e = sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(x) { return x.ID === expId; });
    if (!e) throw new Error("Livraison introuvable");
    const cm = getCmdsCache()[e.CMD_ID] || {}; client = cm.NOM_CLIENT || client; numCmd = e.NUM_CMD_NAV_LOCAL || cm.NUM_CMD_NAV || "";
    const cl = clientInterneParNom_(client, rows_(getSheet("CLIENTS_LIVRAISON_INTERNE"), COL_CLIENTS_INTERNE)); tel = cl ? String(cl.TELEPHONE || "") : "";
  }
  if (!client) throw new Error("Indiquez le client ou choisissez la livraison concernée");
  const id = genId(), sh = retourSheet_();
  sh.appendRow([id, expId, client, numCmd, type, motif, desc.substring(0, 500), "a_planifier", "", "", "", params.reclamationId ? "reclamation" : "manuel", String(params.reclamationId || ""), u.NOM || u.EMAIL, now(), "", "", "", tel]);
  sh.getRange(sh.getLastRow(), COL_RET.TEL).setNumberFormat("@").setValue(tel);
  if (params.reclamationId) {
    try { const rs = recSheet_(), r = rows_(rs, COL_REC).find(function(x) { return x.ID === params.reclamationId; }); if (r) { if (r.STATUT === "nouvelle") rs.getRange(r._row, COL_REC.STATUT).setValue("en_cours"); rs.getRange(r._row, COL_REC.SUITE).setValue((r.SUITE ? r.SUITE + "\n" : "") + Utilities.formatDate(new Date(), "Africa/Dakar", "dd/MM HH:mm") + " — " + (u.NOM || u.EMAIL) + " : " + RETOUR_TYPES[type] + " enregistré(e)."); } } catch (e) { console.error("lien réclamation : " + e.message); }
  }
  return { ok: true, id: id };
}
function planifierRetour(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const sh = retourSheet_(), r = rows_(sh, COL_RET).find(function(x) { return x.ID === params.id; });
  if (!r) throw new Error("Retour introuvable");
  if (["a_planifier", "planifie"].indexOf(r.STATUT) === -1) throw new Error("Ce retour n'est plus planifiable");
  const ch = chauffeursCodes_().find(function(c) { return c.ID === params.chauffeurId; });
  if (!ch) throw new Error("Choisissez le chauffeur");
  const date = String(params.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < dakarJour_()) throw new Error("Choisissez une date à partir d'aujourd'hui");
  sh.getRange(r._row, COL_RET.STATUT).setValue("planifie");
  sh.getRange(r._row, COL_RET.DATE_PREVUE).setNumberFormat("@").setValue(date);
  sh.getRange(r._row, COL_RET.CHAUFFEUR_ID).setValue(ch.ID);
  sh.getRange(r._row, COL_RET.CHAUFFEUR_NOM).setValue(ch.NOM);
  try { alerteFlotte_("ret_" + r.ID + "_" + date + ch.ID, "RETOUR", "Retour à récupérer — " + r.CLIENT, ch.NOM + " doit récupérer le " + date.split("-").reverse().join("/") + " chez " + r.CLIENT + " : " + String(r.DESCRIPTION).substring(0, 160), { chauffeurId: ch.ID, expId: r.EXP_ID, page: "#/flotte/retours", ttl: 21600 }); } catch (e) {}
  return { ok: true };
}
function majStatutRetour(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const sh = retourSheet_(), r = rows_(sh, COL_RET).find(function(x) { return x.ID === params.id; });
  if (!r) throw new Error("Retour introuvable");
  const st = String(params.statut || "");
  if (["termine", "annule"].indexOf(st) === -1) throw new Error("Statut inconnu");
  if (st === "termine" && r.STATUT !== "recupere") throw new Error("Le retour doit d'abord être récupéré par le chauffeur");
  sh.getRange(r._row, COL_RET.STATUT).setValue(st);
  if (params.note) sh.getRange(r._row, COL_RET.NOTE_FIN).setValue(String(params.note).trim().substring(0, 300));
  return { ok: true };
}
/** Côté chauffeur : retours à récupérer aujourd'hui (ou en retard). */
function retoursChauffeur_(ch) {
  const auj = dakarJour_();
  return rows_(retourSheet_(), COL_RET).filter(function(r) { return r.STATUT === "planifie" && r.CHAUFFEUR_ID === ch.ID && toIsoDate_(r.DATE_PREVUE) <= auj; }).map(retourVue_);
}
function chauffeurRetourFait(params) {
  const c = chauffeurDe_(params);
  const sh = retourSheet_(), r = rows_(sh, COL_RET).find(function(x) { return x.ID === params.id; });
  if (!r || r.CHAUFFEUR_ID !== c.ch.ID) throw new Error("Ce retour ne vous est pas attribué");
  if (r.STATUT !== "planifie") throw new Error("Ce retour est déjà traité");
  let fichier = "";
  if (params.photo) fichier = photoFlotteSave_("RETOURS", "CLIENTS", "RET:" + r.ID, "retour", params.photo, "retour_" + r.ID, c.u);
  sh.getRange(r._row, COL_RET.STATUT).setValue("recupere");
  sh.getRange(r._row, COL_RET.T_RECUPERE).setValue(now());
  sh.getRange(r._row, COL_RET.FICHIER).setValue(fichier);
  if (params.commentaire) sh.getRange(r._row, COL_RET.NOTE_FIN).setValue(String(params.commentaire).trim().substring(0, 300));
  try { alerteFlotte_("retok_" + r.ID, "RETOUR", "Retour récupéré — " + r.CLIENT, c.ch.NOM + " a récupéré la marchandise chez " + r.CLIENT + (params.commentaire ? " (« " + String(params.commentaire).substring(0, 120) + " »)" : "") + ".", { chauffeurId: c.ch.ID, expId: r.EXP_ID, page: "#/flotte/retours", ttl: 21600 }); } catch (e) {}
  return { ok: true };
}

// ═══════════════════════════════════════════════════════════════════════════════
// SESSIONS SÉCURISÉES — jeton signé (HMAC) émis à la connexion, exigé sur chaque appel
// ═══════════════════════════════════════════════════════════════════════════════
// Le jeton contient l'email, le rôle et l'expiration ; il est signé avec un secret propre au script
// (propriété SESSION_SECRET, créée automatiquement). L'identité de l'acteur vient du jeton, jamais du navigateur.
// Interrupteur de secours : propriété de script SESSIONS = "off" désactive l'obligation (à ne pas laisser).

const SESSION_HEURES_PIN = 14 * 24;   // postes à code PIN (garde, showroom, chauffeur) : appareils dédiés
const SESSION_HEURES = 3 * 24;        // comptes Google
// ═══════════════════════════════════════════════════════════════════════════════
// RESPONSABLE DES CHAUFFEURS — deux niveaux de visibilité
//   « complet » : toutes les vues de la flotte interne (comportement d'origine, par défaut) ;
//   « simple »  : planning (Kanban d'attribution) et calendrier seulement, plus les vues que l'administrateur ajoute.
// Le niveau est un réglage du compte (colonne NiveauFlotte de UTILISATEURS). La liste des vues du niveau simple est
// réglée par l'administrateur (propriété de script FLOTTE_VUES_SIMPLE). Les écrans sont masqués dans le menu ET les
// actions serveur correspondantes sont refusées (voir authentifierRequete_).
// ═══════════════════════════════════════════════════════════════════════════════

/** Vues de la flotte interne et actions serveur dont chacune a besoin. (Sécurité & sauvegardes : réservée à l'administrateur.) */
const FLOTTE_VUES = {
  "/flotte/attribuer": ["assignChauffeurLivraison", "getChauffeursFlotte", "getLivraisonsFlotte"],
  "/flotte/planning": ["assignChauffeurLivraison", "getChauffeursFlotte", "getLivraisonsFlotte", "programmerLivraison", "replanifierLivraison", "updateSuiviLivraison"],
  "/flotte/planifiees": ["getLivraisonsFlotte"],
  "/flotte/aujourdhui": ["assignChauffeurLivraison", "getChauffeursFlotte", "getLivraisonsFlotte", "programmerLivraison", "replanifierLivraison", "updateSuiviLivraison"],
  "/flotte/en-attente": ["assignChauffeurLivraison", "getChauffeursFlotte", "getLivraisonsFlotte", "programmerLivraison", "replanifierLivraison", "updateSuiviLivraison"],
  "/flotte/effectuees": ["getLivraisonsFlotte"],
  "/flotte/non-conformites": ["getLivraisonsFlotte"],
  "/flotte/carte": ["getAlertesFlotte", "getConfigGps", "getFlotteLive"],
  "/flotte/trajets": ["confirmerPointClient", "getChauffeursFlotte", "getPreuveFichier", "getPreuveLivraison", "getTrajetChauffeur", "regenererBonLivraison", "revoquerLienSuivi"],
  "/flotte/chauffeurs-kpi": ["getKpiChauffeurs"],
  "/flotte/vehicules": ["getControlesVehicules", "getPreuveFichier", "getVehiculesFlotte", "updateVehiculeFlotte"],
  "/flotte/chargements": ["flotteChargement", "getChargements", "getChauffeursFlotte", "getPreuveFichier", "supprimerChargement"],
  "/flotte/accidents": ["getAccidents", "getPreuveFichier", "majAccident"],
  "/flotte/documents": ["getDocumentsFlotte", "getPreuveFichier", "majDocumentFlotte", "supprimerDocumentFlotte"],
  "/flotte/carburant": ["getAnomaliesCarburant"],
  "/flotte/rendez-vous": ["annulerRdv", "creerLienRdv", "getRendezVous"],
  "/flotte/reclamations": ["getPreuveFichier", "getReclamations", "majReclamation"],
  "/flotte/messages": ["envoyerNotificationTest", "getNotificationsClient", "getParamsNotifications", "setParamsNotifications"],
  "/flotte/planification": ["appliquerPlanification", "getPlanificationAuto", "getPrevisionCharge"],
  "/flotte/atelier": ["cloreIntervention", "getAtelier", "majIntervention"],
  "/flotte/retours": ["creerRetour", "getPreuveFichier", "getRetours", "majStatutRetour", "planifierRetour"],
  "/flotte/pilotage": ["getPilotage"],
  "/flotte/depenses": ["getDepensesFlotte", "majDepenseFlotte", "supprimerDepenseFlotte"],
  "/flotte/export": ["getExportMensuel"],
  "/flotte/rapport": ["envoyerRapportQuotidien", "getParamsRapport", "getRapportQuotidien", "setParamsRapport"],
  "/flotte/kpi": ["getKpiFlotte"],
  "/flotte/import-nav": ["importNavConfirmation"],
  "/flotte/referentiels": ["addChauffeurFlotte", "addClientInterne", "addMotifFlotte", "clearFlotteDemo", "deleteChauffeurFlotte", "deleteClientInterne", "deleteMotifFlotte", "getChauffeursFlotte", "getClientsInterne", "getConfigGps", "getEtatModuleChauffeur", "getMotifsFlotte", "initialiserModuleChauffeur", "seedFlotteDemo", "updateChauffeurFlotte", "updateClientInterne", "updateMotifFlotte"],
};
const FLOTTE_VUES_SIMPLE_DEFAUT = ["/flotte/planning", "/flotte/planifiees"];
const FLOTTE_VUES_SIMPLE_FIXES  = ["/flotte/attribuer", "/flotte/planning"];   // la vue mobile d'attribution et le Kanban ne peuvent pas être retirés
const FLOTTE_ACTIONS_SIMPLE_BASE = ["getMonAccesFlotte"];

function niveauFlotteDe_(u) {
  return u && u.ROLE === "chef_flotte" && String(u.NIVEAU_FLOTTE || "").trim().toLowerCase() === "simple" ? "simple" : "complet";
}
/** Vues autorisées au niveau simple : réglage de l'administrateur, nettoyé, avec les vues fixes. */
function vuesFlotteSimple_() {
  let l = null;
  try { l = JSON.parse(propsF_().getProperty("FLOTTE_VUES_SIMPLE") || "null"); } catch (e) { l = null; }
  if (!Array.isArray(l)) l = FLOTTE_VUES_SIMPLE_DEFAUT.slice();
  return FLOTTE_VUES_SIMPLE_FIXES.concat(l).filter(function(v, i, a) { return FLOTTE_VUES[v] && a.indexOf(v) === i; });
}
function actionsFlotteSimple_(vues) {
  const out = FLOTTE_ACTIONS_SIMPLE_BASE.slice();
  (vues || vuesFlotteSimple_()).forEach(function(v) { (FLOTTE_VUES[v] || []).forEach(function(a) { if (out.indexOf(a) === -1) out.push(a); }); });
  return out;
}
function accesFlotteDe_(u) {
  const niveau = niveauFlotteDe_(u);
  return { niveau: niveau, vues: niveau === "simple" ? vuesFlotteSimple_() : null };
}

/** Niveau et vues du compte connecté (le site s'en sert pour construire le menu). */
function getMonAccesFlotte(params) {
  const u = ncUser_(params.acteurEmail);
  const a = accesFlotteDe_(u);
  a.superviseurFlotte = estSuperviseurFlotte_(u);   // commercial avec l'accès « supervision flotte »
  return a;
}
function estSuperviseurFlotte_(u) {
  const v = String(u.SUPERVISEUR_FLOTTE).toUpperCase();
  return u.SUPERVISEUR_FLOTTE === true || v === "TRUE" || v === "VRAI";
}
function getVuesFlotteSimple() {
  return { ok: true, vues: vuesFlotteSimple_(), defaut: FLOTTE_VUES_SIMPLE_DEFAUT, fixes: FLOTTE_VUES_SIMPLE_FIXES, catalogue: Object.keys(FLOTTE_VUES) };
}
function setVuesFlotteSimple(params) {
  let l = params.vues;
  if (typeof l === "string") { try { l = JSON.parse(l); } catch (e) { l = String(l).split(","); } }
  if (!Array.isArray(l)) throw new Error("Liste de vues requise");
  const inconnues = l.filter(function(v) { return !FLOTTE_VUES[v]; });
  if (inconnues.length) throw new Error("Vue inconnue : " + inconnues.join(", "));
  const propre = FLOTTE_VUES_SIMPLE_FIXES.concat(l).filter(function(v, i, a) { return a.indexOf(v) === i; });
  propsF_().setProperty("FLOTTE_VUES_SIMPLE", JSON.stringify(propre));
  return { ok: true, vues: propre };
}

const ACTIONS_PUBLIQUES = ["googleLogin", "pinLogin", "getFilialesPubliques", "getSitesFiliale", "gps", "getSuiviClient", "avisClient", "getRdvClient", "choisirRdv", "reclamationClient"];
const ACTIONS_ROLES = {
  getAllUtilisateurs: ["admin"], addUser: ["admin"], updateUser: ["admin"], deleteUser: ["admin"], hardDeleteUser: ["admin"],
  seedFlotteDemo: ["admin"], clearFlotteDemo: ["admin"], initSheets: ["admin"], testWebhook: ["admin"],
  getJournalModifs: ["admin"], getSauvegardes: ["admin"], creerSauvegarde: ["admin"], getSauvegardeApercu: ["admin"], restaurerSauvegarde: ["admin"], setParamsPush: ["admin"], testerPush: ["admin"],
  getParamsPush: ["admin", "chef_flotte"],
  getVuesFlotteSimple: ["admin"], setVuesFlotteSimple: ["admin"],
  setMagasinsFiliale: ["admin"], getFilialesAdmin: ["admin"], creerFiliale: ["admin"], modifierFiliale: ["admin"], basculerFiliale: ["admin"],
  addMotifRetard: ["admin", "coordinateur"], updateMotifRetard: ["admin", "coordinateur"], deleteMotifRetard: ["admin", "coordinateur"],
};
const PARAMS_IDENTITE = ["controleurEmail", "commercialEmail", "parEmail", "respEmail"];

function sessionSecret_() {
  const p = propsF_();
  let s = p.getProperty("SESSION_SECRET");
  if (!s) {
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try { s = p.getProperty("SESSION_SECRET"); if (!s) { s = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid(); p.setProperty("SESSION_SECRET", s); } } finally { lock.releaseLock(); }
  }
  return s;
}
function sessionSigner_(b64) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(b64, sessionSecret_())); }

function sessionCreer_(email, role, pin) {
  const x = Date.now() + (pin ? SESSION_HEURES_PIN : SESSION_HEURES) * 3600000;
  const b64 = Utilities.base64EncodeWebSafe(JSON.stringify({ e: String(email).toLowerCase(), r: role, x: x, f: FILIALE_ID_ }));
  return b64 + "." + sessionSigner_(b64);
}
function sessionLire_(token) {
  const t = String(token || ""), i = t.indexOf(".");
  if (i < 1) return null;
  const b64 = t.substring(0, i), sig = t.substring(i + 1), attendu = sessionSigner_(b64);
  if (sig.length !== attendu.length) return null;
  let diff = 0; for (let k = 0; k < sig.length; k++) diff |= sig.charCodeAt(k) ^ attendu.charCodeAt(k);
  if (diff !== 0) return null;
  try {
    const p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b64)).getDataAsString());
    return p && p.e && p.x > Date.now() ? p : null;
  } catch (e) { return null; }
}
function sessionUtilisateur_(email) {
  const cache = cacheF_(), k = "su_" + email;
  let c = null; try { c = JSON.parse(cache.get(k) || "null"); } catch (e) {}
  if (c) return c;
  const u = rows_(getSheet("UTILISATEURS"), COL_USR).find(function(x) { return x.EMAIL && String(x.EMAIL).toLowerCase() === email; });
  c = u ? { actif: u.ACTIF === true || String(u.ACTIF).toUpperCase() === "TRUE", role: u.ROLE === "controleur" ? "coordinateur" : u.ROLE, nom: u.NOM, niveau: niveauFlotteDe_(u) } : { actif: false, role: "", nom: "", niveau: "complet" };
  cache.put(k, JSON.stringify(c), 60);
  return c;
}
/** Ajoute le jeton à une réponse de connexion réussie. */
function avecJeton_(res) {
  if (res && !res.error && res.email && res.role) {
    res.token = sessionCreer_(res.email, res.role, !!res.pinAuth);
    res.filiale = FILIALE_ID_; res.filialeNom = filialeCourante_().nom;
    if (res.role === "admin") res.adminGroupe = estAdminGroupe_(res.email);
  }
  return res;
}

/** Raison lisible d'un jeton refusé (pour le journal et le message affiché à l'utilisateur). */
function sessionRaison_(token) {
  const t = String(token || "");
  if (!t) return "jeton absent";
  const i = t.indexOf(".");
  if (i < 1) return "jeton mal formé";
  const b64 = t.substring(0, i), sig = t.substring(i + 1);
  if (sig !== sessionSigner_(b64)) return "signature invalide";
  try {
    const p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b64)).getDataAsString());
    return p && p.x > Date.now() ? "jeton valide" : "jeton expiré";
  } catch (e) { return "jeton illisible"; }
}
function sessionJournaliser_(raison, action, params, role) {
  try {
    const cache = cacheF_(), cle = "sr_" + raison + "_" + String(params.acteurEmail || "").toLowerCase();
    if (cache.get(cle)) return;                       // une ligne par raison et par personne et par minute
    cache.put(cle, "1", 60);
    chauffeurFeuille_("SESSIONS_REFUS", ["Ts", "Raison", "Action", "ActeurEmailDeclare", "Role", "LongueurJeton"])
      .appendRow([now(), raison, action, String(params.acteurEmail || ""), role || "", String(params.token || "").length]);
  } catch (e) { console.error("journal sessions : " + e.message); }
}

/**
 * Contrôle d'accès de chaque appel. Impose l'identité (acteurEmail / acteurNom) à partir du jeton.
 * Mode (propriété de script SESSIONS) : « strict » = jeton obligatoire ; « off » = aucun contrôle ;
 * tout autre cas (défaut actuel) = « souple » : un jeton valide impose l'identité, un jeton refusé est journalisé
 * (feuille SESSIONS_REFUS) mais l'appel n'est pas bloqué.
 */
function authentifierRequete_(action, params) {
  if (ACTIONS_PUBLIQUES.indexOf(action) !== -1) return null;
  const mode = String(propsF_().getProperty("SESSIONS") || "souple").toLowerCase();
  if (mode === "off") return null;
  const strict = mode === "strict";
  const refuser = function(raison, role) {
    sessionJournaliser_(raison, action, params, role);
    if (strict) throw new Error("SESSION_EXPIREE : session expirée ou absente, reconnectez-vous (" + raison + ")");
    return null;
  };
  const p = sessionLire_(params.token);
  if (!p) return refuser(sessionRaison_(params.token));
  setFiliale_(p.f || FILIALE_PRINCIPALE);   // la filiale du jeton l'emporte sur le paramètre de la requête
  const u = sessionUtilisateur_(p.e);
  if (!u.actif) return refuser("compte introuvable ou désactivé", u.role);
  const autorises = ACTIONS_ROLES[action] || (/^admin[A-Z]/.test(action) ? ["admin"] : null);
  if (autorises && autorises.indexOf(u.role) === -1) throw new Error("Action réservée : " + autorises.join(" / "));
  // Responsable des chauffeurs en visibilité simple : seules les actions des vues autorisées passent
  if (u.role === "chef_flotte" && u.niveau === "simple" && actionsFlotteSimple_().indexOf(action) === -1) {
    throw new Error("Cette fonction n'est pas disponible avec votre niveau de visibilité. Contactez l'administrateur.");
  }
  params.acteurEmail = p.e;
  if (u.nom) params.acteurNom = u.nom;
  if (u.role !== "admin" && u.role !== "coordinateur") PARAMS_IDENTITE.forEach(function(k) { if (params[k] !== undefined && params[k] !== "") params[k] = p.e; });
  if (u.role !== "admin" && u.role !== "coordinateur" && u.nom && params.commercialNom !== undefined) params.commercialNom = u.nom;
  delete params.token;
  return { email: p.e, role: u.role };
}

/**
 * À LANCER UNE SEULE FOIS dans l'éditeur Apps Script (bouton Exécuter) après la mise à jour :
 * Google affiche l'écran d'autorisation pour toutes les fonctions du module chauffeur
 * (tâches automatiques, Google Maps, Drive, classeur ; l'envoi d'e-mails est déjà autorisé). Ensuite tout se pilote depuis le site.
 */
function autoriserModuleChauffeur() {
  const resultats = [];
  const essai = function(nom, f) { try { f(); resultats.push("OK   " + nom); } catch (e) { resultats.push("ECHEC " + nom + " : " + e.message); } };
  essai("Classeur", function() { SpreadsheetApp.openById(ssId_()).getName(); });
  essai("Drive", function() { DriveApp.getRootFolder().getName(); });
  essai("Tâches automatiques", function() { ScriptApp.getProjectTriggers(); });
  essai("Google Maps", function() { Maps.newDirectionFinder().setOrigin(14.6928, -17.4467).setDestination(14.7167, -17.4677).setMode(Maps.DirectionFinder.Mode.DRIVING).getDirections(); });
  console.log(resultats.join("\n"));
  return resultats;
}

// ═══════════════════════════════════════════════════════════════════════════════════════
//  MODULE SÉCURITÉ : journal des modifications, sauvegardes / restauration, alertes téléphone
// ═══════════════════════════════════════════════════════════════════════════════════════

CONFIG.JOURNAL_MAX_LIGNES = 30000;   // au-delà, les 5 000 plus anciennes lignes sont supprimées (chaque nuit)
CONFIG.COPIES_MANUELLES_GARDER = 10;

// ── Journal des modifications (qui a fait quoi, quand) ───────────────────────────────

const COL_JMOD = { TS:1, EMAIL:2, NOM:3, ROLE:4, ACTION:5, LIBELLE:6, CIBLE:7, DETAIL:8 };
const JOURNAL_ACTIONS = {
  addUser: "Utilisateur créé", updateUser: "Utilisateur modifié", deleteUser: "Utilisateur désactivé", hardDeleteUser: "Utilisateur supprimé définitivement",
  addMotifRetard: "Motif de retard ajouté", updateMotifRetard: "Motif de retard modifié", deleteMotifRetard: "Motif de retard supprimé",
  addChauffeurFlotte: "Chauffeur ajouté", updateChauffeurFlotte: "Chauffeur modifié", deleteChauffeurFlotte: "Chauffeur supprimé",
  addClientInterne: "Client ajouté", updateClientInterne: "Client modifié", deleteClientInterne: "Client supprimé",
  addMotifFlotte: "Motif flotte ajouté", updateMotifFlotte: "Motif flotte modifié", deleteMotifFlotte: "Motif flotte supprimé",
  updateVehiculeFlotte: "Véhicule modifié", updateSuiviLivraison: "Suivi de livraison modifié", replanifierLivraison: "Livraison replanifiée", programmerLivraison: "Livraison programmée (fin d'attente)", setVuesFlotteSimple: "Vues du profil simple (responsable chauffeurs) modifiées",
  setMagasinsFiliale: "Magasins de la filiale modifiés", creerFiliale: "Filiale créée", modifierFiliale: "Filiale modifiée", basculerFiliale: "Changement de filiale",
  archiveExpeditions: "Expéditions archivées", unarchiveExpeditions: "Expéditions désarchivées", regulariserSorties: "Sorties régularisées",
  annulerEtapeExpedition: "Étape d'expédition annulée", transfererEntree: "Entrée transférée", corrigerEntree: "Entrée corrigée",
  creerNonConformite: "Non-conformité créée", decisionNonConformite: "Décision sur une non-conformité", validerJustif: "Justification validée", contredireJustif: "Justification contredite",
  supprimerChargement: "Chargement supprimé", majAccident: "Accident mis à jour", majDocumentFlotte: "Document de flotte modifié", supprimerDocumentFlotte: "Document de flotte supprimé",
  majDepenseFlotte: "Dépense enregistrée", supprimerDepenseFlotte: "Dépense supprimée", majIntervention: "Intervention atelier enregistrée", cloreIntervention: "Intervention atelier clôturée",
  appliquerPlanification: "Planification appliquée", creerRetour: "Retour créé", planifierRetour: "Retour planifié", majStatutRetour: "Retour clôturé ou annulé",
  majReclamation: "Réclamation traitée", annulerRdv: "Rendez-vous annulé", revoquerLienSuivi: "Lien de suivi révoqué",
  setParamsNotifications: "Réglages des messages clients", setParamsRapport: "Destinataires du rapport", setParamsPush: "Réglages des alertes téléphone",
  adminSupprimerLignes: "Lignes supprimées (administration)", nettoyerLivraisonsInternes: "Anciennes livraisons internes mises à la corbeille", setPurgeInternesAuto: "Nettoyage automatique des livraisons internes (réglage)", adminRestaurer: "Corbeille : restauration", adminViderCorbeille: "Corbeille vidée", adminRecalculerTempsService: "Temps de service recalculés",
  importNavConfirmation: "Import de confirmations NAV", synchroniserIris: "Synchronisation IRIS (heures de départ)", initialiserModuleChauffeur: "Module chauffeur initialisé", creerSauvegarde: "Sauvegarde manuelle", restaurerSauvegarde: "Restauration d'une feuille",
  seedFlotteDemo: "Données de démonstration chargées", clearFlotteDemo: "Données de démonstration effacées", initSheets: "Feuilles initialisées",
};
const JOURNAL_SECRET_RE = /token|pin|pass|mdp|secret|photo|signature|fichier|base64|image|twilio|webhook|topic|cle$|key$|^data/i;

function journalSheet_() { return chauffeurFeuille_("JOURNAL_MODIFS", ["Ts", "Email", "Nom", "Role", "Action", "Libelle", "Cible", "Detail"], [1]); }

function journalCible_(p) {
  const ks = ["id", "expId", "plaque", "chauffeurId", "email", "userEmail", "numCmd", "nom", "feuille"];
  for (let i = 0; i < ks.length; i++) {
    const v = p[ks[i]];
    if (v !== undefined && v !== null && v !== "") return String(Array.isArray(v) ? v.slice(0, 3).join(", ") + (v.length > 3 ? "…" : "") : v).substring(0, 80);
  }
  if (Array.isArray(p.expIds) && p.expIds.length) return p.expIds.slice(0, 3).join(", ") + (p.expIds.length > 3 ? " (+" + (p.expIds.length - 3) + ")" : "");
  return "";
}
function journalDetail_(p) {
  const out = [];
  Object.keys(p).forEach(function(k) {
    if (k === "action" || k === "acteurEmail" || k === "acteurNom" || JOURNAL_SECRET_RE.test(k)) return;
    let v = p[k];
    if (v === undefined || v === null || v === "") return;
    if (typeof v === "object") { try { v = JSON.stringify(v); } catch (e) { v = "[objet]"; } }
    v = String(v).replace(/\s+/g, " ");
    if (v.length > 90) v = v.substring(0, 90) + "…";
    out.push(k + " = " + v);
  });
  return out.join(" ; ").substring(0, 400);
}
/** Appelée après chaque action réussie : n'enregistre que les modifications importantes (JOURNAL_ACTIONS). Ne bloque jamais l'action. */
function journaliserModif_(action, params, auth) {
  try {
    if (!JOURNAL_ACTIONS[action]) return;
    const email = String((auth && auth.email) || params.acteurEmail || "");
    journalSheet_().appendRow([now(), email, String(params.acteurNom || ""), (auth && auth.role) || "", action, JOURNAL_ACTIONS[action], journalCible_(params), journalDetail_(params)]);
  } catch (e) { console.error("journal modifs : " + e.message); }
}
function journalPurger_() {
  const sh = journalSheet_(), n = sh.getLastRow() - 1;
  if (n > CONFIG.JOURNAL_MAX_LIGNES) sh.deleteRows(2, 5000);
}

function getJournalModifs(params) {
  const u = ncUser_(params.acteurEmail);
  if (u.ROLE !== "admin") throw new Error("Réservé à l'administrateur");
  const sh = journalSheet_();
  const total = Math.max(sh.getLastRow() - 1, 0);
  const lus = Math.min(total, 4000);
  const v = lus ? sh.getRange(sh.getLastRow() - lus + 1, 1, lus, 8).getValues() : [];
  const d0 = String(params.dateDebut || ""), d1 = String(params.dateFin || ""), em = String(params.email || "").toLowerCase(), ac = String(params.filtreAction || ""), q = String(params.q || "").toLowerCase();
  const vus = {}, utilisateurs = {}, actions = {};
  const lignes = [];
  for (let i = v.length - 1; i >= 0; i--) {
    const r = v[i], ts = iso_(r[0]) || String(r[0]);
    const jour = dakarJour_(Date.parse(ts));
    const email = String(r[1]).toLowerCase();
    utilisateurs[email] = r[2] || email; actions[r[4]] = r[5];
    if ((d0 && jour < d0) || (d1 && jour > d1) || (em && email !== em) || (ac && r[4] !== ac)) continue;
    if (q && (String(r[5]) + " " + r[6] + " " + r[7] + " " + r[2]).toLowerCase().indexOf(q) === -1) continue;
    if (lignes.length < 500) lignes.push({ at: ts, email: r[1], nom: r[2], role: r[3], action: r[4], libelle: r[5], cible: r[6], detail: r[7] });
  }
  return { ok: true, lignes: lignes, total: total, tronque: total > lus, utilisateurs: Object.keys(utilisateurs).map(function(e) { return { email: e, nom: utilisateurs[e] }; }),
    actions: Object.keys(actions).map(function(a) { return { action: a, libelle: actions[a] }; }) };
}

// ── Sauvegardes et restauration ──────────────────────────────────────────────────────

const PREFIXE_SAUV_AUTO = "DMC Livraisons — sauvegarde ";
const PREFIXE_SAUV_MANUELLE = "DMC Livraisons — copie manuelle ";
const PREFIXE_SAUV_AVANT = "DMC Livraisons — avant restauration ";

function sauvegardesDossier_() { return sousDossier_(getPhotosRootFolder_(), "SAUVEGARDES"); }
function sauvegardeType_(nom) { return nom.indexOf(PREFIXE_SAUV_AUTO) === 0 ? "auto" : nom.indexOf(PREFIXE_SAUV_MANUELLE) === 0 ? "manuelle" : nom.indexOf(PREFIXE_SAUV_AVANT) === 0 ? "avant_restauration" : ""; }
function sauvegardesListe_() {
  const it = sauvegardesDossier_().getFiles(), l = [];
  while (it.hasNext()) {
    const f = it.next(), nom = f.getName(), type = sauvegardeType_(nom);
    if (type) l.push({ id: f.getId(), nom: nom, type: type, at: f.getDateCreated().toISOString(), url: f.getUrl() });
  }
  l.sort(function(a, b) { return b.at.localeCompare(a.at); });
  return l;
}
function sauvegardeAdmin_(params) {
  const u = ncUser_(params.acteurEmail);
  if (u.ROLE !== "admin") throw new Error("Réservé à l'administrateur");
  return u;
}
function getSauvegardes(params) {
  sauvegardeAdmin_(params);
  const liste = sauvegardesListe_();
  const decl = ScriptApp.getProjectTriggers().some(function(t) { return t.getHandlerFunction() === "sauvegardeQuotidienne"; });
  return { ok: true, sauvegardes: liste.slice(0, 60), garder: CONFIG.SAUVEGARDES_GARDER, quotidienneActive: decl, derniereAuto: (liste.filter(function(s) { return s.type === "auto"; })[0] || {}).at || null };
}
function copieSauvegarde_(prefixe, suffixe) {
  const h = Utilities.formatDate(new Date(), "Africa/Dakar", "yyyy-MM-dd HH'h'mm");
  const nom = prefixe + h + (suffixe || "");
  const f = DriveApp.getFileById(ssId_()).makeCopy(nom, sauvegardesDossier_());
  // on ne garde qu'un nombre raisonnable de copies manuelles / d'avant restauration
  [PREFIXE_SAUV_MANUELLE, PREFIXE_SAUV_AVANT].forEach(function(px) {
    const l = sauvegardesListe_().filter(function(s) { return s.nom.indexOf(px) === 0; });
    l.slice(CONFIG.COPIES_MANUELLES_GARDER).forEach(function(s) { try { DriveApp.getFileById(s.id).setTrashed(true); } catch (e) { /* déjà supprimée */ } });
  });
  return { id: f.getId(), nom: nom };
}
function creerSauvegarde(params) {
  sauvegardeAdmin_(params);
  const c = copieSauvegarde_(PREFIXE_SAUV_MANUELLE);
  return { ok: true, id: c.id, nom: c.nom };
}
function feuilleRestaurable_(nom) { return !!nom && !/^GPS_/i.test(nom) && !/^SESSIONS_REFUS$/i.test(nom) && !/^JOURNAL_MODIFS$/i.test(nom) && !/^AVANT_/i.test(nom); }
function sauvegardeVerifier_(id) {
  const s = sauvegardesListe_().filter(function(x) { return x.id === String(id || ""); })[0];
  if (!s) throw new Error("Cette sauvegarde est introuvable (elle a peut-être été supprimée)");
  return s;
}
function getSauvegardeApercu(params) {
  sauvegardeAdmin_(params);
  const s = sauvegardeVerifier_(params.id);
  const bak = SpreadsheetApp.openById(s.id), live = SpreadsheetApp.openById(ssId_());
  const feuilles = bak.getSheets().map(function(sh) { return sh.getName(); }).filter(feuilleRestaurable_).map(function(nom) {
    const b = bak.getSheetByName(nom), l = live.getSheetByName(nom);
    return { nom: nom, lignesSauvegarde: Math.max(b.getLastRow() - 1, 0), lignesActuelles: l ? Math.max(l.getLastRow() - 1, 0) : null };
  });
  return { ok: true, sauvegarde: s, feuilles: feuilles };
}
/** Remplace le CONTENU d'une seule feuille par celui de la sauvegarde. Une copie complète « avant restauration » est faite d'abord. */
function restaurerSauvegarde(params) {
  sauvegardeAdmin_(params);
  if (String(params.confirmation || "") !== "RESTAURER") throw new Error("Tapez RESTAURER pour confirmer");
  const nom = String(params.feuille || "");
  if (!feuilleRestaurable_(nom)) throw new Error("Cette feuille ne peut pas être restaurée depuis l'application");
  const s = sauvegardeVerifier_(params.id);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const bak = SpreadsheetApp.openById(s.id).getSheetByName(nom);
    if (!bak) throw new Error("La feuille « " + nom + " » n'existe pas dans cette sauvegarde");
    const live = SpreadsheetApp.openById(ssId_()).getSheetByName(nom);
    if (!live) throw new Error("La feuille « " + nom + " » n'existe plus dans le classeur actuel : recréez-la d'abord (Initialiser) puis restaurez");
    const lb = bak.getLastRow(), cb = Math.max(bak.getLastColumn(), 1);
    const enteteB = lb ? bak.getRange(1, 1, 1, cb).getValues()[0] : [];
    const cl = Math.max(live.getLastColumn(), 1);
    const enteteL = live.getLastRow() ? live.getRange(1, 1, 1, cl).getValues()[0] : [];
    for (let i = 0; i < Math.min(enteteB.length, enteteL.length); i++) {
      if (String(enteteB[i]) !== String(enteteL[i]) && enteteL[i] !== "" && enteteB[i] !== "") throw new Error("Structure différente (colonne " + (i + 1) + " : « " + enteteB[i] + " » dans la sauvegarde, « " + enteteL[i] + " » aujourd'hui). Restauration refusée pour ne pas abîmer les données.");
    }
    const avant = copieSauvegarde_(PREFIXE_SAUV_AVANT, " (" + nom + ")");
    const donnees = lb > 1 ? bak.getRange(2, 1, lb - 1, cb).getValues() : [];
    const largeur = Math.max(cl, cb);
    const lignes = donnees.map(function(r) { while (r.length < largeur) r.push(""); return r; });
    if (live.getLastRow() > 1) live.getRange(2, 1, live.getLastRow() - 1, Math.max(live.getLastColumn(), 1)).clearContent();
    if (lignes.length) {
      if (live.getMaxRows() < lignes.length + 1) live.insertRowsAfter(live.getMaxRows(), lignes.length + 1 - live.getMaxRows());
      if (live.getMaxColumns() < largeur) live.insertColumnsAfter(live.getMaxColumns(), largeur - live.getMaxColumns());
      live.getRange(2, 1, lignes.length, largeur).setValues(lignes);
    }
    return { ok: true, feuille: nom, lignes: lignes.length, copieAvant: avant.nom };
  } finally { lock.releaseLock(); }
}

// ── Alertes sur le téléphone (ntfy) ──────────────────────────────────────────────────
// Les notifications « application fermée » (Web Push) exigent un service qui signe et chiffre chaque envoi : Apps Script ne le peut pas.
// ntfy (gratuit, application iPhone/Android) fait ce travail : l'application ntfy s'abonne à un « sujet » secret et reçoit les alertes.

const PUSH_LIBELLES = { GPS_COUPE: "GPS coupé", ARRET_PROLONGE: "Arrêt prolongé", TRAJET_LONG: "Trajet trop long", HORS_ZONE: "Hors zone", BATTERIE: "Batterie faible", JOURNEE_NON_DEMARREE: "Journée non démarrée",
  VEHICULE: "Problème véhicule", ENTRETIEN: "Entretien à prévoir", RESERVE: "Réserve client", AVIS_NEGATIF: "Avis négatif", KM_INCOHERENT: "Kilométrage incohérent", ACCIDENT: "Accident", SURCHARGE: "Surcharge",
  PROPRETE: "Propreté", KM_ECART: "Écart de kilométrage", DOCUMENT: "Document à renouveler", CARBURANT: "Carburant suspect", CHECKLIST: "Check-list départ", RDV: "Rendez-vous client", RECLAMATION: "Réclamation client",
  ATELIER: "Atelier", RETOUR: "Retour de marchandise" };
const PUSH_TYPES_DEFAUT = ["ACCIDENT", "GPS_COUPE", "VEHICULE", "DOCUMENT", "RECLAMATION", "ATELIER", "RESERVE", "SURCHARGE", "CARBURANT"];

function pushConfig_() {
  const p = propsF_();
  let types = PUSH_TYPES_DEFAUT; try { const t = JSON.parse(p.getProperty("PUSH_TYPES") || "null"); if (Array.isArray(t)) types = t; } catch (e) {}
  return { actif: p.getProperty("PUSH_ACTIF") === "1", serveur: p.getProperty("PUSH_SERVEUR") || "https://ntfy.sh", topic: p.getProperty("PUSH_TOPIC") || "", contenu: p.getProperty("PUSH_CONTENU") === "complet" ? "complet" : "minimal", types: types };
}
function getParamsPush(params) {
  const u = ncUser_(params.acteurEmail);
  if (["admin", "chef_flotte"].indexOf(u.ROLE) === -1) throw new Error("Réservé à l'administrateur ou au responsable des chauffeurs");
  const c = pushConfig_();
  return { ok: true, actif: c.actif, configure: !!c.topic, serveur: c.serveur, topic: u.ROLE === "admin" ? c.topic : (c.topic ? c.topic.substring(0, 4) + "…" : ""), contenu: c.contenu, types: c.types,
    typesDisponibles: Object.keys(PUSH_LIBELLES).map(function(k) { return { type: k, libelle: PUSH_LIBELLES[k] }; }), peutModifier: u.ROLE === "admin" };
}
function setParamsPush(params) {
  const u = ncUser_(params.acteurEmail);
  if (u.ROLE !== "admin") throw new Error("Réservé à l'administrateur");
  const p = propsF_();
  if (params.generer === true || params.generer === "true") {
    p.setProperty("PUSH_TOPIC", "dmc-" + Utilities.getUuid().replace(/-/g, "").substring(0, 22));
  } else if (params.topic !== undefined) {
    const t = String(params.topic).trim();
    if (t && !/^[A-Za-z0-9_-]{12,64}$/.test(t)) throw new Error("Le sujet doit faire 12 à 64 caractères (lettres, chiffres, - et _). Plus il est long et imprévisible, mieux il est protégé.");
    p.setProperty("PUSH_TOPIC", t);
  }
  if (params.serveur !== undefined && String(params.serveur).trim()) {
    const s = String(params.serveur).trim().replace(/\/+$/, "");
    if (!/^https:\/\/[^\s\/]+$/.test(s)) throw new Error("L'adresse du serveur doit commencer par https:// (ex. https://ntfy.sh)");
    p.setProperty("PUSH_SERVEUR", s);
  }
  if (params.contenu !== undefined) p.setProperty("PUSH_CONTENU", params.contenu === "complet" ? "complet" : "minimal");
  if (Array.isArray(params.types)) p.setProperty("PUSH_TYPES", JSON.stringify(params.types.filter(function(t) { return PUSH_LIBELLES[t]; })));
  if (params.actif !== undefined) {
    const veut = params.actif === true || params.actif === "true";
    if (veut && !p.getProperty("PUSH_TOPIC")) throw new Error("Créez d'abord un sujet (bouton « Générer un sujet »)");
    p.setProperty("PUSH_ACTIF", veut ? "1" : "0");
  }
  return getParamsPush(params);
}
function pushEnvoyer_(c, titre, message, lien, priorite) {
  const r = UrlFetchApp.fetch(c.serveur, { method: "post", contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify({ topic: c.topic, title: titre, message: message, click: lien, priority: priorite || 3, tags: ["truck"] }) });
  const code = r.getResponseCode();
  if (code < 200 || code >= 300) throw new Error("Le serveur d'alertes a répondu " + code);
}
function testerPush(params) {
  const u = ncUser_(params.acteurEmail);
  if (u.ROLE !== "admin") throw new Error("Réservé à l'administrateur");
  const c = pushConfig_();
  if (!c.topic) throw new Error("Créez d'abord un sujet");
  pushEnvoyer_(c, "DMC Livraisons — test", "Si vous lisez ceci sur votre téléphone, les alertes fonctionnent.", frontUrl_(), 3);
  return { ok: true };
}
/** Appelée par alerteFlotte_ : n'échoue jamais, plafonnée à 12 envois par minute. */
function pushAlerte_(type, titre, texte, lien) {
  try {
    const c = pushConfig_();
    if (!c.actif || !c.topic || c.types.indexOf(type) === -1) return;
    const cache = cacheF_(), n = Number(cache.get("push_n") || 0);
    if (n >= 12) return;
    cache.put("push_n", String(n + 1), 60);
    const lib = PUSH_LIBELLES[type] || "Alerte";
    pushEnvoyer_(c, "DMC Flotte — " + lib, c.contenu === "complet" ? titre + "\n" + texte : "Nouvelle alerte. Ouvrez l'application pour le détail.", lien, (type === "ACCIDENT" || type === "GPS_COUPE") ? 4 : 3);
  } catch (e) { console.error("push : " + e.message); }
}
