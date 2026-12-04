// Test du connecteur IRIS (sans accès à Google) : node tests/iris.test.mjs
import fs from "node:fs"; import vm from "node:vm"; import assert from "node:assert/strict";
const code = fs.readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8");

function monde(props, reponses) {
  const feuilles = { HEURE_DEPART_FLOTTE: [["ID","Date","ChauffeurId","Plaque","Site","Mouvement","HeureDepart","HeureFin","DureeLivraison","TauxOccupation","LoiDixH","MotifRetard","Commentaire"]],
    FLOTTE_CHAUFFEURS: [["ID","Nom","Plaque","Site","Tel","Actif","Email","Code"], ["C1","Modou","DK-4521-AB","Dakar","", true,"",""], ["C2","Abdou","DK 7788 CD","Dakar","", true,"",""], ["C3","Inactif","DK-0000-ZZ","Dakar","", false,"",""]] };
  const appels = [];
  const feuille = (nom) => ({
    getDataRange: () => ({ getValues: () => feuilles[nom].map(l => l.slice()) }),
    getLastRow: () => feuilles[nom].length,
    getRange: (l, c, nl = 1, nc = 1) => ({
      setNumberFormat() { return this; },
      setValue(v) { feuilles[nom][l - 1][c - 1] = v; return this; },
      setValues(vs) { vs.forEach((row, i) => { feuilles[nom][l - 1 + i] = feuilles[nom][l - 1 + i] || []; row.forEach((v, j) => feuilles[nom][l - 1 + i][c - 1 + j] = v); }); return this; },
    }),
  });
  const ctx = {
    console, Date, JSON, Math, parseInt, isNaN, encodeURIComponent, Object, Array, String,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => feuilles[n] ? feuille(n) : null, insertSheet() {} }) },
    Utilities: { getUuid: () => "abcd1234-0000", formatDate: (d, tz, f) => { const p = new Intl.DateTimeFormat("fr-FR", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {}); return f === "HH:mm" ? `${p.hour}:${p.minute}` : `${p.year}-${p.month}-${p.day}`; } },
    UrlFetchApp: { fetch: (url) => { appels.push(url); const k = Object.keys(reponses).find(x => url.includes(x)); return { getResponseCode: () => k ? 200 : 404, getContentText: () => JSON.stringify(k ? reponses[k] : {}) }; } },
    ScriptApp: { getProjectTriggers: () => [] },
  };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  vm.runInContext("CONFIG.SPREADSHEET_ID='x'", ctx);
  return { ctx, feuilles, appels };
}

const unites = { data: { units: [{ unit_id: 11, number: "DK 4521 AB", label: "Camion 1" }, { unit_id: 12, number: "", label: "Isuzu DK-7788-CD" }, { unit_id: 13, number: "ZZ-1", label: "Hors flotte" }] } };
const routes = { data: { units: [
  { unit_id: 11, routes: [{ type: "stop", start: { time: "2026-12-04T05:00:00Z" } }, { type: "route", start: { time: "2026-12-04T09:40:00Z" } }, { type: "route", start: { time: "2026-12-04T07:55:00Z" } }] },
  { unit_id: 12, routes: [{ type: "route", start: { time: "2026-12-04T10:20:00Z" } }] },
  { unit_id: 13, routes: [{ type: "route", start: { time: "2026-12-04T06:00:00Z" } }] } ] } };

// 1. sans clé : rien ne se passe, aucun appel réseau
{ const { ctx, appels } = monde({}, {});
  const r = vm.runInContext("irisSynchroniser_('2026-12-04')", ctx);
  assert.equal(r.actif, false); assert.equal(appels.length, 0); }

// 2. avec clé : premiers départs, plaques reliées, hors flotte ignoré, LOI 10 h
{ const { ctx, feuilles, appels } = monde({ IRIS_API_KEY: "SECRET" }, { "unit/list.json": unites, "route/list.json": routes });
  const r = vm.runInContext("irisSynchroniser_('2026-12-04')", ctx);
  assert.equal(r.enregistres, 2); assert.equal(r.ajoutes, 2);
  const l = feuilles.HEURE_DEPART_FLOTTE;
  const a = l.find(x => x[3] === "DK-4521-AB"), b = l.find(x => x[3] === "DK 7788 CD");
  assert.equal(a[6], "07:55"); assert.equal(a[10], "NON"); assert.equal(a[12], "IRIS");
  assert.equal(b[6], "10:20"); assert.equal(b[10], "OUI");
  assert.ok(!l.some(x => x[3] === "ZZ-1" || x[3] === "DK-0000-ZZ"));
  assert.ok(appels.every(u => u.includes("key=SECRET")));
  // 3. deuxième passage : mise à jour, pas de doublon
  const r2 = vm.runInContext("irisSynchroniser_('2026-12-04')", ctx);
  assert.equal(r2.ajoutes, 0); assert.equal(r2.misAJour, 2); assert.equal(feuilles.HEURE_DEPART_FLOTTE.length, 3);
  // 4. lecture pour le calcul LOI 10 h
  const t = vm.runInContext("irisDepartsConnus_()", ctx);
  assert.equal(t["2026-12-04|DK4521AB"], "07:55"); assert.equal(t["2026-12-04|DK7788CD"], "10:20"); }

// 5. erreur IRIS : le déclencheur ne plante pas
{ const { ctx } = monde({ IRIS_API_KEY: "SECRET" }, {});
  const r = vm.runInContext("irisSynchroniserAujourdhui()", ctx);
  assert.equal(r.ok, false); assert.ok(!String(r.message).includes("SECRET")); }
console.log("✓ Connecteur IRIS : 5 scénarios réussis");
