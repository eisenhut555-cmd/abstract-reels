// Abstract Reels – Handy-Version: ersetzt den PC-Server vollständig.
// Alles läuft im Browser des Handys: Reels und Modelle in der App-Datenbank (IndexedDB), Videos werden mit
// WebCodecs als MP4 gebaut. Ist Google Drive verbunden, wandern fertige Videos dorthin und belegen am Handy keinen Platz.
// main.js spricht weiter mit „/api/…“ – diese Aufrufe werden hier abgefangen und lokal beantwortet.
(() => {
"use strict";
const APP_VERSION = "2026-12-09a · Handy-App";

// ---------- Datenbank ----------
const IDB = (() => {
  let dbp = null;
  const open = () => dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open("abstract-reels", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("files"); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (store, mode, fn) => { const db = await open(); return new Promise((res, rej) => {
    const t = db.transaction(store, mode), s = t.objectStore(store); const out = fn(s);
    t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out); t.onerror = () => rej(t.error); }); };
  return {
    get: (st, k) => tx(st, "readonly", (s) => s.get(k)),
    put: (st, k, v) => tx(st, "readwrite", (s) => { s.put(v, k); }),
    del: (st, k) => tx(st, "readwrite", (s) => { s.delete(k); }),
    keys: (st) => tx(st, "readonly", (s) => s.getAllKeys()),
  };
})();
const kvGet = async (k, d) => (await IDB.get("kv", k)) ?? d;
const kvPut = (k, v) => IDB.put("kv", k, v);
// ---------- Protokoll: was passiert ist und woran es hängt (⚙ Einstellungen → Protokoll) ----------
const LOG = [];
let logT = null;
function log(t, k = "") {
  LOG.push({ z: new Date().toLocaleTimeString("de-DE"), t: String(t).slice(0, 400), k }); if (LOG.length > 80) LOG.shift();
  clearTimeout(logT); logT = setTimeout(() => kvPut("log", LOG.slice(-80)).catch(() => {}), 400);
}
kvGet("log", []).then((old) => { LOG.unshift(...old.slice(-40), { z: "", t: "— App gestartet (" + APP_VERSION + ") —", k: "" }); }).catch(() => {});
addEventListener("error", (e) => log(`Fehler: ${e.message} (${(e.filename || "").split("/").pop()}:${e.lineno})`, "err"));
addEventListener("unhandledrejection", (e) => log("Fehler: " + (e.reason?.message || e.reason), "err"));
window.AppLog = { log, all: () => LOG.slice(), clear: () => { LOG.length = 0; return kvPut("log", []); } };
// Speicher als „bleibend“ markieren, damit Android ihn nicht einfach leert
navigator.storage?.persist?.().catch(() => {});

const jres = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const jerr = (detail, status = 400) => jres({ detail }, status);
const uid = () => Math.random().toString(36).slice(2, 10);
const nowStr = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`; };
const safe = (s) => String(s || "").replace(/[<>:"/\\|?*]/g, "").trim() || "Reel";

// ---------- Reels ----------
async function projIndex() { return kvGet("projekte", {}); }      // id -> mtime
async function projGet(id) { return kvGet("p:" + id, null); }
async function projPut(id, p) { const ix = await projIndex(); ix[id] = Date.now() / 1000; await kvPut("projekte", ix); await kvPut("p:" + id, p); }

// Export-Stand (wie am PC): nur echte Änderungen zählen, geplante/gepostete Reels nie neu
const snap = (p) => JSON.parse(JSON.stringify(Object.fromEntries(["look", "move", "modelle", "loops"].filter((k) => p[k] != null).map((k) => [k, p[k]]))));
function differs(a, b) {
  if (a && b && typeof a === "object" && typeof b === "object") {
    if (Array.isArray(a)) return !Array.isArray(b) || a.length !== b.length || a.some((x, i) => differs(x, b[i]));
    return Object.keys(a).some((k) => differs(a[k], b[k]));
  }
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) > 1e-9;
  return a !== b;
}
async function listProjects() {
  const ix = await projIndex(), ex = await kvGet("exporte", {}), vids = await kvGet("videos", {});
  const posted = new Set((await kvGet("igq", [])).filter((i) => ["geplant", "gepostet"].includes(i.status)).map((i) => i.video));
  const out = [];
  for (const [id, mt] of Object.entries(ix).sort((a, b) => b[1] - a[1])) {
    const p = await projGet(id); if (!p) continue;
    const e = ex[id], ok = e && vids[e.datei];
    const stand = !ok ? "fehlt" : posted.has(e.datei) ? "gepostet" : (mt <= e.zeit + 2 || !differs(e.snap, snap(p))) ? "aktuell" : "veraltet";
    out.push({ id, name: p.name || id, export: stand, modelle: (p.modelle || []).length, geaendert: mt });
  }
  return out;
}

// ---------- 3D-Dateien ----------
const MODEL_OK = /\.(glb|gltf|obj|stl|zip)$/i;
async function storeModel(pid, name, blob) { const key = `${safe(pid)}/${name}`; await IDB.put("files", "m:" + key, blob); return key; }

// ZIP lesen (ohne Bibliothek): Inhaltsverzeichnis + „deflate“ über DecompressionStream
async function unzip(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer()), dv = new DataView(buf.buffer);
  let eocd = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("ZIP-Datei ist beschädigt.");
  let p = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true), files = {};
  for (let k = 0; k < n; k++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nlen)); p += 46 + nlen + elen + clen;
    if (name.endsWith("/")) continue;
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true), data = buf.subarray(start, start + csize);
    files[name] = method === 0 ? data : new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  }
  return files;
}
// glTF (JSON + .bin + Bilder) in eine einzige GLB-Datei packen – die liest die App direkt
function gltfToGlb(gltfText, getFile) {
  const g = JSON.parse(gltfText), parts = [], push = (u8) => { const off = parts.reduce((a, b) => a + b.length, 0); parts.push(u8); const pad = (4 - u8.length % 4) % 4; if (pad) parts.push(new Uint8Array(pad)); return off; };
  const dataUri = (u) => Uint8Array.from(atob(u.split(",")[1]), (c) => c.charCodeAt(0));
  const bufOff = (g.buffers || []).map((b) => { const d = b.uri?.startsWith("data:") ? dataUri(b.uri) : getFile(decodeURIComponent(b.uri || "")); if (!d) throw new Error(`Datei „${b.uri}“ fehlt im glTF.`); return push(d); });
  for (const bv of g.bufferViews || []) { bv.byteOffset = (bv.byteOffset || 0) + bufOff[bv.buffer || 0]; bv.buffer = 0; }
  for (const im of g.images || []) {
    if (!im.uri) continue;
    const d = im.uri.startsWith("data:") ? dataUri(im.uri) : getFile(decodeURIComponent(im.uri)); if (!d) { delete im.uri; continue; }
    const off = push(d); g.bufferViews = g.bufferViews || []; g.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: d.length });
    im.bufferView = g.bufferViews.length - 1; im.mimeType = im.mimeType || (/\.png$/i.test(im.uri) ? "image/png" : "image/jpeg"); delete im.uri;
  }
  const bin = new Uint8Array(parts.reduce((a, b) => a + b.length, 0)); let o = 0; for (const x of parts) { bin.set(x, o); o += x.length; }
  g.buffers = [{ byteLength: bin.length }];
  let js = new TextEncoder().encode(JSON.stringify(g)); const jpad = (4 - js.length % 4) % 4; if (jpad) { const t = new Uint8Array(js.length + jpad).fill(0x20); t.set(js); js = t; }
  const out = new Uint8Array(12 + 8 + js.length + 8 + bin.length), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(js, 20);
  dv.setUint32(20 + js.length, bin.length, true); dv.setUint32(24 + js.length, 0x004e4942, true); out.set(bin, 28 + js.length);
  return new Blob([out], { type: "model/gltf-binary" });
}
async function importFiles(pid, files) {
  // files: [{name, blob}] – einzelne GLB/OBJ/STL direkt, glTF + .bin + Bilder oder ZIP werden zu einer GLB
  let map = {};
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) Object.assign(map, await unzip(f.blob));
    else map[f.name] = new Uint8Array(await f.blob.arrayBuffer());
  }
  const names = Object.keys(map), base = (n) => n.split("/").pop();
  const pick = (re) => names.filter((n) => re.test(n) && !/__MACOSX/.test(n)).sort((a, b) => map[b].length - map[a].length)[0];
  const tag = uid();
  let main = pick(/\.glb$/i);
  if (main) return { datei: await storeModel(pid, `modell_${tag}.glb`, new Blob([map[main]])), original: base(main).replace(/\.\w+$/, "") };
  main = pick(/\.gltf$/i);
  if (main) {
    const dir = main.includes("/") ? main.slice(0, main.lastIndexOf("/") + 1) : "";
    const get = (u) => map[dir + u] || map[u] || map[names.find((n) => base(n) === base(u))];
    return { datei: await storeModel(pid, `modell_${tag}.glb`, gltfToGlb(new TextDecoder().decode(map[main]), get)), original: base(main).replace(/\.\w+$/, ""), farben: true };
  }
  for (const ext of ["obj", "stl"]) { main = pick(new RegExp(`\\.${ext}$`, "i"));
    if (main) return { datei: await storeModel(pid, `modell_${tag}.${ext}`, new Blob([map[main]])), original: base(main).replace(/\.\w+$/, "") }; }
  throw new Error("Am Handy gehen GLB, glTF (auch als ZIP), OBJ und STL. FBX/BLEND bitte vorher als GLB exportieren – oder einfach 🎲 Zufallsmodell nutzen.");
}

// Wie viele echte Farb-Texturen (Grundfarbe) enthält eine GLB, und kann das Handy sie lesen?
async function glbTexInfo(blob) {
  try {
    const b = new DataView(await blob.slice(0, 20).arrayBuffer()); if (b.getUint32(0, true) !== 0x46546c67) return { n: 0, ok: 0 };
    const jl = b.getUint32(12, true), g = JSON.parse(new TextDecoder().decode(await blob.slice(20, 20 + jl).arrayBuffer()));
    const used = new Set((g.materials || []).map((m) => m.pbrMetallicRoughness?.baseColorTexture?.index ?? m.extensions?.KHR_materials_pbrSpecularGlossiness?.diffuseTexture?.index).filter((i) => i != null));
    let ok = 0; for (const ti of used) { const t = g.textures?.[ti], im = g.images?.[t?.source];
      if (im && (im.bufferView != null || im.uri?.startsWith("data:")) && !/ktx2|basis/i.test(im.mimeType || "")) ok++; }
    return { n: used.size, ok };
  } catch { return { n: 0, ok: 0 }; }
}

// ---------- Sketchfab (direkt vom Handy) ----------
const SF = "https://api.sketchfab.com/v3", MAX_FACES = 150000;
const OBJ_KAT = ["animals-pets", "characters-creatures", "electronics-gadgets", "fashion-style", "food-drink", "furniture-home", "music", "nature-plants", "people", "sports-fitness", "art-abstract", "science-technology"];
const ZU_GROSS = /\b(scene|environment|diorama|room|interior|house|building|apartment|city|town|village|street|landscape|terrain|island|forest|level|map|world|castle|temple|church|cathedral|tower|bridge|stadium|ship|boat|yacht|submarine|truck|bus|train|locomotive|tram|airplane|aircraft|plane|jet|helicopter|spaceship|starship|tank|mech|crane|excavator|warehouse|factory|office|kitchen|bedroom|bathroom|architecture|park|garden|playground|ruins?|pyramid|dinosaur|whale|giant|colossus|raum|zimmer|haus|gebäude|stadt|dorf|straße|landschaft|insel|wald|burg|schloss|kirche|turm|brücke|schiff|zug|flugzeug|panzer)s?\b/i;
const CC = { "CC Attribution": "by", "CC Attribution-ShareAlike": "by-sa", "CC Attribution-NoDerivs": "by-nd", "CC Attribution-NonCommercial": "by-nc", "CC Attribution-NonCommercial-ShareAlike": "by-nc-sa", "CC Attribution-NonCommercial-NoDerivs": "by-nc-nd" };
async function sfAuth(url, token) {
  let last;
  for (const scheme of ["Token", "Bearer"]) { const r = await fetch(url, { headers: { Authorization: `${scheme} ${token}` } }); if (r.ok) return r.json(); last = r; if (![401, 403].includes(r.status)) break; }
  throw Object.assign(new Error("Sketchfab: " + (last?.status || "?")), { status: last?.status });
}
async function sketchfabRandomLocal(pid, q) {
  const token = await kvGet("sf_token", "");
  if (!token) return jres({ detail: { code: "token_fehlt", text: "Für Sketchfab wird dein persönlicher API-Token gebraucht." } }, 409);
  const params = new URLSearchParams({ type: "models", downloadable: "true", count: "24", max_face_count: String(MAX_FACES),
    sort_by: ["-likeCount", "-viewCount", "-publishedAt", "-processedAt"][Math.floor(Math.random() * 4)] });
  if (q) params.set("q", q); else params.set("categories", OBJ_KAT[Math.floor(Math.random() * OBJ_KAT.length)]);
  let url = `${SF}/search?${params}`, res = [];
  log(`Sketchfab: suche ${q ? "„" + q + "“" : params.get("categories")} …`);
  try { for (let k = 0, pages = Math.floor(Math.random() * (q ? 3 : 7)); k <= pages; k++) { const d = await (await fetch(url)).json(); res = d.results?.length ? d.results : res; if (!d.next) break; url = d.next; } }
  catch (e) { log("Sketchfab-Suche fehlgeschlagen: " + e.message, "err"); return jerr("Sketchfab ist nicht erreichbar – Internetverbindung prüfen.", 422); }
  const txt = (m) => [m.name, ...(m.tags || []).map((t) => t.name), ...(m.categories || []).map((c) => c.name)].join(" ").replace(/[-_]/g, " ");
  const found = res.filter((m) => (m.faceCount || 0) <= MAX_FACES && m.isDownloadable !== false);
  const cands = found.filter((m) => !ZU_GROSS.test(txt(m))); const list = (cands.length ? cands : q ? found : []).sort(() => Math.random() - .5);
  if (!list.length) return jerr(q ? `Kein frei herunterladbares Modell zu „${q}“ gefunden.` : "Sketchfab hat gerade keine Modelle geliefert – bitte nochmal würfeln.", 422);
  log(`Sketchfab: ${res.length} Treffer, ${list.length} passend`);
  let why = "";
  const fail = (m, t) => { why = t; log(`✗ „${m.name}“: ${t}`, "err"); };
  for (const m of list.slice(0, 12)) {
    let dl; try { dl = await sfAuth(`${SF}/models/${m.uid}/download`, token); }
    catch (e) { fail(m, "Download-Link: " + (e.status || e.message));
      if (e.status === 401) return jerr("Der Sketchfab-Token ist ungültig oder abgelaufen.", 422); if (e.status === 429) return jerr("Sketchfab-Limit erreicht – bitte in ein paar Minuten nochmal.", 422); continue; }
    const a = dl.glb?.url ? { url: dl.glb.url, n: "m.glb" } : dl.gltf?.url ? { url: dl.gltf.url, n: "m.zip" } : null;
    if (!a) { fail(m, "kein GLB/glTF angeboten (" + Object.keys(dl).join(", ") + ")"); continue; }
    let blob; try { const r0 = await fetch(a.url); if (!r0.ok) throw new Error("HTTP " + r0.status); blob = await r0.blob(); log(`↓ „${m.name}“ ${(blob.size / 1e6).toFixed(1)} MB (${a.n.slice(2)})`); }
    catch (e) { fail(m, "Datei-Download: " + e.message); continue; }
    let r; try { r = await importFiles(pid, [{ name: a.n, blob }]); } catch (e) { fail(m, "Import: " + e.message); continue; }
    // nur Modelle mit echten, lesbaren Texturen nehmen – sonst das nächste
    const ti = await glbTexInfo(await IDB.get("files", "m:" + r.datei));
    if (!ti.ok) { fail(m, ti.n ? `Texturen nicht lesbar (${ti.n})` : "keine Texturen"); await IDB.del("files", "m:" + r.datei).catch(() => {}); continue; }
    log(`✓ „${m.name}“ geladen – ${ti.ok} Textur${ti.ok > 1 ? "en" : ""}`, "ok");
    const lic = m.license || {}, lab = (typeof lic === "object" ? lic.label || lic.fullName || lic.slug : lic) || "siehe Sketchfab";
    const lurl = (typeof lic === "object" && lic.url) || (CC[lab] ? `https://creativecommons.org/licenses/${CC[lab]}/4.0/` : /CC0/.test(lab) ? "https://creativecommons.org/publicdomain/zero/1.0/" : "");
    const quelle = { titel: m.name || "Sketchfab-Modell", autor: m.user?.displayName || m.user?.username || "", autorUrl: m.user?.profileUrl || "",
      lizenz: lab, lizenzUrl: lurl, url: `https://sketchfab.com/3d-models/${m.uid}`, uid: m.uid, dreiecke: m.faceCount };
    const [ordner, datei] = r.datei.split("/");
    return jres({ ordner, datei, original: quelle.titel, quelle, farben: true });
  }
  return jerr("Keines der gefundenen Modelle ließ sich laden – " + (why || "bitte nochmal würfeln") + ". Details: ⚙ → Protokoll", 422);
}

// Modell eines übernommenen PC-Reels fehlt am Handy -> einmalig von Sketchfab nachladen (gleiche Datei-ID)
const NACHLADEN = {};
async function nachladen(key) {
  const map = await kvGet("nachladen", {}), uidM = map[key]; if (!uidM) return null;
  if (NACHLADEN[key]) return NACHLADEN[key];
  return (NACHLADEN[key] = (async () => {
    const token = await kvGet("sf_token", ""); if (!token) { log("Modell fehlt – zum Nachladen Sketchfab-Token unter ⚙ eintragen", "err"); return null; }
    log(`Lade Modell für „${key.split("/")[0]}“ von Sketchfab nach …`);
    try {
      const dl = await sfAuth(`${SF}/models/${uidM}/download`, token);
      const a = dl.glb?.url ? { url: dl.glb.url, n: "m.glb" } : dl.gltf?.url ? { url: dl.gltf.url, n: "m.zip" } : null; if (!a) throw new Error("kein GLB/glTF");
      const r0 = await fetch(a.url); if (!r0.ok) throw new Error("HTTP " + r0.status);
      const r = await importFiles("_tmp", [{ name: a.n, blob: await r0.blob() }]);
      const b = await IDB.get("files", "m:" + r.datei); await IDB.del("files", "m:" + r.datei);
      await IDB.put("files", "m:" + key, b); delete map[key]; await kvPut("nachladen", map);
      log(`✓ Modell nachgeladen (${(b.size / 1e6).toFixed(1)} MB)`, "ok"); return b;
    } catch (e) { log("Nachladen fehlgeschlagen: " + e.message, "err"); return null; }
    finally { delete NACHLADEN[key]; }
  })());
}

// Reels vom PC übernehmen: ZIP mit reels/*.json und bilder/<ordner>/<datei> (eigene Modelle).
// Sketchfab-Modelle sind nicht dabei – die lädt das Handy beim ersten Öffnen des Reels selbst nach.
async function importPC(blob) {
  const files = await unzip(blob), ix = await projIndex(), map = await kvGet("nachladen", {}), dec = new TextDecoder();
  let n = 0, mod = 0, nach = 0;
  for (const [name, data] of Object.entries(files)) if (name.startsWith("bilder/")) { await IDB.put("files", "m:" + name.slice(7), new Blob([data])); mod++; }
  for (const [name, data] of Object.entries(files)) {
    if (!/^reels\/.+\.json$/.test(name)) continue;
    const p = JSON.parse(dec.decode(data)); let id = safe(name.slice(6, -5));
    if (ix[id]) { const old = await projGet(id); if (JSON.stringify(old?.modelle) !== JSON.stringify(p.modelle)) { let i = 2; const b = id + " (PC)"; id = b; while (ix[id]) id = `${b} ${i++}`; } }
    for (const o of p.modelle || []) if (o.typ === "datei" && o.datei && !files["bilder/" + o.datei] && o.quelle?.uid && !(await IDB.get("files", "m:" + o.datei))) { map[o.datei] = o.quelle.uid; nach++; }
    await projPut(id, p); ix[id] = Date.now() / 1000; n++;
  }
  await kvPut("nachladen", map);
  log(`PC-Übernahme: ${n} Reels, ${mod} eigene Modelle, ${nach} werden bei Bedarf von Sketchfab nachgeladen`, "ok");
  return { reels: n, modelle: mod, nachladen: nach };
}

// ---------- Video bauen (WebCodecs + MP4) ----------
const JOBS = {};
async function buildVideo(job, loops) {
  // Ohne Ton: den Sound wählst du direkt in Instagram (Trend-Sounds)
  const fps = 30, W = 1080, H = 1920, frames = job.frames;
  const vcfg = { codec: "avc1.640028", width: W, height: H, bitrate: 10_000_000, framerate: fps };
  if (!(await VideoEncoder.isConfigSupported(vcfg)).supported) { vcfg.codec = "avc1.42E028"; if (!(await VideoEncoder.isConfigSupported(vcfg)).supported) throw new Error("Dieses Handy kann kein H.264-Video erzeugen."); }
  const target = new Mp4Muxer.ArrayBufferTarget();
  const mux = new Mp4Muxer.Muxer({ target, fastStart: "in-memory", video: { codec: "avc", width: W, height: H, frameRate: fps },
  });
  const venc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: (e) => { job.err = e; } });
  venc.configure(vcfg);
  let i = 0;
  for (let l = 0; l < loops; l++) for (const fb of frames) {
    const bmp = await createImageBitmap(fb), vf = new VideoFrame(bmp, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
    venc.encode(vf, { keyFrame: i % 60 === 0 }); vf.close(); bmp.close(); i++;
    while (venc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 5));
  }
  await venc.flush();
  if (job.err) throw job.err;
  mux.finalize();
  return { blob: new Blob([target.buffer], { type: "video/mp4" }) };
}

// ---------- Videos: lokal oder in Google Drive ----------
async function videoBlob(name) {
  const local = await IDB.get("files", "v:" + name); if (local) return local;
  const v = (await kvGet("videos", {}))[name]; if (v?.drive) return Drive.download(v.drive);
  return null;
}
async function saveVideo(name, blob, meta) {
  const vids = await kvGet("videos", {}); vids[name] = { ...meta, groesse: blob.size, zeit: Date.now() };
  await IDB.put("files", "v:" + name, blob); await kvPut("videos", vids);
  Drive.offload(name).catch(() => {});      // im Hintergrund nach Google Drive, danach am Handy löschen
}

// ---------- Google Drive (optional) ----------
const Drive = {
  token: null, exp: 0,
  async cfg() { return kvGet("drive", { clientId: "", verbunden: false }); },
  async connected() { const c = await this.cfg(); return !!(c.clientId && c.verbunden); },
  async loadGis() { if (window.google?.accounts?.oauth2) return; await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.onload = res; s.onerror = () => rej(new Error("Google-Anmeldung lädt nicht – Internet prüfen.")); document.head.appendChild(s); }); },
  async getToken(interactive = false) {
    if (this.token && Date.now() < this.exp - 60000) return this.token;
    const c = await this.cfg(); if (!c.clientId) throw new Error("Google Drive ist nicht eingerichtet.");
    await this.loadGis();
    return new Promise((res, rej) => {
      const tc = google.accounts.oauth2.initTokenClient({ client_id: c.clientId, scope: "https://www.googleapis.com/auth/drive.file",
        callback: (r) => { if (r.error) return rej(new Error("Google: " + r.error)); this.token = r.access_token; this.exp = Date.now() + r.expires_in * 1000; res(this.token); } });
      tc.requestAccessToken({ prompt: interactive ? "consent" : "" });
    });
  },
  async folder() {
    const c = await this.cfg(); if (c.ordner) return c.ordner;
    const t = await this.getToken();
    const r = await (await fetch("https://www.googleapis.com/drive/v3/files", { method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Abstract Reels", mimeType: "application/vnd.google-apps.folder" }) })).json();
    await kvPut("drive", { ...c, ordner: r.id }); return r.id;
  },
  async upload(name, blob) {
    const t = await this.getToken(), parent = await this.folder();
    const init = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable", { method: "POST",
      headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json", "X-Upload-Content-Type": blob.type || "video/mp4" }, body: JSON.stringify({ name, parents: [parent] }) });
    if (!init.ok) throw new Error("Google Drive: Upload abgelehnt (" + init.status + ")");
    const r = await fetch(init.headers.get("Location"), { method: "PUT", body: blob }); if (!r.ok) throw new Error("Google Drive: Upload fehlgeschlagen");
    return (await r.json()).id;
  },
  async download(id) { const t = await this.getToken(); const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { headers: { Authorization: `Bearer ${t}` } });
    if (!r.ok) throw new Error("Video aus Google Drive nicht ladbar."); return r.blob(); },
  async offload(name) {
    if (!(await this.connected())) return;
    const vids = await kvGet("videos", {}), v = vids[name], blob = await IDB.get("files", "v:" + name); if (!v || v.drive || !blob) return;
    const id = await this.upload(name, blob); vids[name] = { ...v, drive: id }; await kvPut("videos", vids); await IDB.del("files", "v:" + name);
  },
  async offloadAll() { for (const n of Object.keys(await kvGet("videos", {}))) await this.offload(n).catch(() => {}); },
};
window.Drive = Drive; window.IDB = IDB;

// ---------- Instagram-Warteschlange ----------
const WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const IG_DEFAULT = { modus: "paket", aktiv: false, testmodus: true, ig_user_id: "", token: false, api_version: "v26.0", uhrzeit: "18:07", pro_tag: 1, nach_export: true,
  vorlage: "{titel}\n\n3D-Modell: „{modell}“ von {autor} ({lizenz}) via Sketchfab\n{link}\n\n{hashtags}", hashtags: "#abstractart #3dart #loop #digitalart #reels" };
async function igCfg() { return { ...IG_DEFAULT, ...(await kvGet("igcfg", {})) }; }
function caption(reel, credits, cfg) {
  const c = credits?.[0] || {};
  let t = cfg.vorlage.replace(/\{(\w+)\}/g, (_, k) => ({ titel: reel, modell: c.titel || "", autor: c.autor || "", lizenz: c.lizenz || "", link: c.url || "", hashtags: cfg.hashtags || "" })[k] ?? "");
  if (!credits?.length) t = t.split("\n").filter((l) => !l.includes("Sketchfab")).join("\n");
  return t.replace(/\n{3,}/g, "\n\n").trim().slice(0, 2200);
}
function nextSlot(q, cfg) {
  const [hh, mm] = String(cfg.uhrzeit || "18:07").split(":").map(Number), taken = {};
  for (const i of q) if (i.status !== "fehler" && i.vorschlag) taken[i.vorschlag.slice(0, 10)] = (taken[i.vorschlag.slice(0, 10)] || 0) + 1;
  const d = new Date(); if (d.getHours() * 60 + d.getMinutes() >= hh * 60 + mm) d.setDate(d.getDate() + 1);
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  while ((taken[iso(d)] || 0) >= (cfg.pro_tag || 1)) d.setDate(d.getDate() + 1);
  return `${iso(d)}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

// ---------- Router: beantwortet die /api-Aufrufe von main.js ----------
async function route(method, path, body, form) {
  let m;
  if (path === "/api/version") return jres({ version: APP_VERSION });
  if (path === "/api/import" && method === "POST") {
    const f = [...form.values()].find((x) => x instanceof Blob); if (!f) return jerr("Keine Datei");
    try { return jres(await importPC(f)); } catch (e) { return jerr("Import fehlgeschlagen: " + e.message, 422); }
  }
  if (path === "/api/standard") { if (method === "PUT") { await kvPut("standard", body); return jres({ ok: true }); } return jres(await kvGet("standard", {})); }
  if (path === "/api/projekte" && method === "GET") return jres(await listProjects());
  if (path === "/api/projekte" && method === "POST") {
    const name = String(body?.name || "").trim() || "Neues Reel", ix = await projIndex(); let id = safe(name), i = 2;
    while (ix[id]) id = `${safe(name)} ${i++}`;
    const p = { name, strokes: [], akzente: [] }; await projPut(id, p); return jres({ id, ...p });
  }
  if ((m = path.match(/^\/api\/projekte\/([^/]+)$/))) {
    const id = decodeURIComponent(m[1]);
    if (method === "GET") { const p = await projGet(id); return p ? jres({ id, ...p }) : jerr("Reel nicht gefunden", 404); }
    if (method === "PUT") { const { id: _, ...p } = body; await projPut(id, p); return jres({ ok: true }); }
    if (method === "DELETE") {
      const ix = await projIndex(), p = await projGet(id); delete ix[id]; await kvPut("projekte", ix); await IDB.del("kv", "p:" + id);
      // Modelle mitlöschen, wenn kein anderes Reel sie benutzt (spart Platz am Handy)
      const used = new Set(); for (const k of Object.keys(ix)) for (const o of (await projGet(k))?.modelle || []) if (o.datei) used.add(o.datei);
      const map = await kvGet("nachladen", {});
      for (const o of p?.modelle || []) if (o.datei && !used.has(o.datei)) { await IDB.del("files", "m:" + o.datei).catch(() => {}); delete map[o.datei]; }
      await kvPut("nachladen", map); log(`Reel „${p?.name || id}“ gelöscht`);
      return jres({ ok: true });
    }
  }
  if ((m = path.match(/^\/api\/projekte\/([^/]+)\/datei3d$/))) {
    const files = []; for (const [, f] of form.entries()) if (f instanceof Blob) files.push({ name: f.name, blob: f });
    if (!files.some((f) => MODEL_OK.test(f.name))) return jerr("Am Handy gehen GLB, glTF (auch als ZIP), OBJ und STL. FBX/BLEND bitte vorher als GLB exportieren.");
    try { const r = await importFiles(decodeURIComponent(m[1]), files); const [ordner, datei] = r.datei.split("/"); return jres({ ordner, datei, original: r.original, farben: r.farben }); }
    catch (e) { return jerr(e.message, 422); }
  }
  if ((m = path.match(/^\/api\/projekte\/([^/]+)\/sketchfab$/))) return sketchfabRandomLocal(decodeURIComponent(m[1]), String(body?.q || "").trim());
  if (path === "/api/sketchfab") {
    if (method === "PUT") { const t = String(body?.token || "").trim(); if (!t) { await kvPut("sf_token", ""); return jres({ token: false }); }
      try { const me = await sfAuth(`${SF}/me`, t); await kvPut("sf_token", t); return jres({ token: true, konto: me.displayName || me.username }); }
      catch { return jerr("Der Token wurde von Sketchfab nicht akzeptiert."); } }
    return jres({ token: !!(await kvGet("sf_token", "")) });
  }
  if ((m = path.match(/^\/api\/projekte\/([^/]+)\/still$/))) {
    const f = form.get("file"), name = `${safe(decodeURIComponent(m[1]))} ${nowStr()}.png`; await shareOrDownload(new File([f], name, { type: "image/png" }));
    return jres({ ordner: "Downloads", datei: name });
  }
  // Export: Bilder sammeln, am Ende als MP4 bauen
  if (path === "/api/export/start") { const job = uid(); JOBS[job] = { frames: [], projekt: body.projekt, id: body.id }; return jres({ job }); }
  if ((m = path.match(/^\/api\/export\/([^/]+)\/bild\/(\d+)$/))) { const j = JOBS[m[1]]; if (!j) return jerr("Export nicht gefunden", 404); j.frames[+m[2]] = form.get("file"); return jres({ ok: true }); }
  if ((m = path.match(/^\/api\/export\/([^/]+)\/fertig$/))) {
    const j = JOBS[m[1]]; delete JOBS[m[1]]; if (!j) return jerr("Export nicht gefunden", 404);
    const loops = Math.max(1, Math.min(10, +body.loops || 1));
    let r; try { r = await buildVideo(j, loops); } catch (e) { return jerr("Video konnte nicht erstellt werden: " + e.message, 500); }
    const name = `${safe(j.projekt)} ${nowStr()}.mp4`;
    await saveVideo(name, r.blob, { reel: j.projekt, credits: body.credits || [] });
    if (j.id) { const p = await projGet(j.id); const ex = await kvGet("exporte", {}); ex[j.id] = { datei: name, snap: snap(p || {}), zeit: Date.now() / 1000 }; await kvPut("exporte", ex); }
    return jres({ datei: name, url: URL.createObjectURL(r.blob), ordner: (await Drive.connected()) ? "Google Drive → Abstract Reels" : "in der App", credits: !!(body.credits || []).length, reel: j.projekt });
  }
  if (path === "/api/exporte/aufraeumen") {
    const vids = await kvGet("videos", {}); let n = 0;
    for (const k of Object.keys(vids)) { await IDB.del("files", "v:" + k); n++; }
    await kvPut("videos", {}); await kvPut("exporte", {}); await kvPut("igq", []); return jres({ videos: n, ordner: "gelöscht" });
  }
  if (path === "/api/musik") {
    if (method === "POST") { const f = form.get("file"); const name = safe(f.name); await IDB.put("files", "a:" + name, f); const l = await kvGet("musik", []); if (!l.includes(name)) l.push(name); await kvPut("musik", l); return jres({ datei: name }); }
    return jres(await kvGet("musik", []));
  }
  // Instagram (Warteschlange; gepostet wird über „Teilen“ in die Instagram-App)
  if (path === "/api/instagram") {
    if (method === "PUT") { const c = { ...(await igCfg()), ...body }; delete c.token; await kvPut("igcfg", c); return jres({ ...c, token: false }); }
    return jres({ einstellungen: await igCfg(), warteschlange: await kvGet("igq", []) });
  }
  if (path === "/api/instagram/warteschlange" && method === "POST") {
    const q = await kvGet("igq", []), cfg = await igCfg(); const ex = q.find((i) => i.video === body.video && i.status !== "fehler"); if (ex) return jres(ex);
    const it = { id: uid(), video: body.video, reel: body.reel, credits: body.credits || [], caption: body.caption ?? caption(body.reel, body.credits, cfg), status: "wartet", vorschlag: nextSlot(q, cfg) };
    q.push(it); await kvPut("igq", q); return jres(it);
  }
  if ((m = path.match(/^\/api\/instagram\/warteschlange\/([^/]+)$/))) {
    let q = await kvGet("igq", []);
    if (method === "DELETE") q = q.filter((i) => i.id !== m[1]);
    else for (const i of q) if (i.id === m[1]) { if ("caption" in body) i.caption = String(body.caption).slice(0, 2200); if (["wartet", "geplant"].includes(body.status)) i.status = body.status; }
    await kvPut("igq", q); return jres({ ok: true });
  }
  if (path === "/api/instagram/videos") {
    const used = new Set((await kvGet("igq", [])).filter((i) => i.status !== "fehler").map((i) => i.video)), vids = await kvGet("videos", {});
    return jres(Object.entries(vids).filter(([n]) => !used.has(n)).sort((a, b) => b[1].zeit - a[1].zeit).map(([n, v]) => ({ video: n, reel: v.reel, mb: Math.round((v.groesse || 0) / 1e6) })));
  }
  if (path === "/api/pc/status") return jres({ online: false, bg: {}, fertig: false });
  return jerr("Am Handy nicht verfügbar.", 404);
}
async function shareOrDownload(file) {
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch {} }
  const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
}
window.shareOrDownload = shareOrDownload; window.videoBlob = videoBlob;

// fetch abfangen: /api, /bilder und /videos beantwortet das Handy selbst
const realFetch = window.fetch.bind(window);
window.fetch = async (input, opts = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url, location.href);
  const p = url.pathname;
  if (url.origin === location.origin && (p.startsWith("/api/") || p.startsWith("/bilder/") || p.startsWith("/videos/"))) {
    try {
      if (p.startsWith("/bilder/")) { const [, , ordner, name] = p.split("/"); const key = decodeURIComponent(ordner) + "/" + decodeURIComponent(name);
        const b = (await IDB.get("files", "m:" + key)) || (await nachladen(key)); return b ? new Response(b) : new Response("", { status: 404 }); }
      if (p.startsWith("/videos/")) { const b = await videoBlob(decodeURIComponent(p.slice(8))); return b ? new Response(b, { headers: { "Content-Type": "video/mp4" } }) : new Response("", { status: 404 }); }
      const method = (opts.method || "GET").toUpperCase(); let body = null, form = null;
      if (opts.body instanceof FormData) form = opts.body; else if (typeof opts.body === "string") { try { body = JSON.parse(opts.body); } catch { body = {}; } }
      return await route(method, p, body || {}, form);
    } catch (e) { return jerr(e.message || String(e), 500); }
  }
  return realFetch(input, opts);
};
})();
