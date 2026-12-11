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
    getLastColumn: () => Math.max(...feuilles[nom].map((x) => x.length)),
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

  // Le téléphone est obligatoire en interne (nom facultatif), 8 chiffres au moins
  assert.throws(() => creer("CV-MC901", { contactTel: "" }), /téléphone du contact/);
  assert.throws(() => creer("CV-MC901", { contactTel: "123" }), /téléphone du contact/);
  assert.equal(feuilles.COMMANDES.length, 2, "rien n'est écrit quand le contact manque");
  const sansNom = creer("CV-MC902", { contactNom: "" }); assert.equal(sansNom.expeditions[0].contactNom, "");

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
  assert.deepEqual(defaut, ["/flotte/planning", "/flotte/planifiees"]);
  const act = J(run(`actionsFlotteSimple_()`));
  assert.ok(act.includes("getMonAccesFlotte") && act.includes("assignChauffeurLivraison") && act.includes("replanifierLivraison"), "Kanban : attribuer, valider, replanifier");
  assert.ok(!act.includes("getKpiFlotte") && !act.includes("addUser") && !act.includes("getCarburant"), "le reste est refusé");

  // L'administrateur ajoute des vues ; Planning reste toujours là ; les vues inconnues sont refusées
  assert.throws(() => run(`setVuesFlotteSimple({ vues: ["/flotte/nimporte"] })`), /Vue inconnue/);
  assert.throws(() => run(`setVuesFlotteSimple({ vues: "pas une liste" })`), /inconnue/);
  const ok = J(run(`setVuesFlotteSimple({ vues: ["/flotte/carte"] })`));
  assert.deepEqual(ok.vues, ["/flotte/planning", "/flotte/carte"]);
  assert.ok(J(run(`actionsFlotteSimple_()`)).length > act.length, "plus de vues = plus d'actions permises");
  assert.deepEqual(J(run(`getMonAccesFlotte({ acteurEmail: "chef@dmc" })`)), { niveau: "complet", vues: null });
  run(`ncUser_ = function() { return { ROLE: "chef_flotte", NIVEAU_FLOTTE: "simple" }; };`);
  assert.deepEqual(J(run(`getMonAccesFlotte({ acteurEmail: "chef@dmc" })`)), { niveau: "simple", vues: ["/flotte/planning", "/flotte/carte"] });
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
