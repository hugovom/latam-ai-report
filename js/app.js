"use strict";
/* Todo ocurre en esta pestaña. La página solo descarga sus propios archivos (esquema, textos, ejemplo);
   no envía datos, no usa almacenamiento del navegador y no carga recursos externos. */
let E, T, EJ, L = "es", R = {}, paso = 0, vista = "form", errores = {}, tab = "nativo", confirmarBorrado = false;
const $ = s => document.querySelector(s);
const app = $("#app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const t = k => { const v = k.split(".").reduce((o, p) => o == null ? o : o[p], T[L]); return v == null ? "" : v; };
const fmt = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k]);

Promise.all(["esquema.json", "textos.json", "ejemplo.json"].map(u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); })))
  .then(([e, tx, ej]) => { E = e; T = tx; EJ = ej; reiniciar(); bindGlobal(); render(); })
  .catch(() => { app.innerHTML = '<p class="warn"><strong>No se pudieron cargar los archivos del formulario.</strong> Abre la página con un servidor local (python3 -m http.server).</p>'; });

/* ---------- esquema ---------- */
const campos = () => E.pasos.flatMap(p => p.campos.map(c => Object.assign({ paso: p.id }, c)));
const campo = id => campos().find(c => c.id === id);
const pasosIds = () => ["inicio", ...E.pasos.map(p => p.id), "revision"];
const dependencias = () => new Set(campos().flatMap(c => c.si ? [].concat(c.si).map(s => s.campo) : []));
function visible(c) {
  if (!c.si) return true;
  return [].concat(c.si).every(s => {
    const v = R[s.campo];
    if ("igual" in s) return v === s.igual;
    if ("incluye" in s) return Array.isArray(v) && v.includes(s.incluye);
    return true;
  });
}
const vacio = v => v == null || v === "" || (Array.isArray(v) && v.filter(x => String(x).trim() !== "").length === 0);
function reiniciar() {
  R = {}; errores = {};
  campos().forEach(c => { if (c.defecto) R[c.id] = c.defecto; if (c.tipo === "opciones") R[c.id] = []; if (c.tipo === "lista_urls") R[c.id] = [""]; });
}

/* ---------- datos personales ---------- */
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
  return campos().filter(c => c.revisar_datos && visible(c) && R[c.id]).map(c => ({ c, h: detectar(R[c.id]) })).filter(x => x.h.length);
}
function quitarDatos(id) {
  const s = R[id], h = detectar(s); let out = s;
  for (const x of h.slice().reverse()) out = out.slice(0, x.ini) + t("ui.pii_removido") + out.slice(x.fin);
  R[id] = out;
}

/* ---------- exportación ---------- */
function setRuta(o, ruta, v) { const p = ruta.split("."); let x = o; p.slice(0, -1).forEach(k => { x[k] = x[k] || {}; x = x[k]; }); x[p[p.length - 1]] = v; }
const limpio = v => Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean) : (typeof v === "string" ? v.trim() : v);
const conValor = () => campos().filter(c => c.ruta && visible(c) && !vacio(R[c.id]));
function vistaNativa() {
  const o = { esquema: E.nombre, version: E.version, prototipo: true, idioma_del_formulario: L, creado: new Date().toISOString().slice(0, 10) };
  conValor().forEach(c => { let v = limpio(R[c.id]); if (c.id === "menor" || c.id === "anonimo") v = v === "si"; setRuta(o, c.ruta, v); });
  return o;
}
function valorOCDE(c) {
  const v = limpio(R[c.id]);
  if (c.tipo === "pais") return T.en.paises[v] || v;
  if (c.mapa_ocde) { const a = [].concat(v).map(x => c.mapa_ocde[x] || x); const u = [...new Set(a)]; return Array.isArray(v) ? u : u[0]; }
  return v;
}
function severidad() {
  const o = R.ocurrio; if (!o) return null;
  const g = R.gravedad === "grave" ? "grave" : "*";
  return E.severidad_ocde[o + "|" + g] || E.severidad_ocde[o + "|*"] || null;
}
function vistaOCDE() {
  const crit = {}, faltan = [];
  for (const k of E.ocde_criterios) {
    const key = k.n + ". " + k.nombre;
    let val = {};
    if (k.n === 10) { const s = severidad(); if (s) val = { value: s }; }
    else conValor().filter(c => c.ocde && c.ocde.criterio === k.n && !c.ocde.derivado).forEach(c => { val[c.ocde.subcampo || "value"] = valorOCDE(c); });
    const ks = Object.keys(val);
    if (ks.length) crit[key] = (ks.length === 1 && ks[0] === "value") ? val.value : val;
    else if (k.obligatorio) faltan.push(key);
  }
  if (crit["4. Submitter information"] && R.menor === "si") crit["4. Submitter information"].contact = "Not collected (reporter under 18)";
  const cubiertos = criteriosCubiertos();
  return {
    framework: E.fuentes.ocde.nombre, framework_url: E.fuentes.ocde.url,
    generated_by: E.nombre + " v" + E.version + " (prototype)",
    criteria: crit,
    mandatory_missing: faltan,
    left_for_analysts: E.ocde_criterios.filter(k => !cubiertos.has(k.n)).map(k => k.n + ". " + k.nombre),
    regional_extensions: extensiones()
  };
}
function extensiones() {
  const o = {};
  conValor().filter(c => c.extension && c.id !== "anonimo").forEach(c => { o[c.ruta.split(".").pop()] = c.id === "menor" ? R.menor === "si" : limpio(R[c.id]); });
  return o;
}
function vistaAIID() {
  const o = { _note: "Approximation of AI Incident Database submission fields. Generated by " + E.nombre + " v" + E.version + " (prototype). Not submitted." };
  conValor().filter(c => c.aiid).forEach(c => {
    const v = limpio(R[c.id]);
    if (c.aiid === "url") { o.url = v[0]; if (v.length > 1) o.other_urls = v.slice(1); }
    else if (["deployers", "developers", "harmed_parties", "implicated_systems"].includes(c.aiid)) o[c.aiid] = [v];
    else o[c.aiid] = v;
  });
  o.submitters = o.submitters ? [o.submitters] : ["Anonymous"];
  o.language = "es";
  if (R.pais) o.country = T.en.paises[R.pais];
  if (!o.url) o._missing = "url (AIID requires a public link to a report about the incident)";
  return o;
}
const vistas = { nativo: vistaNativa, ocde: vistaOCDE, aiid: vistaAIID };
function criteriosCubiertos() { return new Set(campos().filter(c => c.ocde).map(c => c.ocde.criterio)); }

/* ---------- render ---------- */
function render() {
  document.documentElement.lang = L;
  document.title = t("ui.titulo_pagina") + " · prototipo";
  $("#brand").textContent = t("ui.marca");
  $("#vForm").textContent = t("ui.vista_form"); $("#vEsq").textContent = t("ui.vista_esquema");
  $("#vForm").setAttribute("aria-pressed", vista === "form"); $("#vEsq").setAttribute("aria-pressed", vista === "esquema");
  $("#bLang").textContent = t("ui.idioma");
  $("#banner").innerHTML = "<b>" + esc(t("ui.banner")) + "</b>";
  $("#foot").innerHTML = esc(t("ui.pie")) + ' <a href="' + E.fuentes.ocde.url + '" rel="noreferrer" target="_blank">OCDE</a> · <a href="https://incidentdatabase.ai/" rel="noreferrer" target="_blank">AIID</a> · <a href="' + E.repositorio + '" rel="noreferrer" target="_blank">GitHub</a>';
  if (vista === "esquema") { app.innerHTML = renderEsquema(); return; }
  const ids = pasosIds(), id = ids[paso];
  let h = "";
  if (id !== "inicio") h += progreso(ids);
  if (id === "inicio") h += renderInicio();
  else if (id === "revision") h += renderRevision();
  else h += renderPaso(E.pasos.find(p => p.id === id));
  app.innerHTML = h;
}
function progreso(ids) {
  return '<nav aria-label="Pasos"><ol class="steps">' + ids.slice(1).map((id, i) => {
    const n = i + 1;
    return '<li><button data-ir="' + n + '" class="' + (n < paso ? "done" : "") + '"' + (n === paso ? ' aria-current="step"' : "") + ">" + esc(t("pasos." + id)) + "</button></li>";
  }).join("") + '</ol></nav><p class="stepn">' + esc(fmt(t("ui.paso_de"), { n: paso, t: ids.length - 1 })) + "</p>";
}
function renderInicio() {
  return '<h1>' + esc(t("ui.inicio_titulo")) + '</h1><p class="lead">' + esc(t("ui.inicio_intro")) + "</p>" +
    '<div class="note"><strong>' + esc(t("ui.inicio_priv_titulo")) + '</strong><ul class="priv">' + t("ui.inicio_priv").map(x => "<li>" + esc(x) + "</li>").join("") + "</ul></div>" +
    '<p class="warn"><strong>' + esc(t("ui.emergencia")) + "</strong></p>" +
    '<div class="nav"><button class="btn" data-acc="siguiente">' + esc(t("ui.empezar")) + '</button><button class="btn sec" data-acc="ejemplo">' + esc(t("ui.ejemplo")) + "</button></div>";
}
function renderPaso(p) {
  const ids = pasosIds();
  return "<h1>" + esc(t("pasos." + p.id)) + "</h1>" + p.campos.map(campoHTML).join("") +
    '<div class="nav"><button class="btn sec" data-acc="atras">' + esc(t("ui.atras")) + '</button><button class="btn" data-acc="siguiente">' +
    esc(paso === ids.length - 2 ? t("pasos.revision") : t("ui.siguiente")) + "</button></div>";
}
function etiqueta(c) {
  return esc(t("campos." + c.id + ".label")) + '<span class="tag">' + esc(c.obligatorio ? t("ui.obligatorio") : t("ui.opcional")) + "</span>";
}
function ayuda(c) { const a = t("campos." + c.id + ".ayuda"); return a ? '<p class="help" id="h_' + c.id + '">' + esc(a) + "</p>" : ""; }
function campoHTML(c) {
  if (!visible(c)) return "";
  if (c.tipo === "aviso") return '<div class="note" role="note"><strong>' + esc(t("campos." + c.id + ".label")) + "</strong>" + esc(t("campos." + c.id + ".ayuda")) + "</div>";
  const v = R[c.id], err = errores[c.id] ? '<p class="errmsg" role="alert">' + esc(errores[c.id]) + "</p>" : "";
  const desc = t("campos." + c.id + ".ayuda") ? ' aria-describedby="h_' + c.id + '"' : "";
  const inv = errores[c.id] ? ' aria-invalid="true"' : "";
  const op = o => esc(t("opciones." + c.id + "." + o));
  switch (c.tipo) {
    case "texto":
      return '<div class="q"><label for="f_' + c.id + '">' + etiqueta(c) + "</label>" + ayuda(c) +
        '<input id="f_' + c.id + '" data-c="' + c.id + '" type="' + (c.formato === "email" ? "email" : "text") + '" maxlength="' + (c.max || 200) + '" value="' + esc(v || "") + '" autocomplete="off"' + desc + inv + ">" + err + "</div>";
    case "texto_largo":
      return '<div class="q"><label for="f_' + c.id + '">' + etiqueta(c) + "</label>" + ayuda(c) +
        '<textarea id="f_' + c.id + '" data-c="' + c.id + '" rows="6" maxlength="' + c.max + '"' + desc + inv + ">" + esc(v || "") + '</textarea><div class="count" id="n_' + c.id + '">' + (v || "").length + " / " + c.max + " " + esc(t("ui.caracteres")) + "</div>" + err + "</div>";
    case "fecha":
      return '<div class="q"><label for="f_' + c.id + '">' + etiqueta(c) + "</label>" + ayuda(c) +
        '<input id="f_' + c.id + '" data-c="' + c.id + '" type="date" max="' + new Date().toISOString().slice(0, 10) + '" value="' + esc(v || "") + '"' + desc + ">" + err + "</div>";
    case "pais":
      return '<div class="q"><label for="f_' + c.id + '">' + etiqueta(c) + "</label>" + ayuda(c) +
        '<select id="f_' + c.id + '" data-c="' + c.id + '"' + desc + inv + '><option value="">' + esc(t("elige")) + "</option>" +
        E.paises.map(p => '<option value="' + p + '"' + (v === p ? " selected" : "") + ">" + esc(t("paises." + p)) + "</option>").join("") + "</select>" + err + "</div>";
    case "opcion":
    case "opciones": {
      const multi = c.tipo === "opciones", tipo = multi ? "checkbox" : "radio";
      return '<fieldset class="q"' + desc + inv + "><legend>" + etiqueta(c) + "</legend>" + ayuda(c) +
        c.opciones.map(o => {
          const on = multi ? (v || []).includes(o) : v === o;
          return '<label class="opt"><input type="' + tipo + '" name="f_' + c.id + '" id="f_' + c.id + "_" + o + '" data-c="' + c.id + '" value="' + o + '"' + (on ? " checked" : "") + "><span>" + op(o) + "</span></label>";
        }).join("") + err + "</fieldset>";
    }
    case "lista_urls": {
      const l = (v && v.length) ? v : [""];
      return '<div class="q"><label for="f_' + c.id + '_0">' + etiqueta(c) + "</label>" + ayuda(c) +
        l.map((u, i) => '<div class="urlrow"><input type="url" id="f_' + c.id + "_" + i + '" data-c="' + c.id + '" data-i="' + i + '" value="' + esc(u) + '" placeholder="https://" inputmode="url" autocomplete="off"' + desc + ">" +
          (l.length > 1 ? '<button class="btn sec small" data-quitar-url="' + i + '">' + esc(t("ui.quitar")) + "</button>" : "") + "</div>").join("") +
        '<button class="btn sec small" data-acc="url">' + esc(t("ui.agregar_url")) + "</button>" + err + "</div>";
    }
  }
  return "";
}
function textoValor(c) {
  const v = R[c.id];
  if (vacio(v)) return null;
  if (c.tipo === "opcion") return t("opciones." + c.id + "." + v);
  if (c.tipo === "opciones") return v.map(o => t("opciones." + c.id + "." + o)).join("; ");
  if (c.tipo === "pais") return t("paises." + v);
  if (c.tipo === "lista_urls") return limpio(v).join("\n");
  return v;
}
function faltantes() {
  return campos().filter(c => c.obligatorio && visible(c) && vacio(R[c.id]));
}
function renderRevision() {
  const ids = pasosIds();
  let h = "<h1>" + esc(t("ui.revision_titulo")) + "</h1>";
  const f = faltantes();
  if (f.length) h += '<div class="warn"><strong>' + esc(t("ui.faltantes")) + "</strong><ul>" +
    f.map(c => "<li>" + esc(t("campos." + c.id + ".label")) + ' — <a href="#" data-ir="' + ids.indexOf(c.paso) + '" data-foco="' + c.id + '">' + esc(t("ui.ir")) + "</a></li>").join("") + "</ul></div>";
  const hz = hallazgos();
  h += "<h2>" + esc(t("ui.pii_titulo")) + "</h2>";
  if (hz.length) {
    h += '<div class="warn"><strong>' + esc(t("ui.pii_intro")) + '</strong><ul class="pii">' +
      hz.map(x => "<li>" + x.h.map(y => esc(t("pii." + y.tipo)) + ": <code>" + esc(y.txt) + "</code>").join(", ") + " " + esc(t("ui.pii_en")) + " «" + esc(t("campos." + x.c.id + ".label")) + '» <button class="btn sec small" data-pii="' + x.c.id + '">' + esc(t("ui.pii_quitar")) + "</button></li>").join("") +
      "</ul></div>";
  } else h += '<p class="okbox">' + esc(t("ui.pii_ok")) + "</p>";
  h += '<p class="help">' + esc(t("ui.pii_recordatorio")) + "</p>";
  h += "<h2>" + esc(t("ui.resumen")) + "</h2>";
  E.pasos.forEach(p => {
    const filas = p.campos.filter(c => c.tipo !== "aviso" && visible(c));
    h += '<div class="card"><div class="sumhead"><h3>' + esc(t("pasos." + p.id)) + '</h3><button class="btn sec small" data-ir="' + ids.indexOf(p.id) + '">' + esc(t("ui.editar")) + '</button></div><dl class="sum">' +
      filas.map(c => { const tv = textoValor(c); return "<dt>" + esc(t("campos." + c.id + ".label")) + "</dt><dd" + (tv ? "" : ' class="muted"') + ">" + esc(tv || t("ui.sin_respuesta")).replace(/\n/g, "<br>") + "</dd>"; }).join("") + "</dl></div>";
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
  const cub = criteriosCubiertos(), oblig = E.ocde_criterios.filter(k => k.obligatorio);
  let h = "<h1>" + esc(t("ui.esquema_titulo")) + "</h1><p>" + esc(t("ui.esquema_intro")) + "</p>";
  h += '<p class="note">' + esc(fmt(t("ui.esquema_cobertura"), { n: cub.size, m: oblig.filter(k => cub.has(k.n)).length })) + "</p>";
  h += "<h2>" + esc(t("ui.preguntas_titulo")) + '</h2><div class="tablewrap"><table><thead><tr><th>' + esc(t("ui.col_paso")) + "</th><th>" + esc(t("ui.col_pregunta")) + "</th><th>" + esc(t("ui.col_ocde")) + "</th><th>" + esc(t("ui.col_aiid")) + "</th></tr></thead><tbody>";
  campos().filter(c => c.tipo !== "aviso").forEach(c => {
    let o = "";
    if (c.ocde) {
      const k = E.ocde_criterios.find(x => x.n === c.ocde.criterio);
      o = '<span class="pill' + (k.obligatorio ? " m" : "") + '">' + k.n + ". " + esc(k.nombre) + (c.ocde.subcampo ? " · " + esc(c.ocde.subcampo) : "") + "</span>" +
        (c.ocde.aproximado ? ' <span class="muted">(' + esc(t("ui.aproximado")) + ")</span>" : "") + (c.ocde.derivado ? ' <span class="muted">(' + esc(t("ui.derivado")) + ")</span>" : "");
    } else if (c.extension) o = '<span class="pill x">' + esc(t("ui.extension")) + "</span>";
    h += "<tr><td>" + esc(t("pasos." + c.paso)) + "</td><td>" + esc(t("campos." + c.id + ".label")) + "</td><td>" + (o || "—") + "</td><td>" + (c.aiid ? "<code>" + esc(c.aiid) + "</code>" : "—") + "</td></tr>";
  });
  h += "</tbody></table></div>";
  h += "<h2>" + esc(t("ui.criterios_titulo")) + '</h2><div class="tablewrap"><table><thead><tr><th>' + esc(t("ui.col_n")) + "</th><th>" + esc(t("ui.col_criterio")) + "</th><th>" + esc(t("ui.col_cubierto")) + "</th></tr></thead><tbody>";
  E.ocde_criterios.forEach(k => {
    const cs = campos().filter(c => c.ocde && c.ocde.criterio === k.n);
    h += "<tr><td>" + k.n + "</td><td>" + esc(k.nombre) + (k.obligatorio ? ' <span class="pill m">' + esc(t("ui.obligatorio_ocde")) + "</span>" : "") + "</td><td>" +
      (cs.length ? cs.map(c => esc(t("campos." + c.id + ".label"))).join("<br>") : '<span class="muted">' + esc(t("ui.analista")) + "</span>") + "</td></tr>";
  });
  h += '</tbody></table></div><p><a href="esquema.json" target="_blank" rel="noreferrer">' + esc(t("ui.ver_esquema")) + "</a></p>";
  return h;
}

/* ---------- acciones ---------- */
function validarPaso(id) {
  errores = {};
  const p = E.pasos.find(x => x.id === id); if (!p) return true;
  p.campos.filter(visible).forEach(c => {
    if (c.obligatorio && vacio(R[c.id])) errores[c.id] = t("ui.falta");
    if (c.formato === "email" && R[c.id] && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(R[c.id].trim())) errores[c.id] = t("ui.email_invalido");
    if (c.tipo === "lista_urls" && limpio(R[c.id] || []).some(u => !/^https?:\/\/\S+\.\S+/.test(u))) errores[c.id] = t("ui.url_invalida");
  });
  return !Object.keys(errores).length;
}
function ir(n, foco) {
  paso = Math.max(0, Math.min(n, pasosIds().length - 1)); confirmarBorrado = false;
  render(); window.scrollTo(0, 0);
  const el = foco ? document.querySelector('[data-c="' + foco + '"]') : app.querySelector("h1");
  if (el) { if (!foco) el.setAttribute("tabindex", "-1"); el.focus({ preventScroll: !!foco }); if (foco) el.scrollIntoView({ block: "center" }); }
}
function estado(msg) { const s = $("#status"); if (s) s.textContent = msg; }
function textoExport() { return JSON.stringify(vistas[tab](), null, 2); }
function descargar() {
  try {
    const b = new Blob([textoExport()], { type: "application/json" }), a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = "reporte-incidente-ia-" + tab + ".json";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) { /* algunos visores bloquean descargas */ }
  estado(t("ui.descarga_nota"));
}
function copiar() {
  const txt = textoExport();
  const ok = () => estado(t("ui.copiado"));
  const respaldo = () => { const ta = document.createElement("textarea"); ta.value = txt; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); ok(); } catch (e) {} ta.remove(); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(ok, respaldo); else respaldo();
}
function bindGlobal() {
  $("#vForm").onclick = () => { vista = "form"; render(); };
  $("#vEsq").onclick = () => { vista = "esquema"; render(); };
  $("#bLang").onclick = () => { L = L === "es" ? "en" : "es"; if (Object.keys(errores).length) validarPaso(pasosIds()[paso]); render(); };
  const deps = dependencias();
  app.addEventListener("input", e => {
    const el = e.target, id = el.dataset.c; if (!id) return;
    const c = campo(id);
    if (c.tipo === "lista_urls") { R[id][+el.dataset.i] = el.value; return; }
    if (c.tipo === "texto" || c.tipo === "texto_largo") { R[id] = el.value; const n = $("#n_" + id); if (n) n.textContent = el.value.length + " / " + c.max + " " + t("ui.caracteres"); }
  });
  app.addEventListener("change", e => {
    const el = e.target, id = el.dataset.c; if (!id) return;
    const c = campo(id);
    if (c.tipo === "opciones") {
      const s = new Set(R[id] || []); el.checked ? s.add(el.value) : s.delete(el.value);
      R[id] = c.opciones.filter(o => s.has(o));
    } else if (c.tipo === "opcion" || c.tipo === "pais" || c.tipo === "fecha") R[id] = el.value;
    else return;
    if (errores[id] && !vacio(R[id])) { delete errores[id]; }
    if (deps.has(id) || c.tipo === "opcion" || c.tipo === "opciones") {
      const y = window.scrollY, foco = el.id; render(); window.scrollTo(0, y);
      const f = document.getElementById(foco); if (f) f.focus({ preventScroll: true });
    }
  });
  app.addEventListener("click", e => {
    const b = e.target.closest("button,a"); if (!b) return;
    const d = b.dataset;
    if (d.ir !== undefined) { e.preventDefault(); ir(+d.ir, d.foco); return; }
    if (d.tab) { tab = d.tab; const y = window.scrollY; render(); window.scrollTo(0, y); app.querySelector('[data-tab="' + tab + '"]').focus(); return; }
    if (d.pii) { quitarDatos(d.pii); const y = window.scrollY; render(); window.scrollTo(0, y); return; }
    if (d.quitarUrl !== undefined) { R.urls.splice(+d.quitarUrl, 1); render(); return; }
    switch (d.acc) {
      case "siguiente": {
        const id = pasosIds()[paso];
        if (!validarPaso(id)) { render(); const k = Object.keys(errores)[0]; const el = document.querySelector('[data-c="' + k + '"]'); if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: "center" }); } return; }
        ir(paso + 1); break;
      }
      case "atras": errores = {}; ir(paso - 1); break;
      case "ejemplo": reiniciar(); Object.assign(R, JSON.parse(JSON.stringify(EJ))); ir(pasosIds().length - 1); break;
      case "url": R.urls = (R.urls || []).concat([""]); render(); { const l = app.querySelectorAll('input[data-c="urls"]'); l[l.length - 1].focus(); } break;
      case "descargar": descargar(); break;
      case "copiar": copiar(); break;
      case "borrar":
        if (!confirmarBorrado) { confirmarBorrado = true; const y = window.scrollY; render(); window.scrollTo(0, y); app.querySelector('[data-acc="borrar"]').focus(); }
        else { confirmarBorrado = false; reiniciar(); tab = "nativo"; ir(0); }
        break;
    }
  });
}
