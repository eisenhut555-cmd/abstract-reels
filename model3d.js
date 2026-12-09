// Echte 3D-Modelle: Drehkörper (aus Bild-Umriss oder Vorlage), Röhren (Stiele, Wurzeln), Blätter.
// Ausgabe im selben Vertex-Format wie die übrigen Formen (16 Werte), aber mit echter Position und Normale:
// x, y, z, nx, ny, nz, 0, tx, ty, cx, cy, akzent, r, g, b, 1
const TAU = Math.PI * 2;
// Materialien (Nummern gehen bis in den Shader)
const MAT = { gemalt: 0, metall: 1, matt: 2, leuchtend: 3, glas: 4 };
const MAT_NAMES = ["Gemalt", "Metall", "Ton / Matt", "Leuchtend", "Glas"];

class MeshBuilder {
  constructor() { this.v = []; this.i = []; this.ig = []; this.it = []; this.L = []; this.seed = 1; this.lineU = 8; this.lineV = 6; this.tex = []; this.curMat = 0; }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  // Konstruktionslinie als Folge von 3D-Punkten (Segmente: Start, Ende, Mittelpunkt, Stärke)
  strip(pts, center, alpha) {
    for (let k = 0; k < pts.length - 1; k++) { const a = pts[k], b = pts[k + 1];
      this.L.push(a[0], a[1], a[2], b[0], b[1], b[2], center[0], center[1], alpha); }
  }
  // Konstruktionslinien eines Drehkörpers – wie mit dem Stift vorgezeichnet: ganze Ellipsen (auch die Rückseite),
  // Meridiane und eine Mittelachse, die über das Objekt hinausschießen
  latheLines(profile, cx, cy) {
    const rows = profile.length, top = profile[0][0], bot = profile[rows - 1][0], Hh = top - bot;
    let rmax = 0; for (const [, r] of profile) rmax = Math.max(rmax, r);
    const ctr = [cx, cy], grow = 1.012;
    // Achse
    if (this.lineU + this.lineV > 0) this.strip([[cx, top + Hh * 0.16, 0], [cx, bot - Hh * 0.12, 0]], ctr, 0.55 + 0.2 * this.rnd());
    // Breitengrade: ganze Ellipsen, leicht spiralig überzeichnet
    const nV = this.lineV;
    for (let q = 0; q < nV; q++) {
      const t = (q + 0.5) / nV, a = Math.min(rows - 1, Math.round(t * (rows - 1)));
      const [y, r] = profile[a]; if (r < rmax * 0.12) continue;
      const a0 = this.rnd() * TAU, turn = TAU * (1.05 + 0.1 * this.rnd()), n = 72, pts = [];
      for (let k = 0; k <= n; k++) { const th = a0 + turn * k / n, rr = r * grow * (1 + 0.035 * k / n);
        pts.push([cx + rr * Math.sin(th), y, rr * Math.cos(th)]); }
      this.strip(pts, ctr, 0.7 + 0.3 * this.rnd());
    }
    // Meridiane: Umriss-Kurven rundherum, an Spitze und Boden ein Stück über das Objekt hinaus
    const nU = this.lineU;
    for (let q = 0; q < nU; q++) {
      const th = q / nU * TAU + 0.3, s = Math.sin(th), c = Math.cos(th), pts = [];
      for (let a = 0; a < rows; a += 2) { const [y, r] = profile[a]; pts.push([cx + r * grow * s, y, r * grow * c]); }
      // Überschuss nur dort, wo die Linie eher senkrecht ausläuft (nicht als Strahl über flache Böden)
      const ext = (p0, p1) => { const d = [p0[0] - p1[0], p0[1] - p1[1], p0[2] - p1[2]], l = Math.hypot(...d) || 1;
        if (Math.abs(d[1]) < l * 0.6) return null; const f = Hh * (0.04 + 0.05 * this.rnd()) / l;
        return [p0[0] + d[0] * f, p0[1] + d[1] * f, p0[2] + d[2] * f]; };
      const e0 = ext(pts[0], pts[1]), e1 = ext(pts[pts.length - 1], pts[pts.length - 2]);
      if (e0) pts.unshift(e0); if (e1) pts.push(e1);
      this.strip(pts, ctr, 0.55 + 0.35 * this.rnd());
    }
  }
  // uv = Flächenparameter (u rundherum, v entlang) für Konstruktionslinien, lw = Linien-Gewicht
  vert(p, n, uv, c, center, acc = 0, lw = 1) {
    const k = this.v.length / 16;
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    const own = !this.noColor && c;
    // Akzent (0/1) + 2 × Material (0 gemalt, 1 Metall, 2 Ton/Matt, 3 leuchtend, 4 Glas)
    this.v.push(p[0], p[1], p[2], n[0] / nl, n[1] / nl, n[2] / nl, lw, uv[0], uv[1], center[0], center[1], acc + 2 * this.curMat,
      own ? c[0] : 0, own ? c[1] : 0, own ? c[2] : 0, own ? 1 : 0);
    return k;
  }
  // Drehkörper: profile = [[y, r], ...] von oben nach unten, colorAt(yNorm 0..1, theta) -> [r,g,b]
  lathe(profile, { cx = 0, cy = 0, segs = 72, colorAt, acc = 0, tilt = 0, lines = 1, guide = true } = {}) {
    if (guide && lines > 0.5) this.latheLines(profile, cx, cy);
    const rows = profile.length, base = this.v.length / 16;
    for (let a = 0; a < rows; a++) {
      const [y, r] = profile[a];
      const pa = profile[Math.max(0, a - 1)], pb = profile[Math.min(rows - 1, a + 1)];
      const drdy = (pa[1] - pb[1]) / ((pa[0] - pb[0]) || 1e-6);
      for (let j = 0; j <= segs; j++) {
        const th = j / segs * TAU, s = Math.sin(th), c = Math.cos(th);
        let x = r * s, z = r * c, yy = y - cy;   // Profil ist absolut, Neigung um den Mittelpunkt
        // leichte Neigung der Achse (z. B. Kirschen hängen schräg)
        const xt = x * Math.cos(tilt) - yy * Math.sin(tilt), yt = x * Math.sin(tilt) + yy * Math.cos(tilt);
        let nx = s, ny = -drdy, nz = c;
        const nxt = nx * Math.cos(tilt) - ny * Math.sin(tilt), nyt = nx * Math.sin(tilt) + ny * Math.cos(tilt);
        const col = colorAt ? colorAt(a / (rows - 1), th) : [0.7, 0.2, 0.3];
        this.vert([cx + xt, cy + yt, z], [nxt, nyt, nz], [j / segs, a / (rows - 1)], col, [cx, cy], acc, lines);
      }
    }
    for (let a = 0; a < rows - 1; a++) for (let j = 0; j < segs; j++) {
      const p = base + a * (segs + 1) + j, q = p + segs + 1;
      this.i.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  // Röhre entlang eines Pfades (Stiel, Wurzel), Radius darf sich ändern
  tube(path, radius, { color = [0.3, 0.5, 0.2], segs = 12, acc = 0, center, lines = 0.6 } = {}) {
    const n = path.length, base = this.v.length / 16, cen = center || path[0];
    for (let a = 0; a < n; a++) {
      const p = path[a], q = path[Math.min(n - 1, a + 1)], o = path[Math.max(0, a - 1)];
      let t = [q[0] - o[0], q[1] - o[1], (q[2] || 0) - (o[2] || 0)]; const tl = Math.hypot(...t) || 1; t = t.map((v) => v / tl);
      // Querachsen
      let u = Math.abs(t[2]) < 0.9 ? [t[1], -t[0], 0] : [0, t[2], -t[1]]; const ul = Math.hypot(...u) || 1; u = u.map((v) => v / ul);
      const w = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
      const r = typeof radius === "function" ? radius(a / (n - 1)) : radius;
      for (let j = 0; j <= segs; j++) {
        const th = j / segs * TAU, c = Math.cos(th), s = Math.sin(th);
        const nrm = [u[0] * c + w[0] * s, u[1] * c + w[1] * s, u[2] * c + w[2] * s];
        this.vert([p[0] + nrm[0] * r, p[1] + nrm[1] * r, (p[2] || 0) + nrm[2] * r], nrm, [j / segs, a / (n - 1)],
          typeof color === "function" ? color(a / (n - 1)) : color, [cen[0], cen[1]], acc, lines);
      }
    }
    for (let a = 0; a < n - 1; a++) for (let j = 0; j < segs; j++) {
      const p = base + a * (segs + 1) + j, q = p + segs + 1;
      this.i.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  // Blatt: gewölbtes, spitz zulaufendes Band mit Dicke (beidseitig sichtbar)
  leaf(root, dir, len, width, { color = [0.3, 0.55, 0.2], bend = 0.3, center, acc = 0 } = {}) {
    const steps = 10, path = [];
    for (let a = 0; a <= steps; a++) {
      const t = a / steps;
      path.push([root[0] + dir[0] * len * t + dir[2] * bend * len * t * t, root[1] + dir[1] * len * t - bend * len * t * t * 0.6, (root[2] || 0) + dir[2] * len * t]);
    }
    this.tube(path, (t) => width * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.05)) * (1 - t * 0.6), { color, segs: 6, center, acc, lines: 0.35 });
  }
  build() {
    let hmax = 1e-3; for (let k = 2; k < this.v.length; k += 16) hmax = Math.max(hmax, Math.abs(this.v[k]));
    // erst alle undurchsichtigen Dreiecke, dann Glas (eigener Durchgang mit Brechung)
    // Reihenfolge: undurchsichtig | transparent (eigene gemalte Schicht) | Glas
    const idx = new Uint32Array(this.i.length + this.it.length + this.ig.length);
    idx.set(this.i); idx.set(this.it, this.i.length); idx.set(this.ig, this.i.length + this.it.length);
    return { verts: new Float32Array(this.v), idx, nOpaque: this.i.length, nTrans: this.it.length, hmax, lines: new Float32Array(this.L), textures: this.tex };
  }
}

// ---------- Farbhilfen ----------
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// ---------- Vorlagen (Höhe jeweils ~1, Mittelpunkt 0) ----------
function smoothProfile(fn, n = 48) { const out = []; for (let a = 0; a <= n; a++) { const t = a / n; out.push(fn(t)); } return out; }
const TEMPLATES = {
  zwiebel: { name: "Zwiebel", h: 1.05, build(m, cx, cy, s, C) {
    const prof = smoothProfile((t) => { const y = 0.5 - t; // Spitze oben, bauchig, flacher Boden
      const r = t < 0.12 ? 0.02 + 0.06 * (t / 0.12) ** 2 : 0.4 * Math.sin(Math.PI * Math.min(1, (t - 0.05) / 0.92)) ** 0.75 * (t > 0.9 ? Math.max(0, (1 - t) / 0.1) ** 0.5 : 1);
      return [cy + y * s, Math.max(0, r) * s]; });
    const top = C.onion || [0.72, 0.13, 0.28], light = mixc(top, [0.95, 0.75, 0.85], 0.35);
    m.lathe(prof, { cx, cy, colorAt: (t, th) => mixc(light, top, Math.min(1, t * 1.6)).map((v) => v * (0.92 + 0.08 * Math.cos(th * 9))) });
    for (let k = 0; k < 2; k++) m.tube(Array.from({ length: 12 }, (_, a) => [cx + (k - 0.5) * 0.04 * s + Math.sin(a * 0.4 + k) * 0.03 * s, cy + (0.5 + a * 0.045) * s, 0]),
      (t) => 0.018 * s * (1 - t * 0.7), { color: C.green || [0.35, 0.58, 0.22], acc: 1, center: [cx, cy] });
    for (let k = 0; k < 7; k++) { const a0 = (k / 7 - 0.5) * 1.4;
      m.tube(Array.from({ length: 10 }, (_, a) => [cx + Math.sin(a0) * (0.05 + a * 0.012) * s + Math.sin(a * 0.9 + k) * 0.01 * s, cy - (0.48 + a * 0.02) * s, Math.cos(a0) * 0.03 * s]),
        0.006 * s, { color: [0.93, 0.85, 0.75], center: [cx, cy] }); }
  } },
  kirsche: { name: "Kirsche", h: 0.75, build(m, cx, cy, s, C) {
    const red = C.cherry || [0.68, 0.05, 0.12];
    const prof = smoothProfile((t) => { const y = 0.2 - t * 0.42, u = t;
      const r = 0.2 * Math.sin(Math.PI * u) ** 0.8 * (u < 0.15 ? 0.6 + 0.4 * (u / 0.15) : 1); return [cy + y * s, r * s]; });
    m.lathe(prof, { cx, cy, colorAt: (t) => mixc([0.92, 0.2, 0.3], red, Math.min(1, 0.3 + t)) });
    m.tube(Array.from({ length: 14 }, (_, a) => [cx + a * 0.012 * s + (a * a) * 0.0009 * s, cy + (0.18 + a * 0.035) * s, 0]), 0.012 * s,
      { color: C.green || [0.35, 0.52, 0.2], acc: 1, center: [cx, cy] });
  } },
  ananas: { name: "Ananas", h: 1.35, build(m, cx, cy, s, C) {
    const body = C.pine || [0.86, 0.55, 0.12];
    const prof = smoothProfile((t) => { const y = 0.25 - t * 0.75; const r = 0.28 * Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.9)) ** 0.55; return [cy + y * s, r * s]; });
    m.lathe(prof, { cx, cy, segs: 96, colorAt: (t, th) => {
      const d = Math.abs(Math.sin(th * 7 + t * 22)) * Math.abs(Math.sin(th * 7 - t * 22)); // Rautenmuster
      return mixc(mixc(body, [0.98, 0.82, 0.35], 0.3 * (1 - t)), [0.35, 0.18, 0.05], d < 0.08 ? 0.6 : 0); } });
    for (let k = 0; k < 14; k++) { const a0 = k / 14 * TAU, up = 0.55 + 0.4 * ((k * 7) % 5) / 5;
      m.leaf([cx, cy + 0.24 * s, 0], [Math.sin(a0) * (1 - up) * 1.3, up * 1.6, Math.cos(a0) * (1 - up) * 1.3], 0.42 * s * (0.7 + 0.3 * up), 0.035 * s,
        { color: C.green || [0.25, 0.5, 0.2], bend: 0.35, center: [cx, cy], acc: 1 }); }
  } },
  glas: { name: "Glas", h: 1.1, build(m, cx, cy, s, C) {
    const g = C.glass || [0.55, 0.78, 0.66];
    // Außenwand, Rand, Innenwand (Glas mit Wandstärke, oben offen)
    const outer = smoothProfile((t) => { const y = 0.5 - t; let r;
      if (t < 0.04) r = 0.22; else if (t < 0.1) r = 0.2; else if (t < 0.22) r = 0.2 + (t - 0.1) / 0.12 * 0.08; else if (t < 0.97) r = 0.28; else r = 0.28 * (1 - (t - 0.97) / 0.03);
      return [cy + y * s, r * s]; }, 60);
    const inner = outer.slice(1, -2).map(([y, r]) => [y, Math.max(0, r - 0.02 * s)]).reverse();
    const prof = [[cy + 0.5 * s, 0.2 * s], ...outer.slice(0, -1), [cy - 0.5 * s, 0], [cy - 0.47 * s, 0], ...inner.slice(0, -1).map(([y, r]) => [y, r])];
    m.latheLines(outer, cx, cy);
    // Glas wie in der Referenz: fast neutrales Grau-Mauve (nimmt die Umgebung auf), nicht in der Grundfarbe
    const keep = m.noColor; m.noColor = false; const km = m.curMat; m.curMat = MAT.glas; const i0 = m.i.length;
    m.lathe(prof, { cx, cy, guide: false, colorAt: (t, th) => C.glass ? mixc(g, [0.9, 1, 0.95], 0.25 + 0.2 * Math.cos(th * 2)) : mixc([0.42, 0.33, 0.36], [0.4, 0.45, 0.38], 0.5 + 0.5 * Math.sin(th * 3)) });
    m.noColor = keep; m.curMat = km; { const mv = m.i.splice(i0); for (let k = 0; k < mv.length; k++) m.ig.push(mv[k]); }
  } },
  apfel: { name: "Apfel", h: 0.9, build(m, cx, cy, s, C) {
    const prof = smoothProfile((t) => { const y = 0.38 - t * 0.8; const r = 0.36 * Math.sin(Math.PI * t) ** 0.6 * (t < 0.1 ? 0.75 + 2.5 * t : 1); return [cy + y * s, r * s]; });
    m.lathe(prof, { cx, cy, colorAt: (t, th) => mixc([0.85, 0.75, 0.2], C.apple || [0.75, 0.1, 0.12], Math.min(1, 0.4 + 0.5 * Math.cos(th) + 0.3 * t)) });
    m.tube(Array.from({ length: 8 }, (_, a) => [cx + a * 0.006 * s, cy + (0.33 + a * 0.02) * s, 0]), 0.012 * s, { color: [0.35, 0.25, 0.12], center: [cx, cy] });
    m.leaf([cx + 0.03 * s, cy + 0.45 * s, 0], [1, 0.4, 0.2], 0.22 * s, 0.05 * s, { color: C.green || [0.3, 0.55, 0.2], center: [cx, cy], acc: 1 });
  } },
  birne: { name: "Birne", h: 1.1, build(m, cx, cy, s, C) {
    const prof = smoothProfile((t) => { const y = 0.48 - t; const r = (0.14 + 0.18 * Math.max(0, (t - 0.25) / 0.75) ** 0.7) * Math.sin(Math.PI * Math.min(1, t * 0.98 + 0.02)) ** 0.5; return [cy + y * s, r * s]; });
    m.lathe(prof, { cx, cy, colorAt: (t) => mixc([0.75, 0.8, 0.25], [0.85, 0.6, 0.2], t) });
    m.tube(Array.from({ length: 8 }, (_, a) => [cx - a * 0.008 * s, cy + (0.47 + a * 0.02) * s, 0]), 0.012 * s, { color: [0.35, 0.25, 0.12], center: [cx, cy] });
  } },
  tomate: { name: "Tomate", h: 0.7, build(m, cx, cy, s, C) {
    const prof = smoothProfile((t) => { const y = 0.24 - t * 0.5; return [cy + y * s, 0.34 * Math.sin(Math.PI * t) ** 0.5 * s]; });
    m.lathe(prof, { cx, cy, colorAt: (t, th) => mixc([0.95, 0.35, 0.15], [0.8, 0.08, 0.05], t).map((v) => v * (0.93 + 0.07 * Math.cos(th * 6))) });
    for (let k = 0; k < 5; k++) { const a0 = k / 5 * TAU; m.leaf([cx, cy + 0.24 * s, 0], [Math.sin(a0), 0.15, Math.cos(a0)], 0.14 * s, 0.03 * s, { color: [0.25, 0.5, 0.18], bend: 0.6, center: [cx, cy], acc: 1 }); }
  } },
  ei: { name: "Ei", h: 0.85, build(m, cx, cy, s) {
    const prof = smoothProfile((t) => { const y = 0.42 - t * 0.84; return [cy + y * s, 0.3 * Math.sin(Math.PI * t) ** 0.55 * (0.82 + 0.18 * t) * s]; });
    m.lathe(prof, { cx, cy, colorAt: () => [0.95, 0.88, 0.78] });
  } },
  kugel: { name: "Kugel", h: 0.7, build(m, cx, cy, s, C) {
    const prof = smoothProfile((t) => [cy + Math.cos(Math.PI * t) * 0.33 * s, Math.sin(Math.PI * t) * 0.33 * s]);
    m.lathe(prof, { cx, cy, colorAt: () => C.base || [0.7, 0.15, 0.3] });
  } },
  flasche: { name: "Flasche", h: 1.5, build(m, cx, cy, s, C) {
    const prof = smoothProfile((t) => { const y = 0.75 - t * 1.5; let r = t < 0.05 ? 0.06 : t < 0.3 ? 0.055 : t < 0.42 ? 0.055 + (t - 0.3) / 0.12 * 0.13 : t < 0.98 ? 0.185 : 0.185 * (1 - (t - 0.98) / 0.02); if (t < 0.01) r = 0; return [cy + y * s, r * s]; }, 70);
    m.lathe(prof, { cx, cy, colorAt: () => C.glass || [0.3, 0.55, 0.35] });
  } },
  vase: { name: "Vase", h: 1.3, build(m, cx, cy, s, C) {
    const prof = smoothProfile((t) => { const y = 0.65 - t * 1.3; const r = (0.12 + 0.14 * Math.sin(Math.PI * (t * 1.1 + 0.1)) ** 2 + (t < 0.08 ? 0.05 * (1 - t / 0.08) : 0)) * (t > 0.98 ? (1 - t) / 0.02 : 1); return [cy + y * s, r * s]; }, 70);
    m.lathe(prof, { cx, cy, colorAt: (t) => mixc(C.base || [0.2, 0.4, 0.75], [0.95, 0.9, 0.8], 0.15 * Math.sin(t * 20)) });
  } },
};
const ALIASES = { zwiebeln: "zwiebel", kirschen: "kirsche", ananasse: "ananas", glaeser: "glas", gläser: "glas", marmeladenglas: "glas", einmachglas: "glas",
  aepfel: "apfel", äpfel: "apfel", birnen: "birne", tomaten: "tomate", eier: "ei", kugeln: "kugel", flaschen: "flasche", vasen: "vase", onion: "zwiebel",
  cherry: "kirsche", cherries: "kirsche", pineapple: "ananas", jar: "glas", glass: "glas", apple: "apfel", pear: "birne", tomato: "tomate", egg: "ei", ball: "kugel", bottle: "flasche" };
const NUMBERS = { ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, two: 2, three: 3, four: 4, five: 5, paar: 2 };

// „zwei kirschen und eine zwiebel“ -> [{typ:"vorlage", name:"kirsche"}, ...]
function parsePrompt(text) {
  const words = text.toLowerCase().replace(/[^a-zäöüß0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const out = []; let count = 1;
  for (const w of words) {
    if (/^\d+$/.test(w)) { count = Math.min(6, +w); continue; }
    if (NUMBERS[w]) { count = NUMBERS[w]; continue; }
    const key = TEMPLATES[w] ? w : ALIASES[w];
    if (key) { for (let k = 0; k < count; k++) out.push({ typ: "vorlage", name: key }); count = 1; }
  }
  return out;
}

// Objekte automatisch im Hochformat anordnen (Weltkoordinaten: Höhe 2, Breite 2·9/16)
function autoLayout(models) {
  const n = models.length, W = 2 * 9 / 16;
  models.forEach((o, i) => {
    if (o.x != null) return;
    const cols = n <= 2 ? 1 : 2, rows = Math.ceil(n / cols), r = Math.floor(i / cols), c = i % cols;
    o.x = cols === 1 ? 0 : (c - 0.5) * W * 0.48;
    o.y = rows === 1 ? 0 : 0.5 - r * 1.0 / (rows - 1 || 1);
    o.groesse = Math.min(1.1, 1.3 / Math.max(rows, 1.2)) * (cols > 1 ? 0.8 : 1);
  });
}

// Alle Objekte zu einem Mesh. colors: Farbwelt-Farben (optional), image: Farbbild für Drehkörper aus Bild
function buildModelsMesh(models, look) {
  const m = new MeshBuilder();
  m.lineU = Math.round(look?.linienU ?? 8); m.lineV = Math.round(look?.linienV ?? 6);
  const base = look ? hexRgb(look.base) : [0.7, 0.13, 0.28], acc = look ? hexRgb(look.accent) : [0.35, 0.55, 0.2];
  for (const o of models) {
    const s = (o.groesse || 1) * (o.skal || 1);
    const v0 = m.v.length / 16, i0 = m.i.length;
    if (o.typ === "vorlage") {
      const T = TEMPLATES[o.name]; if (!T) continue;
      // Standard: Farbwelt (Grundfarbe für den Körper, Akzent für Stiele/Blätter) – wie in der Referenz
      m.noColor = !o.echteFarben;
      T.build(m, o.x, o.y, s, {});
    } else if (o.typ === "datei") {
      const D = FILE_CACHE.get(o.datei); if (!D) continue;
      m.noColor = !o.echteFarben || !D.col;
      m.imported(D, o, s);
    } else if (o.typ === "dreh") {
      m.noColor = o.bildfarben === false;
      // Drehkörper aus dem Bild: Profil (y von 0.5 bis −0.5, r relativ zur Objekthöhe) + Farbraster der Vorderansicht
      const H = s * (o.hoehe || 1);
      const prof = o.profil.map(([y, r]) => [o.y + y * H, r * H]);
      const grid = o.farben, gh = grid?.length || 0, gw = gh ? grid[0].length : 0;
      m.lathe(prof, { cx: o.x, cy: o.y, segs: 80, colorAt: (t, th) => {
        if (!gh) return base;
        const row = grid[Math.min(gh - 1, Math.round(t * (gh - 1)))];
        const u = 0.5 + 0.5 * Math.sin(th);             // Vorderansicht auf den Körper projizieren (Rückseite gespiegelt)
        const c = row[Math.min(gw - 1, Math.round(u * (gw - 1)))];
        return [c[0] / 255, c[1] / 255, c[2] / 255];
      } });
    }
    applyTransparency(m, o, v0, i0);
  }
  m.noColor = false;
  return m.build();
}
// Transparenz eines Objekts: seine undurchsichtigen Dreiecke in die transparente Schicht, Deckkraft pro Punkt (Slot 6)
function applyTransparency(m, o, v0, i0) {
  const t = Math.min(0.95, Math.max(0, o.transparenz || 0));
  if (t <= 0.001) return;
  // Dreiecke in die Transparenz-Liste verschieben (Schleife statt push(...): große Modelle sprengen sonst den Aufruf-Stapel)
  const moved = m.i.splice(i0); for (let k = 0; k < moved.length; k++) m.it.push(moved[k]);
  // Deckkraft pro Fläche: ein geschlossenes Objekt hat vorne + hinten 2 Flächen -> zusammen genau (1 − t)
  const aS = 1 - Math.sqrt(t);
  for (let k = v0; k < m.v.length / 16; k++) m.v[k * 16 + 6] = aS;
}

// ---------- Eigene 3D-Dateien (OBJ, STL, GLB) ----------
// Ergebnis: { pos: Float32Array (xyz), nrm: Float32Array|null, col: Float32Array|null (rgb), idx: Uint32Array }
function parseOBJ(text) {
  const v = [], vn = [], vc = [], P = [], N = [], C = [], I = [], cache = new Map(), PT = [], parts = [], partIdx = new Map();
  let hasN = false, hasC = false, cur = 0, objName = "";
  const usePart = (name) => { if (!partIdx.has(name)) { partIdx.set(name, parts.length); parts.push(newPart(name, {})); } cur = partIdx.get(name); parts[cur].objs.add(objName); };
  usePart("Modell");
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t[0] === "usemtl") { usePart(t.slice(1).join(" ") || "Material"); continue; }
    if (t[0] === "o" || t[0] === "g") { objName = t.slice(1).join(" "); if (!parts[cur].tris) parts[cur].objs.add(objName); continue; }
    if (t[0] === "v") { v.push([+t[1], +t[2], +t[3]]); if (t.length >= 7) { vc.push([+t[4], +t[5], +t[6]]); hasC = true; } else vc.push(null); }
    else if (t[0] === "vn") vn.push([+t[1], +t[2], +t[3]]);
    else if (t[0] === "f") {
      const ids = t.slice(1).map((f) => {
        if (cache.has(cur + "|" + f)) return cache.get(cur + "|" + f);
        const [a, , c] = f.split("/"); let ai = +a; ai = ai < 0 ? v.length + ai : ai - 1;
        const k = P.length / 3; P.push(...v[ai]); C.push(...(vc[ai] || [0.7, 0.7, 0.7])); PT.push(cur); partAdd(parts[cur], v[ai], vc[ai] || [0.7, 0.7, 0.7]);
        if (c) { let ci = +c; ci = ci < 0 ? vn.length + ci : ci - 1; N.push(...(vn[ci] || [0, 0, 0])); hasN = true; } else N.push(0, 0, 0);
        cache.set(cur + "|" + f, k); return k;
      });
      // Teil pro Dreieck: der Punkt gehört dem zuerst benutzenden Teil; bei Teilwechsel Punkte neu anlegen
      for (let k = 1; k < ids.length - 1; k++) { I.push(ids[0], ids[k], ids[k + 1]); parts[cur].tris++; }
    }
  }
  const used = parts.map((p, i) => [p, i]).filter(([p]) => p.tris > 0);
  const remap = new Map(used.map(([, i], j) => [i, j]));
  return { pos: new Float32Array(P), nrm: hasN ? new Float32Array(N) : null, col: hasC ? new Float32Array(C) : null, idx: new Uint32Array(I),
    part: Uint16Array.from(PT.map((p) => remap.get(p) ?? 0)), parts: used.map(([p]) => finishPart(p)) };
}
function parseSTL(buf) {
  const dv = new DataView(buf), n = dv.getUint32(80, true);
  if (84 + n * 50 === buf.byteLength) {                 // binär
    const P = new Float32Array(n * 9), I = new Uint32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) P[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true);
    for (let i = 0; i < n * 3; i++) I[i] = i;
    return withOnePart({ pos: P, nrm: null, col: null, idx: I });
  }
  const txt = new TextDecoder().decode(buf), P = [];
  for (const m of txt.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) P.push(+m[1], +m[2], +m[3]);
  return withOnePart({ pos: new Float32Array(P), nrm: null, col: null, idx: Uint32Array.from({ length: P.length / 3 }, (_, i) => i) });
}
async function parseGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("Keine gültige GLB-Datei.");
  let off = 12, json = null, bin = null;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = buf.slice(off + 8, off + 8 + len);
    off += 8 + len;
  }
  const g = json, COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const acc = (i) => { const a = g.accessors[i], bv = g.bufferViews[a.bufferView], T = COMP[a.componentType], nc = NC[a.type];
    const start = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride ? bv.byteStride / T.BYTES_PER_ELEMENT : nc;
    const src = new T(bin, start, (a.count - 1) * stride + nc), out = new Float32Array(a.count * nc);
    const norm = a.normalized ? (T === Uint8Array ? 255 : T === Uint16Array ? 65535 : 1) : 1;
    for (let i = 0; i < a.count; i++) for (let k = 0; k < nc; k++) out[i * nc + k] = src[i * stride + k] / norm;
    return { d: out, nc }; };
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  const local = (nd) => { if (nd.matrix) return nd.matrix; const [x, y, z, w] = nd.rotation || [0, 0, 0, 1], [sx, sy, sz] = nd.scale || [1, 1, 1], [tx, ty, tz] = nd.translation || [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1]; };
  const P = [], N = [], C = [], I = [], F = [], UV = [], LY = [], TEX = [], texLayer = new Map(), PT = [], parts = [], partIdx = new Map();
  // Texturen (Grundfarbe) im Browser dekodieren und pro Punkt abtasten
  const texCache = new Map();
  const texture = async (ti) => {
    if (texCache.has(ti)) return texCache.get(ti);
    let res = null;
    try {
      const im = g.images?.[g.textures?.[ti]?.source]; if (!im) throw 0;
      let blob;
      if (im.bufferView != null) { const bv = g.bufferViews[im.bufferView]; blob = new Blob([new Uint8Array(bin, bv.byteOffset || 0, bv.byteLength)], { type: im.mimeType || "image/png" }); }
      else if (im.uri?.startsWith("data:")) blob = await (await fetch(im.uri)).blob();
      else throw 0;
      let bmp = await createImageBitmap(blob);
      const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
      if (k < 1) { try { const b2 = await createImageBitmap(bmp, { resizeWidth: w, resizeHeight: h, resizeQuality: "medium" }); bmp.close?.(); bmp = b2; } catch {} }
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      const cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(bmp, 0, 0, w, h);
      res = { w, h, d: cx.getImageData(0, 0, w, h).data, cv };
    } catch { res = null; }
    texCache.set(ti, res); return res;
  };
  const prims = [];
  const collect = (ni) => { const nd = g.nodes[ni]; if (nd.mesh != null) for (const pr of g.meshes[nd.mesh].primitives) prims.push(pr); for (const c of nd.children || []) collect(c); };
  g.nodes?.forEach((_, i) => collect(i));
  // alle Texturen gleichzeitig dekodieren
  const tis = [...new Set(prims.map((pr) => g.materials?.[pr.material]?.pbrMetallicRoughness?.baseColorTexture?.index).filter((i) => i != null))];
  await Promise.all(tis.map((ti) => texture(ti)));
  const visit = (ni, M) => {
    const nd = g.nodes[ni], W = mul(M, local(nd));
    if (nd.mesh != null) for (const pr of g.meshes[nd.mesh].primitives) {
      if (pr.mode != null && pr.mode !== 4) continue;
      const base = P.length / 3, pa = acc(pr.attributes.POSITION), na = pr.attributes.NORMAL != null ? acc(pr.attributes.NORMAL) : null;
      const ca = pr.attributes.COLOR_0 != null ? acc(pr.attributes.COLOR_0) : null;
      const pbr = g.materials?.[pr.material]?.pbrMetallicRoughness || {};
      const mf = pbr.baseColorFactor || (pr.material != null ? [1, 1, 1, 1] : [0.7, 0.7, 0.7, 1]);
      const bt = pbr.baseColorTexture, tx = bt ? texCache.get(bt.index) : null;
      const ua = tx && pr.attributes[`TEXCOORD_${bt.texCoord || 0}`] != null ? acc(pr.attributes[`TEXCOORD_${bt.texCoord || 0}`]) : null;
      let layer = -1;
      if (ua) { if (!texLayer.has(bt.index)) { texLayer.set(bt.index, TEX.length); TEX.push(tx); } layer = texLayer.get(bt.index); }
      const n = pa.d.length / 3;
      // Teil = Material (sonst Objektname) – für Analyse und Material pro Teil
      const mat = g.materials?.[pr.material], meshName = g.meshes[nd.mesh].name || nd.name || "";
      const key = pr.material != null ? "m" + pr.material : "n" + (nd.name || nd.mesh);
      if (!partIdx.has(key)) {
        partIdx.set(key, parts.length);
        const ext = mat?.extensions || {};
        parts.push(newPart(mat?.name || meshName || `Teil ${parts.length + 1}`, {
          // glTF: fehlt metallicFactor, gilt 1 – aber nur ohne Metall-Textur eindeutig
          metal: pbr.metallicFactor ?? (mat && !pbr.metallicRoughnessTexture ? 1 : null), rough: pbr.roughnessFactor ?? (pbr.metallicRoughnessTexture ? null : 1), alpha: mf[3] ?? 1,
          blend: mat?.alphaMode === "BLEND", trans: ext.KHR_materials_transmission?.transmissionFactor || 0,
          ior: ext.KHR_materials_ior?.ior, emis: Math.max(...(mat?.emissiveFactor || [0, 0, 0])) * (ext.KHR_materials_emissive_strength?.emissiveStrength || 1),
          hasTex: !!bt }));
      }
      const pid = partIdx.get(key), part = parts[pid]; part.objs.add(meshName);
      part.tris += (pr.indices != null ? g.accessors[pr.indices].count : n) / 3;
      for (let i = 0; i < n; i++) {
        const x = pa.d[i * 3], y = pa.d[i * 3 + 1], z = pa.d[i * 3 + 2];
        PT.push(pid);
        P.push(W[0] * x + W[4] * y + W[8] * z + W[12], W[1] * x + W[5] * y + W[9] * z + W[13], W[2] * x + W[6] * y + W[10] * z + W[14]);
        if (na) { const a = na.d[i * 3], b = na.d[i * 3 + 1], c = na.d[i * 3 + 2]; N.push(W[0] * a + W[4] * b + W[8] * c, W[1] * a + W[5] * b + W[9] * c, W[2] * a + W[6] * b + W[10] * c); } else N.push(0, 0, 0);
        let cr = mf[0], cg = mf[1], cb = mf[2];
        if (ca) { cr *= ca.d[i * ca.nc]; cg *= ca.d[i * ca.nc + 1]; cb *= ca.d[i * ca.nc + 2]; }
        F.push(cr, cg, cb); LY.push(layer); UV.push(ua ? ua.d[i * 2] : 0, ua ? ua.d[i * 2 + 1] : 0);
        if (ua) {   // Textur (sRGB) an der UV-Koordinate, Wiederholung wie im glTF-Standard
          const u = ua.d[i * 2] - Math.floor(ua.d[i * 2]), v = ua.d[i * 2 + 1] - Math.floor(ua.d[i * 2 + 1]);
          const px = (Math.min(tx.h - 1, Math.floor(v * tx.h)) * tx.w + Math.min(tx.w - 1, Math.floor(u * tx.w))) * 4;
          cr *= tx.d[px] / 255; cg *= tx.d[px + 1] / 255; cb *= tx.d[px + 2] / 255;
        }
        C.push(cr, cg, cb);
        const wp = P.length - 3; partAdd(part, [P[wp], P[wp + 1], P[wp + 2]], [cr, cg, cb]);
      }
      if (pr.indices != null) for (const k of acc(pr.indices).d) I.push(base + k); else for (let i = 0; i < n; i++) I.push(base + i);
    }
    for (const c of nd.children || []) visit(c, W);
  };
  const scene = g.scenes?.[g.scene || 0];
  const roots = scene ? scene.nodes : g.nodes.map((_, i) => i);
  for (const r of roots) visit(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  // col = Farbe pro Punkt (Vorschau/Fallback), fac/uv/layer/tex = echte Textur pro Pixel auf der Grafikkarte
  return { pos: new Float32Array(P), nrm: N.some((v) => v) ? new Float32Array(N) : null, col: new Float32Array(C), idx: new Uint32Array(I),
    fac: new Float32Array(F), uv: new Float32Array(UV), layer: new Float32Array(LY), tex: TEX, part: Uint16Array.from(PT), parts: parts.map(finishPart) };
}
async function parse3D(name, buf) {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "obj") return parseOBJ(new TextDecoder().decode(buf));
  if (ext === "stl") return parseSTL(buf);
  if (ext === "glb") return parseGLB(buf);
  throw new Error("Unbekanntes 3D-Format.");
}
// Glatte Normalen, wenn die Datei keine mitbringt (gleiche Positionen werden zusammengefasst)
function smoothNormals(pos, idx) {
  // gleiche Positionen zusammenfassen – schnelle Zahlen-Hashtabelle statt Text-Schlüsseln (viel schneller bei großen Modellen)
  const nV = pos.length / 3, gid = new Int32Array(nV);
  let mn = Infinity, mx = -Infinity; for (let i = 0; i < pos.length; i++) { const v = pos[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
  const sc = (1 << 20) / Math.max(mx - mn, 1e-9), Q = new Int32Array(pos.length);
  for (let i = 0; i < pos.length; i++) Q[i] = Math.round((pos[i] - mn) * sc);
  let size = 1; while (size < nV * 2) size <<= 1; const mask = size - 1, tab = new Int32Array(size).fill(-1), rep = [];
  let nG = 0;
  for (let i = 0; i < nV; i++) {
    const x = Q[i * 3], y = Q[i * 3 + 1], z = Q[i * 3 + 2];
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
    for (;;) { const r = tab[h];
      if (r < 0) { tab[h] = i; rep.push(nG); gid[i] = nG++; break; }
      if (Q[r * 3] === x && Q[r * 3 + 1] === y && Q[r * 3 + 2] === z) { gid[i] = gid[r]; break; }
      h = (h + 1) & mask; }
  }
  const acc = new Float32Array(nG * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { acc[gid[k] * 3] += nx; acc[gid[k] * 3 + 1] += ny; acc[gid[k] * 3 + 2] += nz; }
  }
  const out = new Float32Array(pos.length);
  for (let i = 0; i < gid.length; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = acc[gid[i] * 3 + k];
  // harte Kanten (Würfel, Kanten über ~40°) behalten die Flächennormale, sofern die Ecke nicht geteilt ist
  const used = new Uint8Array(gid.length); for (const i of idx) used[i]++;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const f = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], fl = Math.hypot(...f) || 1;
    for (const k of [a, b, c]) { if (used[k] !== 1) continue;
      const nl = Math.hypot(out[k * 3], out[k * 3 + 1], out[k * 3 + 2]) || 1;
      if ((out[k * 3] * f[0] + out[k * 3 + 1] * f[1] + out[k * 3 + 2] * f[2]) / nl / fl < 0.77) for (let q = 0; q < 3; q++) out[k * 3 + q] = f[q]; }
  }
  return out;
}
const FILE_CACHE = new Map();      // Dateiname -> geparstes Modell
// Importiertes Modell einsetzen: zentrieren, auf Höhe 1 bringen, drehen; Konstruktionslinien aus dem Höhenprofil
MeshBuilder.prototype.imported = function (D, o, s) {
  const n = D.pos.length / 3; let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], D.pos[i * 3 + k]); mx[k] = Math.max(mx[k], D.pos[i * 3 + k]); }
  const cen = mn.map((v, k) => (v + mx[k]) / 2), H = Math.max(mx[1] - mn[1], (mx[0] - mn[0]) * 0.9, (mx[2] - mn[2]) * 0.9, 1e-6), k = s / H;
  const ry = (o.drehY || 0) * Math.PI / 180, rx = (o.drehX || 0) * Math.PI / 180, cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
  const rz = (o.drehZ || 0) * Math.PI / 180, cz = Math.cos(rz), sz = Math.sin(rz);   // Neigen in der Bildebene
  const rot = ([x, y, z]) => { const x1 = x * cy + z * sy, z1 = -x * sy + z * cy, y2 = y * cx - z1 * sx; return [x1 * cz - y2 * sz, x1 * sz + y2 * cz, y * sx + z1 * cx]; };
  // immer weich schattieren (gemalter Look statt Facetten)
  const nrm = (D._sn ||= smoothNormals(D.pos, D.idx)), base = this.v.length / 16, ctr = [o.x, o.y];
  const texBase = this.tex.length; if (!this.noColor && D.tex?.length) this.tex.push(...D.tex);
  const teile = o.teile || [];
  // Höhenprofil (größter Abstand zur Achse je Höhe) für die Konstruktionslinien
  const BINS = 40, prof = new Float32Array(BINS);
  for (let i = 0; i < n; i++) {
    const p = rot([(D.pos[i * 3] - cen[0]) * k, (D.pos[i * 3 + 1] - cen[1]) * k, (D.pos[i * 3 + 2] - cen[2]) * k]);
    const nn = rot([nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]]);
    const b = Math.min(BINS - 1, Math.max(0, Math.floor((0.5 - p[1] / s) * BINS)));
    prof[b] = Math.max(prof[b], Math.hypot(p[0], p[2]));
    const c = D.col ? [D.col[i * 3], D.col[i * 3 + 1], D.col[i * 3 + 2]] : null;
    const tp = teile[D.part ? D.part[i] : 0] || {};
    this.curMat = tp.mat || 0;
    const k0 = this.vert([o.x + p[0], o.y + p[1], p[2] + (o.z || 0)], nn, [Math.atan2(p[0], p[2]) / TAU + 0.5, 0.5 - p[1] / s], c, ctr, tp.akzent ? 1 : 0, 1);
    // Textur pro Pixel: UV statt Linien-Parameter, Farbfaktor + Ebene im Alpha-Wert (2 + Ebene)
    if (!this.noColor && D.layer && D.layer[i] >= 0) {
      const b = k0 * 16; this.v[b + 7] = D.uv[i * 2]; this.v[b + 8] = D.uv[i * 2 + 1];
      this.v[b + 12] = D.fac[i * 3]; this.v[b + 13] = D.fac[i * 3 + 1]; this.v[b + 14] = D.fac[i * 3 + 2]; this.v[b + 15] = 2 + texBase + D.layer[i];
    }
  }
  for (let t = 0; t < D.idx.length; t += 3) {
    const tp = teile[D.part ? D.part[D.idx[t]] : 0] || {};
    (tp.mat === MAT.glas ? this.ig : this.i).push(base + D.idx[t], base + D.idx[t + 1], base + D.idx[t + 2]);
  }
  this.curMat = 0;
  if (this.lineU + this.lineV > 0) {
    // leere Höhen (grobe Modelle mit wenigen Punkten) zwischen den belegten auffüllen
    const filled = []; for (let b = 0; b < BINS; b++) if (prof[b] > 0) filled.push(b);
    for (let q = 0; q < filled.length - 1; q++) for (let b = filled[q] + 1; b < filled[q + 1]; b++)
      prof[b] = Math.max(prof[filled[q]], prof[filled[q + 1]]);
    const pr = []; for (let b = 0; b < BINS; b++) if (prof[b] > 0) pr.push([o.y + s * (0.5 - (b + 0.5) / BINS), prof[b] * 0.98]);
    if (pr.length > 3) this.latheLines([[pr[0][0] + s / BINS / 2, 0], ...pr, [pr[pr.length - 1][0] - s / BINS / 2, 0]], o.x, o.y);
  }
};

// ---------- Teile eines Modells (für Analyse und Material pro Teil) ----------
function newPart(name, props) {
  return { name: String(name || "Teil"), objs: new Set(), tris: 0, n: 0, col: [0, 0, 0], mn: [1e9, 1e9, 1e9], mx: [-1e9, -1e9, -1e9], ...props };
}
function partAdd(p, pos, c) {
  p.n++; for (let k = 0; k < 3; k++) { p.col[k] += c[k]; p.mn[k] = Math.min(p.mn[k], pos[k]); p.mx[k] = Math.max(p.mx[k], pos[k]); }
}
function finishPart(p) {
  const n = Math.max(1, p.n);
  return { name: p.name, objs: [...p.objs].filter(Boolean).slice(0, 6), tris: Math.round(p.tris), farbe: p.col.map((v) => v / n),
    mn: p.mn, mx: p.mx, metal: p.metal, rough: p.rough, alpha: p.alpha, blend: p.blend, trans: p.trans, ior: p.ior, emis: p.emis, hasTex: p.hasTex };
}
function withOnePart(D) {
  const p = newPart("Modell", {}); p.tris = D.idx.length / 3;
  for (let i = 0; i < D.pos.length / 3; i++) partAdd(p, [D.pos[i * 3], D.pos[i * 3 + 1], D.pos[i * 3 + 2]], [0.7, 0.7, 0.7]);
  D.part = new Uint16Array(D.pos.length / 3); D.parts = [finishPart(p)]; return D;
}

// ---------- Modell verstehen: passende Materialien, Akzente und Farbwelt vorschlagen ----------
const RX = {
  glas: /glas|glass|bottle|flasche|jar|window|fenster|crystal|kristall|\bice\b|\beis\b|water|wasser|lens|linse|transparent|clear|vial|phiole|becher|cup|tumbler|goblet|kelch|bubble|blase|dome|kuppel|diamond|diamant|gem/i,
  metall: /metal|chrom|steel|stahl|iron|eisen|gold|silver|silber|copper|kupfer|brass|messing|\balu|screw|schraube|blade|klinge|nail|nagel|coin|münze|bolt|chain|kette|wire|draht|rim\b|spoon|löffel|fork|gabel|knife|messer|key\b|schlüssel/i,
  leuchtend: /light|lamp|bulb|glow|neon|emit|emiss|leucht|licht|flame|flamme|fire|feuer|led\b|screen|display|bildschirm|candle|kerze|lava|spark|funke/i,
  matt: /clay|\bton\b|stone|stein|rock|fels|concrete|beton|cloth|stoff|fabric|wool|wolle|felt|filz|paper|papier|wood|holz|bark|rinde|soil|erde|sand|plaster|gips|ceramic|keramik|terracotta|bread|brot|skin|haut/i,
  akzent: /leaf|leaves|blatt|blätter|laub|stem|stiel|stalk|branch|\bast\b|zweig|grass|gras|plant|pflanze|sprout|trieb|root|wurzel|vine|ranke|label|etikett|\bcap\b|deckel|\blid\b|ribbon|schleife|band|petal|blüte|flower|blume|moss|moos|seed|samen|thorn|dorn|cork|korken/i,
};
function hsl3([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s, l];
}
function analyzeModel(D, title = "") {
  const parts = D.parts || [];
  const allTris = parts.reduce((a, p) => a + p.tris, 0) || 1;
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (const p of parts) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p.mn[k]); mx[k] = Math.max(mx[k], p.mx[k]); }
  const vol = (a, b) => Math.max(1e-9, (b[0] - a[0]) * (b[1] - a[1]) * (b[2] - a[2]));
  const allVol = vol(mn, mx), H = Math.max(1e-6, mx[1] - mn[1]);
  const res = parts.map((p) => {
    const txt = `${p.name} ${p.objs.join(" ")} ${parts.length === 1 ? title : ""}`;
    const d = [p.mx[0] - p.mn[0], p.mx[1] - p.mn[1], p.mx[2] - p.mn[2]].sort((a, b) => b - a);
    const elong = d[0] / Math.max(1e-6, d[1]), flat = d[2] / Math.max(1e-6, d[0]);
    const share = p.tris / allTris, volShare = vol(p.mn, p.mx) / allVol, top = ((p.mn[1] + p.mx[1]) / 2 - mn[1]) / H;
    const [h, s, l] = hsl3(p.farbe);
    const why = [];
    let mat = MAT.gemalt, akzent = false;
    if (RX.glas.test(txt)) { mat = MAT.glas; why.push("Name deutet auf Glas"); }
    else if ((p.trans || 0) > 0.2 || (p.alpha ?? 1) < 0.6 || (p.blend && (p.alpha ?? 1) < 0.9)) { mat = MAT.glas; why.push("durchsichtiges Material in der Datei"); }
    else if (RX.leuchtend.test(txt) || (p.emis || 0) > 0.3) { mat = MAT.leuchtend; why.push((p.emis || 0) > 0.3 ? "leuchtendes Material in der Datei" : "Name deutet auf Licht"); }
    else if (RX.metall.test(txt)) { mat = MAT.metall; why.push("Name deutet auf Metall"); }
    else if (p.metal != null && p.metal > 0.6 && (p.rough ?? 1) < 0.7) { mat = MAT.metall; why.push("metallisches Material in der Datei"); }
    else if (RX.matt.test(txt)) { mat = MAT.matt; why.push("Name deutet auf mattes Material"); }
    if (mat === MAT.gemalt) {
      const green = h > 65 && h < 170 && s > 0.2;
      if (RX.akzent.test(txt)) { akzent = true; why.push("Name: Stiel/Blatt/Detail → Akzentfarbe"); }
      else if (green && share < 0.4 && parts.length > 1) { akzent = true; why.push("grüner Nebenteil → Akzentfarbe"); }
      else if (parts.length > 1 && share < 0.12 && volShare < 0.15 && (elong > 3.5 || flat < 0.08)) { akzent = true; why.push(elong > 3.5 ? "kleiner, langer Teil (Stiel?) → Akzentfarbe" : "kleiner, flacher Teil (Blatt?) → Akzentfarbe"); }
    }
    if (!why.length) why.push("Hauptkörper → gemalt");
    return { name: p.name, mat, akzent, why: why.join(", "), share, farbe: p.farbe, hsl: [h, s, l], top };
  });
  // Farbwelt: Farbe des größten gemalten Hauptteils als Anker (nur wenn sie farbig ist)
  // Vorrang: gemalter Hauptteil > Glas > matter Teil > Rest; jeweils der größte farbige
  const prio = (r) => r.mat === MAT.gemalt && !r.akzent ? 0 : r.mat === MAT.glas ? 1 : r.mat === MAT.matt ? 2 : 3;
  const colorful = (r) => r.hsl[1] > 0.18 && r.hsl[2] > 0.06 && r.hsl[2] < 0.94;
  const main = res.filter(colorful).sort((a, b) => prio(a) - prio(b) || b.share - a.share)[0];
  let anker = null, ankerWhy = "";
  if (main) {
    const [h, s, l] = main.hsl;   // in die Rolle „matter Mittelton“ setzen (Anker der Farblogik)
    const rgb = hslToRgb(h, Math.min(0.75, Math.max(0.35, s)), Math.min(0.45, Math.max(0.22, l * 0.65)));
    anker = "#" + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
    ankerWhy = `Farbwelt aus „${main.name}“`;
  }
  const counts = MAT_NAMES.map((n, i) => [n, res.filter((r) => r.mat === i).length]).filter(([, c]) => c);
  const nAcc = res.filter((r) => r.akzent).length;
  const text = `${parts.length} Teil${parts.length === 1 ? "" : "e"} erkannt: ` + counts.map(([n, c]) => `${c}× ${n}`).join(", ")
    + (nAcc ? `, ${nAcc}× Akzentfarbe` : "") + (anker ? `. ${ankerWhy}.` : ".");
  return { teile: res.map(({ name, mat, akzent, why }) => ({ name, mat, akzent, why })), anker, text };
}
function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}

// ---------- Anordnung: nach Größe und Seitenverhältnis, ohne Überlappung ----------
// Breite/Höhe eines Modells bei groesse = 1 (Weltkoordinaten)
// Projektion eines importierten Modells mit seiner Drehung: Breite, Höhe und Mittelpunkt (in Objekthöhen)
function modelProj(D, drehY, drehX, drehZ = 0) {
  if (!D._vs) {   // Stichprobe der Eckpunkte, zentriert und auf die Höhe normiert (wie in MeshBuilder.imported)
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < D.pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], D.pos[i + k]); mx[k] = Math.max(mx[k], D.pos[i + k]); }
    const c = mn.map((v, k) => (v + mx[k]) / 2), H = Math.max(mx[1] - mn[1], (mx[0] - mn[0]) * 0.9, (mx[2] - mn[2]) * 0.9, 1e-6);
    const nV = D.pos.length / 3, st = Math.max(1, Math.floor(nV / 4000)), vs = [];
    for (let i = 0; i < nV; i += st) vs.push((D.pos[i * 3] - c[0]) / H, (D.pos[i * 3 + 1] - c[1]) / H, (D.pos[i * 3 + 2] - c[2]) / H);
    const nT = D.idx.length / 3, tt = Math.max(1, Math.floor(nT / 5000)), ts = [];
    for (let t = 0; t < nT; t += tt) for (let k = 0; k < 3; k++) { const v = D.idx[t * 3 + k]; ts.push((D.pos[v * 3] - c[0]) / H, (D.pos[v * 3 + 1] - c[1]) / H, (D.pos[v * 3 + 2] - c[2]) / H); }
    D._vs = new Float32Array(vs); D._ts = new Float32Array(ts);
  }
  const ry = drehY * Math.PI / 180, rx = drehX * Math.PI / 180, cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const v = D._vs;
  const rz = drehZ * Math.PI / 180, czr = Math.cos(rz), szr = Math.sin(rz);
  for (let i = 0; i < v.length; i += 3) { const xa = v[i] * cy + v[i + 2] * sy, z1 = -v[i] * sy + v[i + 2] * cy, ya = v[i + 1] * cx - z1 * sx, x = xa * czr - ya * szr, y = xa * szr + ya * czr;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, cy_: cy, sy, cxr: cx, sxr: sx };
}
// Beste Ansicht finden: Winkel, unter dem das Objekt das Hochformat am besten füllt (große, klare Silhouette),
// leicht von oben, eher von vorn (glTF-Modelle schauen nach +Z) und leicht schräg (3/4-Ansicht wirkt plastischer)
function bestView(D) {
  const FW = 2 * 9 / 16 * 0.9, FH = 2 * 0.84, GW = 36, GH = 64, grid = new Uint8Array(GW * GH);
  const cover = (drehY, drehX) => {
    const P = modelProj(D, drehY, drehX), k = Math.min(FW * 0.88 / Math.max(P.w, .02), FH * 0.88 / Math.max(P.h, .02));
    const t = D._ts, sx = GW / FW, sy = GH / FH; grid.fill(0);
    const X = (i) => ((t[i] * P.cy_ + t[i + 2] * P.sy - P.cx) * k + FW / 2) * sx;
    const Y = (i) => {const z1 = -t[i] * P.sy + t[i + 2] * P.cy_; return ((t[i + 1] * P.cxr - z1 * P.sxr - P.cy) * k + FH / 2) * sy; };
    for (let i = 0; i < t.length; i += 9) {
      const ax = X(i), ay = Y(i), bx = X(i + 3), by = Y(i + 3), cx = X(i + 6), cy = Y(i + 6);
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-9) continue;
      const gx0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), gx1 = Math.min(GW - 1, Math.ceil(Math.max(ax, bx, cx)));
      const gy0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), gy1 = Math.min(GH - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
        const px = gx + .5, py = gy + .5;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area, w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        if (w0 >= 0 && w1 >= 0 && w0 + w1 <= 1) grid[gy * GW + gx] = 1;
      }
    }
    let n = 0; for (let i = 0; i < grid.length; i++) n += grid[i];
    const fill = n / grid.length, raw = fill * FW * FH / (k * k);   // raw: sichtbare Fläche in Objektgröße (unabhängig vom Format)
    return Math.pow(raw, .75) * Math.pow(fill, .25);                // vor allem viel vom Objekt zeigen, dann das Format gut füllen
  };
  const yaws = [], res = [];
  for (let a = -180; a < 180; a += 15) yaws.push(a);
  for (const px of [6, 16, 28]) for (const yw of yaws) res.push({ drehY: yw, drehX: px, c: cover(yw, px) });
  // breiteste Seite (meist vorn) bei mittlerer Neigung
  const mid = res.filter((r) => r.drehX === 16), broad = mid.reduce((a, b) => (b.c > a.c ? b : a));
  let best = null;
  for (const r of res) {
    const d = (r.drehY - broad.drehY) * Math.PI / 180, y = r.drehY * Math.PI / 180;
    const s = r.c * (1 + .14 * Math.abs(Math.sin(2 * d)) * Math.min(1, r.c / broad.c * 1.2))   // 3/4-Ansicht bevorzugen
      * (1 + .1 * Math.cos(y))                                                               // eher Vorder- als Rückseite
      * (1 - .006 * Math.abs(r.drehX - 14));                                                  // leicht von oben
    if (!best || s > best.s) best = { ...r, s };
  }
  return { drehY: best.drehY, drehX: best.drehX };
}
function modelExtent(o) {
  if (o.typ === "datei") {
    const D = FILE_CACHE.get(o.datei); if (!D) return [0.8, 1, 0, 0];
    const P = modelProj(D, o.drehY || 0, o.drehX || 0, o.drehZ || 0);
    return [P.w, P.h, P.cx, P.cy];
  }
  if (o.typ === "vorlage") return [0.75, TEMPLATES[o.name]?.h || 1, 0, 0];
  if (o.typ === "dreh") return [2 * Math.max(...o.profil.map((p) => p[1])) * (o.hoehe || 1), o.hoehe || 1, 0, 0];
  return [0.8, 1, 0, 0];
}
function layoutModels(models) {
  const n = models.length; if (!n) return;
  const FW = 2 * 9 / 16 * 0.9, FH = 2 * 0.84, ext = models.map(modelExtent);
  let best = null;
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows), cw = FW / cols, ch = FH / rows;
    const sizes = ext.map(([w, h]) => Math.min(1.6, ch * 0.86 / Math.max(h, .05), cw * 0.86 / Math.max(w, .05)));
    // möglichst große, aber auch gleichmäßige Objekte
    const score = sizes.reduce((a, s, i) => a + s * s * ext[i][0] * ext[i][1], 0) * Math.min(...sizes) / Math.max(...sizes) ** 0.5;
    if (!best || score > best.score) best = { rows, cols, cw, ch, sizes, score };
  }
  const { rows, cols, cw, ch, sizes } = best;
  models.forEach((o, i) => {
    const r = Math.floor(i / cols), inRow = Math.min(cols, n - r * cols), c = i % cols;
    // Zelle mittig füllen: sichtbarer Umriss (nicht der Drehpunkt) liegt in der Mitte
    o.x = (c - (inRow - 1) / 2) * cw - (ext[i][2] || 0) * sizes[i];
    o.y = FH / 2 - ch * (r + 0.5) + 0.02 - (ext[i][3] || 0) * sizes[i];
    o.groesse = sizes[i]; o.skal = 1;
  });
}
