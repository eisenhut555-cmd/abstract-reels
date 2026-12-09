// Abstract Reels – Strichzeichnung -> gemalter Stillframe -> nahtloser Loop
const $ = (s) => document.querySelector(s);
const OUT_W = 1080, OUT_H = 1920, MAX_PREV_H = 1280, SHAPE_W = 540, SHAPE_H = 960;

// ---------- Farbwelten (Referenz: kräftiger, mehr Glow) ----------
// Farbwelten: nur noch ein Anker (die häufigste Farbe). Alle anderen Farben folgen fest der Logik des Referenzbilds.
const PRESETS = {
  zwiebel: { name: "Zwiebel", base: "#7e2935" },
  magma: { name: "Magma", base: "#8a3a1e" },
  tiefsee: { name: "Tiefsee", base: "#1f4f7e" },
  gold: { name: "Altgold", base: "#7e6224" },
  gift: { name: "Gift", base: "#3f7a26" },
  orchidee: { name: "Orchidee", base: "#64297e" },
};
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
function rgb2hsl([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  return [h * 360, s, l];
}
function hsl2rgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360; s = Math.min(1, Math.max(0, s)); l = Math.min(1, Math.max(0, l));
  const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
// Farbleiter nach dem Referenzvideo (gemessen an der Zwiebel, dunkel -> hell):
//   #3e0a0f  #52141f  #772536  #933850  #d14c76  #e97ba4
//   Farbton wandert von warm (Schatten, Richtung Rot) zum Backlight hin (Lichter, Richtung Pink) – ca. 16°,
//   die Mitteltöne sind am wenigsten gesättigt (etwas „erdig“), Schatten und Lichter leuchten kräftiger.
//   Schwarz und Weiß kommen nicht vor: tiefstes Weinrot statt Schwarz, Pink statt Weiß.
// Vorgabe (Andreas, nach dem Referenzbild): tiefroter Rotwein -> matter Rotwein -> Übergang -> strahlendes Fuchsia -> helles Rosa,
// auf der Backlight-Seite: Burgund-Violett -> mattes Violett, fast Blau (siehe Shader „coolCol“)
const RAMP_L = [.11, .22, .34, .5, .7], RAMP_S = [1.2, .8, 1.05, 1.35, 1.35], RAMP_H = [-6, -4, -1, 0, 14];
// ---------- Feste Farblogik (gemessen am Referenzbild, siehe STIL-ANALYSE.md) ----------
// Anker = matter Rotwein #7e2935 (352°, S .51, L .33). Werte: [Farbton-Versatz °, Sättigung, Helligkeit]
const SCHEME = {
  warm: [[3, .73, .20], [0, .51, .31], [-3, .60, .41], [0, .77, .58], [-13, .59, .72]],   // Hauptlicht-Seite
  cool: [[-9, .55, .15], [-14, .44, .26], [-11, .39, .38], [-21, .54, .53], [-17, .50, .64]], // Backlight-Seite
  rim: [-58, .35, .47],        // mattes Violett, fast Blau – Backlight-Treffer
  accent: [68, .25, .30],      // gedämpftes Oliv (Stiele)
  bg1: [-27, .08, .15], bg2: [-27, .08, .20], smudge: [-20, .06, .45],   // Hintergrund: warmes Dunkelgrau (absolut)
};
const ABS_L = new Set(["bg1", "bg2", "smudge"]);
function schemeHex(anchorHex, key, i) {
  const [h0, s0, l0] = rgb2hsl(hex2rgb(anchorHex));
  const ks = Math.min(1.8, Math.max(.3, s0 / .51)), lk = Math.min(1.6, Math.max(.6, Math.sqrt(Math.max(l0, .05) / .33)));
  const [dh, s, l] = i == null ? SCHEME[key] : SCHEME[key][i];
  const rgb = ABS_L.has(key) ? hsl2rgb(h0 + dh, Math.min(.3, s * ks), l) : hsl2rgb(h0 + dh, Math.min(.95, s * ks), Math.min(.92, l * lk));
  return "#" + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
}
// alle abgeleiteten Farben aus dem Anker neu setzen
function deriveLook(L) { for (const k of ["accent", "rim", "bg1", "bg2", "smudge"]) L[k] = schemeHex(L.base, k); return L; }
// Eine Farbe wurde von Hand geändert: das ganze Schema dreht/verschiebt sich so, dass diese Farbe stimmt
function shiftScheme(L, key, hex) {
  if (key === "base") { L.base = hex; return deriveLook(L); }
  const cur = rgb2hsl(hex2rgb(schemeHex(L.base, key))), want = rgb2hsl(hex2rgb(hex));
  let [h, s, l] = rgb2hsl(hex2rgb(L.base));
  h += want[0] - cur[0];
  if (cur[1] > .02) s = Math.min(.95, Math.max(.05, s * want[1] / cur[1]));
  if (!ABS_L.has(key) && cur[2] > .02) l = Math.min(.8, Math.max(.06, l * (want[2] / cur[2]) ** 2));
  L.base = "#" + hsl2rgb(h, s, l).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
  return deriveLook(L);
}
const schemeRamp = (anchorHex, key) => SCHEME[key].map((_, i) => hex2rgb(schemeHex(anchorHex, key, i)));

function rampFrom(hex, rimHex = "#9d7bff") {
  const [h, s, l] = rgb2hsl(hex2rgb(hex)), hr = rgb2hsl(hex2rgb(rimHex))[0];
  const dir = ((hr - h + 540) % 360) - 180 >= 0 ? 1 : -1;          // Lichter drehen zum Backlight-Farbton
  const lk = 0.6 + 0.4 * Math.min(1.8, l / 0.36), sb = Math.min(s, 0.62);
  return RAMP_L.map((L, i) => hsl2rgb(h + dir * RAMP_H[i], Math.min(0.9, sb * RAMP_S[i]), Math.min(0.8, L * lk)));
}

// ---------- Bewegungen: jeder Knopf ist ein fertiger Loop ----------
const MOTIONS = {
  fliessen: { ic: "〰", name: "Sanft", txt: "Objekt wiegt und dreht sich ruhig", v: { sway: 18, tilt: 7, indiv: 8, spin: 0, fluss: .03, flussGroesse: 1.6, puls: .4, lichtWandern: .4, atmen: 0, schweben: .2, lichtkreis: 0, glowPuls: .3 } },
  atmen: { ic: "◯", name: "Atmen", txt: "ruhiges Wachsen und Schrumpfen", v: { sway: 10, tilt: 5, indiv: 4, spin: 0, fluss: .008, flussGroesse: 1.2, puls: 1, lichtWandern: .3, atmen: 1, schweben: 0, lichtkreis: 0, glowPuls: .6 } },
  schweben: { ic: "☁", name: "Schweben", txt: "sanftes Auf und Ab", v: { sway: 14, tilt: 9, indiv: 12, spin: 0, fluss: .012, flussGroesse: 1.4, puls: .3, lichtWandern: .5, atmen: .2, schweben: 1, lichtkreis: 0, glowPuls: .2 } },
  pulsieren: { ic: "✦", name: "Pulsieren", txt: "Glow und Kanten schlagen im Takt", v: { sway: 8, tilt: 4, indiv: 5, spin: 0, fluss: .01, flussGroesse: 1.6, puls: 1.2, lichtWandern: .2, atmen: .5, schweben: 0, lichtkreis: 0, glowPuls: 1.4 } },
  lichtkreis: { ic: "☼", name: "Lichtkreis", txt: "Licht wandert einmal rundherum", v: { sway: 10, tilt: 6, indiv: 5, spin: 0, fluss: .01, flussGroesse: 1.4, puls: .3, lichtWandern: 0, atmen: 0, schweben: .3, lichtkreis: 1, glowPuls: .3 } },
  drehen: { ic: "⟳", name: "Drehen", txt: "einmal komplett rundherum – zeigt die Rückseite", v: { sway: 0, tilt: 8, indiv: 4, spin: 1, fluss: .008, flussGroesse: 1.4, puls: .3, lichtWandern: .2, atmen: 0, schweben: .2, lichtkreis: 0, glowPuls: .3 } },
  wirbel: { ic: "🌀", name: "Wirbel", txt: "kräftiges Wiegen, viel Drehung", v: { sway: 28, tilt: 10, indiv: 16, spin: 0, fluss: .055, flussGroesse: .9, puls: .6, lichtWandern: .6, atmen: .2, schweben: 0, lichtkreis: 0, glowPuls: .4 } },
};
// Pinselstrich: Reglerwert 1,0 (Mitte) = früherer Wert 0,4 – größere, malerischere Züge
const PINSEL_SKALA = 0.4;
// Werkseinstellung nahe am Referenzvideo: satt und dunkel, Glow vor allem an den Kanten
const FACTORY_LOOK = { preset: "zwiebel", ...deriveLook({ base: PRESETS.zwiebel.base }), glow: 0.7, pinsel: 1, chaos: 1.6, plastik: 1, saettigung: 1,
  kante: 1.1, glanz: 0.45, stufen: 5, licht: 225, roehre: 1.2, schein: 0.12, akzent: 0.06, highlight: 0.7, linien: 0.6, linienU: 0, linienV: 2, dynamik: 1, pinselgroesse: 1, vielfalt: 0.6, tvar: 0.6, tseed: 1, spektral: 0.5, austritt: 0.5, flare: 0.45, tiefe: 0.6, unschaerfe: 0.7, umgebung: 0.35, klar: 0.8, brechung: 0.05, saeume: 0.35 };
const FACTORY_MOVE = { motion: "fliessen", staerke: 1, drehung: 1, dauer: 5, ...MOTIONS.fliessen.v };
// „Als Standard speichern“ überschreibt diese Werte (gespeichert in standard.json)
let DEFAULT_LOOK = { ...FACTORY_LOOK }, DEFAULT_MOVE = { ...FACTORY_MOVE };

const A = { list: [], P: null, step: 1, sel: -1, drag: null, saveT: null,
  t0: performance.now(), playing: true, phase: 0, exporting: false };
const view = $("#view"), overlay = $("#overlay"), og = overlay.getContext("2d");
let R;
// Vorschau-Fehler gut sichtbar direkt im Bild anzeigen (und ins Protokoll schreiben)
function viewError(t) {
  window.AppLog?.log("Vorschau: " + t, "err");
  let b = document.querySelector("#viewErr");
  if (!b) { b = document.createElement("div"); b.id = "viewErr"; b.style.cssText = "position:absolute;inset:8px;overflow:auto;background:rgba(40,0,10,.9);color:#ffd0d6;font:12px/1.4 monospace;padding:10px;border-radius:8px;z-index:5;white-space:pre-wrap";
    view.parentElement.style.position = "relative"; view.parentElement.appendChild(b); }
  b.textContent = "⚠ Vorschau-Fehler\n\n" + t;
}
try { R = new Renderer(view); } catch (e) { setTimeout(() => { note("Vorschau kann nicht starten", "err"); viewError(e.message); }); }
// Geräte-Info ins Protokoll (Grafikchip und Grenzen)
try { const g = R?.gl; if (g) { const x = g.getExtension("WEBGL_debug_renderer_info");
  window.AppLog?.log(`Gerät: ${x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)} · Texturen ${g.getParameter(g.MAX_TEXTURE_IMAGE_UNITS)} · max ${g.getParameter(g.MAX_TEXTURE_SIZE)} px · ${screen.width}×${screen.height}@${devicePixelRatio}`); } } catch {}
// Vorschau-Qualität: „schnell“ rechnet die Vorschau ohne Überabtastung (Export immer in voller Qualität)
const FAST_KEY = "abstractReels.schnelleVorschau";
let fastPreview = false; try { fastPreview = localStorage.getItem(FAST_KEY) === "1"; } catch {}
if (R) R.superSample = fastPreview ? 1 : 1.5;
$("#chkFast").checked = fastPreview;
$("#chkFast").onchange = (e) => { fastPreview = e.target.checked; if (R) R.superSample = fastPreview ? 1 : 1.5; sizeView();
  try { localStorage.setItem(FAST_KEY, fastPreview ? "1" : "0"); } catch {} };

async function api(path, opts) {
  const r = await fetch(path, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText);
  return r.json();
}
const note = (t, k = "") => { const n = $("#msg"); n.textContent = t; n.className = "note " + k; if (k === "err" || k === "ok") window.AppLog?.log(t, k); };
const json = (o) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });

// ---------- Reels (Projekte) ----------
const EX_TIP = { aktuell: "Gerendert – Video ist aktuell", veraltet: "Seit dem letzten Rendern geändert – neu rendern", fehlt: "Noch nicht gerendert",
  gepostet: "Für Instagram geplant/gepostet – wird nicht automatisch neu gerendert" };
// Liste neu zeichnen, ohne ein Reel zu öffnen (Punkt zeigt den Render-Stand)
async function drawList() {
  A.list = await api("/api/projekte");
  const ul = $("#projects"); ul.innerHTML = "";
  for (const p of A.list) {
    const li = document.createElement("li"); li.dataset.id = p.id; li.title = EX_TIP[p.export] || "";
    li.innerHTML = `<span class="dot ${p.export || ""}"></span><span></span>`; li.lastChild.textContent = p.name;
    li.classList.toggle("active", p.id === A.P?.id);
    li.onclick = () => openProject(p.id); ul.appendChild(li);
  }
  const DOT = { aktuell: "🟢", veraltet: "🟠", fehlt: "⚪", gepostet: "🔵" };
  $("#reelSel").innerHTML = A.list.map((p) => `<option value="${encodeURIComponent(p.id)}"></option>`).join("");
  [...$("#reelSel").options].forEach((o, i) => { o.value = A.list[i].id; o.textContent = `${DOT[A.list[i].export] || ""} ${A.list[i].name}`; });
  if (A.P) $("#reelSel").value = A.P.id;
}
async function loadList(sel) {
  await drawList();
  let last = null; try { last = localStorage.getItem(LAST_KEY); } catch {}
  const id = sel || A.P?.id || (A.list.some((p) => p.id === last) ? last : A.list[0]?.id);
  if (id) openProject(id, true); else newProject("Mein erstes Reel");
}
async function newProject(name) { const p = await api("/api/projekte", json({ name })); await loadList(p.id); }
$("#btnNew").onclick = () => { const n = prompt("Name des neuen Reels?", "Neues Reel"); if (n) newProject(n); };
// Nur das ausgewählte Reel wird geladen. Klickt man schnell weiter, wird der ältere Ladevorgang verworfen.
const LAST_KEY = "abstractReels.letztesReel";
const RECENT = [];   // zuletzt geöffnete Reels: deren Modelle bleiben im Speicher -> Zurückwechseln geht sofort
// Reel-Daten vervollständigen (Standardwerte, feste Farblogik) – für die Ansicht und fürs Hintergrund-Rendern
function normalizeProject(p) {
  p.look = { ...DEFAULT_LOOK, ...(p.look || {}) }; p.move = { ...DEFAULT_MOVE, ...(p.move || {}) };
  if ((p.look.linienFix || 0) < 2) { p.look.linienU = 0; if (!p.look.linienFix) p.look.linienV = 2; p.look.linienFix = 2; }   // Konturlinien: keine senkrecht, 2 quer

  // feste Farblogik: Farbwelt-Anker übernehmen, alle übrigen Farben daraus ableiten
  if (PRESETS[p.look.preset]) p.look.base = PRESETS[p.look.preset].base;
  deriveLook(p.look);
  p.modelle = p.modelle || []; p.loops = p.loops || 3;
  return p;
}
async function openProject(id, force = false) {
  if (!force && A.P?.id === id) return;                     // ist schon geöffnet
  const tok = (A.openTok = (A.openTok || 0) + 1);
  if (A.saveT && A.P) saveNow().catch(() => {});            // altes Reel im Hintergrund speichern (nicht darauf warten)
  document.querySelectorAll("#projects li").forEach((li) => li.classList.toggle("active", li.dataset.id === id));
  if ($("#reelSel").value !== id) $("#reelSel").value = id;
  A.recentFiles = A.recentFiles || new Map();
  if (A.P) A.recentFiles.set(A.P.id, A.P.modelle.map((o) => o.datei));
  A.loading = true;
  const p = await api(`/api/projekte/${encodeURIComponent(id)}`).catch((e) => { note(e.message, "err"); if (tok === A.openTok) A.loading = false; return null; });
  if (!p || tok !== A.openTok) return;
  try { localStorage.setItem(LAST_KEY, id); } catch {}
  normalizeProject(p);
  A.P = p; A.sel = -1;
  $("#name").value = p.name;
  const files = p.modelle.filter((o) => o.typ === "datei"), missing = files.filter((o) => !FILE_CACHE.has(o.datei));
  // sofort umschalten: das alte Modell verschwindet direkt, die neue Farbwelt ist gleich zu sehen
  syncAll(); syncModels(); if (R) R.setShape({ mesh: buildModelsMesh(p.modelle, p.look) });
  setStep(p.modelle.length ? Math.max(2, A.step) : 1);
  if (missing.length) {
    note("Lade 3D-Modell …");
    if (R) R.render(uniforms(), A.phase);                  // neues Reel sofort zeigen (Hintergrund, Farbwelt)
    // Vorschau pausiert, solange geladen wird -> die volle Rechenleistung geht ins Laden
    await Promise.all(missing.map((o) => loadFile3D(o).catch((e) => setTimeout(() => note(e.message, "err"), 50))));
    if (tok !== A.openTok) return;
    if ($("#msg").textContent === "Lade 3D-Modell …") note("");
    syncModels(); rebuild(true);
  }
  A.loading = false;
  // Speicher: Modelle der letzten 3 Reels behalten, ältere freigeben
  const i = RECENT.indexOf(id); if (i >= 0) RECENT.splice(i, 1); RECENT.unshift(id); RECENT.length = Math.min(RECENT.length, 3);
  A.recentFiles.set(id, p.modelle.map((o) => o.datei));
  const keep = new Set([...RECENT.flatMap((r) => A.recentFiles.get(r) || []), ...(A.bgKeep || [])]);
  for (const k of [...FILE_CACHE.keys()]) if (!keep.has(k)) FILE_CACHE.delete(k);
}
function saveSoon() { clearTimeout(A.saveT); $("#status").textContent = "…"; A.saveT = setTimeout(saveNow, 500); }
async function saveNow() {
  clearTimeout(A.saveT); if (!A.P) return;
  await api(`/api/projekte/${encodeURIComponent(A.P.id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(A.P) });
  $("#status").textContent = "Gespeichert ✓";
}
$("#name").onchange = (e) => { A.P.name = e.target.value; saveSoon(); const li = document.querySelector(`#projects li[data-id="${CSS.escape(A.P.id)}"] span:last-child`); if (li) li.textContent = A.P.name; };
async function renameReel() {
  if (!A.P) return; const n = prompt("Neuer Name für dieses Reel:", A.P.name); if (!n || !n.trim() || n.trim() === A.P.name) return;
  A.P.name = n.trim(); $("#name").value = A.P.name; await saveNow(); await drawList(); note(`✏️ Umbenannt in „${A.P.name}“`, "ok");
}
$("#btnRenM").onclick = renameReel;
async function deleteReel() {
  if (!A.P) return;
  if (!confirm(`„${A.P.name}“ wirklich löschen?\n\nDas Reel und seine 3D-Modelle werden vom Handy entfernt. Das lässt sich nicht rückgängig machen.`)) return;
  clearTimeout(A.saveT);
  await api(`/api/projekte/${encodeURIComponent(A.P.id)}`, { method: "DELETE" }); note(`🗑 „${A.P.name}“ gelöscht.`, "ok"); A.P = null; loadList();
}
$("#btnDel").onclick = deleteReel; $("#btnDelM").onclick = deleteReel;

// ---------- Schritte ----------
function setStep(n) {
  if (n > 1 && !A.P.modelle.length) { n = 1; setTimeout(() => note("Lade zuerst ein 3D-Modell hoch.", "err")); }
  A.step = n;
  document.querySelectorAll("#steps button").forEach((b) => { const k = +b.dataset.step; b.classList.toggle("active", k === n); b.classList.toggle("done", k < n); });
  for (const k of [1, 2, 3]) $(`#s${k}`).hidden = k !== n;
  $("#transport").hidden = n !== 3;
  overlay.style.pointerEvents = n === 1 ? "auto" : "none"; overlay.style.cursor = "move";
  // Schritt 1+2 zeigen den Stillframe (stehendes Bild), Schritt 3 den laufenden Loop
  if (n < 3) { A.playing = false; A.phase = 0; } else { A.playing = true; A.t0 = performance.now(); $("#btnPlay").textContent = "❚❚"; }
  note(""); drawOverlay();
}
document.querySelectorAll("#steps button").forEach((b) => b.onclick = () => setStep(+b.dataset.step));
document.querySelectorAll(".next").forEach((b) => b.onclick = () => setStep(+b.dataset.goto));

// ---------- 3D-Objekte ----------
const NAMES = { dreh: "Aus Foto" };
const modelName = (o) => o.typ === "vorlage" ? (TEMPLATES[o.name]?.name || o.name) : (o.titel || (o.typ === "datei" ? "3D-Datei" : "Aus Foto"));
// 3D-Datei vom Server laden und im Browser lesen (einmal pro Datei)
const LOADING = new Map();
function loadFile3D(o) {
  if (FILE_CACHE.has(o.datei)) return Promise.resolve();
  if (!LOADING.has(o.datei)) LOADING.set(o.datei, loadFile3DNow(o).finally(() => LOADING.delete(o.datei)));
  return LOADING.get(o.datei);
}
async function loadFile3DNow(o) {
  const [ordner, name] = o.datei.split("/");
  const r = await fetch(`/bilder/${encodeURIComponent(ordner)}/${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error(`3D-Datei „${o.titel || name}“ fehlt.`);
  const D = await parse3D(name, await r.arrayBuffer());
  if (!D.idx.length) throw new Error("In der Datei wurden keine Flächen gefunden.");
  FILE_CACHE.set(o.datei, D);
}
const EXT3D = /\.(obj|stl|glb|gltf|fbx|blend|dae|3ds|ply|off|3mf|usd|usda|usdc|usdz|abc|x3d|wrl|x|lwo|lws|ase|ac|ms3d|md2|md3|md5mesh|mdl|dxf|ifc|b3d|smd|amf|zip)$/i;
// Modell verstehen und passend texturieren: Material + Akzent pro Teil, Farbwelt aus der Hauptfarbe
function autoTexture(o, applyPalette, silent = false) {
  const D = FILE_CACHE.get(o.datei); if (!D) return;
  const res = analyzeModel(D, o.titel || "");
  o.teile = res.teile;
  // Modell hat eigene, sinnvolle Farben (Texturen) -> die Farbwelt danach ausrichten
  if (applyPalette && res.anker) { shiftScheme(A.P.look, "base", res.anker); A.P.look.preset = "eigen"; syncAll(); }
  o.analyse = res.text + (applyPalette && res.anker ? " Farbwelt angepasst." : "");
  if (!silent) { syncModels(); saveSoon(); rebuild(true); note("✨ " + o.analyse, "ok"); }
}
async function upload3D(files) {
  files = [...(files || [])]; if (!files.length) return;
  if (!files.some((f) => EXT3D.test(f.name))) { note("Bitte eine 3D-Datei wählen (z. B. OBJ, FBX, BLEND, GLB, STL, DAE, PLY, USDZ oder ZIP).", "err"); return; }
  note(files.some((f) => /\.(blend|fbx|usdz?|abc)$/i.test(f.name)) ? "3D-Datei wird umgewandelt … (Blender-/FBX-Dateien brauchen ein paar Sekunden)" : "3D-Modell wird geladen …");
  // aus einem Ordner nur Modell- und Texturdateien schicken, Unterordner bleiben erhalten (Texturpfade!)
  const HELP = /\.(bin|mtl|png|jpe?g|tga|bmp|tiff?|webp|dds|ktx2)$/i;
  files = files.filter((f) => EXT3D.test(f.name) || HELP.test(f.name));
  const fd = new FormData(); for (const f of files) fd.append("files", f, f.relPath || f.webkitRelativePath || f.name);
  try {
    const res = await fetch(`/api/projekte/${encodeURIComponent(A.P.id)}/datei3d`, { method: "POST", body: fd });
    const r = await res.json().catch(() => ({}));
    if (res.status === 409 && r.detail?.code === "blender_fehlt") { await offerBlender(r.detail.text, files); return; }
    if (!res.ok) throw new Error(typeof r.detail === "string" ? r.detail : res.statusText);
    await addImported(r);
  } catch (e) { note(e.message, "err"); }
}
// Ergebnis eines Imports (Upload oder Sketchfab) ins Reel übernehmen
async function addImported(r) {
    const o = { typ: "datei", datei: `${r.ordner}/${r.datei}`, titel: r.original, echteFarben: false, drehY: 0, drehX: 0 };
    if (r.quelle) o.quelle = r.quelle;      // Herkunft + Lizenz (Namensnennung)
    await loadFile3D(o);
    o.hatFarben = !!FILE_CACHE.get(o.datei).col;
    if (r.quelle) {   // Zufallsmodell: native Texturen an, besten Blickwinkel suchen (Größe/Position macht das Anordnen)
      o.echteFarben = true;
      Object.assign(o, bestView(FILE_CACHE.get(o.datei)));
    }
    const first = A.P.modelle.length === 0;
    autoTexture(o, first || !!r.quelle, true);   // Sketchfab: immer automatisch texturieren (Materialien + Farbwelt)
    addModels([o], first);
    const miss = r.fehlendeTexturen?.length ? ` Nicht gefunden: ${r.fehlendeTexturen.join(", ")} – lade am besten den ganzen Ordner hoch.` : "";
    const src = r.quelle ? ` Von ${r.quelle.autor || "Sketchfab"} · ${r.quelle.lizenz}.` : "";
    note(`„${o.titel}“ geladen ✓ (${Math.round(FILE_CACHE.get(o.datei).idx.length / 3).toLocaleString("de")} Dreiecke${r.farben ? ", mit Farben/Texturen" : ""}).${src} `
      + `${o.analyse || ""}${miss}`, miss ? "err" : "ok");
}

// ---------- Zufallsmodell von Sketchfab ----------
// Sucht unter allen frei herunterladbaren Modellen (optional mit Stichwort), lädt eines und importiert es.
async function sketchfabRandom() {
  if (A.sfBusy) return; A.sfBusy = true; const btn = $("#btnSketchfab"); btn.disabled = true;
  const q = $("#sfQuery").value.trim();
  note(`🎲 Suche ein zufälliges Modell${q ? ` zu „${q}“` : ""} auf Sketchfab …`);
  try {
    for (let tries = 0; tries < 2; tries++) {
      const res = await fetch(`/api/projekte/${encodeURIComponent(A.P.id)}/sketchfab`, json({ q }));
      const r = await res.json().catch(() => ({}));
      if (res.status === 409 && r.detail?.code === "token_fehlt") { if (!(await askSketchfabToken())) return; continue; }
      if (res.status === 409 && r.detail?.code === "blender_fehlt") { await offerBlender(r.detail.text, null); continue; }
      if (!res.ok) throw new Error(typeof r.detail === "string" ? r.detail : res.statusText);
      await addImported(r); return;
    }
  } catch (e) { note(e.message, "err"); }
  finally { A.sfBusy = false; btn.disabled = false; }
}
async function askSketchfabToken() {
  const t = prompt("Sketchfab-API-Token eingeben\n\nSo bekommst du ihn (kostenlos): auf sketchfab.com anmelden → Einstellungen → „Password & API“ → API-Token kopieren.\n"
    + "Er wird nur lokal auf deinem Rechner gespeichert (sketchfab_token.txt).");
  if (!t || !t.trim()) { note("Ohne Token kann nichts von Sketchfab geladen werden.", "err"); return false; }
  try { const r = await api("/api/sketchfab", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: t.trim() }) });
    note(`Sketchfab verbunden ✓ (${r.konto}). Suche Modell …`, "ok"); return true; }
  catch (e) { note(e.message, "err"); return false; }
}
$("#btnSketchfab").onclick = sketchfabRandom;
$("#sfQuery").onkeydown = (e) => { if (e.key === "Enter") sketchfabRandom(); };
// .blend & Co.: Blender wird gebraucht – auf Wunsch als portable Version automatisch laden, danach Upload wiederholen
async function offerBlender(text, files) {
  if (!confirm(`${text}\n\nBlender jetzt automatisch herunterladen? (kostenlos, ca. 400 MB, ohne Installation – landet im Ordner „Werkzeuge“ des Tools)`)) {
    note(`${text} Alternativ in Blender als GLB oder FBX exportieren und hochladen.`, "err"); return; }
  await api("/api/blender/installieren", { method: "POST" });
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    const st = await api("/api/blender");
    if (st.pfad && st.status !== "läuft") break;
    if (st.status === "fehler") { note(st.text, "err"); return; }
    note(`Blender wird geladen … ${st.prozent} % – ${st.text}`);
  }
  note("Blender ist bereit ✓ Datei wird umgewandelt …", "ok");
  if (files) upload3D(files);
}
$("#btn3d").onclick = () => $("#file3d").click();
$("#btnDir").onclick = () => $("#dir3d").click();
$("#dir3d").onchange = (e) => { upload3D(e.target.files); e.target.value = ""; };
// Ordner per Drag & Drop: alle Dateien darin (rekursiv) mit ihrem relativen Pfad einsammeln
async function droppedFiles(dt) {
  const entries = [...dt.items].map((it) => it.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((e) => e.isDirectory)) return [...dt.files];
  const out = [];
  const walk = async (ent, path) => {
    if (ent.isFile) { const f = await new Promise((res, rej) => ent.file(res, rej)); f.relPath = path + f.name; out.push(f); return; }
    const rd = ent.createReader();
    for (;;) { const batch = await new Promise((res, rej) => rd.readEntries(res, rej)); if (!batch.length) break;
      for (const c of batch) await walk(c, path + ent.name + "/"); }
  };
  for (const e of entries) await walk(e, "");
  return out;
}
$("#file3d").onchange = (e) => { upload3D(e.target.files); e.target.value = ""; };
function addModels(list, replace = false) {
  if (replace) A.P.modelle = [];
  const fresh = list.filter((o) => o.x == null);
  A.P.modelle.push(...list);
  if (fresh.length) layoutModels(A.P.modelle);
  A.sel = A.P.modelle.length - 1; syncModels(); saveSoon(); rebuild();
}
// Stillframe-Reiter: Transparenz pro Objekt (man sieht Hintergrund und Objekte dahinter durch)
function syncObjLook() {
  const host = $("#objLook"); if (!host) return; host.innerHTML = "";
  (A.P?.modelle || []).forEach((o) => {
    const l = document.createElement("label"); l.className = "ctl";
    l.innerHTML = `<span></span><input type="range" min="0" max="0.95" step="0.01"><output></output>`;
    l.querySelector("span").textContent = `Transparenz – ${modelName(o)}`;
    const inp = l.querySelector("input"), out = l.querySelector("output");
    const sync = () => { inp.value = o.transparenz || 0; out.textContent = `${Math.round((o.transparenz || 0) * 100)} %`; };
    inp.oninput = () => { o.transparenz = +inp.value; sync(); saveSoon(); rebuild(true); };
    sync(); host.appendChild(l);
  });
  if (!(A.P?.modelle || []).length) return;
  // Kanten transparenter Objekte (und Glas) fächern in Spektralfarben auf
  const ls = document.createElement("label"); ls.className = "ctl";
  ls.innerHTML = `<span>Kanten: Spektralfarben (chromatische Aberration)</span><input type="range" min="0" max="1.5" step="0.05"><output></output>`;
  const si = ls.querySelector("input"), so = ls.querySelector("output");
  const ssync = () => { si.value = A.P.look.spektral ?? .5; so.textContent = (+si.value).toFixed(2); };
  si.oninput = () => { A.P.look.spektral = +si.value; ssync(); saveSoon(); };
  ssync(); host.appendChild(ls);
  // zweite Grenzfläche: Brechung beim Austritt durch die Rückwand (verkrümmt alles hinter dem Objekt zusätzlich)
  const lx = document.createElement("label"); lx.className = "ctl";
  lx.innerHTML = `<span>Displacement: Brechung der 2. Ebene (Ein- &amp; Austritt)</span><input type="range" min="0" max="2" step="0.05"><output></output>`;
  lx.title = "Wie stark das Licht beim Verlassen des Objekts an der zweiten Fläche abknickt – dickere Objekte verkrümmen stärker";
  const xi = lx.querySelector("input"), xo = lx.querySelector("output");
  const xsync = () => { xi.value = A.P.look.austritt ?? .5; xo.textContent = (+xi.value).toFixed(2); };
  xi.oninput = () => { A.P.look.austritt = +xi.value; xsync(); saveSoon(); };
  xsync(); host.appendChild(lx);
  // Pinselstriche unterschiedlich durchsichtig: Stärke der Streuung + Zufallswert (Seed)
  const l = document.createElement("label"); l.className = "ctl";
  l.innerHTML = `<span>Transparenz-Streuung der Pinselstriche</span><input type="range" min="0" max="1" step="0.05"><output></output>`;
  const inp = l.querySelector("input"), out = l.querySelector("output");
  const sync = () => { inp.value = A.P.look.tvar ?? .6; out.textContent = (+inp.value).toFixed(2); };
  inp.oninput = () => { A.P.look.tvar = +inp.value; sync(); saveSoon(); };
  sync(); host.appendChild(l);
  const b = document.createElement("button"); b.className = "ghost"; b.textContent = `🎲 Striche neu würfeln (Seed ${A.P.look.tseed ?? 1})`;
  b.title = "Andere Pinselstriche werden durchsichtig bzw. deckend";
  b.onclick = () => { A.P.look.tseed = ((A.P.look.tseed ?? 1) % 999) + 1; b.textContent = `🎲 Striche neu würfeln (Seed ${A.P.look.tseed})`; saveSoon(); };
  host.appendChild(b);
}
function syncModels() {
  syncObjLook();
  const ul = $("#models"); ul.innerHTML = ""; const M = A.P?.modelle || [];
  $("#modelsHint").hidden = M.length > 0;
  M.forEach((o, i) => {
    const li = document.createElement("li"); li.classList.toggle("sel", i === A.sel);
    const echte = o.typ === "dreh" ? o.bildfarben !== false : !!o.echteFarben;
    li.innerHTML = `<div class="top"><b></b><button title="Entfernen">✕</button></div>
      <input type="range" min="0.2" max="2" step="0.01" title="Größe">
      ${o.typ === "datei" ? `<label>Drehen ↔<input type="range" class="ry" min="-180" max="180" step="1"></label>
        <label>Kippen ↕<input type="range" class="rx" min="-90" max="90" step="1"></label>
        <label>Neigen ⟲<input type="range" class="rr" min="-180" max="180" step="1"></label>
        <label class="pro">Vorne ↔ Hinten<input type="range" class="rz" min="-1" max="1" step="0.02"></label>` : ""}
      <label class="pro"><input type="checkbox" class="echt"> ${o.typ === "dreh" ? "Farben aus dem Foto" : o.typ === "datei" ? "Farben aus der Datei" : "Natürliche Farben statt Farbwelt"}</label>
      ${o.typ === "datei" ? `<div class="row"><button class="auto ghost" title="Modell analysieren und passende Materialien, Akzentteile und Farbwelt vergeben">✨ Automatisch texturieren</button>
        <button class="view ghost" title="Besten Blickwinkel und ideale Größe automatisch finden">🎯 Beste Ansicht</button></div>
        <details class="teile pro"><summary>Teile &amp; Materialien</summary><div class="tl"></div></details>` : ""}`;
    for (const [cls, key] of [["ry", "drehY"], ["rx", "drehX"], ["rr", "drehZ"], ["rz", "z"]]) { const el = li.querySelector("." + cls); if (!el) continue;
      el.value = o[key] || 0; el.oninput = () => { o[key] = +el.value; saveSoon(); rebuild(true); drawOverlay(); };
      el.ondblclick = () => { o[key] = 0; el.value = 0; saveSoon(); rebuild(true); drawOverlay(); };
      if (cls !== "rz") el.onchange = () => { layoutModels(A.P.modelle); saveSoon(); rebuild(true); drawOverlay(); }; }   // nach dem Drehen wieder ins Bild einpassen
    li.querySelector("b").textContent = modelName(o);
    if (o.quelle) {   // Namensnennung (Creative Commons): Titel, Urheber, Lizenz, Link
      const q = o.quelle, cr = document.createElement("div"); cr.className = "credit";
      cr.innerHTML = `© <a target="_blank" rel="noopener"></a> · <a target="_blank" rel="noopener" class="lz"></a> · via Sketchfab`;
      const [a1, a2] = cr.querySelectorAll("a"); a1.textContent = q.autor || "unbekannt"; a1.href = q.url; a2.textContent = q.lizenz; if (q.lizenzUrl) a2.href = q.lizenzUrl;
      cr.onclick = (e) => e.stopPropagation(); li.querySelector(".top").after(cr);
    }
    const r = li.querySelector("input[type=range]:not(.ry):not(.rx):not(.rr):not(.rz)"); r.value = o.skal || 1;
    r.oninput = () => { o.skal = +r.value; saveSoon(); rebuild(); drawOverlay(); };
    const c = li.querySelector("input.echt"); c.checked = echte;
    if (o.typ === "datei") {
      li.querySelector(".auto").onclick = (e) => { e.stopPropagation(); autoTexture(o, true); };
      li.querySelector(".view").onclick = (e) => { e.stopPropagation(); const D = FILE_CACHE.get(o.datei); if (!D) return;
        Object.assign(o, bestView(D)); layoutModels(A.P.modelle); syncModels(); saveSoon(); rebuild(true); drawOverlay(); note("🎯 Beste Ansicht gesetzt", "ok"); };
      const D = FILE_CACHE.get(o.datei), tl = li.querySelector(".tl"), parts = D?.parts || [];
      li.querySelector("summary").textContent = `Teile & Materialien (${parts.length})`;
      if (A.openParts === o.datei) li.querySelector("details").open = true;
      li.querySelector("details").ontoggle = (e) => { if (e.target.open) A.openParts = o.datei; else if (A.openParts === o.datei) A.openParts = null; };
      parts.forEach((p, pi) => {
        o.teile ||= []; const t = (o.teile[pi] ||= { name: p.name, mat: 0, akzent: false });
        const row = document.createElement("div"); row.className = "teil"; row.title = t.why || "";
        row.innerHTML = `<span class="tn"></span><select>${MAT_NAMES.map((n, k) => `<option value="${k}">${n}</option>`).join("")}</select>
          <label title="In der Akzentfarbe malen (wie die Stiele der Zwiebel)"><input type="checkbox"> Akzent</label>`;
        row.querySelector(".tn").textContent = p.name + (p.tris ? ` · ${p.tris.toLocaleString("de")} △` : "");
        const sel = row.querySelector("select"); sel.value = t.mat;
        sel.onchange = () => { t.mat = +sel.value; t.why = "von Hand gesetzt"; saveSoon(); rebuild(true); };
        const ak = row.querySelector("input"); ak.checked = !!t.akzent;
        ak.onchange = () => { t.akzent = ak.checked; t.why = "von Hand gesetzt"; saveSoon(); rebuild(true); };
        row.onclick = (e) => e.stopPropagation();
        tl.appendChild(row);
      });
    }
    c.onchange = () => { if (o.typ === "dreh") o.bildfarben = c.checked; else o.echteFarben = c.checked; saveSoon(); rebuild(); };
    li.querySelector("button").onclick = (e) => { e.stopPropagation(); M.splice(i, 1); A.sel = -1; syncModels(); saveSoon(); rebuild(); drawOverlay(); };
    li.onclick = (e) => { if (["INPUT", "SELECT", "OPTION", "SUMMARY", "BUTTON"].includes(e.target.tagName)) return; if (A.sel === i) return; A.sel = i; syncModels(); drawOverlay(); };
    ul.appendChild(li);
  });
}
$("#btnLayout").onclick = () => { layoutModels(A.P.modelle); syncModels(); saveSoon(); rebuild(); drawOverlay(); };
$("#btnClear").onclick = () => { if (!A.P.modelle.length || !confirm("Alle Objekte entfernen?")) return; A.P.modelle = []; A.sel = -1; syncModels(); saveSoon(); rebuild(); drawOverlay(); };
const stageEl = $("#stage");
stageEl.addEventListener("dragover", (e) => { e.preventDefault(); $("#dropHint").hidden = false; });
stageEl.addEventListener("dragleave", (e) => { if (!stageEl.contains(e.relatedTarget)) $("#dropHint").hidden = true; });
stageEl.addEventListener("drop", (e) => { e.preventDefault(); $("#dropHint").hidden = true; if (A.step !== 1) setStep(1);
  droppedFiles(e.dataTransfer).then(upload3D); });

// ---------- Modell berechnen ----------
let rebuildT = null;
function rebuild(now) {
  clearTimeout(rebuildT);
  rebuildT = setTimeout(() => { if (A.P && R) R.setShape({ mesh: buildModelsMesh(A.P.modelle, A.P.look) }); }, now ? 0 : 60);
}

// ---------- Vorschau-Fläche ----------
function sizeView() {
  const wrap = $(".frame"), k = Math.min((wrap.clientWidth - 8) / 9, (wrap.clientHeight - 8) / 16);
  for (const c of [view, overlay]) { c.style.width = `${9 * k}px`; c.style.height = `${16 * k}px`; }
  // Vorschau so scharf wie der Bildschirm (begrenzt, damit schwache Rechner flüssig bleiben)
  const ph = Math.min(fastPreview || IS_MOBILE ? (IS_MOBILE ? 720 : 900) : MAX_PREV_H, Math.max(640, Math.round(16 * k * devicePixelRatio)));
  view.width = Math.round(ph * 9 / 16); view.height = ph;
  overlay.width = Math.round(9 * k * devicePixelRatio); overlay.height = Math.round(16 * k * devicePixelRatio);
  drawOverlay();
}
window.addEventListener("resize", sizeView);
// Weltkoordinaten (Höhe 2, Breite 1.125, Mitte 0) <-> Bildschirm (0..1)
const toScr = (x, y) => [0.5 + x / (2 * 9 / 16), 0.5 - y / 2];
const toWorld = ([sx, sy]) => [(sx - 0.5) * 2 * 9 / 16, (0.5 - sy) * 2];
function drawOverlay() {
  const W = overlay.width, H = overlay.height; og.clearRect(0, 0, W, H);
  if (!A.P || A.step !== 1) return;
  const o = A.P.modelle[A.sel]; if (!o) return;
  const [sx, sy] = toScr(o.x, o.y), r = (o.groesse || 1) * (o.skal || 1) * 0.28 * H;
  og.strokeStyle = "rgba(224,48,106,.8)"; og.setLineDash([8, 6]); og.lineWidth = 1.5 * devicePixelRatio;
  og.beginPath(); og.arc(sx * W, sy * H, r, 0, 7); og.stroke(); og.setLineDash([]);
}
const pos = (e) => { const b = overlay.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
overlay.addEventListener("pointerdown", (e) => {
  if (!A.P || A.step !== 1 || !A.P.modelle.length) return;
  const p = pos(e), w = toWorld(p);
  let best = -1, bd = 1e9;
  A.P.modelle.forEach((o, i) => { const d = Math.hypot(o.x - w[0], o.y - w[1]) / ((o.groesse || 1) * (o.skal || 1)); if (d < bd) { bd = d; best = i; } });
  if (bd > 0.9) { A.sel = -1; syncModels(); drawOverlay(); return; }
  A.sel = best; const o = A.P.modelle[best];
  A.drag = { start: w, x: o.x, y: o.y }; overlay.setPointerCapture(e.pointerId); syncModels(); drawOverlay();
});
overlay.addEventListener("pointermove", (e) => {
  if (!A.drag) return;
  const w = toWorld(pos(e)), o = A.P.modelle[A.sel];
  o.x = A.drag.x + w[0] - A.drag.start[0]; o.y = A.drag.y + w[1] - A.drag.start[1]; rebuild(true); drawOverlay();
});
overlay.addEventListener("pointerup", () => { if (A.drag) { A.drag = null; saveSoon(); } });

// ---------- Regler ----------
const QUICK_LOOK = [["glow", "Glow", 0, 1.2, .05], ["pinselgroesse", "Pinselgröße", .3, 2.5, .05], ["vielfalt", "Pinsel-Vielfalt (Striche, Tupfer, Flächen)", 0, 1, .05],
  ["akzent", "Akzent-Widerschein", 0, 1, .05], ["linien", "Konstruktionslinien", 0, 1, .05], ["dynamik", "Farbdynamik", 0, 2, .05]];
const FINE_LOOK = [["saettigung", "Farbkraft", .5, 2, .05], ["kante", "Backlight", 0, 3, .05], ["chaos", "Pinselspuren", 0, 2.5, .05],
  ["glanz", "Glanzstriche", 0, 2.5, .05], ["stufen", "Farbstufen", 3, 8, 1], ["licht", "Lichtrichtung", 0, 360, 1],
  ["highlight", "Highlightkante", 0, 1.5, .05], ["linienU", "Linien senkrecht (Anzahl)", 0, 16, 1], ["linienV", "Linien quer (Anzahl)", 0, 12, 1],
  ["schein", "Farbschein im Hintergrund", 0, .5, .01],
  ["klar", "Glas: Durchsicht", 0, 1, .05], ["brechung", "Glas: Brechung", 0, .15, .005], ["saeume", "Glas: Farbsäume", 0, 1, .05]];
const STAGE_LOOK = [["flare", "Lensflare (bei hellen Glanzstellen)", 0, .8, .05], ["tiefe", "Tiefe: Pinselstriche vorne & hinten", 0, 1.5, .05],
  ["unschaerfe", "Unschärfe (Fokus auf dem Objekt)", 0, 1, .05], ["umgebung", "Umgebungslicht (Farben des Objekts)", 0, 1, .05]];
const QUICK_MOVE = [["staerke", "Stärke der Bewegung", 0, 2, .05], ["drehung", "3D-Drehung", 0, 2, .05]];
// Einfach-Modus: nur die wichtigsten Regler. Alles andere unter „Profi-Einstellungen“.
const SIMPLE_KEYS = new Set(["glow", "pinselgroesse", "staerke", "drehung"]);
function slider(host, obj, [key, label, min, max, step], onChange) {
  const l = document.createElement("label"); l.className = "ctl" + (SIMPLE_KEYS.has(key) ? "" : " pro");
  l.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}"><output></output>`;
  const inp = l.querySelector("input"), out = l.querySelector("output");
  l.sync = () => { inp.value = A.P[obj][key]; out.textContent = step >= 1 ? inp.value : (+inp.value).toFixed(2); };
  inp.oninput = () => { A.P[obj][key] = +inp.value; l.sync(); onChange?.(key); saveSoon(); };
  $(host).appendChild(l); return l;
}
const SLIDERS = [];
function buildUI() {
  for (const d of QUICK_LOOK) SLIDERS.push(slider("#quickLook", "look", d));
  for (const d of STAGE_LOOK) SLIDERS.push(slider("#stageLook", "look", d));
  const bd = document.createElement("button"); bd.className = "ghost"; bd.textContent = "🎲 Tiefen-Striche neu würfeln";
  bd.title = "Andere Anordnung der unscharfen Pinselstriche im Vorder- und Hintergrund";
  bd.onclick = () => { A.P.look.tiefenSeed = ((A.P.look.tiefenSeed ?? 3) % 999) + 1; saveSoon(); };
  $("#stageLook").appendChild(bd);
  for (const d of FINE_LOOK) SLIDERS.push(slider("#fineLook", "look", d, (k) => k.startsWith("linien") && rebuild()));
  for (const d of QUICK_MOVE) SLIDERS.push(slider("#quickMove", "move", d));
  const pal = $("#palettes");
  for (const [k, p] of Object.entries(PRESETS)) {
    const b = document.createElement("button"); b.className = "pal"; b.dataset.k = k;
    const d = deriveLook({ base: p.base });
    b.style.background = `radial-gradient(circle at 35% 40%, ${schemeHex(p.base, "warm", 4)} 0 7%, ${schemeHex(p.base, "warm", 3)} 14%, ${p.base} 30%, ${schemeHex(p.base, "cool", 1)} 46%, ${d.rim} 52%, ${d.bg2} 64%), ${d.bg1}`;
    b.innerHTML = `<span>${p.name}</span>`;
    b.onclick = () => { A.P.look.base = PRESETS[k].base; A.P.look.preset = k; deriveLook(A.P.look); syncAll(); saveSoon(); rebuild(); };
    pal.appendChild(b);
  }
  // jede Farbe verschiebt das ganze Schema mit (kohärent): Farbton dreht, Sättigung/Helligkeit skalieren
  for (const k of ["base", "accent", "rim", "bg1"]) $(`#col-${k}`).oninput = (e) => {
    shiftScheme(A.P.look, k, e.target.value); A.P.look.preset = "eigen"; syncAll(); saveSoon(); rebuild(); };
  const mo = $("#motions");
  for (const [k, m] of Object.entries(MOTIONS)) {
    const b = document.createElement("button"); b.className = "motion"; b.dataset.k = k;
    b.innerHTML = `<span class="ic">${m.ic}</span><b>${m.name}</b><small>${m.txt}</small>`;
    b.onclick = () => { Object.assign(A.P.move, m.v, { motion: k }); syncAll(); saveSoon(); A.t0 = performance.now(); };
    mo.appendChild(b);
  }
  document.querySelectorAll("#durSeg button").forEach((b) => b.onclick = () => { A.P.move.dauer = +b.dataset.v; syncAll(); saveSoon(); });
  document.querySelectorAll("#loopSeg button").forEach((b) => b.onclick = () => { A.P.loops = +b.dataset.v; syncAll(); saveSoon(); });
}
const shade = (hex, k) => "#" + hex2rgb(hex).map((v) => Math.round(Math.min(1, v * k) * 255).toString(16).padStart(2, "0")).join("");
function syncAll() {
  SLIDERS.forEach((s) => s.sync());
  // Farbwelt „Aus Bild“, wenn ein farbiges Bild eingefügt wurde
  let card = document.querySelector('.pal[data-k="bild"]'); const f = A.P.fotoFarben;
  if (f && !card) {
    card = document.createElement("button"); card.className = "pal"; card.dataset.k = "bild"; card.innerHTML = "<span>Aus Bild</span>";
    card.onclick = () => { Object.assign(A.P.look, A.P.fotoFarben, { preset: "bild" }); syncAll(); saveSoon(); };
    $("#palettes").prepend(card);
  }
  if (card) { card.hidden = !f; if (f) card.style.background = `radial-gradient(circle at 35% 40%, ${f.rim} 0 8%, ${f.base} 22%, ${f.accent} 40%, ${f.bg2} 64%), ${f.bg1}`; }
  document.querySelectorAll(".pal").forEach((b) => b.classList.toggle("on", b.dataset.k === A.P.look.preset));
  document.querySelectorAll(".motion").forEach((b) => b.classList.toggle("on", b.dataset.k === A.P.move.motion));
  document.querySelectorAll("#durSeg button").forEach((b) => b.classList.toggle("on", +b.dataset.v === A.P.move.dauer));
  document.querySelectorAll("#loopSeg button").forEach((b) => b.classList.toggle("on", +b.dataset.v === A.P.loops));
  for (const k of ["base", "accent", "rim", "bg1"]) $(`#col-${k}`).value = A.P.look[k];
}

function uniforms(P = A.P) {
  const L = P.look, M = P.move, s = M.staerke;
  return {
    rampA: schemeRamp(L.base, "warm"), rampB: rampFrom(L.accent, L.rim), uBase: hex2rgb(L.base), uRim: hex2rgb(L.rim), uBg1: hex2rgb(L.bg1), uBg2: hex2rgb(L.bg2), uSmudge: hex2rgb(L.smudge || "#8a8079"),
    uFlowAmt: M.fluss * s, uFlowScale: M.flussGroesse, uPulse: M.puls * s, uStroke: PINSEL_SKALA / Math.max(.1, L.pinselgroesse ?? 1), uBVar: L.vielfalt ?? .6, uChaos: L.chaos, uBands: L.stufen,
    uLightAng: L.licht * Math.PI / 180, uLightWander: M.lichtWandern * s, uPlastic: L.plastik, uGloss: L.glanz, uRimAmt: L.kante,
    uParticles: 0, uGlowBg: L.schein * (0.6 + Math.min(L.glow, 1.2) * 0.4), uBloom: Math.min(L.glow, 1.2), uSat: L.saettigung,   // Glow nie zu stark
    uBreath: M.atmen * s, uFloat: M.schweben * s, uSpin: Math.round(M.lichtkreis), uGlowPulse: M.glowPuls * s,
    uBgStrokes: 0, uEdge: L.highlight, uAccent: L.akzent,
    uLines: L.linien, uDyn: L.dynamik, uTSeed: L.tseed ?? 1, uTVar: L.tvar ?? .6, uSpec: L.spektral ?? .5, uExit: L.austritt ?? .5, uFlare: Math.min(L.flare ?? .5, .8), uDepth: L.tiefe ?? .6, uDof: L.unschaerfe ?? .7, uAmb: L.umgebung ?? .35, uDSeed: L.tiefenSeed ?? 3, uClear: L.klar ?? .8, uRefr: L.brechung ?? .05, uDisp: L.saeume ?? .35, uLineU: Math.round(L.linienU), uLineV: Math.round(L.linienV),
    rot: { sway: (M.sway || 0) * M.drehung, tilt: (M.tilt || 0) * M.drehung, indiv: (M.indiv || 0) * M.drehung, spin: Math.round(M.spin || 0) },
  };
}

// ---------- Vorschau ----------
// Leistung: gerechnet wird nur, wenn sich etwas geändert hat (Standbild kostet dann nichts),
// beim Abspielen höchstens 30 Bilder/s (das Reel hat ohnehin 30 fps)
let lastKey = "", lastT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!A.P || !R || A.exporting || A.loading) return;
  if (A.playing) { if (now - lastT < 32) return; A.phase = ((now - A.t0) / 1000 / A.P.move.dauer) % 1; }
  const u = uniforms();
  const key = JSON.stringify(u) + A.phase + "|" + view.width + "x" + view.height + "|" + R.ver + "|" + R.superSample;
  if (key === lastKey) return;
  lastKey = key; lastT = now;
  try { R.render(u, A.phase);
    if (!A.glChecked) { A.glChecked = true; const e = R.gl.getError(); if (e) viewError("WebGL-Fehler " + e + " beim ersten Bild"); else window.AppLog?.log("Vorschau läuft ✓"); }
  } catch (e) { if (!A.renderErr) { A.renderErr = true; viewError(e.message + "\n" + (e.stack || "").split("\n").slice(0, 3).join("\n")); } }
  if (A.step === 3) $("#phase").value = A.phase;
}
$("#btnPlay").onclick = () => { A.playing = !A.playing; $("#btnPlay").textContent = A.playing ? "❚❚" : "▶"; A.t0 = performance.now() - A.phase * A.P.move.dauer * 1000; };
$("#phase").oninput = (e) => { A.playing = false; $("#btnPlay").textContent = "▶"; A.phase = +e.target.value; };

// ---------- Hochauflösend rendern (Stillframe & Export) ----------
function hiRes(P = A.P) {
  const c = document.createElement("canvas"); c.width = OUT_W; c.height = OUT_H;
  const RX = new Renderer(c); RX.superSample = 2;
  // Export: Formen in voller Ausgabeauflösung berechnen, feines 3D-Gitter
  RX.setShape({ mesh: buildModelsMesh(P.modelle, P.look) });
  return { c, RX, done: () => RX.gl.getExtension("WEBGL_lose_context")?.loseContext() };
}
$("#btnPng").onclick = async () => {
  const { c, RX, done } = hiRes(); RX.render(uniforms(), 0);
  const blob = await new Promise((r) => c.toBlob(r, "image/png")); done();
  const fd = new FormData(); fd.append("file", blob, "still.png");
  const r = await api(`/api/projekte/${encodeURIComponent(A.P.id)}/still`, { method: "POST", body: fd });
  note(`Gespeichert: ${r.ordner}\\${r.datei}`, "ok");
};
// Ein Reel rendern (aktuelles A.P). Rückgabe: Ergebnis des Servers. progress(i, n) für Fortschrittsanzeigen.
async function exportReel(progress) { await saveNow(); return exportProject(A.P, progress); }
// Rendert ein beliebiges Reel (P), unabhängig davon, welches gerade offen ist.
// bg = true: im Hintergrund – nach jedem Bild kurz Luft lassen, damit die Oberfläche flüssig bedienbar bleibt
async function exportProject(P, progress, bg = false, cancel = () => A.cancelExport) {
  const fps = 30, n = Math.round(P.move.dauer * fps);
  const { c, RX, done } = hiRes(P);
  try {
    const { job } = await api("/api/export/start", json({ projekt: P.name, id: P.id }));
    const u = uniforms(P);
    let up = Promise.resolve();   // Hochladen läuft parallel zum Rechnen des nächsten Bildes
    for (let i = 0; i < n; i++) {
      if (cancel()) throw new Error("abgebrochen");
      if (bg) {   // Hintergrund: Vorrang für dich – solange du klickst, tippst oder Regler ziehst, wartet das Rendern
        await new Promise((r) => setTimeout(r, document.hidden ? 0 : 40));
        while (!cancel() && performance.now() - (A.lastInput || 0) < 1500) await new Promise((r) => setTimeout(r, 250));
      }
      RX.render(u, i / n);
      const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.93));
      const fd = new FormData(); fd.append("file", blob, `${i}.jpg`);
      await up; up = api(`/api/export/${job}/bild/${i}`, { method: "POST", body: fd });
      progress?.(i + 1, n);
    }
    await up;
    progress?.(n, n, "Video wird erstellt …");
    const credits = P.modelle.filter((o) => o.quelle).map((o) => o.quelle);
    const r = await api(`/api/export/${job}/fertig`, json({ fps, loops: P.loops, credits }));
    r.creditsList = credits;
    return r;
  } finally { done(); }
}
$("#btnExport").onclick = async () => {
  if (A.exporting) return;
  if (!IS_LOCAL) {   // Handy: wenn möglich am PC rendern lassen
    await saveNow(); await pcStatus();
    if (PC.online) { await pcRender([A.P.id]); return; }
    if (!confirm("Das Tool ist am PC gerade nicht offen. Auf dem Handy rendern? (dauert länger, Bildschirm anlassen)")) return;
  }
  A.exporting = true; A.cancelExport = false; $("#btnExport").disabled = true; $("#exportBar").style.width = "0";
  try {
    const r = await exportReel((i, n, t) => { $("#exportBar").style.width = `${i / n * 92}%`; $("#exportMsg").textContent = t || `Bild ${i} von ${n} …`; });
    $("#exportBar").style.width = "100%";
    $("#exportMsg").innerHTML = `Fertig ✓ <b></b><br>Gespeichert: ${r.ordner}<br><video controls playsinline loop src="${r.url}" style="width:100%;max-height:50vh;border-radius:8px;margin-top:6px"></video>
      <button class="ghost shareNow" style="width:100%;margin-top:6px">📤 Teilen / speichern</button><br><span class="hint">Ohne Ton – Sound wählst du in Instagram.</span>`;
    $("#exportMsg b").textContent = r.datei;
    $("#exportMsg .shareNow").onclick = async () => shareOrDownload(new File([await (await fetch(r.url)).blob()], r.datei, { type: "video/mp4" }));
    instaAfterExport(r, r.creditsList);
    drawList();
  } catch (e) { $("#exportMsg").textContent = "Export fehlgeschlagen: " + e.message; }
  finally { A.exporting = false; $("#btnExport").disabled = false; }
};

// ---------- Einfach / Profi, Handy ----------
const IS_LOCAL = true;   // Handy-App: alles läuft hier, es gibt keinen PC
const IS_MOBILE = matchMedia("(max-width: 760px)").matches || /Android|iPhone/i.test(navigator.userAgent);
const PRO_KEY = "abstractReels.profi";
let proMode = false; try { proMode = localStorage.getItem(PRO_KEY) === "1"; } catch {}
if (IS_MOBILE) proMode = false;
if (IS_MOBILE && R) R.superSample = 1;   // Handy: Vorschau ohne Überabtastung (flüssig, spart Akku)
document.body.classList.toggle("simple", !proMode); document.body.classList.add("remote", "phoneapp");
$("#chkPro").checked = proMode;
$("#chkPro").onchange = (e) => { proMode = e.target.checked; document.body.classList.toggle("simple", !proMode); try { localStorage.setItem(PRO_KEY, proMode ? "1" : "0"); } catch {} };
$("#reelSel").onchange = (e) => openProject(e.target.value);
$("#btnPhone").onclick = async () => {
  try { const r = await api("/api/handy/app", { method: "POST" }); $("#phoneQr").innerHTML = r.qr || ""; $("#phoneUrl").textContent = r.url; $("#phoneDlg").showModal(); }
  catch (e) { note(e.message, "err"); }
};
$("#phoneClose").onclick = () => $("#phoneDlg").close();

// ---------- PC rendert für das Handy ----------
// Am PC meldet sich das Tool regelmäßig beim Server (inkl. Render-Fortschritt) und holt Render-Aufträge vom Handy ab.
// Auf dem Handy: Rendern wird als Auftrag an den PC geschickt, solange das Tool dort offen ist – sonst rendert das Handy selbst.
const PC = { online: false, bg: null };
async function pcPulse() {
  if (!IS_LOCAL) return;
  try {
    const r = await api("/api/pc/puls", json({ bg: BG.run ? { run: true, name: BG.name, k: BG.k + 1, n: BG.todo.length, pct: BG.n ? Math.round(BG.i / BG.n * 100) : 0 } : { run: false } }));
    if (r.auftraege?.length) {
      await drawList();
      const items = r.auftraege.map((id) => A.list.find((p) => p.id === id)).filter(Boolean);
      if (BG.run) { for (const it of items) if (!BG.todo.some((t) => t.id === it.id)) BG.todo.push(it); bgShow(); }
      else if (items.length) batchRun(items);
    }
  } catch {}
}
async function pcStatus() {
  if (IS_LOCAL) return;
  try { const r = await api("/api/pc/status"); PC.online = r.online; PC.bg = r.bg;
    const el = $("#bgStatus");
    if (r.online && r.bg?.run) { el.hidden = false; el.querySelector("span").textContent = `🖥 PC rendert ${r.bg.k}/${r.bg.n} · ${r.bg.name} · ${r.bg.pct} %`; el.querySelector("i").style.width = `${r.bg.pct}%`; }
    else if (!BG.run) el.hidden = true;
    if (r.fertig) drawList();
  } catch {}
}
async function pcRender(ids) {
  await api("/api/render/anfordern", json({ ids }));
  note(`🖥 Der PC rendert ${ids.length === 1 ? "das Reel" : ids.length + " Reels"} im Hintergrund – du kannst das Handy weglegen. Fertig = grüner Punkt.`, "ok");
  pcStatus();
}
// Handy-App: kein PC – kein Abgleich nötig

// ---------- Alle Reels rendern – im Hintergrund ----------
for (const ev of ["pointerdown", "keydown", "wheel", "input"]) addEventListener(ev, () => { A.lastInput = performance.now(); }, { capture: true, passive: true });
addEventListener("pointermove", (e) => { if (e.buttons) A.lastInput = performance.now(); }, { capture: true, passive: true });
// Rendert in einem eigenen, unsichtbaren Renderer. Das geöffnete Reel bleibt unberührt, man kann weiterarbeiten.
const BG = { run: false, cancel: false, todo: [], k: 0, name: "", i: 0, n: 0, log: {} };
const AUTO_KEY = "abstractReels.autoRender";
async function batchOpen() { await drawList(); batchList(); $("#batchDlg").showModal(); }
// Reihenfolge: zuerst noch nie gerenderte Reels, danach geänderte. Geplante/gepostete Reels nie automatisch.
function batchTodo() {
  const l = A.list.filter((p) => p.modelle && (p.export === "fehlt" || p.export === "veraltet"));
  return [...l.filter((p) => p.export === "fehlt"), ...l.filter((p) => p.export === "veraltet")];
}
function batchList() {
  const ul = $("#batchList"); ul.innerHTML = "";
  for (const p of A.list) {
    const li = document.createElement("li"); li.dataset.id = p.id;
    li.innerHTML = `<span class="dot ${p.export}"></span><b></b><span class="hint"></span>`;
    li.querySelector("b").textContent = p.name;
    li.querySelector(".hint").textContent = BG.log[p.id] || (!p.modelle ? "kein Modell" : EX_TIP[p.export]);
    ul.appendChild(li);
  }
  const todo = batchTodo();
  $("#batchInfo").textContent = BG.run ? bgText() : todo.length ? `${todo.length} von ${A.list.length} Reels müssen gerendert werden.` : "Alle Reels sind aktuell gerendert ✓";
  $("#batchStart").disabled = !todo.length || BG.run; $("#batchStop").hidden = !BG.run;
}
function bgText() { return `Reel ${BG.k + 1} von ${BG.todo.length}: „${BG.name}“ – ${BG.n ? Math.round(BG.i / BG.n * 100) : 0} %`; }
function bgShow() {
  const el = $("#bgStatus"); el.hidden = !BG.run;
  if (!BG.run) return;
  el.querySelector("span").textContent = `🎬 ${BG.k + 1}/${BG.todo.length} · ${BG.name} · ${BG.n ? Math.round(BG.i / BG.n * 100) : 0} %`;
  el.querySelector("i").style.width = `${(BG.k + (BG.n ? BG.i / BG.n : 0)) / BG.todo.length * 100}%`;
  if ($("#batchDlg").open) { $("#batchInfo").textContent = bgText(); $("#batchBar").style.width = el.querySelector("i").style.width;
    const h = $(`#batchList li[data-id="${CSS.escape(BG.todo[BG.k]?.id || "")}"] .hint`); if (h) h.textContent = BG.log[BG.todo[BG.k].id]; }
}
async function batchRun(list) {
  if (BG.run) return;
  await drawList();
  const todo = list || batchTodo(); if (!todo.length) { batchList(); return; }
  Object.assign(BG, { run: true, cancel: false, todo, k: 0, log: {} });
  let ok = 0;
  try {
    for (const [k, item] of todo.entries()) {
      if (BG.cancel) break;
      BG.k = k; BG.name = item.name; BG.i = 0; BG.n = 0; BG.log[item.id] = "lädt …"; bgShow();
      try {
        if (A.P?.id === item.id && A.saveT) await saveNow();          // offenes Reel: erst speichern
        const P = normalizeProject(await api(`/api/projekte/${encodeURIComponent(item.id)}`));
        A.bgKeep = P.modelle.map((o) => o.datei);
        await Promise.all(P.modelle.filter((o) => o.typ === "datei").map((o) => loadFile3D(o)));
        const r = await exportProject(P, (i, n, t) => { BG.i = i; BG.n = n; BG.log[item.id] = t || `Bild ${i} von ${n}`; bgShow(); }, true, () => BG.cancel);
        BG.log[item.id] = "fertig ✓"; ok++;
        await instaAfterExport(r, r.creditsList, true);
      } catch (e) { BG.log[item.id] = BG.cancel ? "abgebrochen" : "Fehler: " + e.message; }
      finally { A.bgKeep = null; }
      await drawList(); if ($("#batchDlg").open) batchList();
    }
  } finally {
    BG.run = false; bgShow(); await drawList(); if ($("#batchDlg").open) batchList();
    if (ok || BG.cancel) note((BG.cancel ? "Hintergrund-Rendern abgebrochen. " : "🎬 Hintergrund-Rendern fertig: ") + `${ok} Reel(s) gerendert.`, "ok");
  }
}
// Automatisch: alle 2 Minuten nachsehen, ob Reels fehlen oder geändert wurden (frisch bearbeitete erst nach 3 Minuten Ruhe)
let autoRender = false; try { autoRender = localStorage.getItem(AUTO_KEY) === "1"; } catch {}
$("#batchAuto").checked = autoRender;
$("#batchAuto").onchange = (e) => { autoRender = e.target.checked; try { localStorage.setItem(AUTO_KEY, autoRender ? "1" : "0"); } catch {} if (autoRender) autoCheck(); };
async function autoCheck() {
  if (!autoRender || BG.run || A.exporting) return;
  await drawList();
  const now = Date.now() / 1000, todo = batchTodo().filter((p) => now - (p.geaendert || 0) > 180 && !(p.id === A.P?.id && A.saveT));
  if (todo.length) batchRun(todo);
}
setInterval(autoCheck, 120000); setTimeout(autoCheck, 15000);
$("#btnBatch").onclick = batchOpen;
$("#bgStatus").onclick = batchOpen;
$("#batchClose").onclick = () => $("#batchDlg").close();   // schließen geht jederzeit – es läuft im Hintergrund weiter
$("#batchStart").onclick = async () => {
  if (!IS_LOCAL) { await pcStatus(); if (PC.online) { await drawList(); await pcRender(batchTodo().map((p) => p.id)); $("#batchDlg").close(); return; } }
  batchRun(); setTimeout(() => $("#batchDlg").close(), 600); };
$("#batchStop").onclick = () => { BG.cancel = true; };
$("#batchClean").onclick = async () => {
  if (BG.run) return;
  if (!confirm("Alle bisherigen Videos im Ordner „Videos“ und die Instagram-Warteschlange in den Papierkorb des Tools verschieben?")) return;
  try { const r = await api("/api/exporte/aufraeumen", { method: "POST" }); note(`🧹 ${r.videos} alte Videos in den Papierkorb verschoben (${r.ordner}).`, "ok"); }
  catch (e) { note(e.message, "err"); }
  await drawList(); batchList();
};

// ---------- Instagram ----------
const IG = { cfg: null };
async function instaLoad() { const d = await api("/api/instagram"); IG.cfg = d.einstellungen; IG.q = d.warteschlange; return d; }
async function instaEnqueue(video, reel, credits) {
  return api("/api/instagram/warteschlange", json({ video, reel, credits }));
}
async function instaAfterExport(r, credits, silent = false) {
  try {
    await instaLoad();
    if (silent) { if (IG.cfg.nach_export) await instaEnqueue(r.datei, r.reel, credits); return; }
    const box = document.createElement("div");
    if (IG.cfg.nach_export) {
      const it = await instaEnqueue(r.datei, r.reel || A.P.name, credits);
      box.innerHTML = instaMode() === "api"
        ? `📲 Für Instagram eingeplant${IG.cfg.aktiv ? ` (wird ab ${IG.cfg.uhrzeit} Uhr gepostet${IG.cfg.testmodus ? " – Testmodus" : ""})` : " – automatisches Posten ist noch aus"}. <a href="#" class="igopen">Warteschlange</a>`
        : `📲 Instagram-Paket bereit (Vorschlag: ${fmtSlot(it.vorschlag)}). <a href="#" class="igopen">Zum Einplanen öffnen</a>`;
    } else {
      box.innerHTML = `<button class="ghost">📲 Für Instagram einplanen</button>`;
      box.querySelector("button").onclick = async () => { await instaEnqueue(r.datei, r.reel || A.P.name, credits); box.textContent = "📲 Eingeplant ✓"; };
    }
    box.querySelector(".igopen")?.addEventListener("click", (e) => { e.preventDefault(); instaOpen(); });
    $("#exportMsg").appendChild(box);
  } catch (e) { note("Instagram: " + e.message, "err"); }
}
const SUITE_URL = "https://business.facebook.com/latest/reels_composer";   // „Reel erstellen“ für Abstract Reels + @ae.work.space
const WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const fmtSlot = (v) => { if (!v) return ""; const d = new Date(v); return `${WT[d.getDay()]} ${d.toLocaleDateString("de", { day: "2-digit", month: "2-digit" })}, ${d.toLocaleTimeString("de", { hour: "2-digit", minute: "2-digit" })} Uhr`; };
function instaMode() { return IG.cfg?.modus === "api" ? "api" : "paket"; }
function instaFill() {
  const c = IG.cfg, isApi = instaMode() === "api";
  document.querySelectorAll(".igmode button").forEach((b) => b.classList.toggle("on", b.dataset.m === instaMode()));
  $("#igApi").hidden = !isApi; $("#igTestBtn").hidden = !isApi;
  $("#igModeHint").textContent = isApi
    ? "Postet selbstständig über die offizielle Schnittstelle, solange das Tool läuft. Braucht ein Meta-Entwicklerkonto (Handynummer oder Kreditkarte)."
    : "Pro Reel ein Klick auf „🚀 Einplanen“: Die Beschreibung liegt in der Zwischenablage, „Reel erstellen“ in der Business Suite und der Ordner mit dem markierten Video gehen auf. Video hineinziehen, Strg+V, Termin wählen – fertig.";
  $("#igFoot").textContent = isApi ? "Gepostet wird ab der eingestellten Uhrzeit der nächste wartende Eintrag. Protokoll: Instagram/instagram.log"
    : "Termine werden automatisch auf die nächsten freien Tage verteilt. Pakete: Projektordner → Instagram/Pakete.";
  $("#igId").value = c.ig_user_id || ""; $("#igToken").value = ""; $("#igVer").value = c.api_version || "v26.0";
  $("#igAktiv").checked = !!c.aktiv; $("#igTest").checked = !!c.testmodus; $("#igNachExport").checked = !!c.nach_export;
  $("#igZeit").value = c.uhrzeit || "18:07"; $("#igProTag").value = c.pro_tag || 1;
  $("#igVorlage").value = c.vorlage || ""; $("#igTags").value = c.hashtags || "";
  $("#igToken").placeholder = c.token ? "gespeichert ✓ – leer lassen = behalten" : "Token einfügen";
  const ok = c.token && c.ig_user_id;
  $("#instaStatus").textContent = !ok ? "Noch nicht verbunden – unter „Verbindung einrichten“ Token und Konto-ID eintragen."
    : c.aktiv ? `Automatisch posten: an – ab ${c.uhrzeit} Uhr, ${c.pro_tag} pro Tag${c.testmodus ? " (Testmodus)" : ""}.` : "Verbunden, automatisches Posten ist aus.";
}
function instaQueue() {
  const ul = $("#igQueue"); ul.innerHTML = ""; const isApi = instaMode() === "api";
  if (!IG.q.length) { ul.innerHTML = `<li class="hint">Noch nichts eingeplant – exportierte Reels landen hier.</li>`; return; }
  const ST = { wartet: isApi ? "wartet" : "bereit zum Einplanen", "läuft": "wird gepostet …", gepostet: "gepostet ✓", geplant: "in der Business Suite geplant ✓", fehler: "Fehler" };
  for (const it of [...IG.q].reverse()) {
    const li = document.createElement("li");
    li.innerHTML = `<div><span class="st"></span> · <b class="rn"></b> <span class="hint vn"></span></div><div class="hint when"></div><textarea rows="3"></textarea>
      <div class="hint info"></div><div class="row wrap">
        <button class="primary plan">🚀 Einplanen</button><button class="ghost done">✓ Ist geplant</button>
        <button class="ghost now">Jetzt posten</button><button class="ghost retry" hidden>Erneut einplanen</button><button class="ghost del">✕</button></div>`;
    const st = li.querySelector(".st"); st.textContent = ST[it.status] || it.status; st.classList.add(it.status === "geplant" ? "gepostet" : it.status);
    li.querySelector(".rn").textContent = it.reel; li.querySelector(".vn").textContent = it.video;
    li.querySelector(".when").textContent = it.vorschlag && it.status !== "gepostet" ? `Vorschlag: ${fmtSlot(it.vorschlag)}` : "";
    const ta = li.querySelector("textarea"); ta.value = it.caption || ""; ta.disabled = it.status === "gepostet";
    ta.onchange = () => api(`/api/instagram/warteschlange/${it.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caption: ta.value }) });
    const info = li.querySelector(".info");
    if (it.status === "fehler") info.textContent = it.fehler || "";
    else if (it.status === "gepostet") { info.innerHTML = `<a target="_blank" rel="noopener">Auf Instagram ansehen</a>`; const a = info.querySelector("a"); a.href = it.permalink || "#"; if (!it.permalink) a.textContent = "Gepostet"; }
    else if (it.test && isApi) info.textContent = it.test;
    const q = (c) => li.querySelector(c);
    q(".plan").hidden = isApi || it.status === "geplant"; q(".done").hidden = isApi;
    const guide = li.querySelector(".info");
    q(".done").textContent = it.status === "geplant" ? "↺ Doch nicht geplant" : "✓ Ist geplant";
    q(".now").hidden = !isApi || it.status === "gepostet" || it.status === "läuft";
    q(".retry").hidden = !isApi || it.status !== "fehler";
    // Ein Klick: Text in die Zwischenablage, „Reel erstellen“ öffnen, Video im Explorer markieren, Termin anzeigen
    q(".plan").textContent = "📤 An Instagram + 📋 Text";
    q(".plan").onclick = async () => {
      try { await navigator.clipboard.writeText(ta.value); } catch { ta.select(); document.execCommand("copy"); }
      if (true) {   // Handy: Video in die Galerie, Text in die Zwischenablage, dann in der Instagram-App planen
        note("Video wird geladen …");
        const b = await videoBlob(it.video).catch((e) => { note(e.message, "err"); return null; }); if (!b) return;
        note("📋 Text kopiert – im Teilen-Menü „Instagram → Reels“ wählen.", "ok");
        await shareOrDownload(new File([b], it.video, { type: "video/mp4" }));
        guide.innerHTML = `<b>So geht's weiter:</b><br>1. Im Teilen-Menü <b>Instagram → Reels</b> wählen (oder Video speichern und in Instagram öffnen)<br>2. ♪ Sound in Instagram wählen (Trend-Sound)<br>3. Weiter → Textfeld lange drücken → <b>Einfügen</b><br>4. „Weitere Optionen“ → <b>„Diesen Reel planen“</b> → ${fmtSlot(it.vorschlag)}<br>5. Hier „✓ Ist geplant“`;
        return;
      }
      window.open(SUITE_URL, "_blank", "noopener");
      api(`/api/instagram/ordner/${it.id}`, { method: "POST" }).catch(() => {});
      guide.innerHTML = `<b>So geht's weiter:</b><br>0. Oben bei „Posten in“ <b>Instagram (@ae.work.space)</b> ausgewählt lassen – Facebook nach Wunsch dazu<br>1. Das markierte Video aus dem Explorer auf „Video hinzufügen“ ziehen<br>2. Ins Textfeld klicken, <b>Strg+V</b> – <b>keine Musik aus der Meta-Bibliothek hinzufügen</b>, der Ton ist schon im Video (sonst fehlt er auf Instagram)<br>3. „Weiter“ bis „Teilen“ → bei den Planungsoptionen <b>„Planen“</b> → <b>${fmtSlot(it.vorschlag)}</b> → „Planen“<br>4. Hier auf „✓ Ist geplant“<br><span class="hint">Nur über „Reel erstellen“ planbar – nicht über den Planer. Dieser Knopf öffnet automatisch „Reel erstellen“.</span>`;
    };
    q(".done").onclick = async () => { await api(`/api/instagram/warteschlange/${it.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: it.status === "geplant" ? "wartet" : "geplant" }) }); await instaLoad(); instaQueue(); };
    q(".now").onclick = async () => {
      if (!IG.cfg.testmodus && !confirm(`„${it.reel}“ jetzt auf Instagram veröffentlichen?`)) return;
      st.textContent = "wird gepostet …"; q(".now").disabled = true;
      try { const r = await api(`/api/instagram/jetzt/${it.id}`, { method: "POST" }); note(r.test ? `Testmodus: Verbindung zu @${r.konto} ok – nichts veröffentlicht.` : "Auf Instagram gepostet ✓", "ok"); }
      catch (e) { note(e.message, "err"); }
      await instaLoad(); instaQueue(); };
    q(".retry").onclick = async () => { await api(`/api/instagram/warteschlange/${it.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "wartet" }) }); await instaLoad(); instaQueue(); };
    q(".del").onclick = async () => { await api(`/api/instagram/warteschlange/${it.id}`, { method: "DELETE" }); await instaLoad(); instaQueue(); };
    ul.appendChild(li);
  }
}
// bereits exportierte Videos nachträglich einplanen
async function instaVideos() {
  const vids = await api("/api/instagram/videos"), sel = $("#igVidSel");
  sel.innerHTML = vids.length ? vids.map((v) => `<option value="${encodeURIComponent(v.video)}"></option>`).join("") : `<option value="">Alle exportierten Videos sind eingeplant</option>`;
  [...sel.options].forEach((o, i) => { if (vids[i]) { o.textContent = `${vids[i].video} (${vids[i].mb} MB)`; o.dataset.reel = vids[i].reel; } });
  $("#igVidAdd").disabled = !vids.length;
}
$("#igVidAdd").onclick = async () => {
  const o = $("#igVidSel").selectedOptions[0]; if (!o?.value) return;
  const reel = o.dataset.reel, p = A.list.find((x) => x.name === reel);
  let credits = [];
  try { if (p) { const pr = await api(`/api/projekte/${encodeURIComponent(p.id)}`); credits = (pr.modelle || []).filter((m) => m.quelle).map((m) => m.quelle); } } catch {}
  try { await instaEnqueue(decodeURIComponent(o.value), reel, credits); note("📲 Paket angelegt ✓", "ok"); } catch (e) { note(e.message, "err"); }
  await instaLoad(); instaQueue(); instaVideos();
};
async function instaOpen() { await instaLoad(); instaFill(); instaQueue(); instaVideos(); $("#instaDlg").showModal(); }
async function instaSave(extra = {}) {
  const body = { modus: instaMode(), ig_user_id: $("#igId").value.trim(), token: $("#igToken").value.trim(), api_version: $("#igVer").value.trim() || "v26.0",
    aktiv: $("#igAktiv").checked, testmodus: $("#igTest").checked, nach_export: $("#igNachExport").checked,
    uhrzeit: $("#igZeit").value || "18:07", pro_tag: +$("#igProTag").value || 1, vorlage: $("#igVorlage").value, hashtags: $("#igTags").value, ...extra };
  IG.cfg = await api("/api/instagram", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  instaFill(); note("Instagram-Einstellungen gespeichert ✓", "ok");
}
document.querySelectorAll(".igmode button").forEach((b) => b.onclick = async () => { await instaSave({ modus: b.dataset.m }); instaQueue(); });
$("#igSuite").onclick = () => window.open(SUITE_URL, "_blank", "noopener");
$("#btnInsta").onclick = instaOpen;
$("#igHandy").onclick = async () => {
  const box = $("#igHandyBox");
  if (!box.hidden) { box.hidden = true; return; }
  try { const r = await api("/api/handy", { method: "POST" });
    $("#igQr").innerHTML = r.qr || ""; $("#igHandyUrl").textContent = r.url; box.hidden = false; }
  catch (e) { note(e.message, "err"); }
};
$("#instaClose").onclick = () => $("#instaDlg").close();
$("#igSave").onclick = () => instaSave().catch((e) => note(e.message, "err"));
$("#igTestBtn").onclick = async () => {
  try { await instaSave(); $("#instaStatus").textContent = "Teste Verbindung …";
    const r = await api("/api/instagram/test", { method: "POST" });
    $("#instaStatus").textContent = `Verbindung ok ✓ – @${r.konto}${r.beitraege != null ? `, ${r.beitraege} Beiträge` : ""}${r.limit?.max ? `, heute ${r.limit.genutzt ?? 0} von ${r.limit.max} API-Posts genutzt` : ""}.`; }
  catch (e) { $("#instaStatus").textContent = "❌ " + e.message; }
};

// ---------- Standard ----------
async function loadStandard() {
  try { const st = await api("/api/standard");
    DEFAULT_LOOK = { ...FACTORY_LOOK, ...(st.look || {}) }; DEFAULT_MOVE = { ...FACTORY_MOVE, ...(st.move || {}) }; } catch {}
}
async function saveStandard() {
  await api("/api/standard", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ look: A.P.look, move: A.P.move }) });
  DEFAULT_LOOK = { ...A.P.look }; DEFAULT_MOVE = { ...A.P.move };
  note("Als Standard gespeichert ✓ Neue Reels starten ab jetzt mit diesen Einstellungen.", "ok");
}
function applyStandard() {
  if (!confirm("Alle Regler dieses Reels auf deinen Standard zurücksetzen?")) return;
  A.P.look = { ...DEFAULT_LOOK }; A.P.move = { ...DEFAULT_MOVE }; syncAll(); saveSoon(); rebuild();
  note("Standard übernommen ✓", "ok");
}
document.querySelectorAll(".btnStdSave").forEach((b) => b.onclick = saveStandard);
document.querySelectorAll(".btnStdLoad").forEach((b) => b.onclick = applyStandard);

fetch("/api/version").then((r) => r.json()).then((v) => { $("#ver").textContent = "Version " + v.version; }).catch(() => {});
buildUI(); sizeView(); loadStandard().then(loadList); requestAnimationFrame(frame);
