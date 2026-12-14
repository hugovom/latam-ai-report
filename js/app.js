"use strict";
/* Everything happens in this tab. The page only downloads its own files (schema, extensions,
   codelists, mappings, form, translations, example); it sends no data, uses no browser storage
   and loads nothing from other domains. */

const $ = s => document.querySelector(s);
const app = $("#app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]);
const domId = p => "f_" + p.replace(/\./g, "__");

let S;              // base schema with the form's extensions merged in
let F;              // form/form.json
let LOC = {};       // locale/{es,en}.json
let CL = {};        // codelists by file name: [{Code, Title, Description}]
let MAP = {};       // mapping tables
let EXT = [];       // extension metadata, in form order
let ORIGIN = {};    // schema path -> extension that adds it
let EXAMPLE;
let L = "es", R = {}, paso = 0, vista = "form", errores = {}, tab = "nativo", confirmarBorrado = false;

const t = k => { const v = k.split(".").reduce((o, p) => o == null ? o : o[p], LOC[L]); return v == null ? "" : v; };

/* ---------- loading ---------- */
const getJSON = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
const getText = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.text(); });

function parseCSV(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.length > 1 || r[0]);
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

function mergePatch(target, patch) { // RFC 7396, as OCDS extensions use
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return structuredClone(patch);
  const out = (target && typeof target === "object" && !Array.isArray(target)) ? structuredClone(target) : {};
  for (const [k, v] of Object.entries(patch)) { if (v === null) delete out[k]; else out[k] = mergePatch(out[k], v); }
  return out;
}

function* walk(node, path = "") {
  for (const [k, child] of Object.entries(node.properties || {})) {
    const p = path ? path + "." + k : k;
    yield [p, child]; yield* walk(child, p);
  }
}

async function cargar() {
  [F, S, LOC.es, LOC.en, EXAMPLE] = await Promise.all(["form/form.json", "schema/report-schema.json", "locale/es.json", "locale/en.json", "example/report.json"].map(getJSON));
  const basePaths = new Set([...walk(S)].map(([p]) => p));
  const baseLists = new Set([...walk(S)].map(([, n]) => (n.items || n).codelist).filter(Boolean));
  await Promise.all([...baseLists].map(async n => { CL[n] = parseCSV(await getText("codelists/" + n)); }));
  for (const name of F.extensions) {
    const [meta, patch] = await Promise.all([getJSON(`extensions/${name}/extension.json`), getJSON(`extensions/${name}/report-schema.json`)]);
    S = mergePatch(S, patch);
    for (const [p] of walk(patch)) if (!basePaths.has(p) && !(p in ORIGIN)) ORIGIN[p] = name;
    for (const file of meta.codelists) {
      const rows = parseCSV(await getText(`extensions/${name}/codelists/${file}`));
      if (file.startsWith("+")) CL[file.slice(1)] = (CL[file.slice(1)] || []).concat(rows); else CL[file] = rows;
    }
    EXT.push(Object.assign({ id: name }, meta));
  }
  const tables = ["oecd", "oecd-codes", "oecd-severity", "aiid"];
  (await Promise.all(tables.map(n => getText(`mapping/${n}.csv`)))).forEach((txt, i) => { MAP[tables[i]] = parseCSV(txt); });
}

/* ---------- schema helpers ---------- */
function nodo(path) { let n = S; for (const p of path.split(".")) { n = n && n.properties && n.properties[p]; } return n; }
function requerido(item) {
  if ("required" in item) return item.required;
  const parts = item.path.split("."), key = parts.pop();
  const parent = parts.length ? nodo(parts.join(".")) : S;
  return !!(parent && parent.required && parent.required.includes(key));
}
const listaDe = path => { const n = nodo(path); return n && (n.items || n).codelist; };
const codigos = path => (CL[listaDe(path)] || []).map(r => r.Code);
function widget(path) {
  const n = nodo(path);
  if (n.type === "boolean") return "bool";
  if (n.type === "array") return n.items.format === "uri" ? "urls" : "multi";
  if (n.codelist) return n.codelist === "country.csv" ? "select" : "single";
  if (n.format === "date") return "date";
  if (n.format === "email") return "email";
  return (n.maxLength || 0) > 200 ? "textarea" : "text";
}
const items = () => F.steps.flatMap(s => s.items.map(i => Object.assign({ step: s.id }, i)));
const campos = () => items().filter(i => i.path);
const stepIds = () => ["start", ...F.steps.map(s => s.id), "review"];
function visible(i) {
  if (!i.showIf) return true;
  return [].concat(i.showIf).every(c => {
    const v = R[c.path];
    if ("equals" in c) return v === c.equals;
    if ("contains" in c) return Array.isArray(v) && v.includes(c.contains);
    return true;
  });
}
const vacio = v => v == null || v === "" || (Array.isArray(v) && v.filter(x => String(x).trim() !== "").length === 0);
const limpio = v => Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean) : (typeof v === "string" ? v.trim() : v);
const etiquetaCodigo = (path, code) => {
  const list = listaDe(path), key = list.replace(/\.csv$/, "");
  return (LOC[L].codes[key] || {})[code] || ((CL[list] || []).find(r => r.Code === code) || {}).Title || code;
};
const textoCampo = (path, k) => ((LOC[L].fields[path] || {})[k]) || "";
const dependencias = () => new Set(items().flatMap(i => i.showIf ? [].concat(i.showIf).map(c => c.path) : []));

function reiniciar() {
  R = {}; errores = {};
  campos().forEach(i => {
    const n = nodo(i.path), w = widget(i.path);
    if ("default" in n) R[i.path] = n.default;
    if (w === "multi") R[i.path] = [];
    if (w === "urls") R[i.path] = [""];
  });
}
function cargarReporte(obj) {
  reiniciar();
  campos().forEach(i => {
    const v = i.path.split(".").reduce((o, p) => o == null ? o : o[p], obj);
    if (v !== undefined) R[i.path] = structuredClone(v);
  });
}

/* ---------- personal data ---------- */
const PATRONES = [
  ["email", /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi],
  ["rut", /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK](?![\w])/g],
  ["cpf", /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g],
  ["curp", /\b[A-Z][AEIOUX][A-Z]{2}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/gi],
  ["usuario", /(^|[\s(])(@[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])+)/g],
  ["telefono", /\+?\d[\d\s().-]{6,}\d/g]
];
function detectar(texto) {
  const s = String(texto || ""), hall = [];
  for (const [tipo, re] of PATRONES) {
    re.lastIndex = 0; let m;
    while ((m = re.exec(s))) {
      let ini = m.index, txt = m[0];
      if (tipo === "usuario") { ini += m[1].length; txt = m[2]; }
      if (tipo === "telefono") {
        if ((txt.match(/\d/g) || []).length < 8) continue;
        if (/^\d{4}-\d{2}-\d{2}$/.test(txt.trim())) continue;
      }
      const fin = ini + txt.length;
      if (hall.some(h => ini < h.fin && fin > h.ini)) continue;
      hall.push({ tipo, txt, ini, fin });
    }
  }
  return hall.sort((a, b) => a.ini - b.ini);
}
function hallazgos() {
  return campos().filter(i => F.checkPersonalData.includes(i.path) && visible(i) && R[i.path])
    .map(i => ({ i, h: detectar(R[i.path]) })).filter(x => x.h.length);
}
function quitarDatos(path) {
  let out = R[path];
  for (const x of detectar(out).reverse()) out = out.slice(0, x.ini) + t("ui.pii_removido") + out.slice(x.fin);
  R[path] = out;
}

/* ---------- export ---------- */
function setRuta(o, ruta, v) { const p = ruta.split("."); let x = o; p.slice(0, -1).forEach(k => { x[k] = x[k] || {}; x = x[k]; }); x[p[p.length - 1]] = v; }
const conValor = () => campos().filter(i => visible(i) && !vacio(R[i.path]));
function vistaNativa() {
  const o = { schemaVersion: S.version, extensions: F.extensions.slice(), date: new Date().toISOString().slice(0, 10), language: "es", prototype: true };
  conValor().forEach(i => setRuta(o, i.path, limpio(R[i.path])));
  return o;
}
function valorOCDE(path) {
  const v = limpio(R[path]), list = listaDe(path);
  if (!list) return v;
  const one = code => {
    if (list === "country.csv") return (CL[list].find(r => r.Code === code) || {}).Title || code;
    const m = MAP["oecd-codes"].find(r => r.codelist === list && r.code === code);
    return m ? m.oecd_value : code;
  };
  return Array.isArray(v) ? [...new Set(v.map(one))] : one(v);
}
function severidad() {
  const o = R["harm.occurrence"]; if (!o) return null;
  const s = R["harm.severity"] || "";
  const row = MAP["oecd-severity"].find(r => r.occurrence === o && r.severity === s) || MAP["oecd-severity"].find(r => r.occurrence === o && r.severity === "*");
  return row ? row.oecd_value : null;
}
const criterios = () => {
  const m = new Map();
  MAP.oecd.forEach(r => { if (!m.has(r.criterion)) m.set(r.criterion, { n: +r.criterion, name: r.criterion_name, mandatory: r.mandatory === "true", rows: [] }); m.get(r.criterion).rows.push(r); });
  return [...m.values()];
};
function vistaOCDE() {
  const crit = {}, faltan = [], analistas = [];
  const vis = new Set(conValor().map(i => i.path));
  for (const c of criterios()) {
    const key = c.n + ". " + c.name;
    if (!c.rows.some(r => r.path)) { analistas.push(key); continue; }
    let val = {};
    if (c.n === 10) { const s = severidad(); if (s) val = { value: s }; }
    else c.rows.filter(r => r.path && vis.has(r.path)).forEach(r => { val[r.oecd_field || "value"] = valorOCDE(r.path); });
    const ks = Object.keys(val);
    if (ks.length) crit[key] = (ks.length === 1 && ks[0] === "value") ? val.value : val;
    else if (c.mandatory) faltan.push(key);
  }
  const k4 = "4. Submitter information";
  if (crit[k4] && R["reporter.isMinor"] === true) crit[k4].contact = "Not collected (reporter under 18)";
  const ext = {};
  conValor().filter(i => ORIGIN[i.path]).forEach(i => { ext[i.path] = limpio(R[i.path]); });
  return {
    framework: "OECD (2025), Towards a common reporting framework for AI incidents",
    generated_by: "latam-ai-report schema " + S.version + " (prototype)",
    criteria: crit, mandatory_missing: faltan, left_for_analysts: analistas, extensions: ext
  };
}
function vistaAIID() {
  const o = { _note: "Approximation of AI Incident Database submission fields. Generated by latam-ai-report schema " + S.version + " (prototype). Not submitted." };
  const vis = new Set(conValor().map(i => i.path));
  MAP.aiid.forEach(r => {
    if (!vis.has(r.path)) return;
    const v = limpio(R[r.path]);
    if (r.aiid_field === "url") { o.url = v[0]; if (v.length > 1) o.other_urls = v.slice(1); }
    else if (["deployers", "developers", "harmed_parties", "implicated_systems", "submitters"].includes(r.aiid_field)) o[r.aiid_field] = [v];
    else o[r.aiid_field] = v;
  });
  if (!o.submitters) o.submitters = ["Anonymous"];
  o.language = "es";
  if (R["incident.country"]) o.country = valorOCDE("incident.country");
  if (!o.url) o._missing = "url (the AIID requires a public link to a report about the incident)";
  return o;
}
const vistas = { nativo: vistaNativa, ocde: vistaOCDE, aiid: vistaAIID };

/* ---------- render ---------- */
function render() {
  document.documentElement.lang = L;
  document.title = t("ui.titulo_pagina") + " · prototipo";
  $("#brand").textContent = t("ui.marca");
  $("#vForm").textContent = t("ui.vista_form"); $("#vEsq").textContent = t("ui.vista_esquema");
  $("#vForm").setAttribute("aria-pressed", vista === "form"); $("#vEsq").setAttribute("aria-pressed", vista === "esquema");
  $("#bLang").textContent = t("ui.idioma");
  $("#banner").innerHTML = "<b>" + esc(t("ui.banner")) + "</b>";
  $("#foot").innerHTML = esc(t("ui.pie")) + ' <a href="https://www.oecd.org/en/publications/towards-a-common-reporting-framework-for-ai-incidents_f326d4ac-en.html" rel="noreferrer" target="_blank">OCDE</a> · <a href="https://incidentdatabase.ai/" rel="noreferrer" target="_blank">AIID</a> · <a href="https://github.com/hugovom/latam-ai-report" rel="noreferrer" target="_blank">GitHub</a>';
  if (vista === "esquema") { app.innerHTML = renderEsquema(); return; }
  const ids = stepIds(), id = ids[paso];
  let h = "";
  if (id !== "start") h += progreso(ids);
  if (id === "start") h += renderInicio();
  else if (id === "review") h += renderRevision();
  else h += renderPaso(F.steps.find(s => s.id === id));
  app.innerHTML = h;
}
function progreso(ids) {
  return '<nav aria-label="Pasos"><ol class="steps">' + ids.slice(1).map((id, i) => {
    const n = i + 1;
    return '<li><button data-ir="' + n + '" class="' + (n < paso ? "done" : "") + '"' + (n === paso ? ' aria-current="step"' : "") + ">" + esc(t("steps." + id)) + "</button></li>";
  }).join("") + '</ol></nav><p class="stepn">' + esc(fmt(t("ui.paso_de"), { n: paso, t: ids.length - 1 })) + "</p>";
}
function renderInicio() {
  return "<h1>" + esc(t("ui.inicio_titulo")) + '</h1><p class="lead">' + esc(t("ui.inicio_intro")) + "</p>" +
    '<div class="note"><strong>' + esc(t("ui.inicio_priv_titulo")) + '</strong><ul class="priv">' + t("ui.inicio_priv").map(x => "<li>" + esc(x) + "</li>").join("") + "</ul></div>" +
    '<p class="warn"><strong>' + esc(t("ui.emergencia")) + "</strong></p>" +
    '<div class="nav"><button class="btn" data-acc="siguiente">' + esc(t("ui.empezar")) + '</button><button class="btn sec" data-acc="ejemplo">' + esc(t("ui.ejemplo")) + "</button></div>";
}
function renderPaso(step) {
  const ids = stepIds();
  return "<h1>" + esc(t("steps." + step.id)) + "</h1>" + step.items.map(itemHTML).join("") +
    '<div class="nav"><button class="btn sec" data-acc="atras">' + esc(t("ui.atras")) + '</button><button class="btn" data-acc="siguiente">' +
    esc(paso === ids.length - 2 ? t("steps.review") : t("ui.siguiente")) + "</button></div>";
}
function etiqueta(i) {
  return esc(textoCampo(i.path, "label")) + '<span class="tag">' + esc(requerido(i) ? t("ui.obligatorio") : t("ui.opcional")) + "</span>";
}
function ayuda(i) { const a = textoCampo(i.path, "ayuda"); return a ? '<p class="help" id="h_' + domId(i.path) + '">' + esc(a) + "</p>" : ""; }
function itemHTML(i) {
  if (!visible(i)) return "";
  if (i.note) { const n = LOC[L].notes[i.note]; return '<div class="note" role="note"><strong>' + esc(n.label) + "</strong>" + esc(n.ayuda) + "</div>"; }
  const p = i.path, id = domId(p), v = R[p], n = nodo(p), w = widget(p);
  const err = errores[p] ? '<p class="errmsg" role="alert">' + esc(errores[p]) + "</p>" : "";
  const desc = textoCampo(p, "ayuda") ? ' aria-describedby="h_' + id + '"' : "";
  const inv = errores[p] ? ' aria-invalid="true"' : "";
  const lab = '<label for="' + id + '">' + etiqueta(i) + "</label>" + ayuda(i);
  switch (w) {
    case "text": case "email":
      return '<div class="q">' + lab + '<input id="' + id + '" data-c="' + p + '" type="' + (w === "email" ? "email" : "text") + '" maxlength="' + (n.maxLength || 200) + '" value="' + esc(v || "") + '" autocomplete="off"' + desc + inv + ">" + err + "</div>";
    case "textarea":
      return '<div class="q">' + lab + '<textarea id="' + id + '" data-c="' + p + '" rows="6" maxlength="' + n.maxLength + '"' + desc + inv + ">" + esc(v || "") + '</textarea><div class="count" id="n_' + id + '">' + (v || "").length + " / " + n.maxLength + " " + esc(t("ui.caracteres")) + "</div>" + err + "</div>";
    case "date":
      return '<div class="q">' + lab + '<input id="' + id + '" data-c="' + p + '" type="date" max="' + new Date().toISOString().slice(0, 10) + '" value="' + esc(v || "") + '"' + desc + ">" + err + "</div>";
    case "select":
      return '<div class="q">' + lab + '<select id="' + id + '" data-c="' + p + '"' + desc + inv + '><option value="">' + esc(t("chooseCountry")) + "</option>" +
        codigos(p).map(c => '<option value="' + c + '"' + (v === c ? " selected" : "") + ">" + esc(etiquetaCodigo(p, c)) + "</option>").join("") + "</select>" + err + "</div>";
    case "single": case "multi": case "bool": {
      const multi = w === "multi";
      const opts = w === "bool" ? ["true", "false"] : codigos(p);
      const label = c => w === "bool" ? (textoCampo(p, "options") || {})[c] || c : etiquetaCodigo(p, c);
      const on = c => w === "bool" ? String(v) === c : (multi ? (v || []).includes(c) : v === c);
      return '<fieldset class="q"' + desc + inv + "><legend>" + etiqueta(i) + "</legend>" + ayuda(i) +
        opts.map(c => '<label class="opt"><input type="' + (multi ? "checkbox" : "radio") + '" name="' + id + '" id="' + id + "_" + c + '" data-c="' + p + '" value="' + c + '"' + (on(c) ? " checked" : "") + "><span>" + esc(label(c)) + "</span></label>").join("") + err + "</fieldset>";
    }
    case "urls": {
      const l = (v && v.length) ? v : [""];
      return '<div class="q"><label for="' + id + '_0">' + etiqueta(i) + "</label>" + ayuda(i) +
        l.map((u, k) => '<div class="urlrow"><input type="url" id="' + id + "_" + k + '" data-c="' + p + '" data-i="' + k + '" value="' + esc(u) + '" placeholder="https://" inputmode="url" autocomplete="off"' + desc + ">" +
          (l.length > 1 ? '<button class="btn sec small" data-quitar-url="' + k + '" data-p="' + p + '">' + esc(t("ui.quitar")) + "</button>" : "") + "</div>").join("") +
        '<button class="btn sec small" data-acc="url" data-p="' + p + '">' + esc(t("ui.agregar_url")) + "</button>" + err + "</div>";
    }
  }
  return "";
}
function textoValor(i) {
  const v = R[i.path], w = widget(i.path);
  if (vacio(v)) return null;
  if (w === "bool") return (textoCampo(i.path, "options") || {})[String(v)];
  if (w === "single" || w === "select") return etiquetaCodigo(i.path, v);
  if (w === "multi") return v.map(c => etiquetaCodigo(i.path, c)).join("; ");
  if (w === "urls") return limpio(v).join("\n");
  return v;
}
const faltantes = () => campos().filter(i => requerido(i) && visible(i) && vacio(R[i.path]));
function renderRevision() {
  const ids = stepIds();
  let h = "<h1>" + esc(t("ui.revision_titulo")) + "</h1>";
  const f = faltantes();
  if (f.length) h += '<div class="warn"><strong>' + esc(t("ui.faltantes")) + "</strong><ul>" +
    f.map(i => "<li>" + esc(textoCampo(i.path, "label")) + ' — <a href="#" data-ir="' + ids.indexOf(i.step) + '" data-foco="' + i.path + '">' + esc(t("ui.ir")) + "</a></li>").join("") + "</ul></div>";
  const hz = hallazgos();
  h += "<h2>" + esc(t("ui.pii_titulo")) + "</h2>";
  if (hz.length) {
    h += '<div class="warn"><strong>' + esc(t("ui.pii_intro")) + '</strong><ul class="pii">' +
      hz.map(x => "<li>" + x.h.map(y => esc(t("personalData." + y.tipo)) + ": <code>" + esc(y.txt) + "</code>").join(", ") + " " + esc(t("ui.pii_en")) + " «" + esc(textoCampo(x.i.path, "label")) + '» <button class="btn sec small" data-pii="' + x.i.path + '">' + esc(t("ui.pii_quitar")) + "</button></li>").join("") +
      "</ul></div>";
  } else h += '<p class="okbox">' + esc(t("ui.pii_ok")) + "</p>";
  h += '<p class="help">' + esc(t("ui.pii_recordatorio")) + "</p>";
  h += "<h2>" + esc(t("ui.resumen")) + "</h2>";
  F.steps.forEach(s => {
    const filas = s.items.filter(i => i.path && visible(i));
    h += '<div class="card"><div class="sumhead"><h3>' + esc(t("steps." + s.id)) + '</h3><button class="btn sec small" data-ir="' + ids.indexOf(s.id) + '">' + esc(t("ui.editar")) + '</button></div><dl class="sum">' +
      filas.map(i => { const tv = textoValor(i); return "<dt>" + esc(textoCampo(i.path, "label")) + "</dt><dd" + (tv ? "" : ' class="muted"') + ">" + esc(tv || t("ui.sin_respuesta")).replace(/\n/g, "<br>") + "</dd>"; }).join("") + "</dl></div>";
  });
  h += "<h2>" + esc(t("ui.exportar")) + "</h2>";
  h += '<div class="tabs" role="tablist">' + ["nativo", "ocde", "aiid"].map(k => '<button role="tab" data-tab="' + k + '" aria-selected="' + (tab === k) + '">' + esc(t("ui.tab_" + k)) + "</button>").join("") + "</div>";
  h += '<p class="help">' + esc(t("ui.desc_" + tab)) + "</p>";
  if (hz.length) h += '<p class="warn"><strong>' + esc(t("ui.pii_aviso_export")) + "</strong></p>";
  h += '<pre id="json" tabindex="0" aria-label="JSON">' + esc(JSON.stringify(vistas[tab](), null, 2)) + "</pre>";
  h += '<div class="row"><button class="btn" data-acc="descargar">' + esc(t("ui.descargar")) + '</button><button class="btn sec" data-acc="copiar">' + esc(t("ui.copiar")) + '</button><span class="status" id="status" aria-live="polite">' + esc(t("ui.descarga_nota")) + "</span></div>";
  h += '<p class="note">' + esc(t("ui.no_envia")) + "</p>";
  h += '<div class="nav"><button class="btn sec" data-acc="atras">' + esc(t("ui.atras")) + '</button><button class="btn danger" data-acc="borrar">' + esc(confirmarBorrado ? t("ui.borrar_confirmar") : t("ui.borrar")) + "</button></div>";
  return h;
}
function renderEsquema() {
  const crit = criterios(), cub = crit.filter(c => c.rows.some(r => r.path));
  let h = "<h1>" + esc(t("ui.esquema_titulo")) + "</h1><p>" + esc(t("ui.esquema_intro")) + "</p>";
  h += '<p class="note">' + esc(fmt(t("ui.esquema_cobertura"), { n: cub.length, m: cub.filter(c => c.mandatory).length })) + "</p>";
  h += "<h2>" + esc(t("ui.preguntas_titulo")) + '</h2><div class="tablewrap"><table><thead><tr><th>' + esc(t("ui.col_pregunta")) + "</th><th>" + esc(t("ui.col_campo")) + "</th><th>" + esc(t("ui.col_ocde")) + "</th><th>" + esc(t("ui.col_aiid")) + "</th></tr></thead><tbody>";
  campos().forEach(i => {
    const o = MAP.oecd.filter(r => r.path === i.path).map(r => '<span class="pill' + (r.mandatory === "true" ? " m" : "") + '">' + r.criterion + ". " + esc(r.criterion_name) + (r.oecd_field ? " · " + esc(r.oecd_field) : "") + "</span>").join(" ");
    const a = MAP.aiid.filter(r => r.path === i.path).map(r => "<code>" + esc(r.aiid_field) + "</code>").join(" ");
    const ext = ORIGIN[i.path] ? ' <span class="pill x">' + esc(t("ui.extension")) + ": " + esc((EXT.find(e => e.id === ORIGIN[i.path]).name || {})[L]) + "</span>" : "";
    h += "<tr><td>" + esc(textoCampo(i.path, "label")) + "</td><td><code>" + esc(i.path) + "</code>" + ext + "</td><td>" + (o || "—") + "</td><td>" + (a || "—") + "</td></tr>";
  });
  h += "</tbody></table></div>";
  h += "<h2>" + esc(t("ui.criterios_titulo")) + '</h2><div class="tablewrap"><table><thead><tr><th>' + esc(t("ui.col_n")) + "</th><th>" + esc(t("ui.col_criterio")) + "</th><th>" + esc(t("ui.col_cubierto")) + "</th></tr></thead><tbody>";
  crit.forEach(c => {
    const ps = c.rows.filter(r => r.path).map(r => "<code>" + esc(r.path) + "</code>");
    h += "<tr><td>" + c.n + "</td><td>" + esc(c.name) + (c.mandatory ? ' <span class="pill m">' + esc(t("ui.obligatorio_ocde")) + "</span>" : "") + "</td><td>" +
      (ps.length ? ps.join("<br>") : '<span class="muted">' + esc(t("ui.analista")) + "</span>") + "</td></tr>";
  });
  h += "</tbody></table></div>";
  h += "<h2>" + esc(t("ui.archivos_titulo")) + "</h2><ul>" + t("ui.archivos").map(([f, d]) => '<li><a href="https://github.com/hugovom/latam-ai-report/tree/master/' + f + '" rel="noreferrer" target="_blank"><code>' + esc(f) + "</code></a>: " + esc(d) + "</li>").join("") + "</ul>";
  h += "<h3>" + esc(t("ui.col_ext")) + "</h3><ul>" + EXT.map(e => "<li><strong>" + esc(e.name[L]) + "</strong> (<code>" + esc(e.id) + "</code>): " + esc(e.description[L]) + "</li>").join("") + "</ul>";
  return h;
}

/* ---------- actions ---------- */
function validarPaso(id) {
  errores = {};
  const s = F.steps.find(x => x.id === id); if (!s) return true;
  s.items.filter(i => i.path && visible(i)).forEach(i => {
    const p = i.path, v = R[p], w = widget(p);
    if (requerido(i) && vacio(v)) errores[p] = t("ui.falta");
    if (w === "email" && v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())) errores[p] = t("ui.email_invalido");
    if (w === "urls" && limpio(v || []).some(u => !/^https?:\/\/\S+\.\S+/.test(u))) errores[p] = t("ui.url_invalida");
  });
  return !Object.keys(errores).length;
}
function ir(n, foco) {
  paso = Math.max(0, Math.min(n, stepIds().length - 1)); confirmarBorrado = false;
  render(); window.scrollTo(0, 0);
  const el = foco ? document.querySelector('[data-c="' + foco + '"]') : app.querySelector("h1");
  if (el) { if (!foco) el.setAttribute("tabindex", "-1"); el.focus({ preventScroll: !!foco }); if (foco) el.scrollIntoView({ block: "center" }); }
}
function estado(msg) { const s = $("#status"); if (s) s.textContent = msg; }
const textoExport = () => JSON.stringify(vistas[tab](), null, 2);
function descargar() {
  try {
    const b = new Blob([textoExport()], { type: "application/json" }), a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = "incident-report-" + tab + ".json";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) { /* some viewers block downloads */ }
  estado(t("ui.descarga_nota"));
}
function copiar() {
  const txt = textoExport(), ok = () => estado(t("ui.copiado"));
  const respaldo = () => { const ta = document.createElement("textarea"); ta.value = txt; ta.setAttribute("readonly", ""); ta.className = "sr"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); ok(); } catch (e) { } ta.remove(); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(ok, respaldo); else respaldo();
}
const reRender = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };

function bindGlobal() {
  $("#vForm").onclick = () => { vista = "form"; render(); };
  $("#vEsq").onclick = () => { vista = "esquema"; render(); };
  $("#bLang").onclick = () => { L = L === "es" ? "en" : "es"; if (Object.keys(errores).length) validarPaso(stepIds()[paso]); render(); };
  const deps = dependencias();
  app.addEventListener("input", e => {
    const el = e.target, p = el.dataset.c; if (!p) return;
    const w = widget(p);
    if (w === "urls") { R[p][+el.dataset.i] = el.value; return; }
    if (["text", "email", "textarea"].includes(w)) {
      R[p] = el.value;
      const n = document.getElementById("n_" + domId(p)); if (n) n.textContent = el.value.length + " / " + nodo(p).maxLength + " " + t("ui.caracteres");
    }
  });
  app.addEventListener("change", e => {
    const el = e.target, p = el.dataset.c; if (!p) return;
    const w = widget(p);
    if (w === "multi") { const s = new Set(R[p] || []); el.checked ? s.add(el.value) : s.delete(el.value); R[p] = codigos(p).filter(c => s.has(c)); }
    else if (w === "bool") R[p] = el.value === "true";
    else if (["single", "select", "date"].includes(w)) R[p] = el.value;
    else return;
    if (errores[p] && !vacio(R[p])) delete errores[p];
    if (deps.has(p) || ["single", "multi", "bool"].includes(w)) {
      const foco = el.id; reRender();
      const f = document.getElementById(foco); if (f) f.focus({ preventScroll: true });
    }
  });
  app.addEventListener("click", e => {
    const b = e.target.closest("button,a"); if (!b) return;
    const d = b.dataset;
    if (d.ir !== undefined) { e.preventDefault(); ir(+d.ir, d.foco); return; }
    if (d.tab) { tab = d.tab; reRender(); app.querySelector('[data-tab="' + tab + '"]').focus(); return; }
    if (d.pii) { quitarDatos(d.pii); reRender(); return; }
    if (d.quitarUrl !== undefined) { R[d.p].splice(+d.quitarUrl, 1); render(); return; }
    switch (d.acc) {
      case "siguiente": {
        if (!validarPaso(stepIds()[paso])) {
          render(); const k = Object.keys(errores)[0]; const el = document.querySelector('[data-c="' + k + '"]');
          if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: "center" }); } return;
        }
        ir(paso + 1); break;
      }
      case "atras": errores = {}; ir(paso - 1); break;
      case "ejemplo": cargarReporte(EXAMPLE); ir(stepIds().length - 1); break;
      case "url": R[d.p] = (R[d.p] || []).concat([""]); render(); { const l = app.querySelectorAll('input[data-c="' + d.p + '"]'); l[l.length - 1].focus(); } break;
      case "descargar": descargar(); break;
      case "copiar": copiar(); break;
      case "borrar":
        if (!confirmarBorrado) { confirmarBorrado = true; reRender(); app.querySelector('[data-acc="borrar"]').focus(); }
        else { confirmarBorrado = false; reiniciar(); tab = "nativo"; ir(0); }
        break;
    }
  });
}

cargar().then(() => { reiniciar(); bindGlobal(); render(); }).catch(err => {
  console.error(err);
  app.innerHTML = '<p class="warn"><strong>No se pudieron cargar los archivos del formulario.</strong> Abre la página con un servidor local (python3 -m http.server).</p>';
});
