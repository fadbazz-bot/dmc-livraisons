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
