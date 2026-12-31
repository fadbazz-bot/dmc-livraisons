// Test des commandes multiples et de l'anti-doublon (sans accès à Google) : node tests/commandes.test.mjs
import fs from "node:fs"; import vm from "node:vm"; import assert from "node:assert/strict";
const code = fs.readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8");
const ctx = { console, Date, JSON, Math, parseInt, isNaN, Object, Array, String, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) }, ScriptApp: { getProjectTriggers: () => [] } };
vm.createContext(ctx); vm.runInContext(code, ctx);
const run = (e) => vm.runInContext(e, ctx);
const J = (o) => JSON.parse(JSON.stringify(o)); // sort du contexte vm (prototypes différents)

// 1. Normalisation : texte ou tableau, majuscules, sans espaces, sans répétition
{ const r = J(run(`cmdNormaliser_("cv-mc 2502353 / CV-MC2502354, cvmc2502353")`));
  assert.deepEqual(r.nums, ["CV-MC2502353", "CV-MC2502354"]);
  assert.deepEqual(r.doublons, ["CVMC2502353"], "CV-MC2502353 et CVMC2502353 sont le même numéro"); }
{ const r = J(run(`cmdNormaliser_(["a1", " CV-MC1 ", "", "CV-MC1"])`));
  assert.deepEqual(r.nums, ["CV-MC1"]); assert.deepEqual(r.invalides, ["A1"]); assert.deepEqual(r.doublons, ["CV-MC1"]); }

// 2. Conflits : même N° + même magasin seulement
const cmds = { C1: { NUM_CMD_NAV: "CV-MC100 / CV-MC101", NOM_CLIENT: "SEDIMA" }, C2: { NUM_CMD_NAV: "CV-MC200", NOM_CLIENT: "AUTRE" } };
const exps = [
  { ID: "E1", CMD_ID: "C1", ZONE: "Magasin A", STATUT: "en_attente", NUM_CMD_NAV_LOCAL: "CV-MC100 / CV-MC101", NOM_ACTEUR_COMMERCIAL: "Awa", CREATED_AT: "2026-12-03T08:00:00Z" },
  { ID: "E2", CMD_ID: "C2", ZONE: "Magasin A", STATUT: "annulee", NUM_CMD_NAV_LOCAL: "CV-MC200" },
  { ID: "E3", CMD_ID: "C1", ZONE: "Magasin B", STATUT: "sortie", NUM_CMD_NAV_LOCAL: "" },          // retombe sur la commande parente
  { ID: "E4", CMD_ID: "C2", ZONE: "Magasin A", STATUT: "sortie", NUM_CMD_NAV_LOCAL: "CV-MC300" },  // livraison échouée (exemptée ci-dessous)
];
ctx.__d = { cmds, exps };
const conflits = (nums, zones, exemptes = {}) => J(run(`cmdConflits_(${JSON.stringify(nums)}, ${JSON.stringify(zones)}, __d.exps, __d.cmds, ${JSON.stringify(exemptes)})`));
{ const c = conflits(["CV-MC100"], ["Magasin A"]); assert.equal(c.length, 1); assert.equal(c[0].expId, "E1"); assert.equal(c[0].client, "SEDIMA"); }
assert.equal(conflits(["CVMC100"], ["magasin a"]).length, 1, "tiret et casse ignorés");
assert.equal(conflits(["CV-MC100"], ["Magasin C"]).length, 0, "autre magasin : autorisé");
assert.equal(conflits(["CV-MC200"], ["Magasin A"]).length, 0, "expédition annulée : autorisé");
assert.equal(conflits(["CV-MC101"], ["Magasin B"]).length, 1, "E3 sans liste locale : on lit la commande parente");
assert.equal(conflits(["CV-MC300"], ["Magasin A"]).length, 1);
assert.equal(conflits(["CV-MC300"], ["Magasin A"], { E4: true }).length, 0, "livraison échouée : on peut reprogrammer");
assert.equal(conflits(["CV-MC100"], []).length, 0);
// 3. Message
{ const m = run(`cmdMessageConflits_(${JSON.stringify(conflits(["CV-MC100"], ["Magasin A"]))})`);
  assert.match(m, /CV-MC100 est déjà programmée pour Magasin A/); assert.match(m, /SEDIMA/); assert.match(m, /Awa/); assert.match(m, /2026-12-03/); }
console.log("✓ commandes multiples et anti-doublon : OK");

// 4. Bout en bout avec des feuilles en mémoire : création, doublon, séparation en reliquat
{
  const feuilles = { COMMANDES: [["ID","NumCmdNav","Site","CommercialEmail","T0","T1","Statut","CreatedAt","NomClient"]], EXPEDITIONS: [new Array(37).fill("h")], MISSIONS_CHAUFFEUR: [["h"]] };
  const mk = (nom) => ({
    getDataRange: () => ({ getValues: () => feuilles[nom].map((l) => l.slice()) }),
    getLastRow: () => feuilles[nom].length,
    appendRow: (l) => { feuilles[nom].push(l.slice()); },
    getRange: (l, c) => ({ setValue(v) { while (feuilles[nom][l - 1].length < c) feuilles[nom][l - 1].push(""); feuilles[nom][l - 1][c - 1] = v; return this; } }),
  });
  let n = 0, evts = [];
  Object.assign(ctx, {
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { getUuid: () => "ID" + String(++n).padStart(6, "0") + "-x" },
  });
  ctx.__mk = mk; ctx.__evts = evts;
  run(`getSheet = function(nom) { return __mk(nom); };
       misSheet_ = function() { return __mk("MISSIONS_CHAUFFEUR"); };
       notifyT0 = function() {}; notifierUrgence_ = function() {}; notifyReliquatCree = function() {};
       addEvenement = function(id, j, e, nom, ts, txt) { __evts.push([id, j, txt]); };`);
  ctx.__f = feuilles;
  const creer = (num, mags, client = "SEDIMA") => run(`createCommande(${JSON.stringify({ numCmdNav: num, nomClient: client, site: "Dakar", commercialEmail: "c@dmc", commercialNom: "Awa", modeLivraison: "externe", expeditions: mags.map((z) => ({ zone: z })) })})`);

  const r1 = J(creer(["cv-mc100", "CV-MC101", "CV-MC102"], ["Magasin A", "Magasin B"]));
  assert.equal(r1.expeditions.length, 2);
  assert.equal(feuilles.COMMANDES[1][1], "CV-MC100 / CV-MC101 / CV-MC102");
  assert.equal(feuilles.EXPEDITIONS[1][34], "CV-MC100 / CV-MC101 / CV-MC102");

  assert.throws(() => creer("CV-MC101", ["Magasin A"]), /déjà programmée pour Magasin A/);
  assert.throws(() => creer("CVMC101 / CV-MC999", ["Magasin B"]), /CVMC101 est déjà/);
  assert.throws(() => creer("CV-MC500 / cv-mc500", ["Magasin A"]), /plusieurs fois/);
  assert.throws(() => creer("", ["Magasin A"]), /obligatoire/);
  assert.equal(feuilles.COMMANDES.length, 2, "rien n'est écrit quand le doublon est refusé");
  const ok = J(creer("CV-MC101", ["Magasin C"])); assert.equal(ok.expeditions.length, 1);   // autre magasin : autorisé

  // Contrôle en direct
  const v = J(run(`verifierCommandes({ numCmds: ["CV-MC100", "CV-MC777"], zones: ["Magasin A"] })`));
  assert.equal(v.conflits.length, 1); assert.equal(v.conflits[0].numCmd, "CV-MC100");

  // Séparation en reliquat (magasin ou poste de garde)
  const expId = r1.expeditions[0].id;
  const exp = J(run(`sheetToObjects(getSheet("EXPEDITIONS"), COL_EXP).find(function(e) { return e.ID === "${expId}"; })`));
  ctx.__exp = exp;
  assert.equal(run(`scinderChargement_(__exp, {}, undefined, "t", "g@dmc", "Garde", "poste de garde")`), null, "sans choix : rien ne change");
  assert.throws(() => run(`scinderChargement_(__exp, {}, ["CV-MC999"], "t", "g@dmc", "Garde", "x")`), /inconnue/);
  assert.throws(() => run(`scinderChargement_(__exp, {}, [], "t", "g@dmc", "Garde", "x")`), /au moins une/);
  const rel = J(run(`scinderChargement_(__exp, {}, ["cvmc100", "CV-MC102"], "t", "g@dmc", "Garde", "poste de garde")`));
  assert.equal(rel.numCmdNav, "CV-MC101");
  assert.equal(feuilles.EXPEDITIONS[1][34], "CV-MC100 / CV-MC102");
  assert.equal(feuilles.EXPEDITIONS[feuilles.EXPEDITIONS.length - 1][34], "CV-MC101");
  assert.equal(feuilles.EXPEDITIONS[feuilles.EXPEDITIONS.length - 1][35], expId, "le reliquat pointe vers l'expédition d'origine");
  assert.ok(evts.some((e) => e[1] === "CHARGEMENT_PARTIEL" && /poste de garde/.test(e[2])));
  // Après la séparation, CV-MC101 reste « pris » (par le reliquat) : toujours impossible de la saisir deux fois
  assert.throws(() => creer("CV-MC101", ["Magasin A"]), /déjà programmée/);
  console.log("✓ création, doublons et reliquat de bout en bout : OK");
}

// 5. Livraison interne : attente de programmation, contact du client, programmation
{
  const feuilles = { COMMANDES: [["ID","NumCmdNav","Site","CommercialEmail","T0","T1","Statut","CreatedAt","NomClient"]], EXPEDITIONS: [new Array(37).fill("h")], MISSIONS_CHAUFFEUR: [["h"]] };
  const mk = (nom) => { feuilles[nom] = feuilles[nom] || [["h"]]; return {
    getDataRange: () => ({ getValues: () => feuilles[nom].map((l) => l.slice()) }),
    getLastRow: () => feuilles[nom].length,
    getMaxRows: () => 1000, getLastColumn: () => Math.max(...feuilles[nom].map((x) => x.length)),
    appendRow: (l) => { feuilles[nom].push(l.slice()); },
    getRange: (l, c) => ({ setValue(v) { while (feuilles[nom][l - 1].length < c) feuilles[nom][l - 1].push(""); feuilles[nom][l - 1][c - 1] = v; return this; }, setNumberFormat() { return this; }, getValue: () => (feuilles[nom][l - 1] || [])[c - 1] || "" }),
  }; };
  const evts = [], alertes = [], suivi = {};
  // Africa/Dakar = UTC+0 toute l'année : un formatDate en UTC est fidèle
  ctx.Utilities.formatDate = (d, tz, f) => {
    const p = (n) => String(n).padStart(2, "0");
    if (f === "u") return String(d.getUTCDay() === 0 ? 7 : d.getUTCDay());
    if (f === "H") return String(d.getUTCHours());
    if (f === "HHmmss") return p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds());
    return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate());
  };
  Object.assign(ctx, { __mk5: mk, __evts5: evts, __alertes5: alertes, __suivi5: suivi });
  run(`getSheet = function(nom) { return __mk5(nom); };
       notifyT0 = function() {}; notifierUrgence_ = function() {}; notifyReliquatCree = function() {};
       addEvenement = function(id, j, e, nom, ts, txt) { __evts5.push([id, j, txt]); };
       alerteFlotte_ = function(cle, type, titre, texte, opts) { __alertes5.push([cle, type, opts && opts.page]); };
       getOrCreateSuiviRow_ = function(expId) { __suivi5[expId] = __suivi5[expId] || []; return { sh: { getRange: function() { return { setValue: function() {}, setNumberFormat: function() {} }; } }, row: 2 }; };
       getCmdsCache = function() { var o = {}; sheetToObjects(getSheet("COMMANDES"), COL_CMD).forEach(function(c) { o[c.ID] = c; }); return o; };`);
  const users = { "awa@dmc": { EMAIL: "awa@dmc", NOM: "Awa", ROLE: "commercial" }, "autre@dmc": { EMAIL: "autre@dmc", NOM: "Autre", ROLE: "commercial" }, "chef@dmc": { EMAIL: "chef@dmc", NOM: "Chef", ROLE: "chef_flotte" } };
  ctx.__users5 = users;
  run(`ncUser_ = function(email) { return __users5[String(email).toLowerCase()] || {}; };`);
  const col = (nom) => run(`COL_EXP.${nom}`) - 1;
  const base = { nomClient: "SEDIMA", site: "Dakar", commercialEmail: "awa@dmc", commercialNom: "Awa", modeLivraison: "interne", expeditions: [{ zone: "Magasin A" }] };
  const creer = (num, extra = {}) => J(run(`createCommande(${JSON.stringify({ ...base, numCmdNav: num, contactTel: "77 123 45 67", ...extra })})`));

  // Livraison interne ordinaire : une date, le contact est enregistré
  const a = creer("CV-MC900", { contactNom: "  M.  Ngom ", contactTel: "77 123 45 67" });
  assert.ok(a.expeditions[0].dateLivraisonPrevue, "règle habituelle : une date est calculée");
  assert.equal(a.expeditions[0].attenteMotif, "");
  assert.equal(a.expeditions[0].contactNom, "M. Ngom", "espaces nettoyés");
  assert.equal(a.expeditions[0].contactTel, "77 123 45 67");
  const ligneA = feuilles.EXPEDITIONS[feuilles.EXPEDITIONS.length - 1];
  assert.equal(ligneA[col("CONTACT_TEL")], "77 123 45 67");

  // Sheets range un numéro tapé comme un nombre : l'API renvoie toujours du texte (sinon le site plantait)
  ligneA[col("CONTACT_TEL")] = 771234567;
  const lues = J(run(`getExpeditions({})`));
  const liste = Array.isArray(lues) ? lues : (lues.expeditions || []);
  const lue = liste.find((x) => x.contactNom === "M. Ngom");
  assert.ok(lue, "expédition retrouvée");
  assert.strictEqual(lue.contactTel, "771234567", "téléphone numérique renvoyé en texte");
  ligneA[col("CONTACT_TEL")] = "77 123 45 67";

  // Le contact est facultatif ; un numéro saisi doit être complet (8 chiffres au moins)
  assert.throws(() => creer("CV-MC901", { contactTel: "123" }), /incomplet/);
  assert.equal(feuilles.COMMANDES.length, 2, "rien n'est écrit quand le numéro est incomplet");
  const sansNom = creer("CV-MC902", { contactNom: "" }); assert.equal(sansNom.expeditions[0].contactNom, "");
  // Sans aucun contact, avec une précision (camion 12 m) : accepté, la précision est conservée et nettoyée
  const sansContact = creer("CV-MC903", { contactNom: "", contactTel: "", commentaireLivraison: "  Camion   12 m, accès étroit " });
  assert.equal(sansContact.expeditions[0].contactTel, ""); assert.equal(sansContact.expeditions[0].commentaireLivraison, "Camion 12 m, accès étroit");

  // En attente : pas de date, pas d'urgence, motif conservé
  for (const motif of ["transfert", "procuration", "feu_vert"]) {
    const r = creer("CV-MC91" + motif.length, { attenteMotif: motif, urgent: true });
    assert.equal(r.expeditions[0].dateLivraisonPrevue || "", "", motif + " : pas de date automatique");
    assert.equal(r.expeditions[0].attenteMotif, motif);
    assert.ok(r.expeditions[0].attenteLibelle.length > 5);
    assert.ok(!r.expeditions[0].urgent, "l'attente l'emporte sur le jour même");
  }
  assert.throws(() => creer("CV-MC999", { attenteMotif: "nimporte" }), /motif/i);

  // Externe : pas de contact ni d'attente exigés
  const ext = J(run(`createCommande(${JSON.stringify({ ...base, modeLivraison: "externe", numCmdNav: "CV-MC950", attenteMotif: "transfert" })})`));
  assert.equal(ext.expeditions[0].attenteMotif || "", "", "attente ignorée hors livraison interne");

  // Programmer : seul le commercial auteur, le responsable des chauffeurs ou l'admin
  const att = creer("CV-MC960", { attenteMotif: "feu_vert" }).expeditions[0].id;
  assert.throws(() => run(`programmerLivraison({ expId: "${att}", acteurEmail: "autre@dmc" })`), /Seul le commercial/);
  assert.throws(() => run(`programmerLivraison({ expId: "${att}", acteurEmail: "awa@dmc", date: "2020-01-01" })`), /passé/);
  assert.throws(() => run(`programmerLivraison({ expId: "${att}", acteurEmail: "awa@dmc", date: "demain" })`), /invalide/);
  const prog = J(run(`programmerLivraison({ expId: "${att}", acteurEmail: "awa@dmc", urgent: true })`));
  assert.equal(prog.urgent, true); assert.equal(prog.date, run("dakarJour_()"));
  const ligneAtt = feuilles.EXPEDITIONS.find((l) => l[0] === att);
  assert.equal(ligneAtt[col("ATTENTE_MOTIF")], "", "l'attente est levée");
  assert.equal(ligneAtt[col("DATE_LIVRAISON_PREVUE")], prog.date);
  assert.ok(evts.some((e) => e[0] === att && e[1] === "PROGRAMMEE"));
  assert.ok(alertes.some((x) => x[1] === "PROGRAMMATION" && x[2] === "#/flotte/planning"), "le responsable des chauffeurs est alerté");
  assert.throws(() => run(`programmerLivraison({ expId: "${att}", acteurEmail: "awa@dmc" })`), /n'est pas en attente/);
  const att2 = creer("CV-MC961", { attenteMotif: "transfert" }).expeditions[0].id;
  const p2 = J(run(`programmerLivraison({ expId: "${att2}", acteurEmail: "chef@dmc", date: "2099-05-04" })`));
  assert.equal(p2.date, "2099-05-04"); assert.equal(p2.urgent, false);

  // Pas d'attribution de chauffeur tant que la livraison est en attente
  const att3 = creer("CV-MC962", { attenteMotif: "procuration" }).expeditions[0].id;
  assert.throws(() => run(`assignChauffeurLivraison({ expId: "${att3}", chauffeurId: "CH1", acteurEmail: "chef@dmc" })`), /attente de programmation|programm/i);
  console.log("✓ attente de programmation, contact client et programmation : OK");
}

// 6. Niveaux de visibilité du responsable des chauffeurs
{
  let prop = null;
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: () => prop, setProperty: (k, v) => { prop = v; } }) };
  assert.equal(run(`niveauFlotteDe_({ ROLE: "chef_flotte" })`), "complet", "vide = complet (rien ne change pour les comptes existants)");
  assert.equal(run(`niveauFlotteDe_({ ROLE: "chef_flotte", NIVEAU_FLOTTE: " Simple " })`), "simple");
  assert.equal(run(`niveauFlotteDe_({ ROLE: "admin", NIVEAU_FLOTTE: "simple" })`), "complet", "le niveau ne concerne que le responsable des chauffeurs");
  const defaut = J(run(`vuesFlotteSimple_()`));
  assert.deepEqual(defaut, ["/flotte/attribuer", "/flotte/planning", "/flotte/planifiees"]);
  const act = J(run(`actionsFlotteSimple_()`));
  assert.ok(act.includes("getMonAccesFlotte") && act.includes("assignChauffeurLivraison") && act.includes("replanifierLivraison"), "Kanban : attribuer, valider, replanifier");
  assert.ok(!act.includes("getKpiFlotte") && !act.includes("addUser") && !act.includes("getCarburant"), "le reste est refusé");

  // L'administrateur ajoute des vues ; Planning reste toujours là ; les vues inconnues sont refusées
  assert.throws(() => run(`setVuesFlotteSimple({ vues: ["/flotte/nimporte"] })`), /Vue inconnue/);
  assert.throws(() => run(`setVuesFlotteSimple({ vues: "pas une liste" })`), /inconnue/);
  const ok = J(run(`setVuesFlotteSimple({ vues: ["/flotte/carte"] })`));
  assert.deepEqual(ok.vues, ["/flotte/attribuer", "/flotte/planning", "/flotte/carte"]);
  assert.ok(J(run(`actionsFlotteSimple_()`)).length > act.length, "plus de vues = plus d'actions permises");
  assert.deepEqual(J(run(`getMonAccesFlotte({ acteurEmail: "chef@dmc" })`)), { niveau: "complet", vues: null, superviseurFlotte: false });
  // Commercial « superviseur flotte » : le flag est renvoyé (le menu « Flotte interne » en dépend)
  assert.strictEqual(run(`estSuperviseurFlotte_({ SUPERVISEUR_FLOTTE: "VRAI" })`), true);
  assert.strictEqual(run(`estSuperviseurFlotte_({ SUPERVISEUR_FLOTTE: true })`), true);
  assert.strictEqual(run(`estSuperviseurFlotte_({ SUPERVISEUR_FLOTTE: "" })`), false);
  run(`ncUser_ = function() { return { ROLE: "chef_flotte", NIVEAU_FLOTTE: "simple" }; };`);
  assert.deepEqual(J(run(`getMonAccesFlotte({ acteurEmail: "chef@dmc" })`)), { niveau: "simple", vues: ["/flotte/attribuer", "/flotte/planning", "/flotte/carte"], superviseurFlotte: false });
  assert.ok(!J(run(`getVuesFlotteSimple()`)).catalogue.includes("/flotte/securite"), "Sécurité reste réservée à l'administrateur");
  assert.throws(() => run(`niveauFlotteSaisi_("expert")`), /inconnu/);
  assert.equal(run(`niveauFlotteSaisi_("")`), "complet");
  console.log("✓ niveaux de visibilité du responsable des chauffeurs : OK");
}

// 7. Connexion Google : comptes externes autorisés seulement s'ils sont dans la liste, adresse vérifiée, jeton émis pour ce site
{
  let reponse = { email: "second.admin@gmail.com", email_verified: "true", aud: "CLIENT-DMC" };
  let prop = null;
  const users = [{ ID: "U1", EMAIL: "second.admin@gmail.com", NOM: "Second", ROLE: "admin", SITE: "", ZONE: "", ACTIF: true }];
  Object.assign(ctx, {
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(reponse) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => prop }) },
    __u7: users,
  });
  run(`normaliserUtilisateurs_ = function() {}; sheetToObjects = function() { return __u7; };
       getSheet = function() { return {}; };`);
  const login = () => J(run(`googleLogin({ credential: "abc" })`));
  assert.equal(login().email, "second.admin@gmail.com", "compte Gmail autorisé dans la liste : connexion acceptée");
  users[0].ACTIF = false;
  assert.match(login().error, /pas autorisé/, "compte absent ou désactivé : refusé");
  users[0].ACTIF = true;
  reponse = { ...reponse, email: "inconnu@gmail.com" };
  assert.match(login().error, /pas autorisé/, "un Gmail qui n'est pas dans la liste n'entre pas");
  reponse = { email: "second.admin@gmail.com", email_verified: "false", aud: "CLIENT-DMC" };
  assert.match(login().error, /non vérifiée/, "adresse non vérifiée par Google : refusé");
  reponse = { email: "second.admin@gmail.com", email_verified: "true", aud: "AUTRE-APP" };
  prop = "CLIENT-DMC";
  assert.match(login().error, /autre application/, "jeton émis pour une autre application : refusé");
  reponse.aud = "CLIENT-DMC";
  assert.equal(login().email, "second.admin@gmail.com");
  console.log("✓ connexion Google (comptes externes autorisés par la liste) : OK");
}

// 8. Filiales : un classeur par filiale, contexte par requête, jeton, caches, réglages, sites et magasins
{
  const crypto = await import("node:crypto");
  const store = {}; const cacheStore = {};
  const feuillesF = {};   // classeurs en mémoire : ssId → { nomFeuille: lignes }
  const mkSheet = (ssId, nom) => {
    const cl = feuillesF[ssId] || (feuillesF[ssId] = {}); cl[nom] = cl[nom] || [];
    const rows = cl[nom];
    return {
      getDataRange: () => ({ getValues: () => rows.map((l) => l.slice()) }),
      getLastRow: () => rows.length, getLastColumn: () => Math.max(0, ...rows.map((x) => x.length)),
      appendRow: (l) => { rows.push(l.slice()); }, clear: () => { rows.length = 0; },
      getRange: (l, c) => ({ setValue(v) { while ((rows[l - 1] || (rows[l - 1] = [])).length < c) rows[l - 1].push(""); rows[l - 1][c - 1] = v; return this; }, getValue: () => (rows[l - 1] || [])[c - 1] || "", setNumberFormat() { return this; } }),
    };
  };
  Object.assign(ctx, {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in store ? store[k] : null), setProperty: (k, v) => { store[k] = v; }, deleteProperty: (k) => { delete store[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cacheStore[k] ?? null, put: (k, v) => { cacheStore[k] = v; }, remove: (k) => { delete cacheStore[k]; } }) },
    SpreadsheetApp: { openById: (id) => ({ getSheetByName: (n) => (feuillesF[id] && feuillesF[id][n] ? mkSheet(id, n) : null), insertSheet: (n) => mkSheet(id, n), getSheets: () => [] }) },
    __mkF: mkSheet,
  });
  Object.assign(ctx.Utilities, {
    base64EncodeWebSafe: (x) => Buffer.from(typeof x === "string" ? x : Buffer.from(x)).toString("base64url"),
    base64DecodeWebSafe: (x) => [...Buffer.from(x, "base64url")],
    computeHmacSha256Signature: (v, k) => [...crypto.createHmac("sha256", k).update(v).digest()],
    newBlob: (b) => ({ getDataAsString: () => Buffer.from(b).toString("utf8") }),
  });
  run(code.match(/function sheetToObjects[\s\S]*?\n}\n/)[0].replace("function sheetToObjects", "sheetToObjects = function"));   // rétablit la vraie fonction (le test 7 l'a remplacée)
  run(`ensureSheetsExist = function() {}; getSheet = function(n) { var id = ssId_(); return (__feuilles[id] && __feuilles[id][n]) ? __mkF(id, n) : null; };`);
  ctx.__feuilles = feuillesF;
  const dmcId = run("CONFIG.SPREADSHEET_ID");
  feuillesF[dmcId] = { UTILISATEURS: [["ID","Email","Nom","Role","Site","Zone","Actif"], ["1","boss@dmcsen.com","Boss","admin","","",true], ["2","com@dmcsen.com","Com","commercial","Dakar","",true]] };

  // Registre : la principale existe toujours, filiale inconnue refusée
  assert.equal(run("FILIALE_ID_"), "dmc");
  assert.deepEqual(J(run("getFilialesPubliques()")).map((f) => f.id), ["dmc"]);
  assert.throws(() => run(`setFiliale_("nimporte")`), /Filiale inconnue/);

  // On enregistre une filiale « abj » (comme le fait creerFiliale) avec son classeur
  store.FILIALES = JSON.stringify([{ id: "abj", nom: "Filiale Abidjan", ssId: "SS-ABJ", webhook: "https://chat.googleapis.com/v1/spaces/X/messages?key=1&token=2", emailAdmin: "adm@abj.ci", actif: true }]);
  run("FILIALE_REG_ = null");
  assert.deepEqual(J(run("getFilialesPubliques()")).map((f) => f.id), ["dmc", "abj"]);
  feuillesF["SS-ABJ"] = { UTILISATEURS: [["ID","Email","Nom","Role","Site","Zone","Actif"], ["9","chef@abj.ci","Chef","chef_flotte","","",true], ["8","boss@dmcsen.com","Boss","admin","","",true]] };

  // Contexte : classeur, webhook, e-mail admin, liens, caches et réglages sont ceux de la filiale
  run(`setFiliale_("abj")`);
  assert.equal(run("ssId_()"), "SS-ABJ"); assert.match(run("webhookChat_()"), /chat\.googleapis\.com/);
  assert.equal(run("emailAdmin_()"), "adm@abj.ci"); assert.match(run("frontUrl_()"), /\?f=abj$/); assert.match(run(`lienSuivi_("T")`), /\?f=abj#\/suivi\/T$/);
  run(`cacheF_().put("su_x", "ABJ", 60); propsF_().setProperty("RAPPORT_DEST", "a@abj.ci"); propsF_().setProperty("SESSIONS", "strict");`);
  run(`setFiliale_("dmc")`);
  assert.equal(run("ssId_()"), dmcId); assert.equal(run(`cacheF_().get("su_x")`), null, "le cache d'une filiale n'est pas visible d'une autre");
  assert.equal(run(`propsF_().getProperty("RAPPORT_DEST")`), null, "réglage propre à la filiale : pas partagé");
  assert.equal(store["RAPPORT_DEST@abj"], "a@abj.ci"); assert.equal(store.SESSIONS, "strict", "réglage de groupe : commun");
  assert.doesNotMatch(run("frontUrl_()"), /\?f=/, "la principale garde ses liens d'origine");
  // Clé GPS : une par filiale (chacune son prestataire de suivi)
  run(`propsF_().setProperty("GPS_KEY", "CLE-DMC")`);
  run(`setFiliale_("abj")`); run(`propsF_().setProperty("GPS_KEY", "CLE-ABJ")`);
  assert.equal(run("gpsCle_()"), "CLE-ABJ"); run(`setFiliale_("dmc")`); assert.equal(run("gpsCle_()"), "CLE-DMC");
  assert.equal(store["GPS_KEY@abj"], "CLE-ABJ"); delete store["GPS_KEY@abj"]; delete store.GPS_KEY;
  delete store.SESSIONS;

  // Sites et magasins : la principale garde ses 8 magasins ; une filiale démarre vide puis se configure
  assert.deepEqual(J(run("sitesFiliale_()")), ["Dakar", "Diamniadio"]);
  assert.equal(run(`zoneToSite("Parc Diamniadio")`), "Diamniadio"); assert.equal(run(`zoneToSite("Atelier SAV Colobane")`), "Dakar");
  run(`setFiliale_("abj")`);
  assert.deepEqual(J(run("magasinsFiliale_()")), []);
  feuillesF["SS-ABJ"].FILIALE_MAGASINS = [["ID","Label","Site","Zone","Email","Actif"]];
  const cfg = J(run(`setMagasinsFiliale(${JSON.stringify({ magasins: [
    { site: "Abidjan", zone: "Parc Acier" }, { site: "Abidjan", zone: "Showroom", email: "Show@Abj.ci" }, { site: "Bouaké", zone: "SAV", label: "Atelier" }] })})`));
  assert.deepEqual(cfg.magasins.map((m) => m.label), ["Parc Abidjan", "Showroom Abidjan", "Atelier Bouaké"], "le nom contient toujours le site");
  assert.equal(cfg.magasins[1].email, "show@abj.ci"); assert.deepEqual(cfg.sites, ["Abidjan", "Bouaké"]);
  assert.equal(run(`zoneToSite("Atelier Bouaké")`), "Bouaké"); assert.equal(run(`zoneToSite("Parc Abidjan")`), "Abidjan");
  assert.throws(() => run(`setMagasinsFiliale({ magasins: [{ site: "X", zone: "Cave" }] })`), /Type de magasin inconnu/);
  assert.throws(() => run(`setMagasinsFiliale({ magasins: [{ site: "X", zone: "SAV" }, { site: "X", zone: "SAV" }] })`), /même nom/);
  assert.throws(() => run(`setMagasinsFiliale({ magasins: [{ site: "X", zone: "SAV", email: "pasunemail" }] })`), /invalide/);
  assert.throws(() => run(`setMagasinsFiliale({ magasins: [] })`), /Au moins un/);
  assert.equal(J(run("magasinsFiliale_()")).length, 3, "une saisie refusée ne change rien");
  run(`setFiliale_("dmc")`);

  // Jeton : porte la filiale et l'impose, même si la requête en demande une autre
  run(`setFiliale_("abj")`);
  const jeton = run(`sessionCreer_("chef@abj.ci", "chef_flotte", false)`);
  run(`setFiliale_("dmc")`);
  assert.equal(J(run(`sessionLire_("${jeton}")`)).f, "abj");
  const prm = { token: jeton, filiale: "dmc" };
  ctx.__prm = prm;
  const auth = J(run(`authentifierRequete_("getUtilisateurs", __prm)`));
  assert.equal(run("FILIALE_ID_"), "abj", "le jeton de la filiale abj l'emporte sur le paramètre filiale=dmc");
  assert.equal(auth.email, "chef@abj.ci"); assert.equal(auth.role, "chef_flotte");
  run(`setFiliale_("dmc")`);
  // Un utilisateur de dmc ne peut pas agir dans abj avec un jeton dmc : son e-mail n'existe pas dans le classeur abj
  const jetonDmc = run(`sessionCreer_("com@dmcsen.com", "commercial", false)`);
  assert.equal(J(run(`sessionLire_("${jetonDmc}")`)).f, "dmc");

  // Groupe : seuls les admins de la filiale principale parcourent les filiales
  assert.equal(run(`estAdminGroupe_("boss@dmcsen.com")`), true); assert.equal(run(`estAdminGroupe_("chef@abj.ci")`), false);
  assert.throws(() => run(`getFilialesAdmin({ acteurEmail: "com@dmcsen.com" })`), /administrateur du groupe/);
  assert.throws(() => run(`basculerFiliale({ acteurEmail: "chef@abj.ci", filiale: "dmc" })`), /administrateur du groupe/);
  const ad = J(run(`getFilialesAdmin({ acteurEmail: "boss@dmcsen.com" })`));
  assert.equal(ad.length, 2); assert.equal(ad[1].webhookDefini, true); assert.ok(!JSON.stringify(ad).includes("token=2"), "le lien Chat n'est jamais renvoyé");
  const sw = J(run(`basculerFiliale({ acteurEmail: "boss@dmcsen.com", filiale: "abj" })`));
  assert.equal(sw.filiale, "abj"); assert.equal(sw.role, "admin"); assert.equal(sw.adminGroupe, true); assert.equal(J(run(`sessionLire_("${sw.token}")`)).f, "abj");
  run(`setFiliale_("dmc")`);
  // Bascule vers une filiale où l'admin n'a pas encore de compte : il y est créé administrateur
  store.FILIALES = JSON.stringify([...JSON.parse(store.FILIALES), { id: "dla", nom: "Filiale Douala", ssId: "SS-DLA", actif: true }]); run("FILIALE_REG_ = null");
  feuillesF["SS-DLA"] = { UTILISATEURS: [["ID","Email","Nom","Role","Site","Zone","Actif"]], FILIALE_MAGASINS: [["h"]] };
  run(`initSheets = function() {};`);
  const sw2 = J(run(`basculerFiliale({ acteurEmail: "boss@dmcsen.com", acteurNom: "Boss", filiale: "dla" })`));
  assert.equal(sw2.filiale, "dla"); assert.equal(feuillesF["SS-DLA"].UTILISATEURS[1][1], "boss@dmcsen.com"); assert.equal(feuillesF["SS-DLA"].UTILISATEURS[1][3], "admin");
  run(`setFiliale_("dmc")`);

  // Création d'une filiale : nouveau classeur, administrateur du groupe en premier compte, magasins à saisir
  run(`ensureSheetsExist = function() { var id = ssId_(); __feuilles[id] = __feuilles[id] || {}; __feuilles[id].UTILISATEURS = __feuilles[id].UTILISATEURS || []; };`);
  ctx.SpreadsheetApp.create = (nom) => { ctx.__nomClasseur = nom; feuillesF["SS-NEW"] = {}; return { getId: () => "SS-NEW", getUrl: () => "https://docs.google.com/spreadsheets/d/SS-NEW", getSheetByName: () => null, getSheets: () => [], deleteSheet() {} }; };
  assert.throws(() => run(`creerFiliale({ acteurEmail: "com@dmcsen.com", nom: "Test" })`), /administrateur du groupe/);
  assert.throws(() => run(`creerFiliale({ acteurEmail: "boss@dmcsen.com", nom: "ABJ" })`), /existe déjà/);
  assert.throws(() => run(`creerFiliale({ acteurEmail: "boss@dmcsen.com", nom: " " })`), /Nom de la filiale/);
  const cree = J(run(`creerFiliale({ acteurEmail: "boss@dmcsen.com", acteurNom: "Boss", nom: "Filiale Côte d'Ivoire" })`));
  assert.equal(cree.id, "filiale-cote-d-ivoire"); assert.match(ctx.__nomClasseur, /Côte d'Ivoire/);
  assert.equal(run("FILIALE_ID_"), "dmc", "le contexte revient à la filiale d'origine");
  assert.ok(J(run("getFilialesPubliques()")).some((f) => f.id === "filiale-cote-d-ivoire"));
  const nu = feuillesF["SS-NEW"].UTILISATEURS;
  assert.equal(nu[0][1], "Email"); assert.equal(nu[1][1], "boss@dmcsen.com"); assert.equal(nu[1][3], "admin"); assert.equal(nu.length, 2, "aucun compte DMC copié");
  assert.ok(feuillesF["SS-NEW"].FILIALE_MAGASINS, "feuille des magasins prête à être remplie");

  // Modification : le lien Chat doit venir de Google ; la principale ne se désactive pas
  assert.throws(() => run(`modifierFiliale({ acteurEmail: "boss@dmcsen.com", id: "abj", webhook: "http://evil.example/x" })`), /https:\/\/chat\.googleapis\.com/);
  run(`modifierFiliale({ acteurEmail: "boss@dmcsen.com", id: "dmc", actif: false })`);
  assert.equal(J(run("getFilialesPubliques()")).some((f) => f.id === "dmc"), true, "la filiale principale reste active");
  run(`modifierFiliale({ acteurEmail: "boss@dmcsen.com", id: "abj", actif: false })`);
  assert.throws(() => run(`setFiliale_("abj")`), /désactivée/);
  run(`modifierFiliale({ acteurEmail: "boss@dmcsen.com", id: "abj", actif: true, nom: "Abidjan Groupe" })`);
  assert.equal(J(run("getFilialesPubliques()")).find((f) => f.id === "abj").nom, "Abidjan Groupe");

  // Tâches planifiées : une passe par filiale active, une erreur n'arrête pas les autres
  const vus = []; ctx.__vus = vus;
  run(`pourChaqueFiliale_(function() { __vus.push(FILIALE_ID_); if (FILIALE_ID_ === "abj") throw new Error("boum"); }, "test")`);
  assert.deepEqual(vus, ["dmc", "abj", "dla", "filiale-cote-d-ivoire"]); assert.equal(run("FILIALE_ID_"), "dmc");
  assert.equal(run(`filialeSlug_("Filiale Côte d'Ivoire !")`), "filiale-cote-d-ivoire");
  // Connexion Google directe dans une filiale : l'administrateur du groupe y est reçu (compte créé), pas un inconnu
  ctx.UrlFetchApp = { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ email: ctx.__gmail, email_verified: "true", name: "Quelqu'un" }) }) };
  ctx.__gmail = "boss@dmcsen.com";
  const direct = J(run(`(function() { setFiliale_("dla"); try { return googleLogin({ credential: "x" }); } finally { setFiliale_("dmc"); } })()`));
  assert.equal(direct.role, "admin", "administrateur du groupe accepté dans la filiale");
  ctx.__gmail = "inconnu@gmail.com";
  const refus = J(run(`(function() { setFiliale_("dla"); try { return googleLogin({ credential: "x" }); } finally { setFiliale_("dmc"); } })()`));
  assert.match(refus.error || "", /n'est pas autorisé/, "un inconnu reste refusé");
  console.log("✓ filiales : classeur, jeton, caches, réglages, sites, magasins, groupe : OK");
}

// 8. Nettoyage des anciennes livraisons internes + étiquetage du responsable des chauffeurs
{
  const sauveFormat = ctx.Utilities.formatDate;
  ctx.Utilities.formatDate = (d, tz, f) => new Date(d).toISOString().slice(0, f === "yyyy-MM-dd" ? 10 : 19);
  const jour = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const tables = {
    EXPEDITIONS: [
      { ID: "A", CMD_ID: "C", MODE_LIVRAISON: "interne", DATE_LIVRAISON_PREVUE: jour(-5), ZONE: "M1" },                       // vieille, jamais soldée : nettoyée
      { ID: "B", CMD_ID: "C", MODE_LIVRAISON: "interne", DATE_LIVRAISON_PREVUE: jour(-1), ZONE: "M1" },                       // hier : gardée
      { ID: "C", CMD_ID: "C", MODE_LIVRAISON: "interne", DATE_LIVRAISON_PREVUE: jour(-9), ZONE: "M1" },                       // vieille mais livrée : gardée (historique)
      { ID: "D", CMD_ID: "C", MODE_LIVRAISON: "interne", DATE_LIVRAISON_PREVUE: "", ATTENTE_MOTIF: "procuration", ZONE: "M1" }, // en attente de programmation : gardée
      { ID: "E", CMD_ID: "C", MODE_LIVRAISON: "externe", DATE_LIVRAISON_PREVUE: jour(-9), ZONE: "M1" },                       // externe : jamais touchée
      { ID: "F", CMD_ID: "C", MODE_LIVRAISON: "interne", DATE_LIVRAISON_PREVUE: jour(-3), ZONE: "M1" },                       // sans suivi = en attente : nettoyée
    ],
    SUIVI_LIVRAISON_INTERNE: [{ EXP_ID: "C", ETAT: "livre" }],
    COMMANDES: [{ ID: "C", NUM_CMD_NAV: "CV-MC1", NOM_CLIENT: "SEDIMA" }],
    UTILISATEURS: [
      { EMAIL: "chef@dmc", ROLE: "chef_flotte", ACTIF: true }, { EMAIL: "chef2@dmc", ROLE: "chef_flotte", ACTIF: true },
      { EMAIL: "ancien@dmc", ROLE: "chef_flotte", ACTIF: false }, { EMAIL: "awa@dmc", ROLE: "commercial", ACTIF: true },
    ],
  };
  ctx.__tables = tables;
  run(`getSheet = function(nom) { return { nom: nom }; };
       sheetToObjects = function(sh) { return __tables[sh.nom] || []; };
       mention = function(e) { return "@" + e; };`);
  const r = J(run(`livraisonsInternesAnciennes_()`));
  assert.deepEqual(r.liste.map((x) => x.id).sort(), ["A", "F"], "seules les anciennes demandes jamais soldées partent");
  assert.equal(r.hier, jour(-1));
  assert.equal(r.liste[0].client, "SEDIMA");
  assert.equal(run(`chefsFlotteMention_()`), "@chef@dmc @chef2@dmc", "tous les responsables actifs sont étiquetés, pas les inactifs ni les autres rôles");
  ctx.Utilities.formatDate = sauveFormat;
  console.log("✓ nettoyage des anciennes livraisons internes et étiquetage du responsable : OK");
}

// 8b. Livraison partielle : le reliquat peut être reprogrammé avec le même N° de commande
{
  ctx.__tables = {
    EXPEDITIONS: [
      { ID: "P1", CMD_ID: "C", ZONE: "M1", STATUT: "sortie", NUM_CMD_NAV_LOCAL: "CV-MC9" },
      { ID: "P2", CMD_ID: "C", ZONE: "M1", STATUT: "sortie", NUM_CMD_NAV_LOCAL: "CV-MC8" },
    ],
    SUIVI_LIVRAISON_INTERNE: [{ EXP_ID: "P1", ETAT: "partiel" }, { EXP_ID: "P2", ETAT: "livre" }],
    COMMANDES: [{ ID: "C", NUM_CMD_NAV: "CV-MC1", NOM_CLIENT: "X" }],
    MISSIONS: [],
  };
  run(`getSheet = function(nom) { return { nom: nom, getLastRow: function() { return 5; } }; };
       sheetToObjects = function(sh) { return __tables[sh.nom] || []; };
       misSheet_ = function() { return { nom: "MISSIONS", getLastRow: function() { return 1; } }; };`);
  assert.equal(J(run(`cmdConflitsActifs_(["CV-MC9"], ["M1"])`)).length, 0, "livraison partielle : le reliquat n'est pas bloqué");
  assert.equal(J(run(`cmdConflitsActifs_(["CV-MC8"], ["M1"])`)).length, 1, "livraison complète : toujours bloquée");
  console.log("✓ livraison partielle : reprogrammation avec le même N° de commande : OK");
}

// 8c. Comptes sur plusieurs sites
{
  assert.equal(run(`siteAutorise_({ SITE: "Dakar, Diamniadio" }, "Diamniadio")`), true);
  assert.equal(run(`siteAutorise_({ SITE: "Dakar, Diamniadio" }, "Bassam")`), false);
  assert.equal(run(`siteAutorise_({ SITE: "Dakar" }, "Diamniadio")`), false);
  assert.equal(run(`siteAutorise_({ SITE: "" }, "Bassam")`), true, "sans site : tous les sites");
  console.log("✓ comptes sur plusieurs sites : OK");
}

// 9. Archives des photos : écriture rapide en archive, résolution à la lecture, migration vérifiée
{
  const faux = (entete) => { const lignes = [entete]; return { lignes,
    getLastRow: () => lignes.length, appendRow: (r) => { lignes.push(r.slice()); },
    getRange: (l, c, nl = 1, nc = 1) => ({
      getValues: () => { const o = []; for (let i = 0; i < nl; i++) { const r = []; for (let j = 0; j < nc; j++) r.push((lignes[l - 1 + i] || [])[c - 1 + j] ?? ""); o.push(r); } return o; },
      getValue: () => (lignes[l - 1] || [])[c - 1] ?? "",
      setValue: (v) => { lignes[l - 1][c - 1] = v; },
      setValues: (vv) => { vv.forEach((r, i) => { lignes[l - 1 + i] = lignes[l - 1 + i] || []; r.forEach((v, j) => { lignes[l - 1 + i][c - 1 + j] = v; }); }); },
    }), getSheets() { return [this]; }, setName() {} }; };
  const medias = faux(["ID", "ExpId", "Type", "DataUrl", "ActeurEmail", "Timestamp"]);
  const archive = faux([]); archive.lignes.length = 0;   // vide : l'archive est créée à la première photo
  const props = {};
  ctx.__medias = medias; ctx.__archive = archive; ctx.__props = props;
  ctx.__sheetToObjects = null;
  run(`
    getSheet = function(nom) { return nom === "MEDIAS" ? __medias : { getLastRow: function() { return 1; } }; };
    propsF_ = function() { return { getProperty: function(k) { return __props[k] || null; }, setProperty: function(k, v) { __props[k] = v; } }; };
    SpreadsheetApp = { flush: function() {}, openById: function() { return __archive; }, create: function() { return { getSheets: function() { return [__archive]; }, getId: function() { return "ARCH1"; } }; } };
    DriveApp = { getFileById: function() { throw new Error("pas de Drive en test"); } };
    LockService = { getScriptLock: function() { return { waitLock: function() {}, releaseLock: function() {} }; } };
    sheetToObjects = function(sh, col) {
      return sh.lignes.slice(1).map(function(r) { return { ID: r[0], EXP_ID: r[1], TYPE: r[2], DATA_URL: r[3], ACTEUR_EMAIL: r[4], TIMESTAMP: r[5] }; });
    };
    assertAdmin = function() { return { EMAIL: "a@b" }; };
  `);
  const grosse = "data:image/jpeg;base64," + "A".repeat(5000);
  // Écriture : l'image part en archive, MEDIAS garde un marqueur
  const idNouveau = run(`addMediaInternal("EXP1", "plaque", ${JSON.stringify(grosse)}, "g@dmc", "ts")`);
  assert.equal(archive.lignes.length, 2, "en-tête + l'image dans l'archive");
  assert.equal(archive.lignes[1].slice(1).map((m) => m.slice(1)).join(""), grosse);
  assert.ok(archive.lignes[1].slice(1).every((m) => m.length <= 45000), "aucune cellule au-delà de la limite");
  assert.equal(medias.lignes[1][3], "@arch:ARCH1", "MEDIAS ne garde que le marqueur");
  // Petite image : reste en place (pas d'aller-retour inutile)
  run(`addMediaInternal("EXP1", "constat", "data:x", "g@dmc", "ts")`);
  assert.equal(medias.lignes[2][3], "data:x");
  // Lecture : l'image réelle revient, quel que soit le stockage
  const lus = J(run(`getMedias({ expId: "EXP1" })`));
  assert.equal(lus.find((m) => m.type === "plaque").dataUrl, grosse);
  assert.equal(lus.find((m) => m.type === "constat").dataUrl, "data:x");
  // Migration : une ancienne ligne volumineuse passe en archive après contrôle, sans rien perdre
  medias.lignes.push(["OLD1", "EXP2", "permis", "data:old" + "B".repeat(6000), "g@dmc", "ts"]);
  const rapport = J(run(`migrerMedias({ acteurEmail: "a@b", secondes: 20 })`));
  assert.equal(rapport.ok, true); assert.equal(rapport.migrees, 1); assert.equal(rapport.termine, true);
  assert.equal(medias.lignes[3][3], "@arch:ARCH1");
  assert.equal(J(run(`getMedias({ expId: "EXP2" })`))[0].dataUrl, "data:old" + "B".repeat(6000));
  // Relancer ne refait rien
  assert.equal(J(run(`migrerMedias({ acteurEmail: "a@b", secondes: 20 })`)).migrees, 0);
  // Grande image (> limite de cellule) : découpée en morceaux et recollée à l'identique
  const enorme = "data:image/jpeg;base64," + "+=-".repeat(43400);
  run(`addMediaInternal("EXP4", "vehicule_charge", ${JSON.stringify(enorme)}, "g@dmc", "ts")`);
  assert.equal(J(run(`getMedias({ expId: "EXP4" })`))[0].dataUrl, enorme, "image de 130 000 caractères restituée à l'identique");
  // Si l'archive est inutilisable, la photo est quand même enregistrée (le terrain ne bloque jamais)
  run(`archiveMediasActive_ = function() { throw new Error("archive HS"); }`);
  run(`addMediaInternal("EXP3", "plaque", ${JSON.stringify(grosse)}, "g@dmc", "ts")`);
  assert.equal(medias.lignes[medias.lignes.length - 1][3], grosse, "repli sur l'ancien stockage");
  console.log("✓ archives des photos : écriture, lecture, migration vérifiée, repli : OK");
}
